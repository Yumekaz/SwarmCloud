# Phase 5A release audit

The release candidate includes the complete Phase 0 through 4F source. The phone and Linux PC were excluded from new experiments at the owner's request. Where the matrix names two or three browsers, those contexts run on one physical laptop unless stated otherwise. Prior LAN evidence remains available as historical evidence.

## Verification matrix

Passed means the supported path was exercised. Fixed means the audit changed the corresponding code or fixture and verified the affected path. Unverified records excluded equipment or workflows outside the test coverage. Failed attempts are recorded below.

| Phase and surface | Inventory and verification | Status |
| --- | --- | --- |
| 0 · upstream runtime | Pinned Wasimoff Go broker, its browser pool, generated provider, trusted kernel digests, private worker WebSocket, reference result 38.57884543. Integration suite executed a real task. | Passed |
| 1A–1C · public site | Hero, animated cloud, story and tile sections, theme persistence, footer and section navigation, interactive rehearsal including disconnect, assembly and reset. Production Chrome at desktop, tablet and mobile widths. | Passed |
| 1D · application entry | Enter the swarm leads to Live. Direct navigation and reload reach the expected section. Live and Rehearsal navigation remain separate. | Passed |
| 2A · workspace | Network, Devices, Workloads, Performance and Activity in Live and Rehearsal. Route rendering, headings, responsive content, theme persistence and native controls. | Passed |
| 2B · topology | Map fit, keyboard zoom, expand, fullscreen and restore, node inspection, connected/recovery events and worker ownership. | Passed |
| 2C · operator | Operator authentication, cluster creation and selection, one-use QR invitation, dialog Escape/focus, invitation clearing and sign-out invalidating the session. | Passed |
| 2C · worker | Join, capability detection, trusted-kernel downloads, multi-slot consent, pause, stop, reconnect, revocation and stale-client rejection. Sharing was exercised in real local browser contexts. | Passed |
| 2C · independent hardware | Same-LAN phone, Linux desktop, trust setup on a newly configured independent device, WAN clients and long background tab sessions. Phase 4F's three-device tests remain historical. | Unverified in 5A |
| 2D · Mandelbrot | Parameters, distinct tiles, 102,400 independently verified pixels, incremental canvas paint, worker contribution, history, timings and PNG download. | Passed |
| 3A · control and persistence | Deadline, cancellation, late and duplicate replies, versioned results, binary paging, ownership, committed history, hard gateway restart and broker restart. | Passed |
| 3B–3D · tuning and capacity | Slot-bound resource sharing, direct parallel WASM and two-browser fixed CPU comparison, independent physical experiments kept separate. | Passed on one laptop |
| 3E · Queue risk | Seeded batches, progressive statistics, independent FCFS oracle, statistical JSON, cancellation, attempts and exact output equality across CPU routes. | Passed |
| 4A · Adaptive | Local and distributed plans, participant caps, selected-worker loss and plan expansion, prediction, observed duration and decision regret. Replaced timing-dependent disconnect with an outstanding reply. | Fixed |
| 4B · Radeon WebGPU | Hardware provider self-test, CPU and WGSL contributions within a job, exact result equality, injected device loss and CPU fallback. | Passed on laptop |
| 4C · verification and isolation | Malformed result rejection, temporary worker block, lease and revision fencing, sampled replay and durable acceptance, admission and cluster isolation. | Passed within the stated trust model |
| 4D · path tracing | Bounded scene inputs, progressive GPU-free render, persistent chunks, progress after gateway restart, export equal to direct WASM and cancellation. | Passed |
| 4E · visibility and evidence | Header/sidebar, light and dark layouts, filtered timeline, recovery, inspection and download paths. Benchmark session separates archived policy, cohort, revision and runtime reports. | Fixed |
| 4F · game/observatory | Playable WebGL scene, movement, edits, saved seed, chunk hash and ownership, local and swarm execution, simulated disconnect of a real browser worker, export and existing-workload links. Frame statistics now include slow foreground frames. | Fixed |
| Accessibility and compatibility limits | Keyboard, reduced-motion layout, focus handling and 320–1440 px Chrome viewport checks were exercised. Screen-reader speech, physical touch and multi-browser functional equivalence still require separate coverage. | Unverified for excluded cases |
| Long-run operation | Browser suspension across OSs, overnight memory and thermal profiling, public operator identity and abuse controls, cross-host failover and live deployment. | Unverified |

### Routes and API map

