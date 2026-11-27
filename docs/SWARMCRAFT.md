# SwarmCraft

SwarmCraft is a first-person voxel sandbox inside the SwarmCloud workspace. Aster Basin has alpine stone, a meandering river, cedar forests and crystal deposits. Copper Rift uses the same deterministic generator with a steeper terrain and warmer strata. Explore, break blocks and build with four materials. Edits are capped at 4,096 entries per seed and biome and saved in the playing browser.

## Engine and scope

| Candidate | Evidence and decision |
| --- | --- |
| NOA 0.33.0, MIT | Uses Babylon.js and exposes asynchronous chunk admission and manual load and unload. Its physics, camera, greedy terrain mesher, ambient occlusion and picking fit the browser-local side of the project. The npm release is from 2023. Pin it and isolate it in a same-origin frame because its game shell has document-level listeners and lacks a public teardown API. [Source and license](https://github.com/fenomas/noa) · [Chunk API](https://fenomas.github.io/noa/API/classes/_internal_.World.html) |
| Divine Voxel Engine, MIT | The Vlox core has terrain storage, lighting, a mesher, serializable models and an optional shared-memory worker pipeline. Its multithreaded generation and world simulation would add a second pipeline to adapt for Wasimoff. [Source, architecture and license](https://github.com/Divine-Star-Software/DivineVoxelEngine) |
| Voxelize, MIT | The Rust server owns world generation and gameplay. The TypeScript client uses Three.js and supports a WASM mesher. Its authoritative server is a stronger fit for shared multiplayer worlds and would add a separate server and protocols here. [Source, architecture and license](https://github.com/voxelize/voxelize) |
| Voxolith, MIT | The WebGPU voxel raymarcher, atmosphere and streaming generators are a promising visual reference. Its documented distribution uses a source build and its renderer requires WebGPU. [Engine documentation](https://voxolith.github.io/docs/) |

NOA and Babylon.js are project dependencies. See the [NOA license](../frontend/public/noa-engine-license.txt) and [Babylon.js license](../frontend/public/babylon-js-license.txt). Materials, shaders, biomes and the terrain kernel are original SwarmCraft work.

The starting poster is a browser capture of the default seed. The idle view loads that image before the player starts the game engine.

## How terrain reaches the world

1. The game frame orders the visible radius around the player and requests missing horizontal regions from the workspace. The game keeps all vertical slabs for an admitted region together. NOA meshes them, applies local edits, handles collisions and renders the view with WebGL. A small cache keeps recently generated columns for backtracking.
2. The browser treats each 16 × 16 × 64 region as one task. A little-endian input carries the version-pinned seed, signed coordinates and biome. A result packs two voxel IDs per byte for a fixed 8 KiB payload. Every tree and cave is sampled in world coordinates, so a browser can generate any neighboring region independently.
3. Local uses off-main-thread WebAssembly. Swarm sends windows of at most 25 chunks through the private Wasimoff broker using existing consented CPU capacity and durable render leases. The gateway rejects unknown kernel references, malformed inputs and mismatched attempts. It checks the foundation of every column and replays unpredictable columns against trusted WASM. The strong policy also selectively performs a full replay. The session can use local generation for unresolved demand if a swarm window stops making progress.
4. Adaptive keeps nearby terrain local, samples a prefetch window when there is available sharing capacity, and compares recent end-to-end times from comparable window sizes. It needs a 15% measured margin to prefer Swarm. Losing or changing sharing capacity clears the remote samples. The existing Wasimoff broker assigns remote work. Terrain keeps its bounded history separately from renders and simulations.
5. Each accepted chunk carries its real assignment and timing data. Observatory colors the map by source, reports the last five seconds of accepted chunks, and exposes queue, compute and transit estimates for selected chunks. The live handoff uses persisted retry and assignment events. Every terrain task currently runs on CPU. The playing browser uses its own graphics device to draw the world.

## Play and compare

1. From frontend, run the usual setup and build. If you already prepared Wasimoff in this checkout, run the preparation step again to compile the terrain kernel and refresh the provider.

   ```powershell
   npm.cmd run live:prepare
   npm.cmd run build
   npm.cmd run live:start
   ```

2. Open **Workspace → Playground** and launch a seed with **Local**. Select **Explore world**, use WASD and Space, and press Escape to release the pointer. IJKL also steers the camera. On touch devices, drag to look and use the on-screen controls. Use Q and E or the mouse buttons to break and place blocks.
3. For physical participation, use the [private LAN setup](README.md#join-with-a-physical-phone). In **Live → Network**, select the same cluster and create a separate QR or invitation per device. Have the laptop, phone and desktop each explicitly start sharing with one CPU slot at first. Keep the participating tabs open and foregrounded on mobile. Use **Playground → Swarm**, then check device names and chunks under **Observatory**. The operator controls stay on the host.
4. Close the world, open **Compare terrain modes** and run the 9- and 25-chunk cases. Export the JSON. The comparator uses the same packed bytes and window order, warms both modes, alternates fixed mode order, and runs three measured samples per mode. Local uses up to 16 browser-reported threads, capped by window size. First replays measure warm compute and transfer only. The in-game first-scene reading includes startup, meshing and rendering. The Adaptive results execute the mode chosen from the preceding paired samples.
5. On a physical disconnect check, start in Swarm mode and move into a region that the ownership map has not generated. While the target browser has a chunk in progress, pause its sharing or close its join tab. With another worker remaining, look for a verified handoff and clear pending work in Observatory. If the workload finishes before the disconnect, repeat on fresh coordinates. A completed chunk and a later disconnect alone do not verify recovery.

The Playground links to the existing ray-tracing, Mandelbrot and Monte Carlo configurators. Their progressive views, parameters, telemetry and downloads use the same routes as the Workloads workspace.

## Automated reproduction

Run the native build followed by npm run live:test:craft with Chrome installed. The suite uses an isolated SQLite directory and two consenting Chrome worker contexts on one physical host. It checks output bytes, worker participation, cross-cluster denial, movement, saved edits, lost-worker reassignment, device highlighting, responsive rendering and benchmark export. To use Playwright's installed Chromium, set SWARMCLOUD_TEST_BROWSER to chromium. Evidence defaults to .live/phase-4f/acceptance. Keep runtime data private.

The benchmark isolates chunk generation from the renderer. Its gateway-to-player byte count covers accepted binary pages. Worker-wire bytes cover the recorded broker dispatch and return payloads. The transport estimate includes framing and callbacks. These numbers exclude WAN performance, thermal behavior and production-scale concurrency. Play permits editing a single local world and sharing generation in one private cluster. Shared player state, persistent server-side block edits, GPU terrain generation and WAN evaluation remain outside this phase.

## Physical LAN results

The Ryzen 7 5700U laptop ran the operator view and the direct WASM baseline. The first swarm cohort used one CPU slot on the physical phone and one on the Linux desktop. The next cohort added a one-slot Wasimoff browser on the laptop. Each median below comes from three warm trials with matching bytes within its case. These measurements used the first playground's result polling. The final UI follows the existing versioned event stream with a polling fallback.

| Window | Sharing devices | Direct browser lanes | Local median | Swarm median | Adaptive median and route |
| --- | ---: | ---: | ---: | ---: | --- |
| 9 chunks | 2 | 9 | 1.1 ms | 247.8 ms | 0.9 ms, local |
| 25 chunks | 2 | 16 | 3.2 ms | 477.5 ms | 2.2 ms, local |
| 9 chunks | 3 | 9 | 0.8 ms | 133.7 ms | 0.7 ms, local |
| 25 chunks | 3 | 16 | 2.7 ms | 365.3 ms | 1.8 ms, local |

One gameplay window used all three devices and accepted 25 chunks in 256 ms of gateway execution. The Linux desktop returned 10, the laptop 9 and the phone 6. Every packed result matched the same local WASM kernel byte for byte. A separate two-device gameplay window returned 14 chunks from Linux and 11 from the phone. The 25-chunk timing trials sent roughly 319 kB on the worker wire, including framing. The 200 KiB packed result and the scheduling, verification, persistence and round trips dominate a workload that already finishes in milliseconds locally. Three devices improved the observed warm swarm medians on this LAN. Neither window showed a speedup over Local. Small differences between Local and Adaptive executing locally are trial variation.

The physical disconnect experiment was scoped to the temporary Linux admission. Chunk 5 finished between observing its active assignment and applying revocation. Linux then dropped while processing chunk 6 at X −2, Z −2. The phone received chunk 6 after 233 ms and its result was committed 265 ms after the loss. All 25 chunks finished in 746 ms and matched local WASM. This recovery used real network participants, separately from the automated browser fault injection. The evidence records the actual interrupted chunk.

On the final game build Chrome reported the laptop's AMD Radeon graphics over ANGLE and D3D11. A short Local play sample measured 16.6 ms median and 20.2 ms p95 frame intervals. The final event-driven two-browser regression produced 125.6 ms and 306.6 ms Swarm medians for the 9- and 25-chunk cases on one physical host. That regression used a different cohort from the physical LAN study. Browser layouts were inspected at desktop, tablet and phone widths, with the physical phone separately verified as a compute provider.

Local experimental JSON is retained under .live/phase-4f/physical, physical-three, physical-recovery and verified. Finished-media contains Chrome screenshots and a recording assembled from compositor frames. The shared repository contains the methods, summarized measurements and a small world preview.
