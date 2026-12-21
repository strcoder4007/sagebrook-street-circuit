# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name `riny-land` v0.36.0 |
| Map | **Scaled traced real-city layout (831.36 × 967.2 m, 48% linear scale, same aspect; 20% smaller than the previous 0.6 layout)**: bounds x -495.36..336, z -398.4..568.8; west boundary is a north-south lake (`LAKE_SHORE`, water mesh, stone embankment + 56 `lake-bank-*` colliders) extending from the north-west map to the southern Sahara Estate map; 404 road segments (~10.08 km) across the main city, north-west extension and south-west/southern Sahara Estate extension, all 50% wider with wider footpaths (cluster interior asphalt halved to one lane); south-west lakeside duplicates consolidated into one raised Ramgarh Taal Road with clean side-road junctions; West Roundabout (5.386 m centreline radius, 2.52 m half-width); 10 fenced named parks (inset 2.2 m from traced bounds); 12 signposted landmarks incl. Bharat Mata Mandir set back behind a front garden; 8 numbered + 3 New Yaman clusters with overhead entrance arches and 363 identical narrow road-fronting one-storey houses on private walled lawn plots with gates and back-to-back cluster seams; 534 placed houses (142 main-map + 29 south-west/southern + 363 cluster houses), 85 five-storey blocks right of Malhar Park road; big central roundabout pole |
| Nature | **900 trees** across 5 species, **420 flowering bushes**, **320 flower clusters** |
| People | **8 NPC types**; 512-colour HSL palette; ~206 walkers in 16 instanced draw calls; car impacts throw pedestrians with speed-scaled impulse |
| Lamps | **111 breakable cast-iron lamps** (90% reduced, 2 instanced draw calls); hit → collider removed, lamp topples |
| HUD | Minimal counters, 0–360 km/h speedometer, **rotating heading-up zoomed local minimap** (280 × 163 m window around the car), **borderless full-map modal on M/Esc**, PAUSED overlay |
| Controls | Shift **or X** nitrous, M full map, Esc close map, **N** mute; R resets to spawn in front of Bharat Mata Mandir |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **13/13 passed** |
| Browser tests | `npm run test:e2e` — **18/18 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 49 verification PNGs in git-ignored `screenshots/` |

## Latest pass — visual polish and showcase test pass (v0.36.0)

- **Roundabout proportions fixed** — after the 20% map shrink the planter radius was still clamped at 2.2 m on a 2.87 m island; `planterR` now scales with the island (`islandR * 0.58` ≈ 1.66 m), leaving a proper paved apron and grass ring. The central pole shrank from 22 m to 12 m with proportional gold bands/beacon and collider.
- **Landmark facades polished** — generic landmark builder now adds side-facade windows on all landmarks, front doors with a hotel canopy/frame for office/shop/bakery/hotel, and no longer hides the school facade behind oversized wing boxes (schools keep the entrance portico). Free-standing landmark and park signs are double-sided so cricket/pool signs no longer show a blank back from the road.
- **Cleaner showcase screenshots and tests** — E2E landmark shots (F.F.P. Play School, cricket ground, Lake View Club & Hotel, swimming pool) now use a `teleportFacing` helper that places the car on the nearest road facing the landmark and asserts `car.surface === 'road'`; added a median-tree check (≥3 trees along `SAHARA_CLUB_MEDIAN`). Inspected the regenerated spawn, roundabout, Mandir, landmark, cluster and full-map screenshots.
- **Counts** — unchanged network/houses (404 segments, ~10.08 km, 534 houses, 1,763 vehicle / 543 camera colliders, 111 lamps, 206 NPCs, 900 trees, ~80 calls, ~199k triangles); unique clothing colours ~166; version **0.36.0**.
- **Tests** — build passes, unit 13/13, Playwright 18/18 clean console on a fresh server.

## Previous pass — dual Sahara Estate Club Road, hotel road, south-lane connector removed (v0.35.0)

- **Parallel Sahara Estate Club Road lane + tree median** — added `sw-sahara-west-parallel` emerging from the roundabout and running parallel to `sw-sahara-west` into `sw-ramgarh`, separated by the exported `SAHARA_CLUB_MEDIAN` grass divider (midpoints between the two lanes); `Streetscape` explicitly plants median trees there (5 conifer/blossom/plane trees placed, all 900 trees preserved).
- **South-lane connector removed** — deleted the horizontal `sw-h720` road between the Club Road/lake side and vertical Sahara South Lane (`sw-v648` remains joined to Abandoned Road).
- **Sahara Club Hotel Road added** — new `sw-sahara-hotel` trace ("Sahara Club Hotel Road") branches south from the new Club Road lane at `[539.6, 370.8]`, runs west of the cricket ground to the Sahara Club hotel (passing beside its frontage so the hotel stays facing the road), then turns east to meet Abandoned Road at `[672, 1400]`.
- **Counts** — 404 road segments (~10.08 km, 42 unique names), 534 placed houses (142 main + 29 SW/southern + 363 cluster), 1,763 vehicle colliders, 543 camera colliders, 111 lamps, 206 NPCs, 900 trees, 420 bushes, 320 flowers, 80 draw calls, ~199k triangles; version **0.35.0**.
- **Tests** — unit 13/13 (parallel Club lane connection, median/hotel road junctions, `sw-h720` absent, `sw-v648` still meeting Abandoned Road); Playwright 18/18 clean console on a fresh server; full-map screenshot inspected: dual Club Road with median, horizontal connector gone, hotel road linking to Abandoned Road.

## Previous pass — West Edge Road meets roundabout; Lalji Park Link removed (v0.34.0)

- **West Edge Road meets roundabout** — extended `west-spine-north` (West Edge Road) south from old px y1021 to the north rim of the West Roundabout at `[122, 1282]` (world endpoint on the roundabout centerline ring); the road is now continuous from the north arterial down to the roundabout.
- **Lalji Park Link removed** — deleted the `west-spine-link` trace ("Lalji Park Link"); `lalji-bottom` still closes the Lalji Park loop onto `west-spine-lower` and `sw-colony-v988` continues straight south to the boulevard. Road network stays 376 segments (one removed, one added), 41 unique names, ~9.71 km.
- **Counts** — 534 placed houses (142 main + 29 SW/southern + 363 cluster; Cluster 8 now 33), 1,759 vehicle colliders, 543 camera colliders, 107 lamps, 199 NPCs, 900 trees, 420 bushes, 320 flowers, 80 draw calls, ~197k triangles; version **0.34.0**.
- **Tests** — unit 13/13 (asserts `west-spine-link` absent and West Edge endpoint on the roundabout ring); Playwright 18/18 clean console on a fresh server; full-map screenshot inspected: West Edge Road runs to the roundabout, Lalji Park Link gone.

## Previous pass — whole layout/map shrunk 20% (v0.33.0)

