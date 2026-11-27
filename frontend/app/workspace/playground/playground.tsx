"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { defaultVoxelSeed, voxelEdge, type WorldSpec } from "../../../../shared/voxel-world.mjs";
import { liveApi, LiveError, type LiveCluster, type LiveSnapshot } from "../../live-client";
import type { Atmosphere, FrameInput, FrameOutput, FrameTiming, InWorld, Quality } from "../../craft-world/wire";
import { WorkspaceIcon } from "../icons";
import { TerrainBenchmark } from "./terrain-benchmark";
import { Observatory } from "./observatory";
import { createTerrainSession, emptyTerrainStats } from "./terrain-session";
import { createTerrainFeed, type Mode } from "./terrain-client";

export const terrainNames = { basin: "Aster Basin", rift: "Copper Rift" } as const;
const paths = { local: "Local", swarm: "Swarm", adaptive: "Adaptive" } as const;
const workloads = [
  { kind: "ray-trace", name: "Path tracing", icon: "cube", label: "Render 3D scenes with reflections and soft shadows.", appearance: "ray" },
  { kind: "mandelbrot", name: "Fractals", icon: "layers", label: "Explore a Mandelbrot region and assemble it tile by tile.", appearance: "fractal" },
  { kind: "queue-risk", name: "Monte Carlo", icon: "activity", label: "Compare queue policies across seeded replications.", appearance: "queue" },
] as const;
const start: InWorld = { x: -12, y: 27, z: -8, heading: .66 };
type Expedition = { world: WorldSpec; mode: Mode; cluster: string; lanes: number; version: number };

