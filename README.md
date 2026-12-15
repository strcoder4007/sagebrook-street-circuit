# Riny Land

A browser-based third-person **open-world city driving game** built with **Three.js**, **TypeScript**, and **Vite**. Roam freely in a detailed procedural **Toyota Hilux** across a **traced real-city map** (1,732 × 2,015 m) with the street network, roundabout, named parks, landmarks and building footprints reproduced from the supplied reference maps — plus a west-boundary lake and the south-west **Sahara Estate** extension. The pickup starts in front of **Bharat Mata Mandir**, drives only on roads and pavements behind a low kerb boundary, and Ramgarh Taal Road beside Riny Lake runs on a raised causeway.

## Highlights

- **Traced real-city layout** — every road, roundabout, park and building footprint comes from pixel-accurate traces of the reference street maps (`Layout.ts`, `mapBuildings.ts`, `swBuildings.ts`). City limits are rectangular (`x ∈ [-1032, 700]`, `z ∈ [-830, 1185]`) with a stone limit wall on the north, east and south edges; the **west boundary is a lake**.
- **Riny Lake (west boundary) & raised lakeside road** — a north–south lake covering the entire west side of the map with a curved shoreline, blue water surface, stone embankment and shoreline barrier colliders (`lake-bank-*`). **Ramgarh Taal Road** runs beside it on a **2.4 m raised causeway** with stone retaining walls and smooth ground-level ramps near junctions. There is no west wall.
- **South-west & north-west extensions** — traced from the extra reference maps: the **Sahara Estate** area around the roundabout (Ramgarh Taal Road along the lake, dual Sahara Estate Club Road diagonals continuing south, Sahara roundabout, 7Taxi loop, Sahara South Lane loop, south cross road, north-south colony lanes) and the **north-west** extension (Ramgarh Taal U-loop, extended north spurs, Lake View lanes, F.F.P Play School and Lake View Studio blocks).
- **Street network** — 482 straight road segments (~22.2 km) across the main city, north-west and south-west extensions: northern NHAI arterial, east cross road, west spine, park loops (Atharav/Janta/Singh/Cluster 4/Durga/Lalji/Bahubali/Cluster 5/Malhar), the two-carriageway Main Boulevard with the **West Roundabout**, the east residential colony (incl. Vrindavani Park) and the Sahara Estate roads. Local streets are 4.9 m half-width / 1.4 m pavements (3.9 / 1.2 in the south-west); arterials are 5.2 m / 2.0 m (4.6 / 1.6 in the south-west).
- **Eight numbered clusters + three New Yaman clusters** — every cluster entrance has an overhead **banner arch on the main road** (`CLUSTER 1` … `CLUSTER 8`, `NEW YAMAN CLUSTER 1` … `3`). Cluster homes are rebuilt as **945 identical one-storey houses** packed across the cluster blocks, each facing its nearest road with a **front walkway** and only ~2 m between houses.
- **Eleven named parks with fenced boundaries** — Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar and Sahara Garden. Every park has a lawn, cross paths, tree grove, lamps, an English/Hindi signboard and a **stone-and-hedge perimeter fence** with stone pillars and gate openings aligned to the paths (88 fence colliders; the low pavement boundary keeps cars off the lawns).
- **Signposted landmarks (13)** — NHAI PIU Gorakhpur, Saumya's Sugarplum (homebakery), Solarova Energy, Henry Harvin Gorakhpur, **HP Children's Academy**, Bharat Mata Mandir (temple with shikhara, moved up to its approach road), 7Taxi, Sahara Sunset Point (lakeside deck), **F.F.P. Play School**, **Lake View Studio**, **Sahara Estate Cricket Ground**, **Sahara Estate Lake View Club & Hotel** and **Lake View Swimming Pool**. The **West Roundabout** now has a big central pole monument.
- **Buildings pulled up to the road** — every non-cluster traced house and landmark is shifted toward its nearest road until it sits just behind the pavement; the **Bharat Mata Mandir** now faces the road at the spawn. **1,168 placed buildings** in total: 209 main-map, 14 south-west/southern and **945 uniform road-facing cluster houses**. Pastel plastered walls, brown/white trim, flat parapet roofs, railings, rooftop tanks, grilles and porches; **all cluster houses are one storey**, **the 110 Malhar-right blocks stay 5 storeys**, and other houses are 1–2 storeys.
- **RINY LAND in the world** — heritage-green gateway arch across the northern arterial, plus a roadside welcome board.
- **Zoomed local minimap + full-map modal** — the bottom-left HUD minimap now shows only a 280 × 163 m window around the car (north-up, cached high-resolution city bitmap cropped each frame, player arrow, local N marker). Press **`M`** to open a borderless full-city map modal (full-map bitmap with park names, landmark names, lake label and live player marker) that scales to the viewport while preserving its aspect ratio; **`M`** or **`Esc`** closes it and pauses/resumes the simulation.
- **Nature** — **900 trees** in 5 species (plane, oak, conifer, blossom, birch), **420 flowering bushes** and **320 flower clusters** in parks, pavements, open plots and boundary grass (never in the lake).
- **Breakable lamp posts** — **119 instanced cast-iron lamps** (90% reduced from 1,188; 2 draw calls) with colliders; touching one knocks it over and removes its collider.
- **Living streets** — **403 walkers** in **8 NPC types** with a **512-colour HSL clothing palette**, rendered with 16 instanced draw calls along pavements, park paths and the roundabout. Pedestrians hit by the car are **thrown clear**, with throw distance, lift and tumble scaling with impact speed.
- **Driving model** — **40% faster** tuning (top speed 60.2 m/s ≈ 217 km/h, nitrous 77 m/s, 0–100 km/h ≈ 7.2 s, 0–280 km/h speedometer), smooth ramped pedals, brake priority, reverse, speed-sensitive steering, grip-limited cornering and **Space drift** above 6 m/s (handbrake below), **nitrous on Shift or `X`** gated on throttle, and a pure SAT collision solver with restitution, friction and yaw kick against all buildings, trees, fences, props, parked cars, lamps, the lake embankment and the rectangular city limits. A **0.34 m low kerb boundary** around the outer pavement edge keeps the whole car on roads and pavements — grass is not drivable.
- **HUD** — only FPS/HDG/POS/SURFACE counters, 0–280 km/h speedometer with gear/nitro/drift, zoomed minimap, full-map modal and plain `PAUSED` overlay. No racing elements, timers, laps or rivals.
- **Procedural everything** — no runtime assets or network calls: canvas textures, procedural audio, merged static geometry and custom materials.
- **Performance** — ~438 draw calls and ~3.58M triangles at 1440×900 in test Chrome, 60 FPS.

