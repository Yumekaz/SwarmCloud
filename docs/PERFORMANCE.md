# Phase 3C performance study

## How to reproduce

Use the pinned Wasimoff checkout and prepared browser runtime. Run `npm ci`, `npm run live:prepare`, and `npm run build` from the repository root. Keep the host on AC power, avoid other compute jobs, and keep physical worker tabs visible. Run all commands from the repository root.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'optimization'
$env:SWARMCLOUD_BENCH_EDGES = '64,96,128'
$env:SWARMCLOUD_BENCH_STAGE = 'Optimized'
npm.cmd run live:bench -- baseline
```

The suite renders four fixed inputs across the requested tile edges. Each method and case gets one warm-up and five timed trials by default. The measured method order rotates between trials. Use `SWARMCLOUD_BENCH_REPEATS` to change the repeat count and `SWARMCLOUD_BENCH_OUTPUT` to retain each variant separately. For the control, keep the kernel and input fixed, use `SWARMCLOUD_BENCH_EDGES='64'`, `SWARMCLOUD_RENDER_BATCH='0'` and `SWARMCLOUD_BENCH_FORMAT='json'`. Then change only `SWARMCLOUD_RENDER_BATCH` to `1` to measure dispatch batching. Compare the same 64 px case with `SWARMCLOUD_BENCH_FORMAT='binary'` to measure tile collection. Compare 64, 96 and 128 px using the same format and persistence setting. Restart the gateway after changing persistence settings.

The baseline sweeps one, four, eight and all browser-reported logical threads on this host. Each local worker reuses an instance of the same hash-verified WASM module with a minimal in-process WASI host and transfers its output back to the renderer. The broker worker uses the original Wasimoff provider, with one slot per browser. The fastest measured median is the local comparison point. Full SHA-256 equality is required across methods, repetition and tile sizes for each input. It is checked outside timing. Outputs are the same little-endian escape counts used for progressive previews and PNGs.

For a physical cohort, start the gateway using the existing LAN procedure. Make a cluster, admit each device with a distinct name, then explicitly start compute sharing. Put the same names in `SWARMCLOUD_BENCH_WORKERS` and set `SWARMCLOUD_BENCH_CLUSTER`. Leave `SWARMCLOUD_BENCH_SUITE` and edge list set as in the baseline. By default the runner loads the hashes from `.live/phase-3c/baseline.json`. Override with `SWARMCLOUD_BENCH_BASELINE` if needed, and retain each physical cohort using a different output filename.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3C'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,desktop'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-3c/physical-three.json'
npm.cmd run live:bench -- physical
```

