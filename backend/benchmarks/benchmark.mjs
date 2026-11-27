import gatewayReady from "../tests/gateway-ready.cjs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, writeFile } from "node:fs/promises";
import { cpus, platform, arch } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import { frontend, gatewayEntry, runtime } from "../config.mjs";
import { fractalRef, placeCounts, supportsTileSize, tileSizes } from "../../shared/mandelbrot.mjs";
import { tileBatchType, unpackTileBatch } from "../../shared/tile-batch.mjs";
import { maxBrowserSlots, maxRenderFanout } from "../../shared/capacity.mjs";
import { simulationRef, defaultSimulation, countOutcomes } from "../../shared/queue-simulation.mjs";
import { defaultRay, placeRGBA, rayRef } from "../../shared/ray-scene.mjs";

const mode = process.argv[2] ?? "baseline";
if (!["baseline", "physical", "recovery", "lab"].includes(mode)) throw Error("Use baseline, physical, recovery, or lab.");
const lab = mode === "lab";
const cold = process.env.SWARMCLOUD_BENCH_COLD || "";
if (cold && (!lab || !["direct", "fixed", "mixed", "adaptive"].includes(cold))) {
  throw Error("Cold lab method must be direct, fixed, mixed, or adaptive.");
}
const isolated = lab || mode === "baseline";
const base = isolated ? "http://127.0.0.1:3016" : process.env.SWARMCLOUD_BENCH_URL ?? "http://127.0.0.1:3000";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error("Use the operator loopback origin.");
const repeats = Number(process.env.SWARMCLOUD_BENCH_REPEATS || (lab ? "8" : "5"));
if (!Number.isInteger(repeats) || repeats < 3 || repeats > 12) throw Error("Benchmark repetition count must be 3–12.");
if (lab && repeats % 4) throw Error("Use 4, 8 or 12 lab blocks for balanced order.");
const suite = process.env.SWARMCLOUD_BENCH_SUITE;
const scheduling = suite === "scheduling";
const calibration = suite === "calibration";
const webgpu = suite === "webgpu" || lab;
const ray = suite === "ray-trace";
const monteCarlo = suite === "monte-carlo" || scheduling || calibration || webgpu;
const compareStrategy = lab || scheduling && process.env.SWARMCLOUD_BENCH_COMPARE === "1";
const paired = (monteCarlo || ray) && mode === "physical" && process.env.SWARMCLOUD_BENCH_PAIRED === "1";
const compareGPU = webgpu && (mode === "physical" || lab);
const capacitySuite = suite === "capacity" || monteCarlo || ray;
const optimization = suite === "optimization" || capacitySuite;
const skipLocal = capacitySuite && mode === "baseline" && process.env.SWARMCLOUD_BENCH_LOCAL === "0";
const resultFormat = process.env.SWARMCLOUD_BENCH_FORMAT || (optimization ? "binary" : "json");
if (resultFormat !== "json" && resultFormat !== "binary") throw Error("Use JSON or binary benchmark results.");
const reportDirectory = lab ? "phase-5a" : ray ? "phase-4d" : calibration || webgpu ? "phase-4b" : scheduling ? "phase-4a" : monteCarlo ? "phase-3e"
  : capacitySuite ? "phase-3d" : optimization ? "phase-3c" : "benchmarks";
const output = resolve(frontend, process.env.SWARMCLOUD_BENCH_OUTPUT || resolve(runtime, reportDirectory, mode + ".json"));
const workers = lab ? ["Laptop CPU browser", "Laptop GPU browser"] : (process.env.SWARMCLOUD_BENCH_WORKERS || "").split(",").map((item) => item.trim()).filter(Boolean);
const counts = (process.env.SWARMCLOUD_BENCH_SLOTS || (lab ? "6,6" : "")).split(",").filter(Boolean).map(Number);
const namedSlots = counts.length ? new Map((mode === "baseline" ? ["Host Chrome"] : workers).map((name, index) => [name, counts[index]])) : null;
if (counts.length && (counts.length !== namedSlots.size || counts.some((count) => !Number.isInteger(count) || count < 1 || count > maxBrowserSlots) ||
    counts.reduce((sum, count) => sum + count, 0) > maxRenderFanout)) throw Error("Supply one valid slot count per worker in the recorded order.");
