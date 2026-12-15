# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name `riny-land` v0.11.0 |
| Map | **Traced real-city layout (1,732 × 1,102 m)**: bounds x -1032..700, z -407..695; west boundary is a north-south lake (`LAKE_SHORE`, water mesh, stone embankment + 28 `lake-bank-*` colliders); 373 road segments (~17.6 km) across the main traced city and the south-west **Sahara Estate** extension; West Roundabout (11.22 m centreline radius); 11 fenced named parks; 8 signposted landmarks; 710 placed traced buildings (679 main + 31 south-west) |
| Nature | **900 trees** across 5 species, **420 flowering bushes**, **320 flower clusters** |
| People | **8 NPC types**; 512-colour HSL palette; ~298 walkers in 16 instanced draw calls |
| Lamps | **908 breakable cast-iron lamps** (2 instanced draw calls); hit → collider removed, lamp topples |
| HUD | Minimal counters, speedometer, **zoomed local minimap** (280 × 163 m window around the car), **borderless full-map modal on M/Esc**, PAUSED overlay |
| Controls | Shift **or X** nitrous, M full map, Esc close map, **N** mute (mute moved off M) |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **17/17 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 41 verification PNGs in git-ignored `screenshots/` |

## Latest pass — west lake, south-west Sahara Estate extension, park fences, controls, minimap/modal

**West-boundary lake**
- Expanded `CITY_BOUNDS` to `{ minX: -1032, maxX: 700, minZ: -407, maxZ: 695 }` (1,732 × 1,102 m).
- `LAKE_SHORE` (31 world points) runs from `[-762, -407]` north down the old coast and joins the south-west screenshot's curved shoreline to `[-863.4, 695]`. `lakeShoreXAt(z)` interpolates and `inLake(x, z, margin)` tests points.
- `CityDistrict.buildLake()` renders a teal water triangle strip from `minX` to the shoreline at `groundY + 0.05`, plus a stone embankment/coping ribbon and 28 `lake-bank-*` colliders (blocksCamera=false, reserved so trees/lamps avoid the shore). The west stone wall was removed; north/south wall segments and pillars skip lake portions. Trees/bushes/flowers/lamps reject lake positions.
- Driving west anywhere stops at the shoreline embankment; the analytic `minX` boundary remains at the far lake edge as a fallback.

**South-west map (added to the SW roundabout area)**
- New map transform anchored at the existing roundabout: `swX(nx) = mapX(122) + (nx - 713) * 0.561`, `swZ(ny) = mapZ(1302) + (ny - 277) * 0.561` (screenshot 1178 × 938).
- Old bottom-left overlap (old px x<588, py>1024) was replaced: 57 old building rects dropped, old west spine south stub and old south-west loop removed, old west-spine-lower tail bent to meet the new colony lane, old main-upper/lower trimmed and joined to `sw-east-upper/lower`, Lalji Park trimmed and fenced (max old py 990), old roundabout replaced by the smaller screenshot roundabout (radius 11.22 m, half-width 3.5 m).
- `SW_ROAD_TRACES` adds 19 named road traces: `sw-north`, `sw-east-upper`, `sw-east-lower`, `sw-north-colony`, `sw-colony-v988`, `sw-colony-v1128`, `sw-sahara-west`, `sw-sahara-main`, `sw-ramgarh`, `sw-taxi-loop` + `sw-taxi-stub-left/right` + `sw-taxi-bottom` + `sw-taxi-link`, `sw-v713-south`, `sw-h720`, `sw-v648`, `sw-south-branch`; `sw-north-coast` extends Ramgarh Taal Road north along the lake. `ROADS` is now 373 segments.
- New landmarks: `landmark-bharat-mata` (temple with stepped shikhara/finial, -661.4, 255.3), `landmark-7taxi` (cream/blue two-storey stand inside the taxi loop, -575.6, 419.1), `landmark-sahara-sunset` (stone viewing deck + bench + sign on two posts, -848.8, 481.3).
- Traced buildings from the south-west screenshot: 80 decomposed rects filtered (≥8 px sides, ≥120 px², label/icon zone removal, road/lake/landmark/park/bounds clearance) → 31 rects in `swBuildings.ts`, built as `grid-sw-*` with the same multi-storey windows/doors/roofs pipeline. Main `mapBuildings.ts` re-filtered to 679 rects (old overlap removed).

