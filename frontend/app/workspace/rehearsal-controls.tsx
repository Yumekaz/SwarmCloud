"use client";

import { useRef } from "react";
import { WorkspaceIcon } from "./icons";
import { useRehearsal } from "./rehearsal";

export function RehearsalControls() {
  const { session, running, act } = useRehearsal();
  const primary = useRef<HTMLButtonElement>(null);
  const label = running
    ? session.paused ? "Resume rehearsal" : "Pause rehearsal"
    : session.run ? "Run again" : "Run rehearsal";

  return (
    <div className="workspace-actions">
      <button ref={primary} type="button" className="workspace-button workspace-button--primary"
        onClick={() => act(running ? "toggle-pause" : "start")}>
        <WorkspaceIcon name={running && !session.paused ? "pause" : "play"} size={16} />{label}
      </button>
      {session.run && (
        <button className="workspace-button workspace-button--quiet" type="button"
          onClick={() => { act("reset"); primary.current?.focus(); }}>
          <WorkspaceIcon name="reset" size={16} /> Reset
        </button>
      )}
    </div>
  );
}
