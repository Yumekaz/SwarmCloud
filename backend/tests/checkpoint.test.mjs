import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { decodeEnvelope, Replies, resources, taskPayload, taskReplyMatches, types } from "../wasimoff-wire.mts";
import { measureTile, traceSpan } from "../../shared/render-timings.mts";
import { renderStore } from "../render-store.mjs";
import { benchmarkCatalog } from "../benchmark-catalog.mjs";
import { fileURLToPath } from "node:url";
import { acceptsTile, partition, renderParameters, tileInput } from "../../shared/mandelbrot.mjs";
import { packTileBatch, unpackTileBatch } from "../../shared/tile-batch.mjs";
import { slotPolicy } from "../../shared/capacity.mjs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import wabt from "wabt";
import { acceptsSimulation, defaultSimulation, simulationParameters, simulationInput, partitionSimulation,
  countOutcomes, emptyStatistics, advanceStatistics, simulationRef, wilson } from "../../shared/queue-simulation.mjs";
import { openWasiKernel } from "../../shared/wasi-kernel.mjs";
import { chooseStrategy } from "../strategy.mjs";
import { hostId } from "../host-pool.mjs";
import { calibrateService, serviceSample } from "../strategy-calibration.mjs";
import { gpuBenchmarkProfile, gpuCost, gpuTracePrefix, readGPUTiming } from "../../shared/gpu-policy.mjs";
import { acceptsRay, defaultRay, rayInput, rayParameters } from "../../shared/ray-scene.mjs";
import { acceptsVoxel, partitionVoxel, voxelInput, voxelParameters, voxelWindow } from "../../shared/voxel-world.mjs";
import { workloadHistoryLimit } from "../../shared/cluster-policy.mjs";

test("workload history prunes only the oldest run and keeps separate terrain and cluster budgets", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE clusters (id TEXT PRIMARY KEY); INSERT INTO clusters VALUES ('a'), ('b');");
    const store = renderStore(db, () => {});
    const add = (cluster, id, kind, created) => {
      const job = { id, cluster, kind, created, completed: 1, status: "completed", tiles: [] };
      store.create(job);
      assert(store.save(job, { number: 1, counts: Uint8Array.of(1, 0) }));
    };
    for (let index = 1; index <= workloadHistoryLimit; index++) add("a", "run-" + index, "mandelbrot", index);
    add("a", "terrain", "voxel-chunk", 20);
    add("b", "other-cluster", "mandelbrot", 20);
    assert.equal(store.all("run-1").length, 1);
    add("a", "next", "ray-trace", 21);
    assert.equal(store.list("a").length, workloadHistoryLimit);
    assert.equal(store.get("a", "run-1"), null);
    assert.equal(store.all("run-1").length, 0);
    assert.equal(store.all("run-2").length, 1);
    assert.equal(store.latestTerrain("a").id, "terrain");
    assert.equal(store.get("b", "other-cluster").id, "other-cluster");
  } finally { db.close(); }
});

const payload = (name, fields = {}) => ({ "@type": "wasimoff/" + name, ...fields });
const response = (sequence, name) => decodeEnvelope(JSON.stringify({
  type: "Response", sequence, payload: payload(name),
}));

test("benchmark archive keeps strong, bounded and earlier verification sessions separate", async () => {
  const emptyRuntime = fileURLToPath(new URL("../../docs/benchmark-evidence/phase-5a", import.meta.url));
  const reports = await benchmarkCatalog(emptyRuntime);
  const early = reports.find((report) => report.session === "archive/phase-4b/gpu-paired-extended");
  const full = reports.find((report) => report.session === "archive/phase-4c/mixed-recheck");
  const bounded = reports.find((report) => report.session === "archive/phase-4c/mixed-bounded-recheck");
  assert(early && full && bounded);
  assert.equal(early.provenance.commit, null);
  assert.notEqual(full.provenance.verification, bounded.provenance.verification);
  const candidate = reports.find((report) => report.session === "archive/phase-5a/lab-strong");
  assert(candidate?.provenance.commit);
  assert.match(candidate.provenance.cohort, /One physical laptop/);
});

