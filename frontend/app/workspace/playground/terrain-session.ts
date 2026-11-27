import { chunkKey, voxelCoordinateLimit, voxelWindowLimit, type ChunkCoordinate, type WorldSpec } from "../../../../shared/voxel-world.mjs";
import type { LiveWorker, TerrainDetail } from "../../live-client";
import { adaptiveTerrain, openLocalTerrain, runLocalTerrain, runSwarmTerrain, terrainActive,
  type LocalLanes, type Mode, type TerrainFeed, type TerrainResult } from "./terrain-client";

export type Cell = {
  coord: ChunkCoordinate; state: "queued" | "running" | "retrying" | "ready" | "failed";
  worker?: string; timing?: NonNullable<TerrainResult["tile"]>["timing"];
  workerMs?: number | null; attempts?: number;
};
export type Contribution = { id: string; name: string; completed: number; active: number };
export type TerrainStats = {
  cells: Cell[]; contributions: Contribution[]; completed: number; local: number;
  queued: number; running: number; reassignments: number; rate: number | null;
  reason: string; fault: string; handoff: string; fallback: number;
};

export const browserOwner = "browser-local";
const maxCache = 160;
export const emptyTerrainStats: TerrainStats = {
  cells: [], contributions: [], completed: 0, local: 0, queued: 0, running: 0, reassignments: 0, rate: null,
  reason: "Waiting for terrain requests.", fault: "", handoff: "", fallback: 0,
};

type Options = {
  world: WorldSpec; mode: Mode; cluster: string; slots: number; feed: TerrainFeed;
  capacity(): { workers: LiveWorker[]; present: boolean; terrain?: TerrainDetail | null };
  deliver(coord: ChunkCoordinate, bytes: Uint8Array): void; update(stats: TerrainStats): void;
};

