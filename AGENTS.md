# AGENTS.md — Read First

This repository is **Sagebrook Street Circuit**, a browser-based third-person street race. A procedural **Toyota Hilux** races three AI rivals over three laps around a **12-street orthogonal grid** of London-style terraces and trees. Three.js + TypeScript + Vite; no runtime assets or network APIs.

Read this file first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HANDOVER.md](docs/HANDOVER.md).

## Commands

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:5173
npm run build        # tsc --noEmit + vite build
npm run typecheck
npm run test:unit    # Node test runner on tests/unit/*.test.ts (13 tests)
npm run test:e2e     # Playwright, installed Chrome channel (13 tests)
npm test             # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.js`).

## Invariants — do not break

1. **Grid streets, not a spline oval.** `src/world/Track.ts` is built from 12 axis-aligned `StreetEdge`s between `STREET_CORNERS`; progress 0 is the start line at (0, 55) heading east. Every street must stay horizontal or vertical. The route is closed by edge 11 (`C11 (-70,55) → C0 (70,55)`) with the start line inside it. Rows, lamps and rival corner braking all rely on `track.edges`, `track.routeCorners` and `track.sidewalkYForEdge()`.
2. **All four car corners stay on the asphalt.** `Track.constrainVehicle()` projects the car centre and all four corners, then shifts the centre along the road right vector for up to three passes. Limit = `halfWidth - edgeMargin` (5.7 m). Do not replace this with a centre-only clamp. Kerb contact must keep the gentle scrub + bounce + yaw-nudge behaviour from `Car.fixedUpdate`.
3. **Simulation is fixed-step at 60 Hz; rendering is interpolated.** `Game.fixedUpdate` handles overlays/keys, countdown, controller, car, rivals, lap tracker, race timer and finish. `Game.renderFrame` consumes mouse/wheel, interpolates car and rivals (`syncModel(alpha, frameDt)`), updates camera/audio/renderer/HUD. Never put physics in `renderFrame`.
4. **Car visuals interpolate in `syncModel`.** `Car` stores `previousVisual` / `currentVisual` snapshots (wheel spin, steering, accel, flags, time); `syncModel` lerps them and calls `CarModel.applyState(state, frameDt)`. Position/yaw interpolation uses previous/current fixed states. Do not move wheel/steer/lean updates back into the fixed step only.
5. **Smooth pedals, throttle-gated nitrous, brake priority.** Keyboard/gamepad axes go through `car.throttleAmount` / `car.brakeAmount` ramps (`driveMath.pedalStep`). When both pedals are down, brake wins. Nitrous requires throttle > 0.05, brake <= 0.01, forward-ish motion and a non-empty tank; holding Shift alone does nothing.
6. **Drift uses a world velocity vector.** `Car.velocityX/velocityZ` are separate from heading. Each step the yaw rotates, momentum is re-projected onto the new forward/right axes, longitudinal thrust/brake applies along forward, and lateral speed decays at `lateralGrip` (or `handbrakeLateralGrip` on Space). Keep `speed` as signed longitudinal speed.
7. **Controls are decoupled.** `CarController` merges named keyboard actions and optional standard-mapping gamepad into numeric `CarControls { throttle, brake, steer, handbrake, nitrous }`. `Car` never imports InputManager; camera depends on `CollisionQuery`, never `World`.
8. **Rivals follow Track progress.** `Rival` uses `track.frameAt`, lane offset, `routeCorners` braking and `startOffsetFromLine` lap counts. They are not physical colliders and do not use `Car` physics. Freeze rivals when the player finishes.
9. **Tuning lives in `src/config.ts`.** Handling, pedal times, grip, kerb response, nitrous seconds, race flow, rival setups, camera and world values. Track/terrace geometry constants live in `Track.ts` / `World.ts` (`ROW_OFFSET`, corner clearances derive from config).
10. **Static geometry must stay merged.** `World` merges all terraces with `mergeStaticGroup(terraces)`; `Streetscape` merges lamps/trees/furniture/gantry; `CarModel` merges the static body (wheels and flames stay separate). If you add static props/house parts, add them before the merge call and make sure their geometry/material is owned by the relevant kit so disposal works. Track draw calls via `getState().renderer.calls` (grid scene budget: <900, currently ~550–650).
11. **Explicit disposal.** Every system that allocates geometries, materials, textures or audio contexts has `dispose()`. `mergeStaticGroup` returns new merged geometries — the owning class must dispose them.
12. **No runtime external assets or network calls.** Canvas textures, Web Audio oscillators/noise buffers and all meshes are procedural. AudioContext is only created on the first key/pointer gesture.
13. **Debug API is dev-only.** `main.ts` attaches `window.__game` only when `import.meta.env.DEV`. Keep debug helpers out of production logic.
14. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e`. Unit tests import `.ts` specs directly; files used by Node tests (`driveMath.ts`, `Track.ts`, `Terrain.ts`, `LapTracker.ts`, `config.ts`, `MathUtils.ts`) must keep explicit `.ts` extensions on their local imports.

## Coordinate and world conventions

- Car local **+Z forward**, **+X left**, **+Y up**. Forward = `(sin yaw, cos yaw)`, right = `(-cos yaw, sin yaw)`. Positive yaw turns left.
- Track `lateral`: metres along the right vector `(-tangentZ, tangentX)`; positive = right side of travel. `frameAt(progress, lateral, out)` returns world x/z, tangent, yaw.
- Start grid: `startProgress = 1 - startOffset/trackLength` (6.5 m before line), `startLateral = -1.6`; rivals start further back at staggered lanes.
- Physical streets (12): south 140 m, east jog `30/35/50/45/45`, north 160 m, west jog `45/45/50/35/30`; total 710 m. Terrain pad radius 112 m, flat at `baseTerrainHeight(0,0)`. Road top = `groundY + 0.08`; pavements = `groundY + 0.16` (+ per-edge sub-centimetre lift to avoid corner z-fighting).
- Terrace row packing: `ROW_OFFSET = halfWidth + kerbWidth + sidewalkWidth + terraceSetback + depth/2 = 12.2 m`. At each junction the inside-of-turn side uses `INNER_CORNER_CLEARANCE` (row backs cannot overlap) and the outside uses `OUTER_CORNER_CLEARANCE`; the number of 5.2 m units is `floor(available / 5.2)`. Current: 22 rows, 148 units.
- Race: `CONFIG.race.laps = 3`, countdown 3 s, GO banner 0.9 s. `LapTracker.beginRace(progress)` starts the clock at lights-out; the initial line crossing (6.5 m after GO) does not complete a lap because `lapProgress` is still < 0.8. Rival lap = `floor((distance - startOffsetFromLine) / trackLength)` once the line has been crossed.

## Where to change what

| Goal | Files |
| --- | --- |
| Handling, pedals, brakes, grip, nitrous, kerb response, race/rival/camera/world tuning | `src/config.ts` (`car`, `race`, `camera`, `track`, `world`, `loop`) |
| Longitudinal/steering math + tests | `src/car/driveMath.ts`, `tests/unit/driveMath.test.ts` |
| Drift, kerb bounce, zero crossings, wheel spin, teleport/reset | `src/car/Car.ts` |
| Keyboard/gamepad mapping | `src/input/InputManager.ts` (actions), `src/car/CarController.ts` (axes/deadzones) |
| Hilux geometry/details, paint variants, contact shadow, wheel/flame animation | `src/car/CarModel.ts` (`paintColor` option, `applyState`, `resetPose`) |
| Rival AI speed, braking, lanes, finishing | `src/car/Rival.ts`, `src/config.ts` → `race.rivals`, `Track.routeCorners` |
| Race flow, countdown, pause/restart, finish, best-lap storage, ranking | `src/core/Game.ts` (`fixedUpdate`, `beginRacing`, `finishRace`, `overlayState`, `persistBestIfNeeded`) |
| Lap/sector/finish logic | `src/race/LapTracker.ts`, `tests/unit/lapTracker.test.ts` |
| HUD layout, overlays, sectors, boost vignette, fatal fallback | `src/ui/HUD.ts`, `src/style.css`, `src/main.ts` |
| Procedural sound | `src/audio/GameAudio.ts` |
| Camera follow/look-back/zoom/shake/obstruction | `src/camera/ThirdPersonCamera.ts`, `src/config.ts` → `camera` |
| Grid circuit shape / surface meshes | `src/world/Track.ts` (`STREET_CORNERS`, `buildSurfaceMeshes`, `buildStartLine`) |
| Townhouse style, façade kit, footprint shadow | `src/world/Townhouse.ts` (`TOWNHOUSE_PALETTES`, `TownhouseKit`, `TerraceRow`) |
| Row layout / corner clearances | `src/world/World.ts` (`createTerraceRows`, `ROW_OFFSET`, clearances) |
| Lamps, tree scatter target, street furniture, gantry | `src/world/Streetscape.ts` (`TREE_TARGET`, `buildStreetFurniture`) |
| Fog, sky, lighting, env map, shadow reach | `src/config.ts`, `src/world/Environment.ts`, `src/core/SceneManager.ts`, `src/core/Renderer.ts` |
| Static merging | `src/utils/StaticMerge.ts` |
| Tests/debug helpers | `tests/game.spec.ts`, `tests/unit/*.test.ts`, `Game.createDebugApi` |

## Typical extension recipes

- **Change track shape:** edit `STREET_CORNERS` keeping only horizontal/vertical edges. Rows, lamps and rivals adapt automatically; update `tests/unit/trackConstraint.test.ts` and any test coordinate probes on the south street (`z = 55`). Keep the start line on the south street; `START_LINE` must match the first segment direction. Sidewalk/kerb meshes are generated from `track.edges`, so no manual mesh edits are needed.
- **More houses/trees:** rows fill every edge automatically. Tune `TREE_TARGET`/attempts in `Streetscape.buildTrees`. Keep trees off roads (`distanceToCenterline`) and rows (`insideRow`). More townhouses cost almost no additional draw calls thanks to the global merge, but watch merged vertex counts and triangle count.
- **GLB Hilux:** load with `GLTFLoader`, normalise to metres / forward +Z, expose wheel nodes, implement `applyState(state, dt)` and `resetPose()`. Keep the procedural `CarModel` API and `HILUX` proportions for physics. Paint variants come via `CarModelOptions.paintColor`.
- **Ghost car:** record `(t, x, z, yaw, wheelSpin, steeringAngle)` each fixed step of the best lap; store compressed samples in `localStorage` alongside the best lap; replay with a translucent CarModel or simplified mesh. `LapTracker` already exposes `lastLapTime`/`bestLapTime` and sectors.
- **Rebinding UI:** `InputManager.bind(action, ...codes)` replaces bindings; add a settings overlay that calls it and persists JSON to `localStorage`. Action names: `accelerate, brake, steerLeft, steerRight, nitrous, handbrake, pause, restart, lookBack, mute`.
- **More audio:** extend `GameAudio` (currently 2 engine oscillators + low-pass, shared noise buffer into bandpass/highpass/lowpass layers, oscillator beeps/chimes). Unlock happens on first key/pointer gesture.
- **Skid marks/smoke/sparks:** derive from `car.lateralSpeed`, `car.edgeContact` and `car.kerbImpact` (all already exposed). A pooled `THREE.Points`/instanced quad system added in Game or a new FX class is the intended seam.

## Debug API (`window.__game`, DEV only)

- `getState()` — read-only snapshot: car pose/velocity/lateral slip/pedal amounts/kerb impact/track progress/nitro; camera rig; input; race phase/pause/countdown/timers/laps/sectors/position/best/stored best; rivals; world counts (edges, rows, units, trees, colliders, heights); renderer stats/quality.
- `teleportCar(progress, { lateral?, speed?, yawOffset?, nitro? })` — test setup; resets car + rivals to grid, starts a rolling debug race, snaps camera, keeps stored best.
- `roadProgressAt(x, z)` — closest normalised progress for test setup.
- `setCamera(orbitOffset?, elevation?, distance?)` — debug camera placement and snap (`0` behind, `π` in front).
- `getCarScreenPosition()` — projected car position and visibility.
- `restartRace()` — same as pressing `R` (grid countdown, keeps best lap).
- `armFinalLap()` — dev/test helper: places the car 34 m before the line on the final lap at 20 m/s, lap timer pre-advanced, so the finish/persistence flow can be tested quickly.

## Testing notes

- `npm run test:unit` runs `node --test tests/unit/*.test.ts`: `driveMath.test.ts` (engine curve 0–100 >10 s, ~40 m braking distance, pedal ramps, steering authority, nitrous/coast/reverse), `lapTracker.test.ts` (arming, beginRace, 3-lap finish, sectors, persistence across reset, reverse cheat), `trackConstraint.test.ts` (12-edge orthogonal grid, corner containment, progress round-trip). `Track` renders no canvas texture when `document` is undefined, so it can run headless in Node.
- `npm run test:e2e` uses one worker, Chrome channel, 1440×900. `openGame()` waits 700 ms (race is in countdown); tests that need driving call `setupOnRoad` (debug teleport, phase starts racing) or wait for `race.phase === 'racing'` after the real 3 s countdown. `armFinalLap()` + driving over the line tests finish/save/reload quickly.
- Timer jitter: sample telemetry with in-page `setInterval` (`startSampling`) and assert rates over windows ≥150 ms, never single intervals. Playwright wheel events are clamped to ±240 per event, so tests send multiple wheel events.
- E2E covers the console: any `error` or `warning` fails the test except the dedicated WebGL-fallback test.
- Verification screenshots (17) live in `screenshots/` and are tracked intentionally. Remove stale debug images before committing (`screenshots/dev-*.png`).

## Known limits / deferred work

- No ghost car, no full key-rebinding UI, no GLB model replacement, no skid marks/smoke/spark particles, no car-to-car collision physics, no touch controls, no gamepad menu navigation.
- Rivals follow a kinematic progress model with fixed lane offsets; they do not collide with each other or the player. AI corner speed assumes the 12 grid corners.
- The circuit is flat; townhouses are camera obstacles + visuals, not enterable; street furniture is visual only (no colliders).
- Race ranking while racing compares `Rival.distance` against `Car.distance`; finished rivals are ordered by `finishTime`.
- The debug API, screenshots and local best-lap key (`sagebrook-street-circuit-best-lap-v1`) are dev/test surfaces.
- Build warns about the Three.js chunk (>500 kB) – expected, not a runtime error. E2E expects Chrome installed; for Linux CI switch Playwright to bundled Chromium.
- Audio requires a user gesture (browser autoplay policy); the initial countdown before the first key/click is silent by design.

## Definition of done for future changes

1. `npm run build` passes.
2. `npm run test:unit` passes (extend for new pure logic).
3. `npm run test:e2e` passes on a fresh server (extend for new UI/gameplay).
4. Browser console clean; debug API still gated to DEV; draw calls stay under budget.
5. Fresh screenshots inspected; update README/AGENTS/ARCHITECTURE/HANDOVER when behaviour, controls, scripts or APIs change.
