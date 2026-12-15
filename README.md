# Riny Land

A browser-based third-person **open-world city driving game** built with **Three.js**, **TypeScript**, and **Vite**. Roam freely in a detailed procedural **Toyota Hilux** across a large **4×-area city** of historic terraces, curved boulevards, modern apartment blocks, a town square, parks, a hospital, schools, 8 types of townsfolk and 500+ trees. Everything is generated in code — no external models, textures, sounds, fonts or APIs.

## Highlights

- **Large 4× city map (472 m radius)** — 4× the previous 236 m city (16× the original 118 m town): a 12-street old-town grid, curved **Crescent** and **Outer Ring** boulevards, a second **Outer Parkway** ring at radius 375, four radial avenues, hospital/school/academy/park drives, warehouse roads, a paved **Town Square**, central park, **Riny Park** and three new pond parks (**East Lake Park**, **Northwood Park**, **Meadow Park**), plus 60+ apartment/commercial blocks.
- **Ring canal + four stone-arch bridges** — a 40 m-wide canal (Riny Waterway) wraps the old town at radius 250 with basin terrain, stone embankment walls/copings and barrier colliders. The E/W/N/S avenues cross it on brick-stone arch bridges with raised decks (2.3 m arch), parapets, newel posts, piers, lane markings and parapet colliders.
- **Industrial warehouse district** — 10 large warehouses along **Warehouse Way** and **Foundry Road**: brick gabled halls and corrugated metal sheds with loading docks, roller doors, hazard bollards, canopies, strip windows, roof vents/skylights, silos, brick chimneys, stacked shipping containers and `RINY LAND FREIGHT DEPOT / STORAGE / BREWERY / MILL / LOGISTICS` signs.
- **Natural ponds** — three terrain-depressed outer ponds (East Lake, Northwood, Meadow) with water discs, stone/rock banks, wooden jetties, park signs, flower beds and bank barriers, plus the original Riny Park pond and flower beds.
- **Landmarks & civic buildings** — classical **Town Hall** with columns, pediment, clock tower and `RINY LAND TOWN HALL` frieze; **Riny Tower** skyscraper; **Riny Land Hospital** (`H` emblem, teal glazing, helipad, ambulance wing); **Riny Land School** (bellcote, sports court); **Riny Land Academy**; **Crescent Chapel** with spire; bandstand in Crescent Gardens; 22+4 old-town terrace rows and 40+ city blocks with shopfronts like RINY LAND CAFE, BOOKS, HOTEL, BAKERY, PHARMACY, MARKET, RECORDS, TEA ROOM.
- **RINY LAND in the world** — gateway arch, welcome board, town-square mosaic, Town Hall frieze, Riny Tower rooftop sign, park arch, school/hospital/academy signs and shop signs.
- **8 NPC types with 512-colour clothing palette** — commuter, shopper, jogger, student, tourist, worker, elder and gardener, each with distinct silhouette/accessories (briefcase, shopping bags, backpack, sun hat, hard hat, walking stick, watering can, camera, hi-vis stripes…). Clothing colours are drawn from a 512-colour HSL palette; ~150 townsfolk stroll sidewalks, plazas, parks and ring/avenue pavements using two instanced meshes per type (16 draw calls total).
- **Minimap** — circular north-up minimap bottom-left showing the whole city: parks, pond, plaza, all roads, buildings, landmark letters (`H` hospital, `S` school, `A` academy, `P` park, `T` town hall), boundary wall and a live player arrow.
- **Detailed streets & junction fix** — the old footpath-overflow bug is fixed: pavement strips stop at junction pads, L-shaped corner aprons wrap closed corners, crescent mouths use curved paving aprons, and all roads are layered above pavement slabs. Roads have tarmac noise, double yellow lines, centre dashes, zebra crossings, stop bars and manholes.
- **Nature** — **900 trees** in 5 species (plane, oak, conifer, blossom, birch) with trunks, boughs and layered canopies, **420 flowering bushes** and **320 flower clusters**, plus pond-park groves, canal-bank trees, parkway street trees and flower beds.
- **Breakable lamp posts** — all **438 lamps** are instanced (2 draw calls) and individually collidable, including bridge lamps and pond-park lamps. Touching one knocks it over with a deterministic fall animation, removes its collider and lets the car drive through.
- **Driving & physics** — ramped pedals, realistic engine/braking, throttle-gated nitrous, **Space drift** above 6 m/s (handbrake below), free roam onto pavement/grass/plazas, realistic SAT OBB collisions with push-out, restitution, friction and speed/angle-dependent yaw kick, plus the circular map boundary.
- **Clean minimal HUD** — no world name, no controls legend, no race UI. Top-right FPS/HDG/POS/SURFACE counters, bottom-right speedometer (SVG arc, km/h, gear, nitrous, DRIFT tag), bottom-left minimap, and a plain `PAUSED` card.
- **Audio & feedback** — procedural Web Audio engine, tyre squeal, nitrous whoosh, off-road rumble and crash thud; impact camera shake; nitrous vignette/FOV/flames.
- **Performance & quality** — static terraces, city blocks, landmarks, streetscape, trees, bushes, waterworks, bridges and walls merged by material; lamps and NPCs instanced; cached minimap bitmap; ~580 draw calls and ~2.5M triangles at 60 FPS in test Chrome. `?quality=low` caps pixel ratio and shadow resolution; WebGL failure shows a fallback card; `window.__game` is DEV-only.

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
| `npm run test:unit` | Node tests: drive math, car collisions, roads/surfaces (12 tests) |
| `npm run test:e2e` | Playwright browser tests (17 tests, installed Google Chrome) |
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

