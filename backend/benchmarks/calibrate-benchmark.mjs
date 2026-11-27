import { frontend } from "../config.mjs";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { costProfile, standardSimulationEstimate } from "../strategy.mjs";
import { calibrateService, serviceSample } from "../strategy-calibration.mjs";
import { partitionSimulation, simulationRef } from "../../shared/queue-simulation.mjs";

const directory = resolve(frontend, process.argv[2] ?? ".live/phase-4b");
const inputs = await Promise.all([4, 8, 12].map(async (slots) => {
  const report = JSON.parse(await readFile(resolve(directory, `calibration-${slots}.json`), "utf8"));
  assert.equal(report.kernel, simulationRef);
  assert.equal(report.failures.length, 0);
  return report.cases.map(({ settings, runs }) => {
    const tasks = partitionSimulation(settings);
    const profile = costProfile("queue-risk", settings, tasks, "distributed", [{ id: "calibration-browser", slots }]);
    const priorMs = standardSimulationEstimate(settings, tasks, slots);
    return { id: settings.id, profile, priorMs, trials: runs.single };
  });
}));

const rows = inputs.flat();
const training = rows.filter(({ id }) => id.startsWith("train-")).flatMap(({ profile, trials }) => trials.map((trial) => {
  const phase = trial.phases.executionMs;
  return serviceSample({ elapsedMs: trial.serviceMs, profile, timings: Array(phase.count).fill(phase.sum / phase.count) });
}));
const median = (data) => data.toSorted((a, b) => a - b)[Math.floor(data.length / 2)];
const holdouts = rows.filter(({ id }) => id.startsWith("holdout-")).map(({ id, profile, priorMs, trials }) => {
  const observedMs = median(trials.map(({ serviceMs }) => serviceMs));
  const { ms: calibratedMs, samples } = calibrateService(priorMs, profile, training);
  return { id, slots: profile.slots, batchSize: profile.grain, observedMs, priorMs, calibratedMs, samples,
    priorError: Math.abs(priorMs / observedMs - 1), calibratedError: Math.abs(calibratedMs / observedMs - 1) };
});
const summary = { trainingTrials: training.length, usableTrainingTrials: training.filter(Boolean).length,
  priorMedianAbsoluteError: median(holdouts.map(({ priorError }) => priorError)),
  calibratedMedianAbsoluteError: median(holdouts.map(({ calibratedError }) => calibratedError)), holdouts };
await writeFile(resolve(directory, "calibration-holdouts.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