## Controls

| Input | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake / reverse |
| `A` `D` / `←` `→` | Steer |
| `Shift` or `X` | Nitrous (only while throttling) |
| `Space` | Drift above 6 m/s, handbrake below |
| `B` (hold) | Look back |
| `P` | Pause |
| `R` | Reset to spawn (in front of Bharat Mata Mandir) |
| `M` | Toggle borderless full-map modal (pauses while open) |
| `Esc` | Close full-map modal |
| `N` | Mute |
| Mouse | Click for pointer lock; drag to orbit; wheel to zoom 5–14 m |

Gamepad standard mapping: left stick steer, RT throttle, LT brake, A drift, X/B nitrous.

## Run

```bash
npm install
npm run dev        # Vite at http://127.0.0.1:5173
npm run build      # tsc --noEmit + vite build
npm run typecheck
npm run test:unit  # Node test runner on tests/unit/*.test.ts (13 tests)
npm run test:e2e   # Playwright, installed Chrome channel (18 tests)
npm test           # unit + e2e
```

Requirements: Node 24 recommended (Vite 8 needs 20.19+/22.12+; unit tests rely on native TS type stripping, 22.18+). E2E needs Google Chrome installed (`channel: 'chrome'` in `playwright.config.js`).

## City map

World coordinates map the main reference map pixels (2496 × 1450) with `mapX(px) = (px - 1248) * 0.561` and `mapZ(py) = (py - 725) * 0.561`; the south-west reference image (1178 × 938) is anchored at the roundabout: `swX(nx) = mapX(122) + (nx - 713) * 0.561`, `swZ(ny) = mapZ(1302) + (ny - 277) * 0.561`. +X is east, +Z is south.

