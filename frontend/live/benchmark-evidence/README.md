# SwarmCloud benchmark evidence

The JSON preserves per-trial timings, output hashes, device contributions, and the report metadata used in comparisons. Local job and worker identifiers were removed from the exports. Worker labels describe device roles. Live Performance labels bundled archive sessions separately from other reports found in the workstation's private runtime directory.

| Evidence | Method and interpretation |
| --- | --- |
| [Physical baselines and disconnect](benchmarks/) | [Benchmark protocol](../BENCHMARKS.md) |
| [Task granularity and transport](phase-3c/) | [Pipeline optimization](../PERFORMANCE.md) |
| [Single-device and physical CPU capacity sweeps](phase-3d/) | [Worker capacity](../CAPACITY.md) |
| [Seeded Monte Carlo](phase-3e/) | [Queue simulation](../MONTE-CARLO.md) |
| [Adaptive scheduling](phase-4a/) | [Decision engine](../SCHEDULING.md) |
| [GPU comparisons and calibration](phase-4b/) | [WebGPU methodology](../WEBGPU.md) |
| [Durability and verification overhead](phase-4c/) | [Recovery and verification](../DURABILITY.md) |
| [CPU ray tracing](phase-4d/) | [Rendering experiments](../RAY-TRACING.md) |
| [Chrome layout and scrolling](phase-4e/) | [Workspace verification](../WORKSPACE-UX.md) |
| [Phase 5A laptop crossover](phase-5a/) | [Reproduction and interpretation](../REPRODUCE.md#laptop-crossover-study) |

The physical comparison reports used the devices described in the linked protocols. The browser acceptance and workspace profiling used one physical host. Warm-run timings are specific to the tested workloads and hardware. See each protocol for the timing boundaries and baseline configuration.

## Workspace screenshots

- [Desktop benchmark results](screenshots/performance-desktop.png)
- [Tablet benchmark results](screenshots/performance-tablet.png)
- [Phone-width recovery trace](screenshots/activity-recovery-mobile.png)
