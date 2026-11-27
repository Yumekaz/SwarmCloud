"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { WorkspaceIcon } from "./icons";
import { RehearsalControls } from "./rehearsal-controls";
import { tileNumber, useRehearsal } from "./rehearsal";
import { fractal, rehearsalSource } from "./workspace-model";
import { maximumPreviewWorkers, statusLabel, topologyWorkers, type TopologyEvent } from "./topology-model";
import { TopologyViewport } from "./topology-viewport";

const rosterPageSize = 9;

export function NetworkField() {
  const [picked, setPicked] = useState("host");
  const [reveal, setReveal] = useState(0);
  const [previewCount, setPreviewCount] = useState(0);
  const [presence, setPresence] = useState<TopologyEvent | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const { session, simulation, done, running, act, cluster } = useRehearsal();
  const members = cluster.config.workers;
  const workers = useMemo(() => topologyWorkers(simulation, members, previewCount), [simulation, members, previewCount]);
  const available = workers.filter(({ preview, status }) => !preview && status !== "disconnected").length;
  const device = workers.find(({ id }) => id === picked);
  const selected = device?.id ?? "host";
  const desktopOnline = simulation.online.includes("desktop");
  const canDisconnect = running && desktopOnline && simulation.online.length > 1;
  const busy = simulation.tiles.filter(({ state }) => state === "running").length;
  const status = session.run?.status === "complete" ? "Complete" : session.paused ? "Paused" : running ? "Running" : "Ready";
  const lastTransfer = session.traffic.at(-1);
  const filtered = workers.filter((worker) => `${worker.name} ${worker.cpu} ${statusLabel[worker.status]}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pageCount = Math.max(1, Math.ceil(filtered.length / rosterPageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(currentPage * rosterPageSize, (currentPage + 1) * rosterPageSize);

  function setPreview(count: number) {
    setPreviewCount(count);
    setPage(0);
    if (count !== previewCount) setPresence({ kind: count > previewCount ? "join" : "leave", worker: `sample-${Math.max(count, previewCount)}` });
  }

  return (
    <>
      <header className="workspace-heading">
        <div>
          <h1 data-workspace-title tabIndex={-1}>Network</h1>
          <p>Monitor nodes and tile dispatch in {cluster.config.name}.</p>
        </div>
        <div className="topology-run-controls">
          <button className="workspace-button workspace-button--quiet" type="button"
            aria-disabled={!canDisconnect} onClick={() => { if (canDisconnect) act("disconnect"); }}>
            <WorkspaceIcon name="unlink" size={16} />Disconnect desktop
          </button>
          <RehearsalControls />
        </div>
      </header>

      <dl className="workspace-stat-strip network-stats">
        <div><dt>Live devices</dt><dd>{rehearsalSource.liveWorkers}<small>Broker offline</small></dd></div>
        <div><dt>Rehearsal workers</dt><dd>{available}<small>{busy} assigned</small></dd></div>
        <div><dt>Tiles returned</dt><dd>{done}<small>/ {fractal.tiles} tiles</small></dd></div>
        <div><dt>Run status</dt><dd className="workspace-stat-state">{status}<small>{fractal.name}</small></dd></div>
      </dl>
      <div className="network-deck">
        <section className="network-map" aria-labelledby="topology-title">
          <div className="deck-bar">
            <h2 id="topology-title"><WorkspaceIcon name="network" size={17} /> Swarm topology</h2>
            <span className="workspace-mode"><span /> Local rehearsal</span>
          </div>
          <div className="topology-toolbar">
            <label className="topology-preset">Map preview
              <select value={[0, 24, maximumPreviewWorkers].includes(previewCount) ? previewCount : "custom"}
                onChange={(event) => setPreview(Number(event.target.value))}>
                <option value="0">Cluster only</option>
                <option value="24">Add 24 sample workers</option>
                <option value={maximumPreviewWorkers}>Add {maximumPreviewWorkers} sample workers</option>
                {![0, 24, maximumPreviewWorkers].includes(previewCount) && <option value="custom" disabled>{previewCount} sample workers</option>}
              </select>
            </label>
            <div className="topology-membership" role="group" aria-label="Sample workers">
              <button type="button" aria-label="Remove sample worker" title="Remove sample worker" disabled={!previewCount} onClick={() => setPreview(previewCount - 1)}>−</button>
              <output aria-label="Mapped workers" aria-live="off">{workers.length} workers</output>
              <button type="button" aria-label="Add sample worker" title="Add sample worker" disabled={previewCount === maximumPreviewWorkers} onClick={() => setPreview(previewCount + 1)}>+</button>
            </div>
            {presence && <span className="topology-announcement" role="status">
              {presence.kind === "join" ? "Sample workers added." : "Sample workers removed."} {workers.length} workers on the map.
            </span>}
          </div>
          <TopologyViewport workers={workers} selected={selected} onSelect={setPicked} reveal={reveal}
            run={session.started} paused={session.paused} events={session.traffic} />
          <div className="topology-legend">
            <ul aria-label="Worker states">
              {(["idle", "computing", "recovering", "disconnected"] as const).map((state) =>
                <li key={state} data-state={state}><i aria-hidden="true" />{statusLabel[state]}</li>)}
            </ul>
            <span className="topology-legend__traffic"><i />Dispatch <i />Return</span>
          </div>
          <div className="network-map__foot">
            <div className="network-progress">
              <p><span>{done} / 9</span> tiles returned</p>
              <div aria-hidden="true">{simulation.tiles.map((tile, index) => <i key={index} data-state={tile.state} />)}</div>
            </div>
            <span className="network-broker"><i /> {session.paused ? "Dispatch paused"
              : lastTransfer?.kind === "return" ? `Tile ${tileNumber(lastTransfer.tile)} returned`
                : `${busy} active ${busy === 1 ? "route" : "routes"}`}</span>
          </div>
          <div className="network-rehearsal-bar network-map__controls">
            <p role="status">{session.run?.notice ?? (previewCount
              ? `${previewCount} topology-only sample workers. Rehearsal dispatch uses the cluster workers.` : "Run the nine-tile rehearsal in this tab.")}</p>
            <Link href="/workspace/workloads" className="workspace-text-link">View workload</Link>
          </div>
        </section>

        <aside className="network-inspector" aria-labelledby="inspector-title">
          <div className="deck-bar"><h2 id="inspector-title" tabIndex={-1}>Node details</h2></div>
          <div className="node-details">
            <div className="node-details__identity">
              <div className="node-details__mark">
                {device ? <WorkspaceIcon name={device.type} size={21} /> : <img src="/swarm-mark.svg" alt="" width={29} height={29} />}
              </div>
              <div>
                <h3>{device?.name ?? "Local browser"}</h3>
                <p className="node-details__role">{device?.preview ? "Topology sample" : device ? "Rehearsal worker" : "Rehearsal coordinator"}</p>
              </div>
            </div>
            <dl>
              {device ? <>
                <div><dt>Status</dt><dd data-state={device.status}>{statusLabel[device.status]}</dd></div>
                <div><dt>Sample CPU</dt><dd>{device.cpu} · {device.threads} threads</dd></div>
                <div><dt>Sample GPU</dt><dd>{device.accelerator}</dd></div>
                <div><dt>Sample RAM</dt><dd>{device.memoryGiB} GiB</dd></div>
                <div><dt>Sample RTT</dt><dd>{device.status === "disconnected" ? "Unavailable" : `${device.latencyMs} ms`}</dd></div>
                <div><dt>Runtime profile</dt><dd>{device.runtime.join(" · ")}</dd></div>
                <div><dt>Current tile</dt><dd>{device.tile === null ? "—" : tileNumber(device.tile)}</dd></div>
                <div><dt>Returned · recovered</dt><dd>{device.returned} · {device.retries}</dd></div>
              </> : <>
                <div><dt>Execution</dt><dd>Browser rehearsal</dd></div>
                <div><dt>Runtime model</dt><dd>CPU / WASM</dd></div>
                <div><dt>Eligible next run</dt><dd>{cluster.config.workers.length} workers</dd></div>
              </>}
            </dl>
            {!device && <p className="node-details__hint">Select a node or find a worker in the roster to inspect capabilities and assignments.</p>}
            <Link href="/workspace/devices" className="workspace-text-link">Manage device sharing</Link>
          </div>
        </aside>
      </div>

      <section className="workspace-surface network-roster" aria-labelledby="worker-roster">
        <div className="deck-bar"><h2 id="worker-roster">Worker roster</h2>
          <label className="workspace-search"><WorkspaceIcon name="search" size={16} />
            <input type="search" aria-label="Find a worker" placeholder="Find a worker" value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(0); }} /></label></div>
        <div className="network-roster__rows">
          {visible.map(({ id, name, cpu, type, status: state }) => (
            <button type="button" key={id} className="network-roster__worker" aria-pressed={selected === id}
              aria-controls="inspector-title" onClick={() => {
                setPicked(id);
                setReveal((value) => value + 1);
                document.getElementById("inspector-title")?.focus();
              }}>
              <span className="workspace-device-icon"><WorkspaceIcon name={type} size={17} /></span>
              <span><strong>{name}</strong><small>{cpu}</small></span>
              <span className="workspace-worker-state" data-state={state}>{statusLabel[state]}</span>
            </button>
          ))}
        </div>
        {!visible.length && <p className="workspace-inline-note">No workers match this search.</p>}
        {pageCount > 1 && <div className="topology-roster-pages">
          <button className="workspace-button" type="button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
          <span>Page {currentPage + 1} of {pageCount}</span>
          <button className="workspace-button" type="button" disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
        </div>}
      </section>
    </>
  );
}
