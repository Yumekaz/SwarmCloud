# Phase 3B benchmark protocol

Run from the repository root after `npm ci`, `npm run live:prepare` and `npm run build`. The baseline uses a separate gateway, a temporary database and installed Chrome. Connect the laptop to power and keep background rendering and compute jobs idle. Keep browser and OS settings constant. For the physical run, keep each sharing tab awake and in the foreground where practical.

## Baselines and physical cohorts

1. Run `npm run live:bench -- baseline`. This measures one direct WASI browser worker and one Wasimoff worker on the same host. Both use the pinned browser worker pool and the same hash-checked Mandelbrot kernel. Each case has a warm-up followed by five measured trials by default. The order of direct and broker trials alternates.
2. Start the gateway with the trusted HTTPS configuration in the [live workspace guide](./README.md). Create a cluster named **Phase 3B**. Give each device a separate single-use invite and a distinct name, for example **Host**, **Phone** and **Third**. In LAN mode, use **Open on this laptop** for Host and the HTTPS QR on the other devices. Keep exactly the intended cohort sharing.
3. Run the physical trials from the host. These commands use PowerShell. Set the worker names exactly as shown in the workspace.

```powershell
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone'
npm.cmd run live:bench -- physical
```

4. If a third physical device is available, add it to the same cluster and rerun separately. Keep both reports by selecting a different output.

```powershell
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,Third'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/benchmarks/physical-three.json'
npm.cmd run live:bench -- physical
```

The physical command requires a successful baseline for the same kernel. It verifies full-image parity against that baseline and requires each named worker to return tiles in every measured trial. The runner records browser-reported participation by worker name, so confirm independently that names represent different physical devices. Repetition count is configurable with `SWARMCLOUD_BENCH_REPEATS` from 3 to 12. Keep the count the same between comparable cohorts. Use `SWARMCLOUD_BENCH_URL` for a different operator loopback port and `SWARMCLOUD_BENCH_CLUSTER` for a different cluster name.

## Physical fault injection

The recovery command deliberately revokes one device from the benchmark cluster when the gateway reports that it has a running tile. Afterward that device needs a new invitation. Leave another physical worker connected and keep their tabs open.

```powershell
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone'
$env:SWARMCLOUD_BENCH_DROP = 'Phone'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/benchmarks/recovery-phone.json'
npm.cmd run live:bench -- recovery
```

Check **Live → Network** for the rerouted tile and **Performance** for the recovery report. The runner requires logged loss, reassignment to a different device, and a verified return before it records recovery. One recovery trial checks the mechanism. Repeat with a fresh invitation and a different output filename to characterize variability.

On 27 November 2026, revoking the Linux desktop during tile 2 caused reassignment to the Windows laptop 20 ms after the gateway recorded worker loss. The replacement result was verified and accepted 48 ms after loss. The render completed all 192 tiles with one reassignment. The laptop returned 136 tiles and the phone returned 56. The gateway completed in 2.732 s and raw assembly was ready in 2.934 s. This was one deliberate revocation using the 1024 × 768, 1200-iteration recovery preset. It measured the path after loss detection. An unannounced network outage may take longer to detect. The preset used live tile verification, and its whole-image hash was recorded without a matching direct run for this preset.

## Measurement boundaries

### Physical results on the development network

Five measured warm trials per case on 27 November 2026. Each physical run matched its direct baseline's full-image SHA-256, including across tile sizes. The two-device cohort was the Windows laptop and Android phone. The three-device cohort added a Linux desktop. Every named worker contributed tiles in every measured trial.

| Case | Direct WASM | One Wasimoff worker | Laptop + phone | Laptop + phone + desktop | Three vs. one Wasimoff |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full set, 64 px | 48.2 ms | 453.9 ms | 506.3 ms | 380.2 ms | 1.19× |
| Full set, 32 px | 83.9 ms | 1445.6 ms | 1567.1 ms | 1255.2 ms | 1.15× |
| Seahorse valley, 64 px | 483.6 ms | 1110.6 ms | 1241.3 ms | 939.2 ms | 1.18× |
| Seahorse valley, 32 px | 605.9 ms | 3383.2 ms | 4024.0 ms | 3005.1 ms | 1.13× |

Values are medians for the raw-ready boundaries below. Two devices were slower than one broker worker in all four cases. Adding the desktop reduced broker time in every case. Direct local execution remained faster than all broker configurations. The heavier 64 px case on three devices completed about 262,000 pixels/s and accepted 141 laptop tiles, 75 phone tiles, and 84 desktop tiles across five trials.

The lighter full-set workload spent less time executing a tile than in the measured transport estimate alone. In the one-worker, 64 px runs, mean tile execution was 1.33 ms, mean transport estimate was 3.89 ms, and mean persistence was 1.62 ms. Smaller tiles generated many more round trips and commits for the same image. Keep 64 px as the current default. Benchmark larger tiles and fewer per-tile commits before attributing the bottleneck to compute scheduling.

These are descriptive results for one heterogeneous cohort on one LAN. Cohort blocks were run sequentially, so changes in network conditions and worker speed can affect comparisons. Chrome reported an untrusted certificate indicator on the desktop during this LAN experiment. The results establish physical execution and output parity. Trusted off-network hosting is a separate test.

| Measure | Boundary |
| --- | --- |
| Direct raw-ready time | First local submission through assembly of the full escape-count plane. One sequential browser worker. |
| Broker raw-ready time | Gateway job elapsed time plus retrieval and assembly of accepted raw tiles on the operator loopback path, as measured by the command-line runner. |
| Broker service time | Gateway submission through final accepted tile. Useful alongside raw-ready time. |
| Speedup | Median baseline raw-ready time divided by candidate median. Compare identical input and full-output hash. |
| Throughput | Image pixels per second. Tile throughput alone is not comparable across different tile edges. |
| Phase timings | Broker queue, browser WASM execution, transport estimate, verification, and persistence. Phase sums overlap across workers. They are not a wall-clock decomposition. The transport estimate includes framing and callbacks. |
| Contribution | Distinct accepted tiles by each browser. Raw per-trial stage sums, sample counts, message bytes and gateway RTT are retained. |

The paired baselines hold scene, dimensions, iteration cap and tile edge constant for each comparison. Changing the tile edge must preserve the full-image SHA-256. Timed intervals exclude initial page navigation, initial kernel download, PNG encoding, SHA-256 checks, and the warm-up run. The runner assembles broker results after completion for a consistent lower-level measurement. Interactive preview timing is a different measurement.

Reports are written under `.live/benchmarks`. Open **Live → Performance → Benchmark comparison** to view them. Reports with a failure are retained for analysis and omitted from the comparison. A few warm runs on one host do not establish behavior on a different CPU, another network, or over long sessions.