- **Bounds:** x -1032..700, z -830..1185 (1,732 × 2,015 m). West boundary is the lake; stone wall runs along north/east/south, skipping across the lake.
- **Terrain:** 3500 m / 400-segment height field, flat town pad radius 1650 m + 60 m blend (grass at 2.24), fog 200–1200 m, camera far 2800 m. Road/pavement ride height = groundY + 0.13 (2.37); **Ramgarh Taal Road** adds up to 2.4 m of smoothstep causeway height with 24 m ramps near junctions/bounds. A 0.34 m high × 0.24 m wide boundary kerb rings the outer pavement edges with gaps at junctions.
- **Spawn:** (-661.419, 316.1), yaw π (north) on Sahara Estate Club Road directly in front of **Bharat Mata Mandir** (-661.4, 299.3).
- **Lake:** `LAKE_SHORE` runs from `[-832, -830]` north down through the main and south-west shoreline to `[swX(69), 1185]` (≈-993, 1185); `lakeShoreXAt(z)` and `inLake(x, z, margin)` query the shoreline. Water surface at groundY + 0.05, stone embankment + `lake-bank-*` colliders every shoreline segment.
- **Roundabout:** `west-roundabout` at (-631.686, 323.697), centerline radius 11.22 m, half-width 3.5 m, kerb 0.22 m, sidewalk 1.4 m; paved island with planter and dashed centre circle.
- **Old-city roads:** west spine, NHAI arterial, east spine, Atharav/Janta/Singh/Cluster 4/Lalji/Durga/Bahubali/Cluster 5 loops, Main Boulevard upper/lower carriageways, south spine, east colony roads, Vrindavani Park loop, Malhar roads. The old bottom-left overlap was replaced by the south-west map (Lalji Park trimmed, old south-west loop removed).
- **North-west roads:** `nw-lake-loop` (raised Ramgarh Taal Rd U-loop), extended `north-stub-1/2/3`, `nw-janta-ext`, `nw-top-lane`, `nw-curve-stub`, `nw-tr-stub1/2`; `sw-north-coast` links the raised lake road to the south.
- **South-west & southern roads:** `sw-north`, `sw-east-upper`, `sw-east-lower`, `sw-north-colony`, `sw-colony-v988`, `sw-colony-v1128`, `sw-sahara-west`, `sw-sahara-main` (extended south), `sw-ramgarh` (extended south), `sw-taxi-loop` + stubs/link/bottom, extended `sw-v713-south`, `sw-h720`, `sw-v648`, `sw-south-branch`, `sw-south-cross`, `sw-south-stub1/2`.
- **Parks (11):** Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Sahara Garden, Durga, Bahubali, Cluster 5, Malhar. All rects are kept clear of road corridors; each is fenced (`park-fence-<id>-*`) with gates and a `park-sign-<id>` board.
- **Landmarks (13):** NHAI office (-53.9, -324.8), Saumya's Sugarplum (-323.1, -69.0), Solarova Energy (-590.2, 12.9), Henry Harvin (466.8, -39.3), HP Children's Academy (407.8, 389.9), Bharat Mata Mandir (-661.4, 299.3), 7Taxi (-575.6, 419.1), Sahara Sunset Point (-848.8, 481.3), F.F.P. Play School (-491.3, -530.1), Lake View Studio (-388.2, -788.3), Sahara Estate Cricket Ground (-727.1, 728.2), Sahara Estate Lake View Club & Hotel (-805.0, 927.3), Lake View Swimming Pool (-724.8, 1031.1).

## Project structure

