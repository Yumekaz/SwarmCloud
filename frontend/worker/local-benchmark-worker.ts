import { openWasiKernel } from "../../shared/wasi-kernel.mjs";

let execute: ReturnType<typeof openWasiKernel>;

self.onmessage = ({ data }: MessageEvent<
  { module: WebAssembly.Module } | { input: Uint8Array; size: number }
>) => {
  try {
    if ("module" in data) {
      execute = openWasiKernel(data.module);
      self.postMessage({ ready: true });
      return;
    }
    const at = performance.now();
    const result = execute(data.input, data.size);
    self.postMessage({ result, elapsedMs: performance.now() - at }, { transfer: [result.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
