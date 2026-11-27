const gatewayReady = require("./gateway-ready.cjs");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdir, mkdtemp, readFile, writeFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { chromium } = require("playwright-core");

const frontend = resolve(__dirname, "../../frontend");
const base = "http://127.0.0.1:3017";
const artifacts = resolve(frontend, process.env.SWARMCLOUD_EVIDENCE_DIR ?? join(frontend, ".live/phase-4f/acceptance"));
const embedded = 'iframe[title="SwarmCraft interactive world"]';
const evidence = { physicalHosts: 1, checks: [], comparisons: [] };
const diagnostics = [];
let gateway, browser, operator, page;

async function until(get, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await get();
    if (found) return found;
    await wait(40);
  }
  throw Error("Timed out waiting for " + label);
}

async function boot(data) {
  gateway = spawn(process.execPath, [resolve(__dirname, "../server.mjs")], { cwd: frontend, windowsHide: true,
    env: { ...process.env, SWARMCLOUD_DATA_DIR: data, SWARMCLOUD_BIND: "127.0.0.1", SWARMCLOUD_ORIGIN: base,
      SWARMCLOUD_ACCEPTANCE_FAULTS: "ipc", SWARMCLOUD_TLS_KEY: "", SWARMCLOUD_TLS_CERT: "",
      SWARMCLOUD_PROXY_PORT: "", SWARMCLOUD_OPERATOR_LOOPBACK_PORT: "" },
    stdio: ["ignore", "pipe", "pipe", "ipc"] });
  for (const stream of [gateway.stdout, gateway.stderr]) stream.on("data", (lines) => diagnostics.push(lines.toString().trim()));
  await gatewayReady(gateway);
}

async function stopGateway() {
  if (gateway?.exitCode === null) await new Promise((done) => { gateway.once("exit", done); gateway.send("shutdown"); });
}

function request(path, input) {
  const url = base + "/api/live" + path;
  return input === undefined ? operator.request.get(url) : operator.request.post(url, { headers: { origin: base }, data: input });
}

async function api(path, input) {
  const response = await request(path, input);
  const json = await response.json();
  assert(response.ok(), "HTTP " + response.status() + ": " + json.error);
  return json;
}

async function screenshot(name) {
  await page.screenshot({ path: join(artifacts, name + ".png"), animations: "disabled" });
}

async function worker(cluster, name) {
  const context = await browser.newContext();
  const device = await context.newPage();
  await device.addInitScript(() => {
    const Native = WebSocket;
    window.WebSocket = class extends Native {
      constructor(url, protocols) {
        super(url, protocols);
        if (new URL(url).pathname !== "/api/live/worker") return;
        window.craftWorkerSocket = this;
        this.addEventListener("message", ({ data }) => {
          if (window.holdChunk && typeof data === "string" &&
            JSON.parse(data).payload?.params?.args?.[0] === "swarmcloud-aster-chunk-v1") {
            window.activeTerrainSequence = JSON.parse(data).sequence;
          }
        });
      }
      send(data) {
        if (window.holdChunk && typeof data === "string") {
          const reply = JSON.parse(data);
          if (reply.sequence === window.activeTerrainSequence && reply.type === "Response") {
            window.heldChunk = () => { if (this.readyState === WebSocket.OPEN) super.send(data); };
            return;
          }
        }
        super.send(data);
      }
    };
  });
  await device.goto((await api(cluster + "/invite", {})).link);
  await device.getByLabel("Device name").fill(name);
  await device.getByRole("button", { name: "Join cluster" }).click();
  await device.getByLabel("CPU slots").selectOption("1");
  await device.getByRole("checkbox", { name: /I agree to run/ }).check();
  await device.getByRole("button", { name: "Start sharing" }).click();
  await until(async () => (await api(cluster)).workers.some((entry) => entry.name === name && entry.slots === 1), name + " registration");
  return device;
}

