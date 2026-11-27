import { maxBrowserSlots } from "../shared/capacity.mjs";

export const providerProtocol = "wasimoff_provider_v1_json";
export const types = {
  run: "wasimoff.v1.Task.Wasip1.Request",
  result: "wasimoff.v1.Task.Wasip1.Response",
  listing: "wasimoff.v1.Filesystem.Listing.Request",
  files: "wasimoff.v1.Filesystem.Listing.Response",
  cluster: "wasimoff.v1.Event.ClusterInfo",
  resources: "wasimoff.v1.Event.ProviderResources",
  ping: "wasimoff.v1.Ping",
  cancel: "wasimoff.v1.Task.Cancel",
  probe: "wasimoff.v1.Filesystem.Probe.Request",
  probed: "wasimoff.v1.Filesystem.Probe.Response",
} as const;

export type JsonObject = Record<string, unknown>;
export type Envelope = {
  type: "Request" | "Response" | "Event";
  sequence: string;
  payload?: JsonObject;
  name?: string;
  error?: string;
};
export type TaskPayload = {
  info: { id: string; reference: string };
  params: { binary: { ref: string }; args: string[]; stdin: string };
};

export function object(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeEnvelope(text: string): Envelope | null {
  let frame: unknown;
  try { frame = JSON.parse(text); } catch { return null; }
  if (!object(frame) || (frame.type !== "Request" && frame.type !== "Response" && frame.type !== "Event")) return null;
  // Proto JSON serializes uint64 as strings and can omit the default zero.
  const sequence = frame.sequence === undefined ? "0" : frame.sequence;
  if (typeof sequence !== "string" || !/^(0|[1-9]\d{0,19})$/.test(sequence) || BigInt(sequence) > 0xffffffffffffffffn) return null;
  if (frame.error !== undefined && (frame.type !== "Response" || typeof frame.error !== "string" || frame.error.length > 8192)) return null;
  const payload = frame.payload;
  if (frame.type === "Response" && frame.error && payload === undefined) {
    return { type: frame.type, sequence, error: frame.error };
  }
  if (!object(payload) || typeof payload["@type"] !== "string" || !payload["@type"].startsWith("wasimoff/")) return null;
  return { type: frame.type, sequence, payload, name: payload["@type"].slice("wasimoff/".length), error: frame.error };
}

export function taskPayload(payload: unknown): TaskPayload | null {
  if (!object(payload) || !object(payload.info) || !object(payload.params)) return null;
  const { info, params } = payload;
  if (typeof info.id !== "string" || !info.id || typeof info.reference !== "string" ||
      !object(params.binary) || typeof params.binary.ref !== "string" ||
      params.binary.blob || params.rootfs || params.envs !== undefined || params.artifacts !== undefined ||
      typeof params.stdin !== "string" || !Array.isArray(params.args) ||
      !params.args.every((arg) => typeof arg === "string")) return null;
  return { info: { id: info.id, reference: info.reference }, params: {
    binary: { ref: params.binary.ref }, args: params.args, stdin: params.stdin,
  } };
}

export function resources(payload: JsonObject | undefined, consentedSlots = 1) {
  const slots = payload?.concurrency ?? 0;
  const busy = payload?.tasks ?? 0;
  if (typeof slots !== "number" || typeof busy !== "number" || !Number.isSafeInteger(slots) || !Number.isSafeInteger(busy) ||
      slots < 0 || slots > Math.min(consentedSlots, maxBrowserSlots) || busy < 0 || busy > slots) return null;
  return { slots, busy };
}

export const replies = new Map<string, string>([
  [types.ping, types.ping], [types.cancel, types.cancel], [types.listing, types.files],
  [types.probe, types.probed], [types.run, types.result],
]);

export function taskReplyMatches(frame: Envelope, assignment: { reference: string; brokerTask: string }) {
  if (frame.error) return true; // The matched envelope sequence still owns a transport-level error.
  const info = frame.payload?.info;
  if (!object(info) || info.reference !== assignment.reference || info.id !== assignment.brokerTask) return false;
  if (info.trace === undefined) return true;
  if (!object(info.trace)) return false;
  const events = info.trace.events;
  return events === undefined || (Array.isArray(events) && events.length <= 64 && events.every((event) =>
    object(event) && (event.details === undefined || typeof event.details === "string" && event.details.length <= 512)));
}

export type PendingEntry = { response: string; assignment?: { number: number; reference: string } };

export class Replies<T extends PendingEntry> {
  private pending = new Map<string, T>();
  private completed = new Set<string>();

  open(sequence: string, entry: T) {
    if (this.pending.size >= 2 * maxBrowserSlots + 8 || this.pending.has(sequence) || this.completed.has(sequence)) return false;
    this.pending.set(sequence, entry);
    return true;
  }

  has(sequence: string, entry: T) {
    return this.pending.get(sequence) === entry;
  }

  take(frame: Envelope): { kind: "accepted"; entry: T } | { kind: "duplicate" | "invalid" } {
    if (frame.type !== "Response") return { kind: "invalid" };
    if (this.completed.has(frame.sequence)) return { kind: "duplicate" };
    const entry = this.pending.get(frame.sequence);
    if (!entry || (!frame.error && frame.name !== entry.response)) return { kind: "invalid" };
    this.pending.delete(frame.sequence);
    this.completed.add(frame.sequence);
    if (this.completed.size > 512) this.completed.delete(this.completed.values().next().value!);
    return { kind: "accepted", entry };
  }
}
