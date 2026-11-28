import { benchmarkCatalog } from "./benchmark-catalog.mjs";
import { createServer, request } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import next from "next";
import QRCode from "qrcode";
import { strToU8, zipSync } from "fflate";
import { configuration, expectedDistance, frontend, hash, kernelArgs, kernelInput, kernelRef, loadKernel, revision, runtime } from "./config.mjs";
import { brokerManager } from "./broker.mjs";
import { makeStore, token } from "./store.mjs";
import { workerSockets } from "./worker-socket.mjs";
import { fractalRef } from "../shared/mandelbrot.mjs";
import { rayRef } from "../shared/ray-scene.mjs";
import { makeRenders, renderDownload } from "./renders.mjs";
import { packTileBatch, tileBatchType } from "../shared/tile-batch.mjs";
import { slotPolicy } from "../shared/capacity.mjs";
import { simulationRef, wilson } from "../shared/queue-simulation.mjs";
import { openWasiKernel } from "../shared/wasi-kernel.mjs";
import { voxelRef } from "../shared/voxel-world.mjs";
import { makeHostPool } from "./host-pool.mjs";
import { gpuBenchmarkProfile } from "../shared/gpu-policy.mjs";
import { claimDataDirectory } from "./data-directory.mjs";
import { assertPrepared } from "./preflight.mjs";
import { activeClusterLimit } from "../shared/cluster-policy.mjs";

const conf = await configuration();
await assertPrepared();
const releaseDataDirectory = claimDataDirectory(conf.data);
const { origin } = conf;
const moduleDir = resolve(runtime, "provider");
if ((await readFile(resolve(moduleDir, "revision.txt"), "utf8")).trim() !== revision) throw new Error("Run npm run live:prepare.");
const kernel = await loadKernel();
const fractal = await readFile(resolve(runtime, "mandelbrot.wasm"));
if ("sha256:" + hash(fractal) !== fractalRef) throw new Error("The Mandelbrot module failed checksum verification. Run npm run live:prepare.");
const simulation = await readFile(resolve(runtime, "queue-simulation.wasm"));
if ("sha256:" + hash(simulation) !== simulationRef) throw new Error("The queue simulation failed checksum verification. Run npm run live:prepare.");
const ray = await readFile(resolve(runtime, "ray-trace.wasm"));
if ("sha256:" + hash(ray) !== rayRef) throw new Error("The ray tracer failed checksum verification. Run npm run live:prepare.");
const voxel = await readFile(resolve(runtime, "voxel-chunk.wasm"));
if ("sha256:" + hash(voxel) !== voxelRef) throw new Error("Prepare the pinned SwarmCraft kernel before starting the gateway.");
const workloads = new Map([[fractalRef, fractal], [simulationRef, simulation], [rayRef, ray], [voxelRef, voxel]]);
const kernels = new Map([[kernelRef, kernel], ...workloads]);
const host = makeHostPool(workloads);
const verifier = makeHostPool(workloads);
let verificationQueue = Promise.resolve();
function audit(payload, signal) {
  const next = verificationQueue.then(() => verifier.run(0, payload, signal));
  verificationQueue = next.then(() => {}, () => {});
  return next;
}
const verifySimulation = openWasiKernel(await WebAssembly.compile(simulation));
const verifyRay = openWasiKernel(await WebAssembly.compile(ray));
const verifyVoxel = openWasiKernel(await WebAssembly.compile(voxel));
const guestKernels = new Map([["/kernel", kernel], ["/fractal-kernel", fractal], ["/simulation-kernel", simulation], ["/ray-kernel", ray],
  ["/voxel-kernel", voxel]]);
const operatorFile = resolve(conf.data, "operator-key.txt");
try { await writeFile(operatorFile, token() + "\n", { flag: "wx", mode: 0o600 }); }
catch (error) { if (error.code !== "EEXIST") throw error; }
const operatorHash = Buffer.from(hash((await readFile(operatorFile, "utf8")).trim()), "hex");
const store = makeStore(conf.data);
const sessions = new Map();
const jobs = new Map();
const subscribers = new Map();
const publications = new Map();
const attempts = new Map();
let jobCounter = 0;