const clusterName = process.env.SWARMCLOUD_BENCH_CLUSTER || "Phase 3B";
if (mode !== "baseline" && (workers.length < 2 || new Set(workers).size !== workers.length)) {
  throw Error("Specify unique names of at least two confirmed physical workers in SWARMCLOUD_BENCH_WORKERS.");
}
const dropWorker = process.env.SWARMCLOUD_BENCH_DROP;
if (mode === "recovery" && !workers.includes(dropWorker)) throw Error("Set SWARMCLOUD_BENCH_DROP to the worker to revoke during its assignment.");
const standardCases = [
  { id: "full-64", width: 400, height: 256, scene: "overview", iterations: 320, tileSize: 64 },
  { id: "full-32", width: 400, height: 256, scene: "overview", iterations: 320, tileSize: 32 },
  { id: "valley-64", width: 640, height: 384, scene: "valley", iterations: 1100, tileSize: 64 },
  { id: "valley-32", width: 640, height: 384, scene: "valley", iterations: 1100, tileSize: 32 },
];
const optimizationScenes = [
  { id: "full", width: 400, height: 256, scene: "overview", iterations: 320 },
  { id: "valley", width: 640, height: 384, scene: "valley", iterations: 1100 },
  { id: "large-valley", width: 1024, height: 768, scene: "valley", iterations: 1200 },
  { id: "large-spiral", width: 1024, height: 768, scene: "spiral", iterations: 1200 },
];
const edges = (process.env.SWARMCLOUD_BENCH_EDGES || "64").split(",").map(Number);
if (optimization && !monteCarlo && !edges.every((edge) => tileSizes.includes(edge))) throw Error("Choose supported benchmark tile edges.");
const simulationCases = (lab ? [
  { id: "heldout-short", seed: 5173, replications: 2304, arrivals: 8192, sizes: [128] },
  { id: "heldout-heavy", seed: 7253, replications: 12288, arrivals: 32768, sizes: [512] },
] : webgpu ? [
  { id: "standard", replications: 2048, arrivals: 8192, sizes: [128] },
  { id: "long", replications: 8192, arrivals: 32768, sizes: [256, 512] },
  { id: "extended", replications: 16384, arrivals: 32768, sizes: [512] },
] : calibration ? [
  { id: "train-small", seed: 3109, replications: 1024, arrivals: 8192, sizes: [64, 128, 512] },
  { id: "train-large", seed: 3109, replications: 4096, arrivals: 8192, sizes: [64, 128, 512] },
  { id: "holdout-between", seed: 4111, replications: 2304, arrivals: 8192, sizes: [64, 128, 512] },
  { id: "holdout-intensity", seed: 4111, replications: 1152, arrivals: 32768, sizes: [64, 128, 512] },
] : scheduling ? [
  { id: "control", replications: 2048, arrivals: 8192, sizes: [128] },
  { id: "extended", replications: 16384, arrivals: 32768, sizes: [128, 512] },
  { id: "maximum", replications: 32768, arrivals: 32768, sizes: [128, 512] },
] : [
  { id: "quick", replications: 512, arrivals: 2048, sizes: [16, 64] },
  { id: "standard", replications: 2048, arrivals: 8192, sizes: [16, 128] },
  { id: "long", replications: 8192, arrivals: 32768, sizes: [64, 256] },
]).flatMap(({ id, sizes, ...size }) => sizes.map((batchSize) => ({ ...defaultSimulation, ...size, kind: "queue-risk", id: `${id}-${batchSize}`, batchSize })));
const rayCases = [
  { id: "prism-preview", width: 512, height: 320, samples: 16 },
  { id: "prism-studio-64", width: 1024, height: 640, samples: 64, depth: 8 },
  { id: "prism-studio-96", width: 1024, height: 640, samples: 64, depth: 8, tileSize: 96 },
  { id: "dune-studio-96", scene: 1, width: 1024, height: 640, samples: 64, depth: 8, tileSize: 96 },
].map((settings) => ({ ...defaultRay, ...settings, kind: "ray-trace" }));
const selectedCases = ray ? rayCases : monteCarlo ? simulationCases : optimization ? optimizationScenes.flatMap(({ id, ...scene }) => [...new Set(edges)]
  .filter((edge) => supportsTileSize(scene.width, scene.height, edge))
  .map((edge) => ({ ...scene, id: id + "-" + edge, tileSize: edge }))) : standardCases;
