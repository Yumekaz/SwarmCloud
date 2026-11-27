"use client";

import Link from "next/link";
import { useState } from "react";
import { devices } from "../swarm-simulation";
import { RehearsalControls } from "./rehearsal-controls";
import { tileNumber, useRehearsal } from "./rehearsal";

const stateLabels = { queued: "Queued", running: "In progress", done: "Returned" };

export function WorkloadView() {
  const { session, simulation, done } = useRehearsal();
  const [selected, setSelected] = useState<number | null>(null);
  const selection = selected === null ? null : simulation.tiles[selected];
  const workerName = (id: (typeof devices)[number]["id"] | undefined) =>
    devices.find((device) => device.id === id)?.name;
  return (
    <>
      <header className="workspace-heading">
        <div><h1 data-workspace-title tabIndex={-1}>Workloads</h1>
          <p>See how returned tiles assemble into one result.</p></div>
        <RehearsalControls />
      </header>
      <div className="workload-deck">
        <section className="workload-output" aria-labelledby="assembly-title">
          <div className="deck-bar"><h2 id="assembly-title">Image tile assembly</h2>
            <span className="workspace-mode"><span /> Local rehearsal</span></div>
          <div className="workload-output__stage">
            <div className="workspace-tiles" aria-hidden="true" data-complete={done === 9 ? "" : undefined}>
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
              : <><strong>{done} / 9</strong> tiles returned</>}
            </span>
            <Link href="/workspace" className="workspace-text-link">Inspect network</Link>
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
        <Link href="/workspace/activity" className="workspace-text-link">See activity</Link>
      </div>
    </>
  );
}
