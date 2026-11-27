export type Capability = {
  threads: number | null;
  memoryGiB: number | null;
  webgpu: "available" | "unavailable" | "unknown";
  wasm: boolean;
  kind: "mobile" | "computer" | "browser";
};

export type LiveWorker = {
  id: string;
  name: string;
  status: "admitted" | "connecting" | "sharing" | "paused" | "stopped" | "disconnected";
  capability: Capability | null;
  rttMs: number | null;
  slots: number;
  busy: number;
  assignments: number[];
  slotLimit: number;
  gpuSlots: number;
  gpuStatus: "off" | "checking" | "ready" | "unavailable";
  gpu: ReturnType<typeof import("../live/gpu-policy.mjs").gpuBenchmarkProfile>;
  health: { accepted: number; invalid: number; blockedUntil: number };
};

export type LiveEvent = {
  id: number;
  at: number;
  kind: "queued" | "admit" | "join" | "leave" | "reconnect" | "disconnect" | "dispatch" | "return" | "retry" | "failed" | "cancelled" | "finished";
  text: string;
  worker?: string;
  tile?: number;
  retry?: boolean;
  job?: string;
  distance?: number;
  expected?: number;
  workerMs?: number | null;
  backend?: "cpu" | "gpu";
  totalMs?: number;
  brokerTask?: string;
};

export type LiveCluster = { id: string; name: string; created: number };
export type RenderParameters = { width: number; height: number; scene: string; iterations: number; tileSize?: number };
export type RayParameters = typeof import("../live/ray-scene.mjs").defaultRay;
export type SimulationParameters = typeof import("../live/queue-simulation.mjs").defaultSimulation;
export type SimulationPoint = { n: number; baseline: number; expanded: number };
export type SimulationStatistics = SimulationPoint & { checkpoints: SimulationPoint[]; next: number };
export type ExecutionStrategy = {
  version: string; route: "local" | "distributed"; slots: number; unitSize: number; workUnits: number;
  predictedMs: number; selectionMs: number; reason: string; adjustments: string[];
  calibrationSamples?: number;
  allowGPU?: boolean;
  alternatives: { route: "local" | "distributed"; predictedMs: number; slots: number; unitSize: number }[];
  participants: { id: string; name: string; slots: number; samples: number; transportMs: number; reliability: number; rate: number; gpuEligible?: boolean }[];
};
export type RenderStatus = "queued" | "running" | "waiting" | "cancelling" | "completed" | "cancelled" | "failed";
export type RenderSummary = {
  id: string; cluster: string; status: RenderStatus;
  revision: number;
  created: number; total: number; completed: number; reassignments: number; elapsedMs: number; finishedAt: number | null;
  error: string | null; contributors: { id: string; name: string; tiles: number; workerMs: number; timedTiles: number; gpuTiles?: number }[];
  backends?: { cpu: number; gpu: number };
  acceleration?: "auto" | "prefer-gpu";
  recovery?: { tile: number; from: string; to: string | null; accepted: boolean; fromId?: string; toId?: string };
  strategy?: ExecutionStrategy;
  recoveries?: number;
} & ({ kind: "mandelbrot"; parameters: RenderParameters } |
  { kind: "ray-trace"; parameters: RayParameters } |
  { kind: "queue-risk"; parameters: SimulationParameters; statistics: SimulationStatistics });
export type RenderTile = {
  number: number;
  status: "queued" | "running" | "retrying" | "done" | "failed" | "cancelled";
  worker: string | null; workerName: string | null; attempts: number; ordinal: number | null; workerMs: number | null;
  timing?: import("../live/render-timings.mts").TileTimings;
} & ({ x: number; y: number; width: number; height: number } | { first: number; count: number; outcomes?: SimulationPoint });
export type RenderDetail = RenderSummary & { tiles: RenderTile[] };
export type TerrainTile = Omit<Extract<RenderTile, { x: number }>, "y" | "width" | "height"> & { z: number };
export type TerrainDetail = Omit<RenderSummary, "kind" | "parameters"> & {
  kind: "voxel-chunk"; parameters: import("../live/voxel-world.mjs").VoxelParameters; tiles: TerrainTile[];
};
export type LiveSnapshot = {
  cluster: LiveCluster; broker: "standby" | "running"; workers: LiveWorker[]; events: LiveEvent[];
  running: boolean; referenceRunning: boolean; renders: RenderSummary[]; currentRender: RenderDetail | null;
  terrain?: TerrainDetail | null;
};
export type DeviceStatus = Omit<LiveWorker, "id" | "capability"> & { cluster: string };

export class LiveError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function liveApi<T>(path: string, input?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/live" + path, input === undefined ? { cache: "no-store", signal } : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  const media = response.headers.get("content-type");
  if (!media?.includes("application/json")) throw new LiveError("Start the live gateway to use this workspace.", 503);
  const payload = await response.json();
  if (!response.ok) throw new LiveError(payload.error || "Live request failed.", response.status);
  return payload as T;
}

export function browserCapacity(): Pick<Capability, "threads" | "memoryGiB" | "kind"> {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    userAgentData?: { mobile?: boolean };
  };
  const mobile = nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(nav.userAgent) ||
    (/Macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return {
    threads: nav.hardwareConcurrency || null,
    memoryGiB: nav.deviceMemory ?? null,
    kind: mobile ? "mobile" : /Windows NT|Macintosh|X11|CrOS/i.test(nav.userAgent) ? "computer" : "browser",
  };
}

export async function browserCapabilities(): Promise<Capability> {
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter(): Promise<unknown> };
  };
  let webgpu: Capability["webgpu"] = "unknown";
  if (!nav.gpu) webgpu = "unavailable";
  else {
    try {
      webgpu = await Promise.race([
        nav.gpu.requestAdapter().then((adapter): Capability["webgpu"] => adapter ? "available" : "unavailable"),
        new Promise<"unknown">((resolve) => window.setTimeout(() => resolve("unknown"), 1400)),
      ]);
    } catch {}
  }
  return {
    ...browserCapacity(),
    webgpu,
    wasm: typeof WebAssembly === "object" && typeof Worker === "function",
  };
}
