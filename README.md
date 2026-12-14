# Sagebrook Street Circuit

A browser-based third-person street race built with **Three.js**, **TypeScript**, and **Vite**. Drive a detailed procedural **Toyota Hilux** through a **grid of London-style streets** packed with terraced townhouses and plane trees, against three AI rivals, with nitrous, drift physics, procedural audio and a full 3-lap race flow. Everything is generated in code — no external models, textures, sounds, fonts or APIs.

## Highlights

- **Grid street circuit, not an oval** — twelve horizontal/vertical streets (710 m, twelve 90° corners) laid out as a London street grid, with kerbs, pavements, double yellow lines and square junction pads.
- **Way more houses and trees** — 22 packed terrace rows with **148 attached townhouses** (three storeys, slate roofs, chimneys, sash windows, panelled doors, downpipes), **92 scattered plane trees**, lamp posts lining both pavements, plus benches, bins, red pillar boxes, a bus shelter and bollards.
- **Detailed Toyota Hilux** — sculpted shell, pillars, roof rails, mirrors, chrome grille and three-oval badge, LEDs, bumpers, skid plate, flares, side steps, open bed with sports bar, HILUX tailgate, plates, nitrous bottle, alloys with tread, brakes and exhaust flames. The orange player truck is joined by blue, yellow and green rivals.
- **Natural driving feel** — 0.22 s throttle / 0.14 s brake pedal ramps, realistic ~3.0 m/s² engine thrust (0–100 km/h in >10 s, unit-tested), ~9.5 m/s² service brakes (100–0 km/h in ~40 m), brake wins over throttle, throttle-gated nitrous (4.5 s usable, 16 s recharge), speed-sensitive steering, and **world-velocity slip** so handbrake turns actually drift.
- **Kerb behaviour** — all four car corners stay on the asphalt; kerb contact gently scrubs speed, reflects outward velocity (0.28 restitution) and nudges the nose back toward the street. No more guardrail-braking.
- **Full race flow** — 3-2-1-GO countdown, 3 laps, live position `P1/4`, S1/S2 sector splits, best lap saved to `localStorage`, finish results overlay, `R` restart, `P` pause, and three AI rivals that brake for grid corners.
- **Audio & feedback** — fully procedural Web Audio: engine tone from speed/throttle, tyre squeal from lateral slip, nitrous whoosh, kerb rumble, countdown beeps and lap chimes. Kerb impacts shake the camera; nitrous adds FOV kick, flame jets and a blue/orange HUD vignette.
- **Visual polish** — fog is applied and ends before the terrain boundary, environment reflections for paint/chrome/rims, 74 m shadow reach, tarmac noise texture, contact shadows under every car and terrace footprint, smooth wheels/steering/body lean interpolation on high-refresh displays.
- **Performance** — static terraces, street furniture, trees, lamps and the gantry are baked into a few merged meshes; car bodies are merged too. Initial grid scene is roughly **550–650 draw calls** (down from ~1,300) at 60 FPS, with no `backdrop-filter` blurs over the canvas.
- **Quality preset** — append `?quality=low` for pixel ratio 1, no MSAA and a 1024² shadow map.
- **Robust startup** — WebGL failure shows a readable fallback card instead of a blank page. The `window.__game` test API is gated behind `import.meta.env.DEV`.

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
| `npm run test:unit` | Node tests: drive math, grid track constraint, lap tracker (13 tests) |
| `npm run test:e2e` | Playwright browser tests (13 tests, installed Google Chrome) |
| `npm test` | Unit + browser suites |

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake; hold at standstill to reverse |
| `A` `D` / `←` `→` | Steer |
| `Shift` | Nitrous (only with throttle) |
| `Space` | Handbrake / initiate drift |
| `B` | Hold to look behind |
| `P` | Pause / resume |
| `R` | Restart race from the grid |
| `M` | Mute / unmute procedural audio |
| Click canvas, then move mouse | Capture pointer and orbit camera (`Esc` releases) |
| Click-drag / mouse wheel | Orbit camera / zoom 5–14 m |
| Gamepad (standard mapping) | Left stick steer, RT throttle, LT brake, A handbrake, X/B nitrous |

