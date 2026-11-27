import { WasimoffProvider } from "@wasimoff/worker/provider";
import { Messenger, WebSocketTransport } from "@wasimoff/transport/index";
import { rpchandler, traceEvent } from "@wasimoff/worker/rpchandler";
import { Task_TraceEvent_EventType as Trace, type Task_Wasip1_Request, type Task_Wasip1_Response, type Task_Cancel } from "@wasimoff/proto/v1/messages_pb";
import { MemoryFileSystem } from "@wasimoff/storage/fs_memory";
import { WasiWorkerPool } from "@wasimoff/worker/workerpool";
import { kernelArgs, kernelInputText, kernelRef as ref } from "../../shared/reference.mjs";
import { acceptsTile, fractalArgs, fractalRef, partition, placeCounts, renderParameters, tileInput } from "../../shared/mandelbrot.mjs";
import { maxBrowserSlots } from "../../shared/capacity.mjs";
import { acceptsSimulation, countOutcomes, partitionSimulation, simulationArgs, simulationInput, simulationParameters, simulationRef } from "../../shared/queue-simulation.mjs";
import { openQueueGPU, gpuSimulationBenchmark, profileQueueGPU } from "./queue-gpu.mjs";
import { gpuCost, gpuTracePrefix } from "../../shared/gpu-policy.mjs";
import { acceptsRay, partitionRay, placeRGBA, rayArgs, rayInput, rayParameters, rayRef } from "../../shared/ray-scene.mjs";
import { acceptsVoxel, voxelArgs, voxelBytes, voxelRef } from "../../shared/voxel-world.mjs";

const metadataRequests = new Set(["wasimoff.v1.Filesystem.Listing.Request", "wasimoff.v1.Filesystem.Probe.Request", "wasimoff.v1.Ping"]);

export async function openGPUBenchmark() {
  const gpu = await openQueueGPU();
  return { info: gpu.info, initializationMs: gpu.initializationMs, compilationMs: gpu.compilationMs,
    render: (settings: Record<string, number | string>) => gpuSimulationBenchmark(gpu, settings), close: gpu.close };
}

async function verifiedModule(url: string, expected: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("The trusted kernel could not be loaded.");
  const data = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", data);
  const actual = "sha256:" + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== expected) throw new Error("The trusted kernel failed checksum verification.");
  return data;
}

export async function openLocalBenchmark() {
  const wasm = await WebAssembly.compile(await verifiedModule("/api/live/benchmark/kernel", fractalRef));
  const pool = new WasiWorkerPool(1);
  await pool.spawn();
  return {
    close: () => pool.killall(),
    async render(settings: { width: number; height: number; scene: string; iterations: number; tileSize: number }) {
      const parameters = renderParameters(settings);
      if (!parameters) throw new Error("Invalid benchmark parameters.");
      const start = performance.now();
      const output = new Uint8Array(parameters.width * parameters.height * 2);
      for (const tile of partition(parameters)) {
        const info = { $typeName: "wasimoff.v1.Task.Metadata" as const, id: String(tile.number),
          requester: "", provider: "", reference: "" };
        const result = await pool.runWasip1(info, { wasm, argv: fractalArgs, envs: [], stdin: tileInput(parameters, tile) });
        if (result.returncode || result.stdout.byteLength !== tile.width * tile.height * 2) throw new Error("Local tile failed.");
        placeCounts(output, parameters.width, tile, result.stdout);
      }
      const readyMs = performance.now() - start;
      const digest = await crypto.subtle.digest("SHA-256", output);
      return { readyMs, hash: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
    },
  };
}

export async function openVoxelLocal(slots: number, signal: AbortSignal) {
  if (!Number.isInteger(slots) || slots < 1 || slots > Math.min(16, navigator.hardwareConcurrency || 1)) {
    throw new Error("Invalid local terrain capacity.");
  }
  const module = await WebAssembly.compile(await verifiedModule("/live-runtime/voxel-chunk.wasm", voxelRef, signal));
  const workers: Worker[] = [];
  signal.throwIfAborted();
  const close = () => {
    signal.removeEventListener("abort", close);
    for (const worker of workers) worker.terminate();
  };
  signal.addEventListener("abort", close, { once: true });
  const busy = new Set<Worker>();
  function call<T>(worker: Worker, request: object): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      const done = () => signal.removeEventListener("abort", abort);
      worker.onmessage = ({ data }) => {
        done();
        if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = (event) => { done(); reject(new Error(event.message)); };
      worker.postMessage(request);
    });
  }
  try {
    for (let lane = 0; lane < slots; lane++) {
      workers.push(new Worker(new URL("./local-benchmark-worker.ts", import.meta.url), { type: "module" }));
    }
    await Promise.all(workers.map((worker) => call(worker, { module })));
  } catch (error) {
    close();
    throw error;
  }
  return { slots, async chunk(input: Uint8Array) {
    const worker = workers.find((lane) => !busy.has(lane));
    if (!worker) throw new Error("All local generation lanes are busy.");
    busy.add(worker);
    try { return await call<{ result: Uint8Array; elapsedMs: number }>(worker, { input, size: voxelBytes }); }
    finally { busy.delete(worker); }
  } };
}

