import { frontend } from "../config.mjs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const median = (items) => {
  const sorted = [...items].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const tidy = (x) => Number(x.toFixed(4));

// Descriptive paired interval. Resample whole blocks, preserving method pairing.
function pairedInterval(values) {
  let state = 0xa59213c7;
  const draws = Array.from({ length: 10000 }, () => median(values.map(() => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return values[(state >>> 0) % values.length];
  }))).sort((a, b) => a - b);
  return [draws[249], draws[9749]].map(tidy);
}

for (const file of process.argv.slice(2)) {
  const report = JSON.parse(await readFile(resolve(frontend, file), "utf8"));
  assert.equal(report.mode, "lab");
  if (report.failures.length) {
    console.log(JSON.stringify({ file, failures: report.failures }));
    process.exitCode = 1;
    continue;
  }
  for (const { settings, runs, orders, firstRun } of report.cases) {
    const methods = Object.keys(runs);
    const direct = methods.find((key) => /^local\d+$/.test(key)) ?? "local";
    assert.equal(methods.length, 4);
    assert.equal(orders.length % 4, 0);
    for (const method of methods) {
      assert.equal(runs[method].length, orders.length);
      for (let position = 0; position < 4; position++) {
        assert.equal(orders.filter((order) => order[position] === method).length, orders.length / 4);
      }
    }
    const hashes = new Set(Object.values(runs).flat().map(({ hash }) => hash));
    assert.equal(hashes.size, 1);
    const groups = {};
    const durations = (items, field) => items.flatMap((item) => Number.isFinite(item[field]) ? [item[field]] : []);
    for (const [key, values] of Object.entries(runs)) {
      const ratios = values.map(({ readyMs }, index) => readyMs / runs[direct][index].readyMs);
      const plans = values.flatMap(({ strategy, serviceMs }) => !strategy ? [] : [{
        route: strategy.route, predictionError: serviceMs ? Math.abs(strategy.predictedMs / serviceMs - 1) : null,
      }]);
      const phaseMean = (name) => {
        const observed = values.flatMap(({ phases }) => phases?.[name]?.count ? [phases[name].sum / phases[name].count] : []);
        return observed.length ? tidy(median(observed)) : null;
      };
      groups[key] = { medianReadyMs: tidy(median(durations(values, "readyMs"))),
        medianObservedMs: durations(values, "observedMs").length ? tidy(median(durations(values, "observedMs"))) : null,
        pairedMedianRatio: tidy(median(ratios)), pairedRatio95: pairedInterval(ratios),
        winsAgainstDirect: ratios.filter((ratio) => ratio < 1).length,
        gpuBatches: values.reduce((sum, { backends }) => sum + (backends?.gpu ?? 0), 0),
        routeChoices: plans.map(({ route }) => route),
        medianAbsolutePredictionError: plans.length ? tidy(median(plans.map(({ predictionError }) => predictionError))) : null,
        medianMeanVerificationMs: phaseMean("verificationMs"),
        medianMeanTransportEstimateMs: phaseMean("transportEstimateMs"),
        medianMeanCommitMs: phaseMean("persistenceMs"),
      };
    }
    const regret = runs.adaptive.map(({ readyMs }, index) =>
      readyMs / Math.min(...methods.filter((key) => key !== "adaptive").map((key) => runs[key][index].readyMs)) - 1);
    console.log(JSON.stringify({ file, case: settings.id, blocks: orders.length, hash: [...hashes][0],
      setup: { gatewayMs: report.gatewayStartupMs, localModuleAndPoolMs: report.localInitializationMs, providers: report.providerSetup },
      firstMeasuredReadyMs: Object.fromEntries(Object.entries(firstRun).map(([key, trial]) => [key, trial?.readyMs])),
      medianAdaptiveRegretToBestObservedInBlock: tidy(median(regret)), groups }));
  }
}
