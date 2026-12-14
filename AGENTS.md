# AGENTS.md — Read First

This repository is **Riny Land**, a browser-based third-person open-world driving game. A procedural **Toyota Hilux** roams freely around a **12-street orthogonal town grid** of London-style terraces, trees, parked cars and a stone map boundary. There is no racing, no laps, no rivals and no countdown. Three.js + TypeScript + Vite; no runtime assets or network APIs.

Read this file first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HANDOVER.md](docs/HANDOVER.md).

## Commands

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:5173
npm run build        # tsc --noEmit + vite build
npm run typecheck
npm run test:unit    # Node test runner on tests/unit/*.test.ts (12 tests)
npm run test:e2e     # Playwright, installed Chrome channel (13 tests)
npm test             # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.ts`).

## Controls

`W/↑` throttle, `S/↓` brake/reverse, `A/D` or `←/→` steer, `Shift` nitrous (only with throttle), `Space` drift above 6 m/s (handbrake below), `B` hold look-back, `P` pause, `R` reset to spawn, `M` mute. Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous. Mouse click captures pointer lock, drag orbits, wheel zooms 5–14 m.

## Invariants — do not break

1. **Grid streets, not a spline oval.** `src/world/Track.ts` is built from 12 axis-aligned `StreetEdge`s between `STREET_CORNERS`; every street stays horizontal or vertical, total 710 m. Rows, lamps, parked cars and the gateway rely on `track.edges` / `track.frameAt` / `track.sidewalkYForEdge()`.
2. **Free roam inside the map boundary.** The car is not confined to asphalt. `Track.surfaceInfoAt(x, z, out)` returns `road | pavement | grass` and the ride height; `Car` damps `position.y` to it and adds `offRoadDrag` on grass. The circular boundary at `CONFIG.world.boundaryRadius` (118 m) is enforced analytically by `resolveCarCollisions`; the visible stone wall stands just outside it. Never re-add road clamping.
3. **Simulation is fixed-step at 60 Hz; rendering is interpolated.** `Game.fixedUpdate` handles keys (mute/reset/pause), controller, `Car.fixedUpdate` and crash audio. `Game.renderFrame` consumes mouse/wheel, interpolates the car (`syncModel(alpha, frameDt)`), updates camera/audio/renderer/HUD. Never put physics in `renderFrame`.
4. **Car visuals interpolate in `syncModel`.** `Car` stores `previousVisual` / `currentVisual` snapshots; `syncModel` lerps them and calls `CarModel.applyState(state, frameDt)`. Position/yaw interpolation uses previous/current fixed states.
5. **Smooth pedals, throttle-gated nitrous, brake priority.** Keyboard/gamepad axes go through `car.throttleAmount` / `car.brakeAmount` ramps (`driveMath.pedalStep`). When both pedals are down, brake wins. Nitrous requires throttle > 0.05, brake ≤ 0.01, forward-ish motion and a non-empty tank.
6. **Drift uses a world velocity vector.** `Car.velocityX/velocityZ` are separate from heading. Each step yaw rotates, momentum is re-projected onto the new forward/right axes, and lateral speed decays at `lateralGrip`. Holding Space above `driftMinSpeed` (6 m/s) sets `drifting = true`, lowers grip (`driftLateralGrip`), boosts yaw/steer, and adds mild drag; below 6 m/s Space is a handbrake. `speed` is signed longitudinal speed.
7. **Collisions are pure and realistic.** `src/physics/carCollision.ts` resolves the car OBB against static box colliders (terraces, trees, lamps, furniture, parked cars, gateway posts) and the circular boundary using SAT minimum translation, restitution, tangential friction and a yaw kick depending on impact speed and lever arm. Flat face-on hits do not spin; oblique/off-centre hits do. Keep this logic Three.js/DOM-free and unit-tested.
8. **Controls are decoupled.** `CarController` merges named keyboard actions and optional standard-mapping gamepad into `CarControls { throttle, brake, steer, drift, nitrous }`. `Car` never imports InputManager; camera depends on `CollisionQuery`, never `World`.
9. **Tuning lives in `src/config.ts`.** Handling, pedal times, grip, drift, nitrous, collisions, camera and world values. Track/terrace geometry constants live in `Track.ts` / `World.ts`.
10. **Static geometry must stay merged.** `World` merges all terraces with `mergeStaticGroup(terraces)`; `Streetscape` merges lamps/trees/furniture/parked cars/gantry/sign/boundary wall; `CarModel` merges the static body. Add static props before the merge call with kit-owned geometry/material. Budget: draw calls < 900 (currently ~310).
11. **Explicit disposal.** Every system allocating geometries, materials, textures or audio contexts has `dispose()`. `mergeStaticGroup` returns new merged geometries owned by the caller.
12. **No runtime external assets or network calls.** Canvas textures, Web Audio oscillators/noise buffers and all meshes are procedural. AudioContext is created only on the first key/pointer gesture.
13. **No racing elements.** No countdown, laps, timers, sectors, finish overlay, best-lap storage, rivals or position ranking. `Game` is free roam only. `R` resets the car to the gateway spawn, not a race.
14. **Debug API is dev-only.** `main.ts` attaches `window.__game` only when `import.meta.env.DEV`. Keep debug helpers out of production logic.
15. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e`. Unit tests import `.ts` specs directly; files used by Node tests (`driveMath.ts`, `Track.ts`, `Terrain.ts`, `config.ts`, `MathUtils.ts`, `carCollision.ts`, `CollisionWorld.ts`) must keep explicit `.ts` extensions on local imports.

## Coordinate and world conventions

- Car local **+Z forward**, **+X left**, **+Y up**. Forward = `(sin yaw, cos yaw)`, right = `(-cos yaw, sin yaw)`. Positive yaw turns left.
- Track `lateral`: metres along the right vector `(-tangentZ, tangentX)`; positive = right side of travel. `frameAt(progress, lateral, out)` returns world x/z, tangent, yaw.
- Spawn: `CONFIG.car.spawnX/Z/Yaw = (-10, 53.4, π/2)` on the south street facing east, just before the RINY LAND gateway at `START_LINE (0, 55)`.
- Physical streets (12): south 140 m, east jog `30/35/50/45/45`, north 160 m, west jog `45/45/50/35/30`; total 710 m. Terrain pad radius 126 m flat at `baseTerrainHeight(0,0)`; boundary radius 118 m; stone wall at 118.35 m. Road top = `groundY + 0.08`; pavements = `groundY + 0.16` (+ per-edge sub-centimetre lift to avoid z-fighting).
- Terrace row packing: `ROW_OFFSET = halfWidth + kerbWidth + sidewalkWidth + terraceSetback + depth/2 = 12.86 m`. At each junction the inside-of-turn side uses `INNER_CORNER_CLEARANCE` and outside uses `OUTER_CORNER_CLEARANCE`; units per row = `floor(available / 5.2)`. Current: 22 rows, 148 units, 104 trees, 7 parked cars.
- HUD shows only minimal counters top-right (FPS, heading, position, surface) and a bottom-right speedometer (SVG arc gauge, km/h, gear, nitrous bar, DRIFT tag). No world name, no controls legend, no race timers. Pause overlay is just `PAUSED`.

## Where to change what

| Goal | Files |
| --- | --- |
| Handling, pedals, grip, drift, nitrous, collisions, camera, world tuning | `src/config.ts` |
| Longitudinal/steering math + tests | `src/car/driveMath.ts`, `tests/unit/driveMath.test.ts` |
| Drift, surface ride height, collision integration, reset | `src/car/Car.ts` |
| Collision solver + tests | `src/physics/carCollision.ts`, `tests/unit/carCollision.test.ts` |
| Keyboard/gamepad mapping | `src/input/InputManager.ts`, `src/car/CarController.ts` |
| Hilux geometry/details/paint/wheel/flame animation | `src/car/CarModel.ts` |
| Free-roam orchestration, pause/reset, debug API | `src/core/Game.ts` |
| HUD counters + speedometer | `src/ui/HUD.ts`, `src/style.css` |
| Procedural sound (engine/tyres/nitrous/off-road/crash) | `src/audio/GameAudio.ts` |
| Camera follow/look-back/zoom/shake/obstruction | `src/camera/ThirdPersonCamera.ts` |
| Grid streets, road/pavement meshes, markings, surface queries | `src/world/Track.ts`, `tests/unit/surface.test.ts` |
| Townhouse style, façade kit, row footprint | `src/world/Townhouse.ts` |
| Row layout / corner clearances / vehicle collider list | `src/world/World.ts` |
| Lamps, trees, props, parked cars, RINY LAND gateway + welcome board, boundary wall, colliders | `src/world/Streetscape.ts` |
| Fog, sky, lighting, env map, shadow reach | `src/config.ts`, `src/world/Environment.ts`, `src/core/SceneManager.ts`, `src/core/Renderer.ts` |
| Static merging | `src/utils/StaticMerge.ts` |
| Tests | `tests/game.spec.ts`, `tests/unit/*.test.ts` |

## Typical extension recipes

- **Change track shape:** edit `STREET_CORNERS` keeping only horizontal/vertical edges; rows, lamps, parked cars and surface queries adapt. Update `tests/unit/surface.test.ts` if total length changes. No manual sidewalk/road mesh edits needed.
- **Add props/obstacles:** add geometry to `Streetscape` before `mergeStaticGroup` and register a collider with `addCollider(...)` (or push to `vehicleColliders`). Keep kit-owned geometry/material so `dispose()` works. Watch draw calls (<900).
- **Tune drift/collisions:** edit `CONFIG.car.drift*` / `collision*` and extend unit tests in `carCollision.test.ts` / E2E drift & collision specs.
- **More houses/trees:** rows fill every edge automatically; tune `TREE_TARGET`/attempts in `Streetscape.buildTrees`. Keep trees off roads (`distanceToCenterline`) and rows (`insideRow`).
- **Skid marks/smoke/sparks:** derive from `car.lateralSpeed`, `car.drifting`, `car.impact` and `car.collisionImpact`; add a pooled FX class wired in `Game.renderFrame`.
- **Rebinding UI:** `InputManager.bind(action, ...codes)` replaces bindings; persist to `localStorage` if needed.

## Debug API (`window.__game`, DEV only)

- `getState()` — read-only snapshot: car pose/velocity/slip/pedals/surface/drifting/impact/collision count/nitro; camera rig; input; paused; `audioMuted`; world counts (`name`, `boundaryRadius`, `wallRadius`, edge/row/unit/tree/parkedCar/collider counts, terrain heights, spawn); renderer stats/quality.
- `teleportCar(x, z, { yaw?, speed?, nitro? })` — places the car anywhere; x east, z south; yaw 0 faces +Z (south), π/2 faces +X (east). Resets dynamics and snaps camera.
- `resetCar()` — same as pressing `R` (returns to gateway spawn).
- `getColliders()` — copies of all static car-obstacle boxes (terrace rows, trees, lamps, furniture, parked cars, gateway posts, welcome board).
- `setCamera(orbitOffset?, elevation?, distance?)` — debug camera placement and snap.
- `getCarScreenPosition()` — projected car position and visibility.

## Testing notes

- `npm run test:unit` runs `node --test tests/unit/*.test.ts`: `driveMath.test.ts` (engine curve 0–100 >10 s, ~40 m braking distance, pedal ramps, steering authority, nitrous/coast/reverse), `carCollision.test.ts` (push-out, square vs oblique yaw kick, speed scaling, circular boundary containment), `surface.test.ts` (12-edge orthogonal grid, road/pavement/grass classification and heights). `Track`/`Terrain` render no canvas textures when `document` is undefined, so they run headless in Node.
- `npm run test:e2e` uses one worker, Chrome channel, 1440×900. `openGame()` waits 500 ms; tests place the car with `teleportCar(x, z, options)`. E2E covers HUD/world load, free roam onto grass, pedals/braking/nitrous, Space drift vs low-speed handbrake, square/oblique collisions + boundary, pause/reset/mute, camera orbit/look-back/zoom/recentre/obstruction/pointer lock, stall clamp, resize, `?quality=low`, WebGL fallback. Any console `error`/`warning` fails a test except the dedicated WebGL-fallback test.
- Verification screenshots live in `screenshots/` (generated by E2E) and are tracked intentionally. Remove stale debug images before committing.

## Known limits / deferred work

- No ghost car, no full key-rebinding UI, no GLB model replacement, no skid marks/smoke/spark particles, no movable/dynamic traffic cars (parked cars are static obstacles), no touch controls, no gamepad menu navigation.
- Car collisions use the car as one OBB against static OBBs + circular boundary; no wheel-level suspension or damage model. Street props/trees register simple boxes; the boundary is analytic.
- Terrain is flat inside the town pad (all playable area); only the visible outskirts beyond the boundary roll.
- The debug API and screenshots are dev/test surfaces. Build warns about the Three.js chunk (>500 kB) — expected. Audio requires a user gesture (first key/click unlocks).

## Definition of done for future changes

1. `npm run build` passes.
2. `npm run test:unit` passes (extend for new pure logic).
3. `npm run test:e2e` passes on a fresh server (extend for new UI/gameplay).
4. Browser console clean; debug API gated to DEV; draw calls stay under budget (<900).
5. Fresh screenshots inspected; update README/AGENTS/ARCHITECTURE/HANDOVER when behaviour, controls, scripts or APIs change.
