import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import PNG from "pngjs";
import { fractalArgs, fractalRef, colorTile, partition, renderParameters, tileInput } from "../shared/mandelbrot.mjs";
import { partitionRay, placeRGBA, rayArgs, rayInput, rayParameters, rayRef } from "../shared/ray-scene.mjs";
import { measureTile, ms } from "../shared/render-timings.mts";
import { maxRenderFanout } from "../shared/capacity.mjs";
import { chooseStrategy, costProfile } from "./strategy.mjs";
import { hostId } from "./host-pool.mjs";
import { accelerationModes, readGPUTiming } from "../shared/gpu-policy.mjs";
import { simulationRef, simulationArgs, simulationParameters, partitionSimulation, simulationInput,
  emptyStatistics, advanceStatistics, countOutcomes } from "../shared/queue-simulation.mjs";
import { partitionVoxel, voxelArgs, voxelBytes, voxelColumnBytes, voxelEdge, voxelInput, voxelParameters, voxelRef } from "../shared/voxel-world.mjs";

const deadlineMs = 90_000;
const tileDeadlineMs = 14_000;
const dispatchCommitDelay = 16;
const recoveryMs = 15 * 60_000;
const maxAttempts = 8;

function problem(status, message) {
  return Object.assign(new Error(message), { status });
}

class InvalidTile extends Error {}
class CapacityLost extends Error {}

const workloads = new Map([
  ["mandelbrot", { name: "Mandelbrot render", unit: "tile", units: "tiles", ref: fractalRef, args: fractalArgs,
    parameters: renderParameters, partition, input: tileInput, bytes: (task) => task.width * task.height * 2 }],
  ["queue-risk", { name: "Queue risk simulation", unit: "batch", units: "batches", ref: simulationRef, args: simulationArgs,
    parameters: simulationParameters, partition: partitionSimulation, input: simulationInput, bytes: ({ count }) => count }],
  ["ray-trace", { name: "3D path trace", unit: "tile", units: "tiles", ref: rayRef, args: rayArgs,
    parameters: rayParameters, partition: partitionRay, input: rayInput, bytes: (task) => task.width * task.height * 4 }],
  ["voxel-chunk", { name: "SwarmCraft terrain window", unit: "chunk", units: "chunks", ref: voxelRef, args: voxelArgs,
    parameters: voxelParameters, partition: partitionVoxel, input: voxelInput, bytes: () => voxelBytes }],
]);

function expectedCount(input, x, y) {
  const real = input.getFloat64(24, true) + (input.getUint32(0, true) + x + .5) * input.getFloat64(40, true);
  const imag = input.getFloat64(32, true) + (input.getUint32(4, true) + y + .5) * input.getFloat64(40, true);
  let r = 0;
  let i = 0;
  const cap = input.getUint32(16, true);
  for (let n = 0; n < cap; n++) {
    const rr = r * r;
    const ii = i * i;
    if (rr + ii > 4) return n;
    i = 2 * r * i + imag;
    r = rr - ii + real;
  }
  return cap;
}

