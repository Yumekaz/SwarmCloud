import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

// A separate SQLite transaction provides a crash-released process lock without
// interfering with the actual WAL database or its online backup readers.
export function claimDataDirectory(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = new DatabaseSync(resolve(directory, ".writer.sqlite"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    lock.close();
    if (error.errcode === 5 || error.errcode === 6) {
      throw new Error("This data directory is already in use. Stop the other gateway or choose another SWARMCLOUD_DATA_DIR.", { cause: error });
    }
    throw error;
  }
  return () => lock.close();
}
