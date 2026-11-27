"use client";

import { useEffect, useState } from "react";
import { liveApi } from "../../live-client";
import { rayScenes } from "../../../live/ray-scene.mjs";

type Kind = "local" | "localCPU" | "localGPU" | "single" | "physical" | "heterogeneous" | "recovery";
type Trial = {
  readyMs: number;
  serviceMs?: number;
  threads?: number;
  hash: string;
  workers?: { name: string; tiles: number }[];
  phases?: Record<string, { count: number; sum: number }>;
  backends?: { cpu: number; gpu: number };
  recovery?: { from: string; to: string; tile: number; returnedMs: number; reassignedMs: number };
};
type Row = {
  settings: { id: string } & ({ kind: "queue-risk"; replications: number; arrivals: number; batchSize: number } |
    { kind: "ray-trace"; scene: keyof typeof rayScenes; width: number; height: number; samples: number; depth: number; tileSize: number } |
    { kind?: "mandelbrot"; scene: string; width: number; height: number; iterations: number; tileSize: number });
  runs: Record<string, Trial[] | undefined>;
};
type Report = {
  mode: "baseline" | "physical" | "recovery";
  created: string;
  suite?: string;
  paired?: boolean;
  host: { cpu: string; os: string };
  failures: string[];
  cases: Row[];
};

const labels: Record<Kind, string> = {
  local: "Direct browser WASM", localCPU: "Direct browser CPU", localGPU: "Direct browser WebGPU",
  single: "Single-device Wasimoff", physical: "Distributed CPU", heterogeneous: "Distributed CPU + WebGPU", recovery: "Disconnect test",
};
const timings = [
  ["queueMs", "Broker queue"], ["executionMs", "Worker execution"], ["transportEstimateMs", "Transport estimate"],
  ["gpuComputeMs", "GPU shader"], ["gpuReadbackMs", "GPU readback"],
  ["verificationMs", "Verification"], ["persistenceMs", "Persistence"],
] as const;

function configuration(kind: Kind, samples: Trial[], names: string[]) {
  return labels[kind] + (kind === "physical" && names.length ? ` · ${names.length} browsers` :
    kind === "localCPU" && samples[0].threads ? ` · ${samples[0].threads} threads` : "");
}

function median(values: number[]) {
  const ordered = [...values].sort((a, b) => a - b);
  const i = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[i] : (ordered[i - 1] + ordered[i]) / 2;
}