function verifyOutput(message, request, verifiers, strong) {
  const { task, worker, brokerTask } = request;
  const { job, model } = request.run;
  const raw = message.ok?.stdout;
  const expectedBytes = model.bytes(task);
  if (typeof raw !== "string" || (message.ok.status ?? 0) !== 0 || !worker ||
      message.info?.reference !== request.reference || message.info?.provider !== worker.id ||
      message.info?.id !== brokerTask) {
    throw new InvalidTile("Broker result did not match its tile assignment.");
  }
  if (raw.length !== 4 * Math.ceil(expectedBytes / 3)) throw new InvalidTile("Unexpected tile output size.");
  const counts = Buffer.from(raw, "base64");
  if (counts.toString("base64") !== raw || counts.length !== expectedBytes) {
    throw new InvalidTile("Unexpected tile output size.");
  }
  if (job.kind === "voxel-chunk") {
    const samples = new Set();
    const columns = voxelEdge ** 2;
    while (samples.size < (strong ? 4 : 2)) samples.add(randomInt(columns));
    for (let column = 0; column < columns; column++) {
      const from = column * voxelColumnBytes;
      if ((counts[from] & 15) !== 1) throw new InvalidTile("Terrain column has an invalid floor.");
      if (samples.has(column) && !counts.subarray(from, from + voxelColumnBytes)
        .equals(verifiers.voxel(voxelInput(job.parameters, task, column), voxelColumnBytes))) {
        throw new InvalidTile("Terrain column did not match trusted replay.");
      }
    }
    return { counts };
  }
  if (job.kind === "ray-trace") {
    const pixels = task.width * task.height;
    for (let i = 3; i < counts.length; i += 4) if (counts[i] !== 255) throw new InvalidTile("Invalid ray-trace alpha channel.");
    const probes = new Set();
    while (probes.size < Math.min(pixels, strong ? 3 : 1)) probes.add(randomInt(pixels));
    for (const pixel of probes) {
      const probe = { x: task.x + pixel % task.width, y: task.y + Math.floor(pixel / task.width), width: 1, height: 1 };
      if (!counts.subarray(pixel * 4, pixel * 4 + 4).equals(verifiers.ray(rayInput(job.parameters, probe), 4))) {
        throw new InvalidTile("Path tracing pixel did not match trusted replay.");
      }
    }
    return { counts };
  }
  if (job.kind === "queue-risk") {
    let outcomes;
    try { outcomes = countOutcomes(counts); }
    catch (error) { throw new InvalidTile(error.message); }
    const samples = new Set([randomInt(task.count)]);
    if (strong) while (samples.size < 2) samples.add(randomInt(task.count));
    for (const sample of samples) {
      const local = verifiers.simulation(simulationInput(job.parameters, { first: task.first + sample, count: 1 }), 1);
      if (counts[sample] !== local[0]) throw new InvalidTile("Simulation batch failed its sampled correctness check.");
    }
    return { counts, outcomes };
  }
  for (let offset = 0; offset < counts.length; offset += 2) {
    const value = counts.readUInt16LE(offset);
    if (!value || value > request.run.job.parameters.iterations) throw new InvalidTile("Invalid tile escape count.");
  }
  const input = new DataView(request.input.buffer, request.input.byteOffset, request.input.byteLength);
  const samples = new Set([0, task.width * task.height - 1, Math.floor(task.height / 2) * task.width + Math.floor(task.width / 2)]);
  if (strong) while (samples.size < Math.min(6, task.width * task.height)) samples.add(randomInt(task.width * task.height));
  for (const pixel of samples) {
    const x = pixel % task.width, y = Math.floor(pixel / task.width);
    if (counts.readUInt16LE((y * task.width + x) * 2) !== expectedCount(input, x, y)) {
      throw new InvalidTile("Tile failed sampled correctness checks.");
    }
  }
  return { counts };
}

async function auditOutput(audit, request, counts) {
  const { task, input, signal, run: { job, model } } = request;
  if (job.kind === "ray-trace") {
    const { width, height, x, y } = task;
    const w = Math.min(8, width), h = Math.min(8, height);
    const left = randomInt(width - w + 1), top = randomInt(height - h + 1);
    const replay = await audit({ ref: model.ref, input: rayInput(job.parameters, { x: x + left, y: y + top, width: w, height: h }),
      bytes: w * h * 4 }, signal);
    for (let row = 0; row < h; row++) {
      const from = ((top + row) * width + left) * 4;
      if (!counts.subarray(from, from + w * 4).equals(replay.counts.subarray(row * w * 4, (row + 1) * w * 4))) {
        throw new InvalidTile("Path trace did not agree with the trusted region replay.");
      }
    }
    return ms(replay.elapsedMs);
  }
  const sliced = job.kind === "queue-risk" && task.count > 128;
  const count = sliced ? 64 : counts.length;
  const offset = sliced ? randomInt(task.count - count + 1) : 0;
  const probe = sliced ? simulationInput(job.parameters, { first: task.first + offset, count }) : input;
  const replay = await audit({ ref: model.ref, input: probe, bytes: count }, signal);
  if (!counts.subarray(offset, offset + count).equals(replay.counts)) {
    throw new InvalidTile("Result disagreed with trusted redundant execution.");
  }
  return ms(replay.elapsedMs);
}

