const gatewayReady = require("./gateway-ready.cjs");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdir, mkdtemp, readFile, writeFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { chromium } = require("playwright-core");
const { PNG } = require("pngjs");
const { unzipSync, strFromU8 } = require("fflate");

const frontend = resolve(__dirname, "../../frontend");
const base = "http://127.0.0.1:3014";
const output = resolve(frontend, process.env.SWARMCLOUD_EVIDENCE_DIR || join(frontend, ".live", "render-evidence"));
const evidence = { chrome: "", machine: "One physical host, two isolated Chrome contexts", checks: [] };
const logs = [];
let browser, gateway, data, operatorContext, page;

async function until(get, description, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const value = await get();
    if (value) return value;
    await sleep(35);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + description);
}

async function boot() {
  gateway = spawn(process.execPath, [resolve(__dirname, "../server.mjs")], { cwd: frontend, windowsHide: true,
    env: { ...process.env, SWARMCLOUD_ORIGIN: base, SWARMCLOUD_BIND: "127.0.0.1", SWARMCLOUD_DATA_DIR: data,
      SWARMCLOUD_ACCEPTANCE_FAULTS: "ipc",
      SWARMCLOUD_TLS_KEY: "", SWARMCLOUD_TLS_CERT: "", SWARMCLOUD_PROXY_PORT: "", SWARMCLOUD_OPERATOR_LOOPBACK_PORT: "" },
    stdio: ["ignore", "pipe", "pipe", "ipc"] });
  for (const stream of [gateway.stdout, gateway.stderr]) stream.on("data", (line) => logs.push(line.toString().trim()));
  await gatewayReady(gateway);
}
async function stop() {
  if (!gateway || gateway.exitCode !== null) return;
  await new Promise((done) => { gateway.once("exit", done); gateway.send("shutdown"); });
}
function request(context, path, data) {
  const url = base + "/api/live" + path;
  return data === undefined ? context.request.get(url) : context.request.post(url, { data, headers: { origin: base } });
}
async function api(path, data, context = operatorContext) {
  const response = await request(context, path, data);
  const result = await response.json();
  assert.ok(response.ok(), path + " returned " + response.status() + ": " + (result.error ?? ""));
  return result;
}

async function worker(cluster, name, slots) {
  const context = await browser.newContext({ viewport: { width: 420, height: 850 } });
  const device = await context.newPage();
  await device.addInitScript(() => {
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 8 });
    const original = WebSocket;
    window.WebSocket = class extends original {
      constructor(url, protocols) {
        super(url, protocols);
        if (new URL(url).pathname !== "/api/live/worker") return;
        window.testWorkerSocket = this;
        this.addEventListener("message", ({ data }) => {
          if (typeof data !== "string") return;
          const packet = JSON.parse(data);
          if (!["swarmcloud-mandelbrot", "swarmcloud-queue-risk-v1", "swarmcloud-path-trace-v1"].includes(packet.payload?.params?.args?.[0])) return;
          if (window.dropOnTile > 0 && --window.dropOnTile === 0) {
            this.close(4000, "Test: disconnected during tile");
          }
        });
      }
      send(data) {
        if (typeof data === "string" && (window.corruptTiles || window.tileResponseDelay || window.duplicateTiles)) {
          const packet = JSON.parse(data);
          if (packet.payload?.ok?.stdout && packet.payload["@type"]?.endsWith("Task.Wasip1.Response")) {
            if (window.corruptTiles) {
              packet.payload.ok.stdout = "AA==";
              return super.send(JSON.stringify(packet));
            }
            if (window.tileResponseDelay) {
              if (window.holdTileResponse) {
                window.heldTileResponse = true;
                window.heldReplies.push(() => { if (this.readyState === WebSocket.OPEN) super.send(data); });
                return;
              }
              setTimeout(() => { if (this.readyState === WebSocket.OPEN) super.send(data); }, window.tileResponseDelay);
              return;
            }
            if (window.duplicateTiles) super.send(data);
          }
        }
        return super.send(data);
      }
    };
  });
  const { link } = await api(cluster + "/invite", {});
  await device.goto(link);
  await device.getByLabel("Device name").fill(name);
  await device.getByRole("button", {name: "Join cluster"}).click();
  await device.getByLabel("CPU slots").selectOption(String(slots));
  await device.getByRole("checkbox", { name: /I agree to run/ }).check();
  await device.getByRole("button", {name: "Start sharing"}).click();
  await until(async () => (await api(cluster)).workers.some((item) => item.name === name && item.slots === slots), name + " registration");
  return { context, device };
}