export async function openParallelBenchmark(kind: "mandelbrot" | "queue-risk" | "ray-trace" = "mandelbrot") {
  const simulated = kind === "queue-risk";
  const rayTracing = kind === "ray-trace";
  const wasm = await WebAssembly.compile(await verifiedModule(simulated ? "/api/live/benchmark/simulation-kernel"
    : rayTracing ? "/api/live/benchmark/ray-kernel" : "/api/live/benchmark/kernel", simulated ? simulationRef : rayTracing ? rayRef : fractalRef));
  const logicalThreads = navigator.hardwareConcurrency;
  const workers: Worker[] = [];
  function call(worker: Worker, message: object): Promise<{ result: Uint8Array; elapsedMs: number }> {
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.onerror = (error) => reject(new Error(error.message));
      worker.postMessage(message);
    });
  }
  function close() {
    for (const worker of workers) worker.terminate();
  }
  try {
    for (let i = 0; i < logicalThreads; i++) {
      workers.push(new Worker(new URL("./local-benchmark-worker.ts", import.meta.url), { type: "module" }));
    }
    await Promise.all(workers.map((worker) => call(worker, { module: wasm })));
  } catch (error) {
    close();
    throw error;
  }
  return {
    logicalThreads,
    close,
    async render(settings: Record<string, number | string>, threads: number) {
      const simulation = simulated ? simulationParameters(settings) : null;
      const ray = rayTracing ? rayParameters(settings) : null;
      const image = ray ?? (kind === "mandelbrot" ? renderParameters(settings) : null);
      if ((!simulation && !image) || !Number.isInteger(threads) || threads < 1 || threads > logicalThreads) throw new Error("Invalid benchmark parameters.");
      const start = performance.now();
      const bytesPerPixel = rayTracing ? 4 : 2;
      const output = new Uint8Array(simulation ? simulation.replications : image!.width * image!.height * bytesPerPixel);
      const tasks = simulation ? partitionSimulation(simulation).map((batch) => ({
        input: simulationInput(simulation, batch), size: batch.count, collect: (result: Uint8Array) => output.set(result, batch.first),
      })) : (ray ? partitionRay(ray) : partition(image!)).map((tile) => ({
        input: ray ? rayInput(ray, tile) : tileInput(image!, tile), size: tile.width * tile.height * bytesPerPixel,
        collect: (result: Uint8Array) => (ray ? placeRGBA : placeCounts)(output, image!.width, tile, result),
      }));
      let cursor = 0;
      let computeMs = 0;
      await Promise.all(workers.slice(0, threads).map(async (worker) => {
        while (cursor < tasks.length) {
          const { input, size, collect } = tasks[cursor++];
          const { result, elapsedMs } = await call(worker, { input, size });
          collect(result);
          computeMs += elapsedMs;
        }
      }));
      const statistics = simulation ? countOutcomes(output) : undefined;
      const readyMs = performance.now() - start;
      const digest = await crypto.subtle.digest("SHA-256", output);
      return { threads, readyMs, computeMs, tiles: tasks.length, statistics,
        hash: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
    },
  };
}

