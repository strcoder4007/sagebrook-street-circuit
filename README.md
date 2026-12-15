# Riny Land

A browser-based third-person **open-world city driving game** built with **Three.js**, **TypeScript**, and **Vite**. Roam freely in a detailed procedural **Toyota Hilux** across a **traced real-city map** (1,400 × 814 m) with the street network, roundabout, ten named parks, landmarks and building footprints reproduced from the supplied reference map.

## Highlights

- **Traced real-city layout** — every road, roundabout, park and building footprint comes from a pixel-accurate trace of the reference street map (`Layout.ts` + `mapBuildings.ts`). City limits are rectangular (`x ∈ [-700, 700]`, `z ∈ [-407, 407]`) with a rectangular stone limit wall.
- **Street network** — 213 straight road segments (~14.7 km) across 66 named streets: the northern NHAI arterial and eastern cross road, west spine, Singh/Janta/Cluster 4/Durga/Lalji/Bahubali/Cluster 5/Malhar park roads, the two-carriageway southern Main Boulevard with the **West Roundabout**, and the winding east residential colony (including Vrindavani Park). Local streets are 4.9 m half-width with 1.4 m pavements; arterials are 5.2 m half-width with 2.0 m pavements.
- **Ten named parks** — Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5 and Malhar parks, each with a lawn, cross paths, planted tree groves, lamps and an English/Hindi sign.
- **Signposted landmarks** — NHAI PIU Gorakhpur office, Saumya's Sugarplum (homebakery), Solarova Energy, Henry Harvin Gorakhpur and The Indian Revolutionary School.
- **Hundreds of traced buildings** — 738 footprints derived from the map's building shapes (731 placed after clearance checks) as 1–4 storey residential/commercial blocks with facade windows on all sides, doors, varied wall/roof colours, parapets and roof tanks, all collidable.
- **RINY LAND in the world** — heritage-green gateway arch across the northern arterial near spawn, plus a roadside welcome board.
- **Minimap** — wide north-up rectangular minimap (512 × 298 canvas) matching the map aspect: pale land, blue-grey roads, green parks, building footprints, orange school landmark, roundabout, city-limit border and live player arrow.
- **Nature** — **900 trees** in 5 species (plane, oak, conifer, blossom, birch), **420 flowering bushes** and **320 flower clusters** in parks, pavements, open plots and boundary grass.
- **Breakable lamp posts** — **804 instanced cast-iron lamps** (2 draw calls) with colliders; touching one knocks it over and removes its collider.
- **Living streets** — **245 walkers** in **8 NPC types** with a **512-colour HSL clothing palette**, rendered with 16 instanced draw calls along pavements, park paths, the roundabout and the Main Boulevard.
- **Driving model** — smooth ramped pedals, brake priority, reverse, speed-sensitive steering, grip-limited cornering and **Space drift** above 6 m/s (handbrake below), **Shift nitrous** gated on throttle, aerodynamic/rolling drag, off-road drag on grass, and a pure SAT collision solver with restitution, friction and yaw kick against all buildings, trees, props, parked cars, lamps and the rectangular city limits.
- **HUD** — only FPS/HDG/POS/SURFACE counters, speedometer with gear/nitro/drift, minimap and plain `PAUSED` overlay. No racing elements, timers, laps or rivals.
- **Procedural everything** — no runtime assets or network calls: canvas textures, procedural audio (engine, tyres, wind, crash thud), merged static geometry and custom shaders/materials.
- **Performance** — ~369 draw calls and ~2.38M triangles at 1440×900 in test Chrome, 60 FPS.

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake / reverse |
| `A` `D` / `←` `→` | Steer |
| `Shift` | Nitrous (only while throttling) |
| `Space` | Drift above 6 m/s, handbrake below |
| `B` (hold) | Look back |
| `P` | Pause |
| `R` | Reset to spawn |
| `M` | Mute |
| Mouse | Click for pointer lock; drag to orbit; wheel to zoom 5–14 m |

Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous.

## Run

```bash
npm install
npm run dev        # Vite at http://127.0.0.1:5173
npm run build      # tsc --noEmit + vite build
npm run typecheck
npm run test:unit  # Node test runner on tests/unit/*.test.ts (12 tests)
npm run test:e2e   # Playwright, installed Chrome channel (17 tests)
npm test           # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.js`).

## City map

World coordinates map the reference map pixels (2496 × 1450) with `mapX(px) = (px - 1248) * 0.561` and `mapZ(py) = (py - 725) * 0.561`; +X is east, +Z is south.

