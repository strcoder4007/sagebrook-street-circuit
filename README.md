# Riny Land

A browser-based third-person **open-world driving game** built with **Three.js**, **TypeScript**, and **Vite**. Roam freely in a detailed procedural **Toyota Hilux** around a **grid of London-style streets** packed with terraced townhouses, plane trees, parked cars and street furniture. Everything is generated in code — no external models, textures, sounds, fonts or APIs.

## Highlights

- **Open-world free roam** — drive on the asphalt, hop the kerb onto paving slabs, cut across grass fields, or squeeze through junction corners. There is no track confinement, no racing, no opponents and no countdown. A circular **stone boundary wall** rings the map and stops the car.
- **Detailed grid town** — twelve horizontal/vertical streets (710 m, twelve 90° junctions) with fixed junction pads, tarmac noise, double yellow lines, broken centre lines, zebra crossings, stop bars, circular cast-iron manholes, granite kerbs, slab-patterned pavements, **22 terrace rows / 148 attached townhouses**, **104 plane trees**, lamp posts, benches, bins, red pillar boxes, bollards, a bus shelter and **7 parked cars**.
- **“RINY LAND” in the world** — a heritage-green gateway arch spans the main street at the start line, a wooden welcome board sits on the north pavement, and the circular stone boundary wall with pillars marks the edge of the map.
- **Detailed Toyota Hilux** — sculpted shell, pillars, roof rails, mirrors, chrome grille, LEDs, bumpers, skid plate, flares, side steps, open bed with sports bar, HILUX tailgate, plates, nitrous bottle, alloys with tread, brakes and exhaust flames.
- **Natural driving feel** — ramped pedals, realistic ~3.0 m/s² engine thrust (0–100 km/h in >10 s), ~9.5 m/s² service brakes (100–0 km/h in ~40 m), brake priority over throttle, throttle-gated nitrous (4.5 s usable, 16 s recharge), speed-sensitive steering, extra drag on grass.
- **Space drift** — holding `Space` above 6 m/s lowers rear grip, boosts yaw/steer authority and turns momentum into a real world-velocity slide with tyre squeal; below 6 m/s `Space` is a handbrake.
- **Realistic collisions** — the car is resolved as an oriented box against houses, trees, lamps, benches, bins, post boxes, bollards, the bus shelter, parked cars, gateway posts and the map boundary using SAT push-out, restitution, friction and a yaw kick that scales with impact speed and angle. Square hits bounce straight back; oblique hits twist the Hilux.
- **Clean minimal HUD** — no world name, no control legend, no race counters. Top-right compact counters (FPS, heading, position, surface); bottom-right speedometer cluster (SVG arc gauge, km/h, gear, nitrous bar, DRIFT tag). The only overlay is a small `PAUSED` card.
- **Audio & feedback** — fully procedural Web Audio: engine tone from speed/throttle, tyre squeal from lateral slip, nitrous whoosh, off-road surface rumble and collision thud. Impacts shake the camera; nitrous adds FOV kick, flame jets and a blue/orange vignette.
- **Performance & quality** — static terraces, props, trees, parked cars, gateway, sign and wall merge into a handful of meshes; the scene renders in roughly **300–350 draw calls**. Append `?quality=low` for pixel ratio 1, no MSAA and a 1024² shadow map. WebGL failure shows a readable fallback card. The `window.__game` test API is DEV-only.

## Quick start

Requires Node.js 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TypeScript type stripping, available from Node 22.18+).

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173` |
| `npm run build` | Type-check and build production bundle in `dist/` |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:unit` | Node tests: drive math, car collisions, grid surfaces (12 tests) |
| `npm run test:e2e` | Playwright browser tests (13 tests, installed Google Chrome) |
| `npm test` | Unit + browser suites |

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake; hold at standstill to reverse |
| `A` `D` / `←` `→` | Steer |
| `Shift` | Nitrous (only with throttle) |
| `Space` | Drift above 6 m/s; handbrake below |
| `B` | Hold to look behind |
| `P` | Pause / resume |
| `R` | Reset car to the Riny Land gateway spawn |
| `M` | Mute / unmute procedural audio |
| Click canvas, then move mouse | Capture pointer and orbit camera (`Esc` releases) |
| Click-drag / mouse wheel | Orbit camera / zoom 5–14 m |
| Gamepad (standard mapping) | Left stick steer, RT throttle, LT brake, A drift, X/B nitrous |

