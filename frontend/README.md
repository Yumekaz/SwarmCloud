# SwarmCloud frontend

See [the live workspace guide](./live/README.md) for Wasimoff setup, operator access, and physical-device onboarding.

The landing page combines the Phase 1A hero with the Phase 1B product story. The hero metrics show unavailable values and a Preview label. Its primary action opens the live workspace. The Technology link opens the scroll-controlled journey of tile 06, which leads to the browser-local swarm simulation.

## Workspace entry

The mode switch opens the live workspace at `/workspace/live` or the rehearsal at `/workspace`. The sidebar follows the selected mode. The rehearsal cluster switcher creates, renames, and selects local rehearsal clusters. Each retains its own configuration and most recent run while the workspace is mounted. Refreshing or leaving the workspace clears rehearsal state.

The workspace model defines the rehearsal source and example device capabilities. The rehearsal provider owns the local state and projects the shared tile simulation into the map, queue, performance chart, and event log. Devices controls eligibility for the next run. Workloads can set up automatic worker loss or run standard dispatch with a manual disconnect from Network. The downloadable result is the preset illustration. Performance comes from recorded rehearsal events, including any pauses. Connected Devices shows the offline broker separately from the example workers.

## Topology

Network uses D3 Zoom for the camera and retains SwarmCloud's HTML nodes, SVG routes, and particle artwork. The automatic layout keeps a compact coordinator view for small rosters and fits multiple worker rings as the map grows. At overview scale the map hides secondary labels. The roster supports search and can reveal a worker at readable scale. Drag, pinch, Ctrl or Command with the wheel, keyboard controls, and the view controls share the same camera.

The local adapter projects assignments, returns, and worker disconnection into typed topology events. Reassignments are identified by tile ID. Each packet is a short animation tied to an event. Sample workers can be added to the topology without entering the scheduler. RTT and capability values are example profiles. A future broker adapter can supply the same event and node shapes.

Graph research included React Flow for editable component diagrams, Sigma for WebGL graph rendering, and Cytoscape for general graph analysis and layout. The coordinator-and-worker structure let us reuse D3's interaction behavior and retain the existing accessible node markup. [D3 Zoom](https://d3js.org/d3-zoom) · [React Flow](https://reactflow.dev/api-reference/react-flow) · [Sigma](https://www.sigmajs.org/concepts/rendering/) · [Cytoscape.js](https://js.cytoscape.org/)

[D3 dependency notices](./public/third-party-notices.txt)

Entry opens the route without waiting for an animation. After a pointer-initiated route change, a signal travels from the public cloud's junction or the story's completed image to the local browser node, then splits along the three example worker links. High-density displays and the hero's lower quality tiers start the effect at the local node. Keyboard entry, direct loads, history, and reduced motion use immediate navigation. Escape stops the decorative signal. Both themes use one small WebP sprite for the moving glow.

The topology uses two WebP textures under `public/images` for its dark and light themes. The built-in image generator created both from the public cloud as a style reference. Only the active map texture is requested. The nodes, route geometry, and state are rendered separately.

**Dark map atmosphere**

> Create a single wide 2:1 atmospheric background artwork for the interactive live-looking map in the SwarmCloud workspace. The supplied picture is a brand mood reference. Our precise direction: a luminous thin flow of cobalt and cyan particles, viewed from almost directly above like a shallow wave of refracted light, spreading in asymmetric, wispy contour lines from lower left to upper right across a flat, very dark glass plane. Fine silver-blue grains, quiet irregular turbulence, sharply detailed in small areas. Layered depth through diffuse and bright strands. Dark obsidian background #070e12, especially around all four edges, with enough subdued/deep detail in the center that small readable HTML pins and labels can sit on top. The glowing wisps use only 20-35% of frame brightness, stay soft and low, and leave dark air between strands. A premium piece of technology product art, not a photograph of space. Rich texture, disciplined brightness. No literal devices, no text, no numbers, no symbols, no logos, no graphs, no grids, no planets, no target reticles, no concentric rings, no diagrams or actual network lines. It is UI background art only, not a UI mockup.

**Light map atmosphere**

