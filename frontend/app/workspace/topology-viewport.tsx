"use client";

import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { WorkspaceIcon } from "./icons";
import { IconAction } from "./controls";
import { layoutTopology, routePath, statusLabel, type TopologyEvent, type TopologyLayout, type TopologyNode, type TopologyHandoff } from "./topology-model";

type Packet = Extract<TopologyEvent, { kind: "dispatch" | "return" }> & { id: string };
type Props = {
  workers: TopologyNode[];
  selected: string;
  onSelect: (id: string) => void;
  reveal: number;
  run: number;
  paused: boolean;
  events: TopologyEvent[];
  coordinator?: string;
  empty?: string;
  handoff?: TopologyHandoff;
};

function usePackets(events: TopologyEvent[], run: number, paused: boolean) {
  const cursor = useRef({ run, count: events.length, sequence: events.at(-1)?.sequence ?? 0 });
  const [packets, setPackets] = useState<Packet[]>([]);
  useEffect(() => {
    const start = cursor.current.run === run ? cursor.current.count : 0;
    const sequence = events.at(-1)?.sequence;
    const incoming = sequence === undefined ? events.slice(start) : events.filter((event) => (event.sequence ?? 0) > cursor.current.sequence);
    cursor.current = { run, count: events.length, sequence: sequence ?? 0 };
    if (paused || !run || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const batch = incoming.flatMap((event, index) => event.kind === "dispatch" || event.kind === "return"
      ? [{ ...event, id: `${run}-${event.sequence ?? start + index}` }] : []);
    if (batch.length) setPackets((current) => [...current, ...batch].slice(-14));
  }, [events, paused, run]);

  useEffect(() => {
    if (!packets.length) return;
    const timer = window.setTimeout(() => setPackets([]), 1150);
    return () => window.clearTimeout(timer);
  }, [packets]);
  return paused || !run ? [] : packets.filter(({ id }) => id.startsWith(`${run}-`));
}

function useVisibleWorkers(workers: TopologyNode[]) {
  const previous = useRef(workers);
  const [departures, setDepartures] = useState<TopologyNode[]>([]);
  const removal = useRef(0);
  useLayoutEffect(() => {
    const dead = previous.current.filter((worker) => !workers.some(({ id }) => id === worker.id));
    previous.current = workers;
    if (!dead.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setDepartures((old) => [...old.filter((worker) => !workers.some(({ id }) => id === worker.id)), ...dead]);
    window.clearTimeout(removal.current);
    removal.current = window.setTimeout(() => setDepartures([]), 200);
  }, [workers]);
  useEffect(() => () => window.clearTimeout(removal.current), []);
  return departures.filter((worker) => !workers.some(({ id }) => id === worker.id));
}

export function TopologyViewport({ workers, selected, onSelect, reveal, run, paused, events, coordinator = "Local browser", empty, handoff }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    function sync() { setFullscreen(document.fullscreenElement === stage.current); }
    function escape(event: globalThis.KeyboardEvent) { if (event.key === "Escape" && !document.fullscreenElement) setExpanded(false); }
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("keydown", escape); };
  }, []);
  const viewport = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLOutputElement>(null);
  const behavior = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const [size, setSize] = useState({ width: 800, height: 384 });
  const membership = workers.map(({ id }) => id).join(",");
  const layout = useMemo(() => layoutTopology(membership ? membership.split(",") : [], size.width, size.height), [membership, size]);
  const previousLayout = useRef(layout);
  const leavingPoints = useRef(layout.points);
  const packets = usePackets(events, run, paused);
  const departures = useVisibleWorkers(workers);
  const compact = workers.length > 8;
  const handoffState = handoff?.accepted ? "accepted" : handoff?.to ? "rerouted" : "interrupted";
  function handoffRole(id: string) {
    if (id === handoff?.toId) return "replacement";
    if (id === handoff?.fromId) return "source";
  }

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width && height) setSize((old) => old.width === width && old.height === height ? old : { width, height });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = viewport.current;
    const plane = world.current;
    if (!element || !plane) return;
    const camera = zoom<HTMLDivElement, unknown>()
      .scaleExtent([.19, 3])
      .filter((event) => {
        if (event.type === "wheel") return event.ctrlKey || event.metaKey;
        return !event.button && !event.target.closest("button");
      })
      .on("start", (event) => { if (event.sourceEvent?.type === "mousedown") element.dataset.panning = ""; })
      .on("end", () => { delete element.dataset.panning; })
      .on("zoom", ({ transform }) => {
        plane.style.transform = `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.k})`;
        element.dataset.distant = transform.k < .64 ? "true" : "false";
        if (readout.current) readout.current.value = `${Math.round(transform.k * 100)}%`;
      });
    const surface = select<HTMLDivElement, unknown>(element);
    surface.call(camera).on("dblclick.zoom", null);
    behavior.current = camera;
    return () => { surface.on(".zoom", null); behavior.current = null; };
  }, []);

  function fit(current: TopologyLayout) {
    if (!viewport.current || !behavior.current) return;
    const scale = Math.max(.19, current.overview);
    const x = current.width / 2 - current.host.x * scale;
    const y = current.height * .49 - current.host.y * scale;
    select<HTMLDivElement, unknown>(viewport.current).call(behavior.current.transform, zoomIdentity.translate(x, y).scale(scale));
  }

  useLayoutEffect(() => {
    const before = previousLayout.current;
    if ([...layout.points.keys()].some((id) => !before.points.has(id)) || [...before.points.keys()].some((id) => !layout.points.has(id))) {
      leavingPoints.current = before.points;
    }
    previousLayout.current = layout;
    if (before.width !== layout.width || before.height !== layout.height || before.overview !== layout.overview) fit(layout);
  }, [layout]);

  useLayoutEffect(() => {
    if (!reveal || !behavior.current || !viewport.current) return;
    const point = selected === "host" ? layout.host : layout.points.get(selected);
    if (point) {
      const scale = 1;
      select<HTMLDivElement, unknown>(viewport.current).call(
        behavior.current.transform, zoomIdentity.translate(size.width / 2 - point.x, size.height * .46 - point.y).scale(scale),
      );
    }
    // Reveal is an explicit roster action. State changes and ordinary clicks preserve the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  function scale(by: number) {
    if (viewport.current && behavior.current) select<HTMLDivElement, unknown>(viewport.current).call(behavior.current.scaleBy, by);
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || !behavior.current) return;
    const direction: Record<string, [number, number]> = { ArrowUp: [0, 48], ArrowDown: [0, -48], ArrowLeft: [48, 0], ArrowRight: [-48, 0] };
    if (event.key in direction) {
      event.preventDefault();
      select<HTMLDivElement, unknown>(event.currentTarget).call(behavior.current.translateBy, ...direction[event.key]);
    } else if (["+", "=", "-", "0"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "0") fit(layout);
      else scale(event.key === "-" ? .8 : 1.25);
    }
  }

  return (
    <div ref={stage} className="topology-stage" data-expanded={expanded || undefined} data-handoff={handoff ? handoffState : undefined}>
      <div className="topology-window-actions">
        <IconAction label={expanded ? "Restore topology size" : "Expand topology"} icon={expanded ? "collapse" : "expand"}
          aria-pressed={expanded} onClick={() => setExpanded((value) => !value)} />
        <IconAction label={fullscreen ? "Exit fullscreen" : "Fullscreen topology"}
          icon={fullscreen ? "collapse" : "browser"} onClick={() => {
            if (fullscreen) void document.exitFullscreen().catch(() => {});
            else if (stage.current?.requestFullscreen) void stage.current.requestFullscreen().catch(() => setExpanded(true));
            else setExpanded(true);
          }} />
      </div>
      <div ref={viewport} className="network-field" data-dense={compact || undefined} data-distant={layout.overview < .64}
        tabIndex={0} role="region" aria-label="Interactive network map" aria-describedby="topology-navigation-help" onKeyDown={keyboard}>
        <div className="topology-world" ref={world} style={{ width: size.width, height: size.height }}>
          <svg className="network-field__lines" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
            {[...workers, ...departures].map((worker) => {
              const point = layout.points.get(worker.id) ?? leavingPoints.current.get(worker.id);
              if (!point) return null;
              return <path key={worker.id} className="map-route" d={routePath(layout.host, point)}
                data-state={worker.status} data-picked={selected === worker.id || undefined} data-handoff-role={handoffRole(worker.id)}
                data-leaving={!layout.points.has(worker.id) || undefined}
                data-entry-route={!worker.preview ? worker.id : undefined} vectorEffect="non-scaling-stroke" />;
            })}
          </svg>
          {workers.filter(({ preview }) => !preview).map(({ id }) => <span key={id} className="map-arrival signal-sprite" data-entry-marker={id} aria-hidden="true" />)}
          {packets.map((packet) => {
            const point = layout.points.get(packet.worker);
            if (!point) return null;
            return <span key={packet.id} className="topology-packet signal-sprite" data-direction={packet.kind}
              data-retry={packet.kind === "dispatch" && packet.retry || undefined}
              style={{ offsetPath: `path("${routePath(layout.host, point)}")` }} aria-hidden="true" />;
          })}
          <button type="button" className="map-node map-node--host"
            style={{ left: layout.host.x, top: layout.host.y }} aria-pressed={selected === "host"}
            onClick={() => onSelect("host")}>
            <span className="map-node__anchor" data-network-origin>
              <span className="map-node__wake" data-signal-wake aria-hidden="true" />
              <img src="/swarm-mark.svg" width={35} height={35} alt="" />
            </span>
            <span className="map-node__text"><strong>{coordinator}</strong><small>Coordinator</small></span>
          </button>
          {[...workers, ...departures].map((worker) => {
            const point = layout.points.get(worker.id) ?? leavingPoints.current.get(worker.id);
            if (!point) return null;
            const leaving = !layout.points.has(worker.id);
            const picked = selected === worker.id;
            const role = handoffRole(worker.id);
            return <button type="button" key={worker.id} className="map-node" disabled={leaving}
              style={{ left: point.x, top: point.y }} aria-pressed={picked}
              aria-hidden={leaving || undefined} tabIndex={!compact || picked ? 0 : -1}
              aria-label={`${worker.name}, ${statusLabel[worker.status]}`} data-state={worker.status}
              data-leaving={leaving || undefined} data-handoff-role={role} onClick={() => onSelect(worker.id)}>
              <span className="map-node__anchor"><WorkspaceIcon name={worker.type} size={20} /></span>
              <span className="map-node__text"><strong>{worker.name}</strong>
                <small>{worker.tile === null ? statusLabel[worker.status]
                  : `${worker.status === "recovering" ? "Retry" : "Tile"} ${String(worker.tile + 1).padStart(2, "0")}`}</small>
                {role && handoff && <b className="map-handoff-label">{role === "source" ? "Lost" : handoff.accepted ? "Verified" : "Retrying"} {handoff.unit.toLowerCase()} {handoff.tile}</b>}</span>
            </button>;
          })}
        </div>
      </div>
      {handoff && <div className="map-handoff" aria-label="Work unit handoff" role="status">
        <div><WorkspaceIcon name={handoff.accepted ? "check" : "unlink"} size={16} /><strong>{handoff.unit} {handoff.tile}</strong>
          <span>{paused ? "Last received" : handoff.accepted ? "Result verified" : handoff.to ? "Rerouted" : "Awaiting reassignment"}</span></div>
        <div><span className="map-handoff__source">{handoff.from}</span><WorkspaceIcon name="chevron" size={13} />
          <span className="map-handoff__destination">{handoff.to ?? coordinator}</span></div>
      </div>}
      {empty && !workers.length && !handoff && <p className="topology-empty">{empty}</p>}
      <div className="topology-camera" role="group" aria-label="Map view">
        <button type="button" aria-label="Zoom out" onClick={() => scale(.8)}>−</button>
        <output ref={readout} aria-live="off">100%</output>
        <button type="button" aria-label="Zoom in" onClick={() => scale(1.25)}>+</button>
        <button type="button" className="topology-camera__fit" onClick={() => fit(layout)}>Fit</button>
      </div>
      <span className="topology-navigation-help" id="topology-navigation-help">Drag to pan · Ctrl or ⌘ + scroll to zoom · Arrow and +/− keys</span>
    </div>
  );
}
