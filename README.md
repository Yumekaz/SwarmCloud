# SwarmCloud

SwarmCloud lets invited browsers contribute compute to a private cluster. The live workspace uses Wasimoff to run and verify tiled Mandelbrot renders, seeded Monte Carlo queue simulations, and progressive ray tracing. Compatible browsers can explicitly opt into WebGPU acceleration for the queue simulation.

If someone invited you, open their HTTPS link or scan their QR code. Accept the invitation and choose **Start sharing**. The host supplies the workspace.

To host your own workspace, install Git, Node, Go, and Corepack, then run these commands from `frontend` on Windows:

```powershell
npm.cmd ci
npm.cmd run live:setup
npm.cmd run build
npm.cmd run live:start
```

On Linux, use `npm` in place of `npm.cmd`. Setup fetches and builds the pinned Wasimoff runtime. Follow the [self-hosting guide](frontend/live/README.md) for operator sign-in and trusted HTTPS invitations through a reverse proxy or outbound tunnel.

See the [benchmark archive](frontend/live/benchmark-evidence/) for measured results, reproduction commands, and verification scope.

The [Phase 5A release audit](frontend/live/PHASE-5A.md) records verification coverage and remaining limits. Use the [clean-room instructions](frontend/live/REPRODUCE.md) to repeat the checks.

[SwarmCraft and the compute playground](frontend/live/SWARMCRAFT.md) show which devices generated the terrain while you explore an editable voxel world. Open Playground in the workspace to launch it or use the existing render and simulation workloads.

SwarmCloud's first-party code is available under the [MIT license](LICENSE). Upstream components, datasets and fonts retain their own terms. See the [third-party and distribution notes](frontend/live/THIRD-PARTY.md).