**Parks & boundaries**
- 11th park added: **Sahara Garden** (small shaded pocket park at the south-west map's north-east corner, `space: 'sw'` rect in SW pixels).
- All 11 park rectangles were re-verified/shrunk (uniform 0.5 m steps) until every boundary sample and interior grid point is ≥0.35 m clear of every road corridor and the roundabout — fixes previous corridor overlaps (e.g. Janta, Singh, Lalji, Malhar).
- `buildParkFence()` adds a hedge-and-stone perimeter fence inset 0.9 m inside each lawn, with corner and gate-jamb pillars and gate openings at the four path ends; the south gate widens around the sign board. 88 `park-fence-<id>-<n>` colliders (blocksCamera=false) let cars enter through gates only.
- Park signs remain `park-sign-<id>`, blocksCamera=false.

**Controls**
- `InputManager`: `nitrous: ['ShiftLeft','ShiftRight','KeyX']`; `mute: ['KeyN']`; new `map: ['KeyM']` and `mapClose: ['Escape']`.
- `Game.fixedUpdate`: handles mute, then map toggle/close; while `mapOpen` the fixed update returns early (pauses simulation). `GameDebugState` and `HudState` include `mapOpen`.

**Minimap & full-map modal**
- `Minimap` rewritten: paints one 1600×1018 full-city bitmap (lake, 11 parks, road halos/asphalt, roundabout, building footprints, landmark dots).
- The HUD minimap canvas (512×298) now draws only a 280 × 163 m north-up crop centred on the car (player arrow at centre, local N marker), updating when the car moves/turns.
- Pressing `M` opens `.map-modal` (`data-map-modal`), a borderless full-screen dark backdrop with a single canvas (`data-fullmap`, 1600×1018) showing the complete map with park names, landmark names, `Riny Lake` label and the player marker. Canvas/modal have border 0, radius 0, shadow none. `M` or `Esc` closes and resumes simulation. HUD/Game debug state expose `mapOpen`.

**Ride/physics additions**
- `Track.addRoundabout` ring/island/marking triangle winding was corrected to face up (the roundabout ring was previously back-face culled from the chase camera); `CityDistrict.buildLake` water winding also faces up.
- New road styles `SW_LOCAL` (3.9/0.2/1.2) and `SW_ARTERIAL` (4.6/0.22/1.6).
- Config: terrain 2900 m / 360 segments, flat pad radius 1290 + 60 blend, fog 180–1000, camera far 2400.
- Counts after pass: trees 900, bushes 420, flowers 320, lamps 908, NPCs 298, vehicle colliders 2700 (679 grid-b, 31 grid-sw, 8 landmark/test, 88 fences, 11 signs, 28 lake banks, 1 planter, 900 trees, 908 lamps, props/cars/gateway/boards), camera colliders 717, ~376 draw calls, ~2.77M triangles, 60 FPS test Chrome, load ~2–3 s.

**Verification**
- Geometric audit: 0 building/road, building/park, building/lake or out-of-bounds offenders; 0 park-fence/road offenders.
- `npm run build` passes; `npm run test:unit` 12/12; `npm run test:e2e` 17/17 fresh server clean console.
- New tests/assertions: X nitrous boost, N mute, M modal borderless styles/visibility/pause + Esc close, fence colliders for all 11 parks, lake-bank/lake water pixels in full map, road-network surface sampling including all 373 segments, roundabout drive, school collision, lake shoreline stop, SW landmarks/screenshots.
- 41 screenshots generated (new: 35-riny-lake, 36-sw-roundabout, 37-bharat-mata-mandir, 38-7taxi, 39-sahara-sunset, 40-park-boundary, 41-full-map) and inspected.

## Known limits / deferred work

- No moving traffic, NPC–car collision/path avoidance, skid marks/smoke/sparks, replay, key rebinding, GLB vehicle, touch controls or gamepad menus.
- Traced buildings are simplified axis-aligned boxes; the old main-map south-west content was intentionally replaced by the south-west screenshot trace. Landmark/UI-label artefacts were filtered out of the south-west building extraction.
- Lake water is a flat bordered surface slightly above ground with shore embankment/barriers (no swimmable basin); teleporting into the lake leaves the car on flat ground under the water surface.
- Minimap is strictly north-up; full-map modal pauses simulation while open (M/Esc).
- Audio requires a first key/click gesture; build warns about the Three.js chunk (>500 kB) — expected.

## Key files quick reference

- `src/world/Layout.ts` — pixel transforms (`mapX/mapZ/swX/swZ`), `CITY_BOUNDS`, `ROAD_TRACES` + `SW_ROAD_TRACES` → `ROADS`, `ROUNDABOUTS`, `PARKS` (11), `LANDMARKS` (8), `LAKE_SHORE`/`lakeShoreXAt`/`inLake`, `GATEWAY`.
- `src/world/mapBuildings.ts` (679 rects), `src/world/swBuildings.ts` (31 rects).
- `src/world/Track.ts` — road/roundabout meshes and surface queries.
- `src/world/CityBuildings.ts` — fenced parks/signs, landmarks (incl. temple/taxi/viewpoint), traced buildings, lake water/bank, planter, overlap guard.
- `src/world/Streetscape.ts` — trees/bushes/flowers, furniture, parked cars, gateway, welcome board, lake-aware boundary walls.
- `src/world/BreakableLamps.ts`, `src/world/NPCs.ts`, `src/world/World.ts`.
- `src/input/InputManager.ts`, `src/core/Game.ts`, `src/ui/HUD.ts`, `src/ui/Minimap.ts`, `src/style.css`.
- `tests/game.spec.ts`, `tests/unit/surface.test.ts`.
