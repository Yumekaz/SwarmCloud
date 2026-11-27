# Phase 3E queue risk simulation

## Model and interpretation

The workload asks how much adding two servers changes the chance that a traffic surge breaches a latency objective. Each replication starts two empty first-come, first-served queues and feeds both the exact same trace. An arrival goes to the earliest available identical server. Its response time includes waiting and service. A replication breaches its objective if more than 5% of its requests exceed the selected response target. The comparison is based on paired replications. A prevented breach is a replication that fails on the smaller pool and passes on the larger one.

Each replication draws a baseline interarrival scale from 32 equally likely integer values starting at `demand − 10` milliseconds. The scale is halved between one-quarter and three-quarters of the trace, simulating a temporary rush. Interarrival times vary uniformly over a discrete draw mapped to approximately twice the scale. Service durations range from 15 to 78 ms and include an extra 120 ms on one eighth of requests. These are scenario assumptions. To use the results for a real system, calibrate demand, service times and the objective from that system's traces.

The WAT kernel implements the published PCG-XSH-RR 64/32 generator. It uses a different stream for each `(32-bit seed, replication index)` and integer event arithmetic. Identical requests produce the same outcome bytes across batch lengths, result ordering, retries and browser scheduling. Each result byte encodes the two paired breach flags. The task input is 28 bytes, and a batch returns 16–512 bytes before the Wasimoff protocol envelope. There are at most 256 batches per job and bounded arrival work per job and batch.

The live chart displays the contiguous verified prefix in replication order. This avoids favoring faster-to-complete replications. Select a checkpoint to inspect the two risk estimates and the fraction of breaches prevented. Each has a pointwise 95% Wilson interval. The intervals quantify Monte Carlo sampling uncertainty under the model. The chart's interim intervals are not simultaneous confidence bands or sequential stopping bounds.

The gateway validates the assignment and output size, rejects invalid paired flags, and replays one randomly selected replication from every batch with the pinned kernel before committing. This spot check does not prove every outcome from a faulty worker. The automated tests compare a complete fixture with an independent JavaScript implementation. Benchmark runs also require equality of all outcome bytes against the local baseline via SHA-256 and independently recompute the stored aggregate. The existing broker path handles device loss and reassignment. Cancellation fences late results, and completed statistical checkpoints and exports survive a gateway restart.