function identity(req, name) {
  const value = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(name + "="))?.slice(name.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
const isOwner = (req) => store.owner(identity(req, "sc_owner"));
const device = (req) => store.device(identity(req, "sc_device"));
const cookie = (name, value, maxAge, requestOrigin) => name + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge + (requestOrigin.protocol === "https:" ? "; Secure" : "");

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}
function json(res, data, status = 200, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(data));
}
async function body(req) {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw failure(415, "Expected a JSON request.");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw failure(413, "Request is too large.");
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks));
    if (result && typeof result === "object" && !Array.isArray(result)) return result;
  } catch {}
  throw failure(400, "Invalid request.");
}
function requireActiveCluster(id) {
  if (store.cluster(id)?.archivedAt != null) throw failure(409, "This cluster is archived and read-only.");
}
function simulationResult(job) {
  const { n, baseline, expanded, checkpoints } = job.statistics;
  return { model: "queue-risk-v1", kernel: simulationRef, parameters: job.parameters, replications: n,
    baseline: { breaches: baseline, interval95: wilson(baseline, n) },
    expanded: { breaches: expanded, interval95: wilson(expanded, n) },
    prevented: { breaches: baseline - expanded, interval95: wilson(baseline - expanded, n) }, checkpoints };
}
function nameOf(value, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 48 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw failure(400, "Enter a " + label + " of 1 to 48 characters.");
  }
  return value.trim();
}
function limit(req, scope) {
  const key = scope + ":" + req.socket.remoteAddress;
  const now = Date.now();
  if (attempts.size >= 256 || [...attempts.values()].some((value) => value.until <= now)) {
    for (const [ip, value] of attempts) if (value.until <= now) attempts.delete(ip);
  }
  if (!attempts.has(key) && attempts.size >= 256) throw failure(429, "Try again later.");
  const entry = attempts.get(key) || { until: now + 60_000, count: 0 };
  if (++entry.count > 16) throw failure(429, "Too many attempts. Try again in one minute.");
  attempts.set(key, entry);
}
function capabilities(raw = {}) {
  if (!raw || typeof raw !== "object") raw = {};
  const number = (value, max) => Number.isFinite(value) && value > 0 && value <= max ? value : null;
  const gpu = ["available", "unavailable", "unknown"].includes(raw.webgpu) ? raw.webgpu : "unknown";
  const kind = ["mobile", "computer", "browser"].includes(raw.kind) ? raw.kind : "browser";
  return { threads: Number.isSafeInteger(raw.threads) ? number(raw.threads, 4096) : null,
    memoryGiB: number(raw.memoryGiB, 64), webgpu: gpu, wasm: raw.wasm === true, kind };
}
function workerState(id) {
  const session = sessions.get(id);
  const online = Boolean(session?.registered && session.socket && session.sharing);
  const slots = online ? session.slots : 0;
  const status = online ? (slots ? "sharing" : "connecting")
    : session?.sharing ? (session.socket ? "connecting" : "disconnected")
      : session?.status || "admitted";
  const assignments = online ? [...session.assignments.values()].map(({ number }) => number) : [];
  return { status, slots, busy: Math.min(slots, Math.max(assignments.length, session?.busy ?? 0)),
    assignments, slotLimit: session?.slotLimit ?? 0, rttMs: online ? session.rttMs : null,
    gpuSlots: session?.sharing ? session.gpuSlots : 0, gpuStatus: session?.sharing ? session.gpuStatus : "off",
    gpu: session?.sharing ? session.gpu : null, health: store.health(id) };
}
function snapshot(cluster) {
  const job = jobs.get(cluster.id);
  const history = store.renders.list(cluster.id);
  return {
    cluster, broker: brokers.online(cluster.id) ? "running" : "standby",
    running: Boolean(job) || renders.active(cluster.id), referenceRunning: Boolean(job),
    renders: history.map((job) => job.kind === "queue-risk" ? {
      ...job, statistics: { ...job.statistics, checkpoints: job.statistics.checkpoints.slice(-1) },
    } : job),
    currentRender: history[0] ? store.renders.get(cluster.id, history[0].id) : null,
    terrain: store.renders.latestTerrain(cluster.id),
    workers: store.devices(cluster.id).map(({ id, name, capability }) => ({
      id, name, capability: capability && JSON.parse(capability), ...workerState(id),
    })),
    events: store.events(cluster.id),
  };
}
function changed(clusterId) {
  if (publications.has(clusterId) || !subscribers.get(clusterId)?.size) return;
  publications.set(clusterId, setTimeout(() => {
    publications.delete(clusterId);
    publish(clusterId);
  }, 30));
}
function publish(clusterId) {
  const listeners = subscribers.get(clusterId);
  if (!listeners?.size) return;
  const cluster = store.cluster(clusterId);
  const message = "data: " + JSON.stringify(snapshot(cluster)) + "\n\n";
  for (const subscriber of listeners) {
    if (subscriber.res.writableLength > 256 * 1024 || !isOwner(subscriber.req)) subscriber.res.end();
    else subscriber.res.write(message);
  }
}
function record(clusterId, event) {
  store.event(clusterId, event);
  changed(clusterId);
}
const brokers = brokerManager(kernels, changed);
function registered(cluster, worker) {
  const session = sessions.get(worker);
  if (!session?.socket || !session.sharing || session.registered) return;
  session.registered = true;
  record(cluster, { kind: session.joined ? "reconnect" : "join", worker,
    text: session.name + (session.joined ? " reconnected to Wasimoff." : " registered with Wasimoff.") });
  session.joined = true;
}
const renders = makeRenders({ store: store.renders, brokers, changed, host, verifySimulation, verifyRay, verifyVoxel, audit,
  strong: !process.send || conf.secure || process.env.SWARMCLOUD_VERIFICATION !== "legacy",
  eligible: (cluster, id) => store.eligible(cluster, id) && sessions.get(id)?.sharing === true,
  workerResult(cluster, id) {
    const health = store.invalid(id);
    if (health.blockedUntil > Date.now()) {
      const session = sessions.get(id);
      if (session) { session.sharing = false; session.status = "stopped"; session.socket?.terminate(); }
      record(cluster, { kind: "leave", worker: id, text: "Worker paused for 15 minutes after repeated invalid results." });
    }
  },
  referenceRunning: (cluster) => jobs.has(cluster),
  workerPool: (cluster) => store.devices(cluster).map(({ id, name, capability }) => {
    const state = workerState(id);
    return { id, name, kind: capability ? JSON.parse(capability).kind : "browser", rttMs: state.rttMs,
      slots: state.slots - state.busy, sharingSlots: state.slots, gpu: state.gpuStatus === "ready" ? state.gpu : null };
  }),
  projectCapacity(cluster) {
    for (const { id } of store.devices(cluster)) sessions.get(id)?.publishCapacity?.();
  },
});
const sockets = workerSockets({ device, sessions, brokers, changed, record, jobs, renders, workloads, registered, eligible: store.eligible });

