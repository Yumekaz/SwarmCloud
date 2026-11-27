import { parentPort, workerData } from "node:worker_threads";
import { openWasiKernel } from "../shared/wasi-kernel.mjs";

const kernels = new Map(workerData.map(([ref, bytes]) => [ref, openWasiKernel(new WebAssembly.Module(bytes))]));
parentPort.on("message", ({ ref, input, bytes }) => {
  try {
    const at = performance.now();
    const counts = kernels.get(ref)(input, bytes);
    parentPort.postMessage({ counts, elapsedMs: performance.now() - at }, [counts.buffer]);
  } catch (error) { parentPort.postMessage({ error: error.message }); }
});
parentPort.postMessage({ ready: true });
