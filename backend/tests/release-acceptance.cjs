const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { mkdir, mkdtemp, readFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const ready = require("./gateway-ready.cjs");

const root = resolve(__dirname, "../..");
const entry = join(root, "backend", "server.mjs");
const operator = join(root, "backend", "local.mjs");
const active = new Set();
function boot(directory, origin) {
  const child = spawn(process.execPath, [entry], { cwd: root, windowsHide: true,
    env: { ...process.env, SWARMCLOUD_DATA_DIR: directory, SWARMCLOUD_ORIGIN: origin, SWARMCLOUD_BIND: "127.0.0.1",
      SWARMCLOUD_TLS_KEY: "", SWARMCLOUD_TLS_CERT: "", SWARMCLOUD_PROXY_PORT: "", SWARMCLOUD_OPERATOR_LOOPBACK_PORT: "" },
    stdio: ["ignore", "ignore", "pipe", "ipc"] });
  child.stderr.on("data", (chunk) => { child.diagnostics = (child.diagnostics ?? "") + chunk.toString(); });
  active.add(child);
  child.once("exit", () => active.delete(child));
  return child;
}
async function stop(child) {
  if (child.exitCode !== null || !child.connected) return child.exitCode;
  return new Promise((resolve) => {
    child.once("exit", resolve);
    child.send("shutdown");
  });
}
async function post(origin, path, payload, cookie) {
  return fetch(origin + "/api/live" + path, { method: "POST", headers: {
    origin, "Content-Type": "application/json", ...(cookie ? { cookie } : {}),
  }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
}

(async () => {
  const privateRoot = join(root, "frontend", ".live");
  await mkdir(privateRoot, { recursive: true });
  const fixture = await mkdtemp(join(privateRoot, "release-acceptance-"));
  const data = join(fixture, "active");
  const copied = join(fixture, "restored");
  const backup = join(fixture, "backup.sqlite");
  const origin = "http://127.0.0.1:3025";
  const oldCluster = "33333333-3333-4333-8333-333333333333";
  await mkdir(data);
  const oldDatabase = new DatabaseSync(join(data, "clusters.sqlite"));
  try {
    oldDatabase.exec("CREATE TABLE clusters (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL)");
    oldDatabase.prepare("INSERT INTO clusters VALUES (?, ?, ?)").run(oldCluster, "Pre-upgrade cluster", Date.now());
  } finally { oldDatabase.close(); }
  const child = boot(data, origin);
  await ready(child);
  const key = (await readFile(join(data, "operator-key.txt"), "utf8")).trim();
  const login = await post(origin, "/owner", { key });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0].split(";")[0];
  const cluster = await post(origin, "/clusters", { name: "Release recovery fixture" }, cookie);
  assert.equal(cluster.status, 201);
  const { id } = await cluster.json();
  assert.equal((await post(origin, "/clusters/" + id + "/invite", {}, cookie)).status, 201);
  assert.equal((await post(origin, "/clusters/" + oldCluster + "/archive", {}, cookie)).status, 200);
  const duplicate = boot(data, "http://127.0.0.1:3026");
  await assert.rejects(ready(duplicate), /exited before listening/);
  assert.match(duplicate.diagnostics, /data directory is already in use/i);
  const run = (...args) => execFileSync(process.execPath, [operator, ...args], {
    cwd: root, env: { ...process.env, SWARMCLOUD_DATA_DIR: data }, encoding: "utf8", windowsHide: true,
  });
  run("backup", backup);
  assert.throws(() => run("backup", backup), /EEXIST/);
  run("restore", backup, copied);
  assert.throws(() => run("restore", backup, copied), /EEXIST/);
  const restored = new DatabaseSync(join(copied, "clusters.sqlite"), { readOnly: true });
  try {
    assert.equal(restored.prepare("SELECT name FROM clusters WHERE id=?").get(id).name, "Release recovery fixture");
    const migrated = restored.prepare("SELECT name, archived_at FROM clusters WHERE id=?").get(oldCluster);
    assert.equal(migrated.name, "Pre-upgrade cluster");
    assert(Number.isSafeInteger(migrated.archived_at));
    assert.equal(restored.prepare("SELECT count(*) AS n FROM owners").get().n, 0);
    assert.equal(restored.prepare("SELECT count(*) AS n FROM invites").get().n, 0);
  } finally { restored.close(); }
  assert.equal(await stop(child), 0);
  const reboot = boot(data, origin);
  await ready(reboot);
  assert.equal(await stop(reboot), 0);
  const restoredServer = boot(copied, origin);
  await ready(restoredServer);
  assert.notEqual((await readFile(join(copied, "operator-key.txt"), "utf8")).trim(), key);
  assert.equal((await fetch(origin + "/api/live/clusters", { headers: { cookie } })).status, 401);
  assert.equal(await stop(restoredServer), 0);
  console.log("Release acceptance passed: existing database upgrade, archive persistence, writer lock, online backup, safe restore, credential invalidation and clean shutdown/restart.");
})().catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => Promise.all([...active].map(stop)));
