import { tileSizes } from "../shared/mandelbrot.mjs";
import { batchSizes } from "../shared/queue-simulation.mjs";
import { maxRenderFanout } from "../shared/capacity.mjs";
import { capacitySignature, calibrateService, serviceSample } from "./strategy-calibration.mjs";
import { gpuCost } from "../shared/gpu-policy.mjs";
import { rayEdges } from "../shared/ray-scene.mjs";

export const strategyVersion = "finish-time-v2";

export function costProfile(kind, parameters, tasks, route, group) {
  return { route, signature: capacitySignature(group), slots: group.reduce((sum, worker) => sum + worker.slots, 0),
    shape: kind === "queue-risk" ? `queue/${parameters.servers}` : `${kind}/${parameters.scene}`,
    grain: kind === "queue-risk" ? parameters.batchSize : parameters.tileSize, units: tasks.length,
    work: tasks.reduce((sum, task) => sum + workOf(kind, parameters, task), 0) };
}

export function workOf(kind, parameters, task) {
  if (kind === "queue-risk") return task.count * parameters.arrivals * (parameters.servers + 1) / 5;
  if (kind === "ray-trace") return task.width * task.height * parameters.samples * parameters.depth;
  const density = { overview: .15, valley: .65, spiral: .1 }[parameters.scene];
  return task.width * task.height * parameters.iterations * density;
}

const median = (values, fallback) => values.length ? values.sort((a, b) => a - b)[values.length >> 1] : fallback;

export function estimateProfiles(kind, history) {
  const profiles = new Map();
  let persistence = [];
  for (const job of history.filter((run) => run.kind === kind)) {
    for (const task of job.tiles) {
      if (!task.worker) continue;
      let profile = profiles.get(task.worker);
      if (!profile) profiles.set(task.worker, profile = { rates: [], transport: [], accepted: 0, losses: 0 });
      if (task.status === "done") {
        profile.accepted++;
        const execution = task.timing?.executionMs;
        if (execution >= .2 && task.timing?.backend !== "gpu") {
          const rate = workOf(kind, job.parameters, task) / execution;
          const concurrency = job.peakAssignments?.[task.worker] || 1;
          profile.rates.push(rate * (1 + .07 * (concurrency - 1)));
        }
        if (task.timing?.transportEstimateMs != null) profile.transport.push(task.timing.transportEstimateMs);
        if (task.timing?.persistenceMs != null) persistence.push(task.timing.persistenceMs);
      }
    }
    // Attribute a known handoff to the departing device, not the worker that saved the result.
    const lost = job.lossesByWorker ?? {};
    for (const [id, count] of Object.entries(lost)) {
      let profile = profiles.get(id);
      if (!profile) profiles.set(id, profile = { rates: [], transport: [], accepted: 0, losses: 0 });
      profile.losses += count;
    }
  }
  return {
    devices: new Map([...profiles].map(([id, p]) => [id, {
      rate: median(p.rates, null), transportMs: median(p.transport, null), samples: p.rates.length,
      reliability: (p.accepted + 12) / (p.accepted + 12 + p.losses),
    }])),
    persistenceMs: median(persistence, 1.8),
  };
}

function allocationOptions(devices, gpuHeavy) {
  const groups = new Map();
  function add(allocation) {
    if (!allocation.length) return;
    let remaining = maxRenderFanout;
    const capped = allocation.flatMap((entry) => {
      const slots = Math.min(entry.slots, remaining);
      remaining -= slots;
      return slots ? [{ ...entry, slots }] : [];
    });
    groups.set(capacitySignature(capped), capped);
  }
  const orders = [devices];
  if (gpuHeavy && devices.some((worker) => worker.gpu)) {
    const advantage = (worker) => {
      const cost = gpuCost(worker.gpu, gpuHeavy, 512);
      return cost ? Math.max(0, cost.cpuMs / cost.gpuMs - 1) : 0;
    };
    orders.push([...devices].sort((a, b) => advantage(b) - advantage(a)));
  }
  for (const order of orders) {
    for (const fraction of [0, .5, .75, 1]) {
      const choices = order.map((device) => ({ ...device, slots: Math.max(1, Math.ceil(device.slots * fraction)) }));
      for (let n = 1; n <= choices.length; n++) add(choices.slice(0, n));
    }
  }
  return [...groups.values()];
}

function estimate(kind, parameters, tasks, group, route, persistenceMs, startupMs) {
  // List scheduling estimates the earliest finishing slot. Wasimoff makes actual dispatch decisions.
  const lanes = group.flatMap((device) => Array.from({ length: device.slots }, (_, index) => ({
    at: 0, rate: device.rate * device.reliability / (1 + .07 * (device.slots - 1)),
    transfer: route === "distributed" ? device.transportMs : .4, gpu: index === 0 ? device.gpu : null,
  })));
  const arrivals = [];
  for (const task of tasks) {
    const work = workOf(kind, parameters, task);
    let lane, done = Infinity;
    for (const candidate of lanes) {
      const gpu = candidate.gpu && gpuCost(candidate.gpu, parameters.arrivals, task.count);
      const duration = gpu && gpu.gpuMs < gpu.cpuMs * .85 ? Math.min(work / candidate.rate, gpu.gpuMs) : work / candidate.rate;
      const finish = candidate.at + duration + candidate.transfer;
      if (finish < done) { done = finish; lane = candidate; }
    }
    lane.at = done;
    arrivals.push(done);
  }
  let committed = 0;
  for (const arrival of arrivals.sort((a, b) => a - b)) committed = Math.max(committed, arrival) + persistenceMs;
  return startupMs + committed;
}