> Create a single wide 2:1 atmospheric background artwork for the interactive workspace map of SwarmCloud in its soft light mode. Reference image supplies the existing brand's desaturated steel-blue and frosted cyan particle material only. The new artwork should depict the thin shallow folds of the particle flow viewed from almost directly above like a whisper of turbulence on frosted glass, spreading diagonally from lower left to upper right, with some wavy wisps and wispy dark blue-gray grain. Soft mist-blue gray glass background #dce7eb. Light but never white or glaring, with soft rather than high-contrast depth, dark blue details at restrained opacity, restrained cool cyan. Smooth near-uniform mist-gray edges. Keep the center subdued enough for small HTML labels and control pins. Visually calm, architectural, premium technical design. No UI no text no labels no metrics no pins no logos no graph no grid no sphere no concentric rings. Wide horizontal 2:1 atmosphere rendered as subtle yet intricate fine-grained technical art.

## Run locally

Use Node.js 22.20 or newer. Run these commands from the frontend directory.

```powershell
npm ci
npm run dev
```

Open [the local preview](http://127.0.0.1:3000). Use `npm run check` to generate route types and type-check, and `npm run build` followed by `npm start` to test the production build.

## Rendering and visual system

The server prerenders the hero artwork. A transparent Canvas 2D layer follows hand-placed routes through the desktop and mobile folds. One stream arrives at a junction and splits into two branches. A quieter foreground stream follows after a pause, with smaller particles drifting along the folds between the larger signals. The picture stays fixed while the signals travel on the overlay.

The overlay caps pixel density, backing area, and paint rate. It lowers resolution and particle density after repeated missed frames, then steps quality back up after sustained smooth rendering. The lowest tier draws at up to 30 FPS. The renderer pauses for hidden or out-of-view stages, and the pause button freezes the overlay at its current position. Reduced motion or an unavailable canvas leaves the picture visible. The landing page renders through Canvas 2D and CSS.

Color, typography, layout gutters, and interaction timing are CSS tokens in `app/globals.css`. Cormorant Garamond, Bodoni Moda, and DM Sans are self-hosted through the locked Fontsource packages, which include their SIL Open Font License files. The mark and icon paths are separate from the generated raster artwork.

## Artwork

| Asset | Use |
| --- | --- |
| `public/images/swarm-cloud.webp` | Desktop cloud artwork and route reference. 1586 × 992, 218,368 bytes. |
| `public/images/swarm-cloud-small.webp` | Smaller version of the desktop art for the intermediate breakpoint. 1024 × 640, 87,436 bytes. |
| `public/images/swarm-cloud-mobile.webp` | Dedicated uncropped mobile cloud study. 1100 × 880, 112,360 bytes. |
| `public/images/swarm-devices.webp` | Generated studio artwork for the introduction to browser workers. 1200 × 800, 34,312 bytes. |
| `public/images/swarm-fractal.webp` | Generated illustrative workload result, shown tile by tile and reused in the closing scene. 740 × 740, 192,578 bytes. |
| `public/images/swarm-cloud-light.webp` | Daylight desktop cloud artwork and route reference. 1585 × 992, 251,492 bytes. |
| `public/images/swarm-cloud-light-small.webp` | Daylight tablet edition. 1023 × 640, 102,142 bytes. |
| `public/images/swarm-cloud-light-mobile.webp` | Daylight mobile artwork with the full silhouette in frame. 1100 × 880, 129,384 bytes. |
| `public/images/swarm-devices-light.webp` | Daylight edition of the device studio photograph. 1200 × 800, 36,978 bytes. |
| `public/swarm-mark.svg` | Scalable particle mark for the wordmark and favicon. |

The standalone atmosphere was generated with the built-in image generation mode using the approved screenshot as the reference. The PNG was encoded as two WebP sizes. The generator received this prompt.

> Use case: stylized-concept. Reference image: approved SwarmCloud design. Create ONLY standalone cinematic environmental artwork for this landing page. Recreate the atmospheric cloud and its framing as faithfully as possible, removing every trace of all lettering, layout, branding, UI, navigation, numbers, dividers, icons, and buttons. Wide landscape 16:10 full bleed composition. Near-black background (#06090b) with generous dark negative space over left 29% and over top 9% and bottom 13%. Massive irregular organic three-dimensional luminous particulate cloud begins at x=30%, y=58%, expands to a high ivory/cyan wispy ridge at x=61%, y=14% then folds and flows down towards right edge x=96%, y=50%. The main body is wide, wavy, asymmetric, hollow and richly layered, centered at x=67%, y=44%, with a dark interior interspersed with fine computational triangulation and sparse sharp star point nodes. White and electric-cyan micro-granules are densely concentrated along curling folds, contrast with subtle translucent near-black blue mist and atmospheric lighting. Very fine cyan points and connectors. Add the dim, curving particle wave running across foreground at y=68-80% just as in reference. Dark natural fades at edges. Realistic cinematic tech poster, tasteful restrained midtones, pockets of extreme brightness, sophisticated fine grain with a few deliberate crisp optical glints. No sphere, no planet, no starscape, no perfect wireframe mesh. No large light blobs. Match cropping, silhouette, particle density, fine network motif and asymmetry of reference. Exactly zero text or UI.

The mobile asset was generated separately using the desktop artwork as the visual reference. The generator received this prompt.

> Generate a standalone, landscape 5:4 cinematic asset for the MOBILE SwarmCloud website, taking the attached desktop artwork as a material and silhouette reference. This is the close, full-entity shot in the middle of a mobile composition, not a website mockup and not a crop of the reference. Reframe the whole cloud as an airy asymmetrical multi-fold manta-like computational cloud, sweeping from the lower left and rising into a turquoise ivory folded crest around x=58%, y=30%, with one modest satellite wisp on the upper right. Keep all outer tips and foreground wisps within the frame, full wide spread 82% of width, upper edge around 16%, lower edge around 83%; give the organic shape 7–10% breathing room on the left and right. Beautiful legible shape at 390px, a continuous billowing, curling light ridge, a few distinct translucent folds with a dark hollow interior, thousands of fine cyan and ivory dots and very fine sparse connecting lines, selected electric bright hotspots and dark negative spaces. Crisp powdery grains, atmospheric volume, near-black background #06090b with edges fading naturally to black; one very subtle foreground dust ridge near the bottom. Match the refined cinematic sense and detailed filaments of reference; reduce the number of large connective polygons. No sphere, no flatter pile of waves, no sea, no landscape, no typography, no UI, no text, no logo, no frames or borders. Faithful SwarmCloud atmosphere but separately art-directed for an uncropped 5:4 viewport.

## Visual refinement

| Before | After | Why |
| --- | --- | --- |
| The cloud bent when the cursor moved | Timed signals carry moving points and trails through a stationary cloud | Gives the eye a path to follow and preserves the approved silhouette. |
| Bodoni's sharper hairlines dominated the headline | A lighter Cormorant Garamond display setting with recalibrated tracking and leading | Brings the curves and proportions closer to the approved lettering. |
| The mobile crop cut through the cloud and squeezed its metrics | A separate full-silhouette mobile image, in-flow artwork position, and balanced metric labels | Gives the cloud its own room without competing with the CTA or text. |
| The tablet ridge competed with the headline | Shifted the artwork right and extended the text scrim | Preserves the contrast of the serif at intermediate widths. |
| Draft alignment put the navigation slightly left of reference | Shifted the center navigation and aligned the hero text margin | Preserves the approved asymmetric composition. |

The visual review used the supplied concept for the layout, Lusion’s full-viewport art direction for interaction research, and Three.js documentation for geometry buffers and draw-range limits. [Lusion](https://lusion.co/) · [Three.js BufferGeometry](https://threejs.org/docs/pages/BufferGeometry.html) · [Three.js ShaderMaterial](https://threejs.org/docs/pages/ShaderMaterial.html)

## Phase 1B story and demonstration

The product introduction leads into a scroll-controlled animation that follows tile 06 through split, dispatch, disconnect, reassignment, return, and assembly. The same tile and image grid remain in the scene throughout, and the grid expands to show the final result. Chapter controls provide direct access to each scene. With reduced motion enabled or on a short viewport, those controls switch between still states without extending the scroll area. The fractal artwork starts loading as the reader approaches the sequence.

The separate hands-on simulator uses deterministic local state, synthetic worker durations, and the same illustrative artwork. It assigns at most one active tile to a worker. Disconnecting the desktop returns its unfinished tile to the queue and leaves completed tiles intact. The simulation pauses outside the viewport or in a hidden tab. Both experiences carry a visible Simulation label.

The story uses the browser’s CSS view timelines for editorial reveals. The topology renderer uses three cubic Bézier curves, with packets positioned on those same curves. Disconnected routes use a subdued dashed stroke. Reduced motion keeps the chapters and recovery controls usable with static routes. The story reuses the Phase 1A typography and motion tokens across both themes. [Chrome guidance on scroll-driven animations](https://developer.chrome.com/docs/css-ui/scroll-driven-animations)

The two Phase 1B assets were generated with the built-in image generation mode, using the existing cloud artwork as a palette reference. The original prompts follow.

**Device photograph**

> Generate a wide 3:2 editorial photograph for SwarmCloud’s technology product story. Reference image gives palette and atmosphere only. A real open graphite laptop front-left, a smartphone in front-right held upright by an invisible simple stand, and a modest dark desktop with monitor farther back-right, ordinary hardware with no brands on a near-black tabletop. Mid-distance elevated three-quarter view, industrial design campaign photography. Very dark near-black studio background and near-black matte surfaces (#06090B), clean cyan rim lighting only on the hardware edges, quiet reflections, a restrained point light drifting between the devices like dust, and no big holographic graphics. Soft ivories in small reflections. Keep devices distinct, convincingly photographed and physically proportioned. Background blends into near black on all edges so the image can be integrated into a long editorial page. Keep the far left darker and let most of visual weight sit in the middle and to the right. No text or UI overlays, no logos, no decorative typography, no people, no signs, no red/purple. Frames on the screens should remain dark with abstract faint light.

**Illustrative workload**

> Generate a square standalone render of an aurora-inspired mathematical fractal for a SwarmCloud workload simulation. This image is the illustrative output users see reassembled from nine square tiles. Reference artwork informs the near-black graphite background with electric cyan and ivory, but make the new output distinct: an intricate frost-like fractal spiral with a clearly visible winding logarithmic structure, recursive needle-like detail around several curls, a narrow brilliant cyan-white ridge and fine dark detail, an asymmetrical arc that fills the square and extends texture into most tiles. Deep blue-black recesses. Macro render with restrained glow and a high-end generative art finish. No UI, no borders, no added grid, no text or logos, no planet or galaxy. Crisp at thumbnail scale. The file is an illustrative render, not a benchmark output.

## Daylight theme artwork

The theme toggle remembers the selection in the browser. The original dark palette is the default. The three daylight assets were generated with the built-in image mode using the corresponding dark artwork as a reference. The generation prompts follow.

**Desktop cloud**

> WIDE 16:10 web hero background. Faithfully re-light the supplied dark particle-cloud artwork as a genuinely bright editorial daylight edition, keeping the exact broad silhouette, depth and asymmetrical composition. Background near-uniform opal white #f2f7f7 with a hint of pale cool mist, fading into that near-uniform pale color on all borders. Leave the left 30% and top 12% very pale and empty for dark typography, no obvious dark elements behind the left area. The same giant crest of fine, very sharp glinting dark petrol blue and turquoise particles is on the RIGHT half, with sparse elegant blue-green network lines, and airy folds of refractive icy translucent fibers. Medium-dark detailed teal filaments and cobalt blue-gray structure ensure the cloud reads strongly ON WHITE. Bottom 18% should be largely pale with a few wisps of the wave. Technical luxury product campaign shot, mineral cyan particles in clean daylight, precision rather than plastic, modern and airy. Absolutely no UI, letters, text, numbers, logos, outlines, dark background, black blobs or page elements.

**Mobile cloud**

> Standalone landscape 5:4 artwork for the bright SwarmCloud mobile hero. Re-light the exact organic manta-like billowing particle cloud in the reference under daylight. Its ENTIRE strong asymmetrical silhouette must fit in the frame, dark teal, graphite blue and cyan filaments, pins and very fine sparse connecting lines. Pale opal white #f2f7f7 background, near-uniform at all edges, 7% negative space each side, no dark scene or paper texture. The interior of the cloud is luminous translucent cool air, wrapped by medium-dark blue-green twisting crests with fine cyan highlights. Make it easy to read at 390 pixels. Premium technical design, airy and sharp like a cyanotype in a clean white studio. No text, letters, UI, logos, or borders.

**Device photograph**

> Generate a landscape 3:2 high-end bright technology campaign photograph using the reference studio arrangement. Silver open laptop, a silver and graphite phone upright in front, and a modest silver desktop and monitor behind. Neutral opal white #f2f7f7 tabletop and white cyclorama, clean daylight and gentle cyan reflections. Soft believable shadows. All three screens keep a restrained deep petrol gradient with a delicate cyan particle trace, hardware and studio bright. Wide slightly elevated camera, heavy composition toward the right with empty pale left and pale surrounding border for integration. No text, UI, logos, black backdrop, decor or people.