| Surface | Inventory |
| --- | --- |
| Public and guest | /, /join, /craft-world (same-origin frame), and static assets. The runtime assets expose the prepared provider, allowlisted worker modules and the public gameplay WASM only. |
| Rehearsal | /workspace and its devices, workloads, performance and activity sections, with local cluster configuration and simulated jobs. |
| Live | /workspace/live and its devices, workloads, performance and activity sections. Cluster state, admission, configuration, progress, performance records and events are real in this mode. |
| Playground | /workspace/playground and its embedded world. Biome, seed, graphics, sky, render distance, Local/Swarm/Adaptive, fullscreen, camp reset, block editing, ownership inspection, comparison and export. |
| Owner API | /owner, /owner/signout, /clusters, /clusters/:id followed by events, invite, clear-invites, run or revoke. Benchmark reports and direct reference kernels also require owner authorization. |
| Workload API | /clusters/:id/renders, /clusters/:id/renders/:job and the tiles, events, timings.json, cancel, image.png and simulation.json resources. Typed/validated workload inputs cover Mandelbrot, Queue risk, path tracing and terrain windows. |
| Guest API | /join, /device, /sharing, /sharing/gpu, the five consent-gated trusted kernel resources and the worker WebSocket. |

Source landmarks are [gateway routing](../backend/server.mjs), [worker protocol](../backend/worker-socket.mjs), [execution and verification](../backend/renders.mjs), [persistence](../backend/render-store.mjs), [planner](../backend/strategy.mjs), [workspace routes](../frontend/app/workspace), [world frame and controls](../frontend/app/craft-world), and [Playground](../frontend/app/workspace/playground). The matrix records exercised behavior. It does not imply exhaustive combinations of every control, browser or workload parameter.

## Defect and failed-attempt record

| Observation | Resolution and evidence |
| --- | --- |
| Published Ubuntu runner used Ubuntu 26.04, unsupported by the pinned Playwright build. | Pin Ubuntu 24.04, Windows Server 2022 and Node 22.20.0. Check the new clean runner results separately from the historical run. |
| Published Windows Adaptive test could arm its fake disconnect after the last dispatch. | Hold actual replies, identify the assigned worker, close its live socket and assert a stored interruption. Both runners passed the render suite on the first candidate after the fix. |
| First candidate Ubuntu run timed out before emitting SwarmCraft p95. | Report after 120 frames or a measured time window with at least eight intervals. Include slow foreground frames and reset samples on visibility changes. |
| First candidate Windows SwarmCraft test missed the expected handoff. | Hold the first actual terrain replies and choose the departing browser only after observing a pending reply. Leave the survivor running and check the recorded loss and reassignment. |
| Windows CI saw the verified handoff but slow background streaming could leave the window using the designed local fallback. | Bound the fixture's view distance. Match the loss, reassignment and persisted return of the exact interrupted chunk. Then verify the stage stays playable and that closing it releases the broker. Full-window output parity is checked separately. |
| Parallel manual QA on a fixed port exposed an isolated test reading the wrong gateway's HTTP response. | Require readiness through the specific child process's IPC connection. A bind error now terminates that child with a clear diagnostic. |
| Performance highlighted earlier results while omitting later verification rounds. | Use one session per chart. Load earlier, full and bounded policy sessions and the archived laptop study. Old records without exact revisions say “unrecorded.” No cross-session winner is shown. |
| Firefox's CSS select arrow could overlap the cluster name. | Reserve end padding in the fallback select. |
| No first-party license or served font notices. | Applied approved MIT license for Yumekaz. Added supplied font notices and a component-level redistribution review. |

The local evidence root is .live/phase-5a. It contains screenshots, test logs and temporary fixture data. Keep raw credentials, invites, databases and local evidence private.

Local checks covered the production build, type generation, 19 unit tests, admission and lifecycle, rendering, gameplay, hardware WebGPU and injected CPU fallback. A separate Chrome pass checked 13 routes in two themes at four widths (104 checks). The HTTPS guest and loopback operator split passed without physical guests. Firefox 148 exercised reduced-motion entry, the live network and benchmark sessions at phone width. A four-cycle gameplay teardown test returned to zero child frames every time. The parent renderer heap after explicit GC rose from 5.68 MiB after the first close to 6.03 MiB after the fourth. This short check cannot establish long-run memory stability or account for GPU memory.

## Crossover and cost results