export function standardSimulationEstimate(parameters, tasks, slots) {
  return estimate("queue-risk", parameters, tasks, [{ slots, rate: 26_000, reliability: 1, transportMs: 3 }],
    "distributed", 1.8, 14);
}

export function chooseStrategy({ kind, input, model, workers, local, history, forceLocal = false, acceleration = "cpu" }) {
  const started = performance.now();
  const { devices, persistenceMs } = estimateProfiles(kind, history);
  const priorRate = kind === "queue-risk" ? 26_000 : kind === "ray-trace" ? 15_000 : 600_000;
  const records = history.filter((job) => job.status === "completed" && !job.reassignments && !job.strategy?.adjustments.length);
  const sampleOf = (job) => serviceSample({ elapsedMs: job.elapsedMs, profile: job.costProfile, timings: job.tiles.map((tile) => tile.timing?.executionMs) });
  const samples = records.filter((job) => !job.acceleration).map(sampleOf);
  const mixedSamples = records.filter((job) => job.backends?.gpu > 0).map(sampleOf);
  function profile(worker, route) {
    const measured = devices.get(worker.id);
    const rate = priorRate * (route === "local" ? 2 : worker.kind === "mobile" ? .65 : 1);
    const weight = Math.min((measured?.samples ?? 0) / 12, .9);
    const observedRate = Math.min(priorRate * 16, Math.max(priorRate / 16, measured?.rate ?? rate));
    return { id: worker.id, name: worker.name, slots: worker.slots, samples: measured?.samples ?? 0,
      gpu: acceleration !== "cpu" && kind === "queue-risk" ? worker.gpu : null,
      rate: rate * (1 - weight) + observedRate * weight,
      reliability: measured?.reliability ?? 1,
      transportMs: Math.max(2, Math.min(measured?.transportMs ?? 3, 500), Math.min(worker.rttMs ?? 8, 200)) };
  }
  const remote = workers.filter(({ slots }) => slots > 0).map((worker) => profile(worker, "distributed"))
    .sort((a, b) => b.rate * b.reliability / (1 + b.transportMs / 20) - a.rate * a.reliability / (1 + a.transportMs / 20));
  const plans = { local: null, distributed: null };
  const remoteGroups = allocationOptions(remote, kind === "queue-risk" && acceleration !== "cpu" ? input.arrivals : 0);
  const localGroups = local?.slots ? [...new Set([1, Math.min(4, local.slots), Math.min(8, local.slots), local.slots])]
    .map((slots) => [profile({ ...local, slots }, "local")]) : [];
  const partitionKey = kind === "queue-risk" ? "batchSize" : "tileSize";
  for (const granularity of (kind === "queue-risk" ? batchSizes : kind === "ray-trace" ? rayEdges : tileSizes)) {
    const parameters = model.parameters({ ...input, [partitionKey]: granularity });
    if (!parameters) continue;
    const tasks = model.partition(parameters);
    for (const [route, options] of [["local", localGroups], ["distributed", remoteGroups]]) {
      for (const group of options) {
        const used = group.reduce((n, { slots }) => n + slots, 0);
        if (used > tasks.length) continue;
        const startup = route === "local" ? (used > local.warmSlots ? 40 + 6 * (used - local.warmSlots) : 8) : 14;
        const cost = costProfile(kind, parameters, tasks, route, group);
        const mayUseGPU = route === "distributed" && group.some(({ gpu }) => {
          const measured = gpuCost(gpu, parameters.arrivals, granularity);
          return measured && measured.gpuMs < measured.cpuMs * .85;
        });
        const cpu = calibrateService(estimate(kind, parameters, tasks, group.map((device) => ({ ...device, gpu: null })),
          route, persistenceMs, startup), cost, samples);
        const mixed = mayUseGPU ? calibrateService(estimate(kind, parameters, tasks, group, route, persistenceMs, startup), cost, mixedSamples) : null;
        // When comparable wall times exist, require some margin over the CPU-only route.
        const allowGPU = Boolean(mixed && (acceleration === "prefer-gpu" || (!cpu.samples || !mixed.samples) || mixed.ms < cpu.ms * .92));
        const calibrated = allowGPU ? mixed : cpu;
        const predictedMs = calibrated.ms;
        const existing = plans[route];
        if (!existing || predictedMs < existing.predictedMs * .98) {
          plans[route] = { route, parameters, unitSize: granularity, workUnits: tasks.length, slots: used,
            participants: group.map(({ id, name, slots, samples, transportMs, reliability, rate, gpu }) => {
              const cost = gpuCost(gpu, parameters.arrivals, granularity);
              return { id, name, slots, samples, transportMs, reliability, rate: Math.round(rate), gpuEligible: Boolean(allowGPU && cost && cost.gpuMs < cost.cpuMs * .85) };
            }), predictedMs, calibrationSamples: calibrated.samples, allowGPU };
        }
      }
    }
  }
  // A small predicted network advantage is too uncertain to justify offloading.
  const chosen = !forceLocal && plans.distributed && (!plans.local || plans.distributed.predictedMs < plans.local.predictedMs * .85)
    ? plans.distributed : plans.local;
  if (!chosen) return null;
  const { parameters, ...selected } = chosen;
  return { parameters, decision: { ...selected, version: strategyVersion, selectionMs: performance.now() - started,
    alternatives: Object.values(plans).filter(Boolean).map(({ route, predictedMs, slots, unitSize }) => ({ route, predictedMs, slots, unitSize })),
    reason: forceLocal ? "Operator selected execution on the gateway workstation." : !plans.local ? "The host CPU pool is unavailable." : !plans.distributed ? "No admitted browser has available capacity."
      : chosen.route === "distributed" ? "Predicted finish is at least 15% sooner on the selected browsers."
        : "The remote estimate offers too little margin to justify offloading.", adjustments: [] } };
}
