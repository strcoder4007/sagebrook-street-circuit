# AGENTS.md — Read First

This repository is **Riny Land**, a browser-based third-person open-world driving game. A procedural **Toyota Hilux** starts in front of **Bharat Mata Mandir** and drives on the **traced real-city map** (1,039 × 1,209 m, 60% linear layout scale): 482 straight road segments (~13.3 km), a west-boundary lake with a raised lakeside causeway, the **West Roundabout**, 11 fenced named parks (Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Sahara Garden, Durga, Bahubali, Cluster 5, Malhar), 13 signposted landmarks, 8 numbered + 3 New Yaman clusters with overhead entrance arches and 506 identical narrow road-facing one-storey houses (5.2 × 13.5 m) with walkways, 767 placed buildings (261 traced outside clusters + 506 cluster houses; 110 five-storey blocks right of Malhar Park road), 900 trees / 5 species, 420 bushes, 320 flowers, 119 breakable lamps and 341 NPCs across 8 types. Three.js + TypeScript + Vite; no runtime assets or network APIs.

Read this file first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HANDOVER.md](docs/HANDOVER.md).

## Commands

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:5173
npm run build        # tsc --noEmit + vite build
npm run typecheck
npm run test:unit    # Node test runner on tests/unit/*.test.ts (13 tests)
npm run test:e2e     # Playwright, installed Chrome channel (18 tests)
npm test             # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.js`).

## Controls

`W/↑` throttle, `S/↓` brake/reverse, `A/D` or `←/→` steer, `Shift` or **`X`** nitrous (only with throttle), `Space` drift above 6 m/s (handbrake below), `B` hold look-back, `P` pause, `R` reset to spawn in front of Bharat Mata Mandir, `M` toggle borderless full-map modal (simulation pauses while open), `Esc` close full map, `N` mute. Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous. Mouse click captures pointer lock, drag orbits, wheel zooms 5–14 m.

## Invariants — do not break