async function launch(mode, waitForScene = true) {
  await page.getByRole("combobox", { name: /^Generation/ }).selectOption(mode);
  await page.getByRole("button", { name: "Launch world", exact: true }).click();
  const frame = page.frameLocator(embedded);
  if (waitForScene) await frame.getByRole("button", { name: "Explore world" }).waitFor({ timeout: 25000 });
  return frame;
}

(async () => {
  await mkdir(artifacts, { recursive: true });
  const data = await mkdtemp(join(frontend, ".live", "craft-acceptance-"));
  await boot(data);
  browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"],
    ...(process.env.SWARMCLOUD_CHROME ? { executablePath: process.env.SWARMCLOUD_CHROME }
      : process.env.SWARMCLOUD_TEST_BROWSER === "chromium" ? {} : { channel: "chrome" }) });
  evidence.chrome = browser.version();
  operator = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true });
  await api("/owner", { key: (await readFile(join(data, "operator-key.txt"), "utf8")).trim() });
  const { id } = await api("/clusters", { name: "SwarmCraft lab" });
  const cluster = "/clusters/" + id;
  const peer = "/clusters/" + (await api("/clusters", { name: "Isolation fixture" })).id;
  const alpha = await worker(cluster, "Chrome A");
  const beta = await worker(cluster, "Chrome B");
  const { voxelWindow, voxelInput, voxelBytes } = await import("../../shared/voxel-world.mjs");
  const { openWasiKernel } = await import("../../shared/wasi-kernel.mjs");
  const oracle = openWasiKernel(await WebAssembly.compile(await readFile(join(frontend, ".live/voxel-chunk.wasm"))));
  const world = { seed: 187031, preset: "basin", chunks: voxelWindow({ x: -1, z: -1 }, 2) };
  assert.equal((await request(cluster + "/renders", { ...world, kind: "voxel-chunk", chunks: [{ x: 2048, z: 0 }] })).status(), 400);
  const job = await api(cluster + "/renders", { kind: "voxel-chunk", ...world });
  const resource = cluster + "/renders/" + job.id;
  const done = await until(async () => {
    const state = await api(resource);
    if (state.status === "failed") throw Error(state.error);
    return state.status === "completed" && state;
  }, "25 verified terrain chunks");
  assert.equal(done.completed, 25);
  assert.equal(done.contributors.length, 2);
  assert.equal((await request(peer + "/renders/" + job.id + "/tiles")).status(), 404);
  assert.equal((await request(resource + "/image.png")).status(), 404);
  assert.equal((await api(cluster)).renders.length, 0);
  const rows = [...await api(resource + "/tiles"), ...await api(resource + "/tiles?after=16")];
  assert.equal(rows.length, world.chunks.length);
  for (const { number, counts } of rows) {
    assert.deepEqual(Buffer.from(counts, "base64"), Buffer.from(oracle(voxelInput(world, world.chunks[number - 1]), voxelBytes)));
  }
  evidence.initial = { completed: done.completed, elapsedMs: done.elapsedMs,
    contributions: done.contributors.map(({ name, tiles }) => ({ name, chunks: tiles })) };
  evidence.checks.push("Two consenting browser workers generated distinct chunks. Every packed byte matched local WASM. Bounds, cluster scope and workload history isolation held.");

  page = await operator.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((id) => sessionStorage.setItem("swarmcloud-live-cluster", id), id);
  await page.goto(base + "/workspace/playground");
  await page.getByText("Cluster stream connected", { exact: true }).waitFor();
  await page.getByText("Graphics and controls", { exact: true }).click();
  await page.getByRole("combobox", { name: /^View distance/ }).selectOption("2");
  await page.getByRole("combobox", { name: /^Graphics/ }).selectOption("lite");
  await page.getByText("Graphics and controls", { exact: true }).click();
  let frame = await launch("local");
  const coords = page.locator(".craft-stage__coords");
  const before = await coords.innerText();
  await frame.getByRole("button", { name: "Explore world" }).click();
  await page.keyboard.down("KeyW");
  await until(async () => await coords.innerText() !== before, "walking through the terrain");
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyR");
  await until(async () => await coords.innerText() === before, "return to a known edit fixture");
  await page.keyboard.down("KeyK");
  await wait(520);
  await page.keyboard.up("KeyK");
  await frame.locator(".craft-frame__target").filter({ hasText: / · Slate selected/ }).waitFor();
  await page.keyboard.press("KeyQ");
  const edited = await until(async () => await frame.locator("body").evaluate(() => {
    const raw = localStorage.getItem("swarmcraft:aster-v1:basin:187031");
    const edits = raw && JSON.parse(raw);
    return edits?.some((entry) => entry[3] === 0) && edits;
  }), "saved block removal");
  await page.keyboard.press("Digit4");
  await page.keyboard.press("KeyE");
  await until(async () => await frame.locator("body").evaluate(() => {
    const raw = localStorage.getItem("swarmcraft:aster-v1:basin:187031");
    return raw && JSON.parse(raw).some((entry) => entry[3] === 13);
  }), "saved crystal placement");
  await page.keyboard.press("KeyR");
  await until(async () => await coords.innerText() === before, "return to camp");
  await page.locator(".craft-stage-footer").getByText(/p95/).waitFor();
  evidence.localFrameCadence = await page.locator(".craft-stage-footer").innerText();
  evidence.renderer = await frame.locator("canvas").evaluate((canvas) => {
    const gl = canvas.getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "WebGL renderer string unavailable";
  });
  await screenshot("local-gameplay");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close world" }).press("Enter");
  frame = await launch("local");
  assert(await frame.locator("body").evaluate(() => JSON.parse(localStorage.getItem("swarmcraft:aster-v1:basin:187031")).length > 0));
  evidence.checks.push("Production canvas rendered, keyboard moved the player, block removal and crystal placement wrote edits, and the same seed reopened with saved edits.");
  evidence.savedEdits = edited.length;
  await page.getByRole("button", { name: "Close world" }).click();

  const browsers = [{ name: "Chrome A", page: alpha }, { name: "Chrome B", page: beta }];
  await Promise.all(browsers.map(({ page }) => page.evaluate(() => { window.holdChunk = true; })));
  const [windowResponse, newFrame] = await Promise.all([page.waitForResponse((response) => response.ok() &&
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/live" + cluster + "/renders"), launch("swarm", false)]);
  frame = newFrame;
  const firstSwarm = await windowResponse.json();
  const departing = await until(async () => {
    const current = await Promise.all(browsers.map(({ page }) => page.evaluate(() => Boolean(window.heldChunk))));
    return browsers[current.findIndex(Boolean)];
  }, "a browser holding its first terrain reply");
  const survivor = browsers.find((entry) => entry !== departing);
  await departing.page.evaluate(() => {
    window.holdChunk = false;
    window.heldChunk = null;
    window.craftWorkerSocket.close(4000, "Acceptance: lost with an unreturned terrain chunk");
  });
  await survivor.page.evaluate(() => {
    window.holdChunk = false;
    window.heldChunk?.();
    window.heldChunk = null;
  });
  const handoff = page.locator(".craft-handoff");
  await handoff.filter({ hasText: /verified/ }).waitFor({ timeout: 20000 });
  evidence.handoff = await handoff.innerText();
  const interruptedChunk = await until(async () => {
    const events = await api(cluster + "/renders/" + firstSwarm.id + "/events");
    const loss = events.find(({ kind, text }) => kind === "retry" && text.includes("Worker lost while processing chunk"));
    const reassigned = loss && events.find(({ id, kind, retry, tile, worker, text }) =>
      id > loss.id && tile === loss.tile && worker !== loss.worker && kind === "dispatch" && retry && text.startsWith("Reassigned chunk"));
    return reassigned && events.find(({ id, kind, tile, worker }) =>
      id > reassigned.id && kind === "return" && tile === reassigned.tile && worker === reassigned.worker);
  }, "the exact interrupted chunk returned by its replacement");
  const recoveredWindow = await api(cluster + "/renders/" + firstSwarm.id);
  assert.equal(recoveredWindow.tiles[interruptedChunk.tile - 1].status, "done");
  evidence.recovery = { chunk: interruptedChunk.tile, verified: true, windowStatus: recoveredWindow.status,
    accepted: recoveredWindow.completed, total: recoveredWindow.total };
  const highlighted = page.locator(".craft-device").filter({ hasText: departing.name });
  await highlighted.click();
  assert.equal(await highlighted.getAttribute("aria-pressed"), "true");
  await page.locator('.craft-cell[data-muted="true"]').first().waitFor();
  const owned = page.getByRole("button", { name: new RegExp("^Chunk .* ready .* " + survivor.name) }).first();
  await owned.click();
  await page.getByText("Transit est.", { exact: true }).waitFor();
  // Observatory controls can scroll the frame out of view. The renderer pauses
  // there, so return to the stage before waiting for a button created by a frame.
  await page.locator(embedded).scrollIntoViewIfNeeded();
  try {
    await frame.getByRole("button", { name: "Explore world" }).click({ timeout: 30000 });
  } catch (error) {
    console.error("Playground readiness:", JSON.stringify({
      status: await frame.getByRole("status").allTextContents(),
      errors: await page.getByRole("alert").allTextContents(),
      counters: await page.locator(".craft-observatory__numbers").innerText(),
    }));
    throw error;
  }
  await screenshot("swarm-handoff");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Light theme" }).press("Enter");
  await page.setViewportSize({ width: 820, height: 1024 });
  await screenshot("swarm-tablet-light");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => {
    const main = document.querySelector("#workspace-main");
    return main.scrollWidth <= main.clientWidth + 1;
  }));
  await page.getByRole("complementary", { name: "Observatory" }).scrollIntoViewIfNeeded();
  await screenshot("observatory-mobile");
  evidence.checks.push("An injected browser disconnect interrupted a real Wasimoff chunk, another browser took over, and the committed result appeared in the ownership map and handoff.");
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("button", { name: "Close world" }).click();
  await until(async () => !(await api(cluster)).running, "closing the world releases the broker", 25000);
  await page.getByText("Compare terrain modes", { exact: true }).click();
  for (const radius of ["1", "2"]) {
    await page.getByRole("combobox", { name: /^Window size/ }).selectOption(radius);
    await page.getByRole("button", { name: "Run comparison" }).click();
    const exportButton = page.getByRole("button", { name: "Export JSON" });
    await exportButton.waitFor({ timeout: 45000 });
    const [file] = await Promise.all([page.waitForEvent("download"), exportButton.click()]);
    const name = "comparison-" + (radius === "1" ? "9" : "25") + ".json";
    await file.saveAs(join(artifacts, name));
    const report = JSON.parse(await readFile(join(artifacts, name), "utf8"));
    assert.equal(report.trials.length, 9);
    assert.equal(new Set(report.trials.map(({ hash }) => hash)).size, 1);
    evidence.comparisons.push({ name, localSlots: report.localSlots, swarmSlots: report.initialSwarmFreeSlots,
      byMode: Object.fromEntries(["local", "swarm", "adaptive"].map((mode) => [mode, report.trials
        .filter((trial) => trial.mode === mode).map(({ route, readyMs, firstMs }) => ({ route, readyMs, firstMs }))])) });
  }
  await screenshot("terrain-comparison");
  await page.getByRole("link", { name: /Path tracing Render/ }).click();
  await until(async () => await page.getByRole("combobox", { name: /^Workload/ }).inputValue() === "ray-trace", "playground reuses live workload selection");
  evidence.checks.push("Both benchmark window sizes produced identical hashes in all nine measured trials and existing path tracing opened preselected.");
  assert.deepEqual(errors, []);
  await writeFile(join(artifacts, "craft-evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(JSON.stringify(evidence, null, 2));
})().catch(async (error) => {
  console.error(error, diagnostics.slice(-8).join("\n"));
  if (page) await screenshot("failure").catch(() => {});
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  await stopGateway();
});
