"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { NetworkLink } from "./arrival";
import { clamp, tileChapters, tileGeometry, tilePose, type Curve } from "./tile-choreography";

function line(context: CanvasRenderingContext2D, [a, b, c, d]: Curve, end = 1) {
  // Split the Bézier at the moving tile to keep the lit portion on its route.
  const between = (from: typeof a, to: typeof a) => ({
    x: from.x + (to.x - from.x) * end,
    y: from.y + (to.y - from.y) * end,
  });
  const ab = between(a, b);
  const bc = between(b, c);
  const cd = between(c, d);
  const left = between(ab, bc);
  const finish = between(left, between(bc, cd));
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.bezierCurveTo(ab.x, ab.y, left.x, left.y, finish.x, finish.y);
  context.stroke();
}

export function TileJourney() {
  const section = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [chapter, setChapter] = useState(0);
  const [reduced, setReduced] = useState(false);
  const selection = useRef(0);
  const repaint = useRef<(() => void) | null>(null);
  const step = tileChapters[chapter];

  useEffect(() => {
    const rail = section.current;
    const sticky = pin.current;
    const room = stage.current;
    const drawing = canvas.current;
    if (!rail || !sticky || !room || !drawing) return;
    const context = drawing.getContext("2d");

    const motion = window.matchMedia("(prefers-reduced-motion: reduce), (max-height: 510px)");
    let geometry = tileGeometry(1, 1);
    let dpr = 1;
    let top = 0;
    let distance = 1;
    let frame = 0;
    let visible = false;
    let primary = "";
    let muted = "";
    let alert = "";
    let lastProgress = -1;
    let lastChapter = -1;

    function paint() {
      const progress = motion.matches ? tileChapters[selection.current].at : clamp((scrollY - top) / distance);
      if (progress === lastProgress) return;
      lastProgress = progress;
      const pose = tilePose(progress, geometry);
      if (pose.chapter !== lastChapter) {
        lastChapter = pose.chapter;
        setChapter(pose.chapter);
      }
      room?.style.setProperty("--board-x", `${pose.board.x}px`);
      room?.style.setProperty("--board-y", `${pose.board.y}px`);
      room?.style.setProperty("--board-scale", String(pose.zoom));
      room?.style.setProperty("--tile-x", `${pose.position.x}px`);
      room?.style.setProperty("--tile-y", `${pose.position.y}px`);
      room?.style.setProperty("--spread", `${pose.spread * 6}px`);
      room?.style.setProperty("--network", String(1 - pose.finish));
      room?.style.setProperty("--grid-strength", String(.22 + pose.spread * .78 - pose.finish * .22));
      if (room && room.dataset.assembled !== String(pose.assembled)) room.dataset.assembled = String(pose.assembled);
      if (room && room.dataset.offline !== String(pose.offline)) room.dataset.offline = String(pose.offline);

      if (!context) return;
      context.clearRect(0, 0, geometry.width, geometry.height);
      if (pose.chapter === 0 || pose.finish === 1) return;
      context.lineCap = "round";
      for (let i = 0; i < geometry.routes.length; i++) {
        if ((i === 1 && pose.chapter < 2) || (i === 2 && pose.chapter < 4)) continue;
        context.lineWidth = 1;
        context.globalAlpha = (i === 0 && pose.offline ? .54 : .42) * (1 - pose.finish);
        context.strokeStyle = i === 0 && pose.offline ? alert : muted;
        context.setLineDash([3, 6]);
        line(context, geometry.routes[i]);
        if (pose.traces[i] === 0) continue;
        context.setLineDash(i === 0 && pose.offline ? [3, 6] : []);
        context.lineWidth = 1.5;
        context.globalAlpha = (i === 0 && pose.offline ? .48 : .85) * (1 - pose.finish);
        context.strokeStyle = i === 0 && pose.offline ? alert : primary;
        line(context, geometry.routes[i], pose.traces[i]);
      }
      // The short dock links stay attached to their screens when the tile moves away.
      for (const index of [0, 1]) {
        if (index === 1 && pose.chapter < 3) continue;
        const offline = index === 0 && pose.offline;
        const dock = geometry.routes[index][3];
        const device = index === 0 ? geometry.desktop : geometry.laptop;
        context.beginPath();
        context.moveTo(dock.x, dock.y);
        context.lineTo(device.x, device.y);
        context.globalAlpha = .62 * (1 - pose.finish);
        context.lineWidth = 1;
        context.strokeStyle = offline ? alert : primary;
        context.setLineDash(offline ? [3, 5] : []);
        context.stroke();
      }
      context.globalAlpha = 1;
    }

    function measure() {
      if (!rail || !room || !sticky || !drawing) return;
      const rect = room.getBoundingClientRect();
      geometry = tileGeometry(rect.width, rect.height);
      top = rail.getBoundingClientRect().top + scrollY;
      distance = Math.max(1, rail.offsetHeight - sticky.offsetHeight);
      dpr = Math.min(devicePixelRatio || 1, 1.35, Math.sqrt(1_000_000 / (rect.width * rect.height)));
      const width = Math.round(rect.width * dpr);
      const height = Math.round(rect.height * dpr);
      if (drawing.width !== width) drawing.width = width;
      if (drawing.height !== height) drawing.height = height;
      context?.setTransform(dpr, 0, 0, dpr, 0, 0);
      const style = getComputedStyle(room);
      primary = style.getPropertyValue("--cyan").trim();
      muted = style.getPropertyValue("--film-route").trim();
      alert = style.getPropertyValue("--film-alert").trim();
      room.style.setProperty("--sheet", `${geometry.sheet}px`);
      lastProgress = -1;
      paint();
    }

    function queue() {
      if (!visible || motion.matches || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    }

    function syncMotion() {
      if (motion.matches && lastChapter >= 0) selection.current = lastChapter;
      setReduced(motion.matches);
      measure();
    }

    const bounds = new ResizeObserver(measure);
    bounds.observe(rail);
    bounds.observe(room);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      queue();
    });
    visibility.observe(rail);
    const art = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      room.dataset.artReady = "";
      art.disconnect();
    }, { rootMargin: "420px 0px" });
    art.observe(rail);
    const theme = new MutationObserver(measure);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    repaint.current = paint;
    syncMotion();
    window.addEventListener("scroll", queue, { passive: true });
    motion.addEventListener("change", syncMotion);
    return () => {
      repaint.current = null;
      cancelAnimationFrame(frame);
      bounds.disconnect();
      theme.disconnect();
      visibility.disconnect();
      art.disconnect();
      window.removeEventListener("scroll", queue);
      motion.removeEventListener("change", syncMotion);
    };
  }, []);

  function seek(index: number) {
    selection.current = index;
    if (reduced) { repaint.current?.(); return; }
    const rail = section.current;
    const sticky = pin.current;
    if (!rail || !sticky) return;
    window.scrollTo({
      top: scrollY + rail.getBoundingClientRect().top + (rail.offsetHeight - sticky.offsetHeight) * tileChapters[index].at,
      behavior: "instant",
    });
  }

  return (
    <section className="tile-film" ref={section} id="tile-journey" aria-label="The journey of tile 06" tabIndex={-1}>
      <div className="tile-film__pin story-wrap" ref={pin} data-chapter={step.label.toLowerCase()}>
        <header className="tile-film__head">
          <p className="story-label">The journey of tile 06</p>
          <span className="lab-tag"><i /> Simulation</span>
        </header>
        <div className="tile-film__scene" data-signal-scope>
          <div className="tile-film__caption">
            <p className="tile-film__chapter">{step.label}</p>
            <h2>{step.title}</h2>
            <p>{step.description}</p>
            {chapter === 5 && <NetworkLink className="story-link" href="/workspace">Run it in the workspace</NetworkLink>}
          </div>
          <div className="tile-film__stage" ref={stage} aria-hidden="true" data-assembled="false" data-offline="false">
            <canvas ref={canvas} className="tile-film__routes" />
            <div className="tile-film__sheet" data-signal-source>
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className={i === 5 ? "tile-film__cell tile-film__socket" : "tile-film__cell"}
                  style={{ "--col": i % 3 - 1, "--row": Math.floor(i / 3) - 1, backgroundPosition: `${i % 3 * 50}% ${Math.floor(i / 3) * 50}%` } as CSSProperties} />
              ))}
            </div>
            <div className="tile-film__actor"><span>06</span></div>
            <div className="tile-film__device tile-film__device--desktop">
              <div className="tile-film__screen" /><span>Desktop</span><small>{chapter >= 2 ? "Offline" : chapter === 1 ? "Processing" : "Ready"}</small>
            </div>
            <div className="tile-film__device tile-film__device--laptop">
              <div className="tile-film__screen" /><span>Laptop</span><small>{chapter === 3 ? "Taking over" : chapter >= 4 ? "Returned" : "Ready"}</small>
            </div>
          </div>
        </div>
        <nav aria-label="Tile journey chapters" className="tile-film__nav">
          {tileChapters.map(({ label }, index) => (
            <button key={label} type="button" aria-current={chapter === index ? "step" : undefined}
              onClick={() => seek(index)}>{label}</button>
          ))}
        </nav>
      </div>
    </section>
  );
}