- **Map 20% smaller** — `LAYOUT_SCALE` 0.6 → **0.48** (52% of the original trace, same aspect). `MAP_SCALE` 0.3366 → **0.26928**; bounds shrink from 1,039.2 × 1,209 m to **831.36 × 967.2 m** (x -495.36..336, z -398.4..568.8); road network length 12.12 → **9.69 km** (376 segments); roundabout radius 6.732 → 5.386 m (half-width 3.15 → 2.52 m); road/kerb/footpath widths, park rects, landmarks, lake, building footprints and cluster zones all scale with the layout.
- **Layout-dependent constants scaled** — spawn moved to **(-317.48112, 151.728)** (same road spot in front of Mandir, east-facing); lake causeway ramp 14.4 → **11.52 m**; western plateau ramp 24 → **19.2 m** (edge at x < -412.224); all 10 cluster seam lines multiplied by 0.8; cluster house plots, cars, lamps/NPCs keep their fixed world sizes.
- **Counts after shrink** — 536 placed houses (142 main + 30 SW/southern + 364 cluster: 55/38/33/34/50/39/39/34 numbered 1–8 + 42 New Yaman; 34 in Cluster 8), 85 five-storey Malhar-right blocks, 1,761 vehicle colliders, 545 camera colliders, 107 lamps, 199 NPCs, 900 trees, 420 bushes, 320 flowers, 80 draw calls, ~197k triangles. Docs/AGENTS/README updated.
- **Tests** — unit 13/13 (bounds/aspect updated to 0.48, cluster-lane width and outer width updated); Playwright 18/18 clean console on a fresh server. Thresholds adjusted for the smaller map (camera colliders ≥500, vehicle ≥1650, cluster houses ≥300, Cluster 8 >25, east-spine row range scaled by `LAYOUT_SCALE / 0.6`). The E2E roundabout-island car placement was replaced by the ring-road surface check because the shrunken island/planter no longer physically fits the fixed-size car; island pavement classification remains asserted in the unit test.

## Previous pass — building next to Bharat Mata Mandir replaced by garden lawn (v0.32.0)

- **Building removed beside Bharat Mata Mandir** — deleted the `swBuildings.ts` rect `[891,212,63,37]` that was placed at (-416.2, 176.6) directly against the Mandir/garden (west side). The spot is now open green lawn/garden next to the temple; `swBuildings.ts` 43 → 42 rects, placed south-west/southern houses 32 → 31. Other nearby buildings and the garden hedge/path/flower layout stay.
- **Counts** — 656 placed houses (146 main + 31 SW/southern + 479 cluster), 1,881 vehicle colliders, 665 camera colliders, 80 draw calls, ~220k triangles; version **0.32.0**.
- **Tests** — unit 13/13, Playwright 18/18 clean console on fresh server; inspected Mandir view from the road (open lawn beside temple, no adjacent building).

## Previous pass — Lake View/Studio removal, Sahara Garden removed, Cluster 1 loop closed (v0.31.0)

- **Lake View / Studio area removed** — deleted `nw-top-lane` and `nw-curve-stub` (Lake View Lane) and `nw-tr-stub1/2` (Studio Lane) from `ROAD_TRACES`, removed the **Lake View Studio** landmark (`landmark-lake-view-studio`), and deleted the 12 traced `mapBuildings.ts` footprints around those lanes/studio (mapBuildings 718 → 706 rects). F.F.P. Play School area stays.
- **Cluster 8 (Lalji Park) fixed** — removed **Sahara Garden** park (`PARKS` 11 → 10, fence colliders 84 → 80) and `sw-colony-v1128` ("Sahara Garden Road"); trimmed `west-spine-lower` tail so it meets `lalji-bottom` at the loop's south-east corner; `sw-colony-v988` ("Sahara Colony Road") is now the single straight road running south to the boulevard (extended slightly to meet `sw-east-upper`). Seam map updated (removed sw-colony-v1128).
- **Cluster 1 loop closed** — `atharav-lane-top` now starts on `west-spine-upper` at `[512, 240]` and runs to `[345, 270]` (old dangling west branch removed), closing the Atharav Park road loop.
- **Counts** — 376 road segments (~12.12 km, 42 names), 10 parks, 12 landmarks, 479 cluster houses (72/49/44/48/67/46/50/45 numbered 1–8; 17/19/22 New Yaman 1–3), 657 placed houses (146 main + 32 SW/southern + 479 cluster), 1,882 vehicle colliders, 666 camera colliders, 107 lamps, 210 NPCs, 900 trees, 420 bushes, 320 flowers, 80 draw calls, ~220k triangles; version **0.31.0**.
- **Tests** — unit 13/13 (asserts removed lanes/studio/park, closed Atharav loop, Cluster 8 straight road + corner connection); Playwright 18/18 clean console on fresh server (title/checks updated for 10 parks, 49 screenshots); full-map screenshots inspected: Atharav loop closed, Lalji loop clean with one straight road south, NW studio/lanes/buildings gone.

## Previous pass — Sahara South Loop removed (v0.30.1)

- **Sahara South Loop removed** — deleted the `sw-south-branch` road trace (`Sahara South Loop`) from `SW_ROAD_TRACES` in `Layout.ts`; `sw-h720`/`sw-v648` still join `sw-ramgarh` and `sw-v713-south` (Abandoned Road). Roads: 420 → **407 segments** (~12.61 km); full-map labels follow automatically (45 unique road names). Unit test asserts the trace is gone; docs updated.
- **Tests** — unit 13/13, build passes.

## Previous pass — 60 FPS performance rebuild, Abandoned Road rename

- **Software-WebGL 60 FPS** — `Renderer` detects SwiftShader/llvmpipe, disables antialiasing and dynamic shadows, caps pixel ratio at 1 and adapts the internal render scale (starting 0.35 for software, floor 0.1; hardware stays at 1). World/car materials are Lambert/Basic, and `StaticMerge` bakes static untextured Lambert parts into shared vertex-coloured `MeshBasicMaterial` meshes with directional lighting baked into vertex colours (no normals/UVs sent). Triangle count dropped from ~3.06M to **~226k** (CityDistrict 105k, Streetscape 46k, NPCs 34k, Track 23k, Terrain 8k, Lamps 6k, Car 4.4k, Environment 0.5k); draw calls ~459 → **~81**; NPC count ~329 → **220** (density cut ~1/3); terrain 400 → 64 segments; car wheel spin groups merged; PMREM environment map removed; minimap redraw throttled to ~30 Hz. No runtime external assets.
- **Road rename** — "Sahara South Road" renamed to **"Abandoned Road"** in `Layout.ts` (full-map labels follow); README updated.
- **Counts** — 81 draw calls, 226k triangles, 407 road segments (~12.61 km), 483 cluster houses, 672 houses total, 1,909 vehicle colliders, 682 camera colliders, 113 lamps, 220 NPCs, 900 trees, 420 bushes, 320 flowers; version **0.30.0**.
- **Tests** — unit 13/13; Playwright 18/18; load assertions updated for the reduced mesh budget (triangles > 150k, draw calls > 40).

## Previous pass — connected shortened West Spine area, east-facing spawn, elevated western 10% plateau

- **Cluster 8 connectivity + shortened area** — shortened `cluster-8` zone to old px y1022 (aligns with the trimmed West Spine end) and added `west-spine-link` from the West Spine end at (-378.9, 99.6) to `lalji-bottom` (-309, 93.2), reconnecting the road network around the clusters; 483 cluster houses, 672 total, 420 road segments (~12.72 km), 1,909 vehicle colliders, 682 camera colliders, 113 lamps, 329 NPCs, 459 calls, 3.06M tris; version **0.29.0**.
- **Start facing East** — `CONFIG.car.spawnYaw = Math.PI / 2` (car faces +X east at spawn and after `R`); spawn coordinates unchanged in front of Bharat Mata Mandir.
- **Whole west 10% elevated** — new `westElevationAt(x)` plateau helper lifts the western 10% of map (x < -515.28, 24 m ramp inside edge) by 2.4 m across terrain, lake water, embankments/colliders, lake roads/pavements/props, and pedestrians; retaining walls now use local terrain height. Unit test asserts west grass and south lake road heights; E2E adds east-facing spawn assertion.
- **Road names on full map** — all 420 road segments carry non-empty names (unit asserted); the `M` full-map modal now renders a rotated label for every named road (46 names) along its longest trace with a white halo, in addition to park/landmark/lake labels.