const onlyCase = process.env.SWARMCLOUD_BENCH_CASE;
const cases = onlyCase ? selectedCases.filter(({ id }) => id === onlyCase) : selectedCases;
if (!cases.length) throw Error("No matching benchmark case.");
if (cold && cases.length !== 1) throw Error("Select one case for a cold lab process.");
const kernel = ray ? rayRef : monteCarlo ? simulationRef : fractalRef;
function provenance() {
  try {
    const git = (...args) => execFileSync("git", args, { cwd: frontend, encoding: "utf8", windowsHide: true }).trim();
    return { commit: git("rev-parse", "HEAD"), sourceState: git("status", "--porcelain") ? "dirty" : "clean" };
  } catch { return { commit: null, sourceState: "unrecorded" }; }
}
const report = { schema: 1, kernel, created: new Date().toISOString(), mode,
  provenance: { ...provenance(), ...(isolated ? { verification: process.env.SWARMCLOUD_VERIFICATION === "legacy"
    ? "Legacy sampling (comparison control)" : "Strong spot checks and bounded replay" } : {}),
    cohort: lab ? "One physical laptop · two opted-in Chrome contexts" : mode === "baseline" ? "One physical host · browser" : "Named physical cohort" },
  host: { os: platform(), architecture: arch(), cpu: cpus()[0]?.model, logicalThreads: cpus().length }, browser: null,
  ...(optimization ? { suite, stage: process.env.SWARMCLOUD_BENCH_STAGE ?? "unspecified", resultFormat, threads: [] } : {}),
  ...(namedSlots ? { plannedSlots: Object.fromEntries(namedSlots) } : {}),
  ...(cold ? { coldMethod: cold } : paired || lab ? { paired: true } : {}),
  ...(compareStrategy ? { compareStrategy: true } : {}),
  cases: [], failures: [] };
const round = (n) => Math.round(n * 1000) / 1000;
let gateway, browser, localPage, session, path;

async function baselineHashes() {
  const location = resolve(frontend, process.env.SWARMCLOUD_BENCH_BASELINE || resolve(runtime, reportDirectory, "baseline.json"));
  const result = JSON.parse(await readFile(location, "utf8"));
  assert(result.schema === 1 && result.kernel === kernel && result.mode === "baseline" && result.failures.length === 0,
    "Use a completed baseline for the current kernel.");
  return new Map(result.cases.map(({ settings, runs }) => [settings.id, runs.local?.[0]?.hash]));
}

async function waitFor(check, name, timeout = 12000) {
  const stop = Date.now() + timeout;
  while (Date.now() < stop) {
    const value = await check();
    if (value) return value;
    await sleep(45);
  }
  throw new Error("Timed out waiting for " + name);
}

