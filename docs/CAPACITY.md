# Phase 3D CPU capacity study

## Sharing controls and limits

Select **CPU slots** on the invited browser, confirm the displayed limit with the consent checkbox, and start sharing. Pause to change the limit, then confirm the updated consent and resume. Stop ends the active pool and clears consent. Reloading after a gateway restart requires consent again. The topology inspector shows the selected limit, reported slot count and current assignments. During an active job, use the Workloads assignment table for the complete tile history.

Phones default to one slot. A recognized phone or tablet may opt in to two when it reports at least four logical processors and does not report less than 4 GiB of browser-visible memory. Computers with at least eight reported logical processors and sufficient or unknown memory default to two, otherwise one. Their upper limit is 12, with at least one reported thread reserved where possible. A reported memory estimate below 4 GiB caps a computer at two. Unknown browser types stay at one. These are browser-reported hints, which may be reduced for privacy or miss hardware constraints. They are not processor or memory benchmarks.

SwarmCloud creates the existing `WasiWorkerPool` via Wasimoff's `scale()` before advertising the pool. Wasimoff remains responsible for assigning and reassigning tasks. The gateway independently enforces the consented limit on resource frames and outstanding assignments and tracks each reply by Wasimoff sequence. A disconnection marks only the lost connection's outstanding tiles for retry. Verified tiles, persistence batching, job deadlines and late-result fencing remain in the existing path. Fan-out is fixed when a render starts, with a ceiling of 24. The new capacity input does not change the trusted-module allowlist.

## Reproduce the benchmarks

Start from the repository root after `npm ci`, `npm run live:prepare` and `npm run build`. Keep the laptop on AC power and the guest tabs visible. Keep other jobs idle. The first command measures one local browser sharing 12 Wasimoff slots and direct local WASM at one, four, eight and all browser-reported logical threads. The full-image hash has to agree for every trial. The suite uses the same four inputs and raw-ready measurement as Phase 3C, with one warm-up and five measured trials unless explicitly changed.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'capacity'
$env:SWARMCLOUD_BENCH_EDGES = '64,96,128'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-3d/solo-12.json'
npm.cmd run live:bench -- baseline
```

For extra laptop slot counts, set `SWARMCLOUD_BENCH_SLOTS` to `1`, `4` or `8` and choose a different filename. `SWARMCLOUD_BENCH_LOCAL='0'` skips repeating the direct runs. Set `SWARMCLOUD_BENCH_BASELINE='.live/phase-3d/solo-12.json'` to check the new runs against the first run's hashes. Clear `SWARMCLOUD_BENCH_LOCAL` to run direct measurements again.

Start the LAN gateway as documented in the live workspace guide. Admit exactly the intended three browsers. Use the same worker names and capacity in the runner as reported by the gateway. The runner checks that capacity at each trial. Keep unsuccessful runs and zero-contribution cases in the experiment record. Run `1,1,1`, `12,1,1`, and then `12,2,3` on the laptop, phone and Linux desktop, respectively, when the browser limits permit. The middle configuration isolates adding laptop slots while keeping guest budgets fixed.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3B'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,dekstop'
$env:SWARMCLOUD_BENCH_EDGES = '64,128'
$env:SWARMCLOUD_BENCH_SLOTS = '1,1,1'
$env:SWARMCLOUD_BENCH_BASELINE = '.live/phase-3d/solo-12.json'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-3d/physical-3.json'
npm.cmd run live:bench -- physical
```

