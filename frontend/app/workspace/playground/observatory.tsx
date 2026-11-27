"use client";

import { useState, type CSSProperties } from "react";
import { chunkKey, voxelEdge } from "../../../../shared/voxel-world.mjs";
import type { LiveWorker } from "../../live-client";
import type { InWorld } from "../../craft-world/wire";
import { WorkspaceIcon } from "../icons";
import { browserOwner, type TerrainStats } from "./terrain-session";

const palette = ["#57cbb8", "#7faeea", "#d8a4e3", "#ecc16b", "#e58d77", "#b2cf83", "#b7a5fb"];
function ownerColor(id?: string) {
  if (!id) return "var(--line)";
  if (id === browserOwner) return "#8998a8";
  let hash = 0;
  for (const char of id) hash = Math.imul(hash, 31) + char.charCodeAt(0) | 0;
  return palette[(hash >>> 0) % palette.length];
}
const styleFor = (id?: string) => ({ "--chunk-owner": ownerColor(id) }) as CSSProperties;
const ms = (value?: number | null) => value == null ? "—" : value.toFixed(1) + " ms";

export function Observatory({ position, stats, workers, connected }: {
  position: InWorld; stats: TerrainStats; workers: LiveWorker[]; connected: boolean;
}) {
  const [selected, setSelected] = useState("");
  const [device, setDevice] = useState("");
  const [expanded, setExpanded] = useState(false);
  const x = Math.floor(position.x / voxelEdge), z = Math.floor(position.z / voxelEdge);
  const byCoord = new Map(stats.cells.map((cell) => [chunkKey(cell.coord), cell]));
  const width = expanded ? 9 : 7;
  const radius = (width - 1) / 2;
  const selectedCell = byCoord.get(selected);
  const ready = workers.filter((item) => item.status === "sharing" && item.slots > 0);
  const totalSlots = ready.reduce((sum, item) => sum + item.slots, 0);
  const freeSlots = ready.reduce((sum, item) => sum + Math.max(0, item.slots - item.busy), 0);
  const sources = new Map(stats.contributions.map((item) => [item.id, item]));
  if (connected) for (const worker of ready) if (!sources.has(worker.id)) {
    sources.set(worker.id, { id: worker.id, name: worker.name, completed: 0, active: 0 });
  }
  const labelFor = (id?: string) => sources.get(id ?? "")?.name ?? workers.find((item) => item.id === id)?.name;

  return <aside className="workspace-surface craft-observatory" aria-labelledby="observatory-title">
    <div className="deck-bar"><h2 id="observatory-title"><WorkspaceIcon name="network" size={16} />Observatory</h2>
      <button type="button" className="workspace-button craft-tight" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "7 × 7" : "9 × 9"} map
      </button>
    </div>
    <div className="craft-monitor">
      <div className="craft-monitor__status"><span data-on={connected}><i />{connected ? "Cluster stream connected" : "No live cluster stream"}</span>
        <span>{connected ? freeSlots + "/" + totalSlots + " CPU slots free" : "Browser WASM available with gateway"}</span></div>
      <figure className="craft-map">
        <figcaption><strong>Chunk ownership</strong><span>North ↑ · X {x}, Z {z}</span></figcaption>
        <div className="craft-map__grid" style={{ gridTemplateColumns: "repeat(" + width + ", minmax(0, 1fr))" }}
          role="group" aria-label="Chunk ownership grid">
          {Array.from({ length: width * width }, (_, index) => {
            const coord = { x: x + index % width - radius, z: z + Math.floor(index / width) - radius };
            const key = chunkKey(coord);
            const cell = byCoord.get(key);
            const state = cell?.state ?? "unrequested";
            const current = coord.x === x && coord.z === z;
            const title = "Chunk " + key + " · " + state + (cell?.worker ? " · " + (labelFor(cell.worker) ?? "worker") : "");
            return cell ? <button type="button" className="craft-cell" key={key} style={styleFor(cell.worker)}
              title={title} aria-label={title} aria-pressed={selected === key} data-state={state} data-here={current || undefined}
              data-muted={Boolean(device && device !== cell.worker) || undefined}
              onClick={() => setSelected(selected === key ? "" : key)}>{current && "⌖"}</button>
              : <span className="craft-cell" data-state={state} data-here={current || undefined} key={key} aria-hidden="true">{current && "⌖"}</span>;
          })}
        </div>
        <div className="craft-map__legend"><span data-state="queued">Queued</span><span data-state="running">Running</span>
          <span data-state="ready">Ready</span><span data-state="retrying">Retrying</span></div>
      </figure>
      {selectedCell && <div className="craft-cell-detail">
        <div><strong>Chunk {selected}</strong><span>{labelFor(selectedCell.worker) ?? selectedCell.state}</span></div>
        <dl><div><dt>Compute</dt><dd>{ms(selectedCell.workerMs)}</dd></div>
          <div><dt>Transit est.</dt><dd>{ms(selectedCell.timing?.transportEstimateMs)}</dd></div>
          <div><dt>Queue</dt><dd>{ms(selectedCell.timing?.queueMs)}</dd></div>
          <div><dt>Attempts</dt><dd>{selectedCell.attempts ?? (selectedCell.state === "ready" ? 1 : "—")}</dd></div></dl>
      </div>}
      <dl className="craft-observatory__numbers">
        <div><dt>Generated</dt><dd>{stats.completed}</dd></div>
        <div><dt>Queued / running</dt><dd>{stats.queued} / {stats.running}</dd></div>
        <div><dt>Chunks/s · 5s</dt><dd>{stats.rate?.toFixed(1) ?? "—"}</dd></div>
      </dl>
      <div className="craft-path"><span>CPU terrain</span><strong>{stats.local} local · {stats.completed - stats.local} swarm</strong></div>
      {stats.handoff && <p className="craft-handoff" role="status"><WorkspaceIcon name="unlink" size={15} />{stats.handoff}
        {stats.reassignments > 0 && " · " + stats.reassignments + " reassigned this session"}</p>}
      <div className="craft-devices" aria-label="Device contributions">
        <div className="craft-devices__heading"><strong>Contributors</strong><span>{connected ? ready.length : 0} sharing</span></div>
        {sources.size ? [...sources.values()].toSorted((a, b) => b.completed - a.completed).map((item) => {
          const worker = workers.find(({ id }) => id === item.id);
          const share = stats.completed ? Math.round(item.completed / stats.completed * 100) : 0;
          const detail = item.id === browserOwner ? "Local CPU" : connected && worker?.status === "sharing"
            ? [worker.busy + "/" + worker.slots + " slots", worker.rttMs === null ? "" : worker.rttMs.toFixed(0) + " ms RTT"].filter(Boolean).join(" · ")
            : "Offline or paused";
          return <button className="craft-device" type="button" key={item.id} style={styleFor(item.id)}
            aria-pressed={device === item.id} onClick={() => setDevice(device === item.id ? "" : item.id)}>
            <i aria-hidden="true" /><span><strong>{item.name}</strong><small>{detail}{item.active ? " · " + item.active + " active" : ""}</small></span>
            <span>{item.completed} <small>{share}%</small></span>
          </button>;
        }) : <p>Launch a world to see which browser generated each chunk.</p>}
      </div>
    </div>
  </aside>;
}
