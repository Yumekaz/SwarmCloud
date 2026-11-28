"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { defaultRender, resolutions, scenes, colorTile, tileSize, tileSizes, supportsTileSize } from "../../../../shared/mandelbrot.mjs";
import { tileBatchType, unpackTileBatch } from "../../../../shared/tile-batch.mjs";
import { liveApi, type LiveEvent, type RenderDetail, type RenderParameters, type RenderSummary, type RenderStatus, type RenderTile } from "../../live-client";
import { WorkspaceIcon } from "../icons";
import { batchSizes, defaultSimulation, simulationParameters } from "../../../../shared/queue-simulation.mjs";
import { QueueRiskFields, QueueRiskResult } from "./queue-risk";
import { ExecutionPlan } from "./execution-plan";
import { RayFields } from "./ray-fields";
import { defaultRay, rayEdges, rayParameters, rayScenes } from "../../../../shared/ray-scene.mjs";
import { workloadHistoryLimit } from "../../../../shared/cluster-policy.mjs";

const names: Record<RenderStatus, string> = {
  queued: "Queued", running: "Rendering", waiting: "Waiting to resume", cancelling: "Cancelling", completed: "Completed", cancelled: "Cancelled", failed: "Failed",
};

function sceneName(scene: string) {
  return scenes[scene as keyof typeof scenes]?.label ?? scene;
}

function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + " s";
}

