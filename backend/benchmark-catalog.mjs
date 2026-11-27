import { readFile, readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { projectRoot, runtime } from "./config.mjs";
import { fractalRef } from "../shared/mandelbrot.mjs";
import { simulationRef } from "../shared/queue-simulation.mjs";
import { rayRef } from "../shared/ray-scene.mjs";

const archive = {
  benchmarks: ["baseline", "physical-three", "physical-two", "recovery-desktop"],
  "phase-4a": ["paired-maximum-17"],
  "phase-4b": ["gpu-baseline", "gpu-physical", "gpu-paired-extended"],
  "phase-4c": ["mixed-recheck", "mixed-bounded-recheck"],
  "phase-4d": ["baseline", "physical"],
  "phase-5a": ["lab-strong", "lab-legacy-control"],
};
const notes = {
  "phase-4a": "Phase 4A verification",
  "phase-4b": "Phase 4B verification",
  "phase-4d": "Phase 4D spot checks and selective replay",
  "phase-4c/mixed-recheck": "Strong verification · selected full replays",
  "phase-4c/mixed-bounded-recheck": "Strong verification · bounded large-batch replays",
};

export async function benchmarkCatalog(runtimeDirectory = runtime) {
  const artifacts = resolve(projectRoot, "docs/benchmark-evidence");
  const entries = [];
  async function add(directory, name, source) {
    const sourceLabel = directory + "/" + name;
    const root = source === "archive" ? artifacts : runtimeDirectory;
    const file = resolve(root, sourceLabel + ".json");
    try {
      if ((await stat(file)).size > 512 * 1024) return;
      const report = JSON.parse(await readFile(file, "utf8"));
      if (report.schema !== 1 || ![fractalRef, simulationRef, rayRef].includes(report.kernel) ||
          !Array.isArray(report.cases) || !Array.isArray(report.failures)) return;
      const size = report.devices?.length || Object.keys(report.plannedSlots ?? {}).length ||
        new Set(report.cases.flatMap(({ runs }) => Object.values(runs).flatMap((trials) =>
          trials.flatMap(({ workers }) => workers?.map(({ name }) => name) ?? [])))).size;
      const { commit, sourceState, verification, cohort } = report.provenance ?? {};
      entries.push({ ...report, session: source + "/" + sourceLabel, source, sourceLabel,
        provenance: {
          commit: typeof commit === "string" && /^[a-f0-9]{40}$/.test(commit) ? commit : null,
          sourceState: ["clean", "dirty"].includes(sourceState) ? sourceState : "unrecorded",
          verification: verification ?? notes[sourceLabel] ?? notes[directory] ?? "Policy not recorded",
          cohort: cohort ?? (size ? size + " recorded browser " + (size === 1 ? "identity" : "identities") : "Cohort not recorded"),
        },
      });
    } catch (error) {
      if (error.code !== "ENOENT") console.warn("Could not load benchmark report:", sourceLabel, error.code || error.name);
    }
  }
  for (const [directory, reports] of Object.entries(archive)) {
    for (const name of reports) await add(directory, name, "archive");
  }
  for (const directory of [...Object.keys(archive), "phase-5a"]) {
    const paths = await readdir(resolve(runtimeDirectory, directory)).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const name of paths.filter((name) => /^(baseline|physical|recovery|gpu|mixed|lab)(-[a-z0-9-]+)?\.json$/.test(name)).sort().slice(0, 12)) {
      await add(directory, name.slice(0, -5), "workstation");
    }
  }
  return entries.filter((report) => report.source === "archive" || !entries.some((archive) =>
    archive.source === "archive" && archive.created === report.created && archive.sourceLabel === report.sourceLabel))
    .sort((a, b) => b.created.localeCompare(a.created));
}
