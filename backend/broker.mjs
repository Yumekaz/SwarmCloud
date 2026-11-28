import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { brokerBinary, runtime, revision } from "./config.mjs";

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  return port;
}

export function brokerManager(kernels, onExit) {
  const brokers = new Map();
  const children = new Set();
  const ready = new Set();
  let closing = false;
  return {
    get(cluster) {
      if (closing) return Promise.reject(new Error("The broker manager is shutting down."));
      if (brokers.has(cluster)) return brokers.get(cluster);
      if (brokers.size >= 8) return Promise.reject(new Error("The active broker limit has been reached."));
      const boot = (async () => {
        const address = "127.0.0.1:" + await freePort();
        if (closing || brokers.get(cluster) !== boot) throw new Error("The private broker was stopped.");
        const base = "http://" + address;
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith("WASIMOFF_")));
        Object.assign(env, {
          WASIMOFF_HTTP_LISTEN: address,
          WASIMOFF_STATIC_FILES: resolve(runtime, "no-static-files"),
          WASIMOFF_ALLOWED_ORIGINS: address,
          WASIMOFF_FILESTORAGE: ":memory:",
        });
        const child = spawn(brokerBinary, [], { env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
        children.add(child);
        let dead = false;
        const lost = () => {
          dead = true;
          children.delete(child);
          if (brokers.get(cluster) === boot) {
            brokers.delete(cluster);
            ready.delete(cluster);
            onExit(cluster);
          }
        };
        child.once("error", lost);
        child.once("exit", lost);
        child.stderr.resume();
        try {
          let version;
          for (let i = 0; i < 80 && !dead; i++) {
            try {
              const response = await fetch(base + "/api/version", { signal: AbortSignal.timeout(250) });
              if (response.ok) {
                version = await response.json();
                break;
              }
            } catch {}
            await sleep(50);
          }
          if (dead || !version?.revision || !revision.startsWith(version.revision) || version.revision.length < 7) {
            throw new Error("Could not verify the pinned private broker.");
          }
          for (const [ref, kernel] of kernels) {
            const upload = await fetch(base + "/api/storage/upload", { method: "POST", body: kernel, signal: AbortSignal.timeout(3000) });
            if (!upload.ok || (await upload.text()).trim() !== ref) throw new Error("The broker rejected a trusted kernel.");
          }
          if (closing || brokers.get(cluster) !== boot) throw new Error("The private broker was stopped.");
          ready.add(cluster);
          return { base, address, child };
        } catch (error) {
          child.kill();
          throw error;
        }
      })();
      brokers.set(cluster, boot);
      boot.catch(() => { if (brokers.get(cluster) === boot) brokers.delete(cluster); });
      return boot;
    },
    online(cluster) { return ready.has(cluster); },
    async interrupt(cluster) { (await brokers.get(cluster))?.child.kill(); },
    retire(cluster) {
      const boot = brokers.get(cluster);
      brokers.delete(cluster);
      ready.delete(cluster);
      void boot?.then(({ child }) => child.kill(), () => {});
    },
    close() {
      closing = true;
      return Promise.all([...children].map((child) => new Promise((resolve) => {
        child.once("close", resolve);
        child.kill();
      })));
    },
  };
}
