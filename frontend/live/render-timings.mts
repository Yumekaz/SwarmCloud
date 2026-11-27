type TraceEvent = { event: string; unixnano: string };

export function traceSpan(trace: unknown, startName: string, endName: string): number | null {
  if (!Array.isArray(trace)) return null;
  const entries = trace.filter((entry): entry is TraceEvent => Boolean(
    entry && typeof entry.event === "string" && typeof entry.unixnano === "string" && /^\d{1,20}$/.test(entry.unixnano),
  ));
  const start = entries.findLast((event) => event.event === startName);
  const end = entries.findLast((event) => event.event === endName);
  if (!start || !end) return null;
  const time = Number(BigInt(end.unixnano) - BigInt(start.unixnano)) / 1e6;
  return time >= 0 && time <= 90_000 ? time : null;
}

export type TileTimings = {
  queueMs: number | null;
  executionMs: number | null;
  transportEstimateMs: number | null;
  verificationMs: number;
  persistenceMs: number | null;
  replyJsonMs?: number | null;
  aggregationMs?: number | null;
  backend?: "cpu" | "gpu";
  gpuComputeMs?: number | null;
  gpuReadbackMs?: number | null;
  gpuSetupMs?: number | null;
  audited?: boolean;
  auditMs?: number | null;
  leaseMs?: number | null;
  dispatchBytes: number | null;
  resultBytes: number | null;
};

export const ms = (value: number) => Math.round(value * 1000) / 1000;

export function measureTile(trace: unknown, gatewayRoundTripMs: number) {
  const provider = traceSpan(trace, "ProviderTaskReceived", "ProviderTransmitResult");
  const queue = traceSpan(trace, "BrokerQueueTask", "BrokerTransmitProviderTask");
  const execution = traceSpan(trace, "ProviderWorkerExecute", "ProviderWorkerDone");
  const residual = provider === null ? null : gatewayRoundTripMs - provider;
  return {
    queueMs: queue === null ? null : ms(queue),
    executionMs: execution === null ? null : ms(execution),
    transportEstimateMs: residual === null || !Number.isFinite(residual) || residual < 0 ? null : ms(residual),
  };
}
