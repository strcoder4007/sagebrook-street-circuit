# AGENTS.md — Read First

This repository is **Riny Land**, a browser-based third-person open-world driving game. A procedural **Toyota Hilux** roams freely around a huge **rectangular real-city map** (960 × 940 m): old-town grid, curved Crescent + inner Ring boulevard, radial avenues, rectilinear outer grid (**North Cross / East End / West End / Lake Road**), winding **Riny River** with three stone-arch bridges, three pond parks, Riny Park, warehouse district, town square, hospital, school, academy, 26 terrace rows / 70+ city blocks, 8 NPC types, breakable lamp posts and 900 trees / 420 bushes / 320 flower clusters. Three.js + TypeScript + Vite; no runtime assets or network APIs.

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

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.ts`).

## Controls

`W/↑` throttle, `S/↓` brake/reverse, `A/D` or `←/→` steer, `Shift` nitrous (only with throttle), `Space` drift above 6 m/s (handbrake below), `B` hold look-back, `P` pause, `R` reset to spawn, `M` mute. Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous. Mouse click captures pointer lock, drag orbits, wheel zooms 5–14 m.

## Invariants — do not break

1. **Roads are built from Layout data, not scattered meshes.** `src/world/Layout.ts` is the single source of truth: `CITY_BOUNDS` (`minX:-480, maxX:480, minZ:-470, maxZ:470`), old-town grid (`STREET_CORNERS`), `CRESCENT`, inner `OUTER_RING` (R 170), winding `RIVER` + `riverZAt(x)`, `BRIDGES` (3 arch bridges at x=0, 230, -230), `PONDS` (3 pond parks), `EXTRA_STRAIGHTS` (E/W/N/S avenues to ±448, hospital/school/academy/park drives, Warehouse Way z=300, Foundry Road x=260, North Cross z=-230, East End x=230, West End x=-230, Lake Road z=-70), `TOWN_SQUARE`, `PAVED_PLAZAS`, parks and row gaps. `Track` renders and classifies all of them via `surfaceInfoAt`.
2. **Free roam inside the map boundary.** The car is not confined to asphalt. `Track.surfaceInfoAt(x, z, out)` returns `road | pavement | grass` plus ride height; `Car` damps `position.y` to it and adds `offRoadDrag` on grass. The rectangular city limits are enforced analytically per car corner in `resolveCarCollisions` (all corners must stay inside `bounds`); the rectangular stone wall sits just outside the bounds. Grass surface height comes from `terrain.getHeightAt` (so river/pond basins are depressed); bridges override `surfaceInfoAt` with their arch deck height. Never re-add road clamping or a circular boundary.
3. **Pavements never cover roads.** All pavement/slab geometry sits at `roadY - 0.004` (+tiny lift) while roads are layered `roadY` to `roadY + 0.0019`; markings sit at `roadY + markingLift`. Grid pavements are also trimmed at junctions with L-shaped corner aprons, and crescent mouths have curved aprons. Do not raise pavement geometry above roads or the footpath-overflow bug returns.
4. **Simulation is fixed-step at 60 Hz; rendering is interpolated.** `Game.fixedUpdate` handles keys (mute/reset/pause), controller, `Car.fixedUpdate`, lamp/world collisions, crash audio, `World.fixedUpdate` (lamp falls + NPC walking). `Game.renderFrame` consumes mouse/wheel, interpolates the car, updates camera/audio/renderer/HUD (including minimap). Never put physics in `renderFrame`.
5. **Car visuals interpolate in `syncModel`.** `previousVisual`/`currentVisual` snapshots are lerped and passed to `CarModel.applyState`. Position/yaw interpolation uses previous/current fixed states. `Car.reset` grounds `position.y` before copying `previousPosition`.
6. **Smooth pedals, throttle-gated nitrous, brake priority.** Keyboard/gamepad go through `throttleAmount`/`brakeAmount` ramps (`pedalStep`). Brake wins when both pressed. Nitrous needs throttle > 0.05, brake ≤ 0.01, forward-ish motion and a non-empty tank.
7. **Drift uses a world velocity vector.** `velocityX/velocityZ` are separate from heading; each step momentum is re-projected onto the new forward/right axes and lateral speed decays at `lateralGrip`. Space above `driftMinSpeed` (6 m/s) sets `drifting`, lowers grip to 1.45, boosts yaw/steer and adds drag; below 6 m/s Space is a handbrake. `speed` is signed longitudinal speed.
8. **Collisions are pure and realistic.** `src/physics/carCollision.ts` resolves the car OBB against static box colliders and the rectangular city-limit bounds with SAT minimum translation, restitution, tangential friction and a speed/lever-arm yaw kick; `hitIds` reports collider ids. Keep it Three.js/DOM-free and unit-tested.
9. **Breakable lamps stay instanced.** `BreakableLamps` renders all ~692 lamps as two `InstancedMeshes` (iron body + glass lantern). Each has a `lamp-<n>` collider; on hit `World.onCarCollisions` breaks it, splices the collider out of `vehicleColliders` and the lamp animates falling in `fixedUpdate`. Do not bake lamps into the static merge.
10. **NPCs stay instanced and cheap.** `NPCManager` builds 8 distinct outfit/body geometry pairs (commuter, shopper, jogger, student, tourist, worker, elder, gardener), two `InstancedMesh` per type (16 draw calls total). Outfit colours use a 512-colour HSL palette via `setColorAt`. NPCs walk route polylines (pavements/plaza/park/ring), follow fixed-step update, and do not collide with the car.
11. **Controls are decoupled.** `CarController` merges keyboard actions + gamepad into `CarControls { throttle, brake, steer, drift, nitrous }`. `Car` never imports InputManager; camera depends on `CollisionQuery`, never `World`.
12. **Tuning lives in `src/config.ts`.** Handling, pedal times, grip, drift, nitrous, collisions, camera, world radius/terrain/fog.
13. **Static geometry must stay merged.** Terraces (`mergeStaticGroup`), `CityDistrict` (landmarks, blocks, river walls, ponds, warehouses), `Streetscape` (trees/bushes/flowers/props/cars/gate/wall), `Bridges` (all three bridges in one mesh) and car body merge by material. Budget: draw calls < 900 (currently ~580). Landmark colliders: use `CityDistrict.addCollider(id,…,reserve,blocksCamera)`; low barriers (river walls, pond banks, containers, signs) pass `blocksCamera=false` so only `city.cameraColliders` enter `collisionWorld`.
14. **Explicit disposal.** Every system allocating geometries/materials/textures/audio contexts has `dispose()`: Track, Terrain, World, CityDistrict, Bridges, Streetscape, BreakableLamps, NPCManager, HUD/Minimap, GameAudio, Car, Renderer, Camera.
15. **No runtime external assets or network calls.** Canvas textures, Web Audio oscillators/noise buffers and all meshes are procedural. AudioContext is created only on the first key/pointer gesture.
16. **No racing elements.** No countdown, laps, timers, sectors, finish overlay, best-lap storage, rivals or position ranking. `R` resets to spawn. HUD shows no world name/controls legend; only FPS/HDG/POS/SURFACE counters, speedometer, minimap and `PAUSED`.
17. **Debug API is dev-only.** `main.ts` attaches `window.__game` only when `import.meta.env.DEV`.
18. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e`. Unit-tested files (`driveMath.ts`, `Track.ts`, `Terrain.ts`, `Layout.ts`, `config.ts`, `MathUtils.ts`, `carCollision.ts`, `CollisionWorld.ts`) must keep explicit `.ts` extensions on local imports.

