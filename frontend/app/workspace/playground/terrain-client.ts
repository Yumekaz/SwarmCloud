import { chunkKey, voxelBytes, voxelInput, type ChunkCoordinate, type WorldSpec } from "../../../../shared/voxel-world.mjs";
import { unpackTileBatch, tileBatchType } from "../../../../shared/tile-batch.mjs";
import { liveApi, type TerrainDetail, type TerrainTile } from "../../live-client";

export type Mode = "local" | "swarm" | "adaptive";
export type Path = "local" | "swarm";
export type TerrainResult = { coord: ChunkCoordinate; bytes: Uint8Array; tile?: TerrainTile; workerMs: number | null };
export type Trial = { mode: Mode; route: Path; readyMs: number; firstMs: number; hash: string; hostMs: number;
  count: number; transferBytes: number; workerWireBytes: number; transportMeanMs: number | null;
  contributors: { name: string; count: number }[] };
export type LocalLanes = { slots: number; chunk(input: Uint8Array): Promise<{ result: Uint8Array; elapsedMs: number }> };
type LocalModule = { openVoxelLocal(slots: number, signal: AbortSignal): Promise<LocalLanes> };
type Accept = (result: TerrainResult) => void;
export type TerrainFeed = ReturnType<typeof createTerrainFeed>;

export const terrainActive = (status: TerrainDetail["status"]) => ["queued", "running", "waiting", "cancelling"].includes(status);

export function createTerrainFeed() {
  let latest: TerrainDetail | null = null;
  const changed = new EventTarget();
  return {
    push(detail: TerrainDetail | null) {
      latest = detail;
      changed.dispatchEvent(new Event("terrain"));
    },
    wait(id: string, after: number, signal: AbortSignal) {
      const available = () => latest?.id === id && latest.revision > after ? latest : null;
      signal.throwIfAborted();
      const current = available();
      if (current) return Promise.resolve(current);
      return new Promise<TerrainDetail | null>((resolve, reject) => {
        const wake = () => {
          const detail = available();
          if (detail) { clean(); resolve(detail); }
        };
        const abort = () => { clean(); reject(signal.reason); };
        const timer = setTimeout(() => { clean(); resolve(null); }, 400);
        const clean = () => {
          clearTimeout(timer);
          changed.removeEventListener("terrain", wake);
          signal.removeEventListener("abort", abort);
        };
        changed.addEventListener("terrain", wake);
        signal.addEventListener("abort", abort, { once: true });
      });
    },
  };
}

export async function openLocalTerrain(slots: number, signal: AbortSignal) {
  const url = "/live-runtime/provider.js";
  const provider = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url) as LocalModule;
  return provider.openVoxelLocal(slots, signal);
}

export async function runLocalTerrain(lanes: LocalLanes, world: WorldSpec, chunks: ChunkCoordinate[], accept: Accept) {
  let cursor = 0;
  // Settle every lane before returning so a later window can safely reuse the pool.
  const results = await Promise.allSettled(Array.from({ length: Math.min(chunks.length, lanes.slots) }, async () => {
    while (cursor < chunks.length) {
      const coord = chunks[cursor++];
      const { result, elapsedMs } = await lanes.chunk(voxelInput(world, coord));
      accept({ coord, bytes: result, workerMs: elapsedMs });
    }
  }));
  for (const result of results) if (result.status === "rejected") throw result.reason;
}

