# Minefigure generation core

These files are vendored from the local `minefigure` project's `shared`,
`web_model/src/mcModel`, and `web_sticker/src/sticker` working tree on 2026-10-08
(base revision `0a9b794f52d3c606e9e97a62085d2e86e351b644`). The original AGPL-3.0
license is retained in `LICENSE`. The frontend builds independently of the
sibling checkout.

The CUTE-10cm sticker layout was updated on 2026-10-16 from Minefigure revision
`2d76477af1d53f27059f84e16eb21c3e2a7e4aa8` (the latest layout change in local
HEAD `b969ae95add4290b68af9ad1f2dee0d891b77f74`). On 2026-12-16 the core was
synced to Minefigure revision `3b6a940c2799de3e325f63666c635cec860c054c` to
migrate `STD-10cm` (`standard`) and unify shared defaults: centered limb splits
on the middle voxel seam, solid connector bars, `0.5 mm` beveled sticker
assembly clearance with flat downward walls, `0.2 mm` outer-first print bleed,
`0.1 mm` per-face cut size compensation (keeping assembly circles fixed),
`11 mm` `CUTE-10cm` shoulder socket depth, and front-matched sticker limb order
(`RIGHT` on left, `LEFT` on right). Each part keeps all six faces inside one
labeled print border. PNG placement and SVG cutting geometry use the same
coordinates.

The `STD-13cm` preset (`std13cm`) follows Minefigure revision
`35ddd524c4c74b2dd30825b8aa0f3c277751c498`. The Standard body, skin layers
and socket locations scale by 1.3 about the feet before the bores are cut.
Socket diameters, depths, split clearance and connectors retain their physical
sizes. The 52 sticker pieces fit on one A4 sheet by stacking the two end
faces beside each limb's four split sides.

The short and long ball connectors follow Minefigure revision
`70becf95b8b70fcd6d3155308be77f1ce2f4b1d9`. Both use a solid Ø4.60 mm
curved stem with 0.45 mm root fillets. The short and long centreline radii
are 4.90 mm and 9.75 mm respectively. A 0.60 mm trim on one ball leaves two
coplanar printing pads separated by the spring slot. The 145° ball axes,
socket diameters and sticker cutouts are unchanged.

The 3D Printing page uses `headOuterScale` from the Minefigure assembly
settings. The outer layer defaults to `8.5 / 8`. Select 8.1 to 9 in tenths
to change the outer width for preview and download. The 8-unit core and
`27.1 / 9` mm per model unit stay fixed. Setting 9 restores the prior shell.
The assembled model, STL, sticker layout, cutter paths, preview animation
and delayed exports use the same setting. Kit orders and production views
use the default scale.

The neck keeps the long connector and Ø7.8 mm bores. All presets use a
10.2 mm head socket and a 9.3 mm torso socket, measured from the nominal
outer-layer planes. Where the skin has no outer layer, the usable depth
decreases by the missing layer's thickness. The trimmed end goes into the head.

The React integration is in `src/pages/figure/print`. It exposes `CUTE-10cm`
(default), `STD-10cm` and `STD-13cm` with the 0.5 alpha threshold and
Minefigure assembly defaults. It ignores Minefigure's saved settings. Both the
preview and STL use the same Manifold solids, while the merged A4 sticker
composer uses the same skin data and assembly settings.

Local adaptations:

- `connectorFrame.ts` shares the ball centres between the solid builder and
  the animation. The preview pivots about their midpoint and keeps connectors
  at print scale throughout articulation. The trimmed end faces the upper arm
  at each elbow and the thigh at each knee. The concave side of the rod faces
  into the bend at both joints.
- Removed the unused legacy `three-bvh-csg` subtraction path; the active solid
  builder uses `manifold-3d`.
- Kept only the page constants and image scaling used by the merged composer
  in `pageComposer.js`.
- Made the WASM URL import statically analyzable by Vite.
- Added TypeScript declarations at the sticker module boundary and explicit
  cleanup for the offscreen guide renderer.
- Printed-color surfaces and assembly guides keep uncovered voxel step walls,
  socket walls, connectors and transparent core texels white. The interactive
  preview defaults to Voxel mode, coloring exposed decor walls from their skin
  pixels. Turning it off restores the printed colors. The alternate colors
  survive CSG as a separate attribute; each viewport switches its own binding
  without changing the exported solids, sticker data or part positions.
- Merged sticker sheets generate only the outer layer and complementary core.
  RGBA resampling copies whole pixels, preparation yields between parts, and
  temporary rasters are released after use. SVG export retains independent
  cutter masks and analytic hole/taper paths; it does not need a combined A4
  cutter bitmap. Model-only order previews skip sticker generation.
- The assembly animation, screen preview and exports share one layout in
  4200×5940 print coordinates. The 840×1188 screen preview scales the final
  placements once and uses small face rasters. Downloads include full-size
  guides, bleed and cutting geometry.
- Both preview and export use the six-face grouping, while keeping EntropyDrop's
  brand, skin name and source information in reserved whitespace. The storefront
  uses fixed body presets and one A4 sheet; unsupported layouts fail rather
  than scattering or silently omitting faces. Minefigure's device settings and
  custom multi-page controls are not included.

No device clients, settings UI, 3MF exporter, or original standalone app UI are
included. Run `npm run test:figure` for the integration's geometry/export checks.
