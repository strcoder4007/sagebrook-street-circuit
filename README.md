# Riny Land

A browser-based third-person **open-world city driving game** built with **Three.js**, **TypeScript**, and **Vite**. Roam freely in a detailed procedural **Toyota Hilux** across a **traced real-city map** (1,039 × 1,209 m, scaled to 60% of the original layout) with the street network, roundabout, named parks, landmarks and building footprints reproduced from the supplied reference maps — plus a west-boundary lake and the south-west **Sahara Estate** extension. Roads and footpaths are **50% wider**, every house fronts its road across a footpath, and the pickup starts on the road in front of **Bharat Mata Mandir**, facing **east**, with the temple behind a front garden. The **western 10% of the map** is an elevated plateau (terrain, lake water, embankments, roads and props all lift together). Ramgarh Taal Road beside Riny Lake runs on a raised causeway.

## Highlights

- **Traced real-city layout** — every road, roundabout, park and building footprint comes from pixel-accurate traces of the reference street maps (`Layout.ts`, `mapBuildings.ts`, `swBuildings.ts`). City limits are rectangular (`x ∈ [-619.2, 420]`, `z ∈ [-498, 711]`) with a stone limit wall on the north, east and south edges; the **west boundary is a lake**.
- **Riny Lake (west boundary) & raised lakeside road** — a north–south lake covering the entire west side of the map with a curved shoreline, blue water surface, stone embankment and shoreline barrier colliders (`lake-bank-*`). **Ramgarh Taal Road** runs beside it on a **2.4 m raised causeway** with stone retaining walls and 14.4 m ground-level ramps near junctions. There is no west wall.
- **South-west & north-west extensions** — traced from the extra reference maps: the **Sahara Estate** area around the roundabout (Ramgarh Taal Road along the lake, dual Sahara Estate Club Road diagonals continuing south, Sahara roundabout, 7Taxi loop, Sahara South Lane loop, south cross road, north-south colony lanes) and the **north-west** extension (Ramgarh Taal U-loop, extended north spurs, Lake View lanes, F.F.P Play School and Lake View Studio blocks).
- **Street network** — 420 straight road segments (~12.72 km at the 0.6 world scale) across the main city, north-west and south-west extensions: northern NHAI arterial, east cross road, west spine, park loops (Atharav/Janta/Singh/Cluster 4/Durga/Lalji/Bahubali/Cluster 5/Malhar), the two-carriageway Main Boulevard with the **West Roundabout**, the east residential colony (incl. Vrindavani Park) and the Sahara Estate roads. Roads, kerbs and footpaths are **50% wider** than the base layout scale (`ROAD_WIDTH_FACTOR = 1.5`): local streets are **4.41 m half-width / 1.26 m footpaths** (3.51 / 1.08 in the south-west); arterials are **4.68 m / 1.8 m** (4.14 / 1.44 in the south-west). Inside cluster zones the asphalt half-width is halved again to **one narrow lane** (2.205 m local / 1.755 m south-west; no centre line) while footpaths stay normal width. Adjacent road strips are **miter-extended** at shared trace vertices so every bend is fully paved with no grass wedges; the south-west lakeside duplicates are consolidated into a single raised Ramgarh Taal Road, and side loops join it and Abandoned Road cleanly.
- **Eight numbered clusters + three New Yaman clusters** — every cluster entrance has an overhead **banner arch on the main road** (`CLUSTER 1` … `CLUSTER 8`, `NEW YAMAN CLUSTER 1` … `3`). Cluster homes are rebuilt as **483 identical narrow, long one-storey houses (5.2 × 13.5 m)** on private plots along both sides of every **single-lane cluster street** (cluster interior asphalt half-widths are reduced 50% — one centreless lane with normal footpaths on both sides). Each base plot is **7.2 × 15.65 m** with a **green lawn surrounding the house on all four sides**, a **0.68 m low boundary wall** with corner pillars, and a **front gate** facing the road. **Adjacent clusters meet back-to-back:** rows along facing boundary roads keep their houses/gates at the road and extend their rear lawns and boundary walls outward to shared seam lines (all inter-cluster seams, horizontal top/bottom rows and vertical column boundaries), leaving no empty strip between clusters. **Cluster 8 layout fixed:** the curved `sw-north-colony` loop is removed (straight `sw-colony-v988` kept), the far-left West Spine road is trimmed at both ends **and the Cluster 8 zone is shortened to match** (old px y1022), with the new `west-spine-link` reconnecting the West Spine end to `lalji-bottom` so the road network around the clusters stays connected. Cluster 4/5 zones extend east for extra rows of houses whose fronts/gates face east toward `east-spine` road. Every house front/gate faces its frontage road, every house is one storey, and no different map building overlaps a cluster zone. Each banner arch stands at the cluster's **external entrance junction just outside the zone boundary**.
- **Eleven named parks with fenced boundaries** — Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar and Sahara Garden. Every park has a lawn, cross paths, tree grove, lamps, an English/Hindi signboard and a **stone-and-hedge perimeter fence** with stone pillars and gate openings aligned to the paths (84 fence colliders). Each traced park rectangle is inset 2.2 m so its fence, sign, paths and lawn stay clear of the widened road footpaths; the low pavement boundary keeps cars off the lawns.
- **Signposted landmarks (13)** — NHAI PIU Gorakhpur, Saumya's Sugarplum (homebakery), Solarova Energy, Henry Harvin Gorakhpur, **HP Children's Academy**, Bharat Mata Mandir (temple with shikhara, set back behind a front garden), **Complex** (six-storey red-and-white landmark on the 7Taxi loop), Sahara Sunset Point (lakeside deck), **F.F.P. Play School**, **Lake View Studio**, **Sahara Estate Cricket Ground**, **Sahara Estate Lake View Club & Hotel** and **Lake View Swimming Pool**. The **West Roundabout** now has a big central pole monument.
- **Every house fronts the road behind a footpath** — traced houses are placed only on road-facing lots 1 m behind the paved footpath, turned so the front porch and windows face the street, and fitted with a short paved walkway from the front door to the footpath (sliding along the frontage to settle where multiple houses compete for one lot). Landmarks snap to their road edge with collider/portico padding, pushing back if too close. **672 placed houses** in total: 155 main-map, 34 south-west/southern and **483 uniform narrow road-facing cluster houses**. Each cluster house fronts its road across its own lawn and front gate (0.28 m behind the outer footpath edge); outward boundary rows extend back-to-back to shared cluster seams. Pastel plastered walls, brown/white trim, flat parapet roofs, railings, rooftop tanks, grilles and porches; **all cluster houses are one storey**, **the 87 Malhar-right blocks stay 5 storeys**, and other houses are 1–2 storeys.
- **Bharat Mata Mandir front garden** — the temple sits well back from the spawn road with a landscaped **lawn, central paved approach walkway, side/front hedges, gate posts and flower beds** filling the space between the road footpath and the mandir steps.
- **RINY LAND in the world** — heritage-green gateway arch across the northern arterial, plus a roadside welcome board.
- **Rotating local minimap + full-map modal** — the bottom-left HUD minimap shows a 280 × 163 m window around the car and rotates so the car's heading is always up (fixed centre arrow, orbiting N marker). Press **`M`** to open a borderless north-up full-city map modal (full-map bitmap with all road names, park names, landmark names, lake label and live heading marker) that scales to the viewport while preserving its aspect ratio; **`M`** or **`Esc`** closes it and pauses/resumes the simulation.
- **Nature** — **900 trees** in 5 species (plane, oak, conifer, blossom, birch), **420 flowering bushes** and **320 flower clusters** in parks, pavements, open plots and boundary grass (never in the lake).
- **Breakable lamp posts** — **113 instanced cast-iron lamps** (90% reduced from 1,188; 2 draw calls) with colliders; touching one knocks it over and removes its collider.
- **Living streets** — **220 walkers** in **8 NPC types** with a **512-colour HSL clothing palette**, rendered with 16 instanced draw calls along pavements, park paths and the roundabout. Pedestrians hit by the car are **thrown clear**, with throw distance, lift and tumble scaling with impact speed.
- **Driving model** — **40% faster** tuning (top speed 60.2 m/s ≈ 217 km/h, stronger nitrous boost to **95 m/s ≈ 342 km/h** with 14.5 m/s² boost acceleration, 0–100 km/h ≈ 7.2 s, 0–360 km/h speedometer), smooth ramped pedals, brake priority, reverse, speed-sensitive steering, grip-limited cornering and **Space drift** above 6 m/s (handbrake below), **nitrous on Shift or `X`** gated on throttle, and a pure SAT collision solver with restitution, friction and yaw kick against all buildings, trees, fences, props, parked cars, lamps, the lake embankment and the rectangular city limits. A **0.34 m low kerb boundary** around the outer pavement edge keeps the whole car on roads and pavements — grass is not drivable.
- **HUD** — only FPS/HDG/POS/SURFACE counters, 0–360 km/h speedometer with gear/nitro/drift, zoomed minimap, full-map modal and plain `PAUSED` overlay. No racing elements, timers, laps or rivals.
- **Procedural everything** — no runtime assets or network calls: canvas textures, procedural audio (engine, tyre squeal, off-road rumble and a layered nitrous sound with turbo whoosh, turbine whine, valve hiss and low punch), merged static geometry and custom materials.
- **Performance** — ~81 draw calls and ~226k triangles at 1440×900 (down from ~459 calls / ~3.06M tris): static geometry is baked to vertex-coloured unlit meshes, no dynamic shadows, instanced lamps/NPCs preserved. Detects software WebGL (SwiftShader/llvmpipe) and lowers internal render resolution adaptively to hold 60 FPS; hardware rendering stays at full resolution.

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