## Coordinate and world conventions

- Car local **+Z forward**, **+X left**, **+Y up**. Forward = `(sin yaw, cos yaw)`, right = `(-cos yaw, sin yaw)`. Positive yaw turns left.
- Track `lateral`: metres along the right vector `(-tangentZ, tangentX)`; positive = right side of travel. `frameAt(progress, lateral, out)` returns world x/z, tangent, yaw.
- Spawn: `(-10, 53.4)`, yaw `π/2` (east) on the south street before the RINY LAND gateway at `START_LINE (0, 55)`.
- World: terrain 1400 m / 260 segments, flat town pad radius 486 m (grass 2.24), rectangular bounds **x -480..480, z -470..470** (`world.bounds`), rectangular stone limit wall just outside, fog 130–620 m, camera far 1500. Road/pavement top = groundY + 0.13 (2.37). Terrain pads add the Riny River basin (pads every 14 m along `riverZAt(x)` with base 202, x -476..476, depth 1.8) and three pond basins (depth 1.8). Old grid length 710 m.
- Old-town row packing: `ROW_OFFSET = 12.2`, 26 rows / 124 units after carving gaps for the town square, crescent mouths and North Avenue (`ROW_GAPS`).
- Road network: Crescent (centre (0,55), R 42); inner Ring (R 170); avenues along z=55 and x=0 to ±448; hospital drive x=125 (z 55..23), school drive x=-118 (z 55..19), academy drive z=-112 (x 0..-29), park drive z=-112 (x 0..22); Warehouse Way z=300 (x 25..310), Foundry Road x=260 (z 300..386); North Cross z=-230 (x -448..448), East End x=230 (z -420..300), West End x=-230 (z -420..440), Lake Road z=-70 (x 230..448). Riny River centreline `z = 202 + 24 sin((x+60)/95) + 8 sin(x/38 + 0.8)`, from x -476..476, water surface groundY − 0.35, stone river walls at offset ±16.5 with barrier colliders. Bridges at x=0 (z≈221.9), x=230 (z≈208.4), x=-230 (z≈185.4), axis z, halfLength 34, arch 2.3 m, deck half 8.9 m (south) / 8.2 m (east/west) covering the full road corridor.
- Landmarks: Town Hall (0, 1.3), Riny Tower (0, -42.5), square apartments (±24.3, z 15/29.8), Crescent blocks radius 54.4 (chapel slot 2, slot 3 open for South Avenue), Hospital (126, 3), School (-120, 3), Academy (-43, -112), Riny Park (x 21..69, z -153..-103), ponds East Lake (300,-120,r18), Northwood (-105,-315,r20), Meadow (-280,250,r17). Warehouses: 10 sites along Warehouse Way / Foundry Road (see `CityBuildings.buildWarehouseDistrict`).
- HUD: counters top-right, speedometer bottom-right, minimap bottom-left (canvas `[data-minimap]`, cached 512px bitmap + player arrow).