The laptop study used the Ryzen 7 5700U and real Radeon WebGPU. Both policy sessions used two isolated browser contexts on the same host with 6+6 consented browser slots. Direct WASM used all 16 reported threads. A balanced four-method order was repeated twice for each unseen input and each policy. The earlier tuning motivated 128 and 512 fixed batches. These factors were chosen in advance of the 5A trial. Results are median milliseconds to raw results.

| Policy and input | Direct WASM | Fixed CPU | Mixed CPU/GPU | Adaptive |
| --- | ---: | ---: | ---: | ---: |
| Strong, short 2,304 × 8,192 | 60.9 | 200.7 | 213.2 | 162.9 |
| Strong, heavy 12,288 × 32,768 | 1,148.1 | 1,431.8 | 1,309.9 | 1,747.6 |
| Legacy control, short | 65.3 | 189.6 | 194.8 | 306.3 |
| Legacy control, heavy | 1,175.9 | 1,384.8 | 1,279.3 | 1,623.3 |

All 128 warm observations matched the exact seed-ordered hash for their input. Mixed bested Fixed CPU on the heavy input under both policies, but it lost all eight paired trials to direct execution in both sessions. Under strong verification the heavy mixed/direct median paired ratio was 1.137 with a descriptive paired interval of 1.109–1.155. Adaptive chose distributed on all eight strong heavy trials. Its median absolute service prediction error was 52.3%, and median regret to the best measured option within each block was 50.3%. The direct comparator consistently won and the gateway-local policy has different persistence and worker-pool costs. Adaptive should remain opt-in.

The median of each trial's mean heavy mixed verification span was 4.38 ms per batch under Strong and 1.71 ms under Legacy. The mean residual transfer estimate in the median Strong mixed trial was 5.54 ms per batch and the corresponding commit statistic was 2.58 ms. Work overlaps. These stage statistics do not add directly to elapsed time. Strong then Legacy used separate sessions. Policy, load, thermal state and warm history were not randomized between them, so the observed wall-clock difference cannot isolate verification overhead.

The warm sessions also recorded gateway readiness, direct worker and module preparation (212–231 ms), and consent-to-provider registration (749–1,530 ms). The archived strong session used clean commit 0dcf232. The legacy session recorded a dirty working tree while analysis and documentation were being added. The measured execution sources and prepared kernels were the same.

### Cold-process heavy case

Four balanced blocks started a fresh gateway, database and Chrome process for every observation. Medians are milliseconds. Total is the median of complete observations, so it can differ from the sum of component medians.

| Method | Setup | First raw results after setup | Total |
| --- | ---: | ---: | ---: |
| Direct browser WASM | 2,380.8 | 1,129.3 | 3,512.1 |
| Fixed CPU | 4,318.2 | 1,570.9 | 5,895.9 |
| Mixed CPU/GPU | 5,239.6 | 1,222.3 | 6,454.6 |
| Adaptive | 5,055.4 | 1,245.0 | 6,333.4 |

All 16 observations matched the heavy output hash. Automated setup includes browser and gateway boot, admission and pool creation where applicable. The mixed and Adaptive setup also includes GPU preflight, and both recorded GPU work. Browser and gateway processes were cold. OS caches and hardware temperature were uncontrolled. These costs belong to a fresh lab setup. A job submitted to an already sharing cluster has a different starting boundary. [Cold trial archive](benchmark-evidence/phase-5a/cold-process.json) · [Cold runner](../backend/benchmarks/cold-lab.mjs)

Expected SHA-256 values for the short and heavy outputs respectively are 90cae8c1275c9886288869cb33cb01928c57dc2231fd53f99ac9303dc56e3828 and d37e7668be5557bcf3aa658389ea92b0c3f0ebec73f10df0caea045d12e83605. [Sanitized trial-level archive](benchmark-evidence/phase-5a) · [Reproduction commands](REPRODUCE.md) · [Analysis script](../backend/benchmarks/analyze-lab.mjs)

## Release boundaries

See [third-party and distribution notes](THIRD-PARTY.md) before packaging a release. The lockfile's production npm audit reported zero known advisories at the time of the audit. That result covers neither all downloaded upstream build dependencies nor a security audit. The gateway still assumes one trusted workstation operator, one SQLite writer, an invitation-controlled set of peers, sampled verification and private broker access.

An independent human reproduction on different hardware remains a distinct gate from runner automation. The second physical benchmark cohort was intentionally left out. Do not generalize the same-host data to WAN behavior, a multi-host speedup or actual device thermals. Public hosting and Phase 5B are outside this audit.