test("terrain policy bounds seeds and unique signed chunk coordinates and keeps probes private", () => {
  const center = { x: -1, z: -1 };
  const request = { seed: 0xffffffff, preset: "basin", chunks: voxelWindow(center, 2) };
  const accepted = voxelParameters(request);
  assert(accepted);
  assert.equal(partitionVoxel(accepted).length, 25);
  assert.deepEqual(partitionVoxel(accepted)[0], { ...center, number: 1 });
  assert(acceptsVoxel(voxelInput(accepted, center)));
  assert(!acceptsVoxel(voxelInput(accepted, center, 255)));
  assert(!acceptsVoxel(voxelInput(accepted, { x: -2048, z: 0 })));
  assert.equal(voxelParameters({ ...request, seed: 2 ** 32 }), null);
  assert.equal(voxelParameters({ ...request, chunks: [center, center] }), null);
  assert.equal(voxelParameters({ ...request, chunks: voxelWindow(center, 3) }), null);
});

test("ray task policy limits scene, geometry, sampling work and binary shape", () => {
  const high = { ...defaultRay, width: 1024, height: 640, samples: 64, depth: 8, tileSize: 96 };
  assert(rayParameters(high));
  assert(acceptsRay(rayInput(high, { x: 960, y: 576, width: 64, height: 64 })));
  assert(!acceptsRay(rayInput(high, { x: 961, y: 576, width: 63, height: 64 })));
  assert(!acceptsRay(rayInput({ ...high, scene: 2 }, { x: 960, y: 576, width: 64, height: 64 })));
  assert.equal(rayParameters({ ...high, tileSize: 32 }), null);
  assert.equal(rayParameters({ ...high, samples: 65 }), null);
});

function referenceQueueTrial(model, replication) {
  const multiplier = 6364136223846793005n;
  const stream = ((BigInt(model.seed) * 65536n + BigInt(replication)) * 2n) + 1n;
  let state = BigInt.asUintN(64, (stream + 42n) * multiplier + stream);
  function next() {
    const shift = Number(state >> 59n);
    const bits = Number(BigInt.asUintN(32, (state ^ (state >> 18n)) >> 27n));
    state = BigInt.asUintN(64, state * multiplier + stream);
    return ((bits >>> shift) | (bits << ((32 - shift) % 32))) >>> 0;
  }
  const mean = model.demand - 10 + next() % 32;
  const pools = [Array(model.servers).fill(0), Array(model.servers + 2).fill(0)];
  const misses = [0, 0];
  let arrival = 0;
  for (let i = 0; i < model.arrivals; i++) {
    const interval = i >= model.arrivals / 4 && i < model.arrivals * 3 / 4 ? Math.floor(mean / 2) : mean;
    arrival += 1 + Math.floor((next() % 256) * interval / 128);
    const draw = next();
    const duration = 15 + draw % 64 + (Math.floor(draw / 64) % 8 === 0 ? 120 : 0);
    pools.forEach((pool, scenario) => {
      const free = Math.min(...pool);
      const finish = Math.max(free, arrival) + duration;
      pool[pool.indexOf(free)] = finish;
      if (finish - arrival > model.targetMs) misses[scenario]++;
    });
  }
  return Number(misses[0] / model.arrivals > .05) + 2 * Number(misses[1] / model.arrivals > .05);
}

test("the pinned simulation matches independent paired FCFS outcomes and is invariant to batching", async () => {
  const source = await readFile(new URL("../kernels/queue-simulation.wat", import.meta.url), "utf8");
  const parsed = (await wabt()).parseWat("queue-simulation.wat", source);
  const bytes = parsed.toBinary({ write_debug_names: false }).buffer;
  parsed.destroy();
  assert.equal("sha256:" + createHash("sha256").update(bytes).digest("hex"), simulationRef);
  const execute = openWasiKernel(await WebAssembly.compile(bytes));
  const model = { ...defaultSimulation, arrivals: 2048, replications: 64, batchSize: 16, seed: 0xffffffff };
  const batched = partitionSimulation(model).flatMap((task) => {
    const input = simulationInput(model, task);
    assert(acceptsSimulation(input));
    return [...execute(input, task.count)];
  });
  assert.deepEqual(batched, Array.from({ length: 64 }, (_, index) => referenceQueueTrial(model, index)));
  assert.deepEqual(batched, [...execute(simulationInput(model, { first: 0, count: 64 }), 64)]);
  assert.notDeepEqual(batched, [...execute(simulationInput({ ...model, seed: 0 }, { first: 0, count: 64 }), 64)]);
  assert(simulationParameters({ ...model, arrivals: 32768, batchSize: 512, replications: 32768 }));
  assert.equal(simulationParameters({ ...model, arrivals: 32768, batchSize: 1024, replications: 8192 }), null);
  assert(!acceptsSimulation(simulationInput(model, { first: 1, count: 16 })));
});

