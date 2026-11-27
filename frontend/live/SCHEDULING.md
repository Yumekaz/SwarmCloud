# Phase 4A adaptive execution

## Crossover protocol

Phase 3E's near-tie did not repeat under alternating trials. Phase 4A uses the same pinned queue kernel, seed 2026, synthetic typical demand, four versus six servers, and the 250 ms target. The larger cases extend the repetition count while holding the model fixed. They are calibrated to the previous benchmark's compute intensity, without claiming a fit to production traffic traces.

| Case | Replications | Arrivals per replication | Candidate benchmark batch sizes |
| --- | ---: | ---: | --- |
| Control | 2,048 | 8,192 | 128 |
| Extended | 16,384 | 32,768 | 128, 512 |
| Maximum | 32,768 | 32,768 | 128, 512 |

From `frontend`, prepare the kernels with `npm run live:prepare` and build with `npm run build`. Keep the workstation plugged in, close compute-heavy applications, and leave the phone and desktop sharing tabs visible. The historical baseline uses a separate loopback gateway and Chrome. Run this control once for a full local thread sweep and a 12-slot single-browser Wasimoff measurement.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'scheduling'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
$env:SWARMCLOUD_BENCH_REPEATS = '3'
npm.cmd run live:bench -- baseline
```

To compare fixed scheduling, adaptive scheduling, and direct local WASM, start the LAN gateway and admit the three intended browsers with the actual names and consented limits. This command rotates the three methods across repetitions and checks the entire seed-ordered result against the baseline hash. Each method gets a warm-up for every case. Preserve output files for all runs. Set `SWARMCLOUD_BENCH_CASE` only for a labeled diagnostic recheck.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3B'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,dekstop'
$env:SWARMCLOUD_BENCH_SLOTS = '12,2,3'
$env:SWARMCLOUD_BENCH_COMPARE = '1'
$env:SWARMCLOUD_BENCH_PAIRED = '1'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-4a/physical-comparison.json'
npm.cmd run live:bench -- physical
```

The paired direct control uses all browser-reported threads. Gateway raw-ready times add scheduling time when present, gateway service time, and operator result retrieval/assembly. The report also retains submission time and server-only service time. Direct WASM excludes storage and browser pool startup. A gateway-local run still persists each verified result and pays its real pool startup cost if cold. Report prediction error against gateway service time, not direct WASM or raw-ready time. Slots in use and kernel-time fraction are proxies for utilization. They do not measure OS CPU utilization or thermal behavior.

The full study ran on the Windows Ryzen 7 5700U, an Android phone, and a Linux desktop on the same LAN. The laptop used the Windows Balanced profile and was observed on AC power during the paired study. Temperatures and clock rates were not logged continuously. Direct WASM uses all 16 logical threads for the paired comparisons. The separate baseline confirmed that 16 was the fastest direct setting for all five cases.

## Decision model

For each allowed partition size, estimate completion on the host pool and on ranked subsets of active, consented browsers. A short list scheduler estimates when each work unit finishes, using numerical work, observed per-device throughput, transport time, a recent loss penalty, and a serial persistence stage. The throughput prior becomes less influential as samples arrive. Queue cost uses simulated arrivals and compares sizes within a scenario. Fractal cost uses an empirical scene density and iteration cap. Subsets explore bounded slot counts instead of exhaustively enumerating every possible device combination. A distributed placement needs at least a 15% predicted advantage when the host pool is available. The estimates are heuristics and depend on trace coverage and hardware load.

The model borrows earliest-finish cost estimation from HEFT and runtime history from StarPU. The jobs consist of independent bounded work units, so dependency graph ranking and accelerator data movement are unnecessary. Wasimoff is the work-conserving dispatcher inside the selected pool, using available provider capacity and its own retries. The gateway projects a smaller capacity to the broker for the active job, never raising any provider above reported or consented slots. The gateway fences assignments racing a capacity change. A selected provider disappearing widens the eligible pool to all remaining consenting devices without changing tile or seed geometry. Profiles are learned across jobs and scoped to one cluster. No sharing budget change requires silently changing the user's consent.

Gateway-local execution uses a bounded pool of Node worker threads, the same pinned WASM, the shared result pipeline, and one local job at a time per gateway. It reserves one reported logical processor when possible and retires idle workers after 60 seconds. Direct benchmark WASM runs in browser workers and can use all browser-reported threads. Jobs remain private to the cluster and keep durable completion, result identity, cancellation and output guards.

