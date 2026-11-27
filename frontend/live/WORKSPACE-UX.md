# Phase 4E workspace redesign

| Before | After | Why |
| --- | --- | --- |
| Live pages shared a generic title and a persistent creation form. | Route-specific titles, a compact cluster selector, and a creation dialog. | More room for each task and visible cluster context. |
| The document scrolled and the sidebar moved with it. | Persistent header and navigation, independent content scroll, and a bottom rail at phone widths. | Operators can switch routes while examining a long trace or render. |
| Historical offline workers shrank the map. | Connected topology by default, an all-devices toggle, expanded and fullscreen map views, and a searchable Devices route. | The map centers on current activity while the roster retains access and capacity controls. |
| Browser confirmation prompts and repetitive inline controls. | Radix action menus and tooltips, focus-managed dialogs, copy feedback, and themed native selects where supported. | Keyboard access and deliberate confirmation before revocation. |
| Form, preview, history, and assignments competed for grid space and scroll. | Independent setup and result columns, collapsible history, and assignment rows on demand. | Removes grid gaps and large nested scroll areas. |
| Benchmark-first layout and flat live event lists. | Run selection, contribution metrics and benchmark comparisons, with a searchable timeline. | Faster access to the measurements and events for a particular run. |
| Benchmark bars concealed trial spread. | Shared elapsed-time scale, individual trials, median markers and a headline limited to repeated runs with matching output in one report. | Makes repeatability visible and labels ratios that use a separate session. |
| Recovery events were buried in the full trace. | Run picker and a handoff sequence linked by work unit and worker, with elapsed timestamps and the searchable trace below. | Lets an operator follow a single result from dispatch to reassignment and completion. |

The workspace uses Linear's quiet navigation, Figma's canvas/inspector hierarchy, Vercel's responsive navigation, Grafana's graph controls, and Raycast's contextual actions as references. It uses SwarmCloud's existing particle artwork and cyan palette. Landing page files and compute services are unchanged. Dropdowns use `appearance: base-select` when available and use the standard picker elsewhere.

[Linear UI refresh](https://linear.app/changelog/2026-03-12-ui-refresh) · [Figma UI3](https://www.figma.com/blog/our-approach-to-designing-ui3/) · [Vercel navigation](https://vercel.com/changelog/dashboard-navigation-redesign-rollout) · [Grafana node graph](https://grafana.com/docs/grafana/latest/visualizations/panels-visualizations/visualizations/node-graph/) · [Raycast actions](https://manual.raycast.com/action-panel) · [Native select styling](https://developer.chrome.com/docs/modern-web-guidance/guides/forms/custom-select-picker-layouts) · [Radix accessibility](https://www.radix-ui.com/primitives/docs/overview/accessibility)

## Verification

- Chrome inspected the five Live and five Rehearsal routes at 1440, 820 and 390 px in both themes. Main-pane scrolling left the header and rail stationary. Routes passed a 320 px horizontal-overflow check. Keyboard dismissal and focus return, fullscreen entry and exit, map expansion, device search, and cancellation of the revoke dialog were exercised.
- The production build, 17 unit tests and three browser suites passed. They include QR onboarding and consent, actual CPU jobs, scheduling and reassignment, WebGPU device loss with CPU fallback, exact render output, and gateway restart during a progressive ray render.
- A separate light-theme browser run submitted a real CPU ray render, painted all 77 tiles in the workspace, and exposed the PNG export. The screenshot matrix uses stored physical-device results where available and genuine browser compute for the execution fixtures.
- At 1440 × 960 on the idle cluster, the default map rendered zero offline routes compared with 16 when all admitted devices were shown. Document height stayed at 960 px with main-pane overflow. One headless Chrome keyboard-pan run on the 16-node view measured a 16.7 ms median and 17.1 ms p95 over 119 frame intervals, with one interval over 33 ms. This check did not exercise touch hardware or concurrent computation.

Screenshots and regression output are under `.live/phase-4e`. Firefox, Safari, screen-reader behavior and touch gestures on physical phones were not independently validated in this phase. Fullscreen depends on browser support, with an expanded in-app view available as a fallback.

## Visual refinement

The topology now shows progress and three recent execution signals for the same job, with an explicit stale-state label if the stream disconnects. Pending and retrying tiles appear directly over the render. Focus render gives the image the full workspace width, with cancellation and PNG download visible in the viewer toolbar. The light theme separates chrome, workspace surface and controls using tonal contrast while retaining the particle artwork. Evidence includes a progressive ray render with real browser workers, a recovered task transfer, and the stored physical render inspected at desktop and phone widths.

## Final Performance and Activity review

- The stored paired 16,384-replication Queue risk case shows seven valid trials per configuration in that session. The 1,390.9 ms CPU + WebGPU median was 17.8% below the next configuration for that case. The interface also plots the three single-device archive trials and labels comparisons involving that separate session. These results were recorded during earlier compute benchmarks.
- A fresh browser-worker disconnect exercised the Activity handoff and returned all 192 verified Mandelbrot tiles after three reassignments. The render suite also passed cancellation, scheduling, independent output checks and restart recovery. Its browser contexts ran on one host.
- Chrome checked both themes at 320, 390, 820 and 1440 px. On the idle Performance page, two scripted scroll runs of 100 frame intervals had 16.7 ms medians and p95 values of 17.0 and 17.1 ms. This measures workstation UI cadence during a short scroll. The Chrome accessibility tree exposed labeled controls and timeline regions. QR invitation focus now wraps in both directions and returns to Create invite on dismissal. [W3C modal dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)

Evidence lives in `.live/phase-4e/performance-activity`, `.live/phase-4e/activity-acceptance`, `.live/phase-4e/worker-final` and `.live/phase-4e/gpu-final`. Actual screen-reader speech output remains unverified.