export function makeRenders({ store, brokers, changed, workerPool, projectCapacity, host, referenceRunning, verifySimulation, verifyRay, verifyVoxel,
  audit, workerResult, eligible, strong = true,
  batchDispatch = process.env.SWARMCLOUD_RENDER_BATCH !== "0" }) {
  const active = new Map();
  const waiting = new Map(store.waiting().map((job) => [job.cluster, job]));
  const requests = new Map();
  const verifiers = { simulation: verifySimulation, ray: verifyRay, voxel: verifyVoxel };
  let closing = false;

  function event(job, kind, text, extra = {}) {
    return { job: job.id, kind, text, ...extra };
  }
  function persist(job, activity, done) {
    const run = active.get(job.cluster);
    const pending = run?.dispatches;
    const profile = job.persistence;
    job.persistence = { writes: profile.writes + 1, coalescedDispatches: profile.coalescedDispatches +
      Math.max(0, (pending?.length ?? 0) - (activity ? 0 : 1)) };
    let saved;
    try {
      saved = store.save(job, done, activity, pending);
    } finally {
      if (!saved) job.persistence = profile;
    }
    if (saved) {
      if (pending?.length) {
        pending.length = 0;
        clearTimeout(run.dispatchTimer);
        run.dispatchTimer = undefined;
      }
      changed(job.cluster);
    }
    return saved;
  }

  function persistDispatch(run, activity) {
    if (!batchDispatch) return persist(run.job, activity);
    run.dispatches.push({ activity, at: Date.now() });
    run.dispatchTimer ??= setTimeout(() => {
      run.dispatchTimer = undefined;
      try { persist(run.job); }
      catch (error) {
        run.failure = error.message;
        run.controller.abort();
      }
    }, dispatchCommitDelay);
  }

  function assigned(cluster, payload, worker, release) {
    const request = requests.get(payload.info?.reference);
    if (!request || request.run.job.cluster !== cluster || request.signal.aborted) return null;
    const { params, info } = payload;
    const { job, model } = request.run;
    if (!info.id || params.binary.ref !== model.ref ||
        JSON.stringify(params.args) !== JSON.stringify(request.args) || params.stdin !== request.stdin) return null;

    const { task } = request;
    if (task.status === "done" || task.attempts >= maxAttempts || Date.now() >= request.expires) return null;
    const retry = task.attempts > 0;
    const moved = Boolean(task.worker && task.worker !== worker.id);
    const previousId = task.worker;
    const previousWorker = task.workerName;
    task.attempts += 1;
    task.worker = worker.id;
    task.workerName = worker.name;
    task.status = "running";
    request.worker = worker;
    request.brokerTask = info.id;
    request.release = release;
    request.token = randomUUID();
    request.receivedAt = undefined;
    request.resultBytes = undefined;
    const leaseStarted = performance.now();
    store.reserve(job.id, task.number, request.token, worker.id, request.expires);
    request.leaseMs = ms(performance.now() - leaseStarted);
    job.peakAssignments[worker.id] = Math.max(job.peakAssignments[worker.id] ?? 0, worker.booked);
    if (moved) {
      job.reassignments += 1;
      job.recovery = { tile: task.number, from: previousWorker, to: worker.name, fromId: previousId, toId: worker.id, accepted: false };
    }
    persistDispatch(request.run, event(job, "dispatch", `${moved ? "Reassigned" : retry ? "Retried" : "Dispatched"} ${model.unit} ${task.number} to ${worker.name}.`, {
      tile: task.number, worker: worker.id, retry, moved, previousWorker,
    }));
    return task.number;
  }

  function disconnected(cluster, worker, references) {
    const run = active.get(cluster);
    if (!run || run.controller.signal.aborted) return;
    if (references.size) run.job.lossesByWorker[worker] = (run.job.lossesByWorker[worker] ?? 0) + references.size;
    if (run.limits?.has(worker) && (run.limits.get(worker) > 0)) {
      // Let the broker retry on any surviving, opted-in worker. Never enlarge a consented pool.
      run.limits = null;
      run.job.strategy.adjustments.push("A selected worker disconnected. Restored all consenting browser capacity for Wasimoff recovery.");
      projectCapacity(cluster);
      persist(run.job, event(run.job, "retry", "Adaptive placement widened after a worker disconnected."));
    }
    for (const reference of references) {
      const request = requests.get(reference);
      if (request?.run !== run || request.worker?.id !== worker || request.task.status !== "running") continue;
      const { task } = request;
      store.invalidate(run.job.id, task.number, request.token);
      request.token = undefined;
      task.status = "retrying";
      run.job.recovery = { tile: task.number, from: task.workerName, to: null, fromId: worker, accepted: false };
      persist(run.job, event(run.job, "retry", `Worker lost while processing ${run.model.unit} ${task.number}. Awaiting reassignment.`, { tile: task.number, worker }));
    }
  }

  async function executeTile(run, task) {
    const { job, controller, model } = run;
    const input = model.input(job.parameters, task);
    let invalid = 0;
    for (let attempt = 0; attempt < 3 && task.attempts < maxAttempts; attempt++) {
      controller.signal.throwIfAborted();
      if (attempt) await sleep(200, undefined, { signal: controller.signal });
      const reference = randomUUID();
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(tileDeadlineMs)]);
      const args = !attempt && job.acceleration ? [...model.args, job.acceleration] : model.args;
      const request = { run, task, reference, input, args, stdin: Buffer.from(input).toString("base64"), signal, expires: Date.now() + tileDeadlineMs };
      requests.set(reference, request);
      // Give the broker's native cancellation time to settle, then retire only the still-pending provider connection.
      const abort = () => setTimeout(() => request.release?.(), 350).unref();
      signal.addEventListener("abort", abort, { once: true });
      let output, timing, token;
      try {
        const { base } = await brokers.get(job.cluster);
        signal.throwIfAborted();
        const response = await fetch(base + "/api/client/wasimoff.v1.Tasks/RunWasip1", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Connect-Protocol-Version": "1" },
          signal,
          body: JSON.stringify({
            info: { reference, trace: {} },
            qos: { deadline: new Date(Date.now() + tileDeadlineMs - 1000).toISOString() },
            params: { binary: { ref: model.ref }, args, stdin: request.stdin },
          }),
        });
        const replyText = await response.text();
        const parseAt = performance.now();
        const message = JSON.parse(replyText);
        const replyJsonMs = ms(performance.now() - parseAt);
        if (!response.ok) throw new Error("Wasimoff rejected or timed out on a tile.");
        signal.throwIfAborted();
        if (typeof message.error === "string" && !message.ok) throw new Error("The provider could not execute its assignment.");
        if (!request.token || request.receivedAt === undefined) throw new Error("Result arrived without a current assignment receipt.");
        token = request.token;
        const receivedAt = request.receivedAt;
        const checkedAt = performance.now();
        output = verifyOutput(message, request, verifiers, strong);
        // Select after receipt so browser workers cannot predict a trusted replay.
        const audited = strong && randomInt(100) < 5;
        const auditMs = audited ? await auditOutput(audit, request, output.counts) : null;
        signal.throwIfAborted();
        if (token !== request.token || !eligible(job.cluster, request.worker.id)) throw new Error("Assignment is no longer authorized.");
        const trace = message.info.trace?.events;
        const gpuTiming = args.length === 2 && request.worker.gpu ? readGPUTiming(trace) : null;
        timing = { ...measureTile(trace, receivedAt - request.dispatchedAt),
          verificationMs: ms(performance.now() - checkedAt), persistenceMs: null, replyJsonMs,
          dispatchBytes: request.dispatchBytes ?? null, resultBytes: request.resultBytes ?? null, backend: "cpu", audited, auditMs,
          leaseMs: request.leaseMs, ...gpuTiming };
      } catch (error) {
        controller.signal.throwIfAborted();
        store.invalidate(job.id, task.number, token ?? request.token);
        if (error instanceof InvalidTile && request.worker) {
          workerResult(job.cluster, request.worker.id);
          invalid++;
        }
        if (invalid >= 2) {
          task.status = "failed";
          throw new Error(`${model.unit === "tile" ? "Tile" : "Batch"} ${task.number}: ${error.message}`);
        }
        if (!workerPool(job.cluster).some(({ sharingSlots }) => sharingSlots > 0)) throw new CapacityLost();
        task.status = "retrying";
        persist(job, event(job, "retry", `Retrying ${model.unit} ${task.number} after an unsuccessful attempt.`, { tile: task.number }));
        continue;
      } finally {
        requests.delete(reference);
        signal.removeEventListener("abort", abort);
      }

      const worker = request.worker;
      acceptOutput(run, task, worker, output, timing, token);
      return;
    }
    task.status = "failed";
    throw new Error(`Retry limit reached for ${model.unit} ${task.number}.`);
  }

  function acceptOutput(run, task, worker, output, timing, token) {
    const { job, model } = run;
    if (task.status === "done") return;
    const workerMs = timing.executionMs;
    const accepted = { ...task, status: "done", workerMs, timing, ordinal: job.completed + 1 };
    if (output.outcomes) accepted.outcomes = output.outcomes;
    const tiles = [...job.tiles];
    tiles[task.number - 1] = accepted;
    const next = { ...job, completed: accepted.ordinal, tiles, contributors: job.contributors.map((entry) => ({ ...entry })),
      elapsedMs: run.previousMs + Math.round(performance.now() - run.started) };
    const backend = timing.backend ?? "cpu";
    next.backends = { ...job.backends, [backend]: job.backends[backend] + 1 };
    if (job.statistics) {
      const started = performance.now();
      next.statistics = advanceStatistics(job.statistics, tiles);
      timing.aggregationMs = ms(performance.now() - started);
    }
    if (job.recovery?.tile === task.number) next.recovery = { ...job.recovery, accepted: true };
    const contribution = next.contributors.find((item) => item.id === worker.id);
    if (contribution) {
      contribution.tiles++;
      if (backend === "gpu") contribution.gpuTiles++;
      contribution.workerMs += workerMs ?? 0;
      if (workerMs !== null) contribution.timedTiles++;
    } else {
      next.contributors.push({ id: worker.id, name: worker.name, tiles: 1, gpuTiles: backend === "gpu" ? 1 : 0,
        workerMs: workerMs ?? 0, timedTiles: workerMs === null ? 0 : 1 });
    }
    const persistenceStart = performance.now();
    if (!persist(next, event(job, "return", `${model.unit[0].toUpperCase() + model.unit.slice(1)} ${task.number} returned by ${worker.name}.`, {
      worker: worker.id, tile: task.number, workerMs, backend,
    }), { number: task.number, counts: output.counts, token, worker: worker.id })) throw new Error("Work unit lease expired or was superseded.");
    timing.persistenceMs = ms(performance.now() - persistenceStart);
    Object.assign(job, next, { tiles: job.tiles });
    Object.assign(task, accepted);
  }

  async function executeLocal(run, task, lane) {
    const { job, model, controller } = run;
    controller.signal.throwIfAborted();
    const worker = { id: hostId, name: "Gateway workstation" };
    task.status = "running";
    task.worker = worker.id;
    task.workerName = worker.name;
    task.attempts++;
    const token = randomUUID();
    store.reserve(job.id, task.number, token, worker.id, Date.now() + deadlineMs);
    job.peakAssignments[worker.id] = Math.max(job.peakAssignments[worker.id] ?? 0, ++run.localBusy);
    persistDispatch(run, event(job, "dispatch", `Started ${model.unit} ${task.number} on the gateway workstation.`, { tile: task.number, worker: worker.id }));
    try {
      const { counts, elapsedMs } = await host.run(lane, { ref: model.ref, input: model.input(job.parameters, task), bytes: model.bytes(task) }, controller.signal);
      controller.signal.throwIfAborted();
      const checkedAt = performance.now();
      if (counts.length !== model.bytes(task)) throw new Error("Local kernel returned an invalid result length.");
      const outcomes = job.kind === "queue-risk" ? countOutcomes(counts) : undefined;
      acceptOutput(run, task, worker, { counts, outcomes }, { queueMs: null, executionMs: ms(elapsedMs), transportEstimateMs: null,
        verificationMs: ms(performance.now() - checkedAt), persistenceMs: null, dispatchBytes: 0, resultBytes: 0 }, token);
    } finally { run.localBusy--; }
  }

  async function execute(run, slots) {
    const { job, controller, model } = run;
    const local = job.strategy?.route === "local";
    const timer = setTimeout(() => { run.failure = "Workload exceeded its 90-second active execution limit."; controller.abort(); }, Math.max(1, deadlineMs - run.previousMs));
    const abortLocal = () => host.close();
    if (local) controller.signal.addEventListener("abort", abortLocal, { once: true });
    try {
      controller.signal.throwIfAborted();
      job.status = "running";
      persist(job);
      let next = 0;
      const consume = async (_, lane) => {
        try {
          while (!controller.signal.aborted && next < job.tiles.length) {
            const task = job.tiles[next++];
            if (task.status === "done") continue;
            if (local) {
              try { await executeLocal(run, task, lane); }
              catch (error) {
                controller.signal.throwIfAborted();
                if (task.attempts >= maxAttempts) throw error;
                task.status = "retrying";
                persist(job, event(job, "retry", `Restarting local execution for ${model.unit} ${task.number}.`, { tile: task.number }));
                await executeLocal(run, task, lane);
              }
            }
            else await executeTile(run, task);
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            if (error instanceof CapacityLost) run.suspended = true;
            else run.failure = error.message;
            controller.abort();
          }
        }
      };
      const fanout = job.strategy ? slots : Math.max(2, slots);
      await Promise.all(Array.from({ length: Math.min(maxRenderFanout, fanout, job.total) }, consume));
    } catch (error) {
      if (!controller.signal.aborted) run.failure = error.message;
    } finally {
      clearTimeout(timer);
      const suspended = !run.cancelRequested && (run.suspended || closing);
      job.finishedAt = suspended ? null : Date.now();
      job.elapsedMs = run.previousMs + Math.round(performance.now() - run.started);
      job.status = run.cancelRequested ? "cancelled" : suspended ? "waiting" : run.failure ? "failed"
        : job.completed === job.tiles.length ? "completed" : "failed";
      job.error = job.status === "failed" ? run.failure || `The workload did not receive every ${model.unit}.` : null;
      for (const task of job.tiles) if (task.status !== "done") task.status = suspended ? "queued" : task.status === "failed" ? "failed" : "cancelled";
      if (suspended) job.waitUntil ??= job.recoveryDeadline ?? Date.now() + recoveryMs;
      try {
        persist(job, event(job, suspended ? "retry" : job.status === "completed" ? "finished" : job.status, suspended
          ? "Checkpoint saved. Workload will resume when execution capacity returns." : job.status === "completed"
          ? `${model.name} completed with ${job.completed} verified ${model.units}.`
          : job.status === "cancelled" ? `${model.name} cancelled.` : job.error));
      } finally {
        clearTimeout(run.dispatchTimer);
        active.delete(job.cluster);
        if (suspended) waiting.set(job.cluster, job);
        if (local) {
          controller.signal.removeEventListener("abort", abortLocal);
          host.release(job.id);
        }
        if (run.limits) projectCapacity(job.cluster);
      }
    }
  }

  function launch(job, model, slots, resumed = false) {
    const run = { job, model, started: performance.now(), previousMs: job.elapsedMs, controller: new AbortController(), failure: null,
      cancelRequested: false, dispatches: [], dispatchTimer: undefined, localBusy: 0, limits: !resumed && job.strategy?.route === "distributed"
        ? new Map(job.strategy.participants.map(({ id, slots }) => [id, slots])) : null };
    if (job.strategy?.route === "local") host.claim(job.id);
    waiting.delete(job.cluster);
    active.set(job.cluster, run);
    if (run.limits) projectCapacity(job.cluster);
    changed(job.cluster);
    run.done = execute(run, slots).catch((error) => { active.delete(job.cluster); console.error("Render finalization:", String(error)); changed(job.cluster); });
    return run.done;
  }

  function resume() {
    if (closing) return;
    for (const [cluster, job] of waiting) {
      if (job.waitUntil <= Date.now() || (job.recoveries ?? 0) >= 8) {
        job.status = "failed";
        job.finishedAt = Date.now();
        job.error = "Recovery expired while waiting for execution capacity.";
        for (const task of job.tiles) if (task.status !== "done") task.status = "cancelled";
        persist(job, event(job, "failed", job.error));
        waiting.delete(cluster);
        continue;
      }
      const slots = job.strategy?.route === "local" ? Math.min(host.available()?.slots ?? 0, job.strategy.slots)
        : workerPool(cluster).reduce((sum, { slots }) => sum + slots, 0);
      if (!slots) continue;
      job.recoveries = (job.recoveries ?? 0) + 1;
      job.recoveryDeadline ??= job.waitUntil;
      job.waitUntil = null;
      if (job.strategy?.route === "distributed") job.strategy.adjustments.push("Resumed with the available consenting capacity.");
      persist(job, event(job, "retry", `Resuming from ${job.completed} committed ${workloads.get(job.kind).units}.`));
      void launch(job, workloads.get(job.kind), slots, true);
    }
  }

  return {
    active(cluster) { return active.has(cluster) || waiting.has(cluster); },
    resume,
    limit(cluster, worker) {
      const limits = active.get(cluster)?.limits;
      return limits ? limits.get(worker) ?? 0 : undefined;
    },
    assigned,
    sent(reference, bytes) {
      const request = requests.get(reference);
      if (request) {
        request.dispatchedAt = performance.now();
        request.dispatchBytes = bytes;
      }
    },
    returned(reference, worker, bytes) {
      const request = requests.get(reference);
      if (request?.worker?.id === worker) {
        request.receivedAt = performance.now();
        request.resultBytes = bytes;
      }
    },
    disconnected,
    start(cluster, input) {
      if (active.has(cluster) || waiting.has(cluster) || referenceRunning(cluster)) throw problem(409, "This cluster already has an active workload.");
      if (!input || typeof input !== "object" || Array.isArray(input)) throw problem(400, "Supply workload parameters.");
      const kind = input.kind ?? "mandelbrot";
      const model = workloads.get(kind);
      if (!model) throw problem(400, "Choose a supported workload.");
      const strategy = input.strategy ?? "fixed";
      if (!["fixed", "adaptive", "local"].includes(strategy)) throw problem(400, "Choose a supported execution strategy.");
      if (kind === "voxel-chunk" && strategy !== "fixed") throw problem(400, "Terrain placement is selected by the playground.");
      const acceleration = input.acceleration ?? "cpu";
      if (!accelerationModes.includes(acceleration) || (kind !== "queue-risk" && acceleration !== "cpu")) {
        throw problem(400, "Choose an accelerator supported by this workload.");
      }
      const planningStarted = performance.now();
      const workers = workerPool(cluster);
      const available = workers.reduce((sum, { slots }) => sum + slots, 0);
      const planned = strategy === "fixed" ? null : chooseStrategy({ kind, input, model, workers, local: host.available(),
        history: store.recentDetails(cluster), forceLocal: strategy === "local", acceleration });
      if (planned) planned.decision.selectionMs = performance.now() - planningStarted;
      if (strategy === "local" && !host.available()) throw problem(409, "The gateway workstation is already running another workload.");
      if (strategy !== "fixed" && !planned) throw problem(400, "No execution plan fits the parameters and available capacity.");
      const parameters = planned?.parameters ?? model.parameters(input);
      if (!parameters) throw problem(400, kind === "queue-risk" ? "Choose valid simulation parameters within the replication and batch limits."
        : kind === "voxel-chunk" ? "Choose a valid seed, preset and up to 25 distinct terrain chunks."
          : "Choose a supported scene, resolution and partition within the render limits.");
      const slots = planned?.decision.slots ?? available;
      if (!slots) throw problem(409, "Start sharing on a browser first.");
      const tiles = model.partition(parameters).map((item) => ({
        ...item, status: "queued", worker: null, workerName: null, attempts: 0, ordinal: null, workerMs: null,
      }));
      const job = { id: randomUUID(), cluster, kind, parameters, status: "queued", created: Date.now(),
        total: tiles.length, completed: 0, reassignments: 0, elapsedMs: 0, finishedAt: null, error: null, contributors: [], tiles,
        durable: true, persistence: { writes: 1, coalescedDispatches: 0 }, peakAssignments: {}, lossesByWorker: {}, backends: { cpu: 0, gpu: 0 } };
      if (acceleration !== "cpu" && (strategy === "fixed" || planned?.decision.allowGPU)) job.acceleration = acceleration;
      if (kind !== "voxel-chunk") job.costProfile = costProfile(kind, parameters, tiles, planned?.decision.route ?? "distributed",
        planned?.decision.participants ?? workers.filter((entry) => entry.slots > 0));
      if (planned) job.strategy = planned.decision;
      if (kind === "queue-risk") job.statistics = emptyStatistics();
      store.create(job, event(job, "queued", `${model.name} queued with ${tiles.length} ${model.units}.`));
      void launch(job, model, slots);
      return { id: job.id };
    },
    cancel(cluster, id) {
      const run = active.get(cluster);
      const parked = waiting.get(cluster);
      if (parked?.id === id) {
        parked.status = "cancelled";
        parked.finishedAt = Date.now();
        for (const task of parked.tiles) if (task.status !== "done") task.status = "cancelled";
        persist(parked, event(parked, "cancelled", "Waiting workload cancelled."));
        waiting.delete(cluster);
        return;
      }
      if (!run || run.job.id !== id) throw problem(409, "This render is no longer active.");
      if (!run.controller.signal.aborted) {
        run.cancelRequested = true;
        run.job.status = "cancelling";
        run.controller.abort();
        persist(run.job, event(run.job, "cancelling", "Cancellation requested. No further tiles will be accepted."));
      }
    },
    close() {
      closing = true;
      const runs = [...active.values()];
      for (const run of runs) {
        run.controller.abort();
      }
      return Promise.all(runs.map(({ done }) => done));
    },
  };
}

export function renderDownload(job, rows) {
  if (job.status !== "completed" || rows.length !== job.total) throw problem(409, "The render must finish before downloading.");
  const { width, height, iterations } = job.parameters;
  const image = new PNG.PNG({ width, height });
  for (const { number, counts } of rows) {
    if (job.kind === "ray-trace") {
      placeRGBA(image.data, width, job.tiles[number - 1], counts);
      continue;
    }
    const { x, y, width: tileWidth, height: tileHeight } = job.tiles[number - 1];
    const colors = Buffer.from(colorTile(counts, iterations));
    for (let row = 0; row < tileHeight; row++) {
      const from = row * tileWidth * 4;
      colors.copy(image.data, ((y + row) * width + x) * 4, from, from + tileWidth * 4);
    }
  }
  return PNG.PNG.sync.write(image);
}