1. **Roads are built from Layout data, not scattered meshes.** `src/world/Layout.ts` is the single source of truth. Main-map pixels (2496 × 1450) map via `mapX(px) = (px - 1248) * MAP_SCALE`, `mapZ(py) = (py - 725) * MAP_SCALE` with `MAP_SCALE = 0.561 * LAYOUT_SCALE = 0.3366`; the south-west map (1178 × 938) uses `swX(nx) = mapX(122) + (nx - 713) * SW_SCALE`, `swZ(ny) = mapZ(1302) + (ny - 277) * SW_SCALE`. It exports `CITY_BOUNDS` (`minX:-619.2, maxX:420, minZ:-498, maxZ:711`; all laid-out dimensions come from `LAYOUT_SCALE=0.6`), `ROADS` (482 `StraightRoadDef` segments from `ROAD_TRACES` incl. negative-pixel north-west traces + `SW_ROAD_TRACES` incl. southern extensions), `ROUNDABOUTS` (West Roundabout radius 6.732 m / half-width 2.10 m), `PARKS` (11 named parks, all kept clear of road corridors), `CLUSTERS` (8 numbered + 3 New Yaman zones with banner positions, plus `clusterAt`), `LANDMARKS` (13 landmarks: NHAI, Saumya's Sugarplum, Solarova, Henry Harvin, HP Children's Academy, Bharat Mata Mandir, 7Taxi, Sahara Sunset Point, F.F.P. Play School, Lake View Studio, Sahara Estate Cricket Ground, Sahara Estate Lake View Club & Hotel, Lake View Swimming Pool), `LAKE_SHORE` / `lakeShoreXAt` / `inLake`, `GATEWAY`, `mapBuildings.ts` (718 rects) and `swBuildings.ts` (43 rects). `Track` renders and classifies all of them via `surfaceInfoAt`.
2. **Drivable only on roads and pavements; lake is the west boundary.** `Track.surfaceInfoAt(x, z, out)` returns `road | pavement | grass` plus ride height (incl. raised Ramgarh Taal Road); `Car` damps `position.y` to it. While driving, `Car.constrainToPavement` tests all four car corners, pulls grass corners back with `Track.closestPavedPoint` and cancels outward velocity, backed by a visible 0.34 m boundary kerb around outer pavement edges (gaps at junctions). Grass/parks remain inspectable via stationary debug teleports only. The rectangular city limits are still enforced per car corner in `resolveCarCollisions`; the visible stone wall runs along north/east/south (skipping the lake), and the **west side is open lake** with stone embankment + `lake-bank-*` colliders. Never re-add general free-roam across grass or a circular boundary.
3. **Pavements never cover roads.** Pavement strips/roundabout aprons sit at `roadY - 0.006` (+tiny lifts) while road strips layer `roadY` to `roadY + 0.001`; markings sit at `roadY + markingLift`. Sidewalk slabs are drawn full-length under everything on a street, with asphalt strips drawn on top. Ramgarh Taal Road edges add smoothstep causeway elevation (up to 2.4 m) and retaining walls; `BoundaryWalls` adds the low pavement kerb merged in Track.
4. **Simulation is fixed-step at 60 Hz; rendering is interpolated.** `Game.fixedUpdate` handles keys (mute/map/reset/pause), controller, `Car.fixedUpdate`, lamp/world collisions, crash audio, `World.fixedUpdate`. While `mapOpen` is true the fixed update returns early (modal pauses the simulation). `Game.renderFrame` consumes mouse/wheel, interpolates the car, updates camera/audio/renderer/HUD (incl. minimap/modal). Never put physics in `renderFrame`.
5. **Car visuals interpolate in `syncModel`.** `previousVisual`/`currentVisual` snapshots are lerped; `Car.reset` grounds `position.y` before copying `previousPosition`.
6. **Smooth pedals, throttle-gated nitrous, brake priority.** Keyboard/gamepad go through `throttleAmount`/`brakeAmount` ramps. Brake wins when both pressed. Nitrous needs throttle > 0.05, brake ≤ 0.01, forward-ish motion and a non-empty tank. Nitrous is bound to both `Shift` and `X` (`InputManager` action `nitrous`).
7. **Drift uses a world velocity vector.** `velocityX/velocityZ` separate from heading; Space above 6 m/s sets `drifting`, lowers grip, boosts yaw/steer and adds drag; below 6 m/s Space is a handbrake.
8. **Collisions are pure and realistic.** `src/physics/carCollision.ts` resolves the car OBB against static box colliders and the rectangular city-limit bounds with SAT minimum translation, restitution, tangential friction and a speed/lever-arm yaw kick; `hitIds` reports collider ids. The pavement boundary is enforced separately in `Car` against `Track` surfaces. Keep the collision solver Three.js/DOM-free and unit-tested.
9. **Breakable lamps stay instanced.** `BreakableLamps` renders all ~119 lamps (every 10th collected site, 90% reduced) as two `InstancedMeshes`. Each has a `lamp-<n>` collider; on hit `World.onCarCollisions` breaks it, splices the collider out and the lamp animates falling. Do not bake lamps into the static merge.
10. **NPCs stay instanced and cheap; car impacts throw them.** `NPCManager` builds 8 distinct outfit/body geometry pairs, two `InstancedMesh` per type (16 draw calls). Outfit colours use a 512-colour HSL palette via `setColorAt`. NPCs walk pavements, park paths and the roundabout on fixed routes. `handleCarImpact` tests the car OBB against each pedestrian (0.35 m radius) and launches hit people with speed-scaled horizontal/vertical impulse and tumble (`npcThrowForSpeed` in `src/world/npcImpact.ts`); world gravity, drag and ground landing leave them lying. Current count ~341, hit counter in debug state.
11. **Controls are decoupled.** `CarController` merges keyboard actions + gamepad into `CarControls`. `Car` never imports InputManager; camera depends on `CollisionQuery`, never `World`.
12. **Tuning lives in `src/config.ts`.** Handling (40% faster: maxSpeed 60.2, nitroMaxSpeed 95, engine 4.2, nitroAccel 14.5, reverse max 12.6/accel 3.64), pedal times, grip, drift, collisions, camera (far 2800), world terrain/pad/fog (3500 m / 400 segments, pad 1650+60, fog 200–1200), boundary kerb (height 0.34, width 0.24), lake causeway (height 2.4, ramp 14.4), spawn (`-396.8514, 189.66, yaw π` in front of Bharat Mata Mandir). Layout geometry uses `LAYOUT_SCALE=0.6` (40% smaller map, same aspect); road widths/styles and landmark footprints scale with it.
13. **Static geometry must stay merged.** `CityDistrict` (fenced parks/signs, landmarks, traced buildings, lake water/bank, planter) and `Streetscape` (trees/bushes/flowers/props/cars/gateway/walls) merge by material. Budget: draw calls < 900 (currently ~446, ~3.01M triangles). `CityDistrict.footprintClear()` + bounds + `inLake` checks guarantee every placed building stays clear of all road corridors, the roundabout, parks, landmarks and lake. Keep building/road/park/lake/bounds/fence audits at zero offenders; when changing `ROADS`/`PARKS`/`LANDMARKS`, re-check or regenerate `mapBuildings.ts` / `swBuildings.ts`.
14. **Explicit disposal.** Every system allocating geometries/materials/textures/audio contexts has `dispose()`: Track, Terrain, World, CityDistrict, Streetscape, BreakableLamps, NPCManager, HUD/Minimap, GameAudio, Car, Renderer, Camera.
15. **No runtime external assets or network calls.** Canvas textures, Web Audio oscillators/noise buffers and all meshes are procedural. AudioContext is created only on the first key/pointer gesture.
16. **No racing elements.** No countdown, laps, timers, sectors, finish overlay, best-lap storage, rivals or position ranking. `R` resets to spawn. HUD shows no world name/controls legend; only FPS/HDG/POS/SURFACE counters, speedometer, minimap and `PAUSED` overlay.
17. **Debug API is dev-only.** `main.ts` attaches `window.__game` only when `import.meta.env.DEV`.
18. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e`. Unit-tested files (`driveMath.ts`, `Track.ts`, `Terrain.ts`, `Layout.ts`, `config.ts`, `MathUtils.ts`, `carCollision.ts`, `CollisionWorld.ts`) must keep explicit `.ts` extensions on local imports.

## Coordinate and world conventions

- Car local **+Z forward**, **+X left**, **+Y up**. Forward = `(sin yaw, cos yaw)`, right = `(-cos yaw, sin yaw)`. Positive yaw turns left. World +X = east (map right), +Z = south (map down).
- Main-map pixel trace: `mapX(px) = (px - 1248) * MAP_SCALE`, `mapZ(py) = (py - 725) * MAP_SCALE` where `MAP_SCALE = 0.561 * LAYOUT_SCALE = 0.3366`. South-west map transform: `swX(nx) = mapX(122) + (nx - 713) * SW_SCALE`, `swZ(ny) = mapZ(1302) + (ny - 277) * SW_SCALE`.
- Bounds: x -619.2..420, z -498..711 (1,039.2 × 1,209 m; original 1,732 × 2,015 m × 0.6, aspect ratio preserved).
- Spawn: `(-396.8514, 189.66)`, yaw `π` (north) on Sahara Estate Club Road directly in front of Bharat Mata Mandir (`-396.9, 179.6`); `R` returns here.
- World: terrain 3500 m / 400 segments, flat town pad radius 1650 m + 60 m blend (grass 2.24), fog 200–1200 m, camera far 2800. Road/pavement top = groundY + 0.13 (2.37).
- Roads (after ×0.6): main-map local half-width 2.94 m / kerb 0.12 / sidewalk 0.84; main-map arterials (`top-arterial`, `east-spine`, `main-upper`, `main-lower`) 3.12 / 0.132 / 1.2; south-west local `SW_LOCAL` 2.34 / 0.12 / 0.72; south-west arterials (`sw-east-upper`, `sw-east-lower`) 2.76 / 0.132 / 0.96. All `Ramgarh Taal Road` traces (`sw-north-coast`, `nw-lake-loop`, `sw-ramgarh`) are rendered elevated on the lake causeway and have a raised `surfaceInfoAt` height.
- Driving boundary: 0.34 m high × 0.24 m wide stone kerb merged into Track's `BoundaryWalls` mesh just outside both outer pavement edges, skipped within other road/roundabout corridors and bounds margins; `Car` corner constraint uses the paved road/roundabout union via `Track.closestPavedPoint`.
- Lamps: `BreakableLamps.collectSites` collects road/roundabout/park sites then keeps every 10th → 119 lamps (2 instanced draw calls).
- Roundabout: `west-roundabout` at (-379.012, 194.218), centerline radius 6.732 m, half-width 2.10 m, kerb 0.132 m, sidewalk 0.84 m; paved island with planter, central pole + dashed circle. `Track.addRoundabout` winding must face up.
- Lake: `LAKE_SHORE` from `[-499.2, -498]` to `[swX(69), 711]` (piecewise linear in Z); `lakeShoreXAt(z)` interpolates; `inLake(x, z, margin)` returns true west of `shoreX + margin`. Water mesh at groundY+0.05; stone embankment boxes + `lake-bank-*` colliders (56, blocksCamera=false, reserved). West wall omitted; north/south walls skip lake segments.
- Parks (`PARKS`, 11): Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Sahara Garden (`space:'sw'`, small pocket park at the new map's NE corner), Durga, Bahubali, Cluster 5, Malhar. All rects verified ≥0.35 m clear of every road corridor. Each has lawn, 2.2 m cross paths, English/Hindi `park-sign-<id>` board (blocksCamera=false), `park-fence-<id>-*` hedge/stone fence + corner/gate pillars + colliders with gates at paths and a wider south gate around the sign, tree/lamps/NPC loops. `shaded` = Atharav, Singh, Durga, Sahara Garden.
- Clusters (`CLUSTERS`, 11): `cluster-1`…`cluster-8` fill the main residential blocks (Atharav, Janta, Singh, Cluster 4, Cluster 5, Bahubali, Durga, Lalji), and `new-yaman-cluster-1/2/3` cover the north-west extension around F.F.P. Play School. Each has a two-post overhead `cluster-banner-<id>` arch spanning the nearest main road (blocksCamera=false, reserve circle), not a sign inside the block. Cluster zones are rebuilt instead of using the traced houses: `buildClusterInfill` fills each whole zone with **identical narrow 5.2 × 13.5 m one-storey houses** facing their nearest road, each with a **1.2 m front walkway**, packed side-by-side (6.0 m column step, 0.8 m gaps; 15.3 m row step; 506 placed; cap 90/zone). `grid-b-*`/`grid-sw-*` houses centred inside a cluster are skipped; all cluster houses are one storey.
- Landmarks (`LANDMARKS`, 13; scaled coordinates): `landmark-nhai` NHAI office (-32.3, -194.9, 22.8×12.0), `landmark-saumya` Saumya's Sugarplum (-193.9, -41.4, 7.2×5.4), `landmark-solarova` Solarova Energy (-354.1, 7.7, 8.4×6.0), `landmark-henry` Henry Harvin (280.1, -23.6, 12.0×7.2), `landmark-hp-academy` **HP Children's Academy** (244.7, 233.9, 51.6×9.6), `landmark-bharat-mata` Bharat Mata Mandir (-396.9, 179.6, 15.6×13.2, temple with shikhara), `landmark-7taxi` 7Taxi (-345.4, 251.4, 19.2×42.0), `landmark-sahara-sunset` Sahara Sunset Point (-509.3, 288.8, 9.6×6.0), `landmark-ffp-school` F.F.P. Play School (-294.8, -318.1, 14.4×13.2), `landmark-lake-view-studio` Lake View Studio (-232.9, -473.6, 13.2×8.4), `landmark-cricket-ground` Sahara Estate Cricket Ground (-436.2, 436.9, ground + pitch + sign), `landmark-lake-view-club` Sahara Estate Lake View Club & Hotel (-483.0, 558.8, 18.0×13.2), `landmark-swimming-pool` Lake View Swimming Pool (-434.9, 618.7, 15.6×8.4, pool + basin/deck + sign).
- Traced buildings: `mapBuildings.ts` 718 rects (679 main + 39 north-west from image1) + `swBuildings.ts` 43 rects (31 south-west + 12 southern). `CityDistrict.buildMapBuildings` **skips** any rect whose centre is in a `CLUSTERS` zone, otherwise snaps non-right-zone houses toward their nearest road (edge 0.55 m behind pavement) and builds 237 main +24 south-west houses; the Malhar-right 110 blocks remain 5 storeys. `buildClusterInfill` fills each cluster with 506 identical narrow 5.2×13.5 m one-storey houses packed side-by-side (6.0×15.3 m grid), all facing their nearest road, each with a 1.2 m walkway; parks, roads and landmarks remain clear. IDs `grid-b-<n>` / `grid-sw-<n>` / `cluster-house-<cluster>-<n>`.
- Cluster banners: `buildClusterBanners` finds the nearest road to each cluster banner point and builds a green/gold **overhead two-post arch across that road** (`cluster-banner-<id>` collider at one post, blocksCamera=false, 7 m tree-free reserve circle).
- Landmarks: `buildLandmark` snaps each landmark toward its nearest road (gap 0.55 m) before building, so schools, mandir and commercial landmarks sit right at the street; Bharat Mata Mandir was also moved to its approach road. `buildRoundaboutPlanters` adds a 22 m central pole with gold bands/beacon.
- HUD: counters top-right, speedometer bottom-right, **zoomed local minimap** bottom-left (canvas 512×298 showing a 280 × 163 m window around the car cropped from the 1600×1861 cached city bitmap; north-up, arrow at centre, N marker), borderless full-map modal on `M`/`Esc` (same bitmap plus park/landmark/lake labels and player marker, fixed dark backdrop, `canvas` with border/radius/shadow = 0; `HUD.fitFullMap` sizes it to fit `96vw × 96vh` while preserving the rendered map canvas aspect ratio), plain PAUSED overlay.
- Input bindings (`src/input/InputManager.ts`): `nitrous: ShiftLeft/ShiftRight/KeyX`, `mute: KeyN`, `map: KeyM`, `mapClose: Escape`, plus W/S/A/D/arrows, Space, P, R, B.

## Where to change what

| Goal | Files |
| --- | --- |
| Handling, drift, nitrous, collisions, camera, world/terrain/fog/spawn | `src/config.ts` |
| Map layout: roads, roundabout, parks, clusters, landmarks, lake, bounds | `src/world/Layout.ts` |
| Traced building footprints | `src/world/mapBuildings.ts`, `src/world/swBuildings.ts` |
| Road/pavement/roundabout/boundary meshes, raised lake causeway, surfaces, paved query | `src/world/Track.ts` |
| Fenced parks/signs, cluster banners/infill, landmarks, traced blocks, lake water/bank, planter | `src/world/CityBuildings.ts` |
| Trees, bushes, flowers, furniture, parked cars, gateway, walls | `src/world/Streetscape.ts` |
| Breakable lamps (119; every 10th site) | `src/world/BreakableLamps.ts` |
| NPC types, routes, palette, walking, car-impact throw | `src/world/NPCs.ts`, `src/world/npcImpact.ts` |
| World composition, minimap data, debug getters | `src/world/World.ts` |
| Zoomed minimap + full-map renderer | `src/ui/Minimap.ts` |
| HUD layout, counters, speedometer, full-map modal | `src/ui/HUD.ts`, `src/style.css` |
| Game loop, pause/reset, map modal key handling, debug API | `src/core/Game.ts`, `src/input/InputManager.ts` |
| Collision solver + tests | `src/physics/carCollision.ts`, `tests/unit/carCollision.test.ts` |
| Vehicle physics (incl. paved boundary) / controller / audio / camera | `src/car/`, `src/audio/GameAudio.ts`, `src/camera/ThirdPersonCamera.ts` |
| Tests | `tests/game.spec.ts`, `tests/unit/*.test.ts` |

## Extension recipes

- **Add/edit a road:** append or edit a polyline in `ROAD_TRACES` (old px) or `SW_ROAD_TRACES` (SW px) in `Layout.ts`. `ROADS`, Track, surfaces, lamps, NPC routes, minimap/modal and street trees pick it up. Keep building footprints clear (regenerate/check `mapBuildings.ts`/`swBuildings.ts`).
- **Add/edit a cluster:** edit `CLUSTER_TRACES` (old-pixel rect + banner position/yaw) in `Layout.ts`; banners, 1-storey override, infill houses and minimap building marks follow automatically. Keep zones clear of the right-zone x>1846.
- **Add/edit a park:** edit `PARK_TRACES` (pixel rect + label centre + shaded flag + optional `space:'sw'`). Keep the rect clear of every road corridor; lawn, cross paths, fence + gates, sign, trees, lamps, NPC loops and minimap follow automatically.
- **Add a landmark:** add a `LANDMARKS` entry with world x/z, footprint, sign width, facing and kind (palette has office/school/shop/bakery/temple/taxi/viewpoint). Avoid road corridors, parks and lake.
- **Edit the lake:** update `LAKE_SHORE` (>= any polyline in Z); water strip, embankment boxes/colliders, minimap/modal lake, west-wall skipping and tree/lamp exclusion derive from it.
- **Add an NPC type:** add to `NPC_TYPES`, implement outfit/body parts in `buildNpcGeometry`.
- **More plants:** tune `TREE_TARGET`, `BUSH_TARGET`, `FLOWER_TARGET` and species weights in `Streetscape.ts`.
- **Lamp density:** `BreakableLamps.collectSites` returns every 10th site; adjust the stride to change lamp count.
- **Lake causeway height/ramp:** tune `CONFIG.track.lakeRoadHeight` / `lakeRoadRamp` in `src/config.ts`.
- **Rebinding UI:** `input.bind(action, ...codes)` replaces bindings; M is reserved for the map modal, Escape closes it, N mutes.

## Debug API (`window.__game`, DEV only)

- `getState()` — read-only snapshot: `car`, `camera`, `input`, `paused`, `mapOpen`, `audioMuted`; `world` counts (`name`, `bounds`, `edgeCount` 482, `roadHalfWidth` 5.2, `roadY`, terraceRows/townhouseUnits 0, tree/bush/flower counts & species, parkedCarCount 7, lampCount 119, brokenLamps, npcCount 341, npcHits, npcTypes 8, uniqueClothingColors (~293), clothingPaletteSize 512, cameraColliderCount 777, vehicleColliderCount 2012, terrain heights, spawn); renderer stats/quality (~446 calls, ~3.01M tris).
- `teleportCar(x, z, { yaw?, speed?, nitro? })`, `resetCar()`, `getColliders()`, `getNpcs()` (positions + knocked flags), `setCamera(orbitOffset?, elevation?, distance?)`, `getCarScreenPosition()`.

## Testing notes

- `npm run test:unit` — `driveMath.test.ts` (5, incl. 40% faster 0–100), `carCollision.test.ts` (5, incl. `hitIds` + rectangular bounds), `surface.test.ts` (2: network/bounds/lake/parks; road/pavement/grass/roundabout classification of every road midpoint, raised Ramgarh road height, `closestPavedPoint`), `npcImpact.test.ts` (1: throw distance/lift/spin growth and caps).
- `npm run test:e2e` — 18 Playwright tests, one worker, Chrome 1440×900. Cover HUD/local minimap + Mandir spawn, low pavement boundary (blocks grass / allows pavement), pedals/brakes with faster tuning, nitrous on Shift & X, Space drift, square/oblique collisions into the roundabout planter + pavement boundary, pedestrian car impacts (knock + throw + clamped tumble, debug `getNpcs`), pause/reset/mute (`N`) + full-map modal (`M`/`Esc`, borderless, pauses sim), camera suite/pointer lock/obstruction, stall clamp, resize, traced streets/roundabout/parks/landmarks, lamp break (119), traced city tour (11 parks, fences, overhead cluster banners + 1-storey road-facing houses + walkways, landmarks, buildings, 5-storey right zone, roundabout pole, road surfaces, minimap + full-map modal pixels, views), network road sampling/roundabout/pavement boundary before school/raised Riny Lake causeway/SW+NW landmarks, quality low, WebGL fallback. 50 verification screenshots in git-ignored `screenshots/`.
- Driving/braking test street: `colony-h835-1`, scaled world z = 37.03 m, x ≈236 → 314 m (test origin x = 402 × 0.6 = 241.2 m).
- Main-map right-zone boundary: vertical road `colony-v17` at old px x=1846 → scaled world x = 201.3; all `grid-b-*` buildings with centerX above it are 5 storeys.

## Known limits / deferred work

- No moving traffic or NPC path avoidance; pedestrian impacts are a one-shot throw with no get-up/ragdoll joints. No skid marks/smoke/sparks, replay, key rebinding, GLB swap, touch controls or gamepad menus.
- Car collision uses one OBB against static boxes + analytic rectangular boundary, plus a per-corner paved-surface constraint backed by the low pavement kerb; all buildings/fences/banks are boxes. Grass is not drivable (stationary debug teleports can still inspect it). Buildings set back beyond the pavement boundary are unreachable by driving.
- Traced buildings are axis-aligned simplified blocks; contiguous map clusters were split, and footprints touching road corridors/parks/landmarks/lake were dropped (main-map overlap area was intentionally replaced by the south-west trace).
- Lake water is a flat bordered polygon slightly above ground with an embankment/barrier along the shore (no swimmable basin); teleporting into the lake puts the car on flat ground under the water surface. Ramgarh Taal Road beside the lake is a raised causeway (up to 2.4 m) with retaining walls and ramps; cars follow its raised surface height.
- Minimap is north-up only (no rotation); a few short dead-end stubs from the reference maps remain dead ends. Audio needs a first key/click gesture; build warns about the Three.js chunk (>500 kB) — expected.

## Definition of done

1. `npm run build` passes.
2. `npm run test:unit` passes.
3. `npm run test:e2e` passes on a fresh server; screenshots inspected.
4. Console clean; debug API DEV-only; draw calls < 900; building/road/park/lake/bounds/fence audits zero offenders.
5. Update README/AGENTS/ARCHITECTURE/HANDOVER when behaviour, controls, scripts or APIs change.