While driving, manual camera orbit recentres behind the car after two seconds without mouse movement. While stationary it stays put for inspecting the Hilux.

## Project layout

```text
src/
├── main.ts                  Entry; quality preset, WebGL fallback, DEV-only debug API
├── config.ts                Handling, drift, collisions, camera, track, world, loop tuning
├── style.css                Minimal HUD, speedometer, boost vignette, pause/fallback cards
├── audio/GameAudio.ts       Procedural Web Audio engine/tyres/nitrous/off-road/crash
├── car/
│   ├── Car.ts               Free-roam physics: pedals, nitrous, drift, collisions, surfaces
│   ├── CarController.ts     Keyboard + analog gamepad → CarControls
│   ├── CarModel.ts          Procedural Toyota Hilux (merged body, animated wheels/flames)
│   └── driveMath.ts         Pure engine/brake/steer/pedal math (unit-tested in Node)
├── camera/ThirdPersonCamera.ts  Chase camera, look-back, zoom, FOV, shake, collision
├── core/                    Game, GameLoop, Renderer, SceneManager
├── input/InputManager.ts    Named actions, pointer lock, drag fallback, blur reset
├── physics/
│   ├── CollisionWorld.ts    CollisionQuery + OBB ray tests for camera obstacles
│   └── carCollision.ts      Pure SAT car-vs-OBB + circular boundary collision resolver
├── ui/HUD.ts                Minimal counters, SVG speedometer, pause overlay
├── utils/                   MathUtils, StaticMerge
└── world/
    ├── World.ts             Composes terrain, grid track, 22 terrace rows, streetscape, colliders
    ├── Track.ts             Orthogonal 12-street grid, detailed road/pavement meshes, surface queries
    ├── Terrain.ts           Low-poly height field + flat town pad
    ├── Environment.ts       Sky shader, lights, follow sun + shadow rig
    ├── Townhouse.ts         Shared townhouse kit + packed terrace rows
    └── Streetscape.ts       Lamps, trees, props, parked cars, RINY LAND gateway/sign, boundary wall
```

## Documentation

- **[AGENTS.md](AGENTS.md)** — read-first handover for coding agents: invariants, commands, extension map, testing notes.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — data flow, vehicle math, drift, collisions, free roam, camera, rendering/performance.
- **[docs/HANDOVER.md](docs/HANDOVER.md)** — status, verification, what was intentionally deferred, tuning cheat sheet, deployment.

## Verification

- `npm run test:unit` — **12/12 passed**: engine curve (0–100 >10 s), brake distance (~40 m), pedal ramps, high-speed steering authority, nitrous/coast/reverse math, collision push-out + square/oblique yaw kick + speed scaling + boundary containment, 12-edge orthogonal grid, road/pavement/grass classification and heights.
- `npm run test:e2e` — **13/13 passed** in Google Chrome with no console errors/warnings: load & HUD cleanliness/draw-call budget, free roam onto grass with HUD counters, pedal ramps & taper & coast & W+S, 100–0 braking + reverse, throttle-gated nitrous + recharge, Space drift vs low-speed handbrake, square/oblique collisions + boundary, pause/reset/mute, camera follow/orbit/look-back/zoom/recentre/obstruction/pointer lock, stall clamp, resizing, `?quality=low`, WebGL fallback.
- `npm run build` passes (Vite reports only the advisory >500 kB Three.js chunk warning).
- 15 verification screenshots live in [`screenshots/`](screenshots/).

## Notes

- Fan-made prototype, not affiliated with or endorsed by Toyota. "Toyota Hilux" describes the procedurally modelled vehicle.
- No runtime network access. System fonts only; every mesh, texture and audio sample is generated at runtime.
- Still deliberately out of scope: ghost car, key-rebinding UI, GLB car model, skid marks/smoke particles, moving AI traffic, car-to-car dynamic physics, touch controls.
