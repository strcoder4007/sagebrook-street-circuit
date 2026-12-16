# Architecture

## Overview

Riny Land is a static Three.js + TypeScript application. `main.ts` creates a `Game` bound to `#game` and (in dev) exposes `window.__game`. `Game` owns the fixed-step simulation, renderer, camera, car, audio, HUD and `World`. `World` composes terrain, environment, road network, traced city district, streetscape, breakable lamps and NPCs.

```
main.ts ──► Game
              ├── InputManager / Gamepad ──► CarController ──► Car (fixed 60 Hz)
              ├── ThirdPersonCamera (uses CollisionQuery, never World)
              ├── GameAudio (procedural Web Audio)
              ├── HUD ──► Minimap (local zoomed window + full-map modal renderer)
              ├── Renderer
              └── World
                    ├── Terrain (height field + flat city pad)
                    ├── Environment (sky, lights, fog, clouds)
                    ├── Track (ROADS + ROUNDABOUTS meshes, surface queries)
                    ├── CityDistrict (fenced parks/signs, landmarks, traced buildings, lake, planter)
                    ├── Streetscape (trees, bushes, flowers, furniture, parked cars, gateway, walls)
                    ├── BreakableLamps (instanced)
                    └── NPCManager (8 types, instanced)
```

## Coordinate system & map trace

- World +X east, +Y up, +Z south. Car local +Z forward, +X left.
- Two reference maps:
  - Main map (2496 × 1450 px): `mapX(px) = (px - 1248) * MAP_SCALE`, `mapZ(py) = (py - 725) * MAP_SCALE`, where `MAP_SCALE = 0.561 * LAYOUT_SCALE = 0.3366`.
  - South-west map (1178 × 938 px), anchored at the roundabout: `swX(nx) = mapX(122) + (nx - 713) * SW_SCALE`, `swZ(ny) = mapZ(1302) + (ny - 277) * SW_SCALE`.
- `LAYOUT_SCALE = 0.6` (plus `ROAD_WIDTH_FACTOR = 1.5` for road/kerb/footpath widths); `CITY_BOUNDS = { minX: -619.2, maxX: 420, minZ: -498, maxZ: 711 }` (1,039.2 × 1,209 m, 40% smaller than the original 1,732 × 2,015 m trace with identical aspect ratio). Third north-west map (1064 × 1188) is mapped into old-map pixel coordinates through `oldX=(ix-292.3)/0.57143`, `oldY=(iy-425.7)/0.57143` (parks match at that scale); fourth/southern map is the south-west screenshot extended south using offset SW px = img2 px + (69, 238).
- `src/world/Layout.ts` is pure data + helpers:
  - `ROAD_TRACES` (main map, filtered of the replaced south-west overlap) → `ROADS`; `SW_ROAD_TRACES` (south-west map) → `ROADS`. Total 427 straight segments (~12.8 km at the 0.6 scale), including NW road traces stored with negative old-map pixels, extended stubs, SW south extensions and `sw-south-cross`/`stub1`/`stub2`. Cluster 8 internal grid is completed: `west-spine-lower` starts at `west-spine-upper`'s end (continuous West Spine through Lalji Park), `sw-north-colony` curves from `lalji-bottom` to `sw-colony-v988`, `sw-colony-v988` starts on `lalji-bottom`, and `sw-colony-v1128` runs south to `main-upper`. The south-west lakeside duplicate (`sw-sahara-main`) is removed; `sw-sahara-west` merges into `sw-ramgarh`, `sw-h720` starts on `sw-ramgarh`, and `sw-south-branch` is a smooth loop from `sw-h720` into `sw-v713-south`. Styles are scaled by `LAYOUT_SCALE` and `ROAD_WIDTH_FACTOR` (1.5): `LOCAL` half-width/kerb/sidewalk 4.41 / 0.18 / 1.26, `ARTERIAL` 4.68 / 0.198 / 1.8, `SW_LOCAL` 3.51 / 0.18 / 1.08, `SW_ARTERIAL` 4.14 / 0.198 / 1.44. After clusters are defined, any road segment whose midpoint lies inside a cluster zone gets `CLUSTER_ROAD_WIDTH_FACTOR = 0.5` on `halfWidth` only (single-lane asphalt; kerbs/footpaths unchanged).
  - `ROUNDABOUTS`: West Roundabout at (-379.012, 194.218), radius 6.732 m, half-width 3.15 m, kerb 0.198, sidewalk 1.26.
  - `LAKE_SHORE`, `lakeShoreXAt(z)`, `inLake(x, z, margin)`: west-boundary lake running from `[-499.2, -498]` (north-west map) down to `[swX(69), 711]` (southern shore).
  - `CLUSTERS` → 8 numbered residential zones + 3 New Yaman zones with old-pixel rects, world bounds, banner positions/yaw and `clusterAt(x, z)`. Main zones map Atharav/Janta/Singh/Cluster 4 to clusters 1–4 and Lalji/Durga/Bahubali/Cluster 5 to 8–5; Yaman zones cover the north-west extension. Cluster zones replace traced houses inside them with uniform road-facing houses.
  - `PARKS` → 11 named parks (Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Sahara Garden, Durga, Bahubali, Cluster 5, Malhar). Each world rect is inset 2.2 m from its traced bounds so lawns, fences, paths and signs stay clear of every widened road corridor (asphalt + kerb + pavement) and the roundabout.
  - `LANDMARKS` → 13 landmarks with positions and footprints scaled by `LAYOUT_SCALE`: NHAI office, Saumya's Sugarplum, Solarova Energy, Henry Harvin, HP Children's Academy (`landmark-hp-academy`), Bharat Mata Mandir, Complex (formerly 7Taxi), Sahara Sunset Point, F.F.P. Play School, Lake View Studio, Sahara Estate Cricket Ground, Sahara Estate Lake View Club & Hotel, Lake View Swimming Pool.
  - `GATEWAY` → RINY LAND arch on the northern arterial (scaled coordinates).
  - `distanceToSegment`, `distanceToRoundabout`, `insideCity`, `inPark`, `mapX`, `mapZ`, `swX`, `swZ`.
