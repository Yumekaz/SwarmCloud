# SwarmCloud frontend

Phase 1A is the standalone landing-page hero. The dashboard and live broker telemetry are future work. The metrics show unavailable values and a Preview label, and the primary action opens a short product preview.

## Run locally

Use Node.js 22.20 or newer. Run these commands from the frontend directory.

```powershell
npm ci
npm run dev
```

Open [the local preview](http://127.0.0.1:3000). Use `npm run check` to generate route types and type-check, and `npm run build` followed by `npm start` to test the production build.

## Rendering and visual system

The server prerenders the hero and the responsive picture. The browser decodes the artwork before asynchronously loading Three.js. Three draw calls render the cloud surface, point field, and selected network connections. A shared flow field bends the textured cloud mesh and moves the points and lines with it. Slow ambient waves move the larger folds, while the eased cursor and its wake create a local curl. A luminance mask guides seeded point placement for each responsive shot. When the picture source changes, the browser rebuilds the mask and texture together. The HTML picture supplies the fallback and native HTML keeps the controls accessible.

Desktop starts with 16,000 points, and compact layouts start with 7,000. Persistent slow frames reduce draw count and pixel ratio, with a lower frame-rate cap if needed. The renderer pauses for hidden or out-of-view stages and frees its buffers and listeners on teardown. Reduced motion skips WebGL initialization. If a context is unavailable or lost, the artwork remains visible. This phase uses no bloom or other post-processing pass.

Color, typography, layout gutters, and interaction timing are CSS tokens in `app/globals.css`. Cormorant Garamond, Bodoni Moda, and DM Sans are self-hosted through the locked Fontsource packages, which include their SIL Open Font License files. The mark and icon paths are separate from the generated raster artwork.

## Artwork

| Asset | Use |
| --- | --- |
| `public/images/swarm-cloud.webp` | Desktop atmospheric layer, live particle density source, and WebGL fallback. 1586 × 992, 218,368 bytes. |
| `public/images/swarm-cloud-small.webp` | Smaller version of the desktop art for the intermediate breakpoint. 1024 × 640, 87,436 bytes. |
| `public/images/swarm-cloud-mobile.webp` | Dedicated uncropped mobile cloud study. 1100 × 880, 112,360 bytes. |
| `public/swarm-mark.svg` | Scalable particle mark for the wordmark and favicon. |

The standalone atmosphere was generated with the built-in image generation mode using the approved screenshot as the reference. The PNG was encoded as two WebP sizes. The generator received this prompt.

> Use case: stylized-concept. Reference image: approved SwarmCloud design. Create ONLY standalone cinematic environmental artwork for this landing page. Recreate the atmospheric cloud and its framing as faithfully as possible, removing every trace of all lettering, layout, branding, UI, navigation, numbers, dividers, icons, and buttons. Wide landscape 16:10 full bleed composition. Near-black background (#06090b) with generous dark negative space over left 29% and over top 9% and bottom 13%. Massive irregular organic three-dimensional luminous particulate cloud begins at x=30%, y=58%, expands to a high ivory/cyan wispy ridge at x=61%, y=14% then folds and flows down towards right edge x=96%, y=50%. The main body is wide, wavy, asymmetric, hollow and richly layered, centered at x=67%, y=44%, with a dark interior interspersed with fine computational triangulation and sparse sharp star point nodes. White and electric-cyan micro-granules are densely concentrated along curling folds, contrast with subtle translucent near-black blue mist and atmospheric lighting. Very fine cyan points and connectors. Add the dim, curving particle wave running across foreground at y=68-80% just as in reference. Dark natural fades at edges. Realistic cinematic tech poster, tasteful restrained midtones, pockets of extreme brightness, sophisticated fine grain with a few deliberate crisp optical glints. No sphere, no planet, no starscape, no perfect wireframe mesh. No large light blobs. Match cropping, silhouette, particle density, fine network motif and asymmetry of reference. Exactly zero text or UI.

The mobile asset was generated separately using the desktop artwork as the visual reference. The generator received this prompt.

> Generate a standalone, landscape 5:4 cinematic asset for the MOBILE SwarmCloud website, taking the attached desktop artwork as a material and silhouette reference. This is the close, full-entity shot in the middle of a mobile composition, not a website mockup and not a crop of the reference. Reframe the whole cloud as an airy asymmetrical multi-fold manta-like computational cloud, sweeping from the lower left and rising into a turquoise ivory folded crest around x=58%, y=30%, with one modest satellite wisp on the upper right. Keep all outer tips and foreground wisps within the frame, full wide spread 82% of width, upper edge around 16%, lower edge around 83%; give the organic shape 7–10% breathing room on the left and right. Beautiful legible shape at 390px, a continuous billowing, curling light ridge, a few distinct translucent folds with a dark hollow interior, thousands of fine cyan and ivory dots and very fine sparse connecting lines, selected electric bright hotspots and dark negative spaces. Crisp powdery grains, atmospheric volume, near-black background #06090b with edges fading naturally to black; one very subtle foreground dust ridge near the bottom. Match the refined cinematic sense and detailed filaments of reference; reduce the number of large connective polygons. No sphere, no flatter pile of waves, no sea, no landscape, no typography, no UI, no text, no logo, no frames or borders. Faithful SwarmCloud atmosphere but separately art-directed for an uncropped 5:4 viewport.

## Visual refinement

| Before | After | Why |
| --- | --- | --- |
| Static atmospheric prototype | Luminance-guided WebGL points, a sparse live connection layer, and pointer-driven deformation | Preserves the approved folds while adding visible depth motion. |
| The detailed folds stayed fixed under the moving points | A textured mesh carries the artwork through the same flow field as the points | Makes the main silhouette move with the cursor and ambient motion. |
| Bodoni's sharper hairlines dominated the headline | A lighter Cormorant Garamond display setting with recalibrated tracking and leading | Brings the curves and proportions closer to the approved lettering. |
| The mobile crop cut through the cloud and squeezed its metrics | A separate full-silhouette mobile image, in-flow artwork position, and balanced metric labels | Gives the cloud its own room without competing with the CTA or text. |
| The tablet ridge competed with the headline | Shifted the artwork right and extended the text scrim | Preserves the contrast of the serif at intermediate widths. |
| Draft alignment put the navigation slightly left of reference | Shifted the center navigation and aligned the hero text margin | Preserves the approved asymmetric composition. |

The visual review used the supplied concept for the layout, Lusion’s full-viewport art direction for interaction research, and Three.js documentation for geometry buffers and draw-range limits. [Lusion](https://lusion.co/) · [Three.js BufferGeometry](https://threejs.org/docs/pages/BufferGeometry.html) · [Three.js ShaderMaterial](https://threejs.org/docs/pages/ShaderMaterial.html)