export function Playground() {
  const [clusters, setClusters] = useState<LiveCluster[]>([]);
  const [access, setAccess] = useState<"loading" | "ready" | "locked" | "offline">("loading");
  const [cluster, setCluster] = useState("");
  const [connected, setConnected] = useState(false);
  const [latest, setLatest] = useState<LiveSnapshot | null>(null);
  const [seed, setSeed] = useState(String(defaultVoxelSeed));
  const [preset, setPreset] = useState<WorldSpec["preset"]>("basin");
  const [mode, setMode] = useState<Mode>("local");
  const [distance, setDistance] = useState(5);
  const [quality, setQuality] = useState<Quality>("auto");
  const [sky, setSky] = useState<Atmosphere>("sunrise");
  const [expedition, setExpedition] = useState<Expedition | null>(null);
  const [stats, setStats] = useState(emptyTerrainStats);
  const [position, setPosition] = useState(start);
  const [timing, setTiming] = useState<FrameTiming | null>(null);
  const [paintedAt, setPaintedAt] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [benchBusy, setBenchBusy] = useState(false);
  const [feed] = useState(createTerrainFeed);
  const canvas = useRef<HTMLIFrameElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const started = useRef(0);
  const current = useRef<{ snapshot: LiveSnapshot | null; connected: boolean }>({ snapshot: null, connected: false });
  const setup = useRef({ distance, quality, sky });
  const generation = useRef(0);
  const visible = latest?.cluster.id === cluster ? latest : null;
  const snapshot = connected ? visible : null;
  const seedValue = Number(seed);
  const valid = seed.trim().length > 0 && Number.isInteger(seedValue) && seedValue >= 0 && seedValue <= 0xffffffff;
  const world: WorldSpec = { seed: valid ? seedValue : defaultVoxelSeed, preset };
  const free = snapshot?.workers.reduce((sum, worker) => sum + Math.max(0, worker.slots - worker.busy), 0) ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    void liveApi<{ clusters: LiveCluster[] }>("/clusters", undefined, controller.signal).then(({ clusters: available }) => {
      if (controller.signal.aborted) return;
      const saved = sessionStorage.getItem("swarmcloud-live-cluster");
      setClusters(available);
      setCluster(available.find(({ id }) => id === saved)?.id ?? available[0]?.id ?? "");
      setAccess("ready");
    }).catch((err) => {
      if (!controller.signal.aborted) setAccess(err instanceof LiveError && err.status === 401 ? "locked" : "offline");
    });
    if (matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 1) < 5) setDistance(3);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!cluster) return;
    setConnected(false);
    const stream = new EventSource("/api/live/clusters/" + cluster + "/events");
    stream.onmessage = ({ data }) => {
      const next = JSON.parse(data) as LiveSnapshot;
      feed.push(next.terrain ?? null);
      setLatest(next);
      setConnected(true);
    };
    stream.onerror = () => setConnected(false);
    return () => { stream.close(); feed.push(null); };
  }, [cluster, feed]);

  useEffect(() => { current.current = { snapshot: visible, connected: connected && Boolean(visible) }; }, [visible, connected]);

  function send(message: FrameInput, transfer?: Transferable[]) {
    canvas.current?.contentWindow?.postMessage(message, location.origin, transfer ?? []);
  }

  useEffect(() => {
    setup.current = { distance, quality, sky };
    send({ type: "options", ...setup.current });
  }, [distance, quality, sky]);

  useEffect(() => {
    if (!expedition) return;
    const session = createTerrainSession({
      world: expedition.world, mode: expedition.mode, cluster: expedition.cluster, slots: expedition.lanes, feed,
      capacity: () => {
        const { snapshot, connected } = current.current;
        const sameCluster = snapshot?.cluster.id === expedition.cluster;
        return { workers: sameCluster ? snapshot.workers : [], present: sameCluster && connected, terrain: sameCluster ? snapshot.terrain : null };
      },
      deliver(coord, bytes) {
        const payload = bytes.slice();
        send({ type: "column", coord, bytes: payload }, [payload.buffer]);
      },
      update: setStats,
    });
    const refresh = window.setInterval(() => session.refreshRate(), 700);
    let visibleFrame = true;
    const visibility = new IntersectionObserver(([entry]) => {
      visibleFrame = entry.isIntersecting;
      send({ type: "display", visible: visibleFrame });
    });
    if (canvas.current) visibility.observe(canvas.current);
    const receive = (event: MessageEvent<FrameOutput>) => {
      if (event.origin !== location.origin || event.source !== canvas.current?.contentWindow || !event.data) return;
      const message = event.data;
      if (message.type === "frame-ready") {
        send({ type: "configure", world: expedition.world, ...setup.current });
        send({ type: "display", visible: visibleFrame });
      }
      else if (message.type === "need") session.demand(message.coord);
      else if (message.type === "first-scene") setPaintedAt(performance.now() - started.current);
      else if (message.type === "position") {
        const next = message.position;
        session.move({ x: Math.floor(next.x / voxelEdge), z: Math.floor(next.z / voxelEdge) });
        setPosition((previous) => next.x === previous.x && next.z === previous.z && next.y === previous.y
          && Math.abs(next.heading - previous.heading) < .1 ? previous : next);
      } else if (message.type === "timings") setTiming(message.timing);
      else if (message.type === "problem") setError(message.text);
    };
    window.addEventListener("message", receive);
    return () => { session.close(); visibility.disconnect(); window.clearInterval(refresh); window.removeEventListener("message", receive); };
  }, [expedition, feed]);

  function launch(event: FormEvent) {
    event.preventDefault();
    if (!valid || benchBusy) return;
    setError(""); setStats(emptyTerrainStats); setTiming(null); setPaintedAt(null); setPosition(start);
    const lanes = Math.min(navigator.hardwareConcurrency || 1, matchMedia("(pointer: coarse)").matches ? 1 : 2);
    started.current = performance.now();
    generation.current++;
    setExpedition({ world, mode, cluster, lanes, version: generation.current });
    stage.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }

  function close() {
    setExpedition(null); setError(""); setTiming(null); setPaintedAt(null);
  }

  const currentWorld = expedition?.world ?? world;
  const validStats = expedition ? stats : emptyTerrainStats;
  return <div className="craft-playground">
    <header className="workspace-heading craft-heading">
      <div><h1 data-workspace-title>Compute playground</h1><p>Explore what a cluster can build together.</p></div>
      <div className="craft-cluster">
        {access === "ready" && clusters.length > 0 ? <label className="workspace-field">Live cluster
          <select value={cluster} disabled={Boolean(expedition) || benchBusy} onChange={(event) => {
            const id = event.target.value; setConnected(false); setCluster(id); sessionStorage.setItem("swarmcloud-live-cluster", id);
          }}>
            {clusters.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
          </select>
        </label> : <span>{access === "loading" ? "Checking for a live cluster…" : access === "offline" ? "Start the live gateway to generate terrain." : "Connect a live cluster to share generation."}</span>}
        <Link className="workspace-button" href="/workspace/live" prefetch={false}><WorkspaceIcon name="network" size={16} /> Live network</Link>
      </div>
    </header>

    <div className="craft-layout">
      <section className="workspace-surface craft-expedition" aria-labelledby="craft-title">
        <div className="craft-deck">
          <div className="craft-deck__identity"><span className="craft-deck__icon"><WorkspaceIcon name="cube" size={23} /></span>
            <div><h2 id="craft-title">SwarmCraft</h2><p>{terrainNames[currentWorld.preset]} <span> / Seed {currentWorld.seed}</span></p></div></div>
          {expedition && <div className="craft-deck__controls">
            <button className="workspace-button craft-tight" type="button" aria-label="Fullscreen world"
              onClick={() => void stage.current?.requestFullscreen?.().catch(() => setError("Fullscreen is unavailable in this browser."))}>
              <WorkspaceIcon name="expand" size={15} />
            </button>
            <button className="workspace-button craft-tight" type="button" onClick={() => send({ type: "reset-position" })}>Return to camp</button>
            <button className="workspace-button craft-tight" type="button" onClick={close}>Close world</button>
          </div>}
        </div>
        <div className="craft-stage" ref={stage} data-open={Boolean(expedition)}>
          {expedition ? <iframe key={expedition.version} ref={canvas} src="/craft-world" title="SwarmCraft interactive world" allow="fullscreen" />
            : <div className="craft-poster" data-preview={world.preset === "basin" && world.seed === defaultVoxelSeed ? "" : undefined}>
              <div><p>SwarmCraft</p><h3>{terrainNames[world.preset]}</h3><span>Explore, build and see which device generated the ground beneath you.</span></div>
            </div>}
          {expedition && <div className="craft-stage__coords" aria-label="Player coordinates">X {position.x} <span>Y {position.y}</span> Z {position.z}</div>}
        </div>
        <div className="craft-stage-footer">
          <span>{expedition ? paths[expedition.mode] + " · " + stats.reason : "Terrain grows from your seed. Choose where it runs."}</span>
          <span>{timing ? timing.median.toFixed(1) + " ms frame · " + timing.p95.toFixed(1) + " ms p95" : paintedAt !== null ? Math.round(paintedAt) + " ms to first scene" : ""}</span>
        </div>
        {(error || stats.fault) && <p className="craft-error craft-stage-error" role="alert">{error || stats.fault}</p>}
        <form className="craft-controls" onSubmit={launch}>
          <label className="workspace-field">Biome<select value={preset} disabled={benchBusy} onChange={(event) => setPreset(event.target.value as WorldSpec["preset"])}>
            <option value="basin">Aster Basin</option><option value="rift">Copper Rift</option></select></label>
          <label className="workspace-field craft-seed">World seed<input aria-invalid={!valid} type="number" min={0} max={4294967295}
            required disabled={benchBusy} inputMode="numeric" value={seed} onChange={(event) => setSeed(event.target.value)} /></label>
          <label className="workspace-field">Generation<select value={mode} onChange={(event) => setMode(event.target.value as Mode)}>
            <option value="local">Local</option><option value="swarm">Swarm</option><option value="adaptive">Adaptive</option></select></label>
          <button className="workspace-button workspace-button--primary" type="submit" disabled={!valid || benchBusy || access === "offline"}>
            <WorkspaceIcon name="play" size={15} />{expedition ? "Relaunch world" : "Launch world"}
          </button>
        </form>
        <details className="craft-options">
          <summary><WorkspaceIcon name="sliders" size={15} /> Graphics and controls</summary>
          <div className="craft-controls craft-options__fields">
            <label className="workspace-field">View distance<select value={distance} onChange={(event) => setDistance(Number(event.target.value))}>
              {[2, 3, 4, 5, 6].map((value) => <option key={value} value={value}>{value} chunks</option>)}</select></label>
            <label className="workspace-field">Graphics<select value={quality} onChange={(event) => setQuality(event.target.value as Quality)}>
              <option value="auto">Adaptive</option><option value="detailed">Detailed</option><option value="lite">Lower GPU load</option></select></label>
            <label className="workspace-field">Sky<select value={sky} onChange={(event) => setSky(event.target.value as Atmosphere)}>
              <option value="sunrise">Sunrise</option><option value="night">Night</option><option value="cycle">Day / night cycle</option></select></label>
          </div>
          <p><kbd>WASD</kbd> or arrows to walk · <kbd>Space</kbd> to jump · Mouse or <kbd>IJKL</kbd> to look · L/R click or <kbd>Q</kbd>/<kbd>E</kbd> to break/place · <kbd>1</kbd>–<kbd>4</kbd> for materials · <kbd>Esc</kbd> to release</p>
          <p>Touch devices use drag-to-look and on-screen movement. Block edits are saved in this browser per world seed and biome.</p>
          {paintedAt !== null && <p>First scene in {Math.round(paintedAt)} ms, including engine startup. {timing ? "Frame sample: " + timing.frames + " intervals at render scale 1 / " + timing.scale.toFixed(2) + "." : ""}</p>}
        </details>
      </section>
      <Observatory position={position} stats={validStats} connected={Boolean(snapshot)} workers={visible?.workers ?? []} />
    </div>
    <TerrainBenchmark key={currentWorld.seed + ":" + currentWorld.preset + ":" + cluster} world={currentWorld} cluster={cluster}
      free={snapshot?.running ? 0 : free} playing={Boolean(expedition)} onBusy={setBenchBusy} feed={feed} />
    <section className="craft-other" aria-labelledby="craft-workloads">
      <header><h2 id="craft-workloads">Explore another workload</h2><p>Use the same cluster to watch real results arrive.</p></header>
      <div className="craft-other__items">{workloads.map(({ kind, name, icon, label, appearance }) =>
        <Link key={kind} className="workspace-surface craft-workload" data-appearance={appearance} prefetch={false}
          href={"/workspace/live/workloads?workload=" + kind}><span className="craft-workload__stamp"><WorkspaceIcon name={icon} size={21} /></span>
          <span><strong>{name}</strong><small>{label}</small></span><WorkspaceIcon name="chevron" size={16} /></Link>)}</div>
    </section>
  </div>;
}
