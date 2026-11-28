# SwarmCloud

**Build a private compute cluster from the browsers you already have.**

Host SwarmCloud on your computer, invite a phone or another PC by QR code, and watch the devices take on different parts of a real workload. The live workspace shows which browser ran each task, what it returned, and what happens if it disconnects.

[Download v1.0.0-rc.1](https://github.com/Yumekaz/SwarmCloud/releases/tag/v1.0.0-rc.1) · [Setup and troubleshooting](docs/OPERATOR.md) · [Benchmark data](docs/benchmark-evidence/)

![SwarmCloud Network workspace showing a Mandelbrot tile reassigned from Chrome A to Chrome B and verified](docs/images/swarmcloud-workspace.png)

*In a single-host recovery test with two browser workers, Chrome B picked up tile 3 after Chrome A disconnected. The topology shows the handoff and the verified result.*

## Try it

### Host a cluster

Run from a checkout of `main` for the latest features. To use the published v1.0.0-rc.1 package, download the source ZIP and SHA-256 checksum, verify the ZIP, and extract it into a writable folder. Windows 11 x64 and Ubuntu 24.04 x64 are the reference platforms. Install Node.js 22.20 or newer with npm, Git, Go 1.24 or newer, and Corepack. LAN mode also requires OpenSSL. The first install needs internet access to fetch dependencies and build the pinned Wasimoff broker. [Operator guide](docs/OPERATOR.md)

**Windows PowerShell**

~~~powershell
.\swarmcloud.ps1 install
.\swarmcloud.ps1 start
~~~

**Linux**

~~~sh
sh ./swarmcloud.sh install
sh ./swarmcloud.sh start
~~~

Open the operator URL printed at startup and sign in with the key from the indicated file. In **Live → Network**, create a cluster and an invite. Open the local invite in a second browser tab, select a compute limit and choose **Start sharing**. Back in the workspace, choose **Run reference task**. The verified result should be `38.57884543`. This quick check exercises one physical computer. Use **Rehearsal** to explore the interface with simulated activity.

### Join from another device

For a trusted LAN, stop the loopback instance and start LAN mode using `.\swarmcloud.ps1 lan` on Windows or `sh ./swarmcloud.sh lan` on Linux. Follow the [LAN setup steps](docs/OPERATOR.md#invite-lan-workers) to configure certificate trust and host firewall access if needed. Guests scan the QR code or open the single-use HTTPS link, pick an available compute limit, and explicitly start sharing in their browser. They can pause or stop sharing at any time.

## What you can run

| Workload | What to look for |
| --- | --- |
| **Mandelbrot** | Browser workers return image tiles that fill in progressively. Download the completed render. |
| **Queue risk** | Seeded Monte Carlo batches estimate the risk of excessive queue waits and update the confidence interval as samples arrive. Compatible browsers can opt into WebGPU, with a WASM CPU path available. |
| **Ray tracing** | Browser workers render tiles of predefined 3D scenes using CPU WASM. Inspect the progressive image and download the result. |
| **SwarmCraft** | Explore and edit a seeded voxel world. See who generated each chunk in the observatory. Movement, collisions and frame rendering run in the player’s browser. [SwarmCraft guide](docs/SWARMCRAFT.md) |

Workloads shows run progress, execution strategy and results. Network shows device capacity and assignments. Activity records events such as reassignment. Performance shows measured runs and archived benchmarks.

On `main`, completed runs can be exported with timings as a ZIP. Archiving an idle cluster frees an active slot while keeping its saved results accessible. [Cluster and history guide](docs/OPERATOR.md#archive-a-cluster-and-keep-its-results)

## How a job moves through the cluster

```mermaid
flowchart TD
    Operator["Operator workspace"]
    Worker["Invited browsers"]
    subgraph Host["Host machine"]
        Gateway["SwarmCloud gateway"]
        Broker["Private Wasimoff broker"]
        Local["Local WASM pool"]
        Store[("SQLite")]
        Gateway <--> Broker
        Gateway <--> Local
        Gateway --> Store
    end
    Operator <-->|"Jobs and live events"| Gateway
    Worker <-->|"Worker WebSocket"| Gateway
    classDef gateway fill:#102932,stroke:#309dac,color:#e4f8fb
    class Gateway gateway
```

The gateway divides workloads into tiles, batches or chunks. Wasimoff dispatches distributed tasks through the gateway to invited browsers. Workers execute WASM or, for eligible queue-risk batches, WebGPU. The gateway tracks attempts, verifies results using workload-specific checks, and stores accepted progress in SQLite. If a worker drops mid-task, another eligible worker can retry the unfinished work. Verification includes sampled checks and, for selected results, trusted recomputation. [Recovery and verification design](docs/DURABILITY.md)

<details>
<summary>See what happens when a worker disconnects</summary>

```mermaid
sequenceDiagram
    participant G as Gateway
    participant B as Wasimoff
    participant A as Worker A
    participant W as Worker B
    G->>B: Attempt 1
    B->>A: Assign tile
    Note over A: Disconnects
    B-->>G: Task failed
    G->>B: Attempt 2
    B->>W: Assign tile
    W-->>B: Return result
    B-->>G: Return result
    Note over G: Verify and commit
```

</details>

## Does distribution make it faster?

Sometimes. These are two measured queue-risk experiments. Each panel compares methods on the same input and checks that their results match. The studies used different inputs and device configurations, so compare methods within each panel.

![Warm queue-risk runtime in seconds, with one dot per trial and a median for each method. Across three physical devices, mixed CPU and GPU has the lowest median at 1.427 seconds. On one laptop, direct WASM has the lowest median at 1.148 seconds.](docs/images/queue-risk-trials.png)

| Study | Direct WASM, 16 threads | Swarm CPU | Mixed CPU + GPU | Fourth comparison |
| --- | ---: | ---: | ---: | --- |
| **Three physical devices** · 7 trials per method | 1.479 s | 1.572 s | **1.427 s** | Direct WebGPU, 1.699 s |
| **One laptop, two worker browsers** · 8 trials per method | **1.148 s** | 1.432 s | 1.310 s | Adaptive, 1.748 s |

On one LAN, a laptop, phone and desktop finished the larger case about **3.6% sooner** in mixed mode by median time. Mixed won five of seven paired trials against direct WASM. On the laptop-only input, direct WASM beat mixed in all eight pairs. The LAN result describes one device cohort and one input.

[Three-device trials](docs/benchmark-evidence/phase-4c/mixed-bounded-recheck.json) · [LAN methodology](docs/DURABILITY.md) · [Laptop trials](docs/benchmark-evidence/phase-5a/lab-strong.json) · [Reproduce the laptop benchmark](docs/REPRODUCE.md#laptop-crossover-study)

## Explore the code

- [`frontend/`](frontend/) contains the Next.js workspace, browser provider and WebGPU code.
- [`backend/`](backend/) contains the control plane, Wasimoff adapter, workload kernels, scheduling, persistence and tests.
- [`shared/`](shared/) defines the workload formats and contracts used across the UI, workers and gateway.

[Self-hosting and architecture](docs/README.md) · [Test and reproduce](docs/REPRODUCE.md) · [Release verification and limitations](docs/PHASE-5A.md)

## License and credits

SwarmCloud’s first-party code is [MIT licensed](LICENSE). It builds on Wasimoff for distributed WASI execution, uses a ray tracing kernel derived from WASMHive, and uses NOA with Babylon.js for the voxel engine. [Third-party licenses and attribution](docs/THIRD-PARTY.md)
