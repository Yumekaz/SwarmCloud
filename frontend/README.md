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

The server prerenders the hero and the responsive picture. The browser decodes that artwork before asynchronously loading Three.js. A small luminance mask of the artwork guides seeded particle placement across the cloud’s folds. Each point gets a depth, brightness, and phase. Two GPU draw calls render the point field and selected network connections. Shared shader displacement keeps lines and their endpoints together, while pointer proximity deforms and illuminates the active area. The generated artwork supplies the original silhouette, shadow detail, and a coherent fallback. Native HTML keeps the text, navigation, dialog controls, and metrics accessible.

Desktop starts with 16,000 points, and compact layouts start with 7,000. Persistent slow frames reduce draw count and pixel ratio, with a lower frame-rate cap if needed. The renderer pauses for hidden or out-of-view stages and frees its buffers and listeners on teardown. Reduced motion skips WebGL initialization. If a context is unavailable or lost, the artwork remains visible. This phase uses no bloom or other post-processing pass.

Color, typography, layout gutters, and interaction timing are CSS tokens in `app/globals.css`. Bodoni Moda and DM Sans are self-hosted through the locked Fontsource packages, which include their SIL Open Font License files. The mark and icon paths are separate from the generated raster artwork.

## Artwork

| Asset | Use |
| --- | --- |
| `public/images/swarm-cloud.webp` | Desktop atmospheric layer, live particle density source, and WebGL fallback. 1586 × 992, 218,368 bytes. |
| `public/images/swarm-cloud-small.webp` | Smaller version of the same art for compact screens. 1024 × 640, 87,436 bytes. |
| `public/swarm-mark.svg` | Scalable particle mark for the wordmark and favicon. |

The standalone atmosphere was generated with the built-in image generation mode using the approved screenshot as the reference. The PNG was encoded as two WebP sizes. The generator received this prompt.

> Use case: stylized-concept. Reference image: approved SwarmCloud design. Create ONLY standalone cinematic environmental artwork for this landing page. Recreate the atmospheric cloud and its framing as faithfully as possible, removing every trace of all lettering, layout, branding, UI, navigation, numbers, dividers, icons, and buttons. Wide landscape 16:10 full bleed composition. Near-black background (#06090b) with generous dark negative space over left 29% and over top 9% and bottom 13%. Massive irregular organic three-dimensional luminous particulate cloud begins at x=30%, y=58%, expands to a high ivory/cyan wispy ridge at x=61%, y=14% then folds and flows down towards right edge x=96%, y=50%. The main body is wide, wavy, asymmetric, hollow and richly layered, centered at x=67%, y=44%, with a dark interior interspersed with fine computational triangulation and sparse sharp star point nodes. White and electric-cyan micro-granules are densely concentrated along curling folds, contrast with subtle translucent near-black blue mist and atmospheric lighting. Very fine cyan points and connectors. Add the dim, curving particle wave running across foreground at y=68-80% just as in reference. Dark natural fades at edges. Realistic cinematic tech poster, tasteful restrained midtones, pockets of extreme brightness, sophisticated fine grain with a few deliberate crisp optical glints. No sphere, no planet, no starscape, no perfect wireframe mesh. No large light blobs. Match cropping, silhouette, particle density, fine network motif and asymmetry of reference. Exactly zero text or UI.

## Visual refinement

| Before | After | Why |
| --- | --- | --- |
| Static atmospheric prototype | Luminance-guided WebGL points, a sparse live connection layer, and pointer-driven deformation | Preserves the approved folds while adding visible depth motion. |
| Weight-only serif files | Optical-size serif, tighter desktop leading, and optical left alignment | Brings the headline closer to the approved editorial proportions. |
| Bright mobile ridge reached the supporting copy | Lower image position with a longer scrim above the ridge | Keeps the mobile copy clear while leaving room for the cloud. |
| The tablet ridge competed with the headline | Shifted the artwork right and extended the text scrim | Preserves the contrast of the serif at intermediate widths. |
| Draft alignment put the navigation slightly left of reference | Shifted the center navigation and aligned the hero text margin | Preserves the approved asymmetric composition. |

The visual review used the supplied concept for the layout, Lusion’s full-viewport art direction for interaction research, and Three.js documentation for geometry buffers and draw-range limits. [Lusion](https://lusion.co/) · [Three.js BufferGeometry](https://threejs.org/docs/pages/BufferGeometry.html) · [Three.js ShaderMaterial](https://threejs.org/docs/pages/ShaderMaterial.html)
