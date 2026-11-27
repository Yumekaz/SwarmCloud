import { access, constants } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { brokerBinary, frontend, projectRoot, runtime, upstream } from "./config.mjs";

export function checkNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 20)) {
    throw new Error("Install Node.js 22.20 or newer. Found " + process.version + ".");
  }
}

export function checkTool(name, args, hint, windowsShell = false) {
  const result = spawnSync(name, args, { encoding: "utf8", windowsHide: true, shell: windowsShell && process.platform === "win32" });
  if (result.error || result.status !== 0) throw new Error(hint, { cause: result.error });
  return result.stdout.trim();
}

export function checkBuildTools() {
  checkNode();
  const command = (name) => process.platform === "win32" ? name + ".cmd" : name;
  const npm = checkTool(command("npm"), ["--version"], "npm is missing. Repair the Node.js installation.", true);
  const git = checkTool("git", ["--version"], "Install Git and make it available on PATH.");
  const go = checkTool(process.env.SWARMCLOUD_GO || "go", ["version"], "Install Go 1.24 or newer, or set SWARMCLOUD_GO to its executable.");
  const version = go.match(/\bgo(\d+)\.(\d+)/);
  if (version && Number(version[1]) === 1 && Number(version[2]) < 24) throw new Error("Go 1.24 or newer is required.");
  const corepack = checkTool(command("corepack"), ["--version"], "Install Corepack and make it available on PATH.", true);
  return { node: process.version, npm, git, go, corepack };
}

export async function assertPrepared() {
  checkNode();
  const files = [
    [resolve(projectRoot, "node_modules/next/package.json"), "npm ci"],
    [resolve(frontend, ".next/BUILD_ID"), "npm run build"],
    [brokerBinary, "npm run live:setup", constants.X_OK],
    [resolve(upstream, "wasi-apps/travelling_salesman/tsp.wasm"), "npm run live:setup"],
    [resolve(runtime, "provider/revision.txt"), "npm run live:prepare"],
    [resolve(runtime, "provider/provider.js"), "npm run live:prepare"],
    ...["mandelbrot", "queue-simulation", "ray-trace", "voxel-chunk"].map((name) => [resolve(runtime, name + ".wasm"), "npm run live:prepare"]),
  ];
  for (const [file, command, mode] of files) {
    try { await access(file, mode ?? constants.R_OK); }
    catch { throw new Error("Missing or unreadable release artifact: " + file + ". From the repository root, run " + command + "."); }
  }
}