## Where to change what

| Goal | Files |
| --- | --- |
| Handling, drift, nitrous, collisions, camera, world/terrain/fog | `src/config.ts` |
| Map layout: roads, gaps, plazas, landmark plots | `src/world/Layout.ts` |
| Road/pavement meshes, junctions, bridge height queries, surfaces | `src/world/Track.ts` |
| City landmarks, river walls/ponds, warehouses, blocks | `src/world/CityBuildings.ts` |
| Stone-arch river bridges mesh + parapet colliders | `src/world/Bridges.ts` |
| Trees (5 species), bushes, flowers, street props, parked cars, gate, wall | `src/world/Streetscape.ts` |
| Breakable lamp instances, placement, fall animation | `src/world/BreakableLamps.ts` |
| NPC types, routes, 512-colour palette, walking update | `src/world/NPCs.ts` |
| Row gaps / collider list / minimap data / fixed update | `src/world/World.ts` |
| HUD layout, counters, speedometer, overlay | `src/ui/HUD.ts`, `src/style.css` |
| Minimap drawing & live player arrow | `src/ui/Minimap.ts` |
| Free-roam orchestration, pause/reset, debug API | `src/core/Game.ts` |
| Collision solver + tests | `src/physics/carCollision.ts`, `tests/unit/carCollision.test.ts` |
| Vehicle physics/drift/reset | `src/car/Car.ts` |
| Procedural audio | `src/audio/GameAudio.ts` |
| Camera | `src/camera/ThirdPersonCamera.ts` |
| Tests | `tests/game.spec.ts`, `tests/unit/*.test.ts` |

## Typical extension recipes

