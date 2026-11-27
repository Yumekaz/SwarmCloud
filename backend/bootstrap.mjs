import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { frontend, projectRoot, loadKernel, preparedBroker, preparedSource as upstream, revision, runtime } from "./config.mjs";

const source = "https://github.com/wasimoff/wasimoff.git";
const go = process.env.SWARMCLOUD_GO || "go";
const yarn = process.platform === "win32" ? "corepack.cmd" : "corepack";

function run(command, args, cwd, options = {}) {
  execFileSync(command, args, { cwd, stdio: "inherit", ...options });
}

// Check the host tools before starting the downloads.
run("git", ["--version"], frontend);
run(go, ["version"], frontend);
run(yarn, ["--version"], frontend, { shell: process.platform === "win32" });

if (!existsSync(upstream)) {
  await mkdir(dirname(upstream), { recursive: true });
  run("git", ["clone", "--no-checkout", "--filter=blob:none", source, upstream], frontend);
  run("git", ["checkout", "--detach", revision], upstream);
}

const trackedChanges = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: upstream, encoding: "utf8" }).trim();
const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: upstream, encoding: "utf8" }).trim();
if (head !== revision || trackedChanges) throw new Error("The Wasimoff source must be checked out cleanly at " + revision);
await loadKernel(upstream);

run(yarn, ["yarn", "install", "--immutable"], resolve(upstream, "webprovider"), {
  shell: process.platform === "win32",
  env: {
    ...process.env,
    YARN_NODE_LINKER: "node-modules",
    YARN_GLOBAL_FOLDER: resolve(runtime, "yarn"),
    YARN_ENABLE_GLOBAL_CACHE: "false",
    YARN_CACHE_FOLDER: resolve(runtime, "yarn", "cache"),
    YARN_NPM_REGISTRY_SERVER: process.env.YARN_NPM_REGISTRY_SERVER || "https://registry.npmjs.org",
  },
});
await mkdir(dirname(preparedBroker), { recursive: true });
run(go, ["build", "-buildvcs=true", "-o", preparedBroker, "."], resolve(upstream, "broker"), {
  env: { ...process.env, GOWORK: resolve(upstream, "go.work") },
});
run(process.execPath, [resolve(projectRoot, "backend/prepare.mjs")], frontend);
console.log("Wasimoff is ready. Run the frontend build, then start the live gateway.");
