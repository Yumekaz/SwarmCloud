# SwarmCloud live workspace

The live workspace at `/workspace/live` uses the pinned Wasimoff broker and browser worker pool. The workspace sidebar follows the selected Live or Rehearsal mode. Live Workloads, Performance and Activity have their own URLs, and the browser remembers the selected cluster for the current tab.

## Start from a fresh clone

Install Git, Node 22.20 or newer, Go 1.24 or newer, and Corepack. On hosts where Corepack is packaged separately, install it before running setup. The first setup downloads upstream build dependencies. If using portable Go, set `SWARMCLOUD_GO` to its executable path.

From the clone's `frontend` directory on Windows:

```powershell
npm.cmd ci
npm.cmd run live:setup
npm.cmd run build
npm.cmd run live:start
```

Open [the loopback live workspace](http://127.0.0.1:3000/workspace/live). The gateway prints the path to its locally generated operator key, normally `.live\operator-key.txt`. Open the file locally and paste the key into Operator sign-in. Create a cluster and select **Create invite**. Open the invitation in a browser tab, enter a device name, check the consent box, and select **Start sharing**. Select **Run reference task** when the owner view shows an available slot. The verified route distance displays as `38.57884543`.

On Linux, use `npm` in place of `npm.cmd`. Setup checks out the pinned Wasimoff revision under `.live/wasimoff`, installs its locked web dependencies, checks the reference WASM hash, and builds a broker for the host OS. It does not need the `research/` directory. Keep `.live/` private. It holds the checkout, builds, database, credentials, and any local TLS material.

If package downloads report a certificate-chain error on a network that inspects HTTPS, configure Node to use the network's approved CA. If Windows already trusts that CA, set `$env:NODE_OPTIONS = '--use-system-ca'` in the setup terminal and retry. Package downloads remain certificate-verified.

## Invite guests over trusted HTTPS

Choose a public HTTPS hostname you control. For a home laptop behind a router, create a named outbound tunnel and route that hostname to `http://127.0.0.1:3100`. For a server with an HTTPS reverse proxy, route the same hostname to that upstream. In either case preserve the public Host header and WebSocket upgrades. Point the proxy at port 3100 and keep the operator listener on port 3000. [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) · [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Start the gateway from a fresh terminal:

```powershell
$env:SWARMCLOUD_ORIGIN = 'https://swarm.example.com'
$env:SWARMCLOUD_PROXY_PORT = '3100'
$env:SWARMCLOUD_OPERATOR_LOOPBACK_PORT = '3000'
npm.cmd run live:start
```

The proxy terminates HTTPS. Both SwarmCloud listeners bind to loopback. Sign in at [the local operator workspace](http://127.0.0.1:3000/workspace/live) and generate a fresh invite. Guests scan the QR, accept the invitation, consent, and start sharing in their browser. They use the trusted HTTPS hostname and can join from a different network. The proxy-facing listener rejects operator endpoints. The gateway rate-limits guest invitation redemptions collectively behind a local proxy. On a hosted machine, administrators can reach the operator listener through SSH local port forwarding.

Verify from a phone using mobile data before sharing links more widely. The tunnel or proxy provider and its public hostname are configured by the host. Keep proxy caching disabled for the live API, and keep the host online while guests are sharing.

## Join with a physical phone

1. Put the laptop and phone on the same trusted Wi-Fi. Close the loopback gateway with Ctrl+C. Check the laptop IPv4 address with `ipconfig`.
2. Run `npm.cmd run live:lan -- <LAN_IPV4>`, substituting the laptop's current private IPv4 address for `<LAN_IPV4>`. This uses the installed OpenSSL and serves trusted HTTPS on port 3443 after you configure trust. It generates the local development certificate and prints its directory. If a warning or timeout prevents access, confirm laptop and phone can reach each other on the LAN and that the Windows Private-network firewall permits the gateway on TCP 3443.
3. Transfer **only** the printed `swarmcloud-ca.crt` public certificate directly to the phone and trust it for websites. On Android, look for **CA certificate** under certificate installation in Security settings. On iPhone or iPad, install the certificate profile, then enable full trust under **Settings → General → About → Certificate Trust Settings**. You can use an already trusted certificate with `SWARMCLOUD_ORIGIN`, `SWARMCLOUD_BIND`, `SWARMCLOUD_TLS_CERT` and `SWARMCLOUD_TLS_KEY` instead. [Apple certificate trust instructions](https://support.apple.com/en-us/102390) · [Android certificate settings](https://support.google.com/pixelphone/answer/2844832?hl=en)
4. Open [the loopback operator workspace](http://127.0.0.1:3000/workspace/live) on the laptop. This operator listener and the phone's HTTPS listener share the same clusters and broker processes. Select or create a cluster. To add the laptop as a worker, select **Create invite**, then **Open on this laptop**, and start sharing in that tab. Generate a fresh invitation for the phone.
5. Scan the QR on the phone with its camera. Open the link in Chrome or Safari, enter a unique device name, and tap **Join cluster**. Check the consent box, tap **Start sharing**, and keep the tab in the foreground for this test. The laptop should show a second sharing browser if the laptop itself is already contributing.
6. To verify that the phone executes a task, pause the laptop worker, leave the phone sharing, and run the reference task from the laptop operator view. The event log should name the phone in the dispatch and show the verified result. Then close the phone tab and check that its slot disappears and a disconnect event is recorded. Stop the gateway after the session and remove the test CA from the devices that trusted it.

The helper binds HTTPS to the chosen LAN interface and the laptop companion to loopback. It writes certificates and keys under ignored `.live` and leaves certificate stores and firewall rules to the operator. The ten-minute invitation is single-use. Generate a new one if it has expired or was already redeemed. On this laptop Avast replaced the HTTPS certificate in local client connections. The loopback companion lets the laptop operate and share in the cluster without changing Avast. Check the certificate presented to the physical phone during its separate acceptance test.

## Architecture and boundaries

- The Node gateway serves Next.js and live endpoints over either loopback alone or HTTPS plus a loopback operator listener. Next.js itself and the Wasimoff processes listen on loopback. Each active cluster gets its own Wasimoff process and scheduler pool. The gateway checks the embedded broker revision at startup and never forwards generic broker APIs.
- SQLite stores clusters, hashed owner/device credentials, invitation expiry, capability snapshots, and recent events. The operator key grants workstation-wide administration. A one-use invitation admits one device to one cluster. Browser cookies are HTTP-only and same-site, with the Secure attribute in LAN mode. The gateway checks origin on mutations and worker upgrades.
- The provider adapter builds from pinned upstream files. It uses Wasimoff’s existing WASI pool, scheduling and WebSocket transport. Both the gateway and browser allow the fixed reference route and the bounded Mandelbrot kernel. The runtime checks hashes for both modules. The gateway checks exact tile payloads against submitted jobs, and the browser independently validates tile bounds and iteration limits. Operators submit settings through the workspace.
- The cluster event stream drives the existing topology. Provider registration is confirmed by Wasimoff. Slot counts come from the worker pool, RTT comes from actual WebSocket ping/pong at the gateway, and capability fields come from browser APIs. Browser CPU and memory values are estimates where available. Both workloads use the CPU.
- Pause and Stop release the worker pool. A network interruption in an open, still-consenting tab triggers reconnection. After a page reload or gateway restart, the user starts sharing again. Wasimoff can reassign an interrupted task to another available worker. A durable workload waits if it loses all execution capacity.

## Render with multiple physical devices

1. Build the frontend and run `npm.cmd run live:prepare` again after updating to this version. Restart your live gateway. For a same-Wi-Fi test, use the LAN setup above and keep the phone in the foreground while it shares.
2. In **Live clusters → Network**, choose one cluster and create a fresh invite for each physical worker. For the host browser in LAN mode use **Open on this laptop**. For another laptop or phone use the HTTPS QR link. Accept consent and start sharing on each worker. Confirm at least two sharing browsers are listed in the same cluster.
3. Select **Workloads** within the live cluster, then choose **Mandelbrot render**, **Seahorse valley**, **1024 × 768**, and **1100** iterations. Select **Start render**. The resulting 192 tasks are distinct image rectangles. Watch the image assemble and inspect tile assignments. In **Performance**, verify that two named physical devices each contributed tiles.
4. For a recovery check, close one worker tab early in a second render and leave the other sharing. Open **Activity → Selected render** to see the original assignment and reassignment. Open **Workloads** to download the completed PNG or inspect a run in history.

The Mandelbrot WASI module reads a fixed-length rectangle and view description and produces row-major 16-bit escape counts. A 64 × 64 tile is at most 8 KiB before encoding. The gateway checks layout, range, assignment identity, and three sample pixels per tile before recording it. The browser paints accepted tiles incrementally and the gateway colors the same stored counts for PNG export. The acceptance test compares every count in a 400 × 256 image with an independent JavaScript implementation. A runtime spot check is not cryptographic proof of a remote worker’s correctness.

The live workload reports elapsed time from submission, accepted tiles per second over that elapsed time, assignments and retries, and worker execution spans when upstream tracing supplies a usable pair of timestamps. Each render starts up to 24 in-flight requests based on its initial available capacity, with one render or reference check per cluster. Render jobs time out at 90 seconds and retain at most 12 entries per cluster. The cluster keeps up to 600 recent events. Completed PNGs and accepted tiles remain available until their job is pruned.

## Retry, cancellation and restart contract

- Wasimoff owns scheduling and transport retries for an outstanding RPC. The gateway resubmits a rejected result once after a validation failure. It does not layer a second transport retry over a timed-out or rejected broker RPC. A retry on the same device and a move to a different device are distinct.
- A WebSocket response must match an outstanding request on that connection. Recently settled duplicate frames are ignored. A render returns an assignment only while its submission is active. The database stores each accepted tile once, and commits the tile, its job revision, and the corresponding result event in one SQLite transaction.
- Cancelling immediately prevents additional tile acceptance and aborts the broker RPCs. Affected worker connections have a 350 ms fallback if their outstanding response is still pending. The gateway retires those connections so cooperative providers release their browser workers and can reconnect. This does not establish that an arbitrary remote process stopped executing.
- A gateway restart retains accepted results and expires outstanding leases. Durable jobs resume unfinished work when execution capacity returns. A persisted cancellation becomes cancelled. Existing completed results remain downloadable.
- The current render's summary and assignments travel together in the same coalesced event-stream snapshot and share a persisted revision. Historical details are loaded by job ID and shown when their revision matches. The canvas loads accepted tile pixels in separate batches.

## Measurements for Phase 3B

For repeated direct WASM, Wasimoff, physical-device and recovery trials, follow the [benchmark protocol](./BENCHMARKS.md). Completed cohort reports appear under **Live → Performance → Benchmark comparison**.

For the parallel local baseline, larger-tile sweep and persistence and transfer comparisons, follow the [Phase 3C performance study](./PERFORMANCE.md).

For CPU sharing limits, concurrency experiments and how to reproduce them, see the [Phase 3D capacity study](./CAPACITY.md).

For the queue-risk workload, statistical model and comparative benchmarks, see the [Phase 3E Monte Carlo study](./MONTE-CARLO.md).

For adaptive placement, gateway-local execution, and the extended crossover experiment, see [Phase 4A adaptive execution](./SCHEDULING.md).

For GPU sharing, scheduler calibration, and the paired GPU benchmark, see [Phase 4B WebGPU](./WEBGPU.md).

For checkpoint recovery, durable leases, result verification and public-deployment limits, see [Phase 4C durability](./DURABILITY.md).

For scene rendering, WASMHive attribution, and physical benchmarking, see [Phase 4D path tracing](./RAY-TRACING.md).

Select **Live → Performance → Download timings** after each run. The export contains the workload parameters, elapsed time, accepted tile counts, per-worker contributions, and per-tile measurements:

| Field | Meaning |
| --- | --- |
| `queueMs` | Broker trace span from queue entry to provider dispatch, including any earlier retries. |
| `executionMs` | Browser trace span for WASM execution. |
| `transportEstimateMs` | Gateway WebSocket round trip for the last attempt minus the provider-side processing span. Includes framing and callbacks. It is not one-way latency or pure network time. |
| `dispatchBytes`, `resultBytes` | WebSocket message body bytes at the gateway, excluding framing, TCP and TLS overhead. |
| `verificationMs`, `persistenceMs` | Gateway time spent validating the returned tile and committing it to SQLite. Persistence timing is recorded after commit and included in the next job revision. |

Missing or inconsistent trace data appears as null. Keep failed and cancelled runs in the experiment record. For the next physical-device check, run the same Seahorse valley preset at 1024 × 768 and 1100 iterations with the host browser alone, then with the same host and phone. Keep both tabs awake. Export each run, confirm that both named browsers actually returned tiles, and then repeat with a deliberate worker-tab close after a live assignment. Record the device, network, and whether the run was cold or warm. These checks establish a test protocol. Collect repeated trials before claiming a speedup.

## Verification and scope

After preparing and building, run `npm.cmd run live:test`. It uses the declared Playwright development dependency and installed Chrome with a separate SQLite database. Set `SWARMCLOUD_CHROME` if Chrome is installed at a custom path. The default output is `.live\evidence`. Set `SWARMCLOUD_EVIDENCE_DIR` to choose a different artifact directory. For HTTPS supply `SC_TEST_ORIGIN`, `SC_TEST_BIND`, `SWARMCLOUD_TLS_CERT`, `SWARMCLOUD_TLS_KEY` and the matching CA through `NODE_EXTRA_CA_CERTS`. Node's readiness check and WebSocket probe verify against that CA. Set `SC_TEST_OPERATOR_ORIGIN` to a loopback URL to test the laptop companion and the generated LAN invitation without claiming that a second device connected.

Run `npm.cmd run live:test:render` for the two-browser render, exhaustive fixture validation, cancellation, injected disconnect and bad-output tests, and history persistence. Its default output is `.live/render-evidence`.

Run `npm.cmd run live:test:unit` for the wire decoder, reply tracking, timing math, atomic tile acceptance and startup reconciliation. `live:prepare` also type-checks the provider against the pinned upstream types. The GitHub Actions workflow runs the checks on Windows and Linux.

Self-hosting supports one trusted operator, up to eight clusters, 16 admitted devices per cluster, and one slot per browser. Use the proxy-facing guest listener for controlled invitations.

[Wasimoff pinned source and MIT license](https://github.com/wasimoff/wasimoff/tree/e6c01d2afd2b7c5527d0e966f1be72aaf9f68581) · [Reference route source and LGPL license](https://github.com/wasimoff/wasimoff/tree/e6c01d2afd2b7c5527d0e966f1be72aaf9f68581/wasi-apps/travelling_salesman)