export function BenchmarkComparisons() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [caseId, setCase] = useState("full-64");
  const [problem, setProblem] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void liveApi<Report[]>("/benchmark/reports", undefined, controller.signal)
      .then((data) => { setReports(data); setProblem(""); })
      .catch((error) => { if (!controller.signal.aborted) setProblem(error.message); });
    return () => controller.abort();
  }, [refresh]);

  const complete = (reports ?? []).filter((report) => !report.failures.length);
  const available = new Map(complete.flatMap(({ cases }) => cases.map(({ settings }) => [settings.id, settings])));
  const id = available.has(caseId) ? caseId : available.keys().next().value;
  const settings = id && available.get(id);
  const queue = settings && settings.kind === "queue-risk";
  const typedCPU = queue || settings && settings.kind === "ray-trace";
  const paired = typedCPU && complete.some(({ mode, cases }) => mode === "physical" && cases.some((row) => row.settings.id === id));
  const baselineId = id?.replace(/-recheck$/, "");
  const baseline = complete.filter((report) => report.mode === "baseline" && report.cases.some((row) => row.settings.id === baselineId))
    .sort((a, b) => b.created.localeCompare(a.created))[0];
  const groups = complete.filter((report) => report.mode !== "baseline" || report === baseline).flatMap((report) => {
    const row = report.cases.find((candidate) => candidate.settings.id === (report.mode === "baseline" ? baselineId : id));
    if (!row) return [];
    const directCPU = typedCPU && Object.entries(row.runs).filter(([key, trials]) => /^local\d+$/.test(key) && trials?.length)
      .sort(([a], [b]) => Number(b.slice(5)) - Number(a.slice(5)))[0]?.[0];
    return Object.entries(row.runs).flatMap(([key, rows]) => {
        const kind = key === directCPU ? "localCPU" : key;
        if (!Object.hasOwn(labels, kind) || (typedCPU && key === "local" && directCPU) || (paired && report.mode === "baseline" && kind !== "single")) return [];
        const samples = (rows ?? []).filter((trial) => Number.isFinite(trial.readyMs) && trial.readyMs > 0);
        if (!samples.length) return [];
        const names = [...new Set(samples.flatMap((trial) => trial.workers?.map(({ name }) => name) ?? []))];
        return [{ kind: kind as Kind, report, samples, names, time: median(samples.map(({ readyMs }) => readyMs)) }];
    });
  }).sort((a, b) => Object.keys(labels).indexOf(a.kind) - Object.keys(labels).indexOf(b.kind));
  const longest = Math.max(1, ...groups.flatMap(({ samples }) => samples.map(({ readyMs }) => readyMs)));
  const single = groups.find(({ kind }) => kind === "single");
  const direct = groups.find(({ kind }) => kind === "local" || kind === "localCPU");
  const comparable = (group: (typeof groups)[number]) => single && settings &&
    group.report.host.cpu === single.report.host.cpu && group.report.host.os === single.report.host.os &&
    group.samples.every(({ hash }) => hash === single.samples[0].hash);
  const repeated = groups.filter((group) => group.kind !== "recovery" && group.samples.length >= 2);
  const sessions = [...new Set(repeated.map(({ report }) => report))].sort((a, b) =>
    Number(Boolean(b.paired)) - Number(Boolean(a.paired)) || b.created.localeCompare(a.created));
  const cohort = sessions.map((report) => repeated.filter((group) => group.report === report))
    .find((rows) => rows.length >= 2 && rows.every(({ samples }) => samples.every(({ hash }) => Boolean(hash) && hash === rows[0].samples[0].hash)));
  const [winner, runnerUp] = cohort?.toSorted((a, b) => a.time - b.time) ?? [];
  const spread = winner ? winner.samples.map(({ readyMs }) => readyMs) : [];
  const failed = (reports ?? []).reduce((sum, report) => sum + report.failures.length, 0);
  return <section className="workspace-surface benchmark-card" aria-labelledby="benchmark-title">
    <div className="deck-bar"><h2 id="benchmark-title">Benchmark comparison</h2>
      <button className="workspace-button" type="button" onClick={() => setRefresh((n) => n + 1)}>Refresh results</button></div>
    {problem && <p className="workspace-inline-note" role="alert">{problem}</p>}
    {!settings ? !problem && <p className="render-empty" role="status">{reports === null ? "Loading recorded benchmarks…" : "Completed benchmark reports appear here after a run."}</p> : <>
      <div className="benchmark-settings">
        <label className="workspace-field">Test case<select value={id} onChange={(event) => setCase(event.target.value)}>
          {[...available.values()].map((item) => <option key={item.id} value={item.id}>
            {item.kind === "queue-risk" ? `Queue risk · ${item.replications.toLocaleString()} replications · ${item.batchSize}/batch${item.id.endsWith("-recheck") ? " · Recheck" : ""}`
              : item.kind === "ray-trace" ? `${rayScenes[item.scene]} · ${item.width} × ${item.height} · ${item.samples} spp · ${item.tileSize}px tiles`
              : `${item.scene === "overview" ? "Full set" : item.scene === "spiral" ? "Spiral" : "Seahorse valley"} · ${item.tileSize}px tiles${item.id === "recovery" ? " · Recovery" : ""}`}
          </option>)}
        </select></label>
        <p>{settings.kind === "queue-risk" ? `${settings.arrivals.toLocaleString()} arrivals per replication · Warm time to verified raw results.`
          : settings.kind === "ray-trace" ? `${settings.depth} bounces · Warm time to assembled RGBA pixels.`
          : `${settings.width} × ${settings.height} · ${settings.iterations} iterations · Median time until raw pixels are assembled.`}</p>
      </div>
      {winner && runnerUp && <dl className="benchmark-verdict" aria-label="Same-session benchmark summary">
        <div><dt>Fastest observed median</dt><dd>{winner.time.toFixed(1)} ms</dd><small>{configuration(winner.kind, winner.samples, winner.names)}</small></div>
        <div><dt>Gap to next configuration</dt><dd>{winner.time === runnerUp.time ? "Tied median" : `${((1 - winner.time / runnerUp.time) * 100).toFixed(1)}% less time`}</dd>
          <small>{configuration(runnerUp.kind, runnerUp.samples, runnerUp.names)}</small></div>
        <div><dt>Observed spread</dt><dd>{Math.min(...spread).toFixed(1)}–{Math.max(...spread).toFixed(1)} ms</dd>
          <small>{winner.samples.length} trials · {winner.report.paired ? "Paired session" : "Same report"} · Matching output</small></div>
      </dl>}
      {groups.length > 0 && <div className="benchmark-axis">
        <p>Elapsed time · Each dot is one trial. The vertical marker is the median.</p>
        <div aria-hidden="true"><span>0 ms</span><span>{(longest / 2).toFixed(0)} ms</span><span>{longest.toFixed(1)} ms</span></div>
      </div>}
      <ul className="benchmark-results">
        {groups.map((group) => {
          const { kind, samples, names, time } = group;
          const duration = samples.map(({ readyMs }) => readyMs);
          const completed = samples[0].recovery;
          return <li key={kind + group.report.created + names.join(",")} data-winner={group === winner || undefined}>
            <div className="benchmark-main"><strong>{configuration(kind, samples, names)}</strong>
              <strong>{time.toFixed(1)} ms</strong></div>
            <div className="benchmark-distribution" aria-hidden="true">
              <i className="benchmark-distribution__range" style={{ left: `${Math.min(...duration) / longest * 100}%`, right: `${100 - Math.max(...duration) / longest * 100}%` }} />
              {duration.map((ms, i) => <i className="benchmark-distribution__dot" key={i} style={{ left: `${ms / longest * 100}%` }} />)}
              <i className="benchmark-distribution__median" style={{ left: `${time / longest * 100}%` }} />
            </div>
            <small>{samples.length} {samples.length === 1 ? "trial" : "trials"} · {Math.min(...duration).toFixed(1)}–{Math.max(...duration).toFixed(1)} ms
              {" · " + (settings.kind === "queue-risk" ? `${Math.round(settings.replications * 1000 / time).toLocaleString()} replications/s` : `${Math.round(settings.width * settings.height * 1000 / time).toLocaleString()} pixels/s`)}
            </small>
            {(kind === "physical" || kind === "heterogeneous") && comparable(group) && single && <small>
              {(single.time / time).toFixed(2)}× vs single-device Wasimoff{single.report !== group.report ? " (separate session)" : ""}
              {direct && comparable(direct) && ` · ${(direct.time / time).toFixed(2)}× vs direct CPU${direct.report !== group.report ? " (separate session)" : ""}`}
            </small>}
            {names.length > 0 && <small>{names.map((name) => name + " " +
              samples.reduce((sum, trial) => sum + (trial.workers?.find((worker) => worker.name === name)?.tiles ?? 0), 0) + (queue ? " batches" : " tiles")).join(" · ")}</small>}
            {kind === "heterogeneous" && <small>{samples.reduce((sum, trial) => sum + (trial.backends?.gpu ?? 0), 0)} GPU batches across these trials</small>}
            {samples.some((trial) => trial.phases) && <details>
              <summary>Timing breakdown per {queue ? "batch" : "tile"}</summary>
              <dl className="benchmark-phases">{timings.map(([field, label]) => {
                const data = samples.flatMap((trial) => trial.phases?.[field] ? [trial.phases[field]] : []);
                const n = data.reduce((sum, item) => sum + item.count, 0);
                return <div key={field}><dt>{label}</dt><dd>{n ? (data.reduce((sum, item) => sum + item.sum, 0) / n).toFixed(2) + " ms" : "—"}</dd></div>;
              })}</dl>
              <small>Stage means can overlap across workers. Transport includes framing and callbacks.</small>
            </details>}
            {completed && <small>Tile {completed.tile} returned {completed.returnedMs} ms after worker loss.</small>}
          </li>;
        })}
      </ul>
    </>}
    {failed > 0 && <p className="workspace-inline-note">{failed} failed {failed === 1 ? "run" : "runs"} retained in the source reports and excluded from comparisons.</p>}
  </section>;
}
