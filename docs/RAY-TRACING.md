# Phase 4D distributed path tracing

## Render a scene

In **Live → Workloads**, choose **3D path tracing**. Choose Prism Foundry or Dune Observatory, the resolution, samples per pixel, bounce depth and seed. In Fixed mode the tile edge can also be set. Gateway-local and Adaptive use the existing placement system. The preview paints verified tiles in place as they arrive. Worker contribution counts update with acceptance. A completed job offers a lossless PNG from the same RGBA bytes used in the preview. Rendered images in the Phase 4D evidence directory are actual kernel output.

Prism Foundry uses warm metal, glass, teal ceramic, colored emitters and a reflective checker floor. Dune Observatory uses large sandstone-colored forms, long soft shadows, a cool sky and warmer reflected ground. The renderer uses diffuse scattering, rough metal reflection, dielectric refraction with a Fresnel approximation, emissive surfaces, sampled area lighting, and bounded bounce depth. This is a sphere-and-plane renderer with procedural materials. Higher sample counts reduce grain. It makes no claim of reference physical accuracy or support for arbitrary scene uploads.

## Upstream reuse

The [WASMHive CPU tracer at revision `1c05f75`](https://github.com/WASMHive/WASMHive-Runtime/blob/1c05f754146ac15f67dfab37f9f4dbb3a66d0c35/examples_raytrace/src/lib.rs) couples the example to Rust `wasm-bindgen`, JSON and the WASMHive map runtime. SwarmCloud adapts its per-pixel seeded sampling, xorshift generator, sphere intersection, and matte/metal/dielectric material model. It compiles with pinned project-local AssemblyScript to the existing WASI ABI. The wrapper, SIMD vectors, scene definitions, lighting, and bounded binary contract are SwarmCloud code. The runtime stays on Wasimoff. The upstream MIT notice is shipped with the guest assets and accompanies the [adapted source](../backend/kernels/ray-kernel.ts). The [MIT notice](../backend/kernels/WASMHIVE-LICENSE.txt) also lives in the repository. No system compiler is needed for this adaptation.

## Determinism and distribution

Each pixel uses an independent seed derived from full-image coordinates, render seed and sample index. An input is a fixed 44-byte header containing a trusted scene ID, supported render settings and a bounded tile rectangle. The gateway only admits trusted configurations, and the provider independently checks the request and the kernel hash. Browser execution needs WebAssembly SIMD. The host and direct browser benchmark use the same pinned WASI module and sampling. Tile sizes are 32, 64 and 96 pixels, with a 256-tile cap and a work limit on image size × samples × bounce depth. Each tile returns opaque RGBA8. A 96 × 96 tile is at most 36,864 raw bytes.

The live verifier checks exact byte length and alpha, replays three unpredictable pixels and samples 5% of remote tiles for an 8 × 8 exact region replay. Validation is probabilistic and provides no full correctness guarantee against sparse corruption. The benchmark compares the SHA-256 of every entire image, including between tile sizes. Wasimoff handles dispatch and retries. Accepted tiles and leases use the existing SQLite persistence path. After gateway restart, eligible workers explicitly consent again and unfinished tiles resume. The job produces a PNG only after all tiles are accepted.

Ray tracing uses CPU WASM. The [GPU ray-tracing reference](https://raytracing.github.io/gpu-tracing/book/RayTracingGPUEdition.html) confirms a WebGPU compute path is viable. This renderer uses exact-byte acceptance, and a WGSL port would require cross-adapter testing of numerical behavior, including grazing intersections, glass and recursively diverging paths. A real CPU/GPU benchmark requires matching the scene, seeds, samples, exposure and quality, and a validated error criterion. Phase 4D has no applicable local GPU measurement for these scenes. The existing queue simulation's WebGPU path is independent.

## Reproduce the experiments

From `frontend` with dependencies available, run `npm ci`, `npm run live:prepare`, and `npm run build`. Run `npm run live:test:unit` and `npm run live:test:render`. The production unit tests cover geometry bounds and the browser suite exercises progressive painting, exact PNG parity, cancellation and a gateway kill during a ray render.

```powershell
$env:SWARMCLOUD_BENCH_SUITE = 'ray-trace'
$env:SWARMCLOUD_BENCH_SLOTS = '12'
$env:SWARMCLOUD_BENCH_REPEATS = '3'
$env:SWARMCLOUD_BENCH_EXPORT = '1'
npm.cmd run live:bench -- baseline
```

The laptop comparison warms each case and reports direct WASM with 1, 8 and all reported threads, plus one Wasimoff browser with 12 slots. For the physical set, connect the laptop, phone and Linux desktop to the same private cluster at 12, 2 and 3 consented slots. Keep tabs awake. Change cohort names if needed.

```powershell
$env:SWARMCLOUD_BENCH_CLUSTER = 'Phase 3B'
$env:SWARMCLOUD_BENCH_WORKERS = 'Host,Phone,dekstop'
$env:SWARMCLOUD_BENCH_SLOTS = '12,2,3'
$env:SWARMCLOUD_BENCH_PAIRED = '1'
$env:SWARMCLOUD_BENCH_REPEATS = '5'
npm.cmd run live:bench -- physical
```

The ray suite rotates physical and direct CPU order. The warm metric covers computation and assembling the same full RGBA buffer. Broker time also includes durable commit and default verification. Operator polling gaps, cold worker start, hashing and PNG encoding are outside these measurements. Results and optional PNGs live under `.live/phase-4d`. The saved comparisons appear in **Live → Performance**. No GPU, WAN or independent-device thermal test is implied by these measurements.

## Measured results

Medians in milliseconds. The laptop Wasimoff column uses three warm trials on the Ryzen 7 5700U. The direct and three-device columns use five paired warm trials on the same LAN session. The direct pool used all 16 reported browser threads. The independent eight-thread sweep was slower than 16 in every case.

| Scene and settings | Direct laptop CPU, 16 threads | Laptop Wasimoff, 12 slots | Windows laptop + Android phone + Linux desktop |
| --- | ---: | ---: | ---: |
| Prism, 512 × 320, 16 spp, 5 bounces, 64 px tiles | 75.2 | 438.9 | 377.8 |
| Prism, 1024 × 640, 64 spp, 8 bounces, 64 px tiles | 1,198.9 | 2,303.0 | 1,919.7 |
| Prism, 1024 × 640, 64 spp, 8 bounces, 96 px tiles | 1,231.9 | 1,804.0 | 1,466.7 |
| Dune, 1024 × 640, 64 spp, 8 bounces, 96 px tiles | 1,263.4 | 1,888.6 | 1,594.7 |

All three devices contributed distinct tiles in every timed physical run. Across 20 runs the laptop returned 1,242 tiles, the phone 235, and the Linux desktop 293. Every timed output agreed with the direct raw RGBA hash. Both high-resolution Prism partitions produced the same image. Decoded pixels from every exported PNG also matched the benchmark hash.

The larger Prism tiles reduced the count from 160 to 77 and shortened the distributed median by 23.6%, to 0.447 megapixels/s, about 18.7% sooner than the single-device Wasimoff median. They did not beat direct CPU. The 96 px Prism worker-result frames still totaled roughly 3.58 MB including JSON/Base64 and traces, versus 2.62 MB of raw pixels. The median trial's mean residual transport estimate went from 17.8 to 9.9 ms per tile and covers gateway callbacks and serialization as well as the network. Median trial mean verification was under 1 ms per tile for both sizes. Results on one LAN with five trials per case support larger partitions for this configuration. They do not establish a general crossover.

The production build, 17 unit tests and three browser acceptance suites passed. In the ray restart fixture, the existing job retained ten committed tiles and finished all 40 under the same ID after one isolated Chrome worker granted consent again. The exported PNG matched the direct CPU reference byte for byte. A separate ray cancellation fenced later returns and withheld the incomplete PNG. The physical devices were used for the performance and output tests. The restart fixture used isolated Chrome contexts on the laptop. The combined benchmark chart and completed physical preview were checked at desktop and mobile widths.