test("adaptive placement uses bounded historical throughput and excludes a high-latency unreliable provider", () => {
  const model = { parameters: simulationParameters, partition: partitionSimulation };
  const input = { ...defaultSimulation, replications: 16384, arrivals: 32768 };
  const valid = simulationParameters({ ...input, batchSize: 256 });
  const history = [{ kind: "queue-risk", parameters: valid, lossesByWorker: { poor: 120 }, peakAssignments: { fast: 8 },
    tiles: Array.from({ length: 20 }, () => ({ count: 256, worker: "fast", status: "done", timing: { executionMs: 23, transportEstimateMs: 3 } })) }];
  const workers = [{ id: "fast", name: "Fast", slots: 8, rttMs: 2 }, { id: "poor", name: "Poor", slots: 2, rttMs: 500 }];
  const local = { id: hostId, name: "Gateway workstation", slots: 4, warmSlots: 4 };
  const { decision, parameters } = chooseStrategy({ kind: "queue-risk", input, model, workers, local, history });
  assert.equal(decision.route, "distributed");
  assert.equal(parameters.replications, input.replications);
  assert.equal(parameters.arrivals, input.arrivals);
  assert.deepEqual(decision.participants.map(({ id }) => id), ["fast"]);
  assert(decision.slots <= 8);
  const offline = chooseStrategy({ kind: "queue-risk", input, model, workers: [], local, history });
  assert.equal(offline.decision.route, "local");
  assert(offline.decision.slots <= local.slots);
  assert.equal(chooseStrategy({ kind: "queue-risk", input, model, workers: [], local: null, history }), null);
});

test("service calibration uses only comparable capacity, partitions and sufficient timing coverage", () => {
  const profile = { route: "distributed", signature: "p:4", slots: 4, shape: "queue/4", grain: 128, units: 8, work: 1000 };
  const sparse = serviceSample({ elapsedMs: 150, profile, timings: [10, 10] });
  assert.equal(sparse, null);
  const completed = serviceSample({ elapsedMs: 150, profile, timings: Array(8).fill(10) });
  assert.equal(completed.computeMs, 20);
  assert.deepEqual(calibrateService(70, profile, [completed, { ...completed, signature: "p:2" }]), { ms: 70, samples: 0 });
  const forecast = calibrateService(70, profile, [completed, completed]);
  assert.equal(forecast.samples, 2);
  assert(forecast.ms > 70 && forecast.ms < 150);
});

test("GPU readiness and timing accept only bounded hardware benchmark reports", () => {
  const sample = { cpuMs: 120, gpuMs: 30, firstMs: 40, computeMs: null, readbackMs: 1 };
  const raw = { adapter: { fallback: false, vendor: "amd" }, setupMs: 70, compileMs: 30,
    samples: [{ ...sample, arrivals: 8192, count: 128 }, { ...sample, arrivals: 32768, count: 512 }] };
  const profile = gpuBenchmarkProfile(raw);
  assert(profile);
  assert.equal(gpuBenchmarkProfile({ ...raw, adapter: { fallback: true } }), null);
  assert.equal(gpuCost(profile, 2048, 512), null);
  assert.deepEqual(gpuCost(profile, 32768, 512), { cpuMs: 120, gpuMs: 30 });
  const marker = { event: "ProviderWorkerDone", details: gpuTracePrefix + JSON.stringify({ computeMs: null, readbackMs: 2, setupMs: 3 }) };
  assert.equal(readGPUTiming([marker]).backend, "gpu");
  assert.equal(readGPUTiming([{ ...marker, details: gpuTracePrefix + '{"computeMs":-1,"readbackMs":4,"setupMs":1}' }]), null);
});

