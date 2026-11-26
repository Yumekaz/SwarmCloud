"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  chapterPreview, devices, disconnectDesktop, startSimulation, stepSimulation,
  type Chapter, type Simulation,
} from "./swarm-simulation";

const chapters = [
  {
    id: "join",
    name: "Join",
    title: "A link opens the network.",
    text: "Open an invite on an ordinary device and choose to contribute. The browser joins the swarm without installing a dedicated worker.",
  },
  {
    id: "split",
    name: "Split",
    title: "One job becomes nine.",
    text: "Here, an image is split into tiles that can be computed independently. The coordinator assigns queued tiles as workers become available.",
  },
  {
    id: "combine",
    name: "Combine",
    title: "The picture comes together.",
    text: "Each browser returns its tile. The coordinator puts it in the right place, so the image emerges as work finishes across the swarm.",
  },
  {
    id: "recover",
    name: "Recover",
    title: "A device leaves. The work continues.",
    text: "When a worker disconnects, its unfinished tile goes back in the queue. A remaining worker can pick it up while completed tiles stay in place.",
  },
] satisfies { id: Chapter; name: string; title: string; text: string }[];

function chapterReadLine(frame: HTMLElement | null) {
  const pinnedMobile = window.matchMedia("(max-width: 720px) and (min-height: 521px)").matches;
  return pinnedMobile
    ? Math.min(window.innerHeight * .82, (frame?.offsetHeight ?? 300) + 62)
    : window.innerHeight * .68;
}

export function SwarmLab() {
  const [chapter, setChapter] = useState<Chapter>("join");
  const [phone, setPhone] = useState(false);
  const [run, setRun] = useState<Simulation | null>(null);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const frame = useRef<HTMLElement>(null);
  const steps = useRef<HTMLOListElement>(null);
  const preview = run ?? chapterPreview(chapter, phone);
  const completed = preview.tiles.filter(({ state }) => state === "done").length;
  const moving = inView && pageVisible;
  const active = chapters.find((item) => item.id === chapter) ?? chapters[0];
  const joinChapter = !run && chapter === "join";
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
    const list = steps.current;
    if (!list) return;
    const entries = [...list.children];
    const scroll = () => {
      const anchor = chapterReadLine(frame.current);
      let index = 0;
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].getBoundingClientRect().top <= anchor) index = i;
      }
      setChapter(chapters[index].id);
    };
    let pending = 0;
    const queue = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        scroll();
      });
    };
    scroll();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(pending);
    };
  }, []);

  useEffect(() => {
    if (!running || !moving) return;
    const timer = window.setInterval(() => setRun((value) => value && stepSimulation(value)), 680);
    return () => clearInterval(timer);
  }, [running, moving]);

  function seek(index: number) {
    const step = steps.current?.children[index];
    if (!step) return;
    const readLine = chapterReadLine(frame.current);
    const compact = window.matchMedia("(max-width: 720px)").matches;
    const target = readLine - (compact ? 18 : 95);
    window.scrollTo({
      top: window.scrollY + step.getBoundingClientRect().top - target,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section className="swarm-lab story-wrap" id="swarm-lab" aria-labelledby="lab-title" tabIndex={-1}>
      <header className="lab-intro">
        <p className="story-label">Inside the swarm</p>
        <h2 className="story-title" id="lab-title">Follow the work.</h2>
        <p className="story-copy">Scroll through one image workload, or run the whole simulation yourself.</p>
      </header>

      <div className="story-rail">
        <figure className="lab-frame" ref={frame} data-moving={moving} data-chapter={chapter}
          data-running={running} aria-label="Interactive swarm simulation">
          <figcaption className="lab-frame__head">
            <div>
              <p className="lab-caption">Image workload</p>
              <p className="lab-frame__title">{run?.status === "complete" ? "Result assembled" : running ? "Workload running" : active.name}</p>
            </div>
            <span className="lab-tag"><i /> Simulation</span>
          </figcaption>

          <nav className="lab-sequence" aria-label="Simulation chapters">
            {chapters.map(({ id, name }, index) => (
              <button key={id} type="button" aria-current={chapter === id ? "step" : undefined}
                onClick={() => seek(index)}>{name}</button>
            ))}
          </nav>

          <div className="lab-diagram">
            <div className="lab-topology" aria-label="Illustrated worker network">
              <div className="lab-broker">
                <div className="lab-broker__ring"><img src="/swarm-mark.svg" alt="" width={37} height={37} /></div>
                <span>Coordinator</span>
              </div>
              <div className="lab-links" aria-hidden="true">
                {devices.map(({ id }, index) => {
                  const online = preview.online.includes(id);
                  const working = preview.tiles.some((tile) => tile.device === id && tile.state === "running");
                  return (
                    <div key={id} className="lab-wire" data-online={online} data-working={working}
                      style={{ "--wire-rise": index - 1 } as CSSProperties}>
                      <i /><b />
                    </div>
                  );
                })}
              </div>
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
            <p className="lab-status" aria-live={run || phone ? "polite" : "off"}>{preview.notice}</p>
            <div className="lab-actions">
              {joinChapter ? (
                <button type="button" className={phone ? "lab-button" : "lab-button lab-button--primary"}
                  aria-disabled={phone} onClick={() => setPhone(true)}>{phone ? "Phone joined" : "Join with phone"}</button>
              ) : null}
              {running ? (
                <button type="button" className="lab-button lab-button--primary"
                  aria-disabled={!preview.online.includes("desktop")}
                  onClick={() => setRun((value) => value && disconnectDesktop(value))}>Disconnect desktop</button>
              ) : (
                <button type="button" className={joinChapter && !phone ? "lab-button" : "lab-button lab-button--primary"}
                  onClick={() => setRun(startSimulation(chapter !== "join" || phone, chapter === "recover"))}>
                  {run ? "Run again" : chapter === "recover" ? "Run with a disconnect" : "Run workload"}
                </button>
              )}
              {run ? <button type="button" className="lab-button" onClick={() => setRun(null)}>Follow story</button> : null}
            </div>
          </div>
        </figure>

        <ol className="story-steps" ref={steps}>
          {chapters.map(({ id, name, title, text }, index) => (
            <li key={id} className="story-step" aria-current={chapter === id ? "step" : undefined}>
              <p className="story-label"><span>{String(index + 1).padStart(2, "0")}</span> {name}</p>
              <h3>{title}</h3>
              <p className="story-copy">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