- `mapBuildings.ts` (718 rects: 679 main + 39 north-west) and `swBuildings.ts` (43 rects: 31 south-west + 12 southern), filtered against roads/roundabout/parks/lake/landmarks/bounds/labels with ≥8–9 px sides/area ≥120–140 and label/icon artefact removal. `CityDistrict` re-checks `footprintClear`, `inLake` and bounds at runtime, skips any map-house footprint overlapping a cluster rectangle (`overlapsCluster`), and builds 152 main + 19 south-west/southern road-fronting houses plus 543 uniform road-fronting `cluster-house-*` houses.

## Terrain & configuration

`src/config.ts`:
- `world`: terrainSize 3500, terrainSegments 400, townPadRadius 1650, townPadBlend 60, fog 200–1200 m.
- `track`: halfWidth 5.2 (debug/reference), sidewalkWidth 1.4, kerbWidth 0.22, road/sidewalk lift 0.13, markingLift 0.008, boundaryHeight 0.34, boundaryWidth 0.24, lakeRoadHeight 2.4, lakeRoadRamp 14.4.
- `car`: spawn (-396.8514, 189.66, yaw π) in front of Bharat Mata Mandir; handling 40% faster (maxSpeed 60.2 m/s ≈ 217 km/h, nitroMaxSpeed 95, reverseMaxSpeed 12.6, engineAcceleration 4.2, nitroAcceleration 14.5, reverseAcceleration 3.64, 0–100 ≈ 7.2 s), nitrous, drift, collision tuning; `camera.far 2800`.

`Terrain` builds one vertex-coloured low-poly height field; `World` passes one flat pad covering the expanded rectangle. Ground/road heights are flat inside the city, rolling hills outside the pad.

## Track