## Previous pass — back-to-back cluster plots, Cluster 8 cleanup, west-spine trim, east-spine east-facing rows

- **Cluster 8 layout fixed** — removed the X-marked curved `sw-north-colony` loop (kept the checked straight `sw-colony-v988`) and trimmed the far-left West Spine road at both ends: the north start meets the top-arterial junction and the southern `sw-north` tail toward the roundabout is removed. Cluster 8 now holds 72 houses along the remaining straight streets, all orthogonal to the grid.
- **Clusters meet back-to-back** — shared seam lines for every adjacent cluster pair (4 horizontal top/bottom row pairs and 6 vertical column boundaries). Outward-facing rows keep houses/gates at the road front and extend the rear lawn + boundary wall to the shared seam (-0.09 m clearance per side) so clusters meet back-to-back with no empty strip. `janta-bottom` closes the Janta loop.
- **East-spine rows facing east** — Cluster 4/5 zones extend east to old px 1702 so 25 new private plots line the west side of `east-spine` with fronts/gates/windows facing east toward the road (the empty strip marked “HOSTEL” replaced with road-facing houses).
- **Counts** — 459 draw calls, 3.07M triangles, 419 road edges (~12.65 km), 1,916 vehicle colliders, 690 camera colliders, 510 cluster houses (75/49/44/48/67/46/50/72 + 17/19/23 New Yaman), 680 houses (151 main + 19 SW/southern + 510 cluster), 112 lamps, 328 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.28.0**.
- **Tests** — unit 13/13 (removed SW traces, West Spine trim, `janta-bottom` closure); Playwright 18/18 clean console, frontage-road checks for all 510 houses, Cluster 8 alignment, east-spine east-facing row check, updated thresholds (vehicle ≥1800, camera ≥620). Audited 510 plots for road/park/overlap clearance and inspected the new layout.

## Previous pass — private walled lawn plots and gates for every cluster house; Cluster 8 rows squared

- **Per-house private plot** — every cluster house now sits in its own **7.2 × 15.65 m** plot: a green lawn surrounds the house on all four sides (1.0 m side lawns, 1.25 m front, 0.9 m rear); a **0.68 m high × 0.16 m thick boundary wall** wraps all four sides with 1.0 m corner pillars; the front wall splits for a **1.24 m gate** flanked by 1.26 m brown posts with dark iron rails and five vertical bars, centred on the paved walkway/door at local +Z (plot front 0.28 m behind the outer footpath). Plots keep a 0.45 m gap (7.65 m pitch) and reserve their footprint from trees.
- **Rows follow straight street runs** — `buildClusterInfill` groups each trace into straight runs (≤12° direction change), centres rows along each run, and skips sharp corner-connector segments shorter than two plot widths. Every house/gate is square to its frontage; 418 houses placed (69/41/38/30/31/39/34/77 numbered 1–8; 17/19/23 New Yaman 1–3). **Cluster 8 fix:** all 77 houses are now orthogonal to its street grid (previously short curved/tilted kink segments produced small angled rows); 0 road/park/cluster/plot overlaps, all house fronts face their frontage road.
- **Counts** — 459 draw calls, 2.97M triangles, 427 edges, 1,827 vehicle colliders, 599 camera colliders, 418 cluster houses, 589 houses (152 main + 19 SW/southern + 418 cluster), 114 lamps, 332 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.27.0**.
- **Tests** — unit 13/13; Playwright 18/18 clean console, now asserting every cluster house faces its frontage road and every Cluster 8 house is orthogonal to the grid; thresholds adjusted for the larger plots (vehicle ≥1750, camera ≥560). Audited all 418 plots for road/park/plot/zone clearance and inspected the new lawn/wall/gate plots in-game.

## Latest pass — one-lane, 50%-narrower cluster interior roads

- **Single-lane cluster streets** — added `CLUSTER_ROAD_WIDTH_FACTOR = 0.5` and, after `CLUSTERS` are defined, halved `halfWidth` for all 111 road segments whose midpoint lies inside a cluster zone (main-map local 4.41 → 2.205 m; SW local 3.51 → 1.755 m). Kerbs and footpaths keep their normal widths so the footpath between houses and road remains usable; `Track` skips centre-dash markings on one-lane cluster roads (`edge.halfWidth <= 2.5`). The narrower carriageway lets more of the identical garden-spaced houses fit along cluster streets: cluster houses rose from 513 to **543**.
- **Cluster banner clearance fix** — banner arch half-span now expands until both posts clear every road corridor with ≥0.32 m clearance, fixing the new-yaman-cluster-3 arch post on the wider boundary segment; sign width follows half-span.
- **Counts** — 455 draw calls, 2.86M triangles, 427 edges, 1,952 vehicle colliders, 724 camera colliders, 543 cluster houses, 714 houses (152 main + 19 SW/southern + 543 cluster), 114 lamps, 332 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.26.0**.
- **Tests** — unit 13/13 (asserts cluster road half-width 50% and outer street unchanged), Playwright 18/18 clean console; audit 0 road overlaps, 0 map houses overlapping cluster zones, all 543 cluster houses identical dimensions. Inspected narrowed lane street and full-map screenshots.

## Previous pass — rotating heading-up minimap, identical garden-spaced cluster houses only

- **Rotating local minimap** — `Minimap.update` now draws the cached city bitmap through a transform centred on the car and rotated by `yaw - π`, so the HUD minimap rotates with heading (forward is always up); player arrow stays fixed at centre pointing up and the `N` compass marker orbits the canvas rim. The `M` full-map modal remains north-up with a rotated heading marker. Redraw still happens only when position/yaw changes.
- **Uniform cluster houses with garden space on all sides** — added `overlapsCluster` to `buildMapBuildings` so any `grid-b-*`/`grid-sw-*` map house whose footprint (plus margin) would touch a cluster zone is skipped: **0** map houses remain inside/overlapping cluster rectangles (152 main + 19 SW/southern remaining). `buildClusterInfill` keeps all houses identical narrow/long 5.2×13.5 m one-storey models facing the road, now with 1.0 m side garden gaps (6.2 m pitch), 1.5 m front garden + connecting walkway, 0.8 m clearance on other sides and 0.4 m road clearance; clusters hold **513** uniform houses (cap 150/zone).
- **Counts** — 455 draw calls, 2.84M triangles, 427 edges, 1,921 vehicle colliders, 694 camera colliders, 513 cluster houses, 684 houses (152 main + 19 SW/southern + 513 cluster), 113 lamps, 332 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.25.0**.
- **Tests** — unit 13/13; Playwright 18/18 clean console (added same-position/different-yaw minimap rotation assertion and cluster-house dimensions uniformity assertion; adjusted left-zone map-house threshold to >60 after removing cluster-overlapping map houses). Inspected rotated minimap and a cluster street screenshot.

## Previous pass — 7Taxi landmark rebuilt as six-storey red-and-white "Complex"

