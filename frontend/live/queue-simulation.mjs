export const simulationRef = "sha256:52da6fa0cee558a7a8aa97b900d4dd64b0656c9348acd8b7b9673f43e7b43b0c";
export const simulationArgs = ["swarmcloud-queue-risk-v1"];
export const eventCounts = [2048, 8192, 32768];
export const batchSizes = [16, 64, 128, 256, 512];
export const demandLevels = { 18: "Heavy", 23: "Typical", 28: "Light" };
export const responseTargets = [100, 250, 500];
export const defaultSimulation = { seed: 2026, replications: 2048, arrivals: 8192, batchSize: 64, demand: 23, servers: 4, targetMs: 250 };
const jobBudget = 1_073_741_824;
const batchBudget = 16_777_216;
const validUint32 = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

function validModel({ seed, arrivals, demand, servers, targetMs }) {
  return validUint32(seed) && eventCounts.includes(arrivals) && [18, 23, 28].includes(demand) &&
    Number.isInteger(servers) && servers >= 3 && servers <= 6 && responseTargets.includes(targetMs);
}

export function simulationParameters(raw) {
  const { seed, replications, arrivals, batchSize, demand, servers, targetMs } = raw;
  if (!validModel(raw) || !Number.isInteger(replications) || replications < 64 || replications > 32768 || replications % 16 ||
      !batchSizes.includes(batchSize) || Math.ceil(replications / batchSize) > 256 ||
      replications * arrivals > jobBudget || Math.min(replications, batchSize) * arrivals > batchBudget) return null;
  return { seed, replications, arrivals, batchSize, demand, servers, targetMs };
}

export function partitionSimulation({ replications, batchSize }) {
  return Array.from({ length: Math.ceil(replications / batchSize) }, (_, index) => ({
    number: index + 1, first: index * batchSize, count: Math.min(batchSize, replications - index * batchSize),
  }));
}

export function simulationInput(model, { first, count }) {
  const bytes = new Uint8Array(28);
  const view = new DataView(bytes.buffer);
  [model.seed, first, count, model.arrivals, model.demand, model.servers, model.targetMs]
    .forEach((value, index) => view.setUint32(index * 4, value, true));
  return bytes;
}

export function acceptsSimulation(bytes) {
  if (bytes?.byteLength !== 28) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [seed, first, count, arrivals, demand, servers, targetMs] = Array.from({ length: 7 }, (_, i) => view.getUint32(i * 4, true));
  return validModel({ seed, arrivals, demand, servers, targetMs }) && first % 16 === 0 && count >= 16 && count <= 512 &&
    count % 16 === 0 && (first + count) * arrivals <= jobBudget && first + count <= 32768 && count * arrivals <= batchBudget;
}

export function countOutcomes(flags) {
  let baseline = 0;
  let expanded = 0;
  for (const flag of flags) {
    // The exact same traffic is served in both FCFS systems. Adding identical servers cannot increase delays.
    if (flag !== 0 && flag !== 1 && flag !== 3) throw new Error("Invalid paired simulation outcome.");
    baseline += flag & 1;
    expanded += flag >> 1;
  }
  return { n: flags.length, baseline, expanded };
}

export const emptyStatistics = () => ({ n: 0, baseline: 0, expanded: 0, next: 0, checkpoints: [] });

export function advanceStatistics(previous, batches) {
  let { n, baseline, expanded, next } = previous;
  const checkpoints = [];
  while (batches[next]?.outcomes) {
    const cell = batches[next++].outcomes;
    n += cell.n;
    baseline += cell.baseline;
    expanded += cell.expanded;
    checkpoints.push({ n, baseline, expanded });
  }
  return checkpoints.length ? { n, baseline, expanded, next, checkpoints: [...previous.checkpoints, ...checkpoints] } : previous;
}

export function wilson(successes, n) {
  if (!n) return null;
  const z = 1.959963984540054;
  const p = successes / n;
  const den = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / den;
  const radius = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den;
  return { p, lower: Math.max(0, center - radius), upper: Math.min(1, center + radius) };
}