World coordinates map the main reference map pixels (2496 × 1450) with `mapX(px) = (px - 1248) * 0.561` and `mapZ(py) = (py - 725) * 0.561`; the south-west reference image (1178 × 938) is anchored at the roundabout: `swX(nx) = mapX(122) + (nx - 713) * 0.561`, `swZ(ny) = mapZ(1302) + (ny - 277) * 0.561`. +X is east, +Z is south. Layout positions scale by `LAYOUT_SCALE=0.6`; road/kerb/sidewalk widths additionally multiply by `ROAD_WIDTH_FACTOR=1.5`.

- **Bounds:** x -619.2..420, z -498..711 (1,039.2 × 1,209 m; original layout × `LAYOUT_SCALE=0.6`). `MAP_SCALE=0.3366` for old-map pixels and the south-west trace. West boundary is the lake; stone wall runs along north/east/south, skipping across the lake.
- **Terrain:** 3500 m / 400-segment height field, flat town pad radius 1650 m + 60 m blend (grass at 2.24), fog 200–1200 m, camera far 2800 m. Road/pavement ride height = groundY + 0.13 (2.37); **Ramgarh Taal Road** adds up to 2.4 m of smoothstep causeway height with 24 m ramps near junctions/bounds. A 0.34 m high × 0.24 m wide boundary kerb rings the outer pavement edges, opening only where roads meet and wrapping each junction corner tightly (no missing corner segments).
- **Spawn:** (-396.8514, 189.66), yaw π/2 (**east**) on Sahara Estate Club Road directly in front of **Bharat Mata Mandir** (-396.9, 166.3).
- **Lake:** `LAKE_SHORE` runs from `[-499.2, -498]` north down through the main and south-west shoreline to `[swX(69), 711]` (≈-595.8, 711); `lakeShoreXAt(z)` and `inLake(x, z, margin)` query the shoreline. Water surface at groundY + 0.05, stone embankment + `lake-bank-*` colliders every shoreline segment.
- **Roundabout:** `west-roundabout` at (-379.012, 194.218), centerline radius 6.732 m, half-width 3.15 m, kerb 0.198 m, sidewalk 1.26 m; paved island with planter, central pole and dashed centre circle.
- **Old-city roads:** west spine, NHAI arterial, east spine, Atharav/Janta/Singh/Cluster 4/Lalji/Durga/Bahubali/Cluster 5 loops, Main Boulevard upper/lower carriageways, south spine, east colony roads, Vrindavani Park loop, Malhar roads. The old bottom-left overlap was replaced by the south-west map (Lalji Park trimmed, old south-west loop removed).
- **North-west roads:** `nw-lake-loop` (raised Ramgarh Taal Rd U-loop), extended `north-stub-1/2/3`, `nw-janta-ext`, `nw-top-lane`, `nw-curve-stub`, `nw-tr-stub1/2`; `sw-north-coast` links the raised lake road to the south.
- **South-west & southern roads:** `sw-east-upper`, `sw-east-lower`, `west-spine-link` (reconnects trimmed West Spine to Lalji Park Road), `sw-colony-v988` (Lalji Park Road down to the boulevard), `sw-colony-v1128` (West Spine south to the boulevard), `sw-sahara-west` (roundabout connector merging into `sw-ramgarh`), `sw-ramgarh` (single raised lakeside causeway along Riny Lake), `sw-taxi-loop` + stubs/link/bottom, `sw-v713-south`, `sw-h720` (joins `sw-ramgarh`), `sw-v648`, `sw-south-branch` (smooth loop from `sw-h720` joining `sw-v713-south`), `sw-south-cross`, `sw-south-stub1/2`.
- **Parks (11):** Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Sahara Garden, Durga, Bahubali, Cluster 5, Malhar. All rects are inset 2.2 m from their traced bounds and kept clear of road corridors; each is fenced (`park-fence-<id>-*`) with gates and a `park-sign-<id>` board.
- **Landmarks (13, scaled coordinates):** NHAI office (-32.3, -194.9), Saumya's Sugarplum (-193.9, -41.4), Solarova Energy (-354.1, 7.7), Henry Harvin (280.1, -23.6), HP Children's Academy (244.7, 233.9), Bharat Mata Mandir (-396.9, 166.3), Complex / former 7Taxi (-345.4, 251.4), Sahara Sunset Point (-509.3, 288.8), F.F.P. Play School (-294.8, -318.1), Lake View Studio (-232.9, -473.6), Sahara Estate Cricket Ground (-436.2, 436.9), Sahara Estate Lake View Club & Hotel (-483.0, 558.8), Lake View Swimming Pool (-434.9, 618.7).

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
│   └── Renderer.ts          Three.js renderer, software-renderer detection, adaptive resolution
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
    ├── BreakableLamps.ts    113 instanced breakable lamps (every 10th site)
    ├── NPCs.ts              8 NPC types, 220 walkers, 512-colour palette, car-impact throw
    ├── Environment.ts       Sky, lights, fog, clouds
    └── World.ts             World composition + minimap data + debug getters
