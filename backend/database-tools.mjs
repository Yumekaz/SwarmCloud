import { backup, DatabaseSync } from "node:sqlite";
import { chmod, link, mkdir, mkdtemp, rmdir, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { dataDirectory } from "./config.mjs";

function verify(db) {
  const check = db.prepare("PRAGMA quick_check").all();
  if (check.length !== 1 || Object.values(check[0])[0] !== "ok") throw new Error("SQLite integrity check failed.");
  const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name));
  for (const name of ["clusters", "owners", "invites", "devices", "render_jobs", "render_tiles"]) {
    if (!tables.has(name)) throw new Error("The file is missing the SwarmCloud table " + name + ".");
  }
  if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("The database contains broken references.");
}

async function snapshot(source, target) {
  const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 });
  try {
    verify(db);
    await backup(db, target);
  } finally { db.close(); }
  await chmod(target, 0o600);
}

export async function databaseCommand(command, args) {
  if (command === "backup") {
    if (args.length !== 1) throw new Error("Usage: backup OUTPUT.sqlite");
    const output = resolve(args[0]);
    const temp = await mkdtemp(resolve(dirname(output), ".swarmcloud-backup-")).catch((error) => {
      if (error.code === "ENOENT") throw new Error("Create the parent folder for the backup before running this command.");
      throw error;
    });
    const staged = resolve(temp, "backup.sqlite");
    try {
      await snapshot(resolve(dataDirectory(), "clusters.sqlite"), staged);
      const db = new DatabaseSync(staged, { readOnly: true });
      try { verify(db); } finally { db.close(); }
      // Publish the finished snapshot atomically and refuse an existing destination.
      await link(staged, output).catch((error) => {
        if (error.code === "EEXIST") throw new Error("Backup destination already exists (EEXIST). Choose a new output filename.");
        throw error;
      });
      console.log("Verified SQLite backup saved to " + output);
    } finally {
      await unlink(staged).catch(() => {});
      await rmdir(temp).catch(() => {});
    }
    return;
  }
  if (args.length !== 2) throw new Error("Usage: restore BACKUP.sqlite NEW_DATA_DIRECTORY");
  const input = resolve(args[0]);
  const directory = resolve(args[1]);
  await mkdir(directory, { mode: 0o700 }).catch((error) => {
    if (error.code === "EEXIST") throw new Error("Restore directory already exists (EEXIST). Choose a new directory to protect the existing data.");
    throw error;
  });
  const database = resolve(directory, "clusters.sqlite");
  try {
    await snapshot(input, database);
    const db = new DatabaseSync(database);
    try {
      verify(db);
      db.exec("BEGIN IMMEDIATE; DELETE FROM owners; DELETE FROM invites; UPDATE devices SET revoked=1; COMMIT;");
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } finally { db.close(); }
  } catch (error) {
    await unlink(database).catch(() => {});
    await rmdir(directory).catch(() => {});
    throw error;
  }
  console.log("Verified restore to " + directory + ". Set SWARMCLOUD_DATA_DIR to this path and start SwarmCloud.");
  console.log("A new operator key will be generated on startup. Create fresh invitations for workers.");
}
