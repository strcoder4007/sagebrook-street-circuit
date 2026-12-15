# AGENTS.md — Read First

This repository is **Riny Land**, a browser-based third-person open-world driving game. A procedural **Toyota Hilux** roams freely around a **traced real-city map** (1,400 × 814 m): 213 straight road segments across 66 named streets, the West Roundabout, ten named parks (Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar), five signposted landmarks, 731 placed traced low-rise buildings (738 raw footprints), 900 trees / 5 species, 420 bushes, 320 flowers, 804 breakable lamps and 245 NPCs across 8 types. Three.js + TypeScript + Vite; no runtime assets or network APIs.

Read this file first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HANDOVER.md](docs/HANDOVER.md).

## Commands

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:5173
npm run build        # tsc --noEmit + vite build
npm run typecheck
npm run test:unit    # Node test runner on tests/unit/*.test.ts (12 tests)
npm run test:e2e     # Playwright, installed Chrome channel (17 tests)
npm test             # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.js`).

## Controls

`W/↑` throttle, `S/↓` brake/reverse, `A/D` or `←/→` steer, `Shift` nitrous (only with throttle), `Space` drift above 6 m/s (handbrake below), `B` hold look-back, `P` pause, `R` reset to spawn, `M` mute. Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous. Mouse click captures pointer lock, drag orbits, wheel zooms 5–14 m.

## Invariants — do not break

