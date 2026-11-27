"use client";

import Link from "next/link";
import { WorkspaceIcon } from "./icons";
import { useRehearsal, type RehearsalEvent } from "./rehearsal";
import { RehearsalControls } from "./rehearsal-controls";
import { fractal, rehearsalWorkers } from "./workspace-model";

function ReturnChart({ returns, duration }: { returns: RehearsalEvent[]; duration: number }) {
  const maxTime = Math.max(1, Math.ceil(duration / 1000));
  const width = 600;
  const height = 180;
  const scale = height / fractal.tiles;
  const path = returns.reduce((line, event, index) => (
    `${line} H${event.elapsed / (maxTime * 1000) * width} V${height - (index + 1) * scale}`
  ), `M0 ${height}`) + ` H${duration / (maxTime * 1000) * width}`;
  return (
    <div className="return-chart" aria-hidden="true">
      <div className="return-chart__scale">{[9, 6, 3, 0].map((value) => <span key={value}>{value}</span>)}</div>
      <svg viewBox="0 0 600 180" preserveAspectRatio="none">
        <path className="return-chart__grid" vectorEffect="non-scaling-stroke" d="M0 .5H600M0 60H600M0 120H600M0 179.5H600" />
        {returns.length > 0 && <path vectorEffect="non-scaling-stroke" className="return-chart__line" d={path} />}
      </svg>
      <div className="return-chart__time"><span>0 s</span><span>{maxTime} s</span></div>
    </div>
  );
}

export function PerformanceView() {
  const { session, simulation } = useRehearsal();
  const events = session.events;
  const returns = events.filter(({ kind }) => kind === "returned");
  const duration = events.at(-1)?.elapsed ?? 0;
  const seconds = duration / 1000;
  return (
    <>
      <header className="workspace-heading">
        <div><h1 data-workspace-title tabIndex={-1}>Performance</h1>
          <p>Inspect timing and tile distribution from this browser’s rehearsal.</p></div>
        <RehearsalControls />
      </header>
      <dl className="workspace-stat-strip">
        <div><dt>Elapsed time</dt><dd>{session.run ? seconds.toFixed(1) : "—"}<small>{session.run ? "s to last event" : "No run"}</small></dd></div>
        <div><dt>Tiles returned</dt><dd>{returns.length}<small>/ {fractal.tiles} tiles</small></dd></div>
        <div><dt>Return rate</dt><dd>{seconds > 0 ? (returns.length / seconds).toFixed(2) : "—"}<small>tiles / s</small></dd></div>
        <div><dt>Tiles rerouted</dt><dd>{simulation.transferred.length}<small>since dispatch</small></dd></div>
      </dl>
      <div className="performance-deck">
        <section className="workspace-surface" aria-labelledby="returns-title">
          <div className="deck-bar"><h2 id="returns-title">Cumulative tile returns</h2>
            <span className="workspace-mode"><span /> Local rehearsal</span></div>
          {session.run && <ReturnChart returns={returns} duration={duration} />}
          <div className="workspace-inline-note">{session.run
            ? `${returns.length} of ${fractal.tiles} tiles returned over ${seconds.toFixed(1)} s. Elapsed time includes pauses.`
            : "Start a rehearsal to record its tile returns."}</div>
        </section>
        <section className="workspace-surface" aria-labelledby="contribution-title">
          <div className="deck-bar"><h2 id="contribution-title">Worker contributions</h2></div>
          <ul className="worker-share">
            {rehearsalWorkers.map(({ id, name }) => {
              const count = returns.filter(({ worker }) => worker === id).length;
              return <li key={id}>
                <span className="workspace-device-icon"><WorkspaceIcon name={id} size={17} /></span>
                <div><strong>{name}</strong><div className="worker-share__bar" aria-hidden="true"><i style={{ width: `${count / fractal.tiles * 100}%` }} /></div></div>
                <span>{count}</span>
              </li>;
            })}
          </ul>
        </section>
      </div>
      <div className="network-rehearsal-bar">
        <p>These timings measure the rehearsal’s scripted events in this tab.</p>
        <Link href="/workspace/activity" className="workspace-text-link">View event log</Link>
      </div>
    </>
  );
}
