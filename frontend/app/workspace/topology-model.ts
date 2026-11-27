import type { Device, Simulation } from "../swarm-simulation";
import { rehearsalWorkers } from "./workspace-model";

export type TopologyEvent = (
  | { kind: "dispatch"; worker: string; tile: number; retry: boolean }
  | { kind: "return"; worker: string; tile: number }
  | { kind: "join" | "leave" | "disconnect"; worker: string }) & { sequence?: number };

export type TopologyStatus = "idle" | "computing" | "recovering" | "disconnected" | "standby";
export type TopologyHandoff = {
  unit: string; tile: number; from: string; to: string | null; accepted: boolean;
  fromId?: string; toId?: string;
};
export const statusLabel: Record<TopologyStatus, string> = {
  idle: "Idle", computing: "Computing", recovering: "Recovering", disconnected: "Disconnected", standby: "Not sharing",
};

export type WorkerProfile = (typeof rehearsalWorkers)[number];
export type TopologyNode = {
  id: string;
  name: string;
  type: WorkerProfile["id"] | "browser";
  preview: boolean;
  status: TopologyStatus;
  tile: number | null;
};
export type WorkerNode = Omit<WorkerProfile, "id" | "name"> & TopologyNode & {
  returned: number;
  retries: number;
};

export function taskEvents(previous: Simulation | undefined, next: Simulation): TopologyEvent[] {
  const events: TopologyEvent[] = next.retired
    .filter((worker) => !previous?.retired.includes(worker))
    .map((worker) => ({ kind: "disconnect", worker }));
  next.tiles.forEach((tile, index) => {
    if (!tile.device) return;
    const before = previous?.tiles[index];
    if (tile.state === before?.state && tile.device === before.device) return;
    if (tile.state === "running") {
      events.push({ kind: "dispatch", worker: tile.device, tile: index, retry: next.transferred.includes(index) });
    } else if (tile.state === "done") {
      events.push({ kind: "return", worker: tile.device, tile: index });
    }
  });
  return events;
}

export const maximumPreviewWorkers = 96;
const previewWorkers: WorkerNode[] = Array.from({ length: maximumPreviewWorkers }, (_, i) => {
  const profile = rehearsalWorkers[i % rehearsalWorkers.length];
  return {
    ...profile, id: `sample-${i + 1}`, name: `${profile.name} ${String(i + 1).padStart(2, "0")}`,
    type: profile.id, preview: true, status: "idle", tile: null, returned: 0, retries: 0,
  };
});

export function topologyWorkers(simulation: Simulation, members: readonly Device[], previewCount: number): WorkerNode[] {
  const workers = rehearsalWorkers.filter(({ id }) => members.includes(id))
    .map((profile): WorkerNode => {
      const id = profile.id;
      const current = simulation.tiles.findIndex(({ state, device }) => state === "running" && device === id);
      const returning = current >= 0 && simulation.transferred.includes(current);
      const complete = simulation.tiles.flatMap(({ state, device }, i) => state === "done" && device === id ? [i] : []);
      return {
        ...profile, type: id, preview: false, tile: current < 0 ? null : current,
        status: simulation.retired.includes(id) ? "disconnected" : returning ? "recovering" : current >= 0 ? "computing" : "idle",
        returned: complete.length, retries: complete.filter((i) => simulation.transferred.includes(i)).length,
      };
    });
  return [...workers, ...previewWorkers.slice(0, previewCount)];
}

export type Position = { x: number; y: number };
export type TopologyLayout = { width: number; height: number; host: Position; points: Map<string, Position>; overview: number };

export function layoutTopology(workers: readonly string[], width: number, height: number): TopologyLayout {
  const points = new Map<string, Position>();
  const host = { x: width / 2, y: height * .49 };
  if (workers.length <= 4) {
    const anchors = [[.23, .28], [.77, .24], [.76, .72], [.23, .7]];
    const anchorIndex = (id: string) => rehearsalWorkers.findIndex((worker) => worker.id === id);
    const used = new Set(workers.map(anchorIndex));
    workers.forEach((id) => {
      const nativeSlot = anchorIndex(id);
      const slot = nativeSlot === -1 ? anchors.findIndex((_, i) => !used.has(i)) : nativeSlot;
      used.add(slot);
      const [x, y] = anchors[slot];
      points.set(id, { x: width * x, y: height * y });
    });
    return { width, height, host, points, overview: 1 };
  }

  let index = 0;
  let ring = 0;
  while (index < workers.length) {
    const radius = 150 + ring * 116;
    const count = Math.min(8 + ring * 8, workers.length - index);
    for (let slot = 0; slot < count; slot++) {
      const angle = (slot + ring * .44) / count * Math.PI * 2 - Math.PI * .5;
      points.set(workers[index++], { x: host.x + Math.cos(angle) * radius, y: host.y + Math.sin(angle) * radius });
    }
    ring++;
  }
  const span = 2 * (150 + (ring - 1) * 116) + 96;
  return { width, height, host, points, overview: Math.min(width / span, height / span, 1) };
}

export function workerCurve(from: Position, to: Position) {
  const dx = to.x - from.x;
  return [
    from, { x: from.x + dx * .52, y: from.y },
    { x: to.x - dx * .48, y: to.y }, to,
  ] as const;
}

export function routePath(from: Position, to: Position) {
  const [start, first, second, end] = workerCurve(from, to);
  return `M${start.x},${start.y} C${first.x},${first.y} ${second.x},${second.y} ${end.x},${end.y}`;
}