- **Add a road / district:** define the straight/arc in `Layout.ts`, append rendering + surface + clearance logic in `Track.ts`, add lamps in `BreakableLamps.collectSites`, NPC routes in `NPCs.collectRoutes`, blocks/landmarks in `CityBuildings`, and update the minimap (it reads Layout constants directly).
- **Add an NPC type:** add to `NPC_TYPES`, implement its outfit/body parts in `buildNpcGeometry` (outfit parts are white/tinted, fixed accessories go in body parts), routes pick it up automatically.
- **Add a landmark:** build with `CityKit` inside `CityBuildings` (box/cylinder/cone/prism/plane + `kit.sign`), register collider/reserved boxes so cars collide and trees avoid it.
- **More trees/plants:** tune `TREE_TARGET`, `BUSH_TARGET`, `FLOWER_TARGET` and species weights in `Streetscape.ts`; tree scatter respects `track.pavedClearance` and `reservedBoxes`/`reservedCircles`.
- **Rebinding UI:** `InputManager.bind(action, ...codes)` replaces bindings; persist to `localStorage` if needed.

## Debug API (`window.__game`, DEV only)

- `getState()` — read-only snapshot: car, camera, input, paused, `audioMuted`; world counts (`name`, `bounds {minX,maxX,minZ,maxZ}`, edges, rows/units, treeCount/bushCount/flowerCount/treeSpecies, parkedCarCount, lampCount/brokenLamps, npcCount/npcTypes/uniqueClothingColors/clothingPaletteSize, collider counts, terrain heights, spawn); renderer stats/quality.
- `teleportCar(x, z, { yaw?, speed?, nitro? })`, `resetCar()`, `getColliders()`, `setCamera(orbitOffset?, elevation?, distance?)`, `getCarScreenPosition()`.

## Testing notes

- `npm run test:unit` — `driveMath.test.ts` (5), `carCollision.test.ts` (5, incl. `hitIds`), `surface.test.ts` (grid, crescent, plaza, ring, avenues, pavements). `Track`/`Terrain` run headless in Node when `document` is undefined.
- `npm run test:e2e` — 17 Playwright tests, one worker, Chrome 1440×900. Covers HUD/minimap, free roam, pedals/brakes/nitrous, Space drift, collisions + rectangular city limits, pause/reset/mute, camera suite/pointer lock, stall clamp, resize, Crescent/town square/landmarks, breakable lamps, expanded city tour (NPCs, plants, hospital/school/academy/Riny Park/minimap pixels), river/bridges/ponds/warehouses (arch heights, bridge drive, terrain basins, river-wall collision, screenshots), quality low, WebGL fallback. Console errors/warnings fail tests except the fallback test.
- 35 verification screenshots are generated by E2E into the git-ignored `screenshots/` folder; inspect them after visual changes.

## Known limits / deferred work

- No moving traffic, no NPC–car collision or NPC path avoidance (NPCs walk fixed routes and can pass through each other), no skid marks/smoke/spark particles, no ghost/replay, key rebinding, GLB swap, touch controls or gamepad menus.
- Car collision uses one OBB against static boxes + analytic boundary; river banks use chord-box barriers and pond banks use ring-of-boxes barriers (cannot drive into water normally); bridge railings are box colliders. Grass terrain away from paving follows terrain height while paving stays flat at groundY + 0.13.
- Terrain is flat inside the 486 m pad except for the river and pond basin pads; grass beyond the boundary rolls visually. Town centre retains one circular inner ring boulevard, but the city limits, outer street grid, river and minimap are rectangular/real-city shaped.
- Overlap audit: all building footprints must stay clear of road corridors, river basin/banks and ponds (tolerance 0.05 m). After the 0.9.1 pass the audit reports 0 offenders; keep it at zero when adding blocks/roads (square blocks depth 5.8 m, chapel tower recessed + radius +0.8, warehouse facade gap 3.8 m with slab behind pavement line, hospital drive ends z=23, academy moved to (-43,-112), blocks near drives/ring removed).
- The debug API and screenshots are dev/test surfaces. Build warns about the Three.js chunk (>500 kB) — expected. Audio requires a first key/click gesture.

## Definition of done

1. `npm run build` passes.
2. `npm run test:unit` passes.
3. `npm run test:e2e` passes on a fresh server; screenshots inspected.
4. Console clean; debug API DEV-only; draw calls < 900.
5. Update README/AGENTS/ARCHITECTURE/HANDOVER when behaviour, controls, scripts or APIs change.