tests/
├── game.spec.ts             18 Playwright E2E tests
└── unit/                    driveMath (5), carCollision (5), surface (2), npcImpact (1)
docs/
├── ARCHITECTURE.md          System design, data flow, invariants
└── HANDOVER.md              Status snapshot, audit notes, deferred work
```

## Testing

- `npm run test:unit` — **13/13 passed**: drive math (5, incl. 40% faster 0–100 curve), car collision incl. rectangular city limits and `hitIds` (5), traced layout/lake/parks + consolidated south-west junctions, raised lake road, paved-boundary query & surface classification (2), pedestrian throw scaling (1). `Track`/`Terrain` run headless in Node.
- `npm run test:e2e` — **18/18 passed** on a fresh dev server in Google Chrome 1440×900, clean console: load/HUD/minimap/draw budget + Mandir spawn, low pavement boundary (blocks grass, allows pavement), pedals/brakes with faster tuning, 100–0 km/h braking + reverse, nitrous on Shift and `X` + gating/recharge, Space drift vs handbrake, square/oblique collisions into the roundabout planter + pavement boundary, pause/reset/mute (`N`) + borderless full-map modal on `M`/`Esc`, camera suite/pointer lock/obstruction, stall clamp, resize sync, traced arterial/roundabout/Singh Park/landmarks, breakable lamps (113), pedestrian car impacts (thrown + debug `getNpcs`), traced city tour (11 parks, overhead cluster banner arches + private walled back-to-back cluster plots facing roads, landmarks, buildings incl. 5-storey Malhar-right zone and roundabout pole, road surfaces, local minimap + full-map modal pixels, screenshots), full network road sampling + roundabout drive + pavement boundary before HP Children's Academy + raised Riny Lake causeway with clean road-side boundaries + SW/NW Sahara Estate landmarks & house-style screenshots, quality low, WebGL fallback.
- Verification screenshots (50) are generated into the git-ignored `screenshots/` folder during E2E and were inspected for overlap/layout issues; the layout audit reports 0 building/road, park, lake or bounds overlaps after the exact rounded segment-vs-OBB and rotated SAT clearance checks. Curved roads are miter-extended at every trace vertex in `Track`, the raised Ramgarh Taal Road causeway samples elevation along its centreline so it stays flat across its width, and the duplicated south-west lakeside route was removed so every side road joins one clean network.

## Known limits

- No moving traffic or NPC path avoidance; the map is a uniform 0.6 scale of the traced layout so all fixed world-coordinate assets scale together. pedestrians are hit once via the car OBB and land/remain lying (tumble clamps at 90°; no get-up animation or ragdoll joints). No skid marks/smoke/spark particles, no ghost/replay, key rebinding, GLB vehicle swap, touch controls or gamepad menus.
- Traced building footprints are simplified axis-aligned boxes with procedural Indian-house facade details; contiguous map clusters were guillotine-split and footprints touching road corridors/parks/landmarks/lake were dropped. The south-west overlap replaced the old map's bottom-left content.
- The low pavement boundary means buildings/fences set back behind grass are no longer reachable by driving; grass remains only for park/landmark display and debug teleports. The raised Ramgarh causeway tapers near nearby roads and bounds; its south stretch has no junction to the rest of the network except the northern U-loop connection.
- Lake water is a flat bordered surface with an embankment and shoreline barrier colliders (no swimmable depth/basin); teleporting into the lake places the car on the flat ground under the water mesh.
- The local minimap rotates heading-up; the full-map modal remains north-up. A few minor short dead-end stubs from the reference maps remain as dead ends.
- Audio requires a first key/click gesture.

## License

Private project for Riny Land.