async function runReference(cluster) {
  if (jobs.has(cluster) || renders.active(cluster)) throw failure(409, "This cluster already has an active workload.");
  if (!store.devices(cluster).some(({ id }) => workerState(id).slots > 0)) throw failure(409, "Start sharing on a worker first.");
  const job = { reference: randomUUID(), number: ++jobCounter, dispatched: false };
  jobs.set(cluster, job);
  const started = performance.now();
  record(cluster, { kind: "queued", text: "Reference route queued." });
  try {
    const { base } = await brokers.get(cluster);
    const response = await fetch(base + "/api/client/wasimoff.v1.Tasks/RunWasip1", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Connect-Protocol-Version": "1" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        info: { reference: job.reference, trace: {} },
        qos: { deadline: new Date(Date.now() + 12_000).toISOString() },
        params: { binary: { ref: kernelRef }, args: kernelArgs, stdin: kernelInput },
      }),
    });
    const message = await response.json();
    const stdout = Buffer.from(message.ok?.stdout || "", "base64").toString().trim();
    const distance = Number(stdout.match(/^distance = ([\d.]+)$/)?.[1]);
    const provider = message.info?.provider;
    const trace = message.info?.trace?.events || [];
    const start = trace.findLast(({ event }) => event === "ProviderWorkerExecute");
    const end = trace.findLast(({ event }) => event === "ProviderWorkerDone");
    const workerMs = start && end ? Number(BigInt(end.unixnano) - BigInt(start.unixnano)) / 1e6 : null;
    if (!response.ok || !message.ok || (message.ok.status ?? 0) !== 0 ||
        !Number.isFinite(distance) || Math.abs(distance - expectedDistance) >= 1e-8 || !provider || !trace.some(({ event }) => event === "BrokerReceivedProviderResult")) {
      console.error("Reference result rejected", JSON.stringify({ status: response.status, result: message.error, code: message.code, detail: message.message }).slice(0, 500));
      throw new Error("The broker did not return a verified result.");
    }
    const result = { kind: "return", worker: provider, tile: job.number, distance, expected: expectedDistance,
      totalMs: Math.round((performance.now() - started) * 10) / 10, workerMs, brokerTask: message.info.id,
      text: "Verified reference route returned." };
    record(cluster, result);
    return result;
  } catch (error) {
    console.error("Reference task:", String(error));
    record(cluster, { kind: "failed", text: "Reference route failed or timed out." });
    throw failure(502, "The reference task failed. Check that a browser is sharing.");
  } finally {
    jobs.delete(cluster);
    changed(cluster);
  }
}

