"use client";

import { useState } from "react";
import { batchSizes, demandLevels, eventCounts, responseTargets, wilson } from "../../../../shared/queue-simulation.mjs";
import type { RenderSummary, SimulationParameters } from "../../live-client";

const whole = (number: number) => number.toLocaleString("en-US");
const pct = (number: number) => (number * 100).toFixed(1) + "%";

export function QueueRiskFields({ model, update, fixed }: { model: SimulationParameters; update: (value: SimulationParameters) => void; fixed: boolean }) {
  return <>
    <p className="risk-form-note">Compare two server pools under identical traffic. A run breaches its objective when more than 5% of requests exceed the response-time target.</p>
    <label className="workspace-field">Seed<input type="number" required min={0} max={4294967295} value={Number.isNaN(model.seed) ? "" : model.seed}
      onChange={(event) => update({ ...model, seed: event.target.valueAsNumber })} /></label>
    <label className="workspace-field">Replications<input type="number" required min={64} max={32768} step={16} value={Number.isNaN(model.replications) ? "" : model.replications}
      onChange={(event) => update({ ...model, replications: event.target.valueAsNumber })} /></label>
    <label className="workspace-field">Arrivals per replication<select value={model.arrivals} onChange={(event) => update({ ...model, arrivals: Number(event.target.value) })}>
      {eventCounts.map((count) => <option key={count} value={count}>{whole(count)}</option>)}
    </select></label>
    {fixed && <label className="workspace-field">Replications per batch<select value={model.batchSize} onChange={(event) => update({ ...model, batchSize: Number(event.target.value) })}>
      {batchSizes.map((count) => <option key={count} value={count}>{whole(count)}</option>)}
    </select></label>}
    <label className="workspace-field">Traffic demand<select value={model.demand} onChange={(event) => update({ ...model, demand: Number(event.target.value) })}>
      {Object.entries(demandLevels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>
    <label className="workspace-field">Response target<select value={model.targetMs} onChange={(event) => update({ ...model, targetMs: Number(event.target.value) })}>
      {responseTargets.map((value) => <option key={value} value={value}>{value} ms</option>)}
    </select></label>
    <label className="workspace-field">Server pools<select value={model.servers} onChange={(event) => update({ ...model, servers: Number(event.target.value) })}>
      {[3, 4, 5, 6].map((value) => <option key={value} value={value}>{value} vs {value + 2} servers</option>)}
    </select></label>
  </>;
}

export function QueueRiskResult({ job }: { job: Extract<RenderSummary, { kind: "queue-risk" }> }) {
  const [selected, setSelected] = useState<number | null>(null);
  const { checkpoints, n } = job.statistics;
  const index = Math.min(selected ?? checkpoints.length - 1, checkpoints.length - 1);
  const point = checkpoints[index];
  if (!point) return <p className="render-empty">Waiting for the first verified batch in seed order.</p>;

  const { replications, servers, targetMs } = job.parameters;
  const series = [
    { key: "baseline" as const, name: `${servers} servers`, tone: "baseline" },
    { key: "expanded" as const, name: `${servers + 2} servers`, tone: "expanded" },
  ];
  const x = (sample: number) => 54 + 552 * sample / replications;
  const y = (probability: number) => 186 - 156 * probability;
  const coordinate = (sample: number, probability: number) => `${x(sample)},${y(probability)}`;
  const prevented = wilson(point.baseline - point.expanded, point.n)!;
  return <div className="risk-result" aria-label="Queue risk estimates">
    <div className="risk-reading-row">
      {series.map(({ key, name, tone }) => {
        const estimate = wilson(point[key], point.n)!;
        return <div className="risk-reading" data-tone={tone} key={key}>
          <span>{name}</span><strong>{pct(estimate.p)}</strong>
          <small>{pct(estimate.lower)}–{pct(estimate.upper)} · 95% interval</small>
        </div>;
      })}
      <div className="risk-reading"><span>Breaches prevented</span><strong>{pct(prevented.p)}</strong>
        <small>{pct(prevented.lower)}–{pct(prevented.upper)} · 95% interval</small></div>
    </div>
    <svg className="risk-plot" viewBox="0 0 640 227" role="img" aria-label="Estimated breach risk and 95% Wilson intervals by completed replication count">
      {[0, .25, .5, .75, 1].map((mark) => <g key={mark}><path d={`M54 ${y(mark)}H606`} />
        <text x="46" y={y(mark) + 4} textAnchor="end">{mark * 100}%</text></g>)}
      {[0, replications / 2, replications].map((sample) => <text key={sample} x={x(sample)} y="207" textAnchor="middle">{whole(sample)}</text>)}
      <path className="risk-marker" d={`M${x(point.n)} 30V186`} />
      {series.map(({ key, tone }) => {
        const trace = checkpoints.map((cell) => ({ sample: cell.n, ...wilson(cell[key], cell.n)! }));
        const upper = trace.map(({ sample, upper }) => coordinate(sample, upper));
        const lower = [...trace].reverse().map(({ sample, lower }) => coordinate(sample, lower));
        return <g key={key} data-tone={tone}>
          <polygon points={[...upper, ...lower].join(" ")} />
          <polyline points={trace.map(({ sample, p }) => coordinate(sample, p)).join(" ")} />
          <circle cx={x(point.n)} cy={y(point[key] / point.n)} r="4.5" />
        </g>;
      })}
    </svg>
    <div className="risk-controls">
      <label>Inspect checkpoint<input type="range" min={0} max={Math.max(1, checkpoints.length - 1)} value={index}
        disabled={checkpoints.length < 2} onChange={(event) => setSelected(Number(event.target.value))} /></label>
      <button type="button" className="workspace-button" disabled={selected === null} onClick={() => setSelected(null)}>Latest estimate</button>
    </div>
    <p className="risk-caption">{whole(point.n)} of {whole(n)} verified replications in seed order · {targetMs} ms response target. Interim intervals are pointwise estimates for this traffic model.</p>
  </div>;
}
