import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { frontend, runtime } from "../config.mjs";

const methods = ["direct", "fixed", "mixed", "adaptive"];
const blocks = Number(process.env.SWARMCLOUD_COLD_BLOCKS || 4);
assert([4, 8].includes(blocks), "Use four or eight balanced blocks.");
const directory = resolve(runtime, "phase-5a", "cold");
await mkdir(directory, { recursive: true });
const observations = [];
const failures = [];
for (let index = 0; index < blocks; index++) {
  for (const [position, step] of [0, 1, 3, 2].entries()) {
    const method = methods[(index + step) % methods.length];
    const filename = "block-" + (index + 1) + "-" + method + ".json";
    const output = resolve(directory, filename);
    const child = spawnSync(process.execPath, [fileURLToPath(new URL("./benchmark.mjs", import.meta.url)), "lab"], { cwd: frontend, stdio: "inherit", windowsHide: true,
      env: { ...process.env, SWARMCLOUD_BENCH_COLD: method, SWARMCLOUD_BENCH_CASE: "heldout-heavy-512",
        SWARMCLOUD_VERIFICATION: "strong", SWARMCLOUD_BENCH_OUTPUT: output } });
    if (child.status !== 0) { failures.push({ block: index + 1, method, status: child.status }); continue; }
    const report = JSON.parse(await readFile(output, "utf8"));
    const { settings, setupMs, firstRawResultsMs, trial } = report.cold;
    observations.push({ block: index + 1, position: position + 1, method, commit: report.provenance.commit,
      sourceState: report.provenance.sourceState, browser: report.browser, host: report.host, kernel: report.kernel,
      settings, setupMs, firstRawResultsMs, totalMs: setupMs + firstRawResultsMs, hash: trial.hash,
      gpuBatches: trial.backends?.gpu ?? 0, route: trial.strategy?.route ?? (method === "direct" ? "browser-WASM" : "distributed") });
  }
}
await writeFile(resolve(directory, "summary.json"), JSON.stringify({ observations, failures }, null, 2) + "\n");
assert.equal(new Set(observations.map(({ hash }) => hash)).size, 1, "Cold runs must return the same bytes.");
assert.equal(failures.length, 0, "One or more cold runs failed. See summary.json.");