async function api(req, res, path, requestOrigin) {
  if (conf.operatorOrigin && requestOrigin === origin && !["/join", "/device", "/sharing", "/sharing/gpu"].includes(path) && !guestKernels.has(path)) {
    throw failure(404, "Operator access is available on the host only.");
  }
  if (req.method !== "GET" && req.method !== "POST") throw failure(405, "Method not supported.");
  if (req.method === "POST" && req.headers.origin !== requestOrigin.origin) throw failure(403, "Request origin is not allowed.");
  if (path === "/owner" && req.method === "POST") {
    limit(req, "owner");
    const { key } = await body(req);
    if (typeof key !== "string" || !timingSafeEqual(Buffer.from(hash(key), "hex"), operatorHash)) throw failure(401, "Invalid operator key.");
    return json(res, { signedIn: true }, 200, { "Set-Cookie": cookie("sc_owner", store.issueOwner(), 43200, requestOrigin) });
  }
  if (path === "/owner/signout" && req.method === "POST") {
    const value = identity(req, "sc_owner");
    store.revokeOwner(value);
    for (const listeners of subscribers.values()) {
      for (const subscriber of listeners) if (identity(subscriber.req, "sc_owner") === value) subscriber.res.end();
    }
    return json(res, { signedOut: true }, 200, { "Set-Cookie": cookie("sc_owner", "", 0, requestOrigin) });
  }
  if (path === "/join" && req.method === "POST") {
    limit(req, "join");
    const previous = device(req);
    if (previous && sessions.get(previous.id)?.sharing) {
      throw failure(409, "Stop sharing in the current cluster before joining another.");
    }
    const { invite, name } = await body(req);
    const deviceName = nameOf(name, "device name");
    const member = typeof invite === "string" && /^[A-Za-z0-9_-]{43}$/.test(invite) && store.redeem(invite, deviceName);
    if (!member) throw failure(410, "This invitation has expired, was used, or its cluster is full.");
    record(member.cluster, { kind: "admit", worker: member.id, text: deviceName + " accepted a cluster invitation." });
    return json(res, { name: store.cluster(member.cluster).name }, 201, { "Set-Cookie": cookie("sc_device", member.value, 604800, requestOrigin) });
  }
  if (["/device", "/sharing", "/sharing/gpu"].includes(path) || guestKernels.has(path)) {
    const member = device(req);
    if (!member) throw failure(401, "Join through a cluster invitation.");
    if (path === "/device" && req.method === "GET") {
      return json(res, { name: member.name, cluster: store.cluster(member.cluster).name, ...workerState(member.id) });
    }
    if (guestKernels.has(path) && req.method === "GET" && sessions.get(member.id)?.sharing) {
      res.writeHead(200, { "Content-Type": "application/wasm", "Cache-Control": "no-store" });
      return res.end(guestKernels.get(path));
    }
    if (path === "/sharing/gpu" && req.method === "POST") {
      const session = sessions.get(member.id);
      if (!session?.sharing || session.gpuSlots !== 1 || !store.eligible(member.cluster, member.id)) {
        throw failure(403, "This browser has no active GPU sharing consent.");
      }
      const input = await body(req);
      const profile = input?.profile === null ? null : gpuBenchmarkProfile(input?.profile);
      if (!profile && input?.profile !== null) throw failure(400, "Invalid WebGPU benchmark profile.");
      if (sessions.get(member.id) !== session || !session.sharing) throw failure(409, "Sharing changed during the GPU benchmark.");
      session.gpu = profile;
      session.gpuStatus = profile ? "ready" : "unavailable";
      changed(member.cluster);
      return json(res, { accepted: true });
    }
    if (path === "/sharing" && req.method === "POST") {
      const input = await body(req);
      if (device(req)?.id !== member.id) throw failure(401, "Join through a cluster invitation.");
      if (!["start", "pause", "stop"].includes(input.action)) throw failure(400, "Invalid sharing action.");
      const current = sessions.get(member.id);
      let acceptedSlots = 0;
      let gpuSlots = 0;
      if (input.action === "start") {
        const caps = capabilities(input.capabilities);
        if (input.consent !== true || !caps.wasm) throw failure(400, "Explicit consent and WebAssembly are required.");
        if (!store.eligible(member.cluster, member.id)) throw failure(429, "Sharing is temporarily paused after repeated invalid results.");
        if (current?.socket) throw failure(409, "This device is already sharing in another tab.");
        const requested = input.slots === undefined ? 1 : input.slots;
        if (!Number.isSafeInteger(requested) || requested < 1 || requested > slotPolicy(caps).maximum) {
          throw failure(400, "Choose a CPU slot count within this browser’s sharing limit.");
        }
        acceptedSlots = requested;
        gpuSlots = input.gpuSlots ?? 0;
        if (gpuSlots !== 0 && (gpuSlots !== 1 || input.gpuConsent !== true)) throw failure(400, "Choose up to one explicitly consented GPU slot.");
        store.capability(member.id, caps);
        sessions.set(member.id, { name: member.name, cluster: member.cluster, sharing: true, slotLimit: requested,
          gpuSlots, gpuStatus: gpuSlots ? "checking" : "off", gpu: null, joined: current?.joined || false });
      } else {
        const session = current || { name: member.name, cluster: member.cluster };
        session.sharing = false;
        session.status = input.action === "pause" ? "paused" : "stopped";
        sessions.set(member.id, session);
        session.socket?.terminate();
      }
      changed(member.cluster);
      return json(res, { accepted: true, slots: acceptedSlots, gpuSlots });
    }
    throw failure(404, "Live endpoint unavailable.");
  }

  if (!isOwner(req)) throw failure(401, "Sign in as the workstation operator.");
  if (["/benchmark/kernel", "/benchmark/simulation-kernel", "/benchmark/ray-kernel"].includes(path) && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/wasm", "Cache-Control": "no-store" });
    return res.end(path === "/benchmark/kernel" ? fractal : guestKernels.get(path.slice("/benchmark".length)));
  }
  if (path === "/benchmark/reports" && req.method === "GET") return json(res, await benchmarkCatalog());
  if (path === "/clusters") {
    if (req.method === "GET") return json(res, { clusters: store.clusters(), archivedClusters: store.archivedClusters(),
      phoneReachable: conf.proxied || conf.secure && conf.host !== "127.0.0.1" });
    const { name } = await body(req);
    if (store.clusters().length >= activeClusterLimit) throw failure(409, "Archive an inactive cluster to make room for a new one.");
    return json(res, { id: store.create(nameOf(name, "cluster name")) }, 201);
  }
  const render = path.match(/^\/clusters\/([a-f0-9-]{36})\/renders(?:\/([a-f0-9-]{36})(?:\/(tiles|events|cancel|image\.png|simulation\.json|timings\.json|export\.zip))?)?$/);
  if (render) {
    const [, cluster, id, action] = render;
    if (!store.cluster(cluster)) throw failure(404, "Cluster not found.");
    if (!id && req.method === "POST") {
      const input = await body(req);
      requireActiveCluster(cluster);
      return json(res, renders.start(cluster, input), 202);
    }
    const job = id && store.renders.get(cluster, id);
    if (!job) throw failure(404, "Render not found in this cluster.");
    if (!action && req.method === "GET") return json(res, job);
    if (action === "timings.json" && req.method === "GET") {
      return json(res, job, 200, { "Content-Disposition": 'attachment; filename="swarmcloud-' + id.slice(0, 8) + '-timings.json"' });
    }
    if (action === "events" && req.method === "GET") return json(res, store.events(cluster, id));
    if (action === "cancel" && req.method === "POST") {
      await body(req);
      requireActiveCluster(cluster);
      renders.cancel(cluster, id);
      return json(res, { cancelled: true }, 202);
    }
    if (action === "tiles" && req.method === "GET") {
      const after = Number(new URL(req.url, origin).searchParams.get("after") ?? "0");
      if (!Number.isInteger(after) || after < 0 || after > job.total) throw failure(400, "Invalid tile cursor.");
      const rows = store.renders.page(id, after);
      if (req.headers.accept === tileBatchType) {
        const bytes = packTileBatch(rows);
        res.writeHead(200, { "Content-Type": tileBatchType, "Content-Length": bytes.byteLength,
          "Cache-Control": "no-store", Vary: "Accept" });
        return res.end(bytes);
      }
      return json(res, rows.map(({ counts, ...row }) => ({ ...row, counts: Buffer.from(counts).toString("base64") })),
        200, { Vary: "Accept" });
    }
    if (action === "image.png" && req.method === "GET") {
      if (job.kind === "queue-risk" || job.kind === "voxel-chunk") throw failure(404, "This workload has no PNG result.");
      const png = renderDownload(job, store.renders.all(id));
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.byteLength,
        "Content-Disposition": `attachment; filename="swarmcloud-${job.kind}-${id.slice(0, 8)}.png"`, "Cache-Control": "no-store" });
      return res.end(png);
    }
    if (action === "simulation.json" && req.method === "GET") {
      if (job.kind !== "queue-risk" || job.status !== "completed") throw failure(409, "Complete a simulation to export its results.");
      return json(res, simulationResult(job),
      200, { "Content-Disposition": 'attachment; filename="swarmcloud-queue-risk-' + id.slice(0, 8) + '.json"' });
    }
    if (action === "export.zip" && req.method === "GET") {
      if (job.kind === "voxel-chunk") throw failure(404, "Terrain chunks do not have a workload export.");
      if (job.status !== "completed") throw failure(409, "Complete the workload before exporting its result and timings.");
      const result = job.kind === "queue-risk" ? { "simulation.json": strToU8(JSON.stringify(simulationResult(job), null, 2)) }
        : { "image.png": renderDownload(job, store.renders.all(id)) };
      const zip = zipSync({ ...result, "timings.json": strToU8(JSON.stringify(job, null, 2)) }, { level: 0 });
      res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": zip.byteLength,
        "Content-Disposition": `attachment; filename="swarmcloud-${job.kind}-${id.slice(0, 8)}.zip"`, "Cache-Control": "no-store" });
      return res.end(zip);
    }
    throw failure(405, "Render method not supported.");
  }
  const match = path.match(/^\/clusters\/([a-f0-9-]{36})(?:\/(events|invite|clear-invites|run|revoke|archive))?$/);
  const cluster = match && store.cluster(match[1]);
  if (!cluster) throw failure(404, "Cluster not found.");
  const action = match[2];
  if (!action && req.method === "GET") return json(res, snapshot(cluster));
  if (action === "events" && req.method === "GET") {
    const listeners = subscribers.get(cluster.id) || new Set();
    if (listeners.size >= 12) throw failure(429, "Too many activity streams.");
    subscribers.set(cluster.id, listeners);
    const listener = { req, res };
    listeners.add(listener);
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    res.write("data: " + JSON.stringify(snapshot(cluster)) + "\n\n");
    res.on("close", () => { listeners.delete(listener); if (!listeners.size) subscribers.delete(cluster.id); });
    return;
  }
  if (action === "invite" && req.method === "POST") {
    if (Object.keys(await body(req)).length) throw failure(400, "Invitations use the cluster’s fixed admission policy.");
    requireActiveCluster(cluster.id);
    const invitation = store.invite(cluster.id);
    if (!invitation) throw failure(429, "Too many outstanding invitations. Clear unused invites or wait for expiry.");
    const { value, expires } = invitation;
    const link = origin.origin + "/join#invite=" + value;
    const localLink = conf.operatorOrigin && requestOrigin.origin === conf.operatorOrigin.origin
      ? conf.operatorOrigin.origin + "/join#invite=" + value : null;
    const qr = await QRCode.toDataURL(link, { width: 280, margin: 2 });
    requireActiveCluster(cluster.id);
    return json(res, { link, localLink, expires, qr }, 201);
  }
  if (action === "clear-invites" && req.method === "POST") {
    await body(req);
    requireActiveCluster(cluster.id);
    return json(res, { revoked: store.clearInvites(cluster.id) });
  }
  if (action === "run" && req.method === "POST") {
    if (Object.keys(await body(req)).length) throw failure(400, "This endpoint runs only the built-in reference task.");
    requireActiveCluster(cluster.id);
    return json(res, await runReference(cluster.id));
  }
  if (action === "revoke" && req.method === "POST") {
    const { worker } = await body(req);
    requireActiveCluster(cluster.id);
    if (typeof worker !== "string" || !store.revoke(cluster.id, worker)) throw failure(404, "Worker not found in this cluster.");
    const session = sessions.get(worker);
    if (session) { session.sharing = false; session.socket?.terminate(); }
    record(cluster.id, { kind: "leave", worker, text: "Device access revoked." });
    // The socket close handler must still see this session so it can mark in-flight work for reassignment.
    if (!session?.socket) sessions.delete(worker);
    return json(res, { revoked: true });
  }
  if (action === "archive" && req.method === "POST") {
    if (Object.keys(await body(req)).length) throw failure(400, "Archiving takes no options.");
    if (jobs.has(cluster.id) || renders.active(cluster.id)) {
      throw failure(409, "Finish or cancel the cluster’s workload before archiving.");
    }
    for (const session of sessions.values()) {
      if (session.cluster === cluster.id && session.sharing && session.socket) {
        throw failure(409, "Ask the sharing browsers to pause or stop before archiving.");
      }
    }
    if (store.archive(cluster.id)) {
      for (const [id, session] of sessions) {
        if (session.cluster !== cluster.id) continue;
        session.sharing = false;
        if (session.socket) session.socket.terminate();
        else sessions.delete(id);
      }
      brokers.retire(cluster.id);
      changed(cluster.id);
    }
    return json(res, { archived: true });
  }
  throw failure(404, "Live endpoint unavailable.");
}

