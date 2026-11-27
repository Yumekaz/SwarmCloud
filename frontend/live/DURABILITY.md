# Phase 4C durable execution and verification

## Recovery contract

The gateway writes a per-unit lease before forwarding a Wasimoff assignment or starting local CPU work. The database binds the lease to job, unit, worker, a unique attempt token and an expiry time. Wasimoff still decides dispatch and normally retries provider disconnections. Gateway retries are bounded and use a new request reference. A live reply must match its pending WebSocket sequence, broker task ID and reference. Verification and the terminal write are fenced again, and the terminal transaction checks the unexpired lease and job revision before accepting bytes. A unique job/unit key prevents a second accepted output. Raw bytes, ordinal, statistical state and the acceptance event commit together under SQLite WAL with full synchronization.

The private Go broker is disposable. After its loss, browser providers reopen their private connections while their existing sharing session is valid, and the gateway retries unresolved RPCs. A gateway restart invalidates old leases. It keeps the same job ID, configuration, committed bytes and ordinals and resumes unfinished work from SQLite. Browser compute requires explicit consent after gateway restart. When capacity is absent, the job shows **Waiting to resume** and can be cancelled. A waiting job reserves its cluster. Recovery has a 15-minute window from the first interruption and at most eight resume cycles. The job has 90 seconds of active execution time, with the last committed active time recovered after a crash. A process can lose uncheckpointed time and unaccepted work. A pending cancellation becomes terminal after restart.

Adaptive jobs initially use the selected provider limits. If a participant drops, the broker can retry with the rest of the consenting pool. Resumed jobs also use available consented capacity. Neither path changes seeded coverage or partition geometry. Local CPU worker failure gets a fresh local lane and one immediate retry. Browser CPU stalls are bounded by the task deadline and may retire the still-pending provider connection. GPU device loss uses the existing CPU fallback when consent and ownership remain valid.

## Trust model

BOINC compares replicated work before designating a canonical result. SwarmCloud borrows selective replication, then compares a sample against a trusted host replay instead of taking a voting quorum from multiple browser identities. Browser output is always checked for assignment identity, canonical byte encoding, length and allowed values. After receipt, the gateway draws three unpredictable extra Mandelbrot pixels or a second distinct Monte Carlo replication. It also selects each remote result for redundant execution with 5% probability. A separate serial host worker replays a full tile, a full batch of up to 128 replications, or a randomly selected contiguous 64-replication slice of a larger batch. Exact byte equality is required for the checked range. The browser never receives the audit decision or indices. Private benchmarking can compare the old sampling policy in an IPC-managed, HTTP loopback-only gateway.

Confirmed invalid outputs consume the job's verification retry budget, with one retry and CPU execution on a retried GPU job. Three invalid results on the same admitted identity trigger a 15-minute sharing block. The operator can see valid and invalid result counts. Disconnects and transport failures are not counted as confirmed numerical faults. Frame and reply rules bound message sizes and trace lengths, and closed, expired or revoked sessions cannot start new assignments. LAN deployments with a local operator listener enforce the same operator/guest route split as the hosted proxy. Invitations are still single-use and time-limited. At most 32 outstanding invites per cluster may be issued, and the operator can clear unused invites.

Selective checking has a nonzero probability of accepting sparse wrong results. A hostile guest can change its browser runtime and lie in performance traces. A host replay adjudicates disputed output independently of browser identity, but this design does not prove every result, implement full quorum validation, or establish public multi-tenant trust. The gateway and its benchmark telemetry should be used with invited participants. Browser counts and time records are operational measurements, not attestation.