test("progressive simulation statistics ignore out-of-order batches until their prefix is complete", () => {
  const empty = emptyStatistics();
  const last = { outcomes: countOutcomes(Uint8Array.of(1, 3)) };
  assert.equal(advanceStatistics(empty, [{}, last]), empty);
  const first = { outcomes: countOutcomes(Uint8Array.of(0, 1)) };
  const aggregate = advanceStatistics(empty, [first, last]);
  assert.deepEqual(aggregate, { n: 4, baseline: 3, expanded: 1, next: 2, checkpoints: [first.outcomes, { n: 4, baseline: 3, expanded: 1 }] });
  assert.equal(wilson(0, 64).lower, 0);
  assert.equal(wilson(64, 64).upper, 1);
  assert.throws(() => countOutcomes(Uint8Array.of(2)));
});

test("every supported grid covers the identical image and rejects out-of-bounds tile settings", () => {
  for (const tileSize of [32, 64, 96, 128]) {
    const parameters = renderParameters({ width: 400, height: 256, scene: "overview", iterations: 320, tileSize });
    assert(parameters);
    const coverage = new Uint8Array(parameters.width * parameters.height);
    for (const tile of partition(parameters)) {
      const bytes = tileInput(parameters, tile);
      assert(acceptsTile(bytes));
      for (let y = tile.y; y < tile.y + tile.height; y++) {
        for (let x = tile.x; x < tile.x + tile.width; x++) coverage[y * parameters.width + x]++;
      }
      new DataView(bytes.buffer).setUint32(20, 16, true);
      assert(!acceptsTile(bytes));
    }
    assert(coverage.every((value) => value === 1));
  }
  assert.equal(renderParameters({ width: 1024, height: 768, scene: "valley", iterations: 480, tileSize: 32 }), null);
});

test("pinned Wasimoff JSON envelopes validate sequence, names and capacity", () => {
  assert.equal(decodeEnvelope("{bad"), null);
  assert.equal(decodeEnvelope('{"type":"Event","payload":[] }'), null);
  assert.equal(decodeEnvelope(JSON.stringify({ type: "Request", sequence: "18446744073709551616", payload: payload(types.run) })), null);
  assert.equal(decodeEnvelope(JSON.stringify({ type: "Request", sequence: 999, payload: payload(types.run) })), null);
  const event = decodeEnvelope(JSON.stringify({ type: "Event", payload: payload(types.resources, { concurrency: 1 }) }));
  assert.equal(event.sequence, "0");
  assert.deepEqual(resources(event.payload), { slots: 1, busy: 0 });
  assert.equal(resources({ concurrency: 0, tasks: 1 }), null);
  assert.equal(resources({ concurrency: "1" }), null);
  assert.equal(resources({ concurrency: 3, tasks: 2 }, 2), null);
  assert.equal(resources({ concurrency: 2, tasks: 1.5 }, 2), null);
  assert.deepEqual(resources({ concurrency: 3, tasks: 2 }, 3), { slots: 3, busy: 2 });
  const task = { info: { id: "5", reference: "render-id" }, params: { binary: { ref: "hash" }, stdin: "AQ==", args: ["fixed"] } };
  assert.deepEqual(taskPayload(task), task);
  assert.equal(taskPayload({ ...task, params: { ...task.params, envs: { sensitive: "value" } } }), null);
  assert.equal(taskPayload({ ...task, params: { ...task.params, binary: { ref: "hash", blob: "AQ==" } } }), null);
});

test("slot defaults and limits reserve headroom and treat unknown capacity conservatively", () => {
  assert.deepEqual(slotPolicy({ kind: "computer", threads: 16, memoryGiB: 8 }), { recommended: 2, maximum: 12 });
  assert.deepEqual(slotPolicy({ kind: "computer", threads: 4 }), { recommended: 1, maximum: 3 });
  assert.deepEqual(slotPolicy({ kind: "computer", threads: 8, memoryGiB: 2 }), { recommended: 1, maximum: 2 });
  assert.deepEqual(slotPolicy({ kind: "mobile", threads: 8 }), { recommended: 1, maximum: 2 });
  assert.deepEqual(slotPolicy({ kind: "mobile", threads: 8, memoryGiB: 2 }), { recommended: 1, maximum: 1 });
  assert.deepEqual(slotPolicy({ kind: "browser", threads: 8 }), { recommended: 1, maximum: 1 });
});