function ResultCanvas({ job, endpoint, tiles }: { job: Exclude<RenderSummary, { kind: "queue-risk" }>; endpoint: string; tiles: RenderTile[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cursor = useRef(0);
  const target = useRef(job.completed);
  const [drawn, setDrawn] = useState(0);
  const [issue, setIssue] = useState("");
  const [refresh, setRefresh] = useState(0);
  const { width, height } = job.parameters;
  const directRGBA = job.kind === "ray-trace";
  const iterations = job.kind === "mandelbrot" ? job.parameters.iterations : 0;
  const edge = job.parameters.tileSize ?? tileSize;

  useEffect(() => { target.current = job.completed; }, [job.completed]);

  useEffect(() => {
    const controller = new AbortController();
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    let reading = false;
    let failed = false;
    async function paint() {
      if (reading || failed || cursor.current >= target.current) return;
      reading = true;
      try {
        while (!controller.signal.aborted && cursor.current < target.current) {
          const response = await fetch("/api/live" + endpoint + "/tiles?after=" + cursor.current, {
            signal: controller.signal, cache: "no-store", headers: { Accept: tileBatchType },
          });
          if (!response.ok || response.headers.get("Content-Type") !== tileBatchType) throw new Error("Could not load the returned tiles.");
          const rows = unpackTileBatch(await response.arrayBuffer(), cursor.current);
          if (controller.signal.aborted || !rows.length) break;
          for (const row of rows) {
            const i = row.number - 1;
            const columns = Math.ceil(width / edge);
            const x = i % columns * edge;
            const y = Math.floor(i / columns) * edge;
            const tileWidth = Math.min(width - x, edge);
            const tileHeight = Math.min(height - y, edge);
            if (row.number > job.total || row.counts.length !== tileWidth * tileHeight * (directRGBA ? 4 : 2)) throw new Error("Unexpected tile geometry.");
            const pixels = directRGBA ? new Uint8ClampedArray(row.counts) : colorTile(row.counts, iterations);
            context!.putImageData(new ImageData(pixels, tileWidth, tileHeight), x, y);
            cursor.current = row.ordinal;
          }
          setDrawn(cursor.current);
        }
        setIssue("");
      } catch (error) {
        if (!controller.signal.aborted) {
          failed = true;
          setIssue((error as Error).message);
        }
      } finally {
        reading = false;
      }
    }
    void paint();
    const timer = job.finishedAt ? 0 : window.setInterval(paint, 100);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [endpoint, job.finishedAt, job.total, width, height, iterations, refresh, edge, directRGBA]);

  const active = ["queued", "running", "waiting"].includes(job.status);
  const visible = active ? tiles.flatMap((tile) => "x" in tile && (tile.status === "running" || tile.status === "retrying") ? [tile] : []) : [];

  return <>
    <div className="render-canvas render-optics" style={{ "--image-ratio": width / height } as CSSProperties}>
      <div className="render-optics__image">
      <canvas ref={canvas} width={width} height={height} role="img"
        aria-label={(job.kind === "ray-trace" ? rayScenes[job.parameters.scene as keyof typeof rayScenes] : "Mandelbrot render") + ", " + drawn + " of " + job.total + " tiles drawn"} />
      {visible.length > 0 && <svg className="render-optics__tiles" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {visible.map((tile) => <rect key={tile.number} x={tile.x + 1} y={tile.y + 1} width={tile.width - 2} height={tile.height - 2}
          data-state={tile.status} vectorEffect="non-scaling-stroke" />)}
      </svg>}
      </div>
      {!drawn && <span role="status">{job.completed ? "Assembling verified tiles…" : job.finishedAt ? "No tiles were accepted" : "Waiting for the first tile…"}</span>}
    </div>
    {issue && <div className="render-preview-error"><p role="alert">{issue}</p>
      <button className="workspace-button" onClick={() => setRefresh((count) => count + 1)}>Retry preview</button></div>}
  </>;
}

type WorkloadProps = {
  endpoint: string;
  jobs: RenderSummary[];
  selected: RenderSummary | undefined;
  currentRender: RenderDetail | null;
  select: (id: string) => void;
  running: boolean;
  pending: boolean;
  connected: boolean;
  free: number;
  perform: (fn: () => Promise<void>) => Promise<void>;
  referenceResult?: LiveEvent;
  archived: boolean;
};

export function LiveWorkloads({ endpoint, jobs, selected, currentRender, select, running, pending, connected, free, perform, referenceResult, archived }: WorkloadProps) {
  const [method, setMethod] = useState("mandelbrot");
  useEffect(() => {
    const target = new URLSearchParams(location.search).get("workload");
    if (target === "mandelbrot" || target === "queue-risk" || target === "ray-trace") setMethod(target);
  }, []);
  const [strategy, setStrategy] = useState("fixed");
  const [acceleration, setAcceleration] = useState<"cpu" | "auto" | "prefer-gpu">("cpu");
  const [parameters, setParameters] = useState<RenderParameters>(defaultRender);
  const [simulation, setSimulation] = useState(defaultSimulation);
  const [ray, setRay] = useState(defaultRay);
  const [historical, setDetail] = useState<RenderDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [showAssignments, setShowAssignments] = useState(false);
  const [focused, setFocused] = useState(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const id = selected?.id;
  const version = selected?.revision;
  const liveDetail = currentRender?.id === id ? currentRender : null;
  const detail = liveDetail ?? (historical?.id === id && historical?.revision === version ? historical : null);
  const jobEndpoint = endpoint + "/renders/" + id;
  const queueRisk = selected?.kind === "queue-risk";
  const fixed = strategy === "fixed" || method === "reference";
  const invalidSimulation = method === "queue-risk" && !(fixed ? simulationParameters(simulation)
    : batchSizes.some((batchSize) => simulationParameters({ ...simulation, batchSize })));
  const invalidRay = method === "ray-trace" && !(fixed ? rayParameters(ray) : rayEdges.some((tileSize) => rayParameters({ ...ray, tileSize })));
  useEffect(() => {
    if (!id || liveDetail) return;
    const controller = new AbortController();
    void liveApi<RenderDetail>(jobEndpoint, undefined, controller.signal)
      .then((job) => { if (!controller.signal.aborted) { setDetail(job); setDetailError(""); } }).catch((error) => {
        if (!controller.signal.aborted) setDetailError(error.message);
      });
    return () => controller.abort();
  }, [id, jobEndpoint, version, liveDetail]);

  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform(async () => {
      if (method === "reference") {
        await liveApi(endpoint + "/run", {});
      } else {
        const job = await liveApi<{ id: string }>(endpoint + "/renders", {
          ...(method === "queue-risk" ? simulation : method === "ray-trace" ? ray : parameters), kind: method, strategy,
          ...(method === "queue-risk" && strategy !== "local" ? { acceleration } : {}),
        });
        select(job.id);
        if (matchMedia("(max-width: 720px)").matches) {
          resultHeading.current?.focus({ preventScroll: true });
          resultHeading.current?.scrollIntoView({ block: "start" });
        }
      }
    });
  }

  const picture = selected && selected.kind !== "queue-risk";
  const rendering = picture && ["running", "queued", "waiting"].includes(selected.status);
  const resultAction = selected?.status === "completed" ? <div className="render-export-actions">
    <a className="workspace-button" href={"/api/live" + jobEndpoint + (queueRisk ? "/simulation.json" : "/image.png")}>
      {queueRisk ? "Download results" : "Download PNG"}</a>
    <a className="workspace-button" href={"/api/live" + jobEndpoint + "/export.zip"}>
      <WorkspaceIcon name="download" size={15} />Export run (.zip)</a>
  </div>
    : selected && ["queued", "running", "waiting", "cancelling"].includes(selected.status) ? <button className="workspace-button" type="button"
      disabled={pending || selected.status === "cancelling"} onClick={() => void perform(async () => { await liveApi(jobEndpoint + "/cancel", {}); })}>
      {selected.status === "cancelling" ? "Cancelling…" : queueRisk ? "Cancel simulation" : "Cancel render"}</button> : null;
  return <div className="render-composer" data-focus={focused && picture || undefined} data-rendering={rendering || undefined}>
    <div className="console-workload-setup" hidden={focused && picture || undefined}>
    {!archived && <section className="workspace-surface" aria-labelledby="configure-workload">
      <div className="deck-bar"><h2 id="configure-workload"><WorkspaceIcon name="sliders" size={17} /> Configure workload</h2><span className="live-tag">Live</span></div>
      <form className="render-form" onSubmit={run}>
        <label className="workspace-field">Workload<select value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="mandelbrot">Mandelbrot render</option><option value="queue-risk">Queue risk · Monte Carlo</option><option value="ray-trace">3D path tracing</option><option value="reference">Reference route check</option>
        </select></label>
        {method !== "reference" && <label className="workspace-field render-strategy">Execution strategy<select value={strategy} onChange={(event) => setStrategy(event.target.value)}>
          <option value="adaptive">Adaptive · estimated finish time</option>
          <option value="fixed">Fixed · all sharing browsers</option>
          <option value="local">Gateway workstation only</option>
        </select></label>}
        {method === "mandelbrot" && <>
          <label className="workspace-field">Scene<select value={parameters.scene} onChange={(event) => setParameters({ ...parameters, scene: event.target.value })}>
            {Object.entries(scenes).map(([key, scene]) => <option key={key} value={key}>{scene.label}</option>)}
          </select></label>
          <label className="workspace-field">Resolution<select value={parameters.width} onChange={(event) => {
            const setting = resolutions.find((size) => size.width === Number(event.target.value));
            if (setting) setParameters({ ...parameters, ...setting, tileSize: supportsTileSize(setting.width, setting.height,
              parameters.tileSize ?? tileSize) ? parameters.tileSize : tileSize });
          }}>
            {resolutions.map(({ width, height }) => <option key={width} value={width}>{width} × {height}</option>)}
          </select></label>
          <label className="workspace-field">Maximum iterations<input type="number" min={64} max={1200} required value={parameters.iterations || ""}
            onChange={(event) => setParameters({ ...parameters, iterations: Number(event.target.value) })} /></label>
          {fixed && <label className="workspace-field">Tile edge<select value={parameters.tileSize ?? tileSize}
            onChange={(event) => setParameters({ ...parameters, tileSize: Number(event.target.value) })}>
            {tileSizes.filter((size) => supportsTileSize(parameters.width, parameters.height, size))
              .map((size) => <option key={size} value={size}>{size} px</option>)}
          </select></label>}
        </>}
        {method === "queue-risk" && <QueueRiskFields model={simulation} update={setSimulation} fixed={fixed} />}
        {method === "ray-trace" && <RayFields value={ray} onChange={setRay} fixed={fixed} />}
        {method === "queue-risk" && strategy !== "local" && <label className="workspace-field render-strategy">Acceleration
          <select value={acceleration} onChange={(event) => setAcceleration(event.target.value as typeof acceleration)}>
            <option value="cpu">CPU only</option>
            <option value="auto">Use WebGPU when measured faster</option>
            <option value="prefer-gpu">Prefer WebGPU · benchmark</option>
          </select></label>}
        {method !== "reference" && jobs.length >= workloadHistoryLimit && <p className="render-history-limit">
          History is full. Starting a workload removes the oldest result and its timings. Export any run you want to keep.
        </p>}
        <div className="render-form__footer">
          <span>{running ? "One workload at a time per cluster."
            : fixed && free <= 0 ? "Start sharing on an admitted browser to submit."
            : invalidSimulation ? "Use up to 256 batches. Reduce replications, arrivals or the batch size to fit the compute limits."
            : invalidRay ? "Reduce samples, resolution or bounce depth to fit the render limit."
            : method === "reference" ? "CPU · Wasimoff · Fixed input" : fixed ? "CPU · Wasimoff" : strategy === "local"
              ? "Uses CPU on the gateway workstation and selects the partition size."
              : "May use CPU on the gateway workstation or on browsers that have consented to share."}</span>
          <button className="workspace-button workspace-button--primary" type="submit" disabled={pending || running || !connected || (fixed && free <= 0) || invalidSimulation || invalidRay}>
            {method === "mandelbrot" ? "Start render" : method === "ray-trace" ? "Render scene" : method === "queue-risk" ? "Start simulation" : "Run reference route"}
          </button>
        </div>
      </form>
      {method === "reference" && referenceResult && <div className="live-result">
        <strong>Verified distance {referenceResult.distance?.toFixed(8)}</strong>
        <small>{referenceResult.totalMs} ms end to end</small>
      </div>}
    </section>}

    <details className="workspace-surface console-history" open={archived || undefined}>
      <summary className="deck-bar" id="render-history"><strong>Workload history</strong><span>{jobs.length} / {workloadHistoryLimit} runs <WorkspaceIcon name="chevron" size={12} /></span></summary>
      <p className="render-history-note">
        {archived ? "Retained runs from this cluster can still be downloaded."
          : `The latest ${workloadHistoryLimit} workloads are kept. Export a completed run to save its result and timings together.`}
      </p>
      {jobs.length ? <ul className="render-history">{jobs.map((job) => <li key={job.id}>
        <button type="button" aria-pressed={job.id === id} onClick={() => select(job.id)}>
          <span><strong>{job.kind === "queue-risk" ? "Queue risk · seed " + job.parameters.seed
            : job.kind === "ray-trace" ? rayScenes[job.parameters.scene as keyof typeof rayScenes] : sceneName(job.parameters.scene)}</strong><small>{new Date(job.created).toLocaleString()}</small></span>
          <span className="render-status" data-status={job.status}>{names[job.status]}</span>
        </button>
      </li>)}</ul> : <p className="render-empty">Completed, failed and cancelled renders appear here.</p>}
    </details>

    </div>
    <div className="console-workload-output">
    <section className="workspace-surface" aria-labelledby="live-render-title">
      <div className="deck-bar"><h2 id="live-render-title" ref={resultHeading} tabIndex={-1}><WorkspaceIcon name="layers" size={17} /> {queueRisk ? "Simulation result" : "Render result"}</h2>
        <div className="render-stage-actions">{selected && <span className="render-status" data-status={selected.status}>{names[selected.status]}</span>}
          {focused && picture && resultAction}
          {picture && <button type="button" className="workspace-button workspace-button--quiet" aria-pressed={focused} onClick={() => setFocused(!focused)}>
            <WorkspaceIcon name={focused ? "collapse" : "expand"} size={15} />{focused ? "Show setup" : "Focus render"}</button>}</div></div>
      {selected ? <>
        {selected.kind === "queue-risk" ? <QueueRiskResult key={selected.id} job={detail?.kind === "queue-risk" ? detail : selected} />
          : <ResultCanvas key={selected.id} job={selected} endpoint={jobEndpoint} tiles={detail?.tiles ?? []} />}
        {rendering && <p className="render-optics-key"><i /> Assigned <i /> Retrying <span>Verified tiles appear as they return</span></p>}
        {selected.kind === "ray-trace" && selected.contributors.length > 0 && <ul className="ray-contributors" aria-label="Live render contributions">
          {selected.contributors.map(({ id, name, tiles }) => <li key={id}><strong>{name}</strong> {tiles} {tiles === 1 ? "tile" : "tiles"}</li>)}
        </ul>}
        <div className="render-result-footer">
          <div>{selected.kind === "queue-risk" ? <>
            <strong>Queue risk</strong><small>{selected.completed} / {selected.total} batches returned · seed {selected.parameters.seed}</small>
            {selected.backends && selected.acceleration && <small>{selected.backends.cpu} CPU · {selected.backends.gpu} WebGPU</small>}
          </> : <><strong>{selected.kind === "ray-trace" ? rayScenes[selected.parameters.scene as keyof typeof rayScenes] : sceneName(selected.parameters.scene)}</strong>
            <small>{selected.completed} / {selected.total} tiles · {selected.parameters.width} × {selected.parameters.height}
              {selected.kind === "ray-trace" ? ` · ${selected.parameters.samples} spp` : ""}</small></>}</div>
          <progress value={selected.completed} max={selected.total} aria-label={queueRisk ? "Batches completed" : "Tiles completed"} />
          {!(focused && picture) && resultAction}
        </div>
        {selected.error && <p role="alert" className="workspace-inline-note">{selected.error}</p>}
        {selected.status === "waiting" && <p role="status" className="workspace-inline-note">Committed results are saved. This workload resumes when an eligible worker shares again.</p>}
        <RenderRecovery job={selected} />
        <ExecutionPlan job={selected} />
      </> : <p className="render-empty">{archived ? "This cluster has no saved results." : "Submit a render to see returned tiles assemble here."}</p>}
    </section>

    <section className="workspace-surface" aria-labelledby="tile-assignments">
      <div className="deck-bar"><h2 id="tile-assignments">{queueRisk ? "Batch assignments" : "Tile assignments"}</h2>{detail && detail.total > 10 && <button type="button" className="workspace-button workspace-button--quiet" aria-expanded={showAssignments} aria-controls="assignment-rows" onClick={() => setShowAssignments(!showAssignments)}>{showAssignments ? "Show recent" : "Show all " + detail.total}</button>}</div>
      {detailError && <p role="alert" className="workspace-inline-note">{detailError}</p>}
      {detail && detail.id === id ? <div className="render-assignment-scroll" id="assignment-rows" aria-label="Tile assignment table">
        <table><thead><tr><th>{queueRisk ? "Batch" : "Tile"}</th><th>Worker</th><th>State</th>{queueRisk && <th>Compute</th>}<th>Attempts</th></tr></thead><tbody>
          {[...detail.tiles].sort((a, b) => Number(["running", "retrying"].includes(b.status)) - Number(["running", "retrying"].includes(a.status)))
            .slice(0, showAssignments ? undefined : 10).map((tile) => <tr key={tile.number}><td>{tile.number}</td><td>{tile.workerName || "—"}</td>
              <td><span className="render-status" data-status={tile.status}>{tile.status}</span></td>
              {queueRisk && <td>{tile.status === "done" ? tile.timing?.backend === "gpu" ? "WebGPU" : "CPU" : "—"}</td>}
              <td>{tile.attempts}</td></tr>)}
        </tbody></table>
      </div> : <p className="render-empty">Select a render to inspect its tile assignments.</p>}
    </section>
    </div>
  </div>;
}

export function RenderRecovery({ job }: { job?: RenderSummary }) {
  const recovery = job?.recovery;
  if (!job || !recovery) return null;
  return <div className="render-recovery" role="status">
    <strong>{job.kind === "queue-risk" ? "Batch" : "Tile"} {recovery.tile} {recovery.to ? "rerouted" : "interrupted"}</strong>
    <span>{recovery.to ? recovery.from + " → " + recovery.to : recovery.from + " disconnected"}</span>
    <small>{job.status === "completed" ? (job.kind === "queue-risk" ? "Batch accepted · Simulation completed" : "Tile accepted · Render completed")
      : recovery.accepted ? "Tile accepted" : job.finishedAt ? "Render ended"
      : recovery.to ? "Awaiting return" : "Waiting for reassignment"}</small>
  </div>;
}

export function LiveRenderPerformance({ job, endpoint }: { job?: RenderSummary; endpoint: string }) {
  if (!job) return <section className="workspace-surface"><div className="deck-bar"><h2>Render performance</h2></div>
    <p className="render-empty">Run a Mandelbrot render to measure throughput and worker contributions.</p></section>;
  const unit = job.kind === "queue-risk" ? "batch" : "tile";
  const plural = unit === "batch" ? "batches" : "tiles";
  return <div className="render-performance">
    {job.strategy && <section className="workspace-surface"><ExecutionPlan job={job} /></section>}
    <dl className="workspace-stat-strip">
      <div><dt>Elapsed time</dt><dd>{seconds(job.elapsedMs)}</dd></div>
      <div><dt>Returned {plural}</dt><dd>{job.completed}<small>/ {job.total}</small></dd></div>
      <div><dt>End-to-end throughput</dt><dd>{job.elapsedMs ? ((job.kind === "queue-risk" ? job.statistics.n : job.completed) * 1000 / job.elapsedMs).toFixed(1) : "—"}<small>{job.kind === "queue-risk" ? "replications" : "tiles"} / s</small></dd></div>
      <div><dt>Reassignments</dt><dd>{job.reassignments}</dd></div>
    </dl>
    <section className="workspace-surface"><div className="deck-bar"><h2>Worker contributions</h2>
      <a className="workspace-button" href={"/api/live" + endpoint + "/renders/" + job.id + "/timings.json"}>Download timings</a></div>
      {job.backends && job.kind === "queue-risk" && <p className="compute-legend"><span data-engine="cpu">{job.backends.cpu} CPU</span>
        <span data-engine="gpu">{job.backends.gpu} WebGPU</span><small>Accepted batches by compute path</small></p>}
      {job.contributors.length ? <ul className="worker-share">{job.contributors.map(({ id, name, tiles, gpuTiles = 0, workerMs, timedTiles }) =>
        <li key={id}><span className="workspace-device-icon"><WorkspaceIcon name="browser" size={17} /></span>
          <div><strong>{name}</strong><div className="worker-share__bar" aria-hidden="true"><i style={{ width: (tiles - gpuTiles) / job.total * 100 + "%" }} />
            {gpuTiles > 0 && <i data-engine="gpu" style={{ width: gpuTiles / job.total * 100 + "%" }} />}</div>
            <small>{tiles} {tiles === 1 ? unit : plural}{gpuTiles > 0 ? ` · ${tiles - gpuTiles} CPU · ${gpuTiles} WebGPU` : ""}
              {timedTiles ? " · " + seconds(workerMs) + " across " + timedTiles + " timed " + plural : ""}</small></div></li>
      )}</ul> : <p className="render-empty">Worker timings appear after tiles return.</p>}
    </section>
  </div>;
}

export function LiveEventList({ events, scope = "Live activity", limit = 12 }: { events: LiveEvent[]; scope?: string; limit?: number }) {
  const [visible, setVisible] = useState(30);
  const count = Math.min(limit, visible);
  return <section className="workspace-surface" aria-label={scope}>
    <div className="deck-bar"><h2>{scope}</h2><span className="workspace-mode">{events.length} events</span></div>
    {events.length ? <ol className="live-event-list console-timeline">
      {events.slice(-count).reverse().map(({ id, at, text, kind, backend }) => <li key={id} data-kind={kind}>
        <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString()}</time>
        <span className="journal-icon"><WorkspaceIcon name={kind === "retry" || kind === "disconnect" ? "unlink" : kind === "return" || kind === "finished" ? "check" : "activity"} size={15} /></span>
        <span><span>{text}</span><small className="compute-tag">{kind}{backend === "gpu" ? " · WebGPU" : ""}</small></span>
      </li>)}
    </ol> : <p className="workspace-inline-note">No events match this view.</p>}
    {count < Math.min(limit, events.length) && <div className="console-list-foot"><button type="button" className="workspace-button" onClick={() => setVisible(visible + 30)}>Show older events</button></div>}
  </section>;
}

function JobMilestones({ job, events }: { job: RenderSummary; events: LiveEvent[] }) {
  const recovery = job.recovery;
  const unit = recovery ? events.filter((event) => event.tile === recovery.tile) : events;
  const rerouted = recovery?.to && unit.findLast((event) => event.kind === "dispatch" && event.retry &&
    (recovery.toId ? event.worker === recovery.toId : event.text.startsWith("Reassigned ")));
  const lost = recovery && unit.findLast((event) => event.kind === "retry" && event.worker &&
    (!recovery.fromId || event.worker === recovery.fromId) && (!rerouted || event.id < rerouted.id));
  const interruption = lost || rerouted;
  const dispatch = recovery ? unit.findLast((event) => event.kind === "dispatch" &&
    (!recovery.fromId || event.worker === recovery.fromId) && (!interruption || event.id < interruption.id))
    : unit.find((event) => event.kind === "dispatch");
  const accepted = (!recovery || recovery.accepted) && unit.find((event) => event.kind === "return" &&
    (!interruption || event.id > interruption.id) && (!recovery?.toId || event.worker === recovery.toId));
  const terminal = events.findLast(({ kind }) => kind === "finished" || kind === "failed" || kind === "cancelled");
  const milestones = [
    { label: "Dispatch", event: dispatch, icon: "layers" },
    { label: "Interrupted", event: lost, icon: "unlink" },
    { label: "Reassigned", event: rerouted, icon: "network" },
    { label: "Result accepted", event: accepted, icon: "check" },
    { label: "Job ended", event: terminal, icon: "activity" },
  ] as const;
  if (!milestones.some(({ event }) => event)) return null;
  return <section className="workspace-surface job-milestones" aria-label="Job milestones">
    <div className="deck-bar"><h2>{recovery ? `${job.kind === "queue-risk" ? "Batch" : "Tile"} ${recovery.tile} handoff` : "Job milestones"}</h2>
      <span className="workspace-mode">{job.completed} / {job.total} verified</span></div>
    <ol>{milestones.map(({ label, event, icon }) => event && <li key={label} data-kind={event.kind}>
      <span className="journal-icon"><WorkspaceIcon name={icon} size={16} /></span>
      <div><strong>{label}</strong><p>{event.text}</p></div>
      <time dateTime={new Date(event.at).toISOString()}>+{((Math.max(0, event.at - job.created)) / 1000).toFixed(2)} s</time>
    </li>)}</ol>
  </section>;
}

export function LiveRenderActivity({ endpoint, events, job, picker }: { endpoint: string; events: LiveEvent[]; job?: RenderSummary; picker?: ReactNode }) {
  const [scope, setScope] = useState<"cluster" | "render">("cluster");
  const [history, setHistory] = useState<{ id: string; events: LiveEvent[] } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const jobId = job?.id;
  const latest = events.at(-1)?.id;
  useEffect(() => {
    if (scope !== "render" || !jobId) return;
    const controller = new AbortController();
    setError("");
    void liveApi<LiveEvent[]>(endpoint + "/renders/" + jobId + "/events", undefined, controller.signal)
      .then((rows) => { if (!controller.signal.aborted) setHistory({ id: jobId, events: rows }); })
      .catch((issue) => { if (!controller.signal.aborted) setError(issue.message); });
    return () => controller.abort();
  }, [endpoint, jobId, latest, scope]);

  const selected = scope === "render" && job;
  const entries = selected ? (history && history.id === jobId ? history.events : []) : events;
  const filtered = entries.filter(({ text, kind }) => `${kind} ${text}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <div className="render-activity-filters" role="group" aria-label="Timeline scope">
      <button type="button" className="workspace-button" aria-pressed={!selected} onClick={() => setScope("cluster")}>All cluster events</button>
      <button type="button" className="workspace-button" aria-pressed={Boolean(selected)} disabled={!job} onClick={() => setScope("render")}>{job?.kind === "queue-risk" ? "Selected simulation" : "Selected render"}</button>
      <label className="workspace-search"><WorkspaceIcon name="search" size={16} /><input type="search" aria-label="Search activity" placeholder="Search activity" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    </div>
    {selected && <div className="activity-run-picker">{picker}</div>}
    {error && <p role="alert" className="workspace-inline-note">{error}</p>}
    {selected && !error && history?.id !== jobId ? <p role="status" className="workspace-inline-note">Loading job history…</p> : <>
      {selected && <JobMilestones job={job} events={entries} />}
      <LiveEventList events={filtered}
        scope={selected ? (job.kind === "queue-risk" ? "Simulation timeline" : "Render timeline") : "Cluster timeline"} limit={selected ? 500 : 100} />
    </>}
  </>;
}
