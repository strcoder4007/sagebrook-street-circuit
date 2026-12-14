# AGENTS.md — Read First

This repository is **Sagebrook Street Circuit**, a browser-based third-person racing time trial. A detailed procedural **Toyota Hilux** is driven on a closed **London-style street circuit** lined with packed terraced houses. Three.js + TypeScript + Vite, no runtime assets or network APIs.

Read this file first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/HANDOVER.md](docs/HANDOVER.md).

## Commands

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:5173
npm run build        # tsc --noEmit + vite build
npm run typecheck
npm run test:unit    # Node test runner on tests/unit/*.test.ts
npm run test:e2e     # Playwright, installed Chrome channel, starts/reuses Vite on 5173
npm test             # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests need native TS type stripping, 22.18+). E2E needs Google Chrome installed (Playwright config uses `channel: 'chrome'`), not a downloaded Chromium.

## Invariants — do not break

1. **The car never leaves the asphalt.** `Track.constrainVehicle()` tests all four corners (two passes) against the road and clamps the centre inside `halfWidth - edgeMargin`. Do not replace it with a centre-only clamp, centreline projection for the camera, or soft steering assist. `edgeMargin` lives in `CONFIG.track`.
2. **Simulation is fixed-step; rendering is interpolated.** `Game.fixedUpdate` runs at 60 Hz and calls `CarController.update → Car.fixedUpdate → LapTracker.fixedUpdate → InputManager.endFixedStep`. `Game.renderFrame` consumes mouse/wheel, calls `car.syncModel(alpha)`, updates the camera/world/renderer/HUD. Do not move physics into `renderFrame` or interpolate by guessing.
3. **Controls are decoupled.** `CarController` converts named InputManager actions to `CarControls`; `Car` never imports InputManager. Camera is passed `CollisionQuery`, never `World`.
4. **Visuals consume state.** `Car.fixedUpdate` writes `CarVisualState` into `CarModel.applyState(state, dt)`. `Player*` RPG modules were removed; do not reintroduce them.
5. **Tuning lives in `src/config.ts`.** Avoid magic handling/camera numbers elsewhere. Track/terrace layout constants live in `Track.ts` and `World.ts` (`ROW_OFFSET` derives from config).
6. **Explicit disposal.** Every system that allocates geometries, materials or textures has `dispose()`. Call it through `Game.dispose()` and keep shared kits (`TownhouseKit`, `CarModel` caches) consistent.
7. **No runtime external assets or network calls.** All models/textures are procedural. `CanvasTexture` is generated at startup.
8. **Tests are the definition of done.** Run `npm run build`, `npm run test:unit`, `npm run test:e2e` before claiming completion. Add tests when you add behaviour.

## Coordinate conventions

- Car local **+Z is forward**, **+X is the car's left**, **+Y is up**. `rotation.y = yaw`; positive yaw turns toward +X (left). Forward = `(sin yaw, 0, cos yaw)`, left = `(cos yaw, 0, -sin yaw)`.
- Track is a clockwise Catmull-Rom loop; progress `0` is the start/finish line at `(0, 58)` heading roughly east (`+X`). `lateral` is metres along the right vector `(-tangentZ, tangentX)`; positive lateral is the right side of travel.
- Car start: `progress = (1 - startOffset / trackLength) % 1`, `lateral = -1.6` (left lane, 6.5 m before the line).
- World is flat inside a circular town pad (radius 112 m, centre height `baseTerrainHeight(0,0)`); road surface is `groundY + 0.08`, pavements `groundY + 0.16`. Rolling hills exist only outside the town pad for skyline depth.

## Where to change what

| Goal | Files / entry points |
| --- | --- |
| Handling, top speed, nitro, braking, steering, camera, edge margin | `src/config.ts` ([`car`](src/config.ts), [`camera`](src/config.ts), [`track`](src/config.ts)) then `Car.fixedUpdate` / `ThirdPersonCamera.update` |
| Nitrous feel/HUD/visuals | `Car.fixedUpdate` (tank + thrust), `CarModel.applyState` (flames/shake/brake lights), `HUD.ts` + `style.css` |
| Car appearance/details | `src/car/CarModel.ts`, `HILUX` proportions; keep the `applyState` seam and add dispose entries for any new geometry/material/texture |
| Track shape | `TRACK_POINTS` in `src/world/Track.ts`; then re-check `ROW_LAYOUT` straight coordinates in `World.ts`, `Streetscape` tree/lamp placement, start-line gantry and tests that use `roadProgressAt(x,z)` |
| Road/sidewalk/kerb/markings | `Track.buildSurfaceMeshes` / `buildStartLine` |
| Townhouse style, palette, facade rhythm | `TOWNHOUSE_PALETTES`, `TownhouseKit`, `TerraceRow.buildUnit` in `src/world/Townhouse.ts` |
| Row count, positions, styles, variation | `ROW_LAYOUT` in `src/world/World.ts` (`ROW_OFFSET` keeps rows on the pavement edge) |
| Lamps, trees, gantry/banner | `src/world/Streetscape.ts` |
| Sky, fog, lighting, shadows | `src/world/Environment.ts`, fog/lift constants in `config.ts` |
| HUD/DOM/responsive layout | `src/ui/HUD.ts`, `src/style.css`, `index.html` |
| Input bindings / new actions | `DEFAULT_BINDINGS` in `src/input/InputManager.ts`, then read via `input.isDown('yourAction')` in a controller or Game |
| Tests / debug API | `tests/game.spec.ts`, `tests/unit/lapTracker.test.ts`, `Game.createDebugApi` / `getDebugState` |