- **Bounds:** x -700..700, z -407..407 (1,400 × 814 m), enclosed by a rectangular stone wall just outside the bounds.
- **Terrain:** 1900 m / 300-segment height field, flat town pad radius 850 m + 45 m blend (grass at 2.24), fog 150–780 m, camera far 1900 m. Road/pavement ride height = groundY + 0.13.
- **Spawn:** (-357.9, -382.1), yaw π/2 (east) on the northern arterial facing the RINY LAND gateway at (-273.8, -382.0).
- **Streets:** `west-spine`, `top-arterial`, `east-spine`, `west-spine-upper/lower`, `atharav-*`, `janta-*`, `singh-*`, `cluster4-*`, `lalji-*`, `durga-*`, `bahubali-*`, `cluster5-*`, `mid-lower`, `main-upper/lower`, `south-spine`, `colony-*`, `vrinda-*`.
- **Roundabout:** `west-roundabout` at (-631.7, 323.7), centerline radius 15.15 m, half-width 5 m, paved island with planter.
- **Parks:** Atharav (-503..-424, -251..-103), Janta (-287..-205, -271..-101), Singh (-95..-14, -268..-92), Cluster 4 (97..160, -263..-87), Vrindavani (363..431, -331..-206), Lalji (-508..-424, 40..198), Durga (-292..-225, 17..210), Bahubali (-104..-18, 19..213), Cluster 5 (91..154, 33..214), Malhar (275..329, 68..187).
- **Landmarks:** NHAI office (-53.9, -324.8), Saumya's Sugarplum (-323.1, -69.0), Solarova Energy (-590.2, 12.9), Henry Harvin (466.8, -39.3), The Indian Revolutionary School (407.8, 389.9).

## Project structure

```
src/
├── main.ts                  App bootstrap + dev debug API
├── config.ts                Handling, drift, collisions, camera, 1400×814 m city, loop tuning
├── style.css                HUD + minimap + overlay styling
├── audio/GameAudio.ts       Procedural engine/tyres/wind/crash audio
├── camera/ThirdPersonCamera.ts  Chase camera with orbit, zoom, collision, look-back
├── car/
│   ├── Car.ts               Fixed-step vehicle physics, drift, collisions, reset
│   └── CarModel.ts          Procedural Toyota Hilux + visual sync
├── core/
│   ├── Game.ts              Loop, fixed update, pause/reset, debug snapshot
│   └── Renderer.ts          Three.js renderer, shadows, quality modes
├── physics/
│   ├── carCollision.ts      OBB vs boxes + rectangular bounds, SAT, impulses, yaw kick
│   └── CollisionWorld.ts    Camera ray vs box colliders
├── ui/
│   ├── HUD.ts               Counters, speedometer, nitro/gear/drift, overlay
│   └── Minimap.ts           Wide rectangular cached city minimap + player arrow
├── utils/                   Math, input, static merge helpers
└── world/
    ├── Layout.ts            Pixel-traced city data: ROADS, ROUNDABOUTS, PARKS, LANDMARKS, bounds, spawn helpers
    ├── mapBuildings.ts      738 traced building footprints (pixel rects, 731 placed)
    ├── Terrain.ts           Height field + flat city pad
    ├── Track.ts             Traced road meshes, markings, roundabout, surface queries
    ├── CityBuildings.ts     Parks/signs, landmark buildings, traced blocks, roundabout planter
    ├── Streetscape.ts       900 trees / 5 species, 420 bushes, 320 flowers, furniture, parked cars, gateway, wall
    ├── BreakableLamps.ts    804 instanced breakable lamps
    ├── NPCs.ts              8 NPC types, 245 walkers, 512-colour palette
    ├── Environment.ts       Sky, lights, fog, clouds
    └── World.ts             World composition + minimap data + debug getters
tests/
├── game.spec.ts             17 Playwright E2E tests
└── unit/                    driveMath (5), carCollision (5), surface (2)
docs/
├── ARCHITECTURE.md          System design, data flow, invariants
└── HANDOVER.md              Status snapshot, audit notes, deferred work
```

## Testing

- `npm run test:unit` — **12/12 passed**: drive math (5), car collision incl. rectangular city limits and `hitIds` (5), traced layout & surface classification (2: dense network/bounds, road/pavement/grass/roundabout/park checks). `Track`/`Terrain` run headless in Node.
- `npm run test:e2e` — **17/17 passed** on a fresh dev server in Google Chrome 1440×900, clean console: load/HUD/minimap/draw budget, free roam onto grass, pedal ramps/brake priority, 100–0 km/h braking + reverse, nitrous gating/recharge, Space drift vs handbrake, square/oblique building collisions + rectangular city limits, pause/reset/mute, full camera suite + pointer lock + obstruction avoidance, stall clamp, resize sync, traced arterial/roundabout/Singh Park/landmark checks, breakable lamps, traced city tour (parks, landmarks, building prefixes, road surfaces, minimap pixels, schools/bakery/Henry Harvin/Solarova/Durga views), full network road sampling + roundabout drive + school collision, quality low, WebGL fallback.
- Verification screenshots are generated into the git-ignored `screenshots/` folder during E2E and were inspected for overlap/layout issues.

## Known limits

- No moving traffic, no NPC–car collision or NPC path avoidance (NPCs follow fixed routes and can pass through each other), no skid marks/smoke/spark particles, no ghost/replay, key rebinding, GLB vehicle swap, touch controls or gamepad menus.
- Traced building footprints are simplified to axis-aligned boxes (with windows/roofs) rather than exact polygon extrusions; contiguous clusters on the reference map were guillotine-split into separate blocks and any footprint touching a traced road corridor/park/landmark was dropped (109 of 878 raw footprints dropped).
- A few short road gaps from the reference map (e.g. the vehicular break in the west spine around the bakery block) are preserved as dead-end stubs; the map is a compact game-scale interpretation (0.561 m per reference pixel), not survey-accurate geography.
- Audio requires a first key/click gesture to start.

## License

Private project for Riny Land.
