"use client";

import { useEffect, useRef, useState } from "react";
import { NetworkLink } from "./arrival";
import { TopologyLinks } from "./topology-links";
import {
  devices, disconnectDesktop, readySimulation, startSimulation, stepSimulation,
  type Simulation,
} from "./swarm-simulation";

export function SwarmLab() {
  const [phone, setPhone] = useState(false);
  const [run, setRun] = useState<Simulation | null>(null);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const frame = useRef<HTMLElement>(null);
  const primaryAction = useRef<HTMLButtonElement>(null);
  const preview = run ?? readySimulation(phone);
  const completed = preview.tiles.filter(({ state }) => state === "done").length;
  const moving = inView && pageVisible;
  const running = run?.status === "running";

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(element);
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!running || !moving) return;
    const timer = window.setInterval(() => setRun((value) => value && stepSimulation(value)), 680);
    return () => clearInterval(timer);
  }, [running, moving]);

  return (
    <section className="swarm-lab story-wrap" id="swarm-lab" aria-labelledby="lab-title" tabIndex={-1}>
      <header className="lab-intro">
        <p className="story-label">Swarm simulator</p>
        <h2 className="story-title" id="lab-title">Run it yourself.</h2>
        <div className="lab-intro__summary">
          <p className="story-copy">Add a phone, run the workload, or disconnect a worker and watch the others finish the image.</p>
          <NetworkLink className="story-link" href="/workspace">Explore the workspace</NetworkLink>
        </div>
      </header>

      <figure className="lab-frame" ref={frame} data-moving={moving}
        data-running={running} aria-label="Interactive swarm simulation">
        <figcaption className="lab-frame__head">
          <div>
            <p className="lab-caption">Image workload</p>
            <p className="lab-frame__title">{run?.status === "complete" ? "Result assembled" : running ? "Workload running" : "Ready to run"}</p>
          </div>
          <span className="lab-tag"><i /> Simulation</span>
        </figcaption>

        <div className="lab-diagram">
          <div className="lab-topology" aria-label="Illustrated worker network">
            <div className="lab-broker">
              <div className="lab-broker__ring"><img src="/swarm-mark.svg" alt="" width={37} height={37} /></div>
              <span>Coordinator</span>
            </div>
            <TopologyLinks simulation={preview} moving={moving} />
            <ul className="lab-workers">
              {devices.map(({ id, name }) => {
                const index = preview.tiles.findIndex((tile) => tile.device === id && tile.state === "running");
                const online = preview.online.includes(id);
                const status = index >= 0 ? `Tile ${String(index + 1).padStart(2, "0")}`
                  : online ? "Ready" : preview.retired.includes(id) ? "Offline" : "Waiting";
                return <li key={id} data-online={online} data-working={index >= 0}>
                  <span className="lab-worker__dot" /><span>{name}</span><small>{status}</small>
                </li>;
              })}
            </ul>
          </div>

          <div className="lab-output">
            <p className="lab-caption">Tile assembly</p>
            <div className="lab-tiles" aria-hidden="true">
              {preview.tiles.map((tile, index) => (
                <span key={index} data-state={tile.state} data-moved={preview.transferred.includes(index)}
                  style={{ backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%` }}>
                  {String(index + 1).padStart(2, "0")}
                </span>
              ))}
            </div>
            <p className="lab-count">{completed}<span> / 9 tiles returned</span></p>
          </div>
        </div>

        <div className="lab-frame__footer">
          <p className="lab-status" role="status">{preview.notice}</p>
          <div className="lab-actions">
            <button ref={primaryAction} type="button" className="lab-button lab-button--primary"
              aria-disabled={running && !preview.online.includes("desktop")}
              onClick={() => {
                if (running) setRun((value) => value && disconnectDesktop(value));
                else setRun(startSimulation(phone, false));
              }}>{running ? "Disconnect desktop" : run ? "Run again" : "Run workload"}</button>
            {!run && (
              <>
                <button type="button" className="lab-button" aria-disabled={phone}
                  onClick={() => setPhone(true)}>{phone ? "Phone joined" : "Join with phone"}</button>
                <button type="button" className="lab-button" onClick={() => {
                  setRun(startSimulation(phone, true));
                  primaryAction.current?.focus();
                }}>Run with a disconnect</button>
              </>
            )}
            {run && <button type="button" className="lab-button" onClick={() => {
              setRun(null);
              primaryAction.current?.focus();
            }}>Reset simulation</button>}
          </div>
        </div>
      </figure>
    </section>
  );
}