[BOINC platform paper](https://boinc.berkeley.edu/boinc_a_platform_for_volunteer_computing.pdf) · [Lease and redelivery semantics](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)

## Reproduce

From `frontend`, use `npm run live:prepare`, `npm run build`, `npm run live:test:unit`, `npm run live:test`, `npm run live:test:render`, and `npm run live:test:gpu`. The render test uses a temporary database and its own child gateway and broker. It interrupts a gateway and a broker mid-workload, exercises cancellation and rejects invalid results. The GPU test needs a hardware adapter and injects device loss in an isolated browser.

The overhead control keeps durable leases active in both runs, and switches sampling policy only. Use the Phase 4B baseline from the same machine for output parity. Set a distinct output for each block. Raw evidence sits in the ignored `.live/phase-4c` directory.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'webgpu'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
$env:SWARMCLOUD_BENCH_LOCAL = '0'
$env:SWARMCLOUD_BENCH_BASELINE = '.live/phase-4b/gpu-baseline.json'
$env:SWARMCLOUD_BENCH_REPEATS = '5'
foreach ($mode in @('legacy','strong')) {
  $env:SWARMCLOUD_VERIFICATION = $mode
  $env:SWARMCLOUD_BENCH_OUTPUT = ".live/phase-4c/verification-$mode.json"
  npm.cmd run live:bench -- baseline
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
```

## Laptop overhead

Five warm runs per cell, medians in milliseconds. This was the first implementation, with full replays even on heavy batches. The test was blocked by policy, with legacy then strong, so run-to-run CPU variation is included. Every result matched the earlier direct hash. These numbers do not isolate the cost of leases by subtraction. The separate lease column is direct instrumentation, reported as the median trial's mean write cost.

| Case | Legacy verification | Strong verification | Mean lease write, strong | Full trusted replays in strong block |
| --- | ---: | ---: | ---: | ---: |
| Standard / 128 | 221 | 180 | 1.00 | 9 |
| Long / 256 | 1,050 | 1,025 | 1.05 | 4 |
| Long / 512 | 1,087 | 1,252 | 1.00 | 3 |
| Extended / 512 | 1,973 | 2,084 | 1.06 | 6 |

The Extended median increased by 5.6% and the Long/512 median by 15.2%. Smaller cases showed overlapping ranges and lower medians in the strong block, which is not evidence that extra verification makes execution faster. Replay and lease timings overlap other work. For Extended, the median trial's mean verification span was 29.7 ms per batch with strong checks versus 1.9 ms with legacy checks. A full replay can delay acceptance even when it runs off the gateway event loop.

## Physical recheck

The two physical rounds used the Phase 4B Extended case (16,384 replications, 512/batch) and the same LAN cohort. The Ryzen laptop and Android phone opted in to WebGPU while the Linux desktop used CPU. Both rounds alternated four methods and timed seven warm trials per method. Every result matched the Phase 4B CPU hash. The benchmark used pinned kernels and unchanged input parameters. The comparison between rounds is descriptive because the rounds ran at different times and did not control temperature continuously.

| Physical benchmark round | Three devices, CPU only | Three devices, CPU + WebGPU | Direct Radeon | Direct CPU, 16 threads |
| --- | ---: | ---: | ---: | ---: |
| Full replay of selected batches | 2,454 ms | 1,806 ms | 1,731 ms | 1,550 ms |
| Bounded replay of large batches | 1,572 ms | 1,427 ms | 1,699 ms | 1,479 ms |

Full trusted replays removed the prior lead over fully parallel local CPU. The bounded version finished about 9.2% sooner than the distributed CPU-only median and 3.6% sooner than direct CPU. It beat direct CPU in five of seven same-session pairs, versus one of seven with full replay. The bounded mixed runs used 8–9 GPU batches of 32, and all three devices contributed. The 14 selected partial replays in the second mixed block used 1.20 s total trusted CPU execution over seven jobs, versus 7.98 s for 13 selected full replays in the first block. This is a throughput/coverage trade-off. A randomized partial replay has less coverage than checking all 512 replications. The new lead over direct CPU is modest and does not reproduce the full Phase 4B margin.

Reproduce via the [Phase 4B physical benchmark command](./WEBGPU.md#reproduce-the-gpu-comparison) with `SWARMCLOUD_BENCH_CASE='extended-512'`, `SWARMCLOUD_BENCH_REPEATS='7'`, and a new output path under `.live/phase-4c`. The physical devices supplied performance evidence. Gateway, broker, CPU-lane and GPU fault injection used isolated browser processes on the laptop.

The final gateway fault fixture preserved five committed tiles and finished all 192 under the original job ID after one browser explicitly consented again. The private broker restart fixture finished all 128 batches of a 2,048-replication simulation. Another test terminated a live gateway CPU lane and confirmed its batch was retried. The WebGPU test forced device loss and accepted all 16 batches through CPU with a byte-for-byte comparison. The operator/browser tests also exercised credential revocation, invitation expiry and revocation, and isolation. The production build, 16 unit tests and the three browser acceptance suites passed. Evidence is under `.live/phase-4c/release-render`, `verified-worker` and `verified-gpu`.

## Public deployment limits

Use one gateway per SQLite database. The checkpoint applies to supported render and simulation workloads. The short reference-route diagnostic is still ephemeral. This is not multi-host failover or seamless continuation of a computation mid-instruction. Production supervision should terminate the gateway's process tree, since a hard kill can leave its old loopback broker running. Protect the operator listener and SQLite directory, back up the database with SQLite-aware tooling, and use a trusted TLS endpoint. A public service still needs independent abuse controls, shared admission limits across replicas if replicas are introduced, and operator identity management beyond a workstation key. Browser background throttling, WAN faults and long-running thermal behavior need dedicated tests.