- **Complex landmark** — `landmark-7taxi` renamed from `7Taxi` to **Complex** (minimap/full-map label follows). Rebuilt as **6 storeys** (~19.7 m tall, 22.5 m collider) with red walls and white trim/storey bands/roof, a white entrance surround with red door and a white/red **COMPLEX** sign band mounted between the ground and first floors. Palette/sign colours changed from cream/blue to red/white; only the landmark display name changed, IDs (`landmark-7taxi`) and `7Taxi Lane` road names remain stable.
- **Counts** — 455 draw calls, 2.87M triangles, 427 edges, 1,938 vehicle colliders, 711 camera colliders, 512 cluster houses, 701 houses, 113 lamps, 332 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.24.0**.
- **Tests** — unit 13/13 (asserts landmark name `Complex`), Playwright 18/18 clean console (asserts landmark-7taxi collider height > 20 m).

## Previous pass — Cluster 8 / Lalji Park road grid completed

- **West Spine Road gap closed** — `west-spine-lower` now starts where `west-spine-upper` ends (old-map py651→724), removing the 25 m missing stretch north of Lalji Park and continuing the vertical road down along the park's east side.
- **Cluster 8 internal streets completed:**
  - `sw-colony-v988` now starts on `lalji-bottom` (extended north to SW py `-23`) and runs continuously south to the Main Boulevard.
  - `sw-north-colony` now curves out of the west end of `lalji-bottom` (SW px `[921, -23]` → `[860, -23]` → down/east) into `sw-colony-v988`, removing its dead-end stub and forming a regular block loop.
  - `sw-colony-v1128` continues past its former east-edge dead end to join `main-upper` / Sahara Colony Road at the boulevard (`[1178, 275]`), giving Cluster 8 a clean east-side street to the main road like other clusters.
  - Cluster infill cap raised from 90 to 150 per zone, letting all of Cluster 8's completed streets front houses; Cluster 8 now has **101** houses, cluster total **512**.
- **Counts** — 455 draw calls, 2.87M triangles, 427 edges (~12.8 km), 1,938 vehicle colliders, 711 camera colliders, 512 cluster houses, 701 houses (167 main + 22 SW/southern + 512 cluster), 113 lamps, 332 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.23.0**.
- **Tests** — unit 13/13 (added Cluster 8 connection assertions in `surface.test.ts`), Playwright 18/18 clean console on a fresh server; audit 0 road overlaps and all non-cluster houses face their road. Inspected the full-map crop around Lalji Park / Sahara Garden and Cluster 8 before/after.

## Previous pass — cluster banners at external entrances, boundary corners restored

- **Cluster banners moved outside to street entrances** — `findClusterBannerSite` now finds where the cluster road meets its external bounding road outside the cluster rectangle (with 12 m line tolerance for corridor-overlap joins) and places the arch just outside the cross-road corridor at the street mouth (`crossRoad.full / sin(angle) + 0.8` toward the zone). Example: Cluster 8's arch moved from z≈168.6 inside the zone to z≈185.5 at the Main Boulevard mouth (the car position in the screenshot); Cluster 2/7/8 sit just off the top arterial / boulevard, Cluster 6 sits at the mid-lower / Cluster 5 road mouth, and the northern/new-yaman clusters sit at their actual external arterial entrances. Banners remain double-sided overhead arches with one post collider, 7 m tree-free circle and a new arch-clear reserved box. Moving the arches out also freed interior road frontage, so cluster houses rose from 497 to **501**.
- **Boundary kerb corners closed** — replaced the 4 m chunk skipping in `BoundaryWalls` with a 0.25 m run scan per edge side; kerb runs now stop only 0.02 m from other road/roundabout corridors instead of being dropped for an entire chunk, so the low stone pavement boundary wraps around every junction corner continuously. Retaining walls on the lake causeway use the same tighter clearance test.
- **Counts** — 455 draw calls, 2.85M triangles, 424 edges, **1,926** vehicle colliders, **700** camera colliders, **501** cluster houses, **690** houses (167 main + 22 SW/southern + 501 cluster), 112 lamps, 329 NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.22.0**.
- **Tests** — unit 13/13, Playwright 18/18 clean console on a fresh server; layout audit 0 building/landmark/banner/park-fence road overlaps; all non-cluster houses face their road. Rechecked Cluster 2/5/8 entrance views, all 11 banner arch views, Cluster 8 corner and a generic colony intersection.

## Previous pass — closed curved-road paving, flat lake causeway, consolidated SW roads and completed junctions

- **Curved roads fully paved** — replaced the rounded corner-fan filler with per-edge **miter extensions** (`full * tan(turn / 2)`, capped 2.5×full) for pavement, kerb and asphalt strips at every shared trace vertex. Curves and 90° bends now meet cleanly with no grass wedges and no overlapping filler triangles. Boundary kerb pieces also skip same-trace corner segments so no stone pieces stick across bends or junctions.
- **Flat raised causeway** — `lakeElevationAt(x, z)` now projects onto the nearest Ramgarh Taal Road centreline before measuring clearance to non-lake roads/roundabouts/bounds; `addEdgeStrip` samples elevation at centreline stations. This removes the severe cross-slope/twisting at the 50%-wider causeway, which had let the pavement slab poke through the asphalt as large jagged tiled patches on the lakeside ramps.
- **South-west road topology cleaned up** — removed the duplicate `sw-sahara-main` route and consolidated the lakeside roads into a single raised `sw-ramgarh` causeway. `sw-sahara-west` now curves down from the roundabout and merges directly into `sw-ramgarh` at `[498, 340]`; `sw-h720` now starts on `sw-ramgarh` at `[429.6, 720]` and runs east to `sw-v648`. `sw-south-branch` was rerouted as a smooth loop from `sw-h720` (never touching the lakeside road) and extended east to meet `sw-v713-south` at `[682, 905]`, completing the loop north of the cricket ground. Roads: **424 segments (~12.7 km)**.
- **Counts** — 454 draw calls, 2.84M triangles, **424** edges, **1,922** vehicle colliders, **696** camera colliders, **497** cluster houses, **686** houses (167 main + 22 SW/southern + 497 cluster), **112** lamps, **329** NPCs, 900 trees, 420 bushes, 320 flowers, 50 screenshots; version **0.21.0**.
- **Tests** — unit 13/13 (added SW junction assertions in `surface.test.ts`), Playwright 18/18 clean console on a fresh server; layout audit reports 0 building/landmark/banner/park-fence road overlaps and all non-cluster houses face their road. Screenshots rechecked: spawn/mandir, curved roads, causeway ramp, h720/ramgarh junction, branch→v713 T-junction, full map.

## Previous pass — 50% wider roads/footpaths, every house fronts its road, Bharat Mata Mandir garden

