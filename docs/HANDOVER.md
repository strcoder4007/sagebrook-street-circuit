# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name `riny-land` v0.10.0 |
| Map | **Traced real-city layout (1,400 × 814 m)**: bounds x -700..700, z -407..407 with rectangular stone limit wall; 213 road segments across 66 named streets (north NHAI arterial, east spine, west spine, park loops, two-carriageway Main Boulevard, east residential colony), West Roundabout, 10 named parks (Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar), 5 signposted landmarks (NHAI PIU Gorakhpur, Saumya's Sugarplum, Solarova Energy, Henry Harvin, The Indian Revolutionary School), 731 placed traced buildings |
| Nature | **900 trees** across 5 species (plane/oak/conifer/blossom/birch), **420 flowering bushes**, **320 flower clusters** |
| People | **8 NPC types**; 512-colour HSL clothing palette; ~245 walkers rendered with 16 instanced draw calls along pavements, park paths and the roundabout |
| Lamps | **804 breakable cast-iron lamps** (2 instanced draw calls) along kerbs, roundabout and parks; hit → collider removed, lamp topples |
| Lighting/HUD | Procedural Web Audio + crash thud; minimal HUD counters, speedometer, **wide rectangular minimap** (512×298 cached bitmap + live player arrow), plain PAUSED card |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **17/17 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 34 verification PNGs in git-ignored `screenshots/` |

## Latest pass — layout replaced with the supplied real-city map trace

The entire old circular/Crescent/Canal/River map was removed and replaced with a pixel-faithful trace of the supplied reference map screenshot (2496 × 1450 px).

**Trace pipeline**
- Reference pixels map to world via `mapX(px) = (px - 1248) * 0.561`, `mapZ(py) = (py - 725) * 0.561`; bounds x -700..700, z -407..407 (1,400 × 814 m).
- Roads were traced as 66 polylines (`ROAD_TRACES` in `Layout.ts`), expanded to 213 straight segments (~14.7 km). Local streets use half-width 4.9 m / kerb 0.2 / sidewalk 1.4; arterials (north arterial, east spine, Main Boulevard eastbound/westbound) use 5.2 / 0.22 / 2.0. Road names: west spine, NHAI arterial, east spine, Atharav/Janta/Singh/Cluster 4/Lalji/Durga/Bahubali/Cluster 5 loops, Main Boulevard upper/lower, south spine/loop, east colony roads, Vrindavani Park loop, Malhar roads.
- `West Roundabout` at mapX(122), mapZ(1302) = (-631.686, 323.697), centerline radius 27 px = 15.147 m, half-width 5 m, kerb 0.22, sidewalk 1.8. Paved island with grass ring, sand centre and collidable planter.
- 10 parks traced from map rectangles with lawn, cross paths, park sign (English + Hindi), tree grove, lamps and NPC walking loops.
- 5 signposted landmarks with custom buildings and signs: `landmark-nhai` (-53.9, -324.8, 38×20), `landmark-saumya` (-323.1, -69.0, 12×9), `landmark-solarova` (-590.2, 12.9, 14×10), `landmark-henry` (466.8, -39.3, 20×12), `landmark-school` (407.8, 389.9, 86×16).
- Building footprints: the reference screenshot's gray/cream building pixels were component-labelled, guillotine-split into ≤64 px rectangles (878 raw rects) and filtered against road corridors, roundabout, parks, landmarks and bounds → 738 rects written to `src/world/mapBuildings.ts`. At runtime `CityDistrict` re-checks clearance and bounds (731 placed), turns each rect into a 1–4 storey building with windows on all four facades, door, cornice, roof/parapet/roof tank, and a `grid-b-*` collider.

**Other changes**
- `Track.ts` rewritten around `ROADS` + `ROUNDABOUTS`: full-length sidewalk slabs at `roadY - 0.006`, asphalt bands with tiny per-edge lifts, dashed centre markings, roundabout ring/apron/island meshes; `surfaceInfoAt` = road > pavement > grass (terrain height); unit-tested headless.
- `CityBuildings.ts` rewritten (parks, signs, landmarks, traced buildings, roundabout planters); removed river/pond/warehouse/canal/Town Hall/hospital/school/academy/Crescent code.
- `Bridges.ts` deleted; `World.ts` simplified (terrain flat pad, no terrace rows, no river/pond pads). `Car`/collision rectangular bounds unchanged (still unit-tested).
- `Streetscape.ts` rewritten: 900 trees (parks, alternating-side street trees, open-plot/boundary fill), 420 bushes, 320 flowers, benches/bins/postboxes/bus shelter, 7 parked cars, RINY LAND gateway on the northern arterial near spawn, welcome board, rectangular stone city wall.
- `BreakableLamps.ts` sites from road kerbs (38 m spacing), roundabout and parks → 804 lamps. `NPCs.ts` routes from pavements (alternating side), roundabout loop and park paths → 245 NPCs (8 types, 512-colour palette).
- `Minimap.ts` rewritten: 512×298 canvas mapped to 1400×814 bounds; pale land, blue-grey traced roads, shaded/unshaded park rects + green dots, traced building footprints, tinted landmarks/school, roundabout, city border and compass N; CSS card `aspect-ratio: 512 / 298`, width `clamp(190px, 21vw, 300px)`.
- Config: terrain 1900 m / 300 segments, flat pad 850 m + 45 blend, fog 150–780, camera far 1900, spawn (-357.9, -382.1, yaw π/2), `track.halfWidth` 5.2 / sidewalkWidth 1.4 (debug/reference values).
- Tests rewritten: `tests/unit/surface.test.ts` (2 tests) validates the dense network/bounds and road/pavement/grass/roundabout classification of every road midpoint. `tests/game.spec.ts` (17 tests) uses `Layout.ts` imports for coordinates; driving tests use clear straight segment `colony-h835-1` (z = 61.74 m, x 402→523); new screenshots 16–34 cover arterial, roundabout, parks, landmarks, school, bakery, Henry Harvin, Solarova, Durga, colony streets, Main Boulevard.
- Docs/README/AGENTS/ARCHITECTURE rewritten for the traced city.

**Verification**
- Geometric audit: 0 building/road offenders (ignoring the roundabout planter inside the island ring), 0 building/park offenders, 0 out-of-bounds buildings.
- `npm run build` passes; `npm run test:unit` 12/12; `npm run test:e2e` 17/17 fresh server, clean console.
- Scene: ~369 draw calls, ~2.38M triangles, 60 FPS test Chrome, ~2–3 s load. Counts: trees 900, bushes 420, flowers 320, lamps 804, NPCs 245, colliders 2497 (camera 736).
- Screenshots inspected after sign-size and side-window fixes (park signs resized to 4.8–7.2 m × 1.0–1.5 m, landmark signs capped at 2.6 m height, windows added on ±X facades).

## Known limits / deferred work

- No moving traffic, NPC–car collision, skid marks/smoke/sparks, replay, key rebinding, GLB vehicle, touch controls or gamepad menus.
- Traced buildings are simplified axis-aligned boxes; 109 raw footprints were dropped near roads (plus 31 in parks/landmarks/outside bounds) so every placed building is clear of road corridors, and 7 more rects were skipped at runtime.
- The reference map's short road gap on the west spine around the bakery block is preserved as two dead-end stubs (not connected through).
- West spine/bakery block has open grass yard space around the custom bakery landmark.
- Audio requires a first key/click gesture; build warns about the Three.js chunk (>500 kB) — expected.

## Key files quick reference

- `src/world/Layout.ts` — pixel trace helpers, `CITY_BOUNDS`, `ROAD_TRACES`/`ROADS`, `ROUNDABOUTS`, `PARKS`, `LANDMARKS`, `GATEWAY`, distance helpers.
- `src/world/mapBuildings.ts` — 738 traced building rects `[x, y, w, h, cream]`.
- `src/world/Track.ts` — road/roundabout meshes and surface queries.
- `src/world/CityBuildings.ts` — parks/signs, landmarks, traced buildings, planters, overlap guard.
- `src/world/Streetscape.ts` — trees/bushes/flowers, furniture, parked cars, gateway, welcome board, boundary wall.
- `src/world/BreakableLamps.ts`, `src/world/NPCs.ts` — instanced lamps and walkers.
- `src/ui/Minimap.ts`, `src/ui/HUD.ts`, `src/style.css` — wide rectangular minimap + HUD.
- `tests/game.spec.ts`, `tests/unit/*.test.ts` — Playwright and Node tests.
