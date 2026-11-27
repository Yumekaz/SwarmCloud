import { devices, type Device } from "../swarm-simulation";

type WorkerCapabilities = {
  cpu: string;
  threads: number;
  memoryGiB: number;
  runtime: readonly string[];
  accelerator: string;
  latencyMs: number;
};

const sampleCapabilities = {
  laptop: { cpu: "Mobile x86-64", threads: 8, memoryGiB: 16, runtime: ["CPU", "WASM"], accelerator: "Integrated graphics", latencyMs: 12 },
  desktop: { cpu: "Desktop x86-64", threads: 16, memoryGiB: 32, runtime: ["CPU", "WASM", "WebGPU"], accelerator: "Dedicated graphics", latencyMs: 6 },
  phone: { cpu: "ARM64", threads: 8, memoryGiB: 6, runtime: ["CPU", "WASM"], accelerator: "Mobile graphics", latencyMs: 29 },
} satisfies Record<Device, WorkerCapabilities>;

export const rehearsalWorkers = devices.map(({ id, name }) => ({ id, name, ...sampleCapabilities[id] }));

export const fractal = {
  name: "Fractal render",
  runtime: "CPU / WASM",
  tiles: 9,
  image: "/images/swarm-fractal.webp",
} as const;

export type RunScenario = "standard" | "recovery";
export type ClusterConfig = {
  name: string;
  workers: Device[];
  scenario: RunScenario;
};

export const defaultConfig: ClusterConfig = {
  name: "Rehearsal cluster",
  workers: devices.map(({ id }) => id),
  scenario: "standard",
};

export const rehearsalSource = { kind: "rehearsal", broker: "offline", liveWorkers: 0 } as const;

export function canRehearseRecovery(workers: Device[]) {
  return workers.includes("desktop") && workers.length > 1;
}