async function view(name) {
  await page.getByRole("navigation", { name: "Workspace", exact: true }).getByRole("link", { name, exact: true }).click();
}
async function capture(name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(output, name + ".png"), fullPage: true });
}
function oracle(x, y, p) {
  // Independent reference for the full-set acceptance fixture.
  const scale = 3.18 / p.width;
  const c = { x: -.52 - 3.18 / 2 + (x + .5) * scale,
    y: -p.height * scale / 2 + (y + .5) * scale };
  let r = 0, i = 0, n = 0;
  for (; n < p.iterations; n++) {
    const r2 = r ** 2;
    const i2 = i ** 2;
    if (r2 + i2 > 4) break;
    [r, i] = [r2 - i2 + c.x, 2 * r * i + c.y];
  }
  return n;
}

(async () => {
  await mkdir(output, { recursive: true });
  data = await mkdtemp(join(frontend, ".live", "render-acceptance-"));
  await boot();
  browser = await chromium.launch({ ...(process.env.SWARMCLOUD_CHROME
    ? { executablePath: process.env.SWARMCLOUD_CHROME }
    : process.env.SWARMCLOUD_TEST_BROWSER === "chromium" ? {} : { channel: "chrome" }), headless: true });
  evidence.chrome = browser.version();
  operatorContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
  page = await operatorContext.newPage();
  page.setDefaultTimeout(8500);
  page.on("pageerror", (error) => logs.push("Browser: " + error.message));
  await page.addInitScript(() => {
    const Original = EventSource;
    window.renderProgress = [];
    window.EventSource = class extends Original {
      constructor(url, options) {
        super(url, options);
        this.addEventListener("message", ({data}) => {
          const render = JSON.parse(data).renders?.[0];
          const detail = JSON.parse(data).currentRender;
          if (render) window.renderProgress.push([render.id, render.completed, render.revision, detail?.revision,
            detail?.tiles.filter(({status}) => status === "done").length]);
        });
      }
    };
  });
  await page.goto(base + "/");
  await page.getByRole("link", { name: "Enter the swarm" }).first().click();
  await page.waitForURL("**/workspace/live");
  const modes = page.getByRole("navigation", { name: "Workspace mode" });
  await modes.getByRole("link", { name: "Rehearsal" }).click();
  await page.waitForURL("**/workspace");
  await modes.getByRole("link", { name: "Live", exact: true }).click();
  await page.getByLabel("Operator key").fill((await readFile(join(data, "operator-key.txt"), "utf8")).trim());
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "New cluster", exact: true }).click();
  await page.getByLabel("New cluster name").fill("Mandelbrot lab");
  await page.getByRole("button", { name: "Create cluster", exact: true }).click();
  await page.getByRole("button", { name: "Create invite" }).waitFor();
  const clusterId = (await api("/clusters")).clusters[0].id;
  const cluster = "/clusters/" + clusterId;
  const alpha = await worker(cluster, "Chrome A", 3);
  const beta = await worker(cluster, "Chrome B", 2);
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.duplicateTiles = true; })));
  await capture("live-network");
  await view("Workloads");

  const parameters = { scene: "overview", width: 400, height: 256, iterations: 320 };
  await page.getByRole("combobox", { name: /^Scene/ }).selectOption(parameters.scene);
  await page.getByRole("combobox", { name: /^Resolution/ }).selectOption(String(parameters.width));
  await page.getByLabel("Maximum iterations").fill(String(parameters.iterations));
  await page.getByRole("combobox", { name: /Execution strategy/ }).selectOption("fixed");
  await page.getByRole("button", { name: "Start render" }).click();
  const result = await until(async () => {
    const current = (await api(cluster)).renders[0];
    if (current?.status === "failed") throw Error(current.error);
    return current?.status === "completed" && current;
  }, "completed render");
  const path = cluster + "/renders/" + result.id;
  assert.equal(result.total, 28);
  assert.equal(result.completed, result.total);
  assert.equal(result.contributors.length, 2);
  assert(Math.max(...Object.values(result.peakAssignments)) > 1, "Several assignments must overlap on one browser");
  const job = await api(path);
  assert.equal(job.revision, result.revision);
  assert(job.tiles.every((tile) => tile.timing && tile.timing.persistenceMs >= 0 && tile.timing.verificationMs >= 0));
  assert(job.tiles.some((tile) => tile.timing.executionMs !== null && tile.timing.queueMs !== null));
  assert(job.tiles.some((tile) => tile.timing.transportEstimateMs !== null));
  assert(job.tiles.every((tile) => tile.timing.dispatchBytes > 0 && tile.timing.resultBytes > 0));
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.duplicateTiles = false; })));
  assert.equal(new Set(job.tiles.map((tile) => tile.number)).size, result.total);
  assert(job.tiles.every((tile) => tile.status === "done" && tile.attempts === 1));
  const seen = new Uint8Array(parameters.width * parameters.height);
  let cursor = 0;
  let compared = 0;
  const rendered = new Map();
  do {
    const batch = await api(path + "/tiles?after=" + cursor);
    for (const item of batch) {
      const geom = job.tiles[item.number - 1];
      const raw = Buffer.from(item.counts, "base64");
      assert.equal(raw.length, geom.width * geom.height * 2);
      for (let y = 0; y < geom.height; y++) for (let x = 0; x < geom.width; x++) {
        const index = (geom.y + y) * parameters.width + geom.x + x;
        assert.equal(seen[index]++, 0, "Overlapping tiles");
        const actual = raw.readUInt16LE((y * geom.width + x) * 2);
        const expected = oracle(geom.x + x, geom.y + y, parameters);
        assert.equal(actual, expected, "Pixel " + index);
        compared++;
      }
      cursor = item.ordinal;
      rendered.set(item.number, raw);
    }
    if (!batch.length) break;
  } while (cursor < job.total);
  assert.equal(compared, parameters.width * parameters.height);
  const snapshots = await page.evaluate((id) => window.renderProgress.filter(([job]) => job === id), result.id);
  assert(snapshots.every(([, count, version, detailVersion, done]) => version === detailVersion && count === done));
  const progress = snapshots.map(([, count]) => count);
  assert(progress.some((count) => count > 0 && count < result.total));
  await page.getByRole("img", { name: "Mandelbrot render, 28 of 28 tiles drawn" }).waitFor();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PNG" }).click();
  await (await download).saveAs(join(output, "mandelbrot-400x256.png"));
  const pngBytes = await readFile(join(output, "mandelbrot-400x256.png"));
  const png = PNG.sync.read(pngBytes);
  assert.equal(png.width, parameters.width);
  assert.equal(png.height, parameters.height);
  const exportDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export run (.zip)", exact: true }).click();
  const archivedExportPath = join(output, "mandelbrot-run.zip");
  await (await exportDownload).saveAs(archivedExportPath);
  const bundle = unzipSync(await readFile(archivedExportPath));
  assert.deepEqual(Object.keys(bundle).sort(), ["image.png", "timings.json"]);
  assert.deepEqual(Buffer.from(bundle["image.png"]), pngBytes);
  const exportedJob = JSON.parse(strFromU8(bundle["timings.json"]));
  assert.equal(exportedJob.id, job.id);
  assert.equal(exportedJob.revision, job.revision);
  assert.equal(exportedJob.tiles.length, job.total);
  const {colorTile} = await import("../../shared/mandelbrot.mjs");
  for (const tile of job.tiles) {
    const colors = Buffer.from(colorTile(rendered.get(tile.number), parameters.iterations));
    for (let y = 0; y < tile.height; y++) {
      const start = ((tile.y + y) * png.width + tile.x) * 4;
      assert.deepEqual(png.data.subarray(start, start + tile.width * 4), colors.subarray(y * tile.width * 4, (y + 1) * tile.width * 4));
    }
  }
  evidence.checks.push("Distinct tasks on two browser workers, duplicate responses ignored, " + compared + " independently verified pixels, version and timings checked, PNG match");
  evidence.render = { ...result, samples: compared, progressValues: [...new Set(progress)] };
  await capture("live-render");
  await view("Performance");
  const timingDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download timings" }).click();
  const timingsFile = join(output, "full-set-timings.json");
  await (await timingDownload).saveAs(timingsFile);
  assert.deepEqual(JSON.parse(await readFile(timingsFile, "utf8")), job);
  await capture("live-performance");
  await view("Activity");
  await capture("live-activity");
  await page.setViewportSize({ width: 390, height: 844 });
  await view("Workloads");
  assert(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), "Mobile layout overflow");
  await capture("live-render-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });

  // Inject a failure at the browser WebSocket, while the other browser remains available.
  await alpha.device.evaluate(() => { window.dropOnTile = 2; window.tileResponseDelay = 200; });
  const large = { scene: "valley", width: 1024, height: 768, iterations: 1100 };
  const recovery = await api(cluster + "/renders", large);
  await page.locator("summary#render-history").click();
  await page.getByRole("button", { name: /^Seahorse valley/ }).click();
  await page.waitForFunction(() => {
    const label = document.querySelector(".render-canvas canvas")?.getAttribute("aria-label");
    const drawn = Number(label?.match(/, (\d+) of 192/)?.[1] ?? 0);
    return drawn > 5 && drawn < 192;
  });
  await capture("live-progress");
  const recovered = await until(async () => {
    const current = await api(cluster + "/renders/" + recovery.id);
    if (current.status === "failed") throw Error(current.error);
    return current.status === "completed" && current;
  }, "render completion after disconnect", 30000);
  assert.equal(recovered.completed, recovered.total);
  assert(recovered.reassignments >= 2);
  assert(recovered.tiles.some((tile) => tile.attempts > 1));
  const recoveryEvents = await api(cluster + "/renders/" + recovery.id + "/events");
  const retry = recoveryEvents.find((entry) => entry.kind === "dispatch" && entry.retry);
  assert(retry);
  const first = recoveryEvents.find((entry) => entry.kind === "dispatch" && entry.tile === retry.tile && !entry.retry);
  assert(first && first.worker !== retry.worker, "Interrupted tile must move to the other browser");
  await until(async () => (await api(cluster)).workers.some((entry) => entry.name === "Chrome A" && entry.slots === 3), "automatic worker reconnect");
  await alpha.device.evaluate(() => { window.tileResponseDelay = 0; });
  evidence.checks.push("In-flight WebSocket disconnect triggered Wasimoff reassignment; all " + recovered.total + " tiles returned");
  evidence.recovery = { elapsedMs: recovered.elapsedMs, completed: recovered.completed, reassignments: recovered.reassignments,
    firstAssignment: first.text, secondAssignment: retry.text };
  await page.getByRole("button", { name: /^Seahorse valley/ }).click();
  await page.getByRole("img", { name: "Mandelbrot render, 192 of 192 tiles drawn" }).waitFor();
  await page.getByText("Tile accepted · Render completed", { exact: true }).waitFor();
  await capture("live-valley");
  await view("Network");
  await page.getByText("Tile accepted · Render completed", { exact: true }).waitFor();
  const mapHandoff = page.getByRole("status", { name: "Work unit handoff" });
  await mapHandoff.getByText("Result verified", { exact: true }).waitFor();
  assert.equal(await page.locator('.map-node[data-handoff-role="source"]').count(), 1);
  assert.equal(await page.locator('.map-node[data-handoff-role="replacement"]').count(), 1);
  assert.notEqual(recovered.recovery.fromId, recovered.recovery.toId);
  const traffic = page.getByRole("region", { name: "Workload traffic" });
  await traffic.getByText("192 / 192 tiles verified", { exact: true }).waitFor();
  assert.equal(await traffic.getByRole("progressbar", { name: "Verified workload progress" }).getAttribute("value"), "192");
  await capture("recovery-topology");
  await page.getByRole("button", { name: "Light theme" }).click();
  await capture("recovery-topology-light");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.querySelector("main").scrollWidth <= innerWidth));
  await capture("recovery-topology-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("button", { name: "Light theme" }).click();
  await view("Activity");
  await page.getByRole("button", { name: "Selected render", exact: true }).click();
  const milestones = page.getByRole("region", { name: "Job milestones" });
  await milestones.getByRole("heading", { name: `Tile ${recovered.recovery.tile} handoff` }).waitFor();
  for (const label of ["Dispatch", "Reassigned", "Result accepted", "Job ended"]) {
    await milestones.getByText(label, { exact: true }).waitFor();
  }
  await capture("activity-recovery");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.querySelector("main").scrollWidth <= innerWidth));
  await capture("activity-recovery-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("searchbox", { name: "Search activity" }).fill(retry.text);
  await page.getByRole("region", { name: "Render timeline" }).getByText(retry.text, { exact: true }).waitFor();
  evidence.checks.push("Browser displayed partially drawn results, a quantified job handoff and searchable reassignment events");

  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.tileResponseDelay = 850; })));
  const cancelled = await api(cluster + "/renders", large);
  await until(async () => (await api(cluster + "/renders/" + cancelled.id)).tiles.some(({ status }) => status === "running"), "in-flight cancellation target");
  await api(cluster + "/renders/" + cancelled.id + "/cancel", {});
  const stopped = await until(async () => {
    const current = await api(cluster + "/renders/" + cancelled.id);
    return current.status === "cancelled" && current;
  }, "cancellation");
  assert(stopped.completed < stopped.total);
  await sleep(1000);
  assert.equal((await api(cluster + "/renders/" + cancelled.id)).completed, stopped.completed);
  assert.equal((await request(operatorContext, cluster + "/renders/" + cancelled.id + "/image.png")).status(), 409);
  await until(async () => (await api(cluster)).workers.every(({ slots, slotLimit, busy, assignments }) =>
    slots > 1 && slots === slotLimit && busy === 0 && assignments.length === 0), "reconnected capacity after cancelled in-flight work", 5000);
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.tileResponseDelay = 0; })));
  evidence.checks.push("Cancellation after dispatch fenced delayed results, restored browser capacity and disallowed PNG export");

  const { defaultSimulation, simulationInput, countOutcomes } = await import("../../shared/queue-simulation.mjs");
  const { openWasiKernel } = await import("../../shared/wasi-kernel.mjs");
  const simulationParameters = { ...defaultSimulation, kind: "queue-risk", arrivals: 2048, replications: 512, batchSize: 16 };
  await alpha.device.evaluate(() => { window.dropOnTile = 2; window.tileResponseDelay = 140; });
  await beta.device.evaluate(() => { window.tileResponseDelay = 100; });
  await view("Workloads");
  await page.getByRole("combobox", { name: /^Workload/ }).selectOption("queue-risk");
  await page.getByRole("combobox", { name: /Execution strategy/ }).selectOption("fixed");
  await page.getByRole("combobox", { name: /^Arrivals per replication/ }).selectOption("2048");
  await page.getByLabel("Replications", { exact: true }).fill("512");
  await page.getByRole("combobox", { name: /^Replications per batch/ }).selectOption("16");
  await page.getByRole("button", { name: "Start simulation" }).click();
  const simulationJob = await until(async () => (await api(cluster)).renders.find((entry) => entry.kind === "queue-risk"), "workload submitted in the UI");
  const simulationPath = cluster + "/renders/" + simulationJob.id;
  await page.getByRole("img", { name: /Estimated breach risk/ }).waitFor();
  const partialSimulation = await api(simulationPath);
  assert(partialSimulation.statistics.n > 0 && partialSimulation.statistics.n < simulationParameters.replications);
  await page.getByRole("link", { name: "Download results" }).waitFor();
  const simulated = await api(simulationPath);
  assert.equal(simulated.statistics.n, 512);
  assert(simulated.reassignments >= 1);
  assert.equal(simulated.statistics.checkpoints.length, 32);
  const expectedFlags = openWasiKernel(await WebAssembly.compile(await readFile(join(frontend, ".live", "queue-simulation.wasm"))))(
    simulationInput(simulationParameters, { first: 0, count: 512 }), 512);
  const stats = countOutcomes(expectedFlags);
  const resultPath = simulationPath + "/simulation.json";
  const simulationResult = await api(resultPath);
  assert.equal(simulationResult.baseline.breaches, stats.baseline);
  assert.equal(simulationResult.expanded.breaches, stats.expanded);
  assert.equal(simulationResult.prevented.breaches, stats.baseline - stats.expanded);
  const simBundleResponse = await request(operatorContext, simulationPath + "/export.zip");
  assert.equal(simBundleResponse.headers()["content-type"], "application/zip");
  const simBundle = unzipSync(await simBundleResponse.body());
  assert.deepEqual(Object.keys(simBundle).sort(), ["simulation.json", "timings.json"]);
  assert.deepEqual(JSON.parse(strFromU8(simBundle["simulation.json"])), simulationResult);
  assert.equal(JSON.parse(strFromU8(simBundle["timings.json"])).id, simulated.id);
  await page.getByRole("slider", { name: "Inspect checkpoint" }).press("Home");
  await page.getByText(/16 of 512 verified replications/).waitFor();
  await page.getByRole("button", { name: "Latest estimate" }).click();
  await page.getByText(/512 of 512 verified replications/).waitFor();
  await capture("queue-risk-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth), "Mobile simulation overflow");
  await capture("queue-risk-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });
  assert.equal((await request(alpha.context, resultPath)).status(), 401);
  assert.equal((await request(alpha.context, simulationPath + "/export.zip")).status(), 401);
  assert.equal((await request(operatorContext, simulationPath + "/image.png")).status(), 404);
  await until(async () => (await api(cluster)).workers.every(({ slots, busy }) => slots > 0 && busy === 0), "capacity after simulation loss");
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.tileResponseDelay = 700; })));
  const stoppedSim = await api(cluster + "/renders", simulationParameters);
  const stoppedSimPath = cluster + "/renders/" + stoppedSim.id;
  await until(async () => (await api(stoppedSimPath)).tiles.some(({ status }) => status === "running"), "simulation cancellation target");
  assert.equal((await request(operatorContext, cluster + "/archive", {})).status(), 409);
  await api(stoppedSimPath + "/cancel", {});
  const simulationCancelled = await until(async () => {
    const current = await api(stoppedSimPath);
    return current.status === "cancelled" && current;
  }, "simulation cancellation");
  await sleep(800);
  assert.deepEqual((await api(stoppedSimPath)).statistics, simulationCancelled.statistics);
  assert.equal((await request(operatorContext, stoppedSimPath + "/simulation.json")).status(), 409);
  assert.equal((await request(operatorContext, stoppedSimPath + "/export.zip")).status(), 409);
  await until(async () => (await api(cluster)).workers.every(({ slots, busy }) => slots > 0 && busy === 0), "capacity after simulation cancellation");
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.tileResponseDelay = 0; })));
  evidence.simulation = { interimReplications: partialSimulation.statistics.n, final: stats, reassignments: simulated.reassignments };
  evidence.checks.push("Queue risk submitted in the workspace and recovered in-flight batches. Verified progressive checkpoints, seeded totals, export, cancellation and cluster permissions.");

  const other = (await api("/clusters", { name: "Separate cluster" })).id;
  const otherCluster = "/clusters/" + other;
  const localHold = await api(otherCluster + "/renders", { ...simulationParameters, replications: 32768,
    arrivals: 32768, batchSize: 512, strategy: "local" });
  const localHoldPath = otherCluster + "/renders/" + localHold.id;
  await until(async () => (await api(localHoldPath)).tiles.some(({status}) => status === "running"), "local CPU reservation");
  const remotePlan = await api(cluster + "/renders", { ...simulationParameters, replications: 2048, strategy: "adaptive" });
  const remotePlanPath = cluster + "/renders/" + remotePlan.id;
  const remoteComplete = await until(async () => {
    const value = await api(remotePlanPath);
    if (value.status === "failed") throw Error(value.error);
    return value.status === "completed" && value;
  }, "adaptive job while host is busy");
  assert.equal(remoteComplete.strategy.route, "distributed");
  assert(remoteComplete.contributors.every(({ id }) => remoteComplete.strategy.participants.some((item) => item.id === id)));
  for (const { id, slots } of remoteComplete.strategy.participants) assert((remoteComplete.peakAssignments[id] ?? 0) <= slots);
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => {
    window.tileResponseDelay = 180;
    window.holdTileResponse = true;
    window.heldTileResponse = false;
    window.heldReplies = [];
  })));
  const adaptiveRecovery = await api(cluster + "/renders", { ...simulationParameters, replications: 4096, strategy: "adaptive" });
  const adaptiveRecoveryPath = cluster + "/renders/" + adaptiveRecovery.id;
  const assigned = await until(async () => (await api(adaptiveRecoveryPath)).tiles.find((task) => task.status === "running"), "adaptive recovery assignment");
  assert.notEqual(assigned.workerName, "Gateway workstation");
  const departing = assigned.workerName === "Chrome A" ? alpha.device : beta.device;
  const surviving = departing === alpha.device ? beta.device : alpha.device;
  await departing.waitForFunction(() => window.heldTileResponse && window.testWorkerSocket?.readyState === WebSocket.OPEN);
  await surviving.evaluate(() => {
    window.holdTileResponse = false;
    window.heldReplies.splice(0).forEach((reply) => reply());
  });
  await departing.evaluate(() => {
    window.holdTileResponse = false;
    window.heldReplies.length = 0;
    window.testWorkerSocket.close(4000, "Test: disconnected with an unreturned assignment");
  });
  const recoveredAdaptive = await until(async () => {
    const value = await api(adaptiveRecoveryPath);
    if (value.status === "failed") throw Error(value.error);
    return value.status === "completed" && value;
  }, "adaptive job restored eligible capacity");
  assert(recoveredAdaptive.strategy.adjustments.some((note) => /disconnected/.test(note)));
  const adaptiveEvents = await api(adaptiveRecoveryPath + "/events");
  assert(adaptiveEvents.some((event) => event.kind === "retry" && event.worker && event.tile));
  assert.equal(recoveredAdaptive.statistics.n, 4096);
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => { window.tileResponseDelay = 0; })));
  await api(localHoldPath + "/cancel", {});
  const cancelledLocal = await until(async () => {
    const value = await api(localHoldPath);
    return value.status === "cancelled" && value;
  }, "cancelled gateway CPU workload");
  assert(cancelledLocal.completed < cancelledLocal.total);
  const localPlan = await api(cluster + "/renders", { ...simulationParameters, strategy: "adaptive" });
  const localPath = cluster + "/renders/" + localPlan.id;
  const localComplete = await until(async () => {
    const value = await api(localPath);
    if (value.status === "failed") throw Error(value.error);
    return value.status === "completed" && value;
  }, "completed gateway CPU workload");
  assert.equal(localComplete.strategy.route, "local");
  assert.equal(localComplete.statistics.baseline, stats.baseline);
  assert.equal(localComplete.statistics.expanded, stats.expanded);
  assert.deepEqual(localComplete.contributors.map(({ id }) => id), ["workstation"]);
  if (await page.locator(".console-history").getAttribute("open") === null) await page.locator("summary#render-history").click();
  await page.getByRole("button", { name: /Queue risk · seed 2026/ }).first().click();
  await page.getByRole("region", { name: "Execution plan" }).getByText("Measured gateway time", { exact: true }).waitFor();
  await capture("adaptive-execution-plan");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), "Mobile execution plan overflow");
  await capture("adaptive-execution-plan-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });
  evidence.adaptive = { remote: remoteComplete.strategy, recovered: recoveredAdaptive.strategy, local: localComplete.strategy };
  evidence.checks.push("Adaptive broker placement obeyed selected capacity while another cluster used the local pool. Host cancellation released the pool and local output matched fixed Wasimoff.");
  assert.equal((await request(operatorContext, "/clusters/" + other + "/renders/" + simulationJob.id + "/simulation.json")).status(), 404);
  assert.equal((await request(operatorContext, cluster + "/renders", { ...simulationParameters, arrivals: 32768, batchSize: 1024, replications: 8192 })).status(), 400);
  assert.equal((await request(operatorContext, "/clusters/" + other + "/renders/" + result.id)).status(), 404);
  assert.equal((await request(alpha.context, path)).status(), 401);
  const binary = { headers: { Accept: "application/vnd.swarmcloud.tiles.v1" } };
  assert.equal((await operatorContext.request.get(base + "/api/live/clusters/" + other + "/renders/" + result.id + "/tiles", binary)).status(), 404);
  assert.equal((await alpha.context.request.get(base + "/api/live" + path + "/tiles", binary)).status(), 401);
  assert.equal((await request(operatorContext, cluster + "/renders", { ...parameters, width: 4096 })).status(), 400);
  await Promise.all([alpha.device, beta.device].map((device) => device.evaluate(() => {
    window.corruptTiles = false;
    window.tileResponseDelay = 380;
  })));
  const { defaultRay, rayInput, partitionRay, placeRGBA } = await import("../../shared/ray-scene.mjs");
  const raySettings = { ...defaultRay, kind: "ray-trace", width: 512, height: 320 };
  await page.goto(base + "/workspace/live/workloads");
  await page.getByRole("combobox", { name: /^Workload/ }).selectOption("ray-trace");
  await page.getByRole("combobox", { name: /^Ray resolution/ }).selectOption("512");
  await page.getByRole("button", { name: "Render scene" }).click();
  const interrupted = await until(async () => (await api(cluster)).renders.find((job) => job.kind === "ray-trace"), "ray tracing submitted in UI");
  const interruptedPath = cluster + "/renders/" + interrupted.id;
  const checkpoint = await until(async () => {
    const partial = await api(interruptedPath);
    return partial.completed > 0 && partial.tiles.some(({status}) => status === "running") && partial;
  }, "a persisted tile and an active assignment before restart");
  const checkpointTiles = await api(interruptedPath + "/tiles");
  await page.waitForFunction(() => {
    const text = document.querySelector("canvas[aria-label^='Prism Foundry']")?.getAttribute("aria-label");
    const drawn = Number(text?.match(/, (\d+) of 40/)?.[1] ?? 0);
    return drawn > 0 && drawn < 40;
  });
  await page.locator('.render-optics__tiles rect[data-state="running"]').first().waitFor();
  await page.getByRole("button", { name: "Focus render" }).click();
  await page.getByRole("button", { name: "Show setup" }).waitFor();
  assert(!await page.getByRole("combobox", { name: /^Workload/ }).isVisible());
  await capture("ray-focused-progress");
  await page.getByRole("button", { name: "Show setup" }).click();
  await capture("ray-progress");
  await new Promise((resolve) => { gateway.once("exit", resolve); gateway.kill(); });
  await boot();
  assert.deepEqual(await api(resultPath), simulationResult);
  const afterRestart = await api(interruptedPath);
  assert.equal(afterRestart.status, "waiting");
  assert(afterRestart.completed >= checkpoint.completed);
  assert(afterRestart.completed > 0 && afterRestart.completed < afterRestart.total);
  assert(!afterRestart.tiles.some(({ status }) => status === "running"));
  assert.equal((await api(interruptedPath + "/tiles")).length, afterRestart.completed);
  assert.deepEqual((await api(interruptedPath + "/tiles")).slice(0, checkpointTiles.length), checkpointTiles);
  await page.goto(base + "/workspace/live/workloads");
  await page.locator('section[aria-labelledby="live-render-title"]').getByText("Waiting to resume", { exact: true }).waitFor();
  await capture("waiting-to-resume");
  await alpha.device.reload();
  await alpha.device.getByRole("checkbox", { name: /I agree to run/ }).check();
  await alpha.device.getByRole("button", { name: "Start sharing" }).click();
  await until(async () => (await api(cluster)).workers.some(({ slots }) => slots > 0), "explicit consent after gateway restart");
  const resumed = await until(async () => {
    const job = await api(interruptedPath);
    if (job.status === "failed") throw Error(job.error);
    return job.status === "completed" && job;
  }, "completed resumed job", 30000);
  assert.equal(resumed.completed, resumed.total);
  assert.equal(resumed.recoveries, 1);
  const rayPng = await request(operatorContext, interruptedPath + "/image.png");
  assert(rayPng.ok());
  const rayImage = PNG.sync.read(await rayPng.body());
  assert.equal(rayImage.width, 512);
  assert.equal(rayImage.height, 320);
  const expectedRay = new Uint8Array(rayImage.width * rayImage.height * 4);
  const rayCPU = openWasiKernel(await WebAssembly.compile(await readFile(join(frontend, ".live", "ray-trace.wasm"))));
  for (const tile of partitionRay(raySettings)) placeRGBA(expectedRay, rayImage.width, tile, rayCPU(rayInput(raySettings, tile), tile.width * tile.height * 4));
  assert.deepEqual(new Uint8Array(rayImage.data), expectedRay);
  await page.getByRole("img", { name: "Prism Foundry, 40 of 40 tiles drawn" }).waitFor();
  await capture("ray-completed");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), "Ray workspace overflows at mobile width");
  await capture("ray-mobile");
  await page.setViewportSize({ width: 1440, height: 960 });
  evidence.checks.push("Path tracing painted a progressive image. A hard gateway kill preserved accepted bytes and the completed PNG matched direct CPU byte for byte.");
  const rayStop = await api(cluster + "/renders", { ...raySettings, width: 1024, height: 640, samples: 64 });
  const rayStopPath = cluster + "/renders/" + rayStop.id;
  await until(async () => (await api(rayStopPath)).tiles.some(({ status }) => status === "running"), "ray cancellation target");
  await api(rayStopPath + "/cancel", {});
  const stoppedRay = await until(async () => {
    const state = await api(rayStopPath);
    return state.status === "cancelled" && state;
  }, "cancelled ray render");
  await sleep(500);
  assert.equal((await api(rayStopPath)).completed, stoppedRay.completed);
  assert.equal((await request(operatorContext, rayStopPath + "/image.png")).status(), 409);
  await until(async () => (await api(cluster)).workers.some(({ slots, busy }) => slots > 0 && busy === 0), "ray cancellation restored provider capacity");
  evidence.checks.push("Ray cancellation stopped new accepted tiles and withheld the incomplete PNG.");
  await alpha.device.evaluate(() => { window.tileResponseDelay = 200; });
  const brokerVictim = await api(cluster + "/renders", { ...simulationParameters, replications: 2048 });
  const brokerPath = cluster + "/renders/" + brokerVictim.id;
  await until(async () => (await api(brokerPath)).tiles.some(({ status }) => status === "running"), "broker fault target");
  gateway.send({ type: "broker-stop", cluster: cluster.slice("/clusters/".length) });
  const brokerResumed = await until(async () => {
    const job = await api(brokerPath);
    if (job.status === "failed") throw Error(job.error);
    return job.status === "completed" && job;
  }, "broker-loss recovery", 30000);
  assert.equal(brokerResumed.statistics.n, 2048);
  assert((await api(brokerPath + "/events")).some(({ kind }) => kind === "retry"));
  const localVictim = await api(otherCluster + "/renders", { ...simulationParameters, replications: 8192,
    arrivals: 32768, batchSize: 512, strategy: "local" });
  const localVictimPath = otherCluster + "/renders/" + localVictim.id;
  await until(async () => (await api(localVictimPath)).tiles.some(({ status }) => status === "running"), "local worker fault target");
  gateway.send("local-worker-stop");
  const localResumed = await until(async () => {
    const job = await api(localVictimPath);
    if (job.status === "failed") throw Error(job.error);
    return job.status === "completed" && job;
  }, "local WASM worker replacement", 30000);
  assert.equal(localResumed.statistics.n, 8192);
  assert((await api(localVictimPath + "/events")).some(({ text }) => /Restarting local execution/.test(text)));
  evidence.checks.push("A terminated local CPU lane was replaced and its work retried successfully.");
  const suspect = await worker(otherCluster, "Invalid result fixture", 1);
  await suspect.device.evaluate(() => { window.corruptTiles = true; });
  for (let i = 0; i < 3; i++) {
    if ((await api(otherCluster)).workers[0].health.blockedUntil > Date.now()) break;
    const invalid = await api(otherCluster + "/renders", parameters);
    const rejected = await until(async () => {
      const state = await api(otherCluster + "/renders/" + invalid.id);
      assert.equal(state.completed, 0);
      return ["failed", "waiting"].includes(state.status) && state;
    }, "invalid output excluded");
    if (rejected.status === "waiting") await api(otherCluster + "/renders/" + invalid.id + "/cancel", {});
  }
  const rejectedWorker = (await api(otherCluster)).workers[0];
  assert(rejectedWorker.health.invalid >= 3 && rejectedWorker.health.blockedUntil > Date.now());
  assert.equal((await request(suspect.context, "/sharing", { action: "start", consent: true, slots: 1,
    capabilities: { wasm: true } })).status(), 429);
  evidence.checks.push("Repeated invalid results never committed and the offending worker was temporarily blocked.");
  evidence.durable = { gatewayCheckpoint: afterRestart.completed, gatewayCompleted: resumed.completed, brokerCompleted: brokerResumed.completed };
  evidence.checks.push("Private broker process loss recovered the same job after the opted-in browser reconnected.");
  assert.deepEqual((await api(path)).tiles, job.tiles);
  assert.deepEqual(await (await request(operatorContext, path + "/image.png")).body(), await readFile(join(output, "mandelbrot-400x256.png")));
  evidence.checks.push("Bad tile output reached terminal failure after retry, invalid bounds and cross-cluster access rejected, history and image persisted across restart");
  await page.goto(base + "/workspace/live/performance");
  await page.getByRole("heading", { name: "Worker contributions" }).waitFor();
  assert.equal(await page.getByRole("navigation", { name: "Workspace", exact: true }).getByRole("link", { name: "Performance" }).getAttribute("aria-current"), "page");
  evidence.checks.push("Landing opens live workspace, explicit Rehearsal mode, live deep links and current navigation");
  assert(!logs.some((line) => line.startsWith("Browser: ")), logs.join("\n"));
})().catch((error) => {
  evidence.failure = error.message;
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  await stop();
  evidence.logs = logs.slice(-18);
  await writeFile(join(output, "render-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify({ checks: evidence.checks, render: evidence.render, recovery: evidence.recovery, failure: evidence.failure }, null, 2));
});
