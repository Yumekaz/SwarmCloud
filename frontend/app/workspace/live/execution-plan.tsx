import type { RenderSummary } from "../../live-client";

const routeNames = { local: "Gateway workstation", distributed: "Distributed browsers" };

export function ExecutionPlan({ job }: { job: RenderSummary }) {
  const plan = job.strategy;
  if (!plan) return null;
  const actual = job.status === "completed" ? job.elapsedMs : null;
  const scale = Math.max(1, actual ?? 0, ...plan.alternatives.map(({ predictedMs }) => predictedMs));
  const estimates = plan.alternatives.map(({ route, predictedMs }) => ({ label: `Estimated · ${routeNames[route]}`, value: predictedMs, selected: route === plan.route }));
  return <section className="execution-plan" aria-label="Execution plan">
    <div className="execution-plan__heading"><div><h3>Execution plan</h3><p>{plan.reason}</p></div>
      <span className="live-tag">{routeNames[plan.route]}</span></div>
    <dl className="execution-plan__facts">
      <div><dt>Planned slots</dt><dd>{plan.slots}</dd></div>
      <div><dt>Partition</dt><dd>{plan.unitSize}{job.kind === "queue-risk" ? " replications/batch" : " px/tile"}</dd></div>
      <div><dt>Planning time</dt><dd>{plan.selectionMs.toFixed(1)} ms</dd></div>
    </dl>
    <ul className="execution-plan__bars" aria-label="Estimated and observed gateway execution time">
      {[...estimates, ...(actual === null ? [] : [{ label: "Measured gateway time", value: actual, selected: true }])].map(({ label, value, selected }) => <li key={label}>
        <div><span>{label}</span><strong>{Math.round(value).toLocaleString("en-US")} ms</strong></div>
        <div className="benchmark-bar" aria-hidden="true" data-selected={selected}><i style={{ width: Math.min(100, value * 100 / scale) + "%" }} /></div>
      </li>)}
    </ul>
    <details><summary>Planned participants</summary>
      <ul>{plan.participants.map(({ id, name, slots, samples, gpuEligible }) => <li key={id}>{name} · {slots} {slots === 1 ? "slot" : "slots"} · {samples ? `${samples} timed samples` : "provisional estimate"}{gpuEligible ? " · WebGPU eligible" : ""}</li>)}</ul>
      <p>{plan.calibrationSamples ? `${plan.calibrationSamples} comparable completed workloads informed this forecast.` : "Forecast uses task timings and initial estimates."}</p>
      {plan.route === "distributed" && <p>{plan.allowGPU ? "Eligible GPU lanes may handle queue batches." : "This placement uses CPU lanes."}</p>}
    </details>
    {plan.adjustments.map((message, index) => <p key={index} role="status">{message}</p>)}
  </section>;
}