- **Wider streets** — added `ROAD_WIDTH_FACTOR = 1.5` in `Layout.ts` and applied it to every road style, kerb, sidewalk and the roundabout. Local roads are now 4.41 m half-width / 0.18 m kerb / 1.26 m footpath; main arterials 4.68 / 0.198 / 1.8; south-west local 3.51 / 0.18 / 1.08; south-west arterial 4.14 / 0.198 / 1.44; roundabout ring half-width 2.10 → 3.15 m (kerb 0.132 → 0.198, sidewalk 0.84 → 1.26). `PARKS` rects are inset 2.2 m from their traced bounds so park fences/signs/lawns remain clear of the wider pavements. `Track` now adds rounded pavement, kerb and asphalt fan joins at every shared trace vertex, closing the grass wedge gaps at road bends (visible at spawn/roundabout/mandir side view after widening).
- **All houses face the road behind a footpath** — `findHousePlacement` places every non-cluster traced house only on a road-facing lot 1 m behind the pavement (front porch/windows toward the road), slides along the frontage in half-lot/half-width steps to find a clear lot, and adds a paved walkway from the door to the footpath; houses without a legal road-facing lot are skipped. `buildClusterInfill` was rebuilt from a block-filling grid into roadside rows along both sides of every road inside each cluster zone, each 5.2 × 13.5 m one-storey house sitting 1 m behind the footpath with its front directly facing the road and a 1.2 m front walkway. Current placement: **167** `grid-b-*`, **22** `grid-sw-*` and **497** `cluster-house-*` houses (**686** total; right zone 87 five-storey blocks). `footprintClear` now uses exact rounded segment-vs-OBB distance (Liang-Barsky + corner/edge distances), keeping every house/landmark off the wider road corridors.
- **Bharat Mata Mandir moved back + front garden** — temple z moved from `swZ(224.5)` to `swZ(194)` (world z ≈ 166.3, ~10.5 m back from the old spot), leaving a 19.6 m-wide by ~11 m-deep **front garden** between the footpath and the temple: lawn slab, central 2.4 m paved approach path to the sidewalk, dark-green side/front hedges with an entrance gap, stone gate posts and red/yellow flower beds. The garden is added to `reservedBoxes` so street trees stay out. `snapTowardRoad` now pushes too-close landmarks back as well as pulling too-far ones in, fixing Lake View Studio's footpath encroachment.
- **Overlap audit** — exact rounded segment-vs-OBB `footprintClear` + rotated SAT `overlapsCollider`: **0** building/landmark/banner/park-fence/lake/bounds road overlaps (only the intentional roundabout planter/pole inside the ring remain within the corridor query); 84 park fence colliders clear; 115 lamps, 900 trees, 420 bushes, 320 flowers, 341 NPCs, 7 parked cars.
- **Counts** — 454 draw calls, 2.90M triangles, 1,925 vehicle colliders, 696 camera colliders, 497 cluster houses, 686 houses, 115 lamps, 341 NPCs, 50 screenshots; version **0.20.0**.
- **Tests** — unit 13/13, Playwright 18/18 clean console. Adapted E2E for the widened layout: roundabout island pavement probe uses the inner-island radius, left-zone density threshold >70, and the pedestrian-impact test picks an NPC with a prop-free pavement approach and measures throw distance after the hit. Added screenshots inspected for spawn/mandir/garden/wider streets/cluster frontage.

## Previous pass — new nitrous sound + stronger boost, full-map screenshot/overlap audit

- **Nitrous sound** — replaced the flat high-pass hiss with layered procedural synthesis: swept band-pass **turbo whoosh**, rising sawtooth **turbine whine** through a resonant band-pass, one-shot **valve hiss + low punch** on engagement, and extra engine pitch/filter/gain lift while active. Tuning: `nitroMaxSpeed` 77 → **95 m/s**, `nitroAcceleration` 8.12 → **14.5 m/s²**; HUD speedometer/gauge rescaled to **0–360 km/h**.
- **Screenshot/overlap audit** — generated and inspected a broad review set (spawn, full map, gateway, roundabout, all cluster arches/rows, causeway/ramps, school, mandir, FFP, cricket, hotel, pool, colony, right-zone). Fixed:
  - `footprintClear` now uses exact road-centerline segment-vs-expanded-OBB clipping plus OBB/roundabout and expanded park AABB/lake checks, eliminating the old corner-sampling misses.
  - `overlapsCollider` now uses SAT with the candidate's own rotation, so rotated cluster houses and landmarks no longer overlap one another; cluster houses regenerated (688 → **506** placed, more accurate spacing with 0.8 m side gaps).
  - Landmarks snap with their collider/portico padding (school/portico no longer clips main-lower road; mandir moved back 3 m from the spawn road edge so the temple is fully framed).
  - Layout audit reports **0 road, park, lake or bounds overlaps** across all buildings/banners/landmarks; only one minor bin/road edge neighbour remains among props.
- **Counts** — 446 draw calls, 3.01M triangles, 2,012 vehicle colliders, 777 camera colliders, 506 cluster houses, 767 total buildings, 341 NPCs, 119 lamps, 50 screenshots; version **0.19.0**.
- **Tests** — driveMath 5, carCollision 5, surface 2, npcImpact 1 (13/13); Playwright 18/18 clean console including stronger nitrous gating and scaled-world coords.

## Previous pass — map scaled to 60%, narrow/long row houses packed side-by-side

- **Layout scale 40% smaller** — added `LAYOUT_SCALE = 0.6` in `Layout.ts`; `MAP_SCALE` is now `0.561 × 0.6 = 0.3366`, `SW_SCALE = MAP_SCALE`, so old-map and south-west positions shrink uniformly by 0.6. `CITY_BOUNDS` is now `x -619.2..420`, `z -498..711` (1,039.2 × 1,209 m, identical aspect ratio). Road widths/styles, roundabout radii, park rects, lake shoreline, landmark positions/footprints/signs and building footprints all scale together. Spawn moved to `(-396.8514, 189.66)`; terrain/pad/fog/camera remain the surrounding environment. Lake ramp length scaled to 14.4 m; electric-style minimap/full-map aspect unchanged.
- **Narrow, long, side-by-side cluster houses** — uniform cluster homes are now **5.2 m wide × 13.5 m deep** (previously 10 × 9 m), placed on a 6.0 m column step (0.8 m side gaps, one by one) and 15.3 m row step, each facing its nearest road with a 1.2 m front walkway. 688 placed across 11 clusters; all one storey, same plaster/trim/roof/window/porch design.
- **Lamp density preserved** — `BreakableLamps` thresholds/spacings scale with `LAYOUT_SCALE` so every-10th-site thinning still yields **119 lamps** after the map shrinks.
- **Tests/screenshots** — updated unit bounds/aspect (1039.2/1732 = 1209/2015 = 0.6) and E2E coordinates (test street x origin 402×0.6, roundabout offsets, pavement point, drift start offset, camera house selection, mobile-scale offsets). All 18 E2E tests pass; screenshot 01 spawn, 49 banner, 50 house front, 29 roundabout, 35 lake inspected. Counts: 446 draw calls, 3.09M triangles, 2,150 vehicle colliders, 921 camera colliders, 688 cluster houses, 911 buildings, 341 NPCs, 119 lamps; version **0.18.0**.
- **Note** — existing parked-car/tree/fence counts changed slightly (fence 86, NPC 341) because fewer scalable road/park sites fit the smaller lengths; all remain within gameplay/test budgets.

## Previous pass — road-facing cluster homes, entrance arches, roadside snapping, causeway/boundary cleanup