const app = next({ dev: false, dir: frontend, hostname: "127.0.0.1" });
await app.prepare();
const nextHandler = app.getRequestHandler();
const privateWeb = createServer(nextHandler);
await new Promise((callback, reject) => privateWeb.once("error", reject).listen(0, "127.0.0.1", callback));
const privatePort = privateWeb.address().port;

function proxyPage(req, res, requestOrigin) {
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !name.startsWith("x-forwarded-")));
  headers["x-forwarded-proto"] = requestOrigin.protocol.slice(0, -1);
  headers["x-forwarded-host"] = requestOrigin.host;
  const upstream = request({ hostname: "127.0.0.1", port: privatePort, method: req.method, path: req.url, headers }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on("error", () => res.destroy());
  res.on("close", () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
}

async function handle(req, res, requestOrigin) {
  try {
    if (req.headers.host !== requestOrigin.host) throw failure(421, "Open the configured SwarmCloud origin.");
    if (!req.url?.startsWith("/") || req.url.startsWith("//")) throw failure(400, "Invalid target.");
    const { pathname } = new URL(req.url, origin);
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", pathname === "/craft-world" ? "SAMEORIGIN" : "DENY");
    if (conf.operatorOrigin && requestOrigin === origin && (pathname === "/workspace" || pathname.startsWith("/workspace/") || pathname === "/craft-world")) {
      throw failure(404, "Operator access is available on the host only.");
    }
    if (pathname.startsWith("/api/live/")) return await api(req, res, pathname.slice("/api/live".length), requestOrigin);
    if (pathname.startsWith("/api/")) throw failure(404, "Unknown API endpoint.");
    if (pathname === "/live-runtime/voxel-chunk.wasm" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/wasm", "Cache-Control": "no-cache" });
      return res.end(voxel);
    }
    if (pathname.startsWith("/live-runtime/") && req.method === "GET") {
      const file = pathname.slice("/live-runtime/".length);
      if (!/^(provider\.js|(?:wasimoff|kernel|ray)-license\.txt|assets\/[A-Za-z0-9_.-]+\.js)$/.test(file)) throw failure(404, "Unknown runtime asset.");
      const data = await readFile(resolve(moduleDir, file)).catch(() => { throw failure(404, "Runtime asset not found."); });
      res.writeHead(200, { "Content-Type": file.endsWith(".txt") ? "text/plain" : "text/javascript; charset=utf-8",
        "Cache-Control": file === "provider.js" ? "no-cache" : "public, max-age=86400" });
      return res.end(data);
    }
    proxyPage(req, res, requestOrigin);
  } catch (error) {
    if (!error.status) console.error(String(error));
    if (!res.headersSent) json(res, { error: error.status ? error.message : "Live service unavailable." }, error.status || 500);
    else res.end();
  }
}

function makeGateway(requestOrigin, tls) {
  const handler = (req, res) => {
    if (shuttingDown) return json(res, { error: "SwarmCloud is shutting down." }, 503);
    void handle(req, res, requestOrigin);
  };
  const server = tls ? createHttpsServer(tls, handler) : createServer(handler);
  server.headersTimeout = 10_000;
  server.requestTimeout = 25_000;
  server.on("upgrade", (req, socket, head) => {
    if (shuttingDown) return socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    if (req.headers.host !== requestOrigin.host || req.url !== "/api/live/worker") {
      return socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    }
    sockets.accept(req, socket, head, requestOrigin);
  });
  return server;
}
let shuttingDown = false;
const gateway = makeGateway(origin, conf.tls);
const operatorGateway = conf.operatorOrigin ? makeGateway(conf.operatorOrigin, null) : null;
if (operatorGateway) {
  await new Promise((callback, reject) => operatorGateway.once("error", reject).listen(Number(conf.operatorOrigin.port || 80), "127.0.0.1", callback));
  console.log("Operator workspace: " + conf.operatorOrigin.origin + "/workspace/live");
}
try {
  await new Promise((callback, reject) => gateway.once("error", reject).listen(conf.port, conf.host, callback));
} catch (error) {
  console.error("Could not bind the SwarmCloud gateway:", error.message);
  privateWeb.close();
  operatorGateway?.close();
  process.exit(1);
}
console.log(conf.proxied
  ? "Guest origin: " + origin.origin + " (proxy target http://127.0.0.1:" + conf.port + ")"
  : "SwarmCloud live workspace: " + origin.origin + "/workspace/live");
console.log("Operator key file: " + operatorFile);
const heartbeat = setInterval(() => {
  for (const cluster of subscribers.keys()) changed(cluster);
}, 10_000);
const recovery = setInterval(() => {
  try { renders.resume(); } catch (error) { console.error("Recovery:", String(error)); }
}, 250);
async function stop() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(heartbeat);
  clearInterval(recovery);
  for (const timer of publications.values()) clearTimeout(timer);
  for (const listeners of subscribers.values()) for (const { res } of listeners) res.end();
  const checkpoints = renders.close();
  sockets.close();
  host.close();
  verifier.close();
  const brokersStopped = brokers.close();
  const listenersStopped = [privateWeb, operatorGateway, gateway].filter(Boolean).map((server) =>
    new Promise((resolve) => server.close(resolve)));
  const deadline = setTimeout(() => {
    console.error("Shutdown deadline reached. Committed jobs will be recovered on restart.");
    process.exit(1);
  }, 8000);
  try {
    await Promise.all([checkpoints, brokersStopped, ...listenersStopped]);
    store.close();
    releaseDataDirectory();
    clearTimeout(deadline);
    process.exit(0);
  } catch (error) {
    console.error("Could not finish shutdown:", error.message);
    process.exit(1);
  }
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
if (process.send) {
  process.on("message", (message) => {
    if (message === "shutdown") stop();
    if (process.env.SWARMCLOUD_ACCEPTANCE_FAULTS === "ipc" && message?.type === "broker-stop") {
      void brokers.interrupt(message.cluster).catch((error) => console.error("Fault fixture:", String(error)));
    }
    if (process.env.SWARMCLOUD_ACCEPTANCE_FAULTS === "ipc" && message === "local-worker-stop") {
      void host.interrupt()?.catch((error) => console.error("Fault fixture:", String(error)));
    }
  });
  process.on("disconnect", stop);
  process.send({ type: "swarmcloud-ready" });
}
