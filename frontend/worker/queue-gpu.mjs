import { acceptsSimulation, countOutcomes, defaultSimulation, partitionSimulation, simulationInput, simulationParameters } from "../../shared/queue-simulation.mjs";
import { queueShader } from "./queue-gpu-shader.mjs";

export async function openQueueGPU(signal) {
  const started = performance.now();
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "low-power" });
  signal?.throwIfAborted();
  if (!adapter || adapter.info.isFallbackAdapter || adapter.limits.maxComputeInvocationsPerWorkgroup < 32) {
    throw new Error("A hardware WebGPU adapter with compute support is unavailable.");
  }
  const hasTimestamps = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({ requiredFeatures: hasTimestamps ? ["timestamp-query"] : [] });
  let usable = true;
  // Some browsers deliberately redact these fields.
  const info = { vendor: adapter.info.vendor, architecture: adapter.info.architecture, device: adapter.info.device,
    description: adapter.info.description, timestamps: hasTimestamps, fallback: adapter.info.isFallbackAdapter ?? null };
  const close = () => {
    usable = false;
    signal?.removeEventListener("abort", close);
    device.destroy();
  };
  signal?.addEventListener("abort", close, { once: true });
  void device.lost.then(() => { usable = false; });
  const initializationMs = performance.now() - started;
  let pipeline;
  const beforeCompile = performance.now();
  try {
    signal?.throwIfAborted();
    const module = device.createShaderModule({ code: queueShader });
    const errors = (await module.getCompilationInfo()).messages.filter((message) => message.type === "error");
    if (errors.length) throw new Error(errors[0].message);
    pipeline = await device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "simulate" } });
    signal?.throwIfAborted();
  } catch (error) { close(); throw error; }
  const compilationMs = performance.now() - beforeCompile;

  async function run(input) {
    if (!usable || !acceptsSimulation(input)) throw new Error("GPU simulation input is invalid or the device is unavailable.");
    const at = performance.now();
    const params = new Uint32Array(8);
    params.set(new Uint32Array(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)));
    const [, , count, arrivals] = params;
    const buffers = [];
    function buffer(size, usage) {
      const allocated = device.createBuffer({ size, usage });
      buffers.push(allocated);
      return allocated;
    }
    let query;
    device.pushErrorScope("validation");
    let validation;
    try {
      const uniforms = buffer(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const state = buffer(96 * count, GPUBufferUsage.STORAGE);
      const output = buffer(4 * count, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const staging = buffer(4 * count, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      device.queue.writeBuffer(uniforms, 0, params);
      const layout = pipeline.getBindGroupLayout(0);
      const bindGroup = device.createBindGroup({ layout, entries: [uniforms, state, output].map((resource, binding) => ({ binding, resource: { buffer: resource } })) });
      const commands = device.createCommandEncoder();
      if (hasTimestamps) query = device.createQuerySet({ type: "timestamp", count: 2 });
      const pass = commands.beginComputePass(query ? { timestampWrites: {
        querySet: query, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1,
      } } : {});
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      for (let step = 0; step < arrivals; step += 2048) pass.dispatchWorkgroups(Math.ceil(count / 32));
      pass.end();
      commands.copyBufferToBuffer(output, 0, staging, 0, 4 * count);
      let timestamps;
      if (query) {
        const resolved = buffer(16, GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC);
        timestamps = buffer(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        commands.resolveQuerySet(query, 0, 2, resolved, 0);
        commands.copyBufferToBuffer(resolved, 0, timestamps, 0, 16);
      }
      device.queue.submit([commands.finish()]);
      validation = device.popErrorScope();
      const submitted = performance.now();
      await device.queue.onSubmittedWorkDone();
      const finished = performance.now();
      await Promise.all([staging.mapAsync(GPUMapMode.READ), timestamps?.mapAsync(GPUMapMode.READ)]);
      const result = new Uint32Array(staging.getMappedRange());
      if (result.some((value) => value !== 0 && value !== 1 && value !== 3)) throw new Error("GPU returned an invalid outcome.");
      const counts = Uint8Array.from(result);
      let computeMs = null;
      if (timestamps) {
        const [from, to] = new BigUint64Array(timestamps.getMappedRange());
        if (to >= from) computeMs = Number(to - from) / 1e6;
      }
      const error = await validation;
      if (!usable || error) throw new Error(error?.message ?? "GPU device was lost.");
      const ready = performance.now();
      return { counts, readyMs: ready - at, setupMs: submitted - at, queueMs: finished - submitted, readbackMs: ready - finished, computeMs };
    } finally {
      if (!validation) await device.popErrorScope();
      for (const entry of buffers) entry.destroy();
      query?.destroy();
    }
  }
  return { run, close, info, initializationMs, compilationMs, lost: device.lost, get usable() { return usable; } };
}

export async function gpuSimulationBenchmark(gpu, input) {
  const settings = simulationParameters(input);
  if (!settings) throw new Error("Invalid GPU benchmark configuration.");
  const start = performance.now();
  const output = new Uint8Array(settings.replications);
  const stages = { setupMs: 0, queueMs: 0, readbackMs: 0, computeMs: 0, timedBatches: 0 };
  for (const batch of partitionSimulation(settings)) {
    const result = await gpu.run(simulationInput(settings, batch));
    output.set(result.counts, batch.first);
    for (const field of ["setupMs", "queueMs", "readbackMs"]) stages[field] += result[field];
    if (result.computeMs !== null) { stages.computeMs += result.computeMs; stages.timedBatches++; }
  }
  const statistics = countOutcomes(output);
  const readyMs = performance.now() - start;
  const digest = await crypto.subtle.digest("SHA-256", output);
  return { readyMs, stages, statistics, hash: [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("") };
}

export async function profileQueueGPU(gpu, cpu) {
  const cases = [{ arrivals: 8192, count: 128 }, { arrivals: 32768, count: 512 }];
  const samples = [];
  for (const { arrivals, count } of cases) {
    const input = simulationInput({ ...defaultSimulation, arrivals }, { first: 0, count });
    const expected = await cpu(input, count);
    const first = await gpu.run(input);
    if (first.counts.some((flag, index) => flag !== expected.counts[index])) throw new Error("GPU self-test did not match the trusted CPU kernel.");
    const result = await gpu.run(input);
    if (result.counts.some((flag, index) => flag !== expected.counts[index])) throw new Error("GPU repeat did not match CPU output.");
    samples.push({ arrivals, count, cpuMs: expected.readyMs, gpuMs: result.readyMs, firstMs: first.readyMs,
      computeMs: result.computeMs, readbackMs: result.readbackMs });
  }
  return { adapter: gpu.info, setupMs: gpu.initializationMs, compileMs: gpu.compilationMs, samples };
}