- **Cluster houses** — cluster zones now replace traced houses with **945 identical 10×9 m one-storey houses** filling the blocks on a dense 12×11 m grid (~2 m gaps). Each house faces its nearest road, has a **1.4 m front walkway**; the right-zone 5-storey rule still applies outside clusters.
- **Banners** — `buildClusterBanners` now finds the nearest main road for each cluster and builds an overhead green/gold two-post arch spanning it (`CLUSTER 1…8`, `NEW YAMAN CLUSTER 1…3`) instead of a sign inside the block. Signs are double-sided and clear of traffic.
- **Roundabout pole** — added a 22 m dark metal pole with gold bands/beacon at the centre of the West Roundabout planter.
- **Roadside snapping** — every non-right-zone traced house and landmark is pulled toward its nearest road until it sits ~0.55 m behind the pavement; Bharat Mata Mandir was moved onto its approach road, so the spawn now faces the mandir directly. Building count: 223 traced outside clusters + 945 cluster houses = 1,168.
- **NPC throw fix** — knock tumble now always advances 0→90° and stops; negative spin no longer leaves a pedestrian revolving forever.
- **Causeway/boundary fix** — the low boundary kerb now sits **outside** the pavement edge instead of on top of it; causeway retaining walls are only emitted where `boundaryAllowed` and skip road junctions/ramp ends, removing walls/overlaps that protruded into the roadway. West-side causeway screenshots re-inspected.
- **Counts** — 438 draw calls, 3.58M triangles, 2,411 vehicle colliders, 1,178 camera colliders, 945 cluster houses, 11 banner arches, 1 roundabout pole; version **0.17.0**.
- **Tests** — E2E asserts all cluster banner colliders exist, ≥350 cluster houses are one-storey (≤8 m), left-zone houses are low-rise, pedestrian tumble clamps at 90°, and roundabout pole collider exists. Build/unit 13/13, E2E 18/18 clean console; screenshots 49/50 rechecked.

## Previous pass — clustered layout with banners and packed one-storey houses

- **Cluster data** — `Layout.ts` adds `CLUSTERS` (8 numbered clusters + 3 New Yaman clusters) as old-pixel zones mapped to world bounds, with `clusterAt(x,z)` and explicit banner positions/yaw. Main zones map Atharav→Cluster 1, Janta→2, Singh→3, Cluster 4 Park→4, Cluster 5 Park→5, Bahubali→6, Durga→7, Lalji→8; Yaman 1–3 cover the north-west extension around F.F.P. Play School. Zones stop at old px x=1680 so the Malhar-right 5-storey zone is untouched.
- **Banners** — `CityDistrict.buildClusterBanners` builds a green/gold two-post roadside banner at every cluster entrance: `CLUSTER 1` … `CLUSTER 8`, `NEW YAMAN CLUSTER 1/2/3`; each has a `cluster-banner-<id>` collider (blocksCamera=false) and a 6 m tree-free reserve circle.
- **One-storey + packed houses** — existing `grid-b-*`/`grid-sw-*` houses centred inside a cluster are forced to 1 storey. `buildClusterInfill` adds up to 30 compact 12×10 m one-storey houses per cluster (319 placed) on a 13×11 m grid with 0.55 m building clearance and full road/park/lake/bounds/banner clearance, so free plots inside clusters become packed rows of houses.
- **Tests** — E2E city tour now asserts every cluster banner collider exists, ≥280 `cluster-house-*` colliders are ≤8 m tall, and ≥250 existing cluster buildings are ≤7 m tall. New screenshot `49-cluster-banner.png`; audit of all cluster houses/banners shows 0 road/park/lake/bounds offenders. Build, unit 13/13, E2E 18/18 clean console.
- **Counts** — 1,080 placed buildings, 429 draw calls, 3.80M triangles, 2,326 vehicle colliders, 1,090 camera colliders; version **0.15.0**.

## Earlier pass — full-map modal aspect ratio

- **Bug** — the full-city bitmap is now 1600×1861 (world 1732×2015 m) but the modal CSS still forced the old 1600×1018 ratio and a width of `min(96vw, 96vh*1600/1018)`. The explicit width plus `max-height:96vh` squashed the map vertically and left it short on normal resolutions.
- **Fix** — `.map-modal canvas` is now `width:auto; height:auto; max-width:96vw; max-height:96vh`; `HUD.fitFullMap()` measures the actual rendered full-map canvas and sets CSS width/height from `min(96vw/canvasW, 96vh/canvasH)`, preserving the exact map aspect ratio and filling the available height. It re-fits every HUD frame, so resizing the window while the modal is open stays correct.
- **Test** — pause/reset/modal E2E now asserts the displayed canvas aspect equals the canvas pixel aspect, fits inside 96vw×96vh, and fills ~96% of the viewport height at 1440×900. Build, unit 13/13, E2E 18/18 pass; full-map screenshot re-checked.

## Earlier pass — pedestrian car impacts

- **Pedestrian throw** — `NPCManager.handleCarImpact` runs after each car fixed step: tests the car OBB expanded by 0.35 m against every standing pedestrian, and on contact applies a one-shot throw. Direction blends car velocity (72%) with the car→person radial (28%); `npcThrowForSpeed` in `src/world/npcImpact.ts` scales horizontal speed (`min(38, 2.5 + 0.7·|v|)`), vertical lift (`min(8, 0.8 + 0.16·|v|)`) and tumble spin with car speed. `fixedUpdate` then integrates gravity, drag, a ground bounce, sliding friction and a tumble to 90°, leaving the person lying on the pavement/grass. Hits are ignored below 1 m/s and each pedestrian is only thrown once.
- **Debug/test API** — `world.npcHits` count added to `getState()`, plus `window.__game.getNpcs()` returning `{x, z, knocked}` for tests.
- **Tests** — new `tests/unit/npcImpact.test.ts` asserts throw speed/lift/spin grow with car speed and stay capped. New E2E test picks a colony-h835 pedestrian, drives into them at speed, asserts `npcHits` + knocked flag + >3 m displacement and further sliding; also verifies `getNpcs` reports knocked state. Unit **13/13**, E2E **18/18** clean console.
- **Docs/version** — package/app version **0.14.0**; README/AGENTS/ARCHITECTURE updated for pedestrian impacts and debug API.

## Earlier pass — 90% fewer lamps, Mandir spawn, +40% speed, paved-only boundary, raised lake road