The Workloads and Performance panels show the selected route, partition, planned slots, sampled participants, forecast, observed gateway duration, and recovery adjustments. Browser device assignments can change within the chosen resource envelope. The policy does not repartition already-issued work, migrate a local run in progress to browsers, or predict WAN behavior.

[HEFT paper](https://disco.ethz.ch/courses/fs14/seminar/paper/Jochen/4.pdf) · [StarPU performance models](https://starpu.gitlabpages.inria.fr/features.html) · [Dask scheduling policies](https://distributed.dask.org/en/stable/scheduling-policies.html)

## Measured results

Milliseconds to raw results, medians of three warm runs per cell. The 12-slot single-browser control used the separate laptop baseline. Fixed used all three devices and 17 opted-in slots (`12/2/3`). The last three columns are from the same alternating LAN session. Adaptive could choose a different partition from the requested fixed size. In every comparison, the SHA-256 of all seed-ordered outputs agreed with direct WASM.

| Input and fixed batch size | Laptop Wasimoff, 12 slots | Fixed, 3 devices | Adaptive | Direct, 16 threads |
| --- | ---: | ---: | ---: | ---: |
| Control, 128 | 180 | 213 | 178 | 62 |
| Extended, 128 | 2,141 | 4,248 | 2,913 | 2,192 |
| Extended, 512 | 1,879 | 1,629 | 2,673 | 1,809 |
| Maximum, 128 | 5,077 | 3,981 | 3,884 | 3,125 |
| Maximum, 512 | 4,101 | 3,018 | 4,029 | 3,129 |

Adaptive chose gateway-local execution in six trials and distributed execution in nine. It improved three comparisons against the requested fixed size and lost two. Against the best fixed batch for each input, it lost on both larger simulations. In particular it chose 128 for the maximum case even where the fixed 512 comparator was faster. The selected predictions underestimated gateway duration by a median of 19.3%, which was also the median absolute percentage error. Most of that gap came from the execution model, rather than planning time. Planning, including reading recent details, ranged from approximately 2.2 to 9.1 ms.

In the initial maximum case at 512 per batch, the fixed swarm reached about 10,857 replications/s. Across the three trials, the kernel-time fraction of opted-in slot-time ranged from about 72–92% on the phone, 82–87% on the desktop and 84–87% on the laptop. Adaptive's smaller batches had lower laptop slot-time use (about 61–74%) on the same input. The planner's estimated finish times use heterogeneous lanes, but the underlying broker can assign any work in the selected pool to an available lane. The current model idealizes this and does not fully capture callback, persistence, thermal and tail effects under load.

In the first paired session, fixed at 512 was ahead in three of three Extended pairs and two of three Maximum pairs. The separate laptop control was faster than the Extended swarm in absolute time (1,326 ms at its best batch versus 1,629 ms for the fixed swarm). The fluctuations justify reporting the alternating session alongside the separate laptop control.

The nine-pair Maximum/512 follow-up used `SWARMCLOUD_BENCH_CASE='maximum-512'`, `SWARMCLOUD_BENCH_COMPARE='0'` and `SWARMCLOUD_BENCH_REPEATS='9'` with the same `12/2/3` physical capacity and paired direct configuration. Fixed took a median of **3,245 ms** (3,106–3,481 ms), direct **3,124 ms** (3,002–3,276 ms). The median within-pair time ratio was **1.05** and fixed won **2 of 9** pairs. No repeatable crossover was established. Fixed still beat standalone 12-slot laptop Wasimoff on the largest case. The three devices returned independent batches in all 24 timed fixed runs, and all nine adaptive distributed runs returned matching hashes using the selected, consented pool. The six remaining adaptive trials ran only on the gateway workstation.

## What should change next

Adaptive is opt-in in the workspace. The policy makes real choices and can enforce capacity, but the data does not justify making those choices the default. Keep reporting both the best tuned fixed result and the direct reference. Next, add a calibrated estimate of end-to-end time per partition size and active slot count. Give it a prediction interval and test it on unseen cases before changing defaults. Separate cold from warm host starts and measure thermals or power-state changes explicitly. Calibrate traffic distributions with real traces before using the queue estimates for capacity planning.

The build and 12 unit tests passed. Browser acceptance tested both adaptive routes, capacity reduction, selected-worker loss and pool widening, local cancellation, fixed-path verification, cluster isolation and restart. The disconnect tests ran on independent browser contexts on the laptop. The LAN performance runs involved three physical devices but no injected physical fault. Raw reports and browser screenshots are kept locally under `.live/phase-4a`.
