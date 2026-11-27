# Reproduce the Phase 5A candidate

Use an exact commit from the private candidate branch and request repository access before cloning. Run on a separate Windows or Linux workstation when available. Ubuntu 24.04 is the Linux CI reference. Use Node 22.20.0, Git, Go 1.24.x and Corepack. Chrome or Playwright Chromium is required for browser acceptance. Hardware WebGPU is required for the GPU acceptance and mixed compute study.

## Clean setup

Run these commands from the repository root. On Windows use npm.cmd if PowerShell blocks the npm launcher. Live commands resolve relative data, evidence, and benchmark paths from `frontend/`. For example, `.live/phase-5a` in a benchmark command means `frontend/.live/phase-5a` on disk.

~~~sh
npm ci
npm run live:setup
npm run check
npm run build
npm run live:test:unit
~~~

The setup fetches the pinned Wasimoff repository, checks its revision and reference WASM digest, builds the broker, bundles the provider, and confirms the project kernel digests. It does not need the author's research directory. Keep the generated .live folder private. On Ubuntu 24.04 install the pinned browser and dependencies with npx playwright-core install --with-deps chromium. On Windows use npx playwright-core install chromium. Set SWARMCLOUD_TEST_BROWSER=chromium when using the downloaded browser. Leave it unset to use installed Chrome.

Run the suites serially. Each uses a different loopback port and isolated SQLite folder. The GPU suite requires real browser WebGPU, so run it on a compatible host, outside the generic CI matrix.

~~~sh
npm run live:test
npm run live:test:render
npm run live:test:craft
npm run live:test:gpu
~~~

For manual review, start npm run live:start and open the loopback workspace printed in the terminal. Read the operator key from the generated file locally. Create a fresh cluster and join in a separate browser profile. Confirm the device contributes only after you explicitly start sharing. Try a reference task and check the verified distance against 38.57884543. Run Mandelbrot and download the PNG. Test Queue risk and export JSON and timing data. In Playground, use Local first, then share from the second browser profile and try Swarm. A second profile exercises the broker on one host. Report physical devices separately.

## Laptop crossover study

The lab mode uses two isolated Chrome worker contexts on one physical laptop. One worker opts into WebGPU. The other uses CPU. Both have six consented CPU slots by default. The direct method uses all browser-reported threads. Warm compare order uses eight balanced four-method blocks for each held-out input. The output is canonical seed-ordered flags. Every timed method must match the pre-run output hash. Review backend counts before claiming GPU participation in any individual workload.

~~~powershell
$env:SWARMCLOUD_BENCH_REPEATS = '8'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-5a/lab-strong.json'
npm.cmd run live:bench -- lab
$env:SWARMCLOUD_VERIFICATION = 'legacy'
$env:SWARMCLOUD_BENCH_OUTPUT = '.live/phase-5a/lab-legacy-control.json'
npm.cmd run live:bench -- lab
Remove-Item Env:SWARMCLOUD_VERIFICATION, Env:SWARMCLOUD_BENCH_OUTPUT, Env:SWARMCLOUD_BENCH_REPEATS
npm run live:analyze -- .live/phase-5a/lab-strong.json .live/phase-5a/lab-legacy-control.json
~~~

Leave the workstation plugged in and avoid running other suites or large jobs during the benchmark. The generation reports retain per-block order, observed time, stage sums and counts, source commit, workload inputs, result hash, setup spans and first observations. The analysis uses an interval from resampling complete matched blocks. This is a within-session descriptive interval. Browser contexts share the same processor, GPU, power and memory budget. This protocol cannot independently reproduce the physical LAN crossover.

Run npm run live:cold for a separate four-block, cold-process check of the heavy case. It restarts the gateway and Chrome with empty fixture state for each observation. Brokered methods include automated guest admission and CPU pool setup. GPU-enabled methods include GPU preflight. Direct includes browser module and local pool setup. OS page caches, driver caches and device temperature are uncontrolled. Results go to .live/phase-5a/cold. Keep the per-observation JSON together with summary.json.

Ask a teammate with repo access to repeat the four browser suites and at least the strong lab experiment on a different workstation. Record the checkout SHA, device and browser info, the test exits, both output hashes, and all trials, including failures. Keep local keys, invites, database files and any personal identifiers private. Use the earlier [LAN procedure](README.md#join-with-a-physical-phone) only when physical equipment is available and consented.
