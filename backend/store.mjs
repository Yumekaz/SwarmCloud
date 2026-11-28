import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { hash } from "./config.mjs";
import { renderStore } from "./render-store.mjs";

export const token = () => randomBytes(32).toString("base64url");
const hours = (n) => n * 60 * 60 * 1000;

export function makeStore(directory) {
  const db = new DatabaseSync(resolve(directory, "clusters.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2500;");
  db.exec([
    "CREATE TABLE IF NOT EXISTS clusters (id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL, archived_at INTEGER);",
    "CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, cluster TEXT NOT NULL REFERENCES clusters(id), expires INTEGER NOT NULL);",
    "CREATE TABLE IF NOT EXISTS owners (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);",
    "CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, cluster TEXT NOT NULL REFERENCES clusters(id), hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, capability TEXT);",
    "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, cluster TEXT NOT NULL REFERENCES clusters(id), at INTEGER NOT NULL, data TEXT NOT NULL);",
    "CREATE INDEX IF NOT EXISTS events_cluster ON events(cluster, id DESC);",
    "CREATE TABLE IF NOT EXISTS worker_health(device TEXT PRIMARY KEY REFERENCES devices(id), accepted INTEGER NOT NULL DEFAULT 0, invalid INTEGER NOT NULL DEFAULT 0, strikes INTEGER NOT NULL DEFAULT 0, blocked_until INTEGER NOT NULL DEFAULT 0);",
  ].join("\n"));
  if (!db.prepare("PRAGMA table_info(clusters)").all().some(({ name }) => name === "archived_at")) {
    db.exec("ALTER TABLE clusters ADD COLUMN archived_at INTEGER");
  }

  const insertEvent = db.prepare("INSERT INTO events(cluster, at, data) VALUES (?,?,?)");
  const pruneEvents = db.prepare("DELETE FROM events WHERE cluster=? AND id <= (SELECT id FROM events WHERE cluster=? ORDER BY id DESC LIMIT 1 OFFSET 600)");
  const good = db.prepare("INSERT INTO worker_health(device,accepted) VALUES (?,1) ON CONFLICT(device) DO UPDATE SET accepted=accepted+1");
  const bad = db.prepare("INSERT INTO worker_health(device,invalid,strikes) VALUES (?,1,1) ON CONFLICT(device) DO UPDATE SET invalid=invalid+1, strikes=CASE WHEN blocked_until>0 AND blocked_until<=? THEN 1 ELSE strikes+1 END, blocked_until=CASE WHEN blocked_until>0 AND blocked_until<=? THEN 0 WHEN strikes>=2 THEN ? ELSE blocked_until END");
  const health = db.prepare("SELECT accepted, invalid, blocked_until AS blockedUntil FROM worker_health WHERE device=?");
  function appendEvent(cluster, data, at = Date.now()) {
    insertEvent.run(cluster, at, JSON.stringify(data));
    pruneEvents.run(cluster, cluster);
  }

  return {
    close: () => db.close(),
    renders: renderStore(db, appendEvent, (id) => good.run(id)),
    health(id) { return health.get(id) ?? { accepted: 0, invalid: 0, blockedUntil: 0 }; },
    invalid(id) {
      const now = Date.now();
      bad.run(id, now, now, now + 15 * 60_000);
      return health.get(id);
    },
    eligible(cluster, id) {
      return db.prepare("SELECT 1 FROM devices WHERE cluster=? AND id=? AND revoked=0 AND expires>?").get(cluster, id, Date.now()) &&
        (health.get(id)?.blockedUntil ?? 0) <= Date.now();
    },
    owner(value) {
      return value && db.prepare("SELECT 1 FROM owners WHERE hash=? AND expires>?").get(hash(value), Date.now());
    },
    issueOwner() {
      const value = token();
      db.prepare("DELETE FROM owners WHERE expires<=?").run(Date.now());
      db.prepare("INSERT INTO owners VALUES (?,?)").run(hash(value), Date.now() + hours(12));
      return value;
    },
    revokeOwner(value) {
      if (value) db.prepare("DELETE FROM owners WHERE hash=?").run(hash(value));
    },
    clusters: () => db.prepare("SELECT id, name, created, archived_at AS archivedAt FROM clusters WHERE archived_at IS NULL ORDER BY created DESC").all(),
    archivedClusters: () => db.prepare("SELECT id, name, created, archived_at AS archivedAt FROM clusters WHERE archived_at IS NOT NULL ORDER BY archived_at DESC").all(),
    cluster: (id) => db.prepare("SELECT id, name, created, archived_at AS archivedAt FROM clusters WHERE id=?").get(id),
    create(name) {
      const id = randomUUID();
      db.prepare("INSERT INTO clusters (id, name, created) VALUES (?,?,?)").run(id, name, Date.now());
      return id;
    },
    archive(cluster) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const changed = db.prepare("UPDATE clusters SET archived_at=? WHERE id=? AND archived_at IS NULL").run(Date.now(), cluster).changes;
        if (changed) {
          db.prepare("DELETE FROM invites WHERE cluster=?").run(cluster);
          db.prepare("UPDATE devices SET revoked=1 WHERE cluster=? AND revoked=0").run(cluster);
          appendEvent(cluster, { kind: "archive", text: "Cluster archived. Invitations and device access revoked." });
        }
        db.exec("COMMIT");
        return changed > 0;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    invite(cluster) {
      const value = token();
      const expires = Date.now() + 10 * 60_000;
      db.prepare("DELETE FROM invites WHERE expires<=?").run(Date.now());
      if (db.prepare("SELECT count(*) AS n FROM invites WHERE cluster=?").get(cluster).n >= 32) return null;
      db.prepare("INSERT INTO invites VALUES (?,?,?)").run(hash(value), cluster, expires);
      return { value, expires };
    },
    clearInvites(cluster) { return db.prepare("DELETE FROM invites WHERE cluster=?").run(cluster).changes; },
    redeem(invite, name) {
      const now = Date.now();
      db.exec("BEGIN IMMEDIATE");
      try {
        const admission = db.prepare("SELECT cluster FROM invites WHERE hash=? AND expires>?").get(hash(invite), now);
        const count = admission && db.prepare("SELECT count(*) AS count FROM devices WHERE cluster=? AND revoked=0 AND expires>?").get(admission.cluster, now);
        if (!admission || count.count >= 16) {
          db.exec("ROLLBACK");
          return null;
        }
        const value = token();
        const id = randomUUID();
        db.prepare("DELETE FROM invites WHERE hash=?").run(hash(invite));
        db.prepare("INSERT INTO devices(id, cluster, hash, name, expires) VALUES (?,?,?,?,?)")
          .run(id, admission.cluster, hash(value), name, now + hours(24 * 7));
        db.exec("COMMIT");
        return { id, cluster: admission.cluster, value };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    device(value) {
      return value && db.prepare("SELECT id, cluster, name, expires, capability FROM devices WHERE hash=? AND expires>? AND revoked=0")
        .get(hash(value), Date.now());
    },
    devices(cluster) {
      return db.prepare("SELECT id, name, capability FROM devices WHERE cluster=? AND revoked=0 AND expires>? ORDER BY rowid")
        .all(cluster, Date.now());
    },
    capability(id, value) {
      db.prepare("UPDATE devices SET capability=? WHERE id=?").run(JSON.stringify(value), id);
    },
    revoke(cluster, id) {
      return db.prepare("UPDATE devices SET revoked=1 WHERE id=? AND cluster=? AND revoked=0").run(id, cluster).changes > 0;
    },
    event: appendEvent,
    events(cluster, job) {
      const rows = job
        ? db.prepare("SELECT id, at, data FROM events WHERE cluster=? AND json_extract(data,'$.job')=? ORDER BY id DESC LIMIT 500").all(cluster, job)
        : db.prepare("SELECT id, at, data FROM events WHERE cluster=? ORDER BY id DESC LIMIT 100").all(cluster);
      return rows.reverse().map(({ id, at, data }) => ({ id, at, ...JSON.parse(data) }));
    },
  };
}
