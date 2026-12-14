# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | Third-person Hilux time trial, “Sagebrook Street Circuit” |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, no runtime dependencies beyond Three.js |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (public, `main`) |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — 3/3 passed |
| Browser tests | `npm run test:e2e` — 8/8 passed in Google Chrome via Playwright; no console errors/warnings |
| Verification images | 14 PNGs in `screenshots/` |

## What changed from the previous RPG pass

The earlier prototype was a third-person on-foot RPG with a village and (from a parallel session) extra houses, roads, trees and countryside details. This revision intentionally pivots the playable experience:

- Removed: procedural humanoid, player movement/jump/sprint, RPG HUD, old country road layout, scattered village houses and extra village dressing modules.
- Added: procedural Hilux model, vehicle physics, nitrous system, closed 518 m street circuit, strict four-corner road confinement, terraced London-style townhouse rows (44 units in 8 rows), pavement/kerb/double-yellow markings, start gantry, lamps/trees, time-trial HUD and `LapTracker`.
- Kept/reused: fixed-timestep `GameLoop`, `Renderer`, `SceneManager`, `Environment` sky/fog/sun/shadow rig, `Terrain` height field, `InputManager` (bindings changed), `MathUtils`, debug API pattern, Vite/TypeScript/Playwright setup.
- Added handover material: `AGENTS.md`, `docs/ARCHITECTURE.md`, this file, refreshed `README.md`.

## First 15 minutes for a new owner

1. Clone the repo and run `npm install`, `npm run dev`. Open http://127.0.0.1:5173.
2. Read [AGENTS.md](../AGENTS.md) (invariants + change map) and skim [docs/ARCHITECTURE.md](ARCHITECTURE.md).
3. Drive one lap with `W`, `A/D`, `Shift`, wheel zoom, and click-drag camera orbit. Inspect the car by orbiting while stationary.
4. Run `npm run build`, `npm run test:unit`, `npm run test:e2e`.
5. Open `src/config.ts` and `src/car/Car.ts` first for handling changes; `src/world/World.ts` + `Track.ts` for layout changes.

## Verification highlights

- **Load**: no browser errors/warnings; 8 rows / 44 units / 8 colliders; initial 1440×900 canvas; chase camera begins directly behind the Hilux looking 2.2 m ahead; HUD values initialised.
- **Longitudinal feel**: launch samples show acceleration tapering from ~8.4 m/s² to <4.2 m/s² at 35+ m/s; coasting decelerates gently; service braking averages ~20 m/s² in a smooth window, stops near zero before reverse engages, then gear `R` and reverse lights show.
- **Nitrous**: speed climbs past the natural 43 m/s ceiling to >44 m/s while boosting, tank drains, FOV rises above 63°, HUD shows `Boosting`/active styling, flames render; tank recharges after release; empty tank cannot boost.
- **Road confinement**: missed-corner at 30 m/s and deliberate hard-right scrape both keep `cornerLateralMax ≤ 5.704 m` against the 5.7 m limit for every sample, trigger edge contact, and never produce invalid positions.
- **Camera**: stationary rig range <0.002 m; yaw follows the car through a left turn while remaining behind; stationary pivot matches look-ahead target; click-drag and pointer-lock orbits work; pitch clamps at 0.07 / 1.05 rad; wheel zoom reaches 14 m and 5 m without leaving terrain clearance; boom pulls in outside the south-outer terrace collider and recovers; manual orbit recentres while driving.
- **Stall clamp**: a 0.9 s main-thread block moves the car only a bounded catch-up amount (<0.75 m) and controls remain responsive.
- **Responsive layout**: 1440×900 → 960×600 → 780×1000 → restored; camera aspect, canvas bounds, car framing and non-overlapping HUD panels verified.

See `tests/game.spec.ts` and `tests/unit/lapTracker.test.ts` for exact assertions.

## Deployment

The game is a static single-page app after build:

```bash
npm ci
npm run build
# deploy dist/ to any static host (GitHub Pages, Netlify, Cloudflare Pages, S3, ...)
```

`vite.config` is intentionally absent; defaults work. `index.html` references `/src/main.ts` in dev, Vite rewrites hashed assets in `dist/`. There is no backend, auth, analytics, env var or runtime network request. Vite's default `base: '/'` is fine for root domains; set `base` in a new `vite.config.ts` if hosting under a sub-path such as GitHub Pages project pages.

## Tuning cheat sheet (`src/config.ts`)

