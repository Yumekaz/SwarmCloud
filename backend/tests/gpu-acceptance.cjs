const gatewayReady = require("./gateway-ready.cjs");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdir, mkdtemp, readFile, writeFile } = require("node:fs/promises");
const { resolve } = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { chromium } = require("playwright-core");

const frontend = resolve(__dirname, "../../frontend");
const base = "http://127.0.0.1:3018";
const output = resolve(frontend, process.env.SWARMCLOUD_EVIDENCE_DIR ?? resolve(frontend, ".live/phase-4b/gpu-acceptance"));
let browser, gateway, operator;

async function until(read, label) {
  for (let i = 0; i < 240; i++) {
    const value = await read();
    if (value) return value;
    await sleep(50);
  }
  throw new Error("Timed out: " + label);
}

async function api(path, body) {
  const url = base + "/api/live" + path;
  const response = body === undefined ? await operator.request.get(url)
    : await operator.request.post(url, { headers: { Origin: base }, data: body });
  const value = await response.json();
  assert(response.ok(), path + " returned " + response.status() + " " + (value.error ?? ""));
  return value;
}

async function worker(cluster, name, gpu) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (gpu) await page.addInitScript(() => {
    if (!globalThis.GPUAdapter || !globalThis.GPUQueue) return;
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...args) {
      window.testDevice = await requestDevice.apply(this, args);
      return window.testDevice;
    };
    const submit = GPUQueue.prototype.submit;
    GPUQueue.prototype.submit = function (...args) {
      if (window.loseGPUOnSubmit) {
        window.loseGPUOnSubmit = false;
        window.testDevice.destroy();
        throw new Error("Acceptance: device lost during GPU submission");
      }
      return submit.apply(this, args);
    };
  });
  const invitation = await api(cluster + "/invite", {});
  await page.goto(invitation.link);
  await page.getByLabel("Device name").fill(name);
  await page.getByRole("button", { name: "Join cluster" }).click();
  await page.getByLabel("CPU slots").selectOption("2");
  await page.getByRole("checkbox", { name: /I agree to run/ }).check();
  if (gpu) await page.getByRole("checkbox", { name: /Allow one WebGPU/ }).check();
  await page.getByRole("button", { name: "Start sharing" }).click();
  const state = await until(async () => (await api(cluster)).workers.find((entry) => entry.name === name && entry.slots === 2), name + " ready");
  if (gpu) assert.equal(state.gpuStatus, "ready", "A hardware GPU that passes the CPU oracle is required for this acceptance suite.");
  return { page, state };
}

(async () => {
  await mkdir(output, { recursive: true });
  const data = await mkdtemp(resolve(frontend, ".live/gpu-acceptance-"));
  gateway = spawn(process.execPath, [resolve(__dirname, "../server.mjs")], { cwd: frontend, windowsHide: true, stdio: ["ignore", "ignore", "inherit", "ipc"],
    env: { ...process.env, SWARMCLOUD_DATA_DIR: data, SWARMCLOUD_ORIGIN: base, SWARMCLOUD_BIND: "127.0.0.1",
      SWARMCLOUD_TLS_KEY: "", SWARMCLOUD_TLS_CERT: "", SWARMCLOUD_OPERATOR_LOOPBACK_PORT: "", SWARMCLOUD_PROXY_PORT: "" } });
  await gatewayReady(gateway);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  operator = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  await api("/owner", { key: (await readFile(resolve(data, "operator-key.txt"), "utf8")).trim() });
  const { id } = await api("/clusters", { name: "WebGPU acceptance" });
  const cluster = "/clusters/" + id;
  const gpu = await worker(cluster, "Hardware Radeon", true);
  await worker(cluster, "CPU browser", false);
  const settings = { kind: "queue-risk", seed: 4294967295, replications: 8192, arrivals: 32768, batchSize: 512,
    demand: 23, servers: 4, targetMs: 250 };
  async function outcomes(job) {
    const parts = [];
    let after = 0;
    while (parts.length < job.total) {
      const rows = await api(cluster + "/renders/" + job.id + "/tiles?after=" + after);
      assert(rows.length);
      parts.push(...rows);
      after = rows.at(-1).ordinal;
    }
    return Buffer.concat(parts.sort((a, b) => a.number - b.number).map((row) => Buffer.from(row.counts, "base64")));
  }
  async function execute(acceleration) {
    const { id: jobId } = await api(cluster + "/renders", { ...settings, acceleration });
    return until(async () => {
      const job = await api(cluster + "/renders/" + jobId);
      if (job.status === "failed") throw new Error(job.error);
      return job.status === "completed" && job;
    }, "completed " + acceleration);
  }
  const mixed = await execute("prefer-gpu");
  assert(mixed.backends.gpu > 0 && mixed.backends.cpu > 0, JSON.stringify(mixed.backends));
  assert(mixed.tiles.some((tile) => tile.timing?.gpuComputeMs > 0) || !gpu.state.gpu.adapter.timestamps);
  const page = await operator.newPage();
  await page.goto(base + "/workspace/live/performance");
  await page.getByText(`${mixed.backends.gpu} WebGPU`, { exact: true }).waitFor();
  await page.screenshot({ path: resolve(output, "heterogeneous-performance.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
  await page.screenshot({ path: resolve(output, "heterogeneous-mobile.png"), fullPage: true });
  await gpu.page.evaluate(() => { window.loseGPUOnSubmit = true; });
  const fallback = await execute("prefer-gpu");
  assert.equal(await gpu.page.evaluate(() => window.loseGPUOnSubmit), false, "The real GPU failure injection must run");
  assert.equal(fallback.backends.gpu, 0);
  assert.equal(fallback.backends.cpu, fallback.total);
  assert.deepEqual(fallback.statistics, mixed.statistics);
  assert.deepEqual(await outcomes(fallback), await outcomes(mixed));
  await until(async () => (await api(cluster)).workers.find((entry) => entry.name === "Hardware Radeon" && entry.gpuStatus === "unavailable" && entry.slots === 2), "CPU sharing after device loss");
  const evidence = { independentPhysicalDevices: false, profile: gpu.state.gpu,
    mixed: { backends: mixed.backends, statistics: mixed.statistics }, fallback: { backends: fallback.backends },
    check: "Real GPU submissions used one opted-in lane. Injected device loss returned the same seeded result entirely through Wasimoff CPU fallback." };
  await writeFile(resolve(output, "gpu-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify(evidence));
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await browser?.close();
  if (gateway?.connected) await new Promise((resolve) => { gateway.once("exit", resolve); gateway.send("shutdown"); });
});
