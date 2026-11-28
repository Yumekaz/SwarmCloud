import { workloadHistoryLimit } from "../shared/cluster-policy.mjs";

export function renderStore(db, appendEvent, acceptedBy = () => {}) {
  db.exec([
    "CREATE TABLE IF NOT EXISTS render_jobs (id TEXT PRIMARY KEY, cluster TEXT NOT NULL REFERENCES clusters(id), created INTEGER NOT NULL, summary TEXT NOT NULL, detail TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS render_jobs_cluster ON render_jobs(cluster, created DESC);",
    "CREATE TABLE IF NOT EXISTS render_tiles (job TEXT NOT NULL REFERENCES render_jobs(id) ON DELETE CASCADE, number INTEGER NOT NULL, ordinal INTEGER NOT NULL, counts BLOB NOT NULL, PRIMARY KEY(job, number), UNIQUE(job, ordinal));",
    "CREATE TABLE IF NOT EXISTS render_leases (job TEXT NOT NULL REFERENCES render_jobs(id) ON DELETE CASCADE, number INTEGER NOT NULL, token TEXT NOT NULL, worker TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(job, number));",
  ].join("\n"));

  const update = db.prepare("UPDATE render_jobs SET summary=?, detail=? WHERE id=? AND cluster=? AND COALESCE(json_extract(summary,'$.revision'),0)=?");
  const summaries = db.prepare("SELECT summary FROM render_jobs WHERE cluster=? AND json_extract(summary,'$.kind') IS NOT 'voxel-chunk' ORDER BY created DESC, rowid DESC LIMIT ?");
  const terrain = db.prepare("SELECT detail FROM render_jobs WHERE cluster=? AND json_extract(summary,'$.kind') IS 'voxel-chunk' ORDER BY created DESC, rowid DESC LIMIT 1");
  const detail = db.prepare("SELECT detail FROM render_jobs WHERE id=? AND cluster=?");
  const recent = db.prepare("SELECT detail FROM render_jobs WHERE cluster=? AND json_extract(summary,'$.kind') IS NOT 'voxel-chunk' ORDER BY created DESC, rowid DESC LIMIT 8");
  const tile = db.prepare("INSERT INTO render_tiles VALUES (?,?,?,?) ON CONFLICT(job, number) DO NOTHING");
  const page = db.prepare("SELECT number, ordinal, counts FROM render_tiles WHERE job=? AND ordinal>? ORDER BY ordinal LIMIT 16");
  const all = db.prepare("SELECT number, counts FROM render_tiles WHERE job=? ORDER BY number");
  const assign = db.prepare("INSERT INTO render_leases VALUES (?,?,?,?,?) ON CONFLICT(job,number) DO UPDATE SET token=excluded.token, worker=excluded.worker, expires=excluded.expires");
  const checkLease = db.prepare("SELECT 1 FROM render_leases WHERE job=? AND number=? AND token=? AND worker=? AND expires>?");
  const clearLease = db.prepare("DELETE FROM render_leases WHERE job=? AND number=?");
  const revokeLease = db.prepare("DELETE FROM render_leases WHERE job=? AND number=? AND token=?");
  const clearJobLeases = db.prepare("DELETE FROM render_leases WHERE job=?");
  const unfinished = db.prepare("SELECT detail FROM render_jobs WHERE json_extract(summary,'$.status') IN ('queued','running','waiting','cancelling') ORDER BY created, rowid");

  const decode = (json) => ({ revision: 0, ...JSON.parse(json) });
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function save(job, done, event, preceding = []) {
    const revision = (job.revision ?? 0) + 1;
    const { tiles, ...summary } = { ...job, revision };
    const accepted = transaction(() => {
      if (done && job.durable && !checkLease.get(job.id, done.number, done.token, done.worker, Date.now())) return false;
      if (done && !tile.run(job.id, done.number, job.completed, done.counts).changes) return false;
      if (!update.run(JSON.stringify(summary), JSON.stringify({ ...job, revision }), job.id, job.cluster, revision - 1).changes) {
        throw new Error("The workload revision changed before the commit.");
      }
      if (done) clearLease.run(job.id, done.number);
      if (done?.worker && done.worker !== "workstation") acceptedBy(done.worker);
      if (["waiting", "completed", "failed", "cancelled"].includes(job.status)) clearJobLeases.run(job.id);
      for (const { activity, at } of preceding) appendEvent(job.cluster, { ...activity, revision }, at);
      if (event) appendEvent(job.cluster, { ...event, revision });
      return true;
    });
    if (accepted) job.revision = revision;
    return accepted;
  }

  for (const { detail } of unfinished.all()) {
    const job = decode(detail);
    const cancelled = job.status === "cancelling";
    const recoverable = job.durable && !cancelled;
    job.status = cancelled ? "cancelled" : recoverable ? "waiting" : "failed";
    job.error = !recoverable && !cancelled ? "The gateway restarted during an older workload without a recovery checkpoint." : null;
    job.finishedAt = recoverable ? null : Date.now();
    if (recoverable && !job.waitUntil) job.waitUntil = job.recoveryDeadline ?? Date.now() + 15 * 60_000;
    for (const entry of job.tiles) if (entry.status !== "done") entry.status = recoverable ? "queued" : "cancelled";
    save(job, null, { job: job.id, kind: recoverable ? "retry" : job.status,
      text: recoverable ? "Recovered committed results after gateway restart. Waiting for execution capacity."
        : job.error || "Cancellation recovered after gateway restart." });
  }

  return {
    create(job, event) {
      job.revision = 1;
      const { tiles, ...summary } = job;
      transaction(() => {
        db.prepare("INSERT INTO render_jobs VALUES (?,?,?,?,?)").run(job.id, job.cluster, job.created, JSON.stringify(summary), JSON.stringify(job));
        const terrainKind = Number(job.kind === "voxel-chunk");
        db.prepare("DELETE FROM render_jobs WHERE cluster=? AND (json_extract(summary,'$.kind') IS 'voxel-chunk')=? AND id NOT IN (SELECT id FROM render_jobs WHERE cluster=? AND (json_extract(summary,'$.kind') IS 'voxel-chunk')=? ORDER BY created DESC, rowid DESC LIMIT ?)")
          .run(job.cluster, terrainKind, job.cluster, terrainKind, workloadHistoryLimit);
        if (event) appendEvent(job.cluster, { ...event, revision: 1 });
      });
    },
    save,
    reserve(job, number, token, worker, expires) { assign.run(job, number, token, worker, expires); },
    invalidate(job, number, token) { if (token) revokeLease.run(job, number, token); },
    waiting() { return unfinished.all().map(({ detail }) => decode(detail)).filter(({ status }) => status === "waiting"); },
    list(cluster) { return summaries.all(cluster, workloadHistoryLimit).map(({ summary }) => decode(summary)); },
    latestTerrain(cluster) {
      const row = terrain.get(cluster);
      return row ? decode(row.detail) : null;
    },
    recentDetails(cluster) { return recent.all(cluster).map(({ detail }) => decode(detail)); },
    get(cluster, id) {
      const row = detail.get(id, cluster);
      return row ? decode(row.detail) : null;
    },
    page(id, after) {
      return page.all(id, after);
    },
    all(id) { return all.all(id); },
  };
}