## Typical extension recipes

- **Add an opponent or traffic car:** reuse `CarModel`; keep AI state in a new `TrafficCar`/`Rival` class that produces the same `CarVisualState`. Use `Track.closestPoint`/`constrainVehicle` for lane logic. Do not add AI into `Car`.
- **Replace the procedural Hilux with a GLB:** load with `GLTFLoader`, normalise scale so 1 unit = 1 m and forward = +Z, expose wheel nodes, and implement the same `applyState(state, dt)` interface (or wrap it in a view class). Keep `CarModel` constants `HILUX` for physics.
- **Add checkpoints or a minimap:** `Car.trackProgress` is the authoritative loop progress; `LapTracker` is pure and easy to extend. A minimap can sample `Track.centerline` (make it public/read-only) and draw on a Canvas HUD.
- **Add curbs/barriers/props:** use `CollisionWorld.addBox` OBBs for camera-blocking objects. Remember the car is confined by `Track`, not by boxes, so props must stay outside the asphalt (or implement a new `CollisionQuery`/vehicle collision path and update tests).
- **Change the track:** update `TRACK_POINTS`, confirm `trackLength`, straight row spans and corner radii; tests assert `trackLength > 450`, 8 rows, 44 units, and use `roadProgressAt(x,z)` for placements. Avoid starting the car inside a wall.
- **Physics engine:** implement `CollisionQuery` for camera rays/height; for vehicle road limits, keep `Track.constrainVehicle` or provide an equivalent constraint in `Car.fixedUpdate`.

## Debug API (`window.__game`)

- `getState()` — read-only snapshot: car pose/speed/steer/accel/nitro/progress/lateral/corner max, camera rig, input flags, race timer, world counts/colliders, renderer stats/FPS.
- `teleportCar(progress, { lateral?, speed?, yawOffset?, nitro? })` — test/dev placement; resets car dynamics and lap tracker; snaps camera.
- `roadProgressAt(x, z)` — closest normalized progress for test setup.
- `setCamera(orbitOffset?, elevation?, distance?)` — debug placement; `0` behind car, `π` in front; snaps camera.
- `getCarScreenPosition()` — projected car position + visibility.

Keep this API stable or update the tests and this file. Do not add gameplay logic that depends on it.

## Testing notes

- `npm run test:unit` runs `tests/unit/lapTracker.test.ts` with Node's test runner (imports `.ts` directly; no extra dependency).
- `npm run test:e2e` uses `playwright.config.js` (`testMatch: '**/*.spec.ts'`, one worker, Chrome channel, viewport 1440×900). Explicit screenshots go to `screenshots/`.
- Playwright's `page.mouse.wheel(0, deltaY)` sends one wheel event; `InputManager` clamps each event to ±240, so tests send multiple wheel events to reach zoom limits.
- Sampling tests run a `setInterval` inside the page (see `startSampling` in `tests/game.spec.ts`) and press keys concurrently. Timer jitter exists; assert rates over windows ≥ 80–150 ms, not single intervals.
- `screenshots/` is tracked intentionally as verification evidence; `test-results/`, `dist/`, `node_modules/` are ignored.

## Known limits / gotchas

- The model is a stylised low-poly procedural interpretation of a modern Hilux, not CAD-accurate or brand-licensed.
- Flat circuit, no banking or elevation; no opponents, collisions with props, damage, audio, save data, settings menu or touch/mobile controls.
- If no steering input is given at a bend, edge confinement acts like a guardrail and slides the car around the outside; it is not a failure state.
- Manual camera orbit stays where you leave it while stationary and auto-recentres only after `manualLookHold` seconds while `|speed| > recenterMinSpeed`.
- `CollisionWorld` boxes only affect camera-ray avoidance; the vehicle is confined by `Track`, not by OBBs.
- Build warns about the Three.js chunk exceeding 500 kB; that is expected for a single-page Three.js game and not a runtime error.
- `npm run test:e2e` expects Google Chrome at Playwright's `chrome` channel; on CI use `npx playwright install chrome` or change the channel to bundled Chromium and install it.

## Definition of done for future changes

1. `npm run build` passes.
2. `npm run test:unit` passes.
3. `npm run test:e2e` passes (or newly added tests cover the change).
4. Browser console is free of errors/warnings in the load test.
5. Visual changes checked in fresh screenshots; update docs/AGENTS if architecture, controls, scripts or debug API changed.