Compare wall-clock raw-ready medians, pixels per second, peak simultaneous assignments per device, per-device accepted tiles, and time inside WASM divided by total slot-time. The latter is a **kernel-time fraction**, not OS CPU utilization. Some upstream traces omit execution spans. The transport estimate includes framing and gateway callbacks alongside the network. Benchmark durations exclude navigation, initial kernel loading, pool startup, hashing and PNG encoding. See [Phase 3C timing boundaries](./PERFORMANCE.md#how-to-reproduce).

## Single-machine results

The Ryzen 7 5700U laptop ran 180 measured Wasimoff trials and a fresh direct sweep. All rendered images matched the direct full-image hash for their input. Numbers are medians of five warm trials in milliseconds. Direct tests compared one, four, eight and 16 browser threads. The last column takes the fastest measured direct median for the same input across tile sizes. The 1/4/8 and 12-slot series ran in separate blocks, so small differences are descriptive.

| Input | Tile edge | 1 Wasimoff slot | 4 slots | 8 slots | 12 slots | Fastest direct |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Full set, 400 × 256 | 64 | 289.2 | 223.2 | 200.8 | 193.0 | 5.1 |
| Full set, 400 × 256 | 128 | 112.7 | 87.8 | 65.0 | 79.4 | 5.1 |
| Valley, 640 × 384 | 64 | 822.4 | 498.0 | 432.6 | 403.4 | 29.8 |
| Valley, 640 × 384 | 128 | 510.7 | 234.5 | 187.5 | 166.0 | 29.8 |
| Valley, 1024 × 768 | 64 | 2,690.2 | 1,622.9 | 1,374.3 | 1,476.2 | 123.5 |
| Valley, 1024 × 768 | 128 | 1,677.5 | 725.6 | 573.7 | 533.3 | 123.5 |
| Spiral, 1024 × 768 | 64 | 1,974.9 | 1,428.5 | 1,312.4 | 1,422.9 | 14.5 |
| Spiral, 1024 × 768 | 128 | 674.7 | 464.8 | 379.0 | 445.6 | 14.5 |

The 12-slot run also measured 96 px tiles. In table order by input, medians were 109.4, 211.7, 757.0 and 709.5 ms. Direct's best median used 16 workers for every input, with 64 px tiles for the two smaller inputs and 96 px tiles for the two larger inputs.

For the large valley at 128 px, 12 slots reached 1.47 million pixels/s, up from 469,000 on one slot. Median broker queue time per tile fell from about 20.7 ms to 0.02 ms. The transport estimate grew from 2.8 to 8.5 ms and synchronous result commit from 1.7 to 2.4 ms. Result frames totaled about 2.05 MiB per render in both cases. The measured kernel-time fraction at 12 slots was about 35% of available slot-time, with valid execution spans on 38–43 of the 48 tiles per trial. It is a lower bound on the observed time in the kernel. The full-set 128 px case frequently lacked valid worker spans at 8 and 12 slots, so its kernel-time fraction is unavailable. The benchmark does not attribute the higher transport estimate to Wi-Fi on the loopback run.

Twelve slots improved the large valley 3.15×, yet took 4.32× as long as direct local WASM. Eight slots finished the full set and large spiral faster than 12 in the measured 128 px series. More slots provide little benefit when the input exposes too few tiles or when gateway work dominates.

### Reliability and physical scope

The production build, nine unit tests and two browser acceptance suites passed. The render suite ran 3- and 2-slot pools. One interrupted browser caused three tile reassignments and the 192-tile render finished. It also checked late and duplicate replies, cancellation, restart, cluster isolation and 102,400 pixels against an independent implementation. A separate smoke check registered 17 slots across three Chrome contexts on the laptop and completed all 48 tiles, with peak assignments of 12, 2 and 3. Its phone-sized viewport exercised the one-slot default and two-slot cap. These browser tests do not measure Android thermals, responsiveness or independent physical scaling.

## Physical LAN results

The Windows laptop, Android phone and Linux desktop advertised 16, 8 and 4 logical processors, respectively. Those are browser hints. The gateway saw distinct LAN connections for the phone and desktop. Three profiles ran 120 measured trials across eight input/edge combinations. Each device contributed in every trial. Images matched the direct SHA-256 for each input, and recorded peak assignments stayed within consented limits. The laptop, phone and desktop returned 1,373, 709 and 873 tiles at 3 slots, 2,459, 231 and 265 at 14, and 1,922, 400 and 633 at 17. Adding the guests' slots increased their contribution while the laptop's limit stayed fixed at 12.

| Input | Tile edge | LAN 3 slots (1/1/1) | LAN 14 slots (12/1/1) | LAN 17 slots (12/2/3) | Fastest laptop Wasimoff at this edge |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full set, 400 × 256 | 64 | 399.3 ms | 177.9 ms | 236.6 ms | 193.0 ms |
| Full set, 400 × 256 | 128 | 174.3 ms | 77.4 ms | 166.1 ms | 65.0 ms |
| Valley, 640 × 384 | 64 | 933.7 ms | 413.7 ms | 418.9 ms | 403.4 ms |
| Valley, 640 × 384 | 128 | 402.9 ms | 214.1 ms | 159.9 ms | 166.0 ms |
| Valley, 1024 × 768 | 64 | 2,718.9 ms | 1,345.2 ms | 1,422.2 ms | 1,374.3 ms |
| Valley, 1024 × 768 | 128 | 1,205.3 ms | 500.0 ms | 469.8 ms | 533.3 ms |
| Spiral, 1024 × 768 | 64 | 2,015.0 ms | 1,313.8 ms | 1,321.5 ms | 1,312.4 ms |
| Spiral, 1024 × 768 | 128 | 716.8 ms | 442.3 ms | 403.0 ms | 379.0 ms |

On the large valley at 128 px, 17 slots delivered 1.67 million pixels/s. Median raw-ready time fell by 61% from three slots, by 6% from 14, and by 12% from the best laptop Wasimoff run. It still took 3.8× the fastest direct local result. The 17-slot trials ranged from 442 to 509 ms. Across all inputs, no tested physical configuration beat fully utilized direct WASM. More guest slots also hurt some inputs. The full-set 128 px case was slower at 17 than at 14, and the lighter spiral still favored the eight-slot laptop Wasimoff run. The 640 × 384 valley at 17 slots had one 1.38 s run at 128 px. That trial remains in the report. All configurations used five measured warm runs per case, in separate blocks on one LAN, so small gains may not replicate.

For the large valley at 128 px, the 17-slot run used about 25% of laptop, 33% of phone and 38% of desktop available slot-time inside WASM. The laptop lacked 3–9 execution spans per trial and the desktop lacked one in one trial. The phone had valid spans for all its returned tiles in those runs. The median transport estimate was about 15 ms per tile versus 8.5 ms in the 12-slot laptop run, while SQLite commit stayed near 2.5 ms per accepted result. These stage estimates help explain the gap, but do not isolate Wi-Fi or measure system-wide CPU. The phone completed all short trials at two slots. UI latency, battery drain and sustained thermals were unmeasured.

Keep the phone default at one slot. The extra capacity is useful for the heavier valley, and light jobs often favor fewer slots or local execution. Before enabling more slots by default, repeat on longer workloads, record phone responsiveness and measure how gateway callbacks and result persistence scale. Raw Phase 3D results and browser evidence are retained locally under `.live/phase-3d`.

[HTML standard on browser-reported hardware concurrency](https://html.spec.whatwg.org/multipage/workers.html#dom-navigator-hardwareconcurrency-dev) · [Dask guidance on avoiding thread oversubscription](https://docs.dask.org/en/latest/array-best-practices.html#avoid-oversubscribing-threads)
