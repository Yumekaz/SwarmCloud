import type { LiveEvent, RenderSummary } from "../../live-client";
import { WorkspaceIcon } from "../icons";

export function JobTraffic({ job, events, streaming }: { job: RenderSummary; events: LiveEvent[]; streaming: boolean }) {
  const matching = events.filter((event) => event.job === job.id);
  const dispatch = matching.findLast(({ kind, retry }) => kind === "dispatch" && !retry);
  const returned = matching.findLast(({ kind }) => kind === "return");
  const retry = matching.findLast(({ kind, retry }) => kind === "retry" || kind === "dispatch" && retry);
  const unit = job.kind === "queue-risk" ? "batches" : "tiles";
  const active = job.status === "running" || job.status === "queued" || job.status === "cancelling";
  const status = !streaming ? "Last received state" : active ? "Execution in progress" : job.status === "waiting" ? "Waiting to resume" : "Most recent run";
  return <section className="job-traffic" aria-label="Workload traffic">
    <div className="job-traffic__heading"><span className="job-traffic__state" data-active={active && streaming}>{status}</span>
      <span>{job.completed} / {job.total} {unit} verified</span></div>
    <progress value={job.completed} max={job.total} aria-label="Verified workload progress" />
    <div className="job-traffic__signals">
      <div><WorkspaceIcon name="layers" size={16} /><span><strong>Dispatched</strong><small>{dispatch?.text ?? "No recent dispatch"}</small></span></div>
      <div><WorkspaceIcon name="check" size={16} /><span><strong>Returned</strong><small>{returned?.text ?? "No recent return"}</small></span></div>
      <div data-recovery={Boolean(retry)}><WorkspaceIcon name="unlink" size={16} /><span><strong>Recovery</strong><small>{retry?.text ?? (job.reassignments ? `${job.reassignments} reassignments` : "No reassignments")}</small></span></div>
    </div>
  </section>;
}