Use the same outputs and timing boundaries described in [Phase 3B](./BENCHMARKS.md#measurement-boundaries). Broker raw-ready time adds job service time and operator collection/assembly time. It excludes runner poll detection latency, as well as initial navigation, worker and kernel loading, hashing and PNG encoding. Local raw-ready time includes dispatch to browser workers and assembling their output. These timings do not measure time to last painted pixel. JSON/binary body sizes exclude HTTP headers and packet overhead. The Wasimoff worker-link byte count still includes its JSON envelope and base64 output. The transport estimate is a residual across gateway callbacks, Wasimoff and the provider. It cannot isolate Wi-Fi. Work phases overlap. Worker execution time divided by the available slot-time estimates time spent inside the kernel, rather than OS CPU utilization.

## Results on the Ryzen 7 5700U

Each cell uses five warm trials. Control and batching used the same build, tile geometry and JSON transfer. A separate pre-change run on the Phase 3B engine provides historical context. The 1024 × 768 spiral case varied noticeably between the historical run and control, so use the same-build control to attribute effects.

| 64 px input | Control SQLite writes | Batched SQLite writes | Control raw-ready | Batched raw-ready |
| --- | ---: | ---: | ---: | ---: |
| Full set, 400 × 256 | 59 | 31 | 404.7 ms | 386.9 ms |
| Valley, 640 × 384 | 123 | 65 | 1,064.4 ms | 1,030.0 ms |
| Valley, 1024 × 768 | 387 | 201 | 3,818.0 ms | 3,344.6 ms |
| Spiral, 1024 × 768 | 387 | 201 | 2,725.4 ms | 2,412.8 ms |

In the large valley control, the median trial's mean per tile was about 8.12 ms in WASM, 4.00 ms waiting in the broker, 3.03 ms estimated transport, and 2.29 ms in the result commit. Gateway parsing of the HTTP reply JSON was 0.05 ms per tile. The one provider spent about 43% of available slot-time inside the kernel for this input and about 9% for the spiral. The spiral has the same image dimensions and iteration cap as the large valley, yet many pixels escape early. Image dimensions and maximum iterations alone are poor predictors of compute cost.

| Input | One Wasimoff worker, 64 px | 96 px | 128 px | Reduction, 64 → 128 px |
| --- | ---: | ---: | ---: | ---: |
| Full set, 400 × 256 | 398.3 ms | 213.8 ms | 141.3 ms | 65% |
| Valley, 640 × 384 | 996.2 ms | 723.8 ms | 609.4 ms | 39% |
| Valley, 1024 × 768 | 3,303.6 ms | 2,439.5 ms | 2,077.4 ms | 37% |
| Spiral, 1024 × 768 | 2,338.0 ms | 1,304.5 ms | 934.2 ms | 60% |

For the 1024 × 768 results at 64 px, binary collection removed 530,676 response-body bytes (25.2%) per render. The large valley's median collection/assembly time moved from 222.4 ms with JSON to 177.2 ms with binary. This was a separate run, so the timing difference includes run variation. Per-worker traffic still carries the original Wasimoff envelopes. Raising the edge from 64 to 128 reduced the large cases from 192 to 48 assignments and raised the large valley's single-slot time inside WASM from about 49% to 77%. Large tiles also increase the cost of retrying a tile and can reduce available parallel work or delay the preview.

## Physical LAN and crossover

The Windows laptop, Android phone and Linux desktop ran 60 measured trials across 12 cases. Each device returned distinct tiles in every trial. All images matched both the optimized direct baseline and the original 64 px engine output. Across the three-device report the laptop returned 1,885 tiles, the phone 957, and the Linux desktop 1,208 (shown as `dekstop` in the report).

| Input | Fastest direct parallel median | One Wasimoff worker, 128 px | Three devices, 64 px | Three devices, 96 px | Three devices, 128 px |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full set, 400 × 256 | 4.9 ms | 141.3 ms | 349.9 ms | 219.4 ms | 149.7 ms |
| Valley, 640 × 384 | 57.6 ms | 609.4 ms | 954.6 ms | 602.3 ms | 453.4 ms |
| Valley, 1024 × 768 | 134.8 ms | 2,077.4 ms | 3,088.9 ms | 1,813.7 ms | 1,321.5 ms |
| Spiral, 1024 × 768 | 31.3 ms | 934.2 ms | 2,479.8 ms | 1,260.1 ms | 845.1 ms |

The direct column uses the fastest median from the optimized sweep and the extra 32 px check. Sixteen local workers won all four comparisons. The large valley used 64 px for its fastest direct result and 128 px for its fastest distributed result. The swarm's 1,321.5 ms beat the same-edge 1,573.3 ms single-thread run and was 1.57× faster than one Wasimoff worker. It took 9.8× as long as the fastest parallel local result. No tested input crossed over against the parallel laptop baseline. A separate same-size 64 px comparison with historical Phase 3B LAN runs was mixed. Full set improved from 380.2 to 349.9 ms and the smaller valley moved from 939.2 to 954.6 ms. The large gains came from changing tile granularity. The historical LAN sessions ran at different times and do not isolate individual changes.

The large valley's 128 px physical run used roughly half of available slot-time inside WASM, up from 31% at 64 px. The transport estimate was about 13 ms per tile at 128 px, versus 3.4 ms through one local broker worker. That estimate includes gateway and provider work. One slot per device limits the physical cohort to three concurrent tiles. The direct browser can use the laptop's 16 logical threads. A fixed, explicitly opted-in multi-slot experiment would test the compute-throughput ceiling next. Re-measure the provider path before switching its protocol or rewriting scheduling. The small JSON parse cost does not justify either change on its own.

Raw reports are available locally in `.live/phase-3c`, including the original engine, control, batched JSON, optimized, extra 32 px and physical runs. The gateway build and browser acceptance tests separately cover cancellation, sampled verification, duplicate replies, worker loss, cluster isolation and restart. The physical sweep measured warm execution on one LAN. It did not repeat the Phase 3B physical fault injection or characterize WAN behavior.

[Ray on task granularity](https://docs.ray.io/en/latest/ray-core/patterns/too-fine-grained-tasks.html) · [SQLite on grouping writes in transactions](https://www.sqlite.org/faq.html#q19)

## Design boundaries

- Larger tiles keep the same scene and pixel arithmetic. Geometry and return size remain bounded by the selected preset. The 64 px default preserves finer progressive updates and work balance until a general default can be justified.
- Routine dispatch changes may share a durable transaction with a later result or event, or flush after a 16 ms timer. Accepted verified tiles, job detail and activity commit together. Cancellation and worker-loss events flush immediately. SQLite stays on WAL with full synchronization. A restart preserves accepted tiles and fences all outstanding assignments.
- Binary tile pages serve the operator preview through the same cluster authorization, cursor and page limit as JSON. This reduces Base64 encoding and parsing for the operator without changing the pinned Wasimoff broker, its worker protocol, retry ownership or one-slot sharing policy.