- Builds `edges: StreetEdge[]` from `ROADS` (427) and concatenated segments for `closestPoint`/`frameAt`.
- `buildSurfaceMeshes()`: per road full-width pavement slab + kerb strips at `roadY - 0.006` (+tiny lifts), four asphalt shading bands at `roadY + (index % 5) * 0.00022`, dashed centre lines (yellow for arterials/Boulevard, white for locals) at `roadY + markingLift`, skipped on one-lane cluster roads (`edge.halfWidth <= 2.5`). Strip quads accept elevation and are subdivided (~5 m) along lake-road ramps. Consecutive segments of each trace compute the turn angle at their shared vertex and extend their pavement/kerb/asphalt strips by `full * tan(turn / 2)` (capped at 2.5×full), mitering every bend closed with no grass wedges and no separate join mesh.
- **Raised Riny Lake causeway:** all `Ramgarh Taal Road` edges use `lakeElevationAt(x, z)`, which projects the query point onto the nearest Ramgarh centreline, measures clearance there to non-lake roads/roundabouts/city bounds and applies the smoothstep 0..2.4 m ramp (14.4 m). `addEdgeStrip` samples elevation at the centreline stations so each cross-section stays flat (no cross-slope) and asphalt/pavement layers never intersect; stone retaining walls are emitted along both outer edges down to ground. `surfaceInfoAt` adds the same elevation so car, lamps and NPCs follow it.
- **Low pavement boundary:** `BoundaryWalls` mesh (separate `DoubleSide` vertex-coloured material, 1 draw call) adds a 0.34 m high × 0.24 m wide kerb on both outer pavement edges. Each side scans in 0.25 m cells and collects allowed runs where the outer boundary sample clears every other road/roundabout corridor by only 0.02 m, then emits pieces up to 4 m long over those runs. `boundaryAllowed` also checks same-trace segments and city bounds, so low kerbs stop right at junction pavement corners and wrap every corner continuously instead of dropping whole 4 m chunks.
- Roundabout: ring pavement/apron, kerb, two asphalt bands, dashed centre circle, grass island ring + sand centre disc; triangle winding face-up (fixed so ring/island/markings render from above).
- `surfaceInfoAt(x, z, out)`: checks all roads (road wins over pavement, plus Ramgarh lake elevation) then roundabout (ring = road, island and outer apron = pavement), else grass at `terrain.getHeightAt`.
- `closestPavedPoint(x, z, out)`: nearest point on the road/pavement/roundabout boundary union plus inward unit normal, used by Car to keep grass corners off the grass.
- `pavedClearance(x, z)`: minimum signed distance to any road corridor/roundabout outer ring.

## CityDistrict

