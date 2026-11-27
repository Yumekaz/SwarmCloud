"use client";

import { useState } from "react";
import type { LiveWorker } from "../../live-client";
import { WorkspaceIcon } from "../icons";
import { ActionItem, ActionMenu } from "../controls";

export function WorkerDetails({ worker }: { worker?: LiveWorker }) {
  return <div className="node-details">
    <span className="workspace-device-icon"><WorkspaceIcon name={worker?.capability?.kind === "mobile" ? "phone" : worker ? "browser" : "network"} /></span>
    <h3>{worker?.name ?? "Wasimoff broker"}</h3>
    <p className="node-details__role">{worker?.status ?? "Private cluster coordinator"}</p>
    {worker ? <dl>
      <div><dt>CPU threads</dt><dd>{worker.capability?.threads ?? "Unknown"}</dd></div>
      <div><dt>Memory estimate</dt><dd>{worker.capability?.memoryGiB ? `${worker.capability.memoryGiB} GiB` : "Unknown"}</dd></div>
      <div><dt>WebAssembly</dt><dd>{worker.capability ? worker.capability.wasm ? "Available" : "Unavailable" : "Unknown"}</dd></div>
      <div><dt>WebGPU adapter</dt><dd>{worker.capability?.webgpu ?? "Unknown"}</dd></div>
      <div><dt>GPU sharing</dt><dd>{worker.gpuStatus === "ready" ? "1 slot ready" : worker.gpuStatus === "checking" ? "Benchmarking" : worker.gpuStatus === "unavailable" ? "CPU fallback" : "Off"}</dd></div>
      <div><dt>Gateway RTT</dt><dd>{worker.rttMs === null ? "—" : `${worker.rttMs} ms`}</dd></div>
      <div><dt>Busy / total slots</dt><dd>{worker.busy} / {worker.slots}</dd></div>
      <div><dt>Opted-in limit</dt><dd>{worker.slotLimit || "—"}</dd></div>
      <div><dt>Assignments</dt><dd>{worker.assignments.join(", ") || "—"}</dd></div>
      <div><dt>Accepted / invalid</dt><dd>{worker.health.accepted} / {worker.health.invalid}</dd></div>
      {worker.health.blockedUntil > Date.now() && <div><dt>Paused until</dt><dd>{new Date(worker.health.blockedUntil).toLocaleTimeString()}</dd></div>}
    </dl> : <p className="node-details__hint">Select a connected node to inspect capacity, latency, and assignments.</p>}
  </div>;
}

export function DevicePanel({ workers, selected, onSelect, onRevoke }: {
  workers: LiveWorker[]; selected?: LiveWorker; onSelect: (id: string) => void; onRevoke: (worker: LiveWorker) => void;
}) {
  const [search, setSearch] = useState("");
  const [online, setOnline] = useState(false);
  const rows = workers.filter((worker) => (!online || worker.slots > 0) && `${worker.name} ${worker.status}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="console-device-grid">
    <section className="workspace-surface" aria-label="Admitted browsers">
      <div className="deck-bar"><h2>Admitted browsers</h2><span className="workspace-mode">{workers.length} total</span></div>
      <div className="console-filter">
        <label className="workspace-search"><WorkspaceIcon name="search" size={16} /><input type="search" aria-label="Search devices" placeholder="Search devices" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <button className="workspace-button" aria-pressed={online} onClick={() => setOnline(!online)}>Sharing only</button>
      </div>
      {rows.length ? <ul className="console-device-list">
        {rows.map((worker) => <li key={worker.id}>
          <button className="console-device-row" type="button" aria-pressed={selected?.id === worker.id} onClick={() => onSelect(worker.id)}>
            <span className="workspace-device-icon"><WorkspaceIcon name={worker.capability?.kind === "mobile" ? "phone" : "browser"} /></span>
            <span><strong>{worker.name}</strong><small><i data-online={Boolean(worker.slots)} />{worker.status}</small></span>
            <span className="console-device-capacity">{worker.slots} slots{worker.rttMs !== null && <small>{worker.rttMs} ms RTT</small>}</span>
          </button>
          <ActionMenu label={`Actions for ${worker.name}`}><ActionItem className="console-menu-item" onSelect={() => onSelect(worker.id)}>Inspect device</ActionItem>
            <ActionItem className="console-menu-item" data-danger onSelect={() => onRevoke(worker)}><WorkspaceIcon name="unlink" size={16} /> Revoke access</ActionItem></ActionMenu>
        </li>)}
      </ul> : <p className="render-empty">{workers.length ? "No devices match these filters." : "Create an invite to admit a browser."}</p>}
    </section>
    {selected && <section className="workspace-surface" aria-label="Selected device"><div className="deck-bar"><h2>Device details</h2></div><WorkerDetails worker={selected} /></section>}
  </div>;
}
