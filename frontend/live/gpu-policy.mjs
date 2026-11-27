export const gpuTracePrefix = "swarmcloud:webgpu-v1:";
export const accelerationModes = ["cpu", "auto", "prefer-gpu"];

const time = (n, max = 15_000) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;

export function gpuBenchmarkProfile(value) {
  if (!value || typeof value !== "object" || !value.adapter || value.adapter.fallback !== false ||
      !time(value.setupMs) || !time(value.compileMs) || !Array.isArray(value.samples) || value.samples.length !== 2) return null;
  const [middle, long] = value.samples;
  if (middle?.arrivals !== 8192 || middle.count !== 128 || long?.arrivals !== 32768 || long.count !== 512) return null;
  const samples = value.samples.map(({ arrivals, count, cpuMs, gpuMs, firstMs, computeMs, readbackMs }) => ({
    arrivals, count, cpuMs, gpuMs, firstMs, computeMs, readbackMs,
  }));
  if (samples.some((sample) => ![sample.cpuMs, sample.gpuMs, sample.firstMs, sample.readbackMs].every((n) => time(n)) ||
      sample.cpuMs <= 0 || sample.gpuMs <= 0 || (sample.computeMs !== null && !time(sample.computeMs)))) return null;
  const string = (key) => typeof value.adapter[key] === "string" ? value.adapter[key].slice(0, 100) : "";
  return { adapter: { vendor: string("vendor"), architecture: string("architecture"), device: string("device"),
    description: string("description"), timestamps: value.adapter.timestamps === true, fallback: false },
    setupMs: value.setupMs, compileMs: value.compileMs, samples };
}

export function gpuCost(profile, arrivals, count) {
  if (!profile || count < 64 || arrivals < 8192) return null;
  const sample = profile.samples[arrivals >= 32768 ? 1 : 0];
  const scale = count * arrivals / (sample.count * sample.arrivals);
  const overhead = Math.max(1, sample.readbackMs);
  const gpuMs = overhead + Math.max(0, sample.gpuMs - overhead) * Math.max(.25, scale);
  return { gpuMs, cpuMs: sample.cpuMs * scale };
}

export function readGPUTiming(events) {
  if (!Array.isArray(events)) return null;
  const entry = events.findLast((item) => item?.event === "ProviderWorkerDone" &&
    typeof item.details === "string" && item.details.length <= 256 && item.details.startsWith(gpuTracePrefix));
  if (!entry) return null;
  try {
    const { computeMs, readbackMs, setupMs } = JSON.parse(entry.details.slice(gpuTracePrefix.length));
    if ((computeMs !== null && !time(computeMs)) || !time(readbackMs) || !time(setupMs)) return null;
    return { backend: "gpu", gpuComputeMs: computeMs, gpuReadbackMs: readbackMs, gpuSetupMs: setupMs };
  } catch { return null; }
}