## Project layout

```text
src/
├── main.ts                  Entry; quality preset, WebGL fallback, DEV-only debug API
├── config.ts                Handling, drift, collisions, camera, 472 m world, loop tuning
├── style.css                Minimal HUD, minimap, speedometer, boost vignette, fallback
├── audio/GameAudio.ts       Procedural engine/tyres/nitrous/off-road/crash audio
├── car/                     Car, CarController, CarModel, driveMath
├── camera/ThirdPersonCamera.ts  Chase camera, look-back, zoom, FOV, shake, collision
├── core/                    Game, GameLoop, Renderer, SceneManager
├── input/InputManager.ts    Named actions, pointer lock, drag fallback, blur reset
├── physics/                 CollisionWorld (camera rays) + carCollision (pure SAT solver)
├── ui/
│   ├── HUD.ts               Counters, speedometer, pause overlay, minimap host
│   └── Minimap.ts           Cached circular city minimap with live player arrow
├── utils/                   MathUtils, StaticMerge
└── world/
    ├── Layout.ts            Shared map data: road network, parks, plazas, landmark plots
    ├── World.ts             Composes terrain, track, rows, city district, streetscape, lamps, NPCs
    ├── Track.ts             Grid, Crescent, rings, avenues, warehouse roads, bridge heights, surfaces
    ├── Bridges.ts           Four stone-arch canal bridges (deck, parapets, piers, markings, colliders)
    ├── Terrain.ts           Low-poly height field + flat 248 m town pad
    ├── Environment.ts       Sky shader, lights, follow sun + shadow rig
    ├── Townhouse.ts         Georgian terrace kit + packed terrace rows
    ├── CityBuildings.ts     Town Hall, Riny Tower, hospital, school, academy, parks, canal walls, warehouses, blocks
    ├── Streetscape.ts       900 trees / 5 species, 420 bushes, 320 flower clusters, props, gate, 472 m wall
    ├── BreakableLamps.ts    Instanced breakable lamp posts + fall animation
    └── NPCs.ts              8 NPC types, instanced crowd, 512-colour outfit palette
```

## Documentation

- **[AGENTS.md](AGENTS.md)** — read-first handover for coding agents: invariants, commands, extension map, testing notes.
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — data flow, vehicle math, drift, collisions, world/road networks, NPCs, minimap, rendering.
- **[docs/HANDOVER.md](docs/HANDOVER.md)** — status, verification, bug fixes, tuning cheat sheet, deferred work.

## Verification

- `npm run test:unit` — **12/12 passed**: drive math (5), car collision (5), Riny Land grid + curved Crescent + ring/avenue/plaza surface classification (2).
- `npm run test:e2e` — **17/17 passed** in Google Chrome with no console errors/warnings: load/HUD/minimap/draw budget, free roam grass, pedals/brakes/nitrous, Space drift, square/oblique collisions + 472 m boundary, pause/reset/mute, full camera suite/pointer lock, stall clamp, resize, Crescent/town square/landmarks, breakable lamp posts, expanded city tour (NPCs, plants, hospital, school, academy, Riny Park, avenues, ring, outer blocks), bridges/canal/ponds/warehouse district (bridge arch drive, basin depth, canal wall collision, screenshots), `?quality=low`, WebGL fallback.
- `npm run build` passes (Vite advisory chunk-size warning only).
- 35 verification screenshots are generated locally in `screenshots/` (git-ignored).

## Notes

- Fan-made prototype, not affiliated with or endorsed by Toyota. "Toyota Hilux" describes the procedurally modelled vehicle.
- No runtime network access. System fonts only; every mesh, texture and audio sample is generated at runtime.
- Deliberately out of scope: ghost car, key-rebinding UI, GLB car model, skid marks/smoke particles, moving traffic, NPC/car collision physics, interior building traversal, touch controls.
