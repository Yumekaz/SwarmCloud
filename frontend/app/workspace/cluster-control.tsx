"use client";

import { useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { WorkspaceIcon } from "./icons";
import { useRehearsal } from "./rehearsal";

export function ClusterControl() {
  const path = usePathname();
  const { cluster, clusters, running, manage } = useRehearsal();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"rename" | "create">("rename");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  if (path === "/workspace/playground" || path === "/workspace/live" || path.startsWith("/workspace/live/")) return null;

  function changeMode(next: typeof mode) {
    setMode(next);
    setName(next === "rename" ? cluster.config.name : "");
    setProblem("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) return setProblem("Enter a cluster name.");
    if (clusters.some(({ id, config }) => (mode === "create" || id !== cluster.id)
      && config.name.toLowerCase() === cleaned.toLowerCase())) return setProblem("A cluster already uses that name.");
    if (mode === "create") {
      if (running) return;
      manage({ type: "create", id: crypto.randomUUID(), name: cleaned });
    } else {
      manage({ type: "rename", name: cleaned });
    }
    dialog.current?.close();
  }

  return (
    <>
      <button type="button" className="cluster-trigger" aria-haspopup="dialog" onClick={() => {
        changeMode("rename");
        dialog.current?.showModal();
      }}>
        <span className="cluster-trigger__icon"><WorkspaceIcon name="network" size={16} /></span>
        <span className="cluster-trigger__copy"><strong>{cluster.config.name}</strong><small>Local session</small></span>
        <WorkspaceIcon name="chevrons" size={14} />
      </button>
      <dialog ref={dialog} className="workspace-dialog" aria-labelledby="cluster-dialog-title">
        <div className="deck-bar">
          <h2 id="cluster-dialog-title">Manage clusters</h2>
          <button className="workspace-icon-button" aria-label="Close cluster settings" type="button" onClick={() => dialog.current?.close()}>
            <WorkspaceIcon name="close" size={18} />
          </button>
        </div>
        <div className="workspace-dialog__body">
          <p>Clusters and their results stay in this tab until you exit or refresh. Live joining requires a connection to the broker.</p>
          <label className="workspace-field">Active cluster
            <select value={cluster.id} disabled={running} onChange={(event) => {
              const id = event.target.value;
              manage({ type: "select", id });
              setName(clusters.find((item) => item.id === id)?.config.name ?? "");
              setMode("rename");
              setProblem("");
            }}>
              {clusters.map(({ id, config }) => <option key={id} value={id}>{config.name}</option>)}
            </select>
          </label>
          {running && <p>Finish or reset the current rehearsal to switch clusters.</p>}
          <form onSubmit={submit}>
            <label className="workspace-field">{mode === "create" ? "New cluster name" : "Cluster name"}
              <input value={name} onChange={(event) => { setName(event.target.value); setProblem(""); }}
                required maxLength={36} aria-invalid={Boolean(problem)} aria-describedby={problem ? "cluster-name-error" : undefined} />
            </label>
            {problem && <p id="cluster-name-error" role="alert">{problem}</p>}
            <div className="cluster-dialog__actions">
              <button className="workspace-button workspace-button--primary" type="submit">{mode === "create" ? "Create cluster" : "Save name"}</button>
              <button className="workspace-button" type="button" disabled={mode === "rename" && running}
                onClick={() => changeMode(mode === "rename" ? "create" : "rename")}>
                {mode === "rename" ? "New cluster" : "Cancel creation"}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}

export function ConnectionStatus() {
  const path = usePathname();
  if (path === "/workspace/playground") return <span className="live-tag">Playground</span>;
  if (path === "/workspace/live" || path.startsWith("/workspace/live/")) return <span className="live-tag">Live mode</span>;
  return <span className="workspace-connection"><i />Rehearsal</span>;
}
