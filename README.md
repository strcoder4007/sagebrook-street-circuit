# Sagebrook Street Circuit

A browser-based third-person street-racing time trial built with **Three.js**, **TypeScript**, and **Vite**. You drive a detailed procedural **Toyota Hilux** around a closed London-style circuit lined with packed terraced townhouses. Nitrous, arcade-simulation handling, strict on-road confinement, a chase camera, and a compact racing HUD are included. Everything is generated in code — no external models, textures, fonts, or APIs.

## Features

- **Detailed procedural Toyota Hilux double cab** — sculpted body shell, dark greenhouse with A/B/C pillars, roof rails and crossbars, mirrors, wipers, chrome grille frame with three-oval badge, LED headlights/DRLs/fog lamps, skid plate, bumper, door seams and handles, side steps, fender flares, mud flaps, open cargo bed with sports bar and LED light bar, tailgate lettering, plates (`SB22 HLX`), bed-mounted nitrous bottle, tinted lights, brake/reverse lamp logic, 6-spoke alloys with all-terrain tread blocks, brake discs, calipers, six lug nuts per wheel, and twin nitrous exhaust flames.
- **Driving model** — tapering engine acceleration, progressive service brakes, automatic reverse when holding brake at rest, gentle coasting, speed-sensitive steering, handbrake, body pitch/roll, rotating/steering wheels. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Nitrous** — hold `Shift` for extra thrust and a higher speed ceiling; drains the tank, adds an FOV kick, body shake, exhaust flames, and HUD warning states. Recharges after releasing Shift.
- **Strict road confinement** — all four corners of the car are tested against the track and clamped inside the asphalt every physics step. Scraping an edge slows the car; it cannot leave the road.
- **London street world** — closed 518 m circuit, 8 terrace rows with 44 attached three-storey townhouses, 14 sash-window/panel-door texture variants, slate roofs, chimney stacks, pavements, kerbs, double yellow lines, start/finish chequered line and gantry, 26 cast-iron lamp posts, and 16 low-poly plane trees.
- **Chase camera** — damped follow, speed/nitrous FOV, look-ahead that shortens as you zoom in, mouse orbit with automatic recentring while driving, click-to-capture pointer lock, zoom limits, and obstacle/terrain avoidance.
- **Time trial HUD** — lap counter, live lap timer, best lap, speedometer, gear, nitrous gauge, controls. Lap timing arms on the first forward crossing of the start line and only counts complete forward laps.
- **Engine quality** — fixed 60 Hz simulation with render interpolation, delta clamp after tab suspension, resize handling, shared GPU resources, explicit disposal, seeded/deterministic world content.

## Quick start

Requires Node.js 24 recommended (Vite 8 itself needs 20.19+ or 22.12+; the unit tests use Node's native TypeScript stripping, available unflagged from Node 22.18+).

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on `127.0.0.1:5173` |
| `npm run build` | Type-check and produce a production bundle in `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:unit` | Node unit tests (lap tracker) |
| `npm run test:e2e` | Playwright browser tests (starts/reuses Vite, uses installed Google Chrome) |
| `npm test` | Unit + browser suites |

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake; hold at standstill to reverse |
| `A` `D` / `←` `→` | Steer left / right |
| `Shift` | Nitrous boost (hold) |
| `Space` | Handbrake |
| Click canvas, then move mouse | Capture pointer and orbit the camera (`Esc` releases) |
| Click-drag | Orbit camera without pointer lock |
| Mouse wheel | Zoom (5 m – 14 m) |

While driving, a manual camera orbit recentres behind the car after two seconds without mouse movement. While stationary it stays where you put it, so you can inspect the Hilux from any angle.

## Project layout

```text
src/
├── main.ts                  Entry point; mounts Game and window.__game
├── config.ts                Every handling, camera, track and loop tuning value
├── style.css                Racing HUD and responsive layout
├── core/
│   ├── Game.ts              Composition root, fixed/render orchestration, debug API
│   ├── GameLoop.ts          rAF, fixed timestep, delta clamp, FPS
│   ├── Renderer.ts          WebGL renderer, ACES tone mapping, PCF shadows, resize
│   └── SceneManager.ts      Scene root
├── car/
│   ├── Car.ts               Vehicle simulation, nitrous tank, road confinement, interpolation
│   ├── CarController.ts     Named input actions → CarControls
│   └── CarModel.ts          Procedural Toyota Hilux, wheels, lights, flames, pose/lean
├── camera/
│   └── ThirdPersonCamera.ts Chase camera with orbit, zoom, FOV, collision avoidance
├── world/
│   ├── World.ts             Composes terrain, track, terraces, streetscape, colliders
│   ├── Track.ts             Spline circuit, asphalt/pavement meshes, closest-point + corner clamp
│   ├── Terrain.ts           Low-poly height-field mesh + analytic ground height
│   ├── Environment.ts       Sky shader, fog, sun, hemisphere light, follow shadow rig
│   ├── Townhouse.ts         Shared townhouse kit + packed terrace rows
│   └── Streetscape.ts       Lamp posts, plane trees, start/finish gantry
├── race/
│   └── LapTracker.ts        Start-line arming, lap timing, best-lap tracking
├── input/
│   └── InputManager.ts      Keyboard/mouse actions, pointer lock, drag fallback, blur reset
├── physics/
│   └── CollisionWorld.ts    CollisionQuery interface + OBB ray tests for camera obstacles
├── ui/
│   └── HUD.ts               Speed, gear, nitrous, lap timing, controls, FPS
└── utils/
    └── MathUtils.ts         clamp, lerp, damp, smoothstep, angle helpers
```

## Documentation

- **[AGENTS.md](AGENTS.md)** — read-first instructions for the next coding agent: invariants, commands, extension map, testing expectations.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — data flow, vehicle equations, road-confinement algorithm, camera, world and rendering details.
- **[docs/HANDOVER.md](docs/HANDOVER.md)** — project status, verification evidence, limitations, deployment, recommended next steps.

## Verification

- `npm run test:unit`: **3/3 passed** — lap arming, lap completion/best time, reverse-over-line anti-cheat.
- `npm run test:e2e`: **8/8 passed** in installed Google Chrome with no browser console errors or warnings — clean load, smooth acceleration/taper/coast, braking + reverse, nitrous boost/drain/recharge, corner confinement against missed bends and deliberate kerb scrapes, camera jitter/follow/orbit/clamps/zoom/recentre/obstruction/pointer lock, stall clamping, HUD and resizing.
- `npm run build`: passes; Vite reports only the advisory chunk-size warning for the Three.js bundle.
- 14 verification screenshots live in [`screenshots/`](screenshots/).

## Notes

- This is a fan-made prototype and is not affiliated with or endorsed by Toyota. "Toyota Hilux" is used as a nominative description of the vehicle depicted.
- No runtime network access is used. Fonts are system fonts; every mesh and texture is procedural.