- **Lamps** — `BreakableLamps.collectSites` now keeps every 10th site (90% reduction): 1,188 → **119 lamps**, same 2 instanced draw calls; vehicle colliders 3,065 → **1,996**.
- **Spawn** — `CONFIG.car` spawn/reset moved to `(-661.419, 316.1)` yaw `π` (north) on Sahara Estate Club Road directly in front of **Bharat Mata Mandir** (`-661.4, 255.3`); load screenshot now shows the temple straight ahead.
- **40% faster car** — all speed/accel tuning ×1.4: `maxSpeed` 43 → 60.2 m/s (≈217 km/h), `nitroMaxSpeed` 55 → 77, `reverseMaxSpeed` 9 → 12.6, `engineAcceleration` 3.0 → 4.2 (~7.2 s 0–100), `nitroAcceleration` 5.8 → 8.12, `reverseAcceleration` 2.6 → 3.64. HUD gauge rescaled 0–200 → 0–280.
- **Paved-only driving + low height boundary** — `Track` builds `BoundaryWalls` (0.34 m high × 0.24 m wide stone kerb) along both outer pavement edges of every road, chunked ~4 m and skipped inside other road/roundabout corridors and near city bounds. `Track.closestPavedPoint` returns the nearest paved boundary point + inward normal. `Car.constrainToPavement` checks the four car corners while driving, pulls grass corners back inside the paved corridor (road/pavement/roundabout disc) and cancels outward velocity; stationarily debug-teleported cars still show grass surfaces for park/landmark inspection.
- **Raised Riny Lake road** — all `Ramgarh Taal Road` segments (`sw-north-coast`, `nw-lake-loop`, `sw-ramgarh`) sit on a **2.4 m causeway** via `Track.lakeElevationAt` (smoothstep 0..1 over 24 m ramps based on clearance to non-lake roads, roundabouts and city bounds). Road/pavement/kerb/marking strips subdivide (~5 m) and use per-vertex elevation; stone retaining walls (`COLOR_RETAINING`) run along both outer edges down to ground. `surfaceInfoAt` adds the same elevation so car ride height, lamps and NPCs follow the raised deck. Entrance is via the north U-loop connection to West Edge Road; the southern lake stretch dead-ends near the map edge.
- **Tests** — `driveMath.test.ts` updated for 40% faster 0–100 (7.16 s) and speed thresholds; `surface.test.ts` asserts flat non-lake roads, raised `sw-north-coast-2` height (`roadY + 2.4`), and `closestPavedPoint` behavior. E2E rewrites: load/Mandir spawn + 119 lamps, low boundary blocks driving onto grass while pavement stays drivable (`05-boundary-stop.png`), faster pedal thresholds/empty-nitro, collision test drives square/oblique into the roundabout planter + pavement boundary, lamp test approaches along road tangent, school test asserts boundary stops car before lawn, lake test asserts raised causeway height + car kept on it (`35-riny-lake.png`). Build, unit 12/12, E2E 17/17 clean console.
- **Counts** — 418 draw calls, 3.83M triangles, 1,996 vehicle colliders, 771 camera colliders, 119 lamps, 403 NPCs, 761 buildings, 482 road segments.

## Earlier pass — HP Children's Academy, north-west & southern extensions, Indian house style, 5-storey Malhar-right zone

- **School rename** — `landmark-school` → `landmark-hp-academy`; name "HP Children's Academy", sub "Gorakhpur"; sign and minimap label updated; screenshot renamed `24-hp-childrens-academy.png`; test prefixes updated.
- **North-west extension (Image 1)** — the 1064×1188 map is the same Google-Maps area as the main map at 0.57143 scale (matched against Singh/Atharav/Durga park rectangles): transform `oldX=(ix-292.3)/0.57143`, `oldY=(iy-425.7)/0.57143`. Added old-pixel traces with negative coordinates: `nw-lake-loop` (Ramgarh Taal Rd U-loop joining R1 coastal road and R2 extended west spine), extended `north-stub-1/2/3`, `nw-janta-ext`, `nw-top-lane`, `nw-curve-stub`, `nw-tr-stub1`, `nw-tr-stub2`; expanded `CITY_BOUNDS.minZ` to -830. Added landmarks **F.F.P. Play School** (`landmark-ffp-school`, -491.3, -530.1) and **Lake View Studio** (`landmark-lake-view-studio`, -388.2, -788.3); 39 filtered traced buildings appended to `mapBuildings.ts` (now 718 rects). Lake shoreline north part updated to image1's coast (`-832,-830` → `-791,-407`).
- **Southern Sahara Estate extension (Image 2)** — same zoom as the south-west screenshot, offset SW px = image2 px + (69, 238); extends SW ny to 1805 (world z=1185). Extended `sw-ramgarh`, `sw-sahara-main`, `sw-v713-south` south; added `sw-south-cross`, `sw-south-stub1`, `sw-south-stub2`; extended lake shoreline down the new coast; added landmarks **Sahara Estate Cricket Ground** (ground/pitch/stumps/boundary posts/sign), **Sahara Estate Lake View Club & Hotel** (two-storey hotel landmark) and **Lake View Swimming Pool** (blue pool, deck, lane lines, ladder rails, basin + sign colliders); 12 filtered buildings appended to `swBuildings.ts` (now 43 rects).
- **Google-Maps info added for Sahara Estate** — landmarks/colliders/markers/labels for the five places above plus existing Sahara Sunset Point, 7Taxi and Bharat Mata Mandir; minimap/full-map labels and colours updated (`Minimap.ts`).
- **Buildings: Indian house style** — `CityBuildings.buildMapBuildings` rewritten: 1–2 storey plastered houses except the Malhar-right zone; pastel wall palette (cream/pale green/beige/peach/off-white), brown/maroon/white trim palette; plinth + storey bands; flat concrete roof slab with parapet walls/caps, front terrace iron railing (bars + 5 posts), stair bulkhead + slab, rooftop cylinder water tank; all-side windows with plaster sills/lintels and front iron grille bars; framed doors; projecting porch with two pillars, canopy slab, triangular pediment prism and cornice (2-storey houses also get porch railing). Porch projects 0.55 m only when extra road/lake/bounds clearance succeeds, else 0.16 m; collider includes projection.
- **5-storey right-side zone** — every `grid-b-*` building with centerX > `mapX(1846)` (right of the vertical road beside Malhar Park; 110 buildings) is forced to 5 storeys (collider height ~19 m). All other traced houses are 7 m (1 storey) or 10 m (2 storeys).
- **World/config** — bounds x -1032..700, z -830..1185 (1,732 × 2,015 m); terrain 3500 m / 400 segments, flat pad radius 1650 + 60 blend, fog 200–1200 m, camera far 2800 m. Counts: 482 road segments (~22.2 km), 900 trees, 420 bushes, 320 flowers, 1,188 lamps, 403 NPCs, 3065 vehicle colliders, 771 camera colliders, 413 draw calls, 4.16M triangles, ~3 s load.
- **Tests** — `surface.test.ts` bounds updated (11 parks, lake extent, every road midpoint). E2E asserts 5-storey right-zone buildings vs low houses, new landmark colliders, HP Children's Academy, all new NW/SW/southern landmarks + screenshots 42–48, full-map modal pixels. Screenshot clean-up removes stale `24-indian-school.png`; new set has 48 images.
- **Verification** — geometric audit: 0 building/road, building/park, building/lake and fence/road offenders; build passes; unit 12/12; E2E 17/17 clean console.

## Earlier pass — west lake, south-west Sahara Estate extension, park fences, controls, minimap/modal

**West-boundary lake**
- Expanded `CITY_BOUNDS` to `{ minX: -1032, maxX: 700, minZ: -407, maxZ: 695 }` (1,732 × 1,102 m).
- `LAKE_SHORE` (31 world points) runs from `[-762, -407]` north down the old coast and joins the south-west screenshot's curved shoreline to `[-863.4, 695]`. `lakeShoreXAt(z)` interpolates and `inLake(x, z, margin)` tests points.
- `CityDistrict.buildLake()` renders a teal water triangle strip from `minX` to the shoreline at `groundY + 0.05`, plus a stone embankment/coping ribbon and 28 `lake-bank-*` colliders (blocksCamera=false, reserved so trees/lamps avoid the shore). The west stone wall was removed; north/south wall segments and pillars skip lake portions. Trees/bushes/flowers/lamps reject lake positions.
- Driving west anywhere stops at the shoreline embankment; the analytic `minX` boundary remains at the far lake edge as a fallback.