| Want to change | Value(s) |
| --- | --- |
| Natural top speed | `car.maxSpeed` (m/s), `engineAcceleration` |
| Launch punch | `car.engineAcceleration` |
| Braking distance / bite | `car.brakeDeceleration`, `handbrakeDeceleration` |
| Coasting drag | `car.coastDeceleration`, `car.coastDrag` |
| Steering agility / stability | `car.maxSteerAngle`, `lateralAccelLimit`, `steerSharpness`, `wheelbase` |
| Nitrous | `nitroAcceleration`, `nitroMaxSpeed`, `nitroDrainPerSecond`, `nitroRegenPerSecond`, `nitroRegenDelay` |
| Edge scrub | `edgeScrubScale`, `edgeScrubMin`, `edgeScrubMax` |
| Road width / pavements | `track.halfWidth` (also affects `ROW_OFFSET` and placement), `sidewalkWidth`, `kerbWidth` |
| Car start position | `car.startOffset`, `car.startLateral` |
| Camera framing/FOV | `camera.fov`, `lookAhead`, `targetHeight`, `initialDistance`, `minDistance`, `maxDistance`, `initialElevation` |
| Camera responsiveness | `followSharpness`, `yawFollowSharpness`, `zoomSharpness`, `manualLookHold`, `recenterSharpness` |
| Town size / hills | `world.townPadRadius`, `townPadBlend`, `fogNear`, `fogFar` |
| Simulation | `loop.fixedDelta`, `maxFrameTime`, `maxSubSteps` |

When changing `track.halfWidth`, terrain pad or terrace dimensions, re-check row spans in `World.ROW_LAYOUT` and the test constants (`ROAD_HALF_WIDTH = 5.8`, `EDGE_MARGIN = 0.1`, `PIVOT_LOOK_AHEAD = 2.2` in `tests/game.spec.ts`). Better: export/read them from config in tests if you expect to tune frequently.

## Known limitations

- **Vehicle model**: detailed and recognisable but still a stylised procedural low-poly pickup. Not CAD-accurate, no interior beyond tinted glass, no door/steering wheel animation, fixed orange paint. The chrome emblem approximates the Toyota oval motif.
- **Driving**: scalar-speed bicycle model, no tyre slip/drift simulation, no damage, no gears with shift logic (gear is a ratio-based display), no engine/tyre audio, no terrain/banking. Guardrail-like edge confinement is intentional.
- **World**: town is flat and finite; houses are visual + camera obstacles, not enterable; no pedestrians, traffic, police, opponents, minimap, checkpoints, ghosts, weather or night.
- **Controls**: keyboard + mouse only; no gamepad or touch controls. Pointer lock depends on browser support; drag fallback always works.
- **Lap logic**: time trial only; lap completion requires −0.8 loop progress, and debug teleports reset the lap session. No persistence of best times across reloads.
- **Testing**: browser suite targets installed Google Chrome on macOS (headless) through Playwright. It has not been run on Firefox, Safari, Linux/Windows or mobile devices. Rendering assumptions: WebGL2.
- **Bundle**: single Three.js chunk ~630 kB minified (~163 kB gzip); Vite prints an advisory >500 kB warning.
- **Debug API**: `window.__game` is always attached, including production builds. It is read-mostly plus teleport helpers; strip it in `main.ts` if shipping a competitive build.

## Recommended next steps

1. **Audio** — procedural Web Audio engine (RPM from speed/gear), nitrous hiss, tyre/kerb scrub, lap chime; unlock on first key press.
2. **Race structure** — 3-lap countdown/start state, checkpoint/sector timing, best-time persistence (`localStorage`), restart button and results panel.
3. **Opponents / ghost** — a rival using the same `CarModel` and track-based AI; a best-lap ghost recorded from interpolated poses.
4. **World polish** — zebra crossings, traffic lights, red phone boxes/post boxes, a small park bandstand, corner-specific terraces, varied shopfronts.
5. **Handling depth** — optional traction circle/drift, gear shift torque curves, brake bias, visual steering wheel/driver.
6. **Input/platform** — gamepad API, touch steering/throttle, remapping screen, settings menu, pause on blur.
7. **Asset pipeline** — GLB Hilux with named wheel nodes implementing the existing `applyState` interface; optional environment map for paint reflections.
8. **CI** — GitHub Actions running `npm run build`, `npm run test:unit`, and Playwright with bundled Chromium on Linux (update `playwright.config.js` channel accordingly).

## Assets, licensing and attribution

- All geometry and canvas textures are generated at runtime from code in this repository.
- Fonts: system font stacks only (`Iowan Old Style`, `Avenir Next`, `SF Mono`/Menlo fallbacks, Georgia/Arial in canvas textures); no font files are bundled.
- Toyota Hilux is a trademark of Toyota Motor Corporation. This is an unaffiliated fan-made prototype using the name only to describe the procedural vehicle.
- No third-party art, audio or model assets are included. Three.js is MIT-licensed; Vite, TypeScript, Playwright and type packages are dev tooling.

## Ownership / credentials

- GitHub repository is owned by `strcoder4007` and was pushed from this machine using the authenticated `gh` CLI. No tokens or secrets are stored in the repository.
- If transferring ownership, use GitHub's repository transfer or add the new owner as a collaborator/admin; no server-side configuration lives outside the repo.
