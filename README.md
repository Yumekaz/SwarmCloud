# SwarmCloud

SwarmCloud lets invited browsers contribute compute to a private cluster. The live workspace uses Wasimoff to run and verify tiled Mandelbrot renders, seeded Monte Carlo queue simulations, and progressive ray tracing. Compatible browsers can explicitly opt into WebGPU acceleration for the queue simulation.

If someone invited you, open their HTTPS link or scan their QR code. Accept the invitation and choose **Start sharing**. The host supplies the workspace.

## Repository layout

| Directory | Responsibility |
| --- | --- |
| [`frontend/`](frontend/) | Next.js pages and browser UI, plus the browser compute provider and WebGPU code in `worker/`. |
| [`backend/`](backend/) | Node gateway, cluster admission, Wasimoff integration, SQLite persistence, scheduling, recovery, kernel sources, and acceptance tests. Start with [`server.mjs`](backend/server.mjs). |
| [`shared/`](shared/) | Workload inputs, binary formats, capacity rules and live API types used across browsers and the gateway. |
| [`docs/`](docs/) | Setup, architecture, benchmark methodology and archived evidence. |

The Node gateway starts Next.js on loopback and runs the pinned Wasimoff broker as needed. `npm run live:start` launches the combined application. Workspace commands continue to use `frontend/.live/` for the ignored runtime data, so existing SQLite state and prepared artifacts can be used in place.

## Run locally

Download the source ZIP and SHA-256 checksum from the [v1.0.0-rc.1 prerelease](https://github.com/Yumekaz/SwarmCloud/releases/tag/v1.0.0-rc.1). The [operator guide](docs/OPERATOR.md) covers installation on another computer, startup, LAN invitations, backup, restore and troubleshooting.

To host your own workspace, install Git, Node, Go, and Corepack, then run these commands from the repository root on Windows:

```powershell
npm.cmd ci
npm.cmd run live:setup
npm.cmd run build
npm.cmd run live:start
```

On Linux, use `npm` in place of `npm.cmd`. Setup fetches and builds the pinned Wasimoff runtime. Follow the [self-hosting guide](docs/README.md) for operator sign-in and trusted HTTPS invitations through a reverse proxy or outbound tunnel.

See the [benchmark archive](docs/benchmark-evidence/) for measured results, reproduction commands, and verification scope.

The [Phase 5A release audit](docs/PHASE-5A.md) records verification coverage and remaining limits. Use the [clean-room instructions](docs/REPRODUCE.md) to repeat the checks.

[SwarmCraft and the compute playground](docs/SWARMCRAFT.md) show which devices generated the terrain while you explore an editable voxel world. Open Playground in the workspace to launch it or use the existing render and simulation workloads.

SwarmCloud's first-party code is available under the [MIT license](LICENSE). Upstream components, datasets and fonts retain their own terms. See the [third-party and distribution notes](docs/THIRD-PARTY.md).