While driving, manual camera orbit recentres behind the car after two seconds without mouse movement. While stationary it stays put for inspecting the Hilux.

## Project layout

```text
src/
├── main.ts                  Entry; quality preset, WebGL fallback, DEV-only debug API
├── config.ts                Handling, race, rivals, camera, track, world, loop tuning
├── style.css                Racing HUD, overlays, boost vignette, fallback card
├── audio/GameAudio.ts       Procedural Web Audio engine/tyres/nitrous/kerb/chimes
├── car/
│   ├── Car.ts               Velocity-vector physics, pedals, nitrous, drift, kerb bounce
│   ├── CarController.ts     Keyboard + analog gamepad → CarControls
│   ├── CarModel.ts          Procedural Toyota Hilux (merged body, animated wheels/flames)
│   ├── Rival.ts             Three AI rivals: grid-corner braking, lanes, laps, finish times
│   └── driveMath.ts         Pure engine/brake/steer/pedal math (unit-tested in Node)
├── camera/ThirdPersonCamera.ts  Chase camera, look-back, zoom, FOV, shake, collision
├── core/                    Game, GameLoop, Renderer, SceneManager
├── input/InputManager.ts    Named actions, pointer lock, drag fallback, blur reset
├── physics/CollisionWorld.ts    CollisionQuery + OBB ray tests for camera obstacles
├── race/LapTracker.ts       Laps, total laps, finish, sectors, best-lap persistence support
├── ui/HUD.ts                Timing/position/sectors, speed, nitrous, overlays, controls
├── utils/                   MathUtils, StaticMerge
└── world/
    ├── World.ts             Composes terrain, grid track, 22 terrace rows, streetscape
    ├── Track.ts             Orthogonal 12-street circuit, road/pavement meshes, corner clamp
    ├── Terrain.ts           Low-poly height field + flat town pad
    ├── Environment.ts       Sky shader, lights, follow sun + shadow rig
    ├── Townhouse.ts         Shared townhouse kit + packed terrace rows
    └── Streetscape.ts       Lamps, 92 trees, benches, bins, post boxes, bus stop, gantry
```

## Documentation

- **[AGENTS.md](AGENTS.md)** — read-first handover for coding agents: invariants, commands, extension map, testing notes.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — data flow, vehicle math, drift model, grid track, race/rival systems, rendering/performance.
- **[docs/HANDOVER.md](docs/HANDOVER.md)** — status, verification, what was intentionally deferred, tuning cheat sheet, deployment.

## Verification

- `npm run test:unit` — **13/13 passed**: engine curve (0–100 >10 s), brake distance (~40 m), pedal ramps, high-speed steering authority, nitrous/coast/reverse math, lap arming/completion/finish/sectors/persistence, 12-edge orthogonal grid, all-corner road constraint around 90° junctions.
- `npm run test:e2e` — **13/13 passed** in Google Chrome with no console errors/warnings: load & draw-call budget, countdown/GO, pedal ramps & taper & coast & W+S, 100–0 braking distance + reverse, throttle-gated nitrous + recharge, handbrake drift vs normal cornering, missed 90° corners + kerb scrapes, pause/finish/restart/localStorage reload, camera follow/orbit/look-back/zoom/recentre/obstruction/pointer lock, stall clamp, resizing, `?quality=low`, WebGL fallback.
- `npm run build` passes (Vite reports only the advisory >500 kB Three.js chunk warning).
- 17 verification screenshots live in [`screenshots/`](screenshots/).

## Notes

- Fan-made prototype, not affiliated with or endorsed by Toyota. "Toyota Hilux" describes the procedurally modelled vehicle.
- No runtime network access. System fonts only; every mesh, texture and audio sample is generated at runtime.
- Still deliberately out of scope in this pass: ghost car, full key-rebinding UI, GLB car model, skid marks/smoke particles, car-to-car contact physics, touch controls.
