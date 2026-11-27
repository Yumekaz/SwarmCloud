// Model elapsed service, which includes dispatch, verification and durable commit.
// Only learn from the same selected devices, per-device slot counts, and grain.
export function capacitySignature(group) {
  return group.map(({ id, slots }) => `${id}:${slots}`).sort().join("|");
}

export function serviceSample({ elapsedMs, profile, timings }) {
  const valid = timings.filter((value) => Number.isFinite(value) && value >= 0);
  if (!profile || !elapsedMs || valid.length < profile.units * .75) return null;
  const lanes = Math.min(profile.slots, profile.units);
  const estimate = valid.reduce((sum, value) => sum + value, 0) / valid.length * Math.ceil(profile.units / lanes);
  return { ...profile, elapsedMs, computeMs: Math.min(elapsedMs * .98, estimate) };
}

export function calibrateService(priorMs, target, samples) {
  const neighbors = samples.filter((sample) => sample && sample.route === target.route && sample.signature === target.signature &&
    sample.shape === target.shape && sample.grain === target.grain && sample.work / target.work >= .4 && sample.work / target.work <= 2.5);
  if (neighbors.length < 2) return { ms: priorMs, samples: 0 };
  let total = 0;
  let weights = 0;
  for (const sample of neighbors) {
    const workRatio = target.work / sample.work;
    const wavesRatio = Math.ceil(target.units / Math.min(target.slots, target.units)) /
      Math.ceil(sample.units / Math.min(sample.slots, sample.units));
    const overheadRatio = .25 + .75 * target.units / sample.units;
    const empirical = sample.computeMs * (workRatio * sample.units / target.units * wavesRatio) +
      (sample.elapsedMs - sample.computeMs) * overheadRatio;
    const weight = 1 / (1 + Math.abs(Math.log(workRatio)) + Math.abs(Math.log(overheadRatio)));
    total += empirical * weight;
    weights += weight;
  }
  const bounded = Math.max(priorMs * .45, Math.min(priorMs * 3, total / weights));
  const confidence = Math.min(.85, .55 + .1 * neighbors.length);
  return { ms: confidence * bounded + (1 - confidence) * priorMs, samples: neighbors.length };
}
