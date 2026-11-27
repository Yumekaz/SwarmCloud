"use client";

import Link from "next/link";
import { useState } from "react";
import { WorkspaceIcon } from "./icons";
import { devices } from "../swarm-simulation";
import { RehearsalControls } from "./rehearsal-controls";
import { tileNumber, useRehearsal } from "./rehearsal";
import { canRehearseRecovery, fractal, type RunScenario } from "./workspace-model";

const stateLabels = { queued: "Queued", running: "In progress", done: "Returned" };

export function WorkloadView() {
  const { cluster, session, simulation, done, running, manage } = useRehearsal();
  const { workers, scenario } = cluster.config;
  const [selected, setSelected] = useState<number | null>(null);
  const selection = selected === null ? null : simulation.tiles[selected];
  const workerName = (id: (typeof devices)[number]["id"] | undefined) =>
    devices.find((device) => device.id === id)?.name;
  return (
    <>
      <header className="workspace-heading">
        <div><h1 data-workspace-title tabIndex={-1}>Workloads</h1>
          <p>Configure a rehearsal, inspect its tile queue, and review the result.</p></div>
        <RehearsalControls />
      </header>
      <section className="workspace-surface run-config" aria-labelledby="run-config-title">
        <div className="deck-bar"><h2 id="run-config-title"><WorkspaceIcon name="sliders" size={17} /> Rehearsal configuration</h2>
          <Link href="/workspace/devices" className="workspace-text-link">Manage workers</Link></div>
        <div className="run-config__body">
          <dl>
            <div><dt>Workload</dt><dd>{fractal.name}</dd></div>
            <div><dt>Runtime model</dt><dd>{fractal.runtime}</dd></div>
            <div><dt>Partition</dt><dd>{fractal.tiles} image tiles</dd></div>
            <div><dt>Eligible workers</dt><dd>{workers.length}</dd></div>
          </dl>
          <label className="workspace-field">Scenario
            <select value={scenario} onChange={(event) => manage({ type: "scenario", scenario: event.target.value as RunScenario })}
              disabled={running} aria-describedby="scenario-help">
              <option value="standard">Standard dispatch</option>
              <option value="recovery" disabled={!canRehearseRecovery(workers)}>Automatic worker loss</option>
            </select>
          </label>
        </div>
        <p className="workspace-inline-note" id="scenario-help">{running ? "The configuration is locked during the current run."
          : !canRehearseRecovery(workers) ? "Automatic worker loss requires Desktop and at least one other included worker."
            : scenario === "recovery" ? "Desktop disconnects automatically during this rehearsal."
              : "Run with all included workers. You can disconnect Desktop manually from Network."}</p>
      </section>
      <div className="workload-deck">
        <section className="workload-output" aria-labelledby="assembly-title">
          <div className="deck-bar"><h2 id="assembly-title">Result preview</h2>
            <span className="workspace-mode"><span /> Local rehearsal</span></div>
          <div className="workload-output__stage">
            <div className="workspace-tiles" role="img" aria-label={done === fractal.tiles
              ? "Completed sample: a cyan fractal with branching spirals." : `Sample image assembly, ${done} of ${fractal.tiles} tiles returned`}
              data-complete={done === fractal.tiles ? "" : undefined}>
              {simulation.tiles.map((tile, index) => (
                <div key={index} data-state={session.run ? tile.state : "waiting"}
                  data-picked={selected === index ? "" : undefined}
                  style={{ backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%` }}>
                  <span>{tileNumber(index)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="workload-output__foot">
            <span>{selected !== null && selection
              ? <><strong>Tile {tileNumber(selected)}</strong> · {session.run ? stateLabels[selection.state] : "Waiting"}
                {selection.device ? ` · ${workerName(selection.device)}` : ""}
                {simulation.transferred.includes(selected) ? " · Reassigned" : ""}</>
              : <><strong>{done} / {fractal.tiles}</strong> tiles returned</>}
            </span>
            {done === fractal.tiles
              ? <a className="workspace-text-link workspace-download" href={fractal.image} download="swarmcloud-rehearsal-sample.webp">
                  <WorkspaceIcon name="download" size={16} />Download sample
                </a>
              : <Link href="/workspace" className="workspace-text-link">Inspect network</Link>}
          </div>
        </section>
        <section className="workload-register" aria-labelledby="register-title">
          <div className="deck-bar"><h2 id="register-title">Tile queue</h2></div>
          <table>
            <thead><tr><th scope="col">Tile</th><th scope="col">Worker</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {simulation.tiles.map((tile, index) => (
                <tr key={index} data-picked={selected === index ? "" : undefined}>
                  <th scope="row">
                    <button type="button" className="tile-select" aria-pressed={selected === index}
                      aria-label={`Inspect tile ${tileNumber(index)}`}
                      onClick={() => setSelected((value) => value === index ? null : index)}>
                      {tileNumber(index)}
                    </button>
                  </th>
                  <td>{workerName(tile.device) ?? "—"}</td>
                  <td><span data-state={tile.state} className="tile-status">
                    {session.run ? stateLabels[tile.state] : "Waiting"}
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      <div className="network-rehearsal-bar">
        <p role="status">{session.run?.notice ?? "The example image is split into nine tiles when the rehearsal starts."}</p>
        <Link href="/workspace/performance" className="workspace-text-link">View performance</Link>
      </div>
    </>
  );
}
