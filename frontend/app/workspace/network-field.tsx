"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { devices, type Device } from "../swarm-simulation";
import { WorkspaceIcon } from "./icons";
import { RehearsalControls } from "./rehearsal-controls";
import { tileNumber, useRehearsal } from "./rehearsal";

type Node = Device | "host";
const geometry = {
  host: { x: 50, y: 53 },
  laptop: { x: 22, y: 29, path: "M50 53C40 52 37 29 22 29" },
  desktop: { x: 78, y: 26, path: "M50 53C60 52 62 26 78 26" },
  phone: { x: 76, y: 76, path: "M50 53C61 55 62 76 76 76" },
};

export function NetworkField() {
  const [selected, setSelected] = useState<Node>("host");
  const { session, simulation, done, running, act } = useRehearsal();
  const device = devices.find(({ id }) => id === selected);
  const desktopOnline = simulation.online.includes("desktop");
  const active = simulation.tiles.findIndex((tile) => tile.device === selected && tile.state === "running");
  const returned = simulation.tiles.filter((tile) => tile.device === selected && tile.state === "done").length;
  const status = session.run?.status === "complete" ? "Complete" : session.paused ? "Paused" : running ? "Running" : "Ready";
  const label = (id: Device) => {
    if (simulation.retired.includes(id)) return "Disconnected";
    const tile = simulation.tiles.findIndex((entry) => entry.device === id && entry.state === "running");
    return tile >= 0 ? `Tile ${tileNumber(tile)}` : session.run ? "Available" : "Example worker";
  };

  return (
    <>
      <header className="workspace-heading">
        <div>
          <h1 data-workspace-title tabIndex={-1}>Network</h1>
          <p>Follow a workload across a swarm, one tile at a time.</p>
        </div>
        <RehearsalControls />
      </header>

      <div className="network-deck">
        <section className="network-map" aria-labelledby="topology-title">
          <div className="deck-bar">
            <h2 id="topology-title">Swarm topology</h2>
            <span className="workspace-mode"><span /> Local rehearsal</span>
          </div>
          <div className="network-field" data-running={running && !session.paused ? "" : undefined}>
            <div className="network-field__art" aria-hidden="true" />
            <svg className="network-field__lines" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
              {[14, 22, 32, 42].map((radius) => (
                <ellipse key={radius} cx="50" cy="53" rx={radius} ry={radius * .58}
                  className="map-contour" transform="rotate(-9 50 53)" vectorEffect="non-scaling-stroke" />
              ))}
              {devices.map(({ id }) => {
                const working = simulation.tiles.some((tile) => tile.device === id && tile.state === "running");
                const offline = simulation.retired.includes(id);
                return <g key={id} data-working={working ? "" : undefined} data-inactive={offline || !session.run ? "" : undefined}
                  data-retired={offline ? "" : undefined} data-picked={selected === id ? "" : undefined}>
                  <path d={geometry[id].path} className="map-route" data-entry-route={id} pathLength="1" vectorEffect="non-scaling-stroke" />
                  <path d={geometry[id].path} className="map-packet" pathLength="1" vectorEffect="non-scaling-stroke" />
                </g>;
              })}
            </svg>
            {devices.map(({ id }) => <span key={id} className="map-arrival" data-entry-marker={id} aria-hidden="true" />)}
            {(["host", ...devices.map(({ id }) => id)] as const).map((id) => {
              const name = id === "host" ? "Local browser" : devices.find((item) => item.id === id)?.name;
              return (
                <button key={id} type="button" className={`map-node map-node--${id}`}
                  style={{ "--node-x": `${geometry[id].x}%`, "--node-y": `${geometry[id].y}%` } as CSSProperties}
                  aria-pressed={selected === id} onClick={() => setSelected(id)}
                  data-retired={id !== "host" && simulation.retired.includes(id) ? "" : undefined}>
                  <span className="map-node__anchor" data-network-origin={id === "host" ? "" : undefined}>
                    {id === "host" && <span className="map-node__wake" data-signal-wake aria-hidden="true" />}
                    {id === "host"
                      ? <img src="/swarm-mark.svg" width={35} height={35} alt="" />
                      : <WorkspaceIcon name={id} size={20} />}
                  </span>
                  <span className="map-node__text">
                    <strong>{name}</strong>
                    <small>{id === "host" ? "Coordinator" : label(id)}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="network-map__foot">
            <div className="network-progress">
              <p><span>{done} / 9</span> tiles returned</p>
              <div aria-hidden="true">{simulation.tiles.map((tile, index) => <i key={index} data-state={tile.state} />)}</div>
            </div>
            <span className="network-broker"><i /> Broker offline</span>
          </div>
          <div className="network-rehearsal-bar network-map__controls">
            <p role="status">{session.run?.notice ?? "Run the nine-tile rehearsal in this tab."}</p>
            <div className="network-rehearsal-bar__actions">
              <button className="workspace-button workspace-button--quiet" type="button"
                aria-disabled={!running || !desktopOnline} onClick={() => act("disconnect")}>
                <WorkspaceIcon name="unlink" size={16} />{desktopOnline ? "Disconnect desktop" : "Desktop disconnected"}
              </button>
              <Link href="/workspace/workloads" className="workspace-text-link">View workload</Link>
            </div>
          </div>
        </section>

        <aside className="network-inspector" aria-labelledby="inspector-title">
          <div className="deck-bar"><h2 id="inspector-title">Node details</h2></div>
          <div className="node-details">
            <div className="node-details__mark">
              {device ? <WorkspaceIcon name={device.id} size={22} /> : <img src="/swarm-mark.svg" alt="" width={30} height={30} />}
            </div>
            <h3>{device?.name ?? "Local browser"}</h3>
            <p className="node-details__role">{device ? "Example worker" : "Rehearsal coordinator"}</p>
            <dl>
              {device ? <>
                <div><dt>Status</dt><dd>{label(device.id)}</dd></div>
                <div><dt>Current tile</dt><dd>{active >= 0 ? tileNumber(active) : "—"}</dd></div>
                <div><dt>Tiles returned</dt><dd>{returned}</dd></div>
              </> : <>
                <div><dt>Live workers</dt><dd>0</dd></div>
                <div><dt>Rehearsal workers</dt><dd>{simulation.online.length}</dd></div>
                <div><dt>Workload</dt><dd>{status}</dd></div>
              </>}
            </dl>
            <p className="node-details__hint">
              {device
                ? device.id === "desktop"
                  ? desktopOnline ? "Disconnect the example desktop during a run to see its unfinished tile rerouted."
                    : "Any unfinished tile goes back into the queue. Returned tiles stay in the result."
                  : "This worker returns tiles to the local coordinator."
                : "Select a worker to inspect it. During a run, you can disconnect the desktop to test recovery."}
            </p>
          </div>
        </aside>
      </div>

    </>
  );
}