Owns `group`, `colliders`, `cameraColliders`, `reservedBoxes`, `reservedCircles`, `geometries`. `CityKit` provides shared geometry, cached flat-shaded materials and canvas sign textures. Construction order:
1. **Parks** — lawn plane, 2.2 m cross paths, hedge/stone perimeter fence inset 0.9 m, pillars at corners/gate jambs, gate openings on all four sides aligned to the cross paths (south gate widened around the sign), English/Hindi sign board (`park-sign-<id>` blocksCamera=false), fence colliders `park-fence-<id>-<n>` (blocksCamera=false, reserved). 11 parks → 84 fence colliders.
2. **Landmarks** — 13 signposted landmarks. Generic landmark builder: plinth/body/cornice/roof/windows on front/back, facade sign; school adds wings + portico (HP Children's Academy, F.F.P. Play School); temple adds stepped shikhara + finial + orange portico; the taxi landmark is a six-storey red-and-white **Complex** (red walls, white trim/storey bands/roof, white entrance surround, white/red COMPLEX sign between the lower floors); bakery awnings; hotel cream/maroon palette and `#fff3e0` sign. Viewpoint builds stone deck + bench + sign. Ground (cricket ground) builds grass field, centre pitch/creases, stumps, boundary posts and sign + reserved box + `landmark-cricket-ground-sign`. Pool builds stone deck, tile rim, blue water, lane lines, ladder rails, sign and basin/sign colliders (`landmark-swimming-pool-basin`, `landmark-swimming-pool-sign`).
3. **Traced buildings (Indian house style)** — main-map rects (`grid-b-*`, 718 source rects incl. north-west) and south-west rects (`grid-sw-*`, 43 source rects incl. southern): converts to world boxes and places each house only on a road-facing lot 1 m behind the nearest footpath (`target = roadPoint + outward * (road.full + halfD + 1)`, front +Z facing the road, sliding up to ±7 half-width slots along the frontage to find a free lot), requiring the nearest road to stay directly in front (facing dot ≥ 0.85, gap 0.4–4 m), exact `footprintClear` against every widened road corridor/roundabout/park/lake, bounds inset and rotated SAT `overlapsCollider`. A 1.5 m walkway is laid from the door to the footpath. Storeys: any candidate footprint overlapping a `CLUSTERS` zone is rejected (`overlapsCluster`); `5` if `cx > mapX(1846)` (right of the vertical road beside Malhar Park, 87 placed blocks, collider ~19 m tall), else `1` if areaPx < 380 or `2`. Current placement: 152 main + 19 south-west/southern houses (714 houses incl. 543 cluster houses). Walls use pastel plaster palette (cream/pale green/beige/peach/off-white), trim palette (brown/maroon/white/tan), concrete roof palette. Each house gets plinth, storey trim bands, flat roof slab, 4 parapet walls + caps, front terrace iron railing (top/mid bars + 5 posts), stair bulkhead + slab, rooftop cylinder tank (if width/depth > 4.2 m), all-side windows with warm/cool glass, plaster sills/lintels and two front iron grille bars per front window, framed door, and a projecting porch (pillars + canopy slab + triangular pediment prism + cornice; 2-storey houses get upper porch railing) that projects 0.55 m only when extra clearance `footprintClear(..., halfD+0.62, 0.12)` and bounds permit, otherwise 0.16 m; collider depth includes porch projection. Window/door colours, heights and trims hash from building index.
   - **Cluster banners & houses:** `findClusterBannerSite`/`buildClusterBanners` finds the nearest road junction **outside** the cluster rectangle where an entering road crosses a bounding road (line intersection with up to 12 m extrapolation tolerance to allow corridor-overlap joins), moves along the entering road toward the zone by `crossRoad.full / sin(angle) + 0.8` so posts stand clear of the cross road at the street mouth, and builds the overhead green/gold two-post `cluster-banner-<id>` arch there (one post collider, 7 m tree-free circle, arch-clear reserved box, double-sided sign). `buildClusterInfill` scans every road segment touching each cluster rect and places rows of identical narrow 5.2×13.5 m one-storey houses on **both sides of the road**, centred along the segment at **6.2 m pitch** (5.2 m house + **1.0 m side garden gap**), each **1.5 m** behind the footpath (`target = roadPoint + sideNormal * (road.full + halfD + 1.5)`) with its front door/porch/windows facing the road and a 1.5 m front garden/walkway reaching the pavement. All four corners must stay in the same cluster zone; bounds, rounded segment-vs-OBB `footprintClear` (clearance 0.4 m) and SAT `overlapsCollider` (0.8 m clearance) give garden space around the other sides and keep every house clear of other houses, roads, parks, landmarks and banners (cap 150/zone; currently **543** identical houses total, 0 road/park/lake/bounds offenders). Cluster zones no longer use traced house rects.
   - **Landmark snapping, Mandir garden & roundabout pole:** `snapTowardRoad` moves each landmark along its road normal to a 0.55 m gap behind the pavement (pulling in if too far and pushing back if too close; school gets portico depth padding). Bharat Mata Mandir is exempt: it sits at `z = swZ(194)` (~166.3), set back with a 19.6 m-wide front garden built inside the temple group — lawn slab, 2.4 m central paved path to the footpath, green side/front hedges with entrance gap, stone gate posts, flower beds; the garden is added to `reservedBoxes` so street trees stay out. The West Roundabout gets a 22 m central dark pole with gold bands and beacon.
4. **Lake** — water surface built as a triangle strip from `CITY_BOUNDS.minX` to `LAKE_SHORE` at groundY+0.05 (teal `MeshStandardMaterial`, face-up winding); stone embankment/coping boxes + `lake-bank-*` colliders along each shoreline segment (blocksCamera=false, reserved). West wall is absent; Streetscape skips wall segments/pillars inside/over the lake.
5. **Roundabout planters** — stone ring, soil disc, 8 flower cones and `roundabout-planter-*` collider.
6. `mergeStaticGroup(this.group)` merges all meshes by material.

`footprintClear` + bounds + lake checks are the overlap guard; offline audits confirmed 0 building/road, building/park, building/lake, out-of-bounds and fence/road offenders.

## Streetscape

Merged by material: 900 trees (park grids, alternating-side street trees, open-plot/boundary fill, never in lake/paving/reserved), 420 flowering bushes, 320 flower clusters, benches/bins along selected roads, 6 pillar boxes, bus shelter + sign on Main Boulevard, 7 parked cars, RINY LAND gateway arch at `GATEWAY`, welcome board near spawn, and the rectangular stone city wall on north/east/south (skipping lake segments; west side open lake).

## BreakableLamps

Two `InstancedMesh` (iron body + glass lantern). Sites: both kerbs of every road segment (38 m spacing, edges ≥20 m), 6 around the roundabout, 5 per park; skips roads shorter than 20 m and any site inside the lake (+1 m). Each lamp creates a `lamp-<n>` collider. `World.onCarCollisions` calls `breakFromCollider`, removes the collider, and `fixedUpdate` integrates the toppling animation. Sites are thinned to every 10th site (90% reduction) → current count 114 → 2 draw calls.

## NPCs

8 types with merged outfit/body geometry (`vertexColors`), two `InstancedMesh` per type (16 draw calls). Routes: one pavement route per road edge (alternating side, trimmed), roundabout perimeter loop, and three routes per park (internal loop, cross paths, south promenade). One walker per route (332 walkers currently placed) with deterministic speeds/directions/phases and 512-colour HSL outfit palette; heights from `track.surfaceInfoAt` (+4 cm on grass). `handleCarImpact(carX, carZ, yaw, vx, vz, speed)` tests the car OBB expanded by 0.35 m against each pedestrian and throws hit people once: direction blends car velocity with the car→person radial, speed-scaled horizontal/vertical impulse and spin come from `npcThrowForSpeed` (`src/world/npcImpact.ts`), then `fixedUpdate` integrates gravity, drag, ground bounce and a tumble to 90° so the body lies on the surface. Hit count is exposed to the debug state.

## Physics, input & game loop

- `resolveCarCollisions(kinematics, halfWidth, halfLength, boxes, bounds, tuning, out)` is pure (no Three.js/DOM): OBB vs box SAT minimum translation with restitution, tangential friction, yaw kick and `hitIds`; rectangular bounds clamp all four corners and report `map-boundary`.
- `InputManager` bindings: `nitrous: ['ShiftLeft','ShiftRight','KeyX']`, `mute: ['KeyN']`, `map: ['KeyM']`, `mapClose: ['Escape']`, plus accelerate/brake/steer/drift/pause/reset/lookBack.
- `Game.fixedUpdate` (60 Hz fixed steps): mute toggle, map toggle (`map`/`mapClose`) — while `mapOpen` the update returns early (pauses simulation); reset; pause; controller; `Car.fixedUpdate`; lamp/world collisions; crash audio; `World.fixedUpdate`.
- `Game.renderFrame`: mouse/wheel, car interpolation, camera, environment, audio, renderer, HUD update including minimap and modal state.

## Audio

`GameAudio` is procedural Web Audio created on the first key/pointer gesture. Engine tone is a detuned saw/square pair through a low-pass filter driven by speed/throttle; tyre squeal, off-road rumble and nitrous are noise/oscillator layers. Nitrous now uses a **swept band-pass turbo whoosh**, a **rising sawtooth turbine whine** through a resonant band-pass, a one-shot **valve hiss** and low punch on activation, plus extra engine pitch/filter/gain lift while active; boost tuning is `nitroMaxSpeed 95` m/s and `nitroAcceleration 14.5` m/s².

## HUD, local minimap & full-map modal

- `HUD`: top-right counters (FPS/HDG/POS/SURFACE), bottom-right speedometer (speed, gear, nitro, drift), bottom-left `.hud__minimap` card, plain PAUSED overlay, and `.map-modal` (`data-map-modal`, `hidden` by default) containing `<canvas data-fullmap>` sized dynamically by `renderFullMap` (currently 1600×1861).
- `Minimap` paints a 1600×1861 full-city bitmap once: pale land, city tint, west lake polygon (teal fill + outline), 11 parks (shaded/unshaded fill + green dot + outline), building footprints from `city.colliders` (light gray, tinted landmarks), parallel road strokes (sidewalk halo then asphalt), roundabout, landmark dots.
  - `update(x, z, yaw, force)`: HUD minimap is a 512×298 **rotating heading-up local window** (280 m-wide view around the car). The cached bitmap is drawn through a transform centred on the car and rotated by `yaw - π`, so the car's forward direction points up; the triangular player arrow stays fixed at the centre pointing up and the `N` compass marker orbits the rim. Redraws only when the car moves/turns (or forced on modal open).
  - `renderFullMap(canvas)`: copies the full bitmap north-up and overlays park names, landmark names, `Riny Lake` label and the rotated player heading marker.
- When `mapOpen` is true, HUD unhides `.map-modal` and renders the full map; CSS makes it a fixed full-screen dark backdrop with a single borderless canvas (`border:0`, `border-radius:0`, `box-shadow:none`). `HUD.fitFullMap` measures the actual full-map canvas (currently 1600×1861 for the same-aspect world) and sets its CSS width/height to fit within `96vw × 96vh` without distortion; it re-fits on viewport resize while the modal is open. `M` toggles, `Escape` closes; the simulation is paused while open.

## Debug API (`window.__game`, DEV only)

`getState()` exposes car, camera, input, `paused`, `mapOpen`, `audioMuted`, world counts (`bounds` -619.2..420 / -498..711, `edgeCount` 427, `roadHalfWidth` 5.2, tree/bush/flower counts, species, parkedCarCount 7, lampCount 114, brokenLamps, npcCount 332, npcHits, npcTypes 8, clothingPaletteSize 512, uniqueClothingColors (~293), cameraColliderCount 724, vehicleColliderCount 1952, terrain heights, spawn), renderer stats (~455 calls, ~2.86M triangles at 1440×900). Methods: `teleportCar`, `resetCar`, `getColliders`, `getNpcs` (positions + knocked flags), `setCamera`, `getCarScreenPosition`.

## Testing & performance

- Unit (`tests/unit/*.test.ts`, native TS stripping, explicit `.ts` imports in Node-tested files): driveMath 5 (faster 0–100 curve), carCollision 5, surface 2 (network/bounds/lake/parks + consolidated SW junction assertions + every road midpoint road incl. raised lake road + pavement/grass/park/roundabout classification + `closestPavedPoint`), npcImpact 1 (throw distance/lift/spin growth and caps). Track/Terrain run headless.
- E2E (`tests/game.spec.ts`, Playwright/Chrome 1440×900, one worker): 18 tests covering HUD/local minimap + Mandir spawn, low pavement boundary (blocks grass, allows pavement), pedals/brakes, nitrous on Shift & X, drift, collisions into roundabout planter + pavement boundary, pedestrian car impacts (thrown away depending on speed), pause/reset/mute (`N`) + map modal (`M`/`Esc`, borderless, pauses sim), camera suite + pointer lock + obstruction, stall, resize, traced street map/roundabout/Singh Park/landmarks, lamp break (114), traced city tour (11 parks + fences, overhead cluster banner arches + identical garden-spaced road-facing one-storey houses, landmarks, buildings, roundabout pole, road surfaces, minimap + modal pixels + modal screenshot, views), full road-network surface sampling + roundabout drive + pavement boundary before school + raised lake road test + SW landmarks + screenshots, quality low, WebGL fallback. 50 screenshots in git-ignored `screenshots/`.
- Typical scene: ~455 draw calls, ~2.86M triangles at 1440×900, 60 FPS in test Chrome; load ~3 s.