1. **Roads are built from Layout data, not scattered meshes.** `src/world/Layout.ts` is the single source of truth. The city is pixel-traced from the reference map: `mapX(px) = (px - 1248) * 0.561`, `mapZ(py) = (py - 725) * 0.561`. It exports `CITY_BOUNDS` (`minX:-700, maxX:700, minZ:-407, maxZ:407`), `ROADS` (213 `StraightRoadDef` segments generated from pixel `ROAD_TRACES`), `ROUNDABOUTS` (West Roundabout at mapX(122), mapZ(1302), centerline radius 27 px = 15.15 m), `PARKS` (10 named parks from pixel rects), `LANDMARKS` (NHAI, Saumya's Sugarplum, Solarova, Henry Harvin, Indian Revolutionary School), `GATEWAY` and `mapBuildings.ts` (738 traced footprint rects, 731 placed after runtime clearance). `Track` renders and classifies all of them via `surfaceInfoAt`.
2. **Free roam inside the map boundary.** The car is not confined to asphalt. `Track.surfaceInfoAt(x, z, out)` returns `road | pavement | grass` plus ride height; `Car` damps `position.y` to it and adds `offRoadDrag` on grass. The rectangular city limits are enforced analytically per car corner in `resolveCarCollisions` (all corners must stay inside `bounds`); the rectangular stone wall sits just outside the bounds. Grass surface height comes from `terrain.getHeightAt`. Never re-add road clamping or a circular boundary.
3. **Pavements never cover roads.** Pavement strips/roundabout aprons sit at `roadY - 0.006` (+tiny lifts) while road strips layer `roadY` to `roadY + 0.001`; markings sit at `roadY + markingLift`. Sidewalk slabs are drawn full-length under everything on a street, with asphalt strips drawn on top; do not raise pavement geometry above roads.
4. **Simulation is fixed-step at 60 Hz; rendering is interpolated.** `Game.fixedUpdate` handles keys (mute/reset/pause), controller, `Car.fixedUpdate`, lamp/world collisions, crash audio, `World.fixedUpdate` (lamp falls + NPC walking). `Game.renderFrame` consumes mouse/wheel, interpolates the car, updates camera/audio/renderer/HUD (including minimap). Never put physics in `renderFrame`.
5. **Car visuals interpolate in `syncModel`.** `previousVisual`/`currentVisual` snapshots are lerped and passed to `CarModel.applyState`. Position/yaw interpolation uses previous/current fixed states. `Car.reset` grounds `position.y` before copying `previousPosition`.
6. **Smooth pedals, throttle-gated nitrous, brake priority.** Keyboard/gamepad go through `throttleAmount`/`brakeAmount` ramps (`pedalStep`). Brake wins when both pressed. Nitrous needs throttle > 0.05, brake ≤ 0.01, forward-ish motion and a non-empty tank.
7. **Drift uses a world velocity vector.** `velocityX/velocityZ` are separate from heading; each step momentum is re-projected onto the new forward/right axes and lateral speed decays at `lateralGrip`. Space above `driftMinSpeed` (6 m/s) sets `drifting`, lowers grip to 1.45, boosts yaw/steer and adds drag; below 6 m/s Space is a handbrake. `speed` is signed longitudinal speed.
8. **Collisions are pure and realistic.** `src/physics/carCollision.ts` resolves the car OBB against static box colliders and the rectangular city-limit bounds with SAT minimum translation, restitution, tangential friction and a speed/lever-arm yaw kick; `hitIds` reports collider ids. Keep it Three.js/DOM-free and unit-tested.
9. **Breakable lamps stay instanced.** `BreakableLamps` renders all ~804 lamps as two `InstancedMeshes` (iron body + glass lantern). Each has a `lamp-<n>` collider; on hit `World.onCarCollisions` breaks it, splices the collider out of `vehicleColliders` and the lamp animates falling in `fixedUpdate`. Do not bake lamps into the static merge.
10. **NPCs stay instanced and cheap.** `NPCManager` builds 8 distinct outfit/body geometry pairs (commuter, shopper, jogger, student, tourist, worker, elder, gardener), two `InstancedMesh` per type (16 draw calls total). Outfit colours use a 512-colour HSL palette via `setColorAt`. NPCs walk route polylines (street pavements, park paths, roundabout), follow fixed-step update, and do not collide with the car. Current count ~245.
11. **Controls are decoupled.** `CarController` merges keyboard actions + gamepad into `CarControls { throttle, brake, steer, drift, nitrous }`. `Car` never imports InputManager; camera depends on `CollisionQuery`, never `World`.
12. **Tuning lives in `src/config.ts`.** Handling, pedal times, grip, drift, nitrous, collisions, camera, world terrain/pad/fog, spawn (`-357.9, -382.1, yaw π/2`).
13. **Static geometry must stay merged.** `CityDistrict` (parks/signs, landmarks, traced buildings, roundabout planter), `Streetscape` (trees/bushes/flowers/props/cars/gateway/wall) and car body merge by material. Budget: draw calls < 900 (currently ~369, ~2.38M triangles). `CityDistrict.addCollider` registers building colliders; `footprintClear()` + bounds checks guarantee every placed building stays clear of all road corridors, the roundabout, parks and city bounds. Keep this audit at zero offenders; when changing `ROADS`/`PARKS`/`LANDMARKS`, regenerate or re-check `mapBuildings.ts`.
14. **Explicit disposal.** Every system allocating geometries/materials/textures/audio contexts has `dispose()`: Track, Terrain, World, CityDistrict, Streetscape, BreakableLamps, NPCManager, HUD/Minimap, GameAudio, Car, Renderer, Camera.
15. **No runtime external assets or network calls.** Canvas textures, Web Audio oscillators/noise buffers and all meshes are procedural. AudioContext is created only on the first key/pointer gesture.
16. **No racing elements.** No countdown, laps, timers, sectors, finish overlay, best-lap storage, rivals or position ranking. `R` resets to spawn. HUD shows no world name/controls legend; only FPS/HDG/POS/SURFACE counters, speedometer, minimap and `PAUSED`.
17. **Debug API is dev-only.** `main.ts` attaches `window.__game` only when `import.meta.env.DEV`.
18. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e`. Unit-tested files (`driveMath.ts`, `Track.ts`, `Terrain.ts`, `Layout.ts`, `config.ts`, `MathUtils.ts`, `carCollision.ts`, `CollisionWorld.ts`) must keep explicit `.ts` extensions on local imports.

## Coordinate and world conventions

- Car local **+Z forward**, **+X left**, **+Y up**. Forward = `(sin yaw, cos yaw)`, right = `(-cos yaw, sin yaw)`. Positive yaw turns left. World +X = east (map right), +Z = south (map down).
- Pixel trace: `mapX(px) = (px - 1248) * 0.561`, `mapZ(py) = (py - 725) * 0.561`; reference image is 2496 × 1450. Bounds: x -700..700, z -407..407 (1,400 × 814 m).
- Spawn: `(-357.9, -382.1)`, yaw `π/2` (east) on the northern arterial facing the RINY LAND gateway at `(-273.8, -382.0)`.
- World: terrain 1900 m / 300 segments, flat town pad radius 850 m + 45 m blend (grass 2.24), fog 150–780 m, camera far 1900. Road/pavement top = groundY + 0.13 (2.37).
- Roads: local streets half-width 4.9 m, kerb 0.2 m, sidewalk 1.4 m; arterials (`top-arterial`, `east-spine`, `main-upper`, `main-lower`) half-width 5.2 m, kerb 0.22 m, sidewalk 2.0 m. `ROADS` contains 213 segments across 66 named polylines (west spine, NHAI arterial, east spine, Atharav/Janta/Singh/Cluster 4/Lalji/Durga/Bahubali/Cluster 5 loops, Main Boulevard upper/lower carriageways, west/south lanes, east colony roads, Vrindavani loop, Malhar roads).
- Roundabout: `west-roundabout` at (-631.686, 323.697), centerline radius 15.147 m, half-width 5.0 m, kerb 0.22 m, sidewalk 1.8 m; paved island with grass ring, sand centre and collidable planter.
- Parks (`PARKS`): Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar; lawn planes with cross paths, English/Hindi signs (`park-sign-<id>` colliders, blocksCamera=false), trees, lamps and NPC path loops. `shaded` marks the three parks filled green on the reference map (Atharav, Singh, Durga) for minimap fill.
- Landmarks (`LANDMARKS`): `landmark-nhai` NHAI PIU Gorakhpur office (-53.9, -324.8, 38×20), `landmark-saumya` Saumya's Sugarplum homebakery (-323.1, -69.0, 12×9), `landmark-solarova` Solarova Energy (-590.2, 12.9, 14×10), `landmark-henry` Henry Harvin Gorakhpur (466.8, -39.3, 20×12), `landmark-school` The Indian Revolutionary School (407.8, 389.9, 86×16).
- Traced buildings (`mapBuildings.ts`): 738 raw pixel rects `[x, y, w, h, cream]` out of 878 extracted (140 filtered: 109 near-road, 16 landmark-zone, 12 park, 3 out-of-bounds); `CityDistrict.buildMapBuildings` places 731 after runtime `footprintClear`/bounds checks. It converts to world coords, derives 1–4 storeys from footprint area, adds walls/windows on all four sides/doors/roofs and `grid-b-<n>` colliders.
- HUD: counters top-right, speedometer bottom-right, wide minimap bottom-left (canvas 512×298 mapped to the 1400×814 bounds, cached bitmap + player arrow), plain PAUSED overlay.

## Where to change what

| Goal | Files |
| --- | --- |
| Handling, drift, nitrous, collisions, camera, world/terrain/fog/spawn | `src/config.ts` |
| Map layout: roads, roundabout, parks, landmarks, bounds | `src/world/Layout.ts` |
| Traced building footprints | `src/world/mapBuildings.ts` |
| Road/pavement/roundabout meshes, markings, surfaces | `src/world/Track.ts` |
| Parks, signs, landmark buildings, traced blocks, planters | `src/world/CityBuildings.ts` |
| Trees, bushes, flowers, furniture, parked cars, gateway, wall | `src/world/Streetscape.ts` |
| Breakable lamps | `src/world/BreakableLamps.ts` |
| NPC types, routes, palette, walking | `src/world/NPCs.ts` |
| World composition, minimap data, debug getters | `src/world/World.ts` |
| Minimap drawing | `src/ui/Minimap.ts` |
| HUD layout, counters, speedometer, overlay | `src/ui/HUD.ts`, `src/style.css` |
| Game loop, pause/reset, debug API | `src/core/Game.ts` |
| Collision solver + tests | `src/physics/carCollision.ts`, `tests/unit/carCollision.test.ts` |
| Vehicle physics | `src/car/Car.ts` |
| Procedural audio | `src/audio/GameAudio.ts` |
| Camera | `src/camera/ThirdPersonCamera.ts` |
| Tests | `tests/game.spec.ts`, `tests/unit/*.test.ts` |

## Extension recipes

- **Add/edit a road:** append or edit a polyline in `ROAD_TRACES` (pixel coordinates) in `Layout.ts`. `ROADS`, Track rendering, surfaces, lamps, NPC routes, minimap and street trees pick it up automatically. Re-check `mapBuildings.ts` against the new corridor; remove any building rect that now touches it.
- **Add/edit a park:** edit `PARK_TRACES` (pixel rect + label centre + shaded flag). Lawn, sign, trees, lamps, NPC loops and minimap markers follow automatically. Keep the rect inside its road block.
- **Add a landmark:** add a `LANDMARKS` entry with world x/z, footprint, sign width and facing; `CityDistrict` builds a signposted building and collider. Avoid road corridors/parks (audit).
- **Regenerate traced buildings from the reference map:** the screenshot extraction was done offline (pixel colour classification of building gray/cream, connected components, guillotine split to ≤64 px rects) and filtered against `ROADS`/`ROUNDABOUTS`/`PARKS`/`LANDMARKS`/bounds; only the filtered `mapBuildings.ts` is committed.
- **Add an NPC type:** add to `NPC_TYPES`, implement outfit/body parts in `buildNpcGeometry`; routes pick it up automatically.
- **More plants:** tune `TREE_TARGET`, `BUSH_TARGET`, `FLOWER_TARGET` and species weights in `Streetscape.ts`.
- **Rebinding UI:** `InputManager.bind(action, ...codes)` replaces bindings; persist to `localStorage` if needed.

## Debug API (`window.__game`, DEV only)

- `getState()` — read-only snapshot: car, camera, input, paused, `audioMuted`; world counts (`name`, `bounds {minX,maxX,minZ,maxZ}`, edgeCount, roadHalfWidth, roadY, terraceRows 0, townhouseUnits 0, treeCount/bushCount/flowerCount/treeSpecies, parkedCarCount, lampCount/brokenLamps, npcCount/npcTypes/uniqueClothingColors/clothingPaletteSize, cameraColliderCount, vehicleColliderCount, terrain heights, spawn); renderer stats/quality.
- `teleportCar(x, z, { yaw?, speed?, nitro? })`, `resetCar()`, `getColliders()`, `setCamera(orbitOffset?, elevation?, distance?)`, `getCarScreenPosition()`.

## Testing notes

- `npm run test:unit` — `driveMath.test.ts` (5), `carCollision.test.ts` (5, incl. `hitIds` and rectangular bounds), `surface.test.ts` (2: dense network/bounds; road/pavement/grass/park/roundabout classification). `Track`/`Terrain` run headless in Node.
- `npm run test:e2e` — 17 Playwright tests, one worker, Chrome 1440×900. Cover HUD/minimap, free roam, pedals/brakes/nitrous, Space drift, collisions + rectangular city limits, pause/reset/mute, camera suite/pointer lock/obstruction, stall clamp, resize, traced streets/roundabout/Singh Park/landmarks, breakable lamps, traced city tour (parks, landmarks, buildings, roads, minimap pixels, views), network road sampling/driving/school collision, quality low, WebGL fallback. Console errors/warnings fail tests except the fallback test.
- Driving/braking test street: `colony-h835-1`, world z = 61.74 m, x 402 → 523 m.
- Verification screenshots are generated into git-ignored `screenshots/`; inspect them after visual changes.

## Known limits / deferred work

- No moving traffic, no NPC–car collision or NPC path avoidance (NPCs walk fixed routes and can pass through each other), no skid marks/smoke/spark particles, no ghost/replay, key rebinding, GLB swap, touch controls or gamepad menus.
- Car collision uses one OBB against static boxes + analytic rectangular boundary; all buildings are box colliders; grass outside paving follows flat pad terrain inside bounds and rolls outside.
- Traced buildings are axis-aligned simplified blocks; contiguous map building clusters were guillotine-split; 109 of 878 raw footprints were dropped to keep road corridor clearance.
- The west spine has the reference map's short gap/dead-end pair around the bakery block; it is not a connected through street there.
- Audio requires a first key/click gesture. Build warns about the Three.js chunk (>500 kB) — expected.

## Definition of done

1. `npm run build` passes.
2. `npm run test:unit` passes.
3. `npm run test:e2e` passes on a fresh server; screenshots inspected.
4. Console clean; debug API DEV-only; draw calls < 900; overlap audit zero building/road/park offenders.
5. Update README/AGENTS/ARCHITECTURE/HANDOVER when behaviour, controls, scripts or APIs change.