export function createTerrainSession(options: Options) {
  const controller = new AbortController();
  const { signal } = controller;
  const cache = new Map<string, Uint8Array>();
  const cells = new Map<string, Cell>();
  const contributions = new Map<string, Contribution>();
  const stats = { ...emptyTerrainStats };
  const completedTimes: number[] = [];
  const evidence: { slots: string; local: { count: number; ms: number }[]; swarm: { count: number; ms: number }[] } = {
    slots: "", local: [], swarm: [],
  };
  let center = { x: -1, z: -1 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let updateTimer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let mayResume = true;
  let lanes: Promise<LocalLanes> | undefined;
  let lastBatchEnded = 0;

  function publish() {
    if (updateTimer || signal.aborted) return;
    updateTimer = setTimeout(() => {
      updateTimer = undefined;
      if (signal.aborted) return;
      const pending = [...cells.values()].filter(({ state }) => state !== "ready" && state !== "failed");
      const recent = completedTimes.filter((at) => at >= performance.now() - 5000);
      options.update({ ...stats, cells: [...cells.values()],
        contributions: [...contributions.values()].map((entry) => ({ ...entry,
          active: pending.filter((cell) => cell.worker === entry.id && cell.state === "running").length })),
        queued: pending.filter(({ state }) => state === "queued" || state === "retrying").length,
        running: pending.filter(({ state }) => state === "running").length,
        rate: recent.length ? recent.length / 5 : null,
      });
    }, 65);
  }

  function accept({ coord, bytes, tile, workerMs }: TerrainResult) {
    if (signal.aborted) return;
    const key = chunkKey(coord);
    const cell = cells.get(key);
    if (!cell || cell.state === "ready") return;
    const owner = tile?.worker ?? browserOwner;
    const source = contributions.get(owner) ?? { id: owner, name: tile?.workerName ?? "This browser", completed: 0, active: 0 };
    contributions.set(owner, { ...source, completed: source.completed + 1 });
    stats.completed++;
    if (!tile) stats.local++;
    completedTimes.push(performance.now());
    if (completedTimes.length > 160) completedTimes.shift();
    cache.set(key, bytes);
    if (cache.size > maxCache) {
      const evicted = cache.keys().next().value!;
      cache.delete(evicted);
      cells.delete(evicted);
    }
    cells.set(key, { coord, state: "ready", worker: owner, workerMs, timing: tile?.timing, attempts: tile?.attempts });
    options.deliver(coord, bytes);
    publish();
  }

  function assign(detail: TerrainDetail) {
    if (signal.aborted) return;
    for (const tile of detail.tiles) {
      const key = chunkKey(tile);
      const current = cells.get(key);
      if (!current || current.state === "ready" || tile.status === "done") continue;
      cells.set(key, { coord: current.coord, state: tile.status === "running" ? "running" : tile.status === "retrying" ? "retrying" : "queued",
        worker: tile.worker ?? undefined, attempts: tile.attempts });
      if (tile.worker && tile.workerName && !contributions.has(tile.worker)) {
        contributions.set(tile.worker, { id: tile.worker, name: tile.workerName, active: 0, completed: 0 });
      }
    }
    if (detail.recovery) {
      const tile = detail.tiles[detail.recovery.tile - 1];
      const { from, to, accepted } = detail.recovery;
      stats.handoff = to ? "Chunk " + chunkKey(tile) + " · " + from + " → " + to + (accepted ? " · verified" : " · reassigned")
        : from + " disconnected · chunk " + chunkKey(tile) + " is waiting";
    }
    publish();
  }

  function distance(coord: ChunkCoordinate) {
    return Math.max(Math.abs(coord.x - center.x), Math.abs(coord.z - center.z));
  }

  function schedule() {
    if (!running && !timer && !signal.aborted) timer = setTimeout(() => {
      timer = undefined;
      void drain();
    }, 55);
  }

  async function local(coords: ChunkCoordinate[], fallback: boolean) {
    if (!coords.length || signal.aborted) return;
    const pool = await (lanes ??= openLocalTerrain(options.slots, signal).catch((error) => {
      lanes = undefined;
      throw error;
    }));
    const started = performance.now();
    for (const coord of coords) cells.set(chunkKey(coord), { coord, state: "running", worker: browserOwner });
    if (!contributions.has(browserOwner)) contributions.set(browserOwner, { id: browserOwner, name: "This browser", completed: 0, active: 0 });
    publish();
    await runLocalTerrain(pool, options.world, coords, accept);
    evidence.local.push({ count: coords.length, ms: (performance.now() - started) / coords.length });
    if (evidence.local.length > 8) evidence.local.shift();
    if (fallback) stats.fallback += coords.length;
  }

  async function drain() {
    if (signal.aborted || running) return;
    const { workers, present, terrain } = options.capacity();
    const ready = workers.filter(({ status, slots }) => status === "sharing" && slots > 0);
    const free = ready.reduce((sum, worker) => sum + Math.max(0, worker.slots - worker.busy), 0);
    const signature = ready.map(({ id, slots }) => id + ":" + slots).sort().join("/");
    if (signature !== evidence.slots) { evidence.slots = signature; evidence.swarm = []; }
    const resume = mayResume && options.mode !== "local" && terrain && terrainActive(terrain.status) &&
      terrain.parameters.seed === options.world.seed && terrain.parameters.preset === options.world.preset ? terrain : undefined;
    mayResume = false;
    const demand = [...cells.values()].filter(({ state }) => state === "queued").sort((a, b) => distance(a.coord) - distance(b.coord));
    if (!demand.length && !resume) return;
    running = true;
    stats.fault = "";
    let selected = demand.slice(0, voxelWindowLimit).map(({ coord }) => coord);
    const urgent = selected.filter((coord) => distance(coord) <= 1);
    if (!resume && options.mode === "adaptive" && urgent.length) selected = urgent;
    if (resume) for (const coord of resume.parameters.chunks) if (!cells.has(chunkKey(coord))) {
      cells.set(chunkKey(coord), { coord, state: "queued" });
    }
    const coords = resume?.parameters.chunks ?? selected;
    const comparable = (samples: typeof evidence.local) => samples.filter(({ count }) =>
      count >= coords.length * .7 && count <= coords.length * 1.4).map(({ ms }) => ms);
    const decision = adaptiveTerrain(coords.length, comparable(evidence.local), comparable(evidence.swarm), free, urgent.length > 0);
    const calibration = options.mode === "adaptive" && !urgent.length && free > 0 && coords.length >= 8 && !evidence.swarm.length &&
      evidence.local.length > 0;
    const useSwarm = Boolean(resume || (present && options.cluster && free > 0 &&
      (options.mode === "swarm" || (options.mode === "adaptive" && (calibration || decision.route === "swarm")))));
    stats.reason = resume ? "Resuming a saved Wasimoff window." : options.mode === "local" ? "Local browser WASM."
      : options.mode === "swarm" ? (useSwarm ? "Dispatching through Wasimoff." : "Local fallback · no available cluster capacity.")
        : calibration && useSwarm ? "Measuring a prefetch window on the swarm." : decision.reason;
    publish();
    try {
      if (useSwarm) {
        const started = performance.now();
        try {
          const { detail } = await runSwarmTerrain(options.cluster, options.world, coords, signal, accept,
            { update: assign, resume, feed: options.feed });
          stats.reassignments += detail.reassignments;
          if (!resume && !detail.reassignments) {
            evidence.swarm.push({ count: coords.length, ms: (performance.now() - started) / coords.length });
            if (evidence.swarm.length > 8) evidence.swarm.shift();
          }
        } catch (error) {
          if (signal.aborted) return;
          stats.reason = "Local fallback · " + (error instanceof Error ? error.message : "the swarm window could not finish.");
          await local(coords.filter((coord) => cells.get(chunkKey(coord))?.state !== "ready"), true);
        }
      } else await local(coords, options.mode === "swarm");
    } catch (error) {
      if (!signal.aborted) {
        stats.fault = error instanceof Error ? error.message : "The terrain window could not finish.";
        for (const coord of coords) if (cells.get(chunkKey(coord))?.state !== "ready") cells.set(chunkKey(coord), { coord, state: "failed" });
      }
    } finally {
      running = false;
      lastBatchEnded = performance.now();
      publish();
      if ([...cells.values()].some(({ state }) => state === "queued")) schedule();
    }
  }

  return {
    demand(coord: ChunkCoordinate) {
      if (signal.aborted || !Number.isInteger(coord.x) || !Number.isInteger(coord.z) ||
        Math.max(Math.abs(coord.x), Math.abs(coord.z)) > voxelCoordinateLimit) return;
      const key = chunkKey(coord);
      const bytes = cache.get(key);
      if (bytes) {
        cache.delete(key);
        cache.set(key, bytes);
        options.deliver(coord, bytes);
      } else if (!cells.has(key)) {
        cells.set(key, { coord, state: "queued" });
        schedule();
        publish();
      }
    },
    move(coord: ChunkCoordinate) {
      center = coord;
      for (const [key, cell] of cells) {
        if ((cell.state === "queued" || cell.state === "failed") && distance(cell.coord) > 10) cells.delete(key);
      }
    },
    refreshRate() { if (performance.now() - lastBatchEnded < 6000) publish(); },
    close() { controller.abort(); clearTimeout(timer); clearTimeout(updateTimer); },
  };
}