test("reply ownership fences malformed, duplicate and mismatched responses", () => {
  const pending = new Replies();
  const entry = { response: types.result, assignment: { number: 1, reference: "r" } };
  assert(pending.open("10", entry));
  assert(!pending.open("10", entry));
  assert.equal(pending.take(response("10", types.files)).kind, "invalid");
  assert(pending.has("10", entry));
  assert.equal(pending.take(response("10", types.result)).kind, "accepted");
  assert.equal(pending.take(response("10", types.result)).kind, "duplicate");
  assert(!pending.open("10", entry));
  assert.equal(pending.take(response("11", types.result)).kind, "invalid");
  assert(!pending.has("10", entry));
  assert.deepEqual(decodeEnvelope('{"type":"Response","error":"expired","sequence":"12"}'),
    { type: "Response", sequence: "12", error: "expired" });
});

test("concurrent assignments release their own sequence even when replies arrive out of order", () => {
  const pending = new Replies();
  const entries = [1, 2, 3].map((number) => ({ response: types.result, assignment: { number, reference: String(number) } }));
  for (const entry of entries) assert(pending.open(entry.assignment.reference, entry));
  assert.deepEqual(pending.take(response("3", types.result)), { kind: "accepted", entry: entries[2] });
  assert.equal(pending.take(response("3", types.result)).kind, "duplicate");
  assert(pending.has("1", entries[0]));
  assert(pending.has("2", entries[1]));
  assert.deepEqual(pending.take(response("2", types.result)), { kind: "accepted", entry: entries[1] });
  assert.deepEqual(pending.take(response("1", types.result)), { kind: "accepted", entry: entries[0] });
});

test("worker replies must retain their assigned identity and bounded trace", () => {
  const assignment = { reference: "r", brokerTask: "7" };
  const frame = { type: "Response", sequence: "2", payload: { info: { reference: "r", id: "7", trace: { events: [] } } } };
  assert(taskReplyMatches(frame, assignment));
  assert(!taskReplyMatches(frame, { ...assignment, brokerTask: "8" }));
  frame.payload.info.trace.events = Array(65).fill({});
  assert(!taskReplyMatches(frame, assignment));
});

test("timing spans use one clock and represent missing evidence as null", () => {
  const trace = [
    { event: "BrokerQueueTask", unixnano: "100000000" }, { event: "BrokerTransmitProviderTask", unixnano: "105000000" },
    { event: "ProviderTaskReceived", unixnano: "1000000" }, { event: "ProviderTransmitResult", unixnano: "7000000" },
    { event: "ProviderWorkerExecute", unixnano: "4000000" }, { event: "ProviderWorkerDone", unixnano: "6000000" },
  ];
  assert.deepEqual(measureTile(trace, 10), { queueMs: 5, executionMs: 2, transportEstimateMs: 4 });
  assert.equal(measureTile(trace, 5).transportEstimateMs, null);
  assert.equal(traceSpan(trace, "ProviderWorkerDone", "ProviderWorkerExecute"), null);
  assert.equal(traceSpan([null, {}], "a", "b"), null);
});

test("SQLite tile commits are idempotent and restart fences incomplete jobs", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE clusters(id TEXT PRIMARY KEY); INSERT INTO clusters VALUES ('c'); CREATE TABLE audit(data TEXT);");
  const events = (_, data) => db.prepare("INSERT INTO audit VALUES (?)").run(JSON.stringify(data));
  let store = renderStore(db, events);
  const job = { id: "r", cluster: "c", created: Date.now(), status: "running", completed: 1,
    tiles: [{ status: "done" }, { status: "running" }] };
  store.create(job, { kind: "queued" });
  assert(store.save(job, { number: 1, counts: Buffer.from([6, 7]) }, { kind: "return" }));
  assert.equal(job.revision, 2);
  const duplicate = { ...job, completed: 2 };
  assert(!store.save(duplicate, { number: 1, counts: Buffer.from([9]) }, { kind: "return" }));
  assert.equal(store.get("c", "r").completed, 1);
  assert.deepEqual(store.page(job.id, 0)[0].counts, Uint8Array.of(6, 7));
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit").get().n, 2);
  assert.throws(() => store.save(job, { number: 2, counts: Buffer.from([0]) }, { kind: "return" }));
  assert.equal(store.page(job.id, 0).length, 1);
  store = renderStore(db, events);
  const recovered = store.get("c", "r");
  assert.equal(recovered.revision, 3);
  assert.equal(recovered.status, "failed");
  assert.equal(recovered.tiles[1].status, "cancelled");
  assert.equal(recovered.completed, 1);
  assert.equal(store.page("r", 0).length, 1);
  assert.equal(store.get("other", "r"), null);
  assert.match(db.prepare("SELECT data FROM audit ORDER BY rowid DESC LIMIT 1").get().data, /restarted/);
  db.close();
});

