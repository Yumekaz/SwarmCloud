import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";

export const hostId = "workstation";

export function makeHostPool(kernels) {
  const limit = Math.min(16, Math.max(1, availableParallelism() - 1));
  const threads = new Map();
  let owner = null;
  let idleTimer;
  function lane(index) {
    if (threads.has(index)) return threads.get(index);
    const thread = new Worker(new URL("./host-worker.mjs", import.meta.url), { workerData: [...kernels] });
    let waiter;
    let ready = false;
    const opened = new Promise((resolve, reject) => { waiter = { resolve, reject }; });
    const entry = { thread, opened, get ready() { return ready; }, run(payload) {
      return new Promise((resolve, reject) => { waiter = { resolve, reject }; thread.postMessage(payload); });
    } };
    thread.on("message", (message) => {
      const pending = waiter;
      waiter = undefined;
      if (message.ready) ready = true;
      if (message.error) pending?.reject(new Error(message.error));
      else pending?.resolve(message);
    });
    function lost(error) {
      if (threads.get(index) === entry) threads.delete(index);
      waiter?.reject(error);
      waiter = undefined;
    }
    thread.on("error", lost);
    thread.on("exit", () => lost(new Error("Local CPU worker stopped.")));
    threads.set(index, entry);
    return entry;
  }
  function close() {
    clearTimeout(idleTimer);
    for (const { thread } of threads.values()) void thread.terminate().catch(() => {});
    threads.clear();
  }
  return {
    available: () => owner ? null : { id: hostId, name: "Gateway workstation", slots: limit,
      warmSlots: [...threads.values()].filter(({ ready }) => ready).length },
    claim(id) {
      if (owner) throw new Error("The gateway workstation is already running a workload.");
      clearTimeout(idleTimer);
      owner = id;
    },
    async run(index, payload, signal) {
      signal.throwIfAborted();
      const entry = lane(index);
      await entry.opened;
      signal.throwIfAborted();
      return entry.run(payload);
    },
    release(id) {
      if (owner !== id) return;
      owner = null;
      idleTimer = setTimeout(close, 60_000).unref();
    },
    interrupt() {
      const first = threads.values().next().value;
      return first?.thread.terminate();
    },
    close,
  };
}