export async function startProvider(slots: number, signal: AbortSignal, onClose: () => void, gpuSlots = 0) {
  if (!globalThis.isSecureContext || !globalThis.crypto?.subtle) throw new Error("Compute sharing requires a secure browser origin.");
  if (!Number.isSafeInteger(slots) || slots < 1 || slots > Math.min(maxBrowserSlots, navigator.hardwareConcurrency || 1)) {
    throw new Error("This browser cannot share the requested number of slots.");
  }
  const storage = new MemoryFileSystem();
  await Promise.all([["kernel", ref], ["fractal-kernel", fractalRef], ["simulation-kernel", simulationRef], ["ray-kernel", rayRef],
    ["voxel-kernel", voxelRef]].map(async ([name, expected]) => {
    const data = await verifiedModule("/api/live/" + name, expected, signal);
    await storage.put(expected, new File([data], expected, { type: "application/wasm" }));
  }));
  signal.throwIfAborted();

  const provider = new WasimoffProvider(slots);
  let gpu: Awaited<ReturnType<typeof openQueueGPU>> | null = null;
  let profile: Awaited<ReturnType<typeof profileQueueGPU>> | null = null;
  let activeGPU: string | undefined;
  async function publishGPU(value: typeof profile) {
    const response = await fetch("/api/live/sharing/gpu", { method: "POST", headers: { "Content-Type": "application/json" },
      signal, body: JSON.stringify({ profile: value }) });
    if (!response.ok) throw new Error("The gateway rejected the WebGPU status.");
  }
  const stop = () => {
    gpu?.close();
    void provider.disconnect().catch(() => {});
    void provider.pool.killall().catch(() => {});
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    await provider.open(undefined, storage);
    // Prepare the pool before attaching the messenger so the broker sees the full opted-in capacity at registration.
    await provider.pool.scale(slots);
    if (gpuSlots === 1) {
      try {
        gpu = await openQueueGPU(signal);
        const wasm = await provider.storage?.getWasmModule(simulationRef);
        if (!wasm) throw new Error("Missing trusted CPU kernel.");
        profile = await profileQueueGPU(gpu, async (input: Uint8Array) => {
          const at = performance.now();
          const info = { $typeName: "wasimoff.v1.Task.Metadata" as const, id: "gpu-self-test", requester: "", provider: "", reference: "" };
          const result = await provider.pool.runWasip1(info, { wasm, argv: simulationArgs, envs: [], stdin: input });
          if (result.returncode !== 0) throw new Error("CPU self-test failed.");
          return { counts: result.stdout, readyMs: performance.now() - at };
        });
        await publishGPU(profile);
        void gpu.lost.then(() => {
          if (!signal.aborted) void publishGPU(null).catch(() => {});
        });
      } catch {
        gpu?.close();
        gpu = null;
        profile = null;
        if (!signal.aborted) await publishGPU(null).catch(() => {});
      }
    }
    signal.throwIfAborted();
    const url = new URL("/api/live/worker", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const transport = WebSocketTransport.connect(url);
    const messenger = new Messenger(transport);
    provider.messenger = messenger;
    messenger.closed.addEventListener("abort", () => {
      signal.removeEventListener("abort", stop);
      void provider.pool.killall().catch(() => {});
      gpu?.close();
      if (!signal.aborted) onClose();
    }, { once: true });
    await transport.ready;
    signal.throwIfAborted();
    const requestHandler = rpchandler.bind(provider);
    async function simulate(payload: Task_Wasip1_Request, input: Uint8Array, mode: string) {
      const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
      const cost = gpuCost(profile, view.getUint32(12, true), view.getUint32(8, true));
      if (!gpu?.usable || activeGPU !== undefined || !payload.info ||
          (mode !== "prefer-gpu" && (!cost || cost.gpuMs >= cost.cpuMs * .85))) return requestHandler(payload);
      const info = payload.info;
      activeGPU = info.id;
      try {
        traceEvent(info, Trace.ProviderTaskReceived);
        traceEvent(info, Trace.ProviderWorkerExecute);
        const result = await gpu.run(input);
        traceEvent(info, Trace.ProviderWorkerDone);
        const marker = info.trace?.events.at(-1);
        if (marker) marker.details = gpuTracePrefix + JSON.stringify({ computeMs: result.computeMs,
          readbackMs: result.readbackMs, setupMs: result.setupMs });
        traceEvent(info, Trace.ProviderTransmitResult);
        return { $typeName: "wasimoff.v1.Task.Wasip1.Response", info, result: { case: "ok", value: {
          $typeName: "wasimoff.v1.Task.Wasip1.Output", status: 0, stdout: result.counts, stderr: new Uint8Array(),
        } } } satisfies Task_Wasip1_Response;
      } catch {
        gpu.close();
        if (!signal.aborted && !messenger.closed.aborted) void publishGPU(null).catch(() => {});
        if (activeGPU !== info.id || signal.aborted || messenger.closed.aborted) throw new Error("GPU assignment cancelled.");
        return requestHandler(payload);
      } finally { activeGPU = undefined; }
    }
    void (async () => {
      for await (const request of messenger.requests) {
        request((payload) => {
          if (payload.$typeName === "wasimoff.v1.Task.Cancel") {
            if (activeGPU !== undefined && activeGPU === (payload as Task_Cancel).id) {
              activeGPU = undefined;
              gpu?.close();
              void publishGPU(null).catch(() => {});
            }
            return Promise.resolve(requestHandler(payload)).finally(() => {
              // Upstream can finish respawning a cancelled worker after this connection closes.
              if (signal.aborted || messenger.closed.aborted) return provider.pool.killall();
            });
          }
          if (metadataRequests.has(payload.$typeName)) return requestHandler(payload);
          if (payload.$typeName === "wasimoff.v1.Task.Wasip1.Request") {
            const { params } = payload as typeof payload & {
              params?: {
                binary?: { ref?: string; blob?: Uint8Array };
                rootfs?: unknown;
                envs?: unknown[];
                artifacts?: unknown[];
                args?: string[];
                stdin?: Uint8Array;
              };
            };
            if (params?.binary && !params.binary.blob?.length && !params.rootfs && !params.envs?.length && !params.artifacts?.length) {
              const args = JSON.stringify(params.args);
              if (params.binary.ref === simulationRef && params.stdin && acceptsSimulation(params.stdin) && params.args?.length === 2 &&
                  params.args[0] === simulationArgs[0] && ["auto", "prefer-gpu"].includes(params.args[1])) {
                return simulate(payload as Task_Wasip1_Request, params.stdin, params.args[1]);
              }
              if ((params.binary.ref === ref && args === JSON.stringify(kernelArgs) && new TextDecoder().decode(params.stdin) === kernelInputText) ||
                  (params.binary.ref === fractalRef && args === JSON.stringify(fractalArgs) && acceptsTile(params.stdin)) ||
                  (params.binary.ref === rayRef && args === JSON.stringify(rayArgs) && acceptsRay(params.stdin)) ||
                  (params.binary.ref === voxelRef && args === JSON.stringify(voxelArgs) && params.stdin && acceptsVoxel(params.stdin)) ||
                  (params.binary.ref === simulationRef && args === JSON.stringify(simulationArgs) && acceptsSimulation(params.stdin))) {
                return requestHandler(payload);
              }
            }
          }
          return Promise.reject(new Error("Request is outside SwarmCloud’s trusted workload policy."));
        });
      }
    })().catch(stop);
    signal.throwIfAborted();
    messenger.closed.throwIfAborted();
    await provider.sendConcurrency(provider.pool.length, 0);
  } catch (error) {
    signal.removeEventListener("abort", stop);
    stop();
    throw error;
  }
}