function delay(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function runSwarmTerrain(cluster: string, world: WorldSpec, chunks: ChunkCoordinate[], signal: AbortSignal,
  accept: Accept, options: { update?: (detail: TerrainDetail) => void; resume?: TerrainDetail; interactive?: boolean; feed?: TerrainFeed } = {}) {
  const { update, resume, interactive = true, feed } = options;
  const endpoint = "/clusters/" + cluster + "/renders";
  signal.throwIfAborted();
  const started = performance.now();
  // Finish reading the creation acknowledgement even if the caller leaves. The job ID is required to cancel it.
  const { id } = resume ?? await liveApi<{ id: string }>(endpoint, { kind: "voxel-chunk", ...world, chunks }, AbortSignal.timeout(8000));
  const jobEndpoint = endpoint + "/" + id;
  const windowSignal = AbortSignal.any([signal, AbortSignal.timeout(interactive ? 12_000 : 30_000)]);
  let detail: TerrainDetail | undefined, ordinal = 0, progressAt = started, transferBytes = 0;
  try {
    do {
      detail = await feed?.wait(id, detail?.revision ?? -1, windowSignal)
        ?? await liveApi<TerrainDetail>(jobEndpoint, undefined, windowSignal);
      if (detail.kind !== "voxel-chunk" || detail.parameters.seed !== world.seed || detail.parameters.preset !== world.preset ||
          detail.parameters.chunks.length !== chunks.length ||
          detail.parameters.chunks.some((coord, index) => chunkKey(coord) !== chunkKey(chunks[index]))) {
        throw new Error("The gateway returned a different terrain window.");
      }
      update?.(detail);
      while (ordinal < detail.completed) {
        const response = await fetch("/api/live" + jobEndpoint + "/tiles?after=" + ordinal,
          { signal: windowSignal, cache: "no-store", headers: { Accept: tileBatchType } });
        if (!response.ok || response.headers.get("Content-Type") !== tileBatchType) throw new Error("Could not load the verified terrain page.");
        const buffer = await response.arrayBuffer();
        transferBytes += buffer.byteLength;
        const rows = unpackTileBatch(buffer, ordinal);
        if (!rows.length) throw new Error("Verified terrain bytes are missing.");
        for (const { ordinal: next, number, counts } of rows) {
          const tile = detail.tiles[number - 1];
          // The binary page may outrun the metadata revision. Read it again before using those rows.
          if (next > detail.completed) break;
          if (!tile || tile.ordinal !== next || counts.byteLength !== voxelBytes) throw new Error("Invalid verified terrain page.");
          accept({ coord: { x: tile.x, z: tile.z }, bytes: new Uint8Array(counts), tile, workerMs: tile.workerMs });
          ordinal = next;
          progressAt = performance.now();
        }
      }
      if (detail.status === "completed" && ordinal === chunks.length) return { detail, transferBytes };
      if (!terrainActive(detail.status)) throw new Error(detail.error ?? "The terrain window did not finish.");
      if (interactive && performance.now() - progressAt > 3500) throw new Error("The swarm has stopped returning chunks.");
      if (!feed) await delay(85, windowSignal);
    } while (true);
  } finally {
    if (!detail || terrainActive(detail.status)) await liveApi(jobEndpoint + "/cancel", {}, AbortSignal.timeout(2500)).catch(() => undefined);
  }
}

export function adaptiveTerrain(count: number, local: number[], swarm: number[], capacity: number, near: boolean) {
  if (!capacity) return { route: "local" as const, reason: "No browser capacity is available." };
  if (near || count < 8) return { route: "local" as const, reason: "Local generation protects the next few steps." };
  if (!local.length || !swarm.length) return { route: "local" as const, reason: "Local is the default until both paths have measurements." };
  const median = (rows: number[]) => [...rows].sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  const localMs = median(local) * count;
  const swarmMs = median(swarm) * count;
  return swarmMs < localMs * .85
    ? { route: "swarm" as const, reason: "Recent swarm windows finished at least 15% faster per chunk." }
    : { route: "local" as const, reason: "Recent local windows beat swarm round trips or fell within the 15% margin." };
}

export async function measureTerrain(mode: Mode, route: Path, world: WorldSpec, coords: ChunkCoordinate[], cluster: string,
  lanes: LocalLanes, signal: AbortSignal, feed?: TerrainFeed): Promise<Trial> {
  const byKey = new Map(coords.map((coord, index) => [chunkKey(coord), index]));
  const buffer = new Uint8Array(voxelBytes * coords.length);
  const contributions = new Map<string, number>();
  let firstMs = 0;
  const started = performance.now();
  const accept: Accept = ({ coord, bytes, tile }) => {
    if (!firstMs) firstMs = performance.now() - started;
    buffer.set(bytes, byKey.get(chunkKey(coord))! * voxelBytes);
    const name = tile?.workerName ?? "This browser";
    contributions.set(name, (contributions.get(name) ?? 0) + 1);
  };
  let transferBytes = 0;
  let hostMs = 0;
  let workerWireBytes = 0;
  let transportMeanMs: number | null = null;
  if (route === "swarm") {
    const sample = await runSwarmTerrain(cluster, world, coords, signal, accept, { interactive: false, feed });
    transferBytes = sample.transferBytes;
    hostMs = sample.detail.elapsedMs;
    const traces = sample.detail.tiles.flatMap(({ timing }) => timing ? [timing] : []);
    const transport = traces.flatMap(({ transportEstimateMs }) => transportEstimateMs == null ? [] : [transportEstimateMs]);
    workerWireBytes = traces.reduce((sum, timing) => sum + (timing.dispatchBytes ?? 0) + (timing.resultBytes ?? 0), 0);
    if (transport.length) transportMeanMs = transport.reduce((sum, value) => sum + value, 0) / transport.length;
  } else await runLocalTerrain(lanes, world, coords, accept);
  const readyMs = performance.now() - started;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const hash = new Uint8Array(digest).reduce((out, byte) => out + byte.toString(16).padStart(2, "0"), "");
  return { mode, route, readyMs, firstMs, hash, hostMs, count: coords.length, transferBytes, workerWireBytes, transportMeanMs,
    contributors: [...contributions].map(([name, count]) => ({ name, count })) };
}
