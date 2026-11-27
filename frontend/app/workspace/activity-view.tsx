"use client";

import { useState } from "react";
import Link from "next/link";
import { WorkspaceIcon } from "./icons";
import { useRehearsal, type RehearsalEvent } from "./rehearsal";
import { RehearsalControls } from "./rehearsal-controls";

const icons = {
  started: "play",
  returned: "layers",
  recovered: "unlink",
  complete: "check",
  control: "activity",
} as const satisfies Record<RehearsalEvent["kind"], string>;

const tracks = [
  { kind: "returned", label: "Tile returns" },
  { kind: "recovered", label: "Recovery" },
] as const;
const filters = [
  { id: "all", label: "All events" },
  { id: "returned", label: "Tile returns" },
  { id: "recovered", label: "Recovery" },
] as const;

function RunTimeline({ events }: { events: RehearsalEvent[] }) {
  const seconds = Math.max(1, Math.ceil((events.at(-1)?.elapsed ?? 0) / 1000));
  return (
    <div className="journal-trace" aria-hidden="true">
      <p>Run timeline</p>
      <div className="journal-trace__axis"><span>0s</span><span>{seconds}s</span></div>
      {tracks.map(({ kind, label }) => (
        <div className="journal-trace__track" key={kind} data-kind={kind}>
          <span>{label}</span>
          <div>
            {events.filter((event) => event.kind === kind).map(({ elapsed }, index) => (
              <i key={index} style={{ left: `${elapsed / (seconds * 10)}%` }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ActivityView() {
  const { session } = useRehearsal();
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const visible = session.events.filter(({ kind, message }) => (filter === "all" || kind === filter)
    && message.toLowerCase().includes(query));

  return (
    <>
      <header className="workspace-heading">
        <div>
          <h1 data-workspace-title tabIndex={-1}>Activity</h1>
          <p>Trace dispatch, recovery, and completion in the active cluster.</p>
        </div>
        <RehearsalControls />
      </header>
      <section className="workspace-journal" aria-labelledby="journal-title">
        <div className="deck-bar"><h2 id="journal-title">Event log</h2>
          <span className="workspace-mode"><span /> Local rehearsal</span></div>
        {session.events.length > 0 && <RunTimeline events={session.events} />}
        <div className="journal-toolbar">
          <div className="journal-toolbar__filters" role="group" aria-label="Filter activity">
            {filters.map(({ id, label }) => <button key={id} type="button" aria-pressed={filter === id}
              onClick={() => setFilter(id)}>{label}</button>)}
          </div>
          <label className="workspace-search">
            <WorkspaceIcon name="search" size={16} />
            <input type="search" aria-label="Search events" placeholder="Search events" value={search}
              onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
        {visible.length > 0 ? (
          <ol className="journal-entries">
            {visible.map(({ elapsed, kind, message }) => (
              <li key={`${elapsed}-${message}`} data-kind={kind}>
                <time dateTime={`PT${(elapsed / 1000).toFixed(2)}S`}>+{(elapsed / 1000).toFixed(1)}s</time>
                <span className="journal-icon"><WorkspaceIcon name={icons[kind]} size={15} /></span>
                <span>{message}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="journal-empty">
            <div className="journal-empty__icon"><WorkspaceIcon name="activity" size={27} /></div>
            <div>
              <h3>{query || filter !== "all" ? "No matching events" : "The event log is clear."}</h3>
              <p>{query ? "Try a worker name, tile number, or event keyword." : filter === "recovered"
                ? "Disconnect Desktop during a rehearsal to see its recovery events." : "Run a rehearsal to record new events."}</p>
              {filter === "recovered" && !query && <Link className="workspace-text-link" href="/workspace">Inspect the network</Link>}
            </div>
          </div>
        )}
      </section>
    </>
  );
}