async function request(route, data) {
  const response = await fetch(base + "/api/live" + route, { signal: AbortSignal.timeout(12000),
    method: data === undefined ? "GET" : "POST", headers: {
      ...(session ? { cookie: session } : {}),
      ...(data === undefined ? {} : { origin: base, "content-type": "application/json" }),
    }, body: data === undefined ? undefined : JSON.stringify(data),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(route + " returned " + response.status + ": " + payload.error);
  return { payload, cookie: response.headers.getSetCookie()[0] };
}
const api = async (route, data) => (await request(route, data)).payload;

async function scanReady(names) {
  const state = await api(path);
  const active = state.workers.filter((worker) => worker.slots > 0);
  assert.deepEqual(active.map(({ name }) => name).sort(), [...names].sort(), "Sharing workers differ from the recorded cohort");
  if (namedSlots) assert.deepEqual(Object.fromEntries(active.map(({ name, slots }) => [name, slots])),
    Object.fromEntries(namedSlots), "Advertised worker capacity differs from the recorded plan");
  assert(!state.running, "Wait for the current render to finish.");
  return active;
}

function phases(tiles) {
  const fields = ["queueMs", "executionMs", "transportEstimateMs", "replyJsonMs", "verificationMs", "aggregationMs", "persistenceMs", "dispatchBytes", "resultBytes",
    "gpuComputeMs", "gpuReadbackMs", "gpuSetupMs", "leaseMs", "auditMs"];
  return Object.fromEntries(fields.map((field) => {
    const samples = tiles.flatMap(({ timing }) => Number.isFinite(timing?.[field]) ? [timing[field]] : []);
    return [field, { count: samples.length, sum: round(samples.reduce((sum, n) => sum + n, 0)) }];
  }));
}
async function collectTiles(endpoint, after) {
  const response = await fetch(base + "/api/live" + endpoint + "/tiles?after=" + after, {
    signal: AbortSignal.timeout(12000), headers: { cookie: session, accept: resultFormat === "binary" ? tileBatchType : "application/json" },
  });
  assert(response.ok, "Tile collection failed: " + response.status);
  const body = await response.arrayBuffer();
  if (resultFormat === "binary") {
    assert.equal(response.headers.get("content-type"), tileBatchType);
    return { bytes: body.byteLength, rows: unpackTileBatch(body, after) };
  }
  const rows = JSON.parse(new TextDecoder().decode(body));
  return { bytes: body.byteLength, rows: rows.map((item) => ({ ...item, counts: Buffer.from(item.counts, "base64") })) };
}

async function brokerTrial(settings, names, injectedWorker) {
  const cohort = await scanReady(names);
  if (capacitySuite) report.devices ??= cohort.map(({ name, capability, slotLimit, gpuStatus, gpu }) => ({ name, capability, slotLimit, gpuStatus, gpu }));
  const submitted = performance.now();
  const { id } = await api(path + "/renders", settings);
  const submitMs = round(performance.now() - submitted);
  const endpoint = path + "/renders/" + id;
  let injected = false;
  const details = await waitFor(async () => {
    const state = await api(endpoint);
    if (["failed", "cancelled"].includes(state.status)) throw Error(state.error || state.status);
    if (state.status === "completed") return state;
    if (injectedWorker && !injected && state.tiles.some((tile) => tile.status === "running" && tile.workerName === injectedWorker)) {
      await api(path + "/revoke", { worker: cohort.find(({ name }) => name === injectedWorker).id });
      injected = true;
    }
    return null;
  }, "completed broker workload", 95000);
  const started = performance.now();
  const simulation = settings.kind === "queue-risk";
  const rgba = settings.kind === "ray-trace";
  const full = new Uint8Array(simulation ? settings.replications : settings.width * settings.height * (rgba ? 4 : 2));
  const seen = new Set();
  let after = 0;
  let resultBodyBytes = 0;
  while (after < details.total) {
    const { rows, bytes } = await collectTiles(endpoint, after);
    resultBodyBytes += bytes;
    assert(rows.length, "Accepted tile batch is incomplete");
    for (const { number, ordinal, counts } of rows) {
      assert(!seen.has(number));
      seen.add(number);
      const geometry = details.tiles[number - 1];
      assert.equal(geometry.number, number);
      assert.equal(counts.length, simulation ? geometry.count : geometry.width * geometry.height * (rgba ? 4 : 2));
      if (simulation) full.set(counts, geometry.first);
      else if (rgba) placeRGBA(full, settings.width, geometry, counts);
      else placeCounts(full, settings.width, geometry, counts);
      after = ordinal;
    }
  }
  const statistics = simulation ? countOutcomes(full) : undefined;
  const assemblyMs = round(performance.now() - started);
  if (statistics) {
    const { n, baseline, expanded } = details.statistics;
    assert.deepEqual(statistics, { n, baseline, expanded }, "Persisted aggregate did not match the returned seed-ordered flags");
  }
  assert.equal(seen.size, details.total);
  const localExecution = details.strategy?.route === "local";
  assert(details.contributors.every(({ name }) => localExecution ? name === "Gateway workstation" : names.includes(name)), "Unexpected contributor");
  if (details.strategy?.route === "distributed" && !details.strategy.adjustments.length) {
    const allowed = new Map(details.strategy.participants.map(({ id, slots }) => [id, slots]));
    assert(details.contributors.every(({ id }) => allowed.has(id) && details.peakAssignments[id] <= allowed.get(id)), "Adaptive execution exceeded the placement plan");
  }
  if (!injectedWorker && !capacitySuite) assert(names.every((name) => details.contributors.some((item) => item.name === name && item.tiles)),
    "A named worker did not contribute in the measured trial.");
  const planningMs = details.strategy?.selectionMs ?? 0;
  const measuredCohort = localExecution ? [{ id: "workstation", name: "Gateway workstation", slots: details.strategy.slots }]
    : cohort.map((worker) => ({ ...worker, slots: details.strategy && !details.strategy.adjustments.length
      ? details.strategy.participants.find(({ id }) => id === worker.id)?.slots ?? 0 : worker.slots }));
  const trial = { jobId: details.id, serviceMs: details.elapsedMs, assemblyMs, submitMs, readyMs: round(planningMs + details.elapsedMs + assemblyMs),
    observedMs: round(performance.now() - submitted), resultBodyBytes,
    strategy: details.strategy,
    hash: createHash("sha256").update(full).digest("hex"), statistics, tiles: details.total, phases: phases(details.tiles),
    backends: details.backends, gpuPhases: phases(details.tiles.filter(({ timing }) => timing?.backend === "gpu")),
    workers: measuredCohort.map(({ id, name, slots }) => {
      const { tiles, workerMs, timedTiles, gpuTiles = 0 } = details.contributors.find((worker) => worker.id === id) ?? { tiles: 0, workerMs: 0, timedTiles: 0 };
      return { name, slots, tiles, gpuTiles, workerMs: round(workerMs), timedTiles, peakAssignments: details.peakAssignments?.[id] ?? null,
        kernelSlotPercent: tiles && !timedTiles ? null : round(100 * workerMs / Math.max(1, details.elapsedMs * slots)) };
    }),
    rtt: cohort.map(({ name, rttMs, slots }) => ({ name, rttMs, slots })), reassignments: details.reassignments,
    persistence: details.persistence };
  if (injectedWorker) {
    const events = await api(endpoint + "/events");
    const retry = events.find((event) => event.kind === "dispatch" && event.moved && event.previousWorker === injectedWorker);
    const loss = events.find((event) => event.kind === "retry" && event.tile === retry?.tile);
    const returned = events.find((event) => event.kind === "return" && event.tile === retry?.tile);
    if (!injected || !retry || !loss || !returned) throw Error("Recovery did not show loss, reassignment and return for a tile.");
    trial.recovery = { from: injectedWorker, to: retry.text, tile: retry.tile,
      reassignedMs: retry.at - loss.at, returnedMs: returned.at - loss.at };
  }
  return trial;
}

async function localTrial(settings, threads) {
  return localPage.evaluate(({ settings, threads }) => window.scBenchmark.render(settings, threads), { settings, threads });
}

async function begin() {
  const data = isolated ? await mkdtemp(resolve(runtime, "benchmark-")) : resolve(frontend, process.env.SWARMCLOUD_DATA_DIR || runtime);
  if (isolated) {
    const started = performance.now();
    gateway = spawn(process.execPath, [gatewayEntry], { cwd: frontend, windowsHide: true,
      env: { ...process.env, SWARMCLOUD_ORIGIN: base, SWARMCLOUD_BIND: "127.0.0.1", SWARMCLOUD_DATA_DIR: data,
        SWARMCLOUD_TLS_KEY: "", SWARMCLOUD_TLS_CERT: "", SWARMCLOUD_PROXY_PORT: "", SWARMCLOUD_OPERATOR_LOOPBACK_PORT: "" },
      stdio: ["ignore", "ignore", "inherit", "ipc"] });
    await gatewayReady(gateway);
    report.gatewayStartupMs = round(performance.now() - started);
  }
  const key = (await readFile(resolve(data, "operator-key.txt"), "utf8")).trim();
  const credential = await request("/owner", { key });
  session = credential.cookie.split(";")[0];
  const cluster = isolated ? await api("/clusters", { name: clusterName })
    : (await api("/clusters")).clusters.find(({ name }) => name === clusterName);
  assert(cluster?.id, "Benchmark cluster does not exist.");
  path = "/clusters/" + cluster.id;
  if (!isolated && !paired) return;

  browser = await chromium.launch({ ...(process.env.SWARMCLOUD_CHROME
    ? { executablePath: process.env.SWARMCLOUD_CHROME }
    : process.env.SWARMCLOUD_TEST_BROWSER === "chromium" ? {} : { channel: "chrome" }), headless: true });
  report.browser = browser.version();
  if (!skipLocal && (!cold || cold === "direct")) {
    const operator = await browser.newContext();
    await operator.addCookies([{ name: "sc_owner", value: session.slice("sc_owner=".length), url: base }]);
    localPage = await operator.newPage();
    await localPage.goto(base + "/workspace/live");
    const initialization = await localPage.evaluate(async ({ parallel, monteCarlo, ray }) => {
      const started = performance.now();
      const provider = await import("/live-runtime/provider.js");
      window.scBenchmark = await (parallel ? provider.openParallelBenchmark(ray ? "ray-trace" : monteCarlo ? "queue-risk" : "mandelbrot") : provider.openLocalBenchmark());
      return { logicalThreads: window.scBenchmark.logicalThreads, ms: performance.now() - started };
    }, { parallel: optimization, monteCarlo, ray });
    const { logicalThreads } = initialization;
    report.localInitializationMs = round(initialization.ms);
    if (optimization) report.threads = paired || lab ? [logicalThreads] : [...new Set((ray ? [1, 8, logicalThreads] : [1, 4, 8, logicalThreads]).filter((n) => n <= logicalThreads))];
    if (webgpu && !lab) {
      report.localGPU = await localPage.evaluate(async () => {
        const provider = await import("/live-runtime/provider.js");
        window.scGPU = await provider.openGPUBenchmark();
        const { info, initializationMs, compilationMs } = window.scGPU;
        return { info, initializationMs, compilationMs };
      });
    }
  }
  if (paired || cold === "direct") return;
  report.providerSetup = [];
  for (const name of lab ? workers : ["Host Chrome"]) {
    const device = await (await browser.newContext()).newPage();
    const { link } = await api(path + "/invite", {});
    await device.goto(link);
    await device.getByLabel("Device name").fill(name);
    await device.getByRole("button", { name: "Join cluster" }).click();
    const slots = namedSlots?.get(name) ?? 1;
    await device.getByLabel("CPU slots").selectOption(String(slots));
    await device.getByRole("checkbox", { name: /I agree to run/ }).check();
    const gpu = lab && name === workers[1] && cold !== "fixed";
    if (gpu) await device.getByRole("checkbox", { name: /Allow one WebGPU/ }).check();
    const started = performance.now();
    await device.getByRole("button", { name: "Start sharing" }).click();
    const entry = await waitFor(async () => (await api(path)).workers.find((worker) => worker.name === name && worker.slots === slots), name);
    report.providerSetup.push({ name, slots, gpuStatus: entry.gpuStatus, consentToRegisteredMs: round(performance.now() - started) });
    if (gpu) assert.equal(entry.gpuStatus, "ready", "The lab requires a real WebGPU provider.");
  }
}

await mkdir(runtime, { recursive: true });
await mkdir(resolve(output, ".."), { recursive: true });
try {
  const processStarted = performance.now();
  await begin();
  if (cold) {
    const settings = cases[0];
    const started = performance.now();
    const threads = report.threads?.[0];
    const trial = cold === "direct" ? await localTrial(settings, threads)
      : await brokerTrial({ ...settings, ...(cold === "adaptive" ? { strategy: "adaptive" } : {}),
        acceleration: cold === "fixed" ? "cpu" : "auto" }, workers);
    report.cold = { settings, setupMs: round(started - processStarted),
      firstRawResultsMs: round(performance.now() - started), trial };
    console.log(settings.id + " " + cold + " cold setup " + report.cold.setupMs + " ms, first raw results " + report.cold.firstRawResultsMs + " ms");
  } else if (mode === "recovery") {
    const settings = monteCarlo ? simulationCases.at(-1) : { id: "recovery", width: 1024, height: 768, scene: "valley", iterations: 1200, tileSize: 64 };
    const trial = await brokerTrial(settings, workers, dropWorker);
    report.cases.push({ settings, runs: { recovery: [trial] } });
    console.log(JSON.stringify(trial.recovery));
  } else {
    const kind = mode === "baseline" ? "single" : "physical";
    const cohort = mode === "baseline" ? ["Host Chrome"] : workers;
    const expected = mode === "physical" || skipLocal ? await baselineHashes() : null;
    for (const settings of cases) {
      const localModes = !localPage ? [] : optimization ? report.threads : [undefined];
      const localKey = (threads) => threads === undefined || threads === 1 ? "local" : "local" + threads;
      const row = { settings, runs: { [kind]: [], ...(compareStrategy ? { adaptive: [] } : {}),
        ...(compareGPU ? { heterogeneous: [] } : {}), ...(webgpu && localPage && !lab ? { localGPU: [] } : {}),
        ...Object.fromEntries(localModes.map((threads) => [localKey(threads), []])) } };
      report.cases.push(row);
      const warm = await brokerTrial(settings, cohort);
      if (expected) assert.equal(warm.hash, expected.get(settings.id), "Broker output differs from the direct baseline");
      const adaptiveTrial = () => brokerTrial({ ...settings, strategy: "adaptive", ...(lab ? { acceleration: "auto" } : {}) }, cohort);
      const heterogeneous = () => brokerTrial({ ...settings, acceleration: "auto" }, cohort);
      const localGPU = () => localPage.evaluate((input) => window.scGPU.render(input), settings);
      const firstAdaptive = compareStrategy ? await adaptiveTrial() : null;
      const firstMixed = compareGPU ? await heterogeneous() : null;
      if (firstAdaptive) assert.equal(firstAdaptive.hash, warm.hash, "Adaptive warm-up hash mismatch");
      if (firstMixed) assert.equal(firstMixed.hash, warm.hash, "Heterogeneous warm-up hash mismatch");
      if (webgpu && localPage && !lab) {
        const first = await localGPU();
        assert.equal(first.hash, warm.hash, "GPU warm-up hash mismatch");
        row.gpuWarmup = first;
      }
      const firstDirect = [];
      for (const threads of localModes) {
        const first = await localTrial(settings, threads);
        assert.equal(first.hash, warm.hash, "Warm-up hash mismatch");
        firstDirect.push(first);
      }
      if (lab) {
        row.firstRun = { fixed: warm, adaptive: firstAdaptive, heterogeneous: firstMixed, direct: firstDirect[0] };
        row.orders = [];
      }
      for (let i = 0; i < repeats; i++) {
        const methods = [[kind, () => brokerTrial(settings, cohort)], ...(compareStrategy ? [["adaptive", adaptiveTrial]] : []),
          ...(compareGPU ? [["heterogeneous", heterogeneous]] : []), ...(webgpu && localPage && !lab ? [["localGPU", localGPU]] : []), ...localModes.map((threads) => [
          localKey(threads), () => localTrial(settings, threads),
        ])];
        const offset = i % methods.length;
        const ordered = lab ? [0, 1, 3, 2].map((step) => methods[(offset + step) % 4]) : [...methods.slice(offset), ...methods.slice(0, offset)];
        if (lab) row.orders.push(ordered.map(([key]) => key));
        for (const [key, run] of ordered) row.runs[key].push(await run());
        assert(Object.values(row.runs).flat().every((trial) => trial.hash === warm.hash), "Pixel hash mismatch");
        await sleep(120);
      }
      console.log(settings.id + " " + Object.entries(row.runs).map(([key, rows]) =>
        key + " " + rows.map(({ readyMs }) => round(readyMs)).join(", ") + " ms").join(" | "));
      if (ray && process.env.SWARMCLOUD_BENCH_EXPORT === "1") {
        const response = await fetch(`${base}/api/live${path}/renders/${row.runs[kind].at(-1).jobId}/image.png`, { headers: { cookie: session } });
        assert(response.ok && response.headers.get("content-type") === "image/png", "Could not export computed scene");
        await writeFile(resolve(output, "..", `${settings.id}-${kind}.png`), new Uint8Array(await response.arrayBuffer()));
      }
    }
    const hashes = new Map();
    for (const { settings, runs } of report.cases) {
      const hash = Object.values(runs)[0][0].hash;
      const key = settings.kind === "queue-risk" ? [settings.seed, settings.replications, settings.arrivals, settings.demand, settings.servers, settings.targetMs].join(":")
        : [settings.scene, settings.width, settings.height, settings.iterations, settings.seed, settings.samples, settings.depth].join(":");
      if (hashes.has(key)) assert.equal(hash, hashes.get(key), "Partition granularity changed the output");
      hashes.set(key, hash);
    }
  }
} catch (error) {
  report.failures.push(String(error));
  console.error(String(error));
  process.exitCode = 1;
} finally {
  if (localPage) await localPage.evaluate(() => { window.scBenchmark?.close(); window.scGPU?.close(); }).catch(() => {});
  await browser?.close();
  if (gateway?.connected) await new Promise((done) => { gateway.once("exit", done); gateway.send("shutdown"); });
  const temporary = output + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify(report, null, 2) + "\n");
  await rename(temporary, output);
  console.log("Benchmark report " + output);
}