**South-west map (added to the SW roundabout area)**
- New map transform anchored at the existing roundabout: `swX(nx) = mapX(122) + (nx - 713) * 0.561`, `swZ(ny) = mapZ(1302) + (ny - 277) * 0.561` (screenshot 1178 × 938).
- Old bottom-left overlap (old px x<588, py>1024) was replaced: 57 old building rects dropped, old west spine south stub and old south-west loop removed, old west-spine-lower tail bent to meet the new colony lane, old main-upper/lower trimmed and joined to `sw-east-upper/lower`, Lalji Park trimmed and fenced (max old py 990), old roundabout replaced by the smaller screenshot roundabout (radius 11.22 m, half-width 3.5 m).
- `SW_ROAD_TRACES` adds 19 named road traces: `sw-north`, `sw-east-upper`, `sw-east-lower`, `sw-north-colony`, `sw-colony-v988`, `sw-colony-v1128`, `sw-sahara-west`, `sw-sahara-main`, `sw-ramgarh`, `sw-taxi-loop` + `sw-taxi-stub-left/right` + `sw-taxi-bottom` + `sw-taxi-link`, `sw-v713-south`, `sw-h720`, `sw-v648`, `sw-south-branch`; `sw-north-coast` extends Ramgarh Taal Road north along the lake. `ROADS` is now 373 segments.
- New landmarks: `landmark-bharat-mata` (temple with stepped shikhara/finial, -661.4, 255.3), `landmark-7taxi` (cream/blue two-storey stand inside the taxi loop, -575.6, 419.1), `landmark-sahara-sunset` (stone viewing deck + bench + sign on two posts, -848.8, 481.3).
- Traced buildings from the south-west screenshot: 80 decomposed rects filtered (≥8 px sides, ≥120 px², label/icon zone removal, road/lake/landmark/park/bounds clearance) → 31 rects in `swBuildings.ts`, built as `grid-sw-*` with the same multi-storey windows/doors/roofs pipeline. Main `mapBuildings.ts` re-filtered to 679 rects (old overlap removed).

**Parks & boundaries**
- 11th park added: **Sahara Garden** (small shaded pocket park at the south-west map's north-east corner, `space: 'sw'` rect in SW pixels).
- All 11 park rectangles were re-verified/shrunk (uniform 0.5 m steps) until every boundary sample and interior grid point is ≥0.35 m clear of every road corridor and the roundabout — fixes previous corridor overlaps (e.g. Janta, Singh, Lalji, Malhar).
- `buildParkFence()` adds a hedge-and-stone perimeter fence inset 0.9 m inside each lawn, with corner and gate-jamb pillars and gate openings at the four path ends; the south gate widens around the sign board. 88 `park-fence-<id>-<n>` colliders (blocksCamera=false) let cars enter through gates only.
- Park signs remain `park-sign-<id>`, blocksCamera=false.

**Controls**
- `InputManager`: `nitrous: ['ShiftLeft','ShiftRight','KeyX']`; `mute: ['KeyN']`; new `map: ['KeyM']` and `mapClose: ['Escape']`.
- `Game.fixedUpdate`: handles mute, then map toggle/close; while `mapOpen` the fixed update returns early (pauses simulation). `GameDebugState` and `HudState` include `mapOpen`.

**Minimap & full-map modal**
- `Minimap` rewritten: paints one 1600×1018 full-city bitmap (lake, 11 parks, road halos/asphalt, roundabout, building footprints, landmark dots).
- The HUD minimap canvas (512×298) now draws only a 280 × 163 m north-up crop centred on the car (player arrow at centre, local N marker), updating when the car moves/turns.
- Pressing `M` opens `.map-modal` (`data-map-modal`), a borderless full-screen dark backdrop with a single canvas (`data-fullmap`, 1600×1018) showing the complete map with park names, landmark names, `Riny Lake` label and the player marker. Canvas/modal have border 0, radius 0, shadow none. `M` or `Esc` closes and resumes simulation. HUD/Game debug state expose `mapOpen`.

**Ride/physics additions**
- `Track.addRoundabout` ring/island/marking triangle winding was corrected to face up (the roundabout ring was previously back-face culled from the chase camera); `CityDistrict.buildLake` water winding also faces up.
- New road styles `SW_LOCAL` (3.9/0.2/1.2) and `SW_ARTERIAL` (4.6/0.22/1.6).
- Config: terrain 2900 m / 360 segments, flat pad radius 1290 + 60 blend, fog 180–1000, camera far 2400.
- Counts after pass: trees 900, bushes 420, flowers 320, lamps 908, NPCs 298, vehicle colliders 2700 (679 grid-b, 31 grid-sw, 8 landmark/test, 88 fences, 11 signs, 28 lake banks, 1 planter, 900 trees, 908 lamps, props/cars/gateway/boards), camera colliders 717, ~376 draw calls, ~2.77M triangles, 60 FPS test Chrome, load ~2–3 s.

**Verification**
- Geometric audit: 0 building/road, building/park, building/lake or out-of-bounds offenders; 0 park-fence/road offenders.
- `npm run build` passes; current `npm run test:unit` 13/13; `npm run test:e2e` 18/18 fresh server clean console.
- New tests/assertions: X nitrous boost, N mute, M modal borderless styles/visibility/pause + Esc close, fence colliders for all 11 parks, lake-bank/lake water pixels in full map, road-network surface sampling including all 373 segments, roundabout drive, school collision, lake shoreline stop, SW landmarks/screenshots.
- 41 screenshots generated (new: 35-riny-lake, 36-sw-roundabout, 37-bharat-mata-mandir, 38-7taxi, 39-sahara-sunset, 40-park-boundary, 41-full-map) and inspected.

## Known limits / deferred work

- No moving traffic or NPC path avoidance; pedestrian impacts are a one-shot throw with no get-up animation/ragdoll joints. No skid marks/smoke/sparks, replay, key rebinding, GLB vehicle, touch controls or gamepad menus.
- Traced buildings are simplified axis-aligned boxes; the old main-map south-west content was intentionally replaced by the south-west screenshot trace. Landmark/UI-label artefacts were filtered out of the south-west building extraction.
- Lake water is a flat bordered surface slightly above ground with shore embankment/barriers (no swimmable basin); teleporting into the lake leaves the car on flat ground under the water surface.
- Minimap is strictly north-up; full-map modal pauses simulation while open (M/Esc).
- Audio requires a first key/click gesture; build warns about the Three.js chunk (>500 kB) — expected.

## Key files quick reference

- `src/world/Layout.ts` — pixel transforms (`mapX/mapZ/swX/swZ`), `CITY_BOUNDS`, `ROAD_TRACES` + `SW_ROAD_TRACES` → `ROADS`, `ROUNDABOUTS`, `PARKS` (11), `LANDMARKS` (8), `LAKE_SHORE`/`lakeShoreXAt`/`inLake`, `GATEWAY`.
- `src/world/mapBuildings.ts` (679 rects), `src/world/swBuildings.ts` (31 rects).
- `src/world/Track.ts` — road/roundabout meshes and surface queries.
- `src/world/CityBuildings.ts` — fenced parks/signs, landmarks (incl. temple/taxi/viewpoint), traced buildings, lake water/bank, planter, overlap guard.
- `src/world/Streetscape.ts` — trees/bushes/flowers, furniture, parked cars, gateway, welcome board, lake-aware boundary walls.
- `src/world/BreakableLamps.ts`, `src/world/NPCs.ts`, `src/world/World.ts`.
- `src/input/InputManager.ts`, `src/core/Game.ts`, `src/ui/HUD.ts`, `src/ui/Minimap.ts`, `src/style.css`.
- `tests/game.spec.ts`, `tests/unit/surface.test.ts`.