test("durable leases reject superseded and expired attempts, and restart preserves committed bytes", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE clusters (id TEXT PRIMARY KEY); INSERT INTO clusters VALUES ('c');");
  let store = renderStore(db, () => {});
  const job = { id: "job", cluster: "c", created: Date.now(), status: "running", durable: true, completed: 0, elapsedMs: 12,
    tiles: [{ number: 1, status: "running" }, { number: 2, status: "running" }] };
  store.create(job);
  const future = Date.now() + 5000;
  store.reserve(job.id, 1, "old", "a", future);
  store.reserve(job.id, 1, "new", "b", future);
  const next = { ...job, completed: 1, tiles: [{ number: 1, status: "done" }, job.tiles[1]] };
  const result = { number: 1, counts: Uint8Array.of(42), worker: "b", token: "new" };
  assert(!store.save(next, { ...result, worker: "a", token: "old" }));
  assert(store.save(next, result));
  assert(!store.save(next, result));
  store.reserve(job.id, 2, "expired", "a", Date.now() - 5);
  assert(!store.save({ ...next, completed: 2 }, { ...result, number: 2, worker: "a", token: "expired" }));
  store.reserve(job.id, 2, "preboot", "a", future);
  store = renderStore(db, () => {});
  const [recovered] = store.waiting();
  assert.equal(recovered.id, job.id);
  assert.equal(recovered.completed, 1);
  assert.deepEqual(recovered.tiles.map(({ status }) => status), ["done", "queued"]);
  assert(!store.save({ ...recovered, completed: 2 }, { ...result, number: 2, worker: "a", token: "preboot" }));
  assert.deepEqual(new Uint8Array(store.all(job.id)[0].counts), Uint8Array.of(42));
  db.close();
});

test("binary tile pages preserve cursor order and reject truncated or mismatched replies", () => {
  const page = [{ number: 8, ordinal: 5, counts: Uint8Array.of(5, 0) },
    { number: 2, ordinal: 6, counts: Uint8Array.of(2, 0, 3, 0) }];
  const bytes = packTileBatch(page);
  assert.deepEqual(unpackTileBatch(bytes.buffer, 4), page);
  assert.throws(() => unpackTileBatch(bytes.buffer, 3));
  assert.throws(() => unpackTileBatch(bytes.slice(0, -1).buffer, 4));
});

test("a batched dispatch is committed with its result and rolls back if the result is rejected", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE clusters(id TEXT PRIMARY KEY); INSERT INTO clusters VALUES ('c'); CREATE TABLE audit(kind TEXT, revision INTEGER, at INTEGER);");
  const store = renderStore(db, (_, { kind, revision }, at = 30) => db.prepare("INSERT INTO audit VALUES (?,?,?)").run(kind, revision, at));
  const job = { id: "r", cluster: "c", created: 1, status: "running", completed: 0, tiles: [] };
  store.create(job);
  job.completed = 1;
  const result = { number: 1, counts: Uint8Array.of(42, 0) };
  const dispatch = [{ activity: { kind: "dispatch" }, at: 12 }];
  assert(store.save(job, result, { kind: "return" }, dispatch));
  assert(!store.save(job, result, { kind: "return" }, dispatch));
  assert.deepEqual(db.prepare("SELECT kind, revision, at FROM audit ORDER BY rowid").all().map((row) => ({ ...row })), [
    { kind: "dispatch", revision: 2, at: 12 }, { kind: "return", revision: 2, at: 30 },
  ]);
  assert.equal(store.get("c", "r").completed, 1);
  db.close();
});
