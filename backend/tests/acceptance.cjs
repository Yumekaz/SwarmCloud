const gatewayReady = require("./gateway-ready.cjs");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdir, mkdtemp, readFile, writeFile } = require("node:fs/promises");
const { DatabaseSync } = require("node:sqlite");
const { join, resolve } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { chromium } = require("playwright-core");
const { WebSocket } = require("ws");
const chrome = process.env.SWARMCLOUD_CHROME;
const frontend = resolve(__dirname, "../../frontend");
const outputDirectory = resolve(frontend, process.env.SWARMCLOUD_EVIDENCE_DIR || join(frontend, ".live", "evidence"));
const gatewayOrigin = process.env.SC_TEST_ORIGIN || "http://127.0.0.1:3012";
const operatorOrigin = process.env.SC_TEST_OPERATOR_ORIGIN;
const base = operatorOrigin || gatewayOrigin;
const evidence = { checks: [], workerLogs: [], gateway: [], browserFrames: [] };
let gateway;
let browser;
let data;
let clusterId;

async function until(check, name, timeout = 15_000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await wait(160);
  } while (Date.now() < end);
  throw new Error("Timed out waiting for " + name);
}

async function capture(page, filename) {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  return page.screenshot({ path: join(outputDirectory, filename + ".png"), fullPage: true });
}
async function launch() {
  const environment = {
    ...process.env, SWARMCLOUD_ORIGIN: gatewayOrigin, SWARMCLOUD_DATA_DIR: data,
    SWARMCLOUD_BIND: process.env.SC_TEST_BIND || "127.0.0.1",
    SWARMCLOUD_OPERATOR_LOOPBACK_PORT: operatorOrigin ? new URL(operatorOrigin).port : "",
  };
  gateway = spawn(process.execPath, [resolve(__dirname, "../server.mjs")], { cwd: frontend, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  for (const stream of [gateway.stdout, gateway.stderr]) {
    stream.on("data", (chunk) => evidence.gateway.push(chunk.toString().trim()));
  }
  await gatewayReady(gateway);
}
async function stop() {
  if (!gateway || gateway.exitCode !== null) return;
  await new Promise((resolve) => { gateway.once("exit", resolve); gateway.send("shutdown"); });
}
function request(context, endpoint, input, origin = base) {
  const url = base + "/api/live" + endpoint;
  return input === undefined ? context.request.get(url) : context.request.post(url, { headers: { origin }, data: input });
}
function API(context, endpoint, input) {
  return request(context, endpoint, input).then(async (response) => {
    const output = await response.json();
    assert.ok(response.ok(), endpoint + ": " + response.status() + " " + (output.error || ""));
    return output;
  });
}

(async () => {
  await mkdir(outputDirectory, { recursive: true });
  data = await mkdtemp(join(frontend, ".live", "acceptance-"));
  const testOrigin = new URL(base);
  evidence.transport = operatorOrigin ? "HTTP/WS on operator loopback with separate HTTPS LAN listener" : testOrigin.protocol === "https:"
    ? (testOrigin.hostname === "127.0.0.1" ? "HTTPS/WSS on loopback" : "HTTPS/WSS on laptop LAN address")
    : "HTTP/WS on loopback only";
  evidence.physicalPhoneTested = false;
  await launch();
  browser = await chromium.launch({ ...(chrome ? { executablePath: chrome }
    : process.env.SWARMCLOUD_TEST_BROWSER === "chromium" ? {} : { channel: "chrome" }), headless: true });
  evidence.chrome = browser.version();
  const operatorContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, ignoreHTTPSErrors: base.startsWith("https:") });
  const workerContext = await browser.newContext({ viewport: { width: 440, height: 860 }, ignoreHTTPSErrors: base.startsWith("https:") });
  const operator = await operatorContext.newPage();
  const device = await workerContext.newPage();
  await device.addInitScript(() => {
    const Socket = window.WebSocket;
    window.WebSocket = new Proxy(Socket, { construct(target, args) {
      const socket = new target(...args);
      if (new URL(args[0]).pathname === "/api/live/worker") window.acceptanceSocket = socket;
      return socket;
    } });
  });
  device.on("console", (entry) => {
    evidence.workerLogs.push([entry.type(), entry.text().slice(0, 360)]);
  });
  device.on("pageerror", (error) => evidence.workerLogs.push(["pageerror", error.message]));
  device.on("websocket", (socket) => {
    evidence.workerSocket = new URL(socket.url()).pathname;
    for (const kind of ["framesent", "framereceived"]) socket.on(kind, ({ payload }) => evidence.browserFrames.push([kind, Buffer.byteLength(payload)]));
  });
  device.on("worker", (worker) => { evidence.workerScript = new URL(worker.url()).pathname; });
  assert.equal((await request(workerContext, "/clusters")).status(), 401);
  const wsUrl = base.replace(/^http/, "ws") + "/api/live/worker";
  const upgradeStatus = await new Promise((done, fail) => {
    const socket = new WebSocket(wsUrl, "wasimoff_provider_v1_json", { origin: base, handshakeTimeout: 3000 });
    socket.once("unexpected-response", (_, response) => { response.resume(); done(response.statusCode); });
    socket.once("error", fail);
    socket.once("open", () => { socket.terminate(); fail(Error("Unauthenticated worker accepted")); });
  });
  assert.equal(upgradeStatus, 403);
  const deniedSocket = await device.request.get(base + "/api/provider/ws");
  assert.equal(deniedSocket.status(), 404);
  assert.equal((await device.request.post(base + "/api/storage/upload", { data: "untrusted" })).status(), 404);
  assert.equal((await device.request.get(base + "/metrics")).status(), 404);
  await operator.goto(base + "/workspace/live");
  const key = (await readFile(join(data, "operator-key.txt"), "utf8")).trim();
  await operator.getByLabel("Operator key").fill(key);
  await operator.getByRole("button", { name: "Sign in" }).click();
  await operator.getByRole("button", { name: "New cluster", exact: true }).click();
  await operator.getByLabel("New cluster name").fill("Phase 2C live verification");
  await operator.getByRole("button", { name: "Create cluster", exact: true }).click();
  await operator.getByRole("button", { name: "Create invite", exact: true }).waitFor();
  clusterId = (await API(operatorContext, "/clusters")).clusters[0].id;
  const cluster = "/clusters/" + clusterId;
  assert.equal((await request(operatorContext, cluster + "/run", { wasm: "untrusted" })).status(), 400);

  const inviteButton = operator.getByRole("button", { name: "Create invite", exact: true });
  await inviteButton.focus();
  await operator.keyboard.press("Enter");
  const inviteDialog = operator.getByRole("dialog", { name: "Device invitation" });
  const invitation = inviteDialog.getByRole("link", { name: operatorOrigin ? "Open on this laptop" : "Open invite" });
  await invitation.waitFor();
  const dialogClose = inviteDialog.getByRole("button", { name: "Close dialog" });
  assert(await dialogClose.evaluate((button) => document.activeElement === button));
  await operator.keyboard.press("Shift+Tab");
  assert(await inviteDialog.getByRole("button", { name: "Revoke unused invites" }).evaluate((button) => document.activeElement === button));
  await operator.keyboard.press("Tab");
  assert(await dialogClose.evaluate((button) => document.activeElement === button));
  assert.match(await operator.getByAltText("Single-use cluster invitation QR code").getAttribute("src"), /^data:image\/png/);
  const link = await invitation.getAttribute("href");
  const invite = new URLSearchParams(new URL(link).hash.slice(1)).get("invite");
  if (operatorOrigin) {
    const phoneLink = new URL(await operator.getByRole("link", { name: "Open phone link" }).getAttribute("href"));
    assert.equal(phoneLink.origin, gatewayOrigin);
    assert.equal(phoneLink.protocol, "https:");
    assert.equal(new URLSearchParams(phoneLink.hash.slice(1)).get("invite"), invite);
    evidence.checks.push("Laptop uses its loopback companion while its QR points to the separate LAN HTTPS origin");
  }
  await device.goto(link);
  await device.getByLabel("Device name").fill("Laptop Chrome worker");
  await device.getByRole("button", { name: "Join cluster" }).click();
  await device.getByRole("heading", { name: "Share compute" }).waitFor();
  assert(await device.getByRole("button", { name: "Start sharing" }).isDisabled());
  assert.equal((await request(workerContext, "/sharing", { action: "start", consent: false })).status(), 400);
  assert.equal((await request(workerContext, "/clusters")).status(), 401);
  assert.equal((await request(workerContext, "/join", { name: "Token replay", invite })).status(), 410);
  assert.equal((await request(operatorContext, cluster + "/invite", {}, "https://cross-origin.invalid")).status(), 403);
  const memberBefore = await API(operatorContext, cluster);
  assert.equal(memberBefore.workers[0].status, "admitted");
  assert.equal(memberBefore.workers[0].slots, 0);
  evidence.checks.push("Operator authentication, private broker routes, QR generation, single use, CSRF, no worker without consent");

  assert.equal((await request(workerContext, "/sharing", { action: "start", consent: true, slots: 3,
    capabilities: { kind: "mobile", threads: 8, wasm: true } })).status(), 400);
  assert.equal((await request(workerContext, "/sharing", { action: "start", consent: true, slots: 1, gpuSlots: 1,
    capabilities: { kind: "computer", threads: 8, wasm: true } })).status(), 400);
  assert.equal((await request(workerContext, "/sharing/gpu", { profile: null })).status(), 403);
  await device.getByLabel("CPU slots").selectOption("1");
  await device.getByRole("checkbox", { name: /I agree to run/ }).check();
  await device.getByRole("button", { name: "Start sharing" }).click();
  const registered = await until(async () => {
    const status = await API(operatorContext, cluster);
    return status.workers[0]?.slots === 1 && status.workers[0]?.rttMs !== null && status;
  }, "pinned broker registration and RTT");
  evidence.registration = registered.workers[0];
  await operator.getByRole("button", { name: "Hide invite" }).click();
  await inviteDialog.waitFor({ state: "hidden" });
  assert(await inviteButton.evaluate((button) => document.activeElement === button));
  evidence.checks.push("Invitation dialog cycles Tab and Shift+Tab and restores focus to Create invite on dismissal");
  await device.getByText("sharing", { exact: true }).waitFor();
  await capture(device, "browser-worker");

  let result = await API(operatorContext, cluster + "/run", {});
  assert.equal(result.worker, registered.workers[0].id);
  assert.ok(Math.abs(result.distance - result.expected) < 1e-8);
  assert.ok(result.workerMs > 0);
  evidence.result = result;
  await operator.getByText("Verified distance " + result.distance.toFixed(8)).waitFor();
  await capture(operator, "live-cluster");
  evidence.checks.push("Real Wasimoff task dispatched, browser worker executed, exact distance verified, emitted topology and result events");

  await device.evaluate(() => window.acceptanceSocket.close(4000, "Acceptance link interruption"));
  const reconnected = await until(async () => {
    const status = await API(operatorContext, cluster);
    return status.workers[0]?.slots === 1 && status.events.some(({ kind }) => kind === "disconnect") &&
      status.events.some(({ kind }) => kind === "reconnect") && status;
  }, "automatic socket reconnection without renewed consent");
  assert.equal(reconnected.workers[0].id, registered.workers[0].id);
  evidence.checks.push("Automatic reconnect on the same open device page retains worker identity");

  const another = await API(operatorContext, "/clusters", { name: "Isolated cluster" });
  const otherEndpoint = "/clusters/" + another.id;
  assert.equal((await request(operatorContext, otherEndpoint + "/run", {})).status(), 409);
  const otherContext = await browser.newContext({ ignoreHTTPSErrors: base.startsWith("https:") });
  const otherDevice = await otherContext.newPage();
  const anotherInvite = await API(operatorContext, otherEndpoint + "/invite", {});
  await otherDevice.goto(anotherInvite.localLink ?? anotherInvite.link);
  await otherDevice.getByLabel("Device name").fill("Separate cluster Chrome worker");
  await otherDevice.getByRole("button", { name: "Join cluster" }).click();
  await otherDevice.getByLabel("CPU slots").selectOption("1");
  await otherDevice.getByRole("checkbox", { name: /I agree to run/ }).check();
  await otherDevice.getByRole("button", { name: "Start sharing" }).click();
  const isolated = await until(async () => {
    const status = await API(operatorContext, otherEndpoint);
    return status.workers[0]?.slots === 1 && status;
  }, "another cluster registering its own provider");
  const [firstRun, otherRun] = await Promise.all([
    API(operatorContext, cluster + "/run", {}), API(operatorContext, otherEndpoint + "/run", {}),
  ]);
  assert.equal(firstRun.worker, registered.workers[0].id);
  assert.equal(otherRun.worker, isolated.workers[0].id);
  assert.notEqual(firstRun.worker, otherRun.worker);
  assert.equal((await request(operatorContext, otherEndpoint + "/revoke", { worker: firstRun.worker })).status(), 404);
  assert.equal((await request(operatorContext, otherEndpoint + "/archive", {})).status(), 409);
  evidence.isolatedResults = [firstRun, otherRun];
  const oldDevice = (await otherContext.cookies()).find(({ name }) => name === "sc_device");
  await API(operatorContext, otherEndpoint + "/revoke", { worker: otherRun.worker });
  assert(oldDevice.httpOnly && oldDevice.sameSite === "Strict");
  assert.equal((await request(otherContext, "/device")).status(), 401);
  assert.equal((await request(otherContext, "/sharing", { action: "start", consent: true, capabilities: { wasm: true } })).status(), 401);
  assert.equal((await API(operatorContext, otherEndpoint)).workers.length, 0);
  const revokedUpgrade = await new Promise((done, fail) => {
    const socket = new WebSocket(wsUrl, "wasimoff_provider_v1_json", {
      origin: base, headers: { cookie: "sc_device=" + oldDevice.value }, handshakeTimeout: 3000,
    });
    socket.once("unexpected-response", (_, response) => { response.resume(); done(response.statusCode); });
    socket.once("error", fail);
    socket.once("open", () => { socket.terminate(); fail(Error("Revoked worker accepted")); });
  });
  assert.equal(revokedUpgrade, 403);
  await otherContext.close();
  evidence.checks.push("Two Chrome browser contexts ran concurrently in separate clusters and retained separate Wasimoff pools");
  evidence.checks.push("Revocation removed a live worker and rejected its stale session over HTTP and WebSocket");

  await device.getByRole("button", { name: "Pause sharing" }).click();
  await until(async () => (await API(operatorContext, cluster)).workers[0].status === "paused", "paused state");
  assert.equal((await request(operatorContext, cluster + "/run", {})).status(), 409);
  await device.getByRole("button", { name: "Resume sharing" }).click();
  await until(async () => (await API(operatorContext, cluster)).workers[0].slots === 1, "resume registration");
  await device.getByRole("button", { name: "Stop sharing" }).click();
  await until(async () => (await API(operatorContext, cluster)).workers[0].status === "stopped", "stop event");
  assert(await device.getByRole("button", { name: "Start sharing" }).isDisabled());
  await device.getByRole("checkbox", { name: /I agree to run/ }).check();
  await device.getByRole("button", { name: "Start sharing" }).click();
  await until(async () => (await API(operatorContext, cluster)).workers[0].slots === 1, "restart registration");

  await device.close();
  const disconnected = await until(async () => {
    const status = await API(operatorContext, cluster);
    return status.workers[0].status === "disconnected" && status.workers[0].slots === 0 && status;
  }, "browser disconnection");
  assert(disconnected.events.some(({ kind }) => kind === "disconnect"));
  assert(disconnected.events.some(({ kind }) => kind === "reconnect"));
  evidence.lifecycle = disconnected.events;
  evidence.checks.push("Pause, explicit resume, stop, reconnect, and unexpected tab close remove capacity and record real broker lifecycle");

  const expired = await API(operatorContext, cluster + "/invite", {});
  const { createHash } = require("node:crypto");
  const token = new URLSearchParams(new URL(expired.link).hash.slice(1)).get("invite");
  const expiry = new DatabaseSync(join(data, "clusters.sqlite"));
  expiry.prepare("UPDATE invites SET expires=0 WHERE hash=?").run(createHash("sha256").update(token).digest("hex"));
  expiry.close();
  const unadmitted = await browser.newContext({ ignoreHTTPSErrors: base.startsWith("https:") });
  assert.equal((await request(unadmitted, "/join", { name: "Expired invite", invite: token })).status(), 410);
  const unused = await API(operatorContext, cluster + "/invite", {});
  const unusedCode = new URLSearchParams(new URL(unused.link).hash.slice(1)).get("invite");
  assert.equal((await request(unadmitted, cluster + "/clear-invites", {})).status(), 401);
  assert((await API(operatorContext, cluster + "/clear-invites", {})).revoked >= 1);
  assert.equal((await request(unadmitted, "/join", { name: "Revoked invite", invite: unusedCode })).status(), 410);
  evidence.checks.push("Only the operator can revoke outstanding invitations, and a revoked invite cannot be redeemed.");
  await unadmitted.close();
  await stop();
  await launch();
  const persisted = await API(operatorContext, cluster);
  assert.equal(persisted.cluster.name, "Phase 2C live verification");
  assert.equal(persisted.workers[0].slots, 0);
  assert.equal(persisted.events.find(({ kind }) => kind === "return").worker, registered.workers[0].id);
  assert.equal((await request(operatorContext, "/clusters/" + another.id)).status(), 200);
  evidence.checks.push("Cluster scope, expiration, and cluster/device/history persistence across gateway restart");

  const lateInvite = await API(operatorContext, cluster + "/invite", {});
  const lateCode = new URLSearchParams(new URL(lateInvite.link).hash.slice(1)).get("invite");
  for (let i = 0; i < 6; i++) await API(operatorContext, "/clusters", { name: "Capacity fixture " + (i + 1) });
  assert.equal((await request(operatorContext, "/clusters", { name: "Over capacity" })).status(), 409);
  assert.equal((await request(workerContext, cluster + "/archive", {})).status(), 401);
  await operator.goto(base + "/workspace/live");
  await operator.getByRole("button", { name: "Create invite" }).waitFor();
  await operator.getByRole("button", { name: "Workspace actions" }).click();
  await operator.getByRole("menuitem", { name: "Archive cluster" }).click();
  const archiveDialog = operator.getByRole("dialog", { name: "Archive cluster?" });
  await archiveDialog.getByRole("button", { name: "Archive cluster", exact: true }).click();
  await operator.getByText("This cluster is read-only.", { exact: false }).waitFor();
  assert.equal(await operator.getByRole("button", { name: "Create invite" }).count(), 0);
  const archived = await API(operatorContext, cluster);
  assert(Number.isSafeInteger(archived.cluster.archivedAt));
  assert.equal(archived.workers.length, 0);
  assert.equal(archived.broker, "standby");
  assert(archived.events.some(({ kind }) => kind === "return"));
  assert.equal((await request(workerContext, "/device")).status(), 401);
  assert.equal((await request(workerContext, "/join", { name: "Archived invite", invite: lateCode })).status(), 410);
  for (const route of ["/invite", "/run", "/renders"]) {
    assert.equal((await request(operatorContext, cluster + route, {})).status(), 409);
  }
  assert.deepEqual(await API(operatorContext, cluster + "/archive", {}), { archived: true });
  await API(operatorContext, "/clusters", { name: "Reclaimed slot" });
  const lists = await API(operatorContext, "/clusters");
  assert.equal(lists.clusters.length, 8);
  assert.deepEqual(lists.archivedClusters.map(({ id }) => id), [clusterId]);
  await stop();
  await launch();
  assert.equal((await API(operatorContext, cluster)).cluster.archivedAt, archived.cluster.archivedAt);
  evidence.checks.push("Browser archiving reclaims capacity, preserves history, revokes credentials, and persists across restart; sharing blocks archive");

  const ownerCookie = (await operatorContext.cookies()).find(({ name }) => name === "sc_owner");
  assert(ownerCookie.httpOnly && ownerCookie.sameSite === "Strict");
  await API(operatorContext, "/owner/signout", {});
  assert.equal((await request(operatorContext, "/clusters")).status(), 401);
  assert.equal((await operatorContext.request.get(base + "/api/live/clusters", { headers: { cookie: "sc_owner=" + ownerCookie.value } })).status(), 401);
  evidence.checks.push("Sign-out invalidated the server-side operator session, including replay of the old cookie");
})().catch((error) => {
  evidence.failure = error.message;
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  await stop();
  await writeFile(join(outputDirectory, process.env.SC_TEST_RESULTS || "browser-evidence.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({ checks: evidence.checks, result: evidence.result, failure: evidence.failure }, null, 2));
});
