"use client";

import Link from "next/link";
import { WorkspaceIcon } from "./icons";
import { useRehearsal } from "./rehearsal";
import { rehearsalSource, rehearsalWorkers } from "./workspace-model";

export function DeviceView() {
  const { cluster, simulation, running, manage } = useRehearsal();
  const enabled = cluster.config.workers;
  return (
    <>
      <header className="workspace-heading">
        <div><h1 data-workspace-title tabIndex={-1}>Devices</h1>
          <p>Inspect example capability profiles and choose which workers can take tiles.</p></div>
      </header>
      <section className="workspace-surface device-surface" aria-labelledby="example-workers">
        <div className="deck-bar">
          <h2 id="example-workers"><WorkspaceIcon name="devices" size={17} /> Example workers</h2>
          <span className="workspace-mode"><span /> Sample capabilities</span>
        </div>
        <ul className="device-list">
          {rehearsalWorkers.map((worker) => {
            const sharing = enabled.includes(worker.id);
            const offline = simulation.retired.includes(worker.id);
            const disabled = running || (sharing && enabled.length === 1);
            return (
              <li className="device-row" key={worker.id}>
                <div className="device-row__name">
                  <span className="workspace-device-icon"><WorkspaceIcon name={worker.id} size={19} /></span>
                  <div><h3>{worker.name}</h3><p>{worker.cpu}</p></div>
                </div>
                <div className="device-row__spec"><span>{worker.threads} threads · {worker.memoryGiB} GiB</span>
                  <small>{worker.accelerator}</small></div>
                <ul className="device-runtime" aria-label={`${worker.name} example runtimes`}>
                  {worker.runtime.map((runtime) => <li key={runtime}>{runtime}</li>)}
                </ul>
                <label className="sharing-toggle">
                  <input type="checkbox" checked={sharing} disabled={disabled} aria-label={`Include ${worker.name} in rehearsals`}
                    onChange={() => manage({ type: "worker", worker: worker.id })} />
                  <span aria-hidden="true" className="sharing-toggle__mark" />
                  <span>{sharing ? "Included" : "Excluded"}</span>
                </label>
                {offline && <small className="device-row__note">Disconnected in the last run</small>}
              </li>
            );
          })}
        </ul>
        <div className="workspace-inline-note">{running ? "Sharing settings are locked during the current run."
          : `${enabled.length} of ${rehearsalWorkers.length} workers enabled for the next run. Keep at least one worker included.`}</div>
      </section>
      <section className="workspace-surface device-connection" aria-labelledby="live-devices">
        <div className="deck-bar"><h2 id="live-devices">Connected devices</h2>
          <span className="workspace-connection"><i />{rehearsalSource.liveWorkers} live</span></div>
        <div className="workspace-empty">
          <span className="workspace-device-icon"><WorkspaceIcon name="unlink" size={20} /></span>
          <div><h3>Manage real browsers in Live</h3><p>Admit browsers, check their sharing limits, and manage access from the live workspace.</p>
            <Link href="/workspace/live/devices" className="workspace-text-link">Open live devices</Link></div>
        </div>
      </section>
    </>
  );
}