[Winter Simulation Conference queueing model](https://informs-sim.org/wsc18papers/includes/files/017.pdf) · [PCG paper](https://www.pcg-random.org/pdf/toms-oneill-pcg-family-v1.02.pdf) · [NIST Wilson interval](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm)

## Use the workspace

Open **Live → Workloads** and choose **Queue risk · Monte Carlo**. The seed fixes the paired traffic streams. Replications control statistical precision. Arrivals per replication control the length of each traffic experiment. Batch size controls how much work each Wasimoff assignment takes. Use **Start simulation**, inspect the chart while batches return, and download the final results as JSON. **Live → Performance** reports elapsed time, replication throughput, per-worker contribution and timing exports.

## Reproduce the benchmark

From the repository root, run `npm ci`, `npm run live:prepare`, and `npm run build`. Keep the host on AC and hold other work idle. The suite tests all six cases below with one warm-up and five timed trials per method. It keeps the seed, demand, server pools and response target fixed.

| Simulation | Replications | Arrivals per replication | Batch sizes |
| --- | ---: | ---: | --- |
| Quick | 512 | 2,048 | 16, 64 |
| Standard | 2,048 | 8,192 | 16, 128 |
| Long | 8,192 | 32,768 | 64, 256 |

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'monte-carlo'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
npm.cmd run live:bench -- baseline
```

This warms the same hash-verified kernel on direct WASM and Wasimoff, then sweeps one, four, eight and all browser-reported logical threads on the direct pool. Wasimoff uses one laptop browser with the requested 12 CPU slots. To test another laptop capacity, set `SWARMCLOUD_BENCH_SLOTS` and use a new `SWARMCLOUD_BENCH_OUTPUT`. Set `SWARMCLOUD_BENCH_LOCAL='0'` to reuse the original direct hash reference. The default baseline file is `.live/phase-3e/baseline.json`.

For the physical test, start the private LAN gateway, then admit the intended laptop, phone and desktop. Let each device opt in to its planned sharing limit. Match the names and capacities to the actual workers in **Live → Network**.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3B'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,dekstop'
$env:SWARMCLOUD_BENCH_SLOTS = '12,2,3'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-3e/physical-17.json'
npm.cmd run live:bench -- physical
```

Direct raw-ready time covers submitting tasks to warm browser workers, assembling the outcome vector and aggregating the paired counts. Broker raw-ready time combines gateway job time with fetching and assembling the final outcome bytes through the operator API. It excludes benchmark polling delay. Job time already includes the durable aggregate used by the live chart. Both methods exclude initial module loading, pool creation, hashing and drawing or exporting the chart. Stage times may overlap. The transport estimate includes broker/gateway callbacks and protocol framing. Bandwidth totals are serialized provider frames, excluding lower-level transport headers. Use the best direct median across tested thread counts and batch sizes for each input.

### Alternate local and physical trials

Leave the 17-slot cohort opted in. Run the same physical command with `SWARMCLOUD_BENCH_PAIRED='1'`, `SWARMCLOUD_BENCH_CASE='long-256'`, `SWARMCLOUD_BENCH_REPEATS='9'` and `SWARMCLOUD_BENCH_OUTPUT='.live/phase-3e/paired-17.json'`. The runner compares the full local browser thread count with the live cohort, rotates method order between trials, and verifies both sets of results against the earlier full baseline. This is a targeted confirmation of the near-tie found in the full sweep. Runs are warm and limited to this LAN and these devices.

## Verified model output

For seed 2026, 8,192 replications, 32,768 arrivals per replication, typical demand, and a 250 ms response target, the four-server pool breached the objective in 5,221 replications (**63.73%**, 95% interval **62.69–64.77%**). The six-server pool breached it in 2,309 (**28.19%**, **27.22–29.17%**). Adding two servers prevented 2,912 paired breaches (**35.55%**, **34.52–36.59%**). This quantifies the model scenario. It does not estimate latency for a real deployment without calibration.

The production build, 11 unit tests and both browser acceptance suites passed. The final browser run observed the chart at 16 interim replications and completed 512 after three reassignments. It checked keyboard checkpoint navigation, responsive layout, exact seeded totals, result export, cancellation, owner authorization and persistence across restart. The fault injection ran on two browser contexts on the laptop. The benchmark matrix used the Windows laptop, Android phone and Linux desktop as three physical devices, with 9-slot (`4/2/3`) and 17-slot (`12/2/3`) configurations. All 69 timed physical runs matched the direct hash, and all three devices returned distinct batches in every run.

## Measured performance

Milliseconds to raw results, medians of five warm trials per cell. All six cases are shown. The direct column uses the laptop's 16 logical threads. This was the fastest direct setting in five cases. At Quick, 64 per batch, eight direct threads measured 3.9 ms compared with 4.0 ms for 16. The standard short-batch control and the quick large-batch control were faster at eight laptop Wasimoff slots than 12, so comparisons use the fastest observed laptop Wasimoff configuration when claiming a gain. Capacity blocks ran sequentially.

| Case | Direct WASM, 16 threads | Laptop Wasimoff, 1 slot | 8 slots | 12 slots | Three devices, 9 slots | 17 slots |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Quick, 16/batch | 3.7 | 304.6 | 238.8 | 249.5 | 214.7 | 210.6 |
| Quick, 64/batch | 4.0 | 97.0 | 61.8 | 64.9 | 61.0 | 67.6 |
| Standard, 16/batch | 48.9 | 1,383.6 | 851.3 | 978.9 | 831.1 | 831.4 |
| Standard, 128/batch | 49.8 | 431.7 | 144.5 | 169.7 | 161.4 | 121.4 |
| Long, 64/batch | 764.3 | 5,892.0 | 1,622.7 | 1,582.3 | 1,507.0 | 1,205.9 |
| Long, 256/batch | 765.1 | 5,694.7 | 1,222.4 | 1,154.9 | 1,198.2 | 784.6 |

With batches of 256, the 17-slot swarm processed about 10,441 replications/s and reduced elapsed time by 32% compared with the fastest laptop Wasimoff run. The first 17-slot series came within about 3% of the fastest direct median. In the alternating follow-up at batch size 256, the physical median was **947.4 ms** (855.0–1,341.5 ms) and direct was **791.3 ms** (750.6–1,088.9 ms). The median within-pair physical/local ratio was **1.14**, with the physical cohort faster in **1 of 9** matched trials. This does not establish a repeatable crossover. The initial near-tie and every follow-up trial remain in the raw record.

In the first 17-slot long run at batch size 256, 32 assignments produced 8,192 raw outcome bytes. Median cumulative provider frame sizes were 25,720 dispatch bytes and 44,504 result bytes including trace metadata, framing and Base64 expansion. The median trial's mean stage durations per batch were about 312 ms of WASM, 14.7 ms of residual transport and callbacks, 1.5 ms of verification, 1.9 ms of durable persistence, 0.04 ms of JSON parsing and 0.002 ms of aggregation. These spans overlap across slots. Increasing batch size from 64 to 256 cut total frames' bytes by about 72% and reduced the swarm median from 1,206 ms to 785 ms. At the lighter standard input, 16-replication batches spent more time in the transport estimate than in the kernel. Fast local execution still benefited from a smaller batch size on that input.

### Phase 4 recommendation

Use the tuned direct path as the reference for future speedup claims. A larger, calibrated scenario with high compute per returned byte is a better distributed test than increasing slots again. For the next crossover study, pre-register the input matrix and alternate methods in one session with recorded power and thermal conditions. Keep the small-batch cases as controls. Workload-aware routing can later use that evidence to prefer local execution for short cases without weakening the distributed path for longer or independently useful jobs.

Raw reports and the desktop/mobile acceptance screenshots are retained locally under `.live/phase-3e`. The trials do not characterize WAN performance, phone thermals, or fault recovery across separate physical devices.
