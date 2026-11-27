# Phase 4B WebGPU and heterogeneous execution

## Scheduler calibration first

The CPU calibration collected 54 training trials and 54 held-out trials on the Ryzen laptop, using 4, 8 and 12 Wasimoff slots and 64, 128 and 512 replications per batch. Training used seed 3109 at two job sizes. Holdouts used seed 4111 at an intermediate job size and at four times the arrivals per replication. Each cell used one warm-up and three timed trials. Predictions use gateway service time, including durable result commits.

| Held-out cases | Uncalibrated median absolute error | Calibrated median absolute error |
| --- | ---: | ---: |
| All 18 | 58.9% | 26.2% |
| Intermediate size, 9 cases | 29.4% | 16.4% |
| Higher event intensity, 9 cases | 70.9% | 27.6% |

The backtest compares the Phase 4A task-level priors for a fresh single-browser cohort with the calibrated predictor. It uses no held-out timing samples for fitting. The runtime uses the same formula with recent completed jobs of the same route, device-slot signature, workload shape and batch size. It separates measured execution from remaining service cost, bounds the correction, and falls back to the task model when evidence is sparse or jobs needed reassignment. The calibration is specific to the tested laptop and Wasimoff route. It does not establish equivalent prediction accuracy for a new multi-device cohort, for fractals, or for a cold host-local pool. Adaptive remains opt-in.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'calibration'
$env:SWARMCLOUD_BENCH_REPEATS = '3'
foreach ($slots in @(4,8,12)) {
  $env:SWARMCLOUD_BENCH_SLOTS = [string]$slots
  if ($slots -gt 4) {
    $env:SWARMCLOUD_BENCH_LOCAL = '0'
    $env:SWARMCLOUD_BENCH_BASELINE = '.live/phase-4b/calibration-4.json'
  }
  $env:SWARMCLOUD_BENCH_OUTPUT = ".live/phase-4b/calibration-$slots.json"
  npm.cmd run live:bench -- baseline
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
node live/calibrate-benchmark.mjs
```

## GPU execution and correctness

Queue risk has one independent replication per GPU invocation. The shader implements PCG using paired 32-bit words and copies the same FCFS queue arithmetic used by WASM. It processes 2,048-arrival segments and reads back the final 32-bit result buffer once per batch, converting each flag to the same one-byte result as CPU. The seed, input, program semantics and output are identical. Tolerance is **zero bytes** for this integer workload. Mandelbrot remains on CPU because replacing its 64-bit arithmetic with WGSL's ordinary 32-bit floating point would change boundary pixels.

On **Share compute**, separately opt in to a maximum of one GPU assignment at a time. The GPU follows the existing total sharing budget, so a 12-slot browser can handle a GPU assignment plus up to 11 other assignments concurrently. Starting GPU sharing checks the actual hardware adapter, creates the compute pipeline and runs two paired benchmarks with a byte-for-byte CPU oracle. Failures keep CPU available. Sharing, pausing, cancellation and disconnect use Wasimoff's existing ownership and job fences. An in-flight GPU device loss falls back to CPU where it remains authorized, and a rejected numerical result is retried with CPU. The gateway continues to replay a randomly chosen replication for each returned batch. Its live spot check does not independently validate all remote bytes.

Choose **Live → Workloads → Queue risk → Use WebGPU when measured faster** to enable measured GPU admission for a workload. **Prefer WebGPU · benchmark** is a deliberate override for experiments. The broker continues to schedule trusted Wasimoff requests. A consenting browser can substitute its checked WGSL kernel for its own reserved assignment and returns a normal Wasimoff result with path timing. The adaptive planner can account for one measured GPU lane per ready provider. The provider rechecks whether its GPU is available and predicted to beat its single CPU lane by at least 15%, and uses CPU when the lane is busy or unsuitable. GPU use is not a guarantee that the whole swarm beats the fully parallel local CPU. The production host-local route remains CPU worker threads. Direct browser GPU is a separate benchmark for your workstation. The workspace shows accepted CPU and GPU batches per device, with GPU timing and readback in exports.

When Adaptive has comparable completed CPU and mixed jobs for a candidate pool and partition, it requires at least an 8% predicted service-time advantage before enabling the measured GPU lanes. With sparse data, the per-lane preflight is provisional evidence. The physical GPU comparison kept fixed placement and used the measured provider-side rule, so it isolates GPU eligibility from changes in placement and partition size.

The shader is original to the workload. The implementation reuses Wasimoff's typed request/response protocol, transport, CPU worker pool and cancellation, plus the WebGPU Samples' compute pattern for storage buffers, readback and optional timestamp queries. The pinned upstream checkout was not modified.

[WebGPU compute sample](https://webgpu.github.io/webgpu-samples/?sample=computeBoids) · [WebGPU specification](https://gpuweb.github.io/gpuweb/) · [WGSL specification](https://gpuweb.github.io/gpuweb/wgsl/)

## Reproduce the GPU comparison

Run from `frontend` after `npm ci`, `npm run live:prepare` and `npm run build`. Use installed Chrome with hardware acceleration available. The GPU suite checks a genuine hardware adapter. It uses no software GPU override. Keep the laptop on AC and record the driver and power state when possible.

```powershell
npm.cmd run live:test:gpu
Remove-Item Env:SWARMCLOUD_BENCH_LOCAL -ErrorAction SilentlyContinue
$env:SWARMCLOUD_BENCH_SUITE = 'webgpu'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
$env:SWARMCLOUD_BENCH_REPEATS = '3'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-4b/gpu-baseline.json'
npm.cmd run live:bench -- baseline
```

For the LAN run, join with 12 slots on the laptop, two on the phone and three on the desktop. To reproduce the measured cohort, enable the optional WebGPU lane on the laptop and phone. The Linux desktop used CPU-only execution because its GPU check was unavailable. The comparison alternates fixed distributed CPU, the same distributed capacity with measured GPU eligibility, direct browser GPU, and direct CPU at the full reported thread count. CPU-only trials use WASM on all three devices, even when a participating browser has enabled GPU sharing.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3B'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,dekstop'
$env:SWARMCLOUD_BENCH_SLOTS = '12,2,3'
$env:SWARMCLOUD_BENCH_PAIRED = '1'
$env:SWARMCLOUD_BENCH_BASELINE = '.live/phase-4b/gpu-baseline.json'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-4b/gpu-physical.json'
npm.cmd run live:bench -- physical
```

Every timed result must match the direct WASM hash and paired counts. Warm times exclude adapter setup, pipeline compilation, provisioning and self-test. Reports retain adapter/device initialization, compilation, first run per case, command preparation and buffer upload, submitted work (which includes copy), and map/readback separately. Timestamp-query durations report the shader pass on supported hardware. If unsupported, the timestamp value is null. Submitted-work and timestamp spans overlap.

## Initial measured results

Median warm milliseconds, three timed trials per cell. The laptop Wasimoff column is from a separate single-browser 12-slot run. The four rightmost columns alternated on the live cohort. Direct CPU used 16 logical browser threads. Direct GPU uses one compute queue and waits for each bounded batch to return. This matches the scope of a single authorized GPU lane and does not test overlapping standalone submissions.

| Queue simulation | Laptop Wasimoff CPU | Direct CPU | Direct Radeon GPU | Three devices CPU | Three devices, CPU + GPU |
| --- | ---: | ---: | ---: | ---: | ---: |
| Standard, 2,048 replications, 128/batch | 145 | 76 | 423 | 263 | 259 |
| Long, 8,192 replications, 256/batch | 1,039 | 1,150 | 1,920 | 1,363 | 1,201 |
| Long, 8,192 replications, 512/batch | 1,046 | 1,086 | 954 | 882 | 928 |
| Extended, 16,384 replications, 512/batch | 3,230 | 1,521 | 1,682 | 1,740 | 1,454 |

Chrome exposed a hardware AMD adapter on the laptop, with architecture label `rdna-2`, and a hardware Arm adapter on the phone, with label `valhall`. No fallback adapter or software-driver launch override was used. The browser redacted model identifiers. In the initial cohort preflight, the large single batch ran in 57.9 ms on Radeon versus 324.2 ms through one laptop WASI worker, and 117.8 ms on the phone GPU versus 440.6 ms through one phone worker. Browser API initialization and compilation for the separate direct Radeon control took 343.0 ms and 61.5 ms. The same initialization spans measured 503.1 ms and 123.7 ms in the paired session. The phone provider preflight took 42.1 ms to open its adapter/device and 395.7 ms to compile. These are individual measurements, separate from median warm runs.

The initial paired Extended mixed runs returned 8, 8 and 10 batches on GPU out of 32. Both GPU devices actually contributed, and the desktop returned CPU batches. The mixed median improved 16.5% over distributed CPU. The Radeon single-queue direct run at 512 per batch spent roughly 1,539 ms of its Extended run in shader passes, 22 ms in map/readback, and 5 ms preparing commands and uploading parameters. The total elapsed submit-to-completion spans include GPU work and copies. CPU-only was faster than mixed for the Long 512 case, and direct CPU was much faster for the Standard case. Warm per-device batch throughput alone is insufficient to select the fastest job route.

### Seven-trial Extended recheck

The targeted follow-up used `SWARMCLOUD_BENCH_CASE='extended-512'` and `SWARMCLOUD_BENCH_REPEATS='7'`, preserving the other physical settings. The mixed swarm completed in a median of **1,391 ms** (1,357–1,570), compared with **1,693 ms** for direct 16-thread CPU (1,511–1,848), **1,761 ms** for direct Radeon GPU (1,696–1,804) and **1,740 ms** for the three-device CPU swarm (1,706–1,761). Mixed won all seven pairs against each comparator. Median time was 17.8% lower than direct CPU and 20.1% lower than distributed CPU. The median within-pair mixed/direct-CPU ratio was 0.86. This establishes a warm crossover for the Extended input and tested device mix, without establishing a universal crossover threshold.

All 19 timed mixed trials across both studies matched the CPU hash and had CPU and GPU contributions. The follow-up used 8–9 GPU batches out of 32 per run. A median of the trial mean GPU spans is 148.6 ms of shader execution and 2.2 ms of map/readback per GPU batch across both adapters. The residual transport estimate for those batches was 18.4 ms and commits took about 2.0 ms. The adapters differ in speed. Per-batch stage times overlap across the swarm and are not a wall-clock decomposition.

GPU setup remains material. The observed several-hundred-millisecond direct setup and preflight costs can erase the gain for a single cold run. Thermal behavior, battery effects, dedicated GPUs and off-LAN performance were not measured. CPU is the default, and Adaptive and GPU sharing remain opt-in. Benchmark on the intended hardware before using this result for an execution policy beyond the tested workload.

The hardware browser acceptance test forced a real GPU submission to lose its device and verified the full seeded result through CPU fallback. This controlled fault used two browser contexts on the laptop. It was separate from the physical LAN runs. Raw calibration, GPU timing, paired trials and browser screenshots are retained locally under `.live/phase-4b`.

Open **Live → Performance → Benchmark comparison** and select the Queue risk case marked **Recheck** to view the saved measurements. The comparison and per-device contribution chart were checked in Chrome at desktop and mobile widths.