```
src/
├── main.ts                  App bootstrap + dev debug API
├── config.ts                Handling, drift, collisions, camera, 1732×2015 m city, boundary/causeway tuning
├── style.css                HUD + zoomed minimap + borderless full-map modal styling
├── audio/GameAudio.ts       Procedural engine/tyres/wind/crash audio
├── camera/ThirdPersonCamera.ts  Chase camera with orbit, zoom, collision, look-back
├── car/
│   ├── Car.ts               Fixed-step vehicle physics, drift, collisions, reset
│   ├── CarController.ts     Keyboard + gamepad merged controls
│   └── CarModel.ts          Procedural Toyota Hilux + visual sync
├── core/
│   ├── Game.ts              Loop, fixed update, pause/reset, map modal, debug snapshot
│   └── Renderer.ts          Three.js renderer, shadows, quality modes
├── input/InputManager.ts    Bindings: W/S/A/D, Shift+X nitrous, P/R/B/N/M/Esc
├── physics/
│   ├── carCollision.ts      OBB vs boxes + rectangular bounds, SAT, impulses, yaw kick
│   └── CollisionWorld.ts    Camera ray vs box colliders
├── ui/
│   ├── HUD.ts               Counters, speedometer, nitro/gear/drift, overlay, full-map modal
│   └── Minimap.ts           Zoomed local minimap + full-city map renderer
├── utils/                   Math, static merge helpers
└── world/
    ├── Layout.ts            Traced city + SW + lake data: ROADS, ROUNDABOUTS, PARKS, CLUSTERS, LANDMARKS, LAKE_SHORE, bounds
    ├── mapBuildings.ts      718 traced building footprints (main + north-west map pixel rects)
    ├── swBuildings.ts       43 traced building footprints (south-west + southern map pixel rects)
    ├── Terrain.ts           Height field + flat city pad
    ├── Track.ts             Traced road/pavement/boundary meshes, raised lake causeway, surfaces, paved query
    ├── CityBuildings.ts     Fenced parks/signs, cluster arches/houses, landmarks, traced blocks, lake water/bank, roundabout pole
    ├── Streetscape.ts       900 trees / 5 species, 420 bushes, 320 flowers, furniture, parked cars, gateway, walls
    ├── BreakableLamps.ts    119 instanced breakable lamps (every 10th site)
    ├── NPCs.ts              8 NPC types, 403 walkers, 512-colour palette, car-impact throw
    ├── Environment.ts       Sky, lights, fog, clouds
    └── World.ts             World composition + minimap data + debug getters
tests/
├── game.spec.ts             17 Playwright E2E tests
└── unit/                    driveMath (5), carCollision (5), surface (2), npcImpact (1)
docs/
├── ARCHITECTURE.md          System design, data flow, invariants
└── HANDOVER.md              Status snapshot, audit notes, deferred work
```

## Testing

- `npm run test:unit` — **13/13 passed**: drive math (5, incl. 40% faster 0–100 curve), car collision incl. rectangular city limits and `hitIds` (5), traced layout/lake/parks, raised lake road, paved-boundary query & surface classification (2), pedestrian throw scaling (1). `Track`/`Terrain` run headless in Node.
- `npm run test:e2e` — **18/18 passed** on a fresh dev server in Google Chrome 1440×900, clean console: load/HUD/minimap/draw budget + Mandir spawn, low pavement boundary (blocks grass, allows pavement), pedals/brakes with faster tuning, 100–0 km/h braking + reverse, nitrous on Shift and `X` + gating/recharge, Space drift vs handbrake, square/oblique collisions into the roundabout planter + pavement boundary, pause/reset/mute (`N`) + borderless full-map modal on `M`/`Esc`, camera suite/pointer lock/obstruction, stall clamp, resize sync, traced arterial/roundabout/Singh Park/landmarks, breakable lamps (119), pedestrian car impacts (thrown + debug `getNpcs`), traced city tour (11 parks, overhead cluster banner arches + dense uniform one-storey road-facing houses with walkways, landmarks, buildings incl. 5-storey Malhar-right zone and roundabout pole, road surfaces, local minimap + full-map modal pixels, screenshots), full network road sampling + roundabout drive + pavement boundary before HP Children's Academy + raised Riny Lake causeway with clean road-side boundaries + SW/NW Sahara Estate landmarks & house-style screenshots, quality low, WebGL fallback.
- Verification screenshots (50) are generated into the git-ignored `screenshots/` folder during E2E and were inspected for overlap/layout issues.

## Known limits

- No moving traffic or NPC path avoidance; pedestrians are hit once via the car OBB and land/remain lying (tumble clamps at 90°; no get-up animation or ragdoll joints). No skid marks/smoke/spark particles, no ghost/replay, key rebinding, GLB vehicle swap, touch controls or gamepad menus.
- Traced building footprints are simplified axis-aligned boxes with procedural Indian-house facade details; contiguous map clusters were guillotine-split and footprints touching road corridors/parks/landmarks/lake were dropped. The south-west overlap replaced the old map's bottom-left content.
- The low pavement boundary means buildings/fences set back behind grass are no longer reachable by driving; grass remains only for park/landmark display and debug teleports. The raised Ramgarh causeway tapers near nearby roads and bounds; its south stretch has no junction to the rest of the network except the northern U-loop connection.
- Lake water is a flat bordered surface with an embankment and shoreline barrier colliders (no swimmable depth/basin); teleporting into the lake places the car on the flat ground under the water mesh.
- Minimap is strictly north-up; a few minor short dead-end stubs from the reference maps remain as dead ends.
- Audio requires a first key/click gesture.

## License

Private project for Riny Land.
