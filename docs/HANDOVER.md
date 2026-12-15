# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name is `riny-land` v0.6.0 |
| Map | **4× previous city (472 m radius)**: 12-street old-town grid + Crescent + Outer Ring (R170) + Outer Parkway (R375) + 4 avenues to ±448 + 4 drives + Warehouse Way / Foundry Road; ring canal (R250) with 4 stone-arch bridges; Town Square, central park, Riny Park, East Lake/Northwood/Meadow pond parks; hospital, school, academy, chapel, bandstand; 26 terrace rows / 124 units; 10 warehouses + 60+ city blocks |
| Nature | **900 trees** across 5 species (plane/oak/conifer/blossom/birch), **420 flowering bushes**, **320 flower clusters** |
| People | **8 NPC types**; 512-colour HSL clothing palette; ~207 walkers rendered with 16 instanced draw calls, following bridges/terrain heights |
| Lamps | **438 breakable cast-iron lamps** (2 instanced draw calls), incl. bridges/pond parks; hit → collider removed, lamp topples |
| Lighting/HUD | Procedural Web Audio + crash thud; minimal HUD counters, speedometer, **circular minimap** (cached bitmap + live player arrow), plain PAUSED card |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **17/17 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 35 verification PNGs in git-ignored `screenshots/` |

## Latest pass — 4× larger map with canal, bridges, ponds, warehouses

- **4× map size again**: boundary radius 236 → **472 m**; terrain 1400 m / 300 segments, town pad 486 m, fog 130–620 m, camera far 1500, boundary wall 472.35 m (240 segments / 64 pillars). Core city stays intact; outer districts fill the annulus.
- **Ring canal (Riny Waterway)**: R250 canal with terrain-depression basin (48 negative pads, depth 1.8), water annulus 230–270 at groundY−0.35, stone embankment walls at R224/R276 with copings, skipped at bridges, plus 112 barrier colliders (vehicle-only).
- **Four stone-arch bridges** (`Bridges.ts`): E/W at (±243.87, 55), N/S at (0, ±250); 68 m long, road half 5.6, sidewalks 1.9, arch 2.3 m. Deck/parapets/posts/piers/markings baked into one vertex-coloured mesh (single draw call) + 2 parapet colliders per bridge. `Track.surfaceInfoAt` exposes bridge deck heights; cars, camera, NPCs and lamps all ride the arch.
- **Outer Parkway ring** at R375 (second curved boulevard) with 120 street trees, lamps, sidewalk NPC routes, 21 new blocks inside/outside the parkway, plus extended avenue terraces to ±436.
- **Ponds/parks**: East Lake Park (300,-120 r18), Northwood Park (-105,-315 r20), Meadow Park (-270,195 r17) with terrain basins, water discs, rocks, wooden jetties, flower beds, RINY LAND park signs, bank-barrier rings, reserved tree circles, NPC walking loops and lamp posts.
- **Warehouse district**: 10 warehouses along Warehouse Way (z=300, x 25..310) and Foundry Road (x=260, z 300..386): brick gabled & corrugated metal variants, loading docks, three roller doors, hazard bollards, canopies, high windows, signs (Freight Depot/Storage/Brewery/Mill/Logistics), side offices, rear silos/chimneys, stacked containers, yard slabs; colliders + tree reservations.
- **Minimap** now draws the canal ring, three ponds + park halos, all rings/avenues/warehouse roads, stone bridge icons, warehouses and a `W` marker.
- **Nature**: 900 trees (5 species), 420 bushes, 320 flowers; scatter rejects water basins and keeps trees inside R444 for clean boundary camera views. 438 breakable lamps.
- **NPC height handling**: route y resampled via `surfaceInfoAt` each fixed step → walkers climb bridge decks and follow pond-park grass.
- **Verification**: 17/17 E2E (new bridges/canal/ponds/warehouse test + screenshot inspection), 12/12 unit, build passes; 35 screenshots inspected. Bugs fixed during screenshot review: bridge parapet triangulation holes (wrong quad vertex order), meadow pond screenshot/block conflict (moved inner parkway block from 2.45 to 2.72 rad).

## What changed in this pass (city expansion, NPCs, minimap, plants)

1. **More detailed & more trees / plants**
   - Tree target raised from 104 → **520** with five species built from merged primitives: plane, oak (dense 7-blob canopy), conifer (4 stacked cones), blossom (pink/cream canopy), birch (white ringed trunk). Trunks, root flares and angled boughs added; avenue/ring street trees set into pavements; max radius 216 m leaves a 20 m boundary lawn so boundary camera views stay clear of canopies.
   - Added **230 flowering bushes** and **170 flower clusters** (stems + blooms), plus park flower beds and existing plaza planter trees.
2. **Breakable lamp posts**
   - `src/world/BreakableLamps.ts`: ~205 lamp sites along grid streets, Crescent, avenues, drives, ring, square, park and forecourts. Two `InstancedMesh` (body + lantern) = 2 draw calls. Each lamp owns a `lamp-<n>` collider; `resolveCarCollisions` now reports `hitIds`, `World.onCarCollisions` splices the collider out and triggers a base-pivot fall animation (pre-impact velocity direction, gravity, bounce) updated in `fixedUpdate`.
3. **Junction footpath overflow fixed**
   - Root cause: full-length pavement/kerb strips crossed perpendicular carriageways at junctions and higher pavement geometry covered road surfaces. Fix: trim grid pavements to `[hw, L-hw]` with L-shaped corner aprons and closed-side kerb risers; cut south/north pavements at crescent/north-avenue mouths; add curved outer/inner mouth aprons; layer all pavements at `roadY - 0.004` below roads (`roadY..+0.0019`) and markings (`+0.008`). Verified in junction, crescent mouth and town-square screenshots.
4. **Much larger, detailed city (4× area)**
   - Config: boundaryRadius 118 → **236** (area ×4), town pad 248 m, terrain 920 m / 240 segments, fog 86–330 m, wall 236.35 m with 168 segments + 48 pillars.
   - `Layout.ts` is now the single map data source. New roads: **Outer Ring** (R 170, half-width 6.2), East/West avenues along z=55, North/South avenues along x=0, hospital/school/academy/park drives, plus existing curved Crescent. `Track.ts` renders these into the road/pavement/marking meshes and classifies them in `surfaceInfoAt`/`pavedClearance`. Row gaps carved for Crescent mouths, square entrance and North Avenue (26 rows / 124 units).
   - New buildings in `CityBuildings.ts`: **Riny Land Hospital** (H emblem, teal ribbons, canopy, helipad, emergency wing, forecourt), **Riny Land School** (bellcote, sports court, forecourt), **Riny Land Academy**, **Riny Park** (pond, gazebo, paths, flower beds, arch sign), **40+ outer city blocks** along avenues and outside the ring with balconies/shopfronts/signs (`RINY LAND PHARMACY/MARKET/RECORDS/CYCLES/TEA ROOM/HARDWARE/TAILOR`).
   - Crescent blocks shifted so slot 3 is open for South Avenue; chapel moved to slot 2.
   - Road height simplification: `roadLift = sidewalkLift = 0.13` (pavements no longer 8 cm above roads; cars float/sink ≤ 4 mm against visual layers).
5. **RINY LAND written around town**
   - Already: gateway arch, welcome board, Town Hall frieze, Riny Tower rooftop signs, town-square mosaic, park arch, chapel plaque, shop signs, plus new hospital/school/academy signs.
6. **NPCs (8 types, 512-colour clothing palette)**
   - `src/world/NPCs.ts`: 8 distinct low-poly people built from merged primitives (outfit geometry tinted per instance via `instanceColor`; body/skin/hair/accessories vertex-coloured). 512-colour HSL palette, random per-NPC assignment, ~150 walkers on ~60 routes (grid pavements, Crescent, plaza loops/cross-walks, central park, avenues/drives, ring, Riny Park, forecourts) with fixed-step ping-pong/loop movement, stride poses and bob/sway.
7. **Minimap**
   - `src/ui/Minimap.ts`: circular 512×512 canvas bottom-left; static city painted once offscreen (land, parks/pond/plaza, sidewalks+asphalt+centre hints, building footprints colour-coded by landmark id, H/S/A/P/T markers, boundary, compass N) then blitted with a live orange player arrow. Redraw only when position/yaw changes meaningfully.
8. **Quality / optimisation / bug fixes found through screenshot review**
   - Merged static city/streetscape/terrace meshes; instanced lamps + NPCs; cached minimap bitmap; ~534 draw calls and ~1.46M triangles at 60 FPS in test Chrome.
   - Fixed trees overhanging the map boundary wall (max tree radius 216 m) after screenshot `09-boundary.png` showed the chase camera inside a canopy at the wall.
   - Added paved plaza regions (`PAVED_PLAZAS`) so cars ride correctly on hospital/school/academy forecourts instead of sinking 14 cm into the visual slab.
   - Fixed minimap test Canvas2D warning by reading pixels once.

## Previous pass (open-world pivot, still current)

- Riny Land rebrand, green road corner fix (junction pad winding), detailed roads/pavements, free roam + circular boundary + stone wall, removal of racing/rivals/LapTracker/race HUD, Space drift vs low-speed handbrake, SAT OBB collisions with restitution/friction/yaw kick, minimal HUD counters + speedometer, procedural crash/off-road audio.
- Startup camera-height interpolation bug fixed (`Car.reset` grounds position before snapshotting `previousPosition`).

## Verification performed

- `npm run build` — passes (only expected Three.js >500 kB advisory).
- `npm run test:unit` — **12/12 passed**: drive math (5), car collisions (5 incl. hitIds), grid/crescent/plaza/ring/avenue surfaces (2).
- `npm run test:e2e` — **17/17 passed** on fresh dev server, Chrome, clean console, including bridges/canal/ponds/warehouses:
  - load/HUD/minimap/draw budget, free roam, pedal ramps/brake priority, 100–0 braking + reverse, nitrous, Space drift vs handbrake, square/oblique collisions + 236 m boundary, pause/reset/mute, full camera suite + pointer lock, stall clamp, resize (stats/cluster/minimap non-overlap), Crescent/town square/landmarks, lamp break, expanded city tour (NPCs, plants, hospital, school, academy, Riny Park, ring, avenues, outer blocks, minimap pixels/update), quality low, WebGL fallback.
- 28 screenshots inspected, including: spawn with minimap/NPCs, town square crowd + RINY LAND mosaic, east/south avenues, outer ring, hospital front/sign, school + court, academy front/sign, Riny Park arch/pond/flowers, outer blocks, crescent mouths, broken lamp, resized HUD.

## Tuning cheat sheet (`src/config.ts` / layout)

| Area | Values |
| --- | --- |
| World | terrainSize 920, terrainSegments 240, townPadRadius 248, fog 86–330, boundaryRadius 236 |
| Track | halfWidth 5.8, kerb 0.22, sidewalk 2.6, roadLift/sidewalkLift 0.13, markingLift 0.008 |
| Road network | Crescent R42 hw4.9; Ring R170 hw6.2; avenues hw5.6; hospital/school drives hw4.2; academy hw3.8; park hw3.4 |
| Car | maxSpeed 43, nitroMaxSpeed 55, engine 3.0, brake 9.5, lateralGrip 10, driftMinSpeed 6, driftLateralGrip 1.45, driftYawBoost 1.3, driftDeceleration 2.3 |
| Collisions | restitution 0.18, tangentialFriction 0.025, frictionMax 0.28, yawFactor 0.011, maxYawKick 0.17 |
| Canal/bridges | canal R250, water 230–270, walls 224/276, water offset −0.35; bridge halfLength 34, arch 2.3, road half 5.6, sidewalk 1.9 |
| Ponds | East Lake (300,-120,r18), Northwood (-105,-315,r20), Meadow (-270,195,r17); basin depth 1.8 |
| Warehouse roads | Warehouse Way z=300 x25..310; Foundry Road x=260 z300..386; half-width 5.0 |
| Spawn | (-10, 53.4), yaw π/2 |
| NPCs | 8 types, 512-colour palette, 2–3 per route (~150 total) |
| Plants | TREE_TARGET 900, TREE_MAX_RADIUS 444, BUSH_TARGET 420, FLOWER_TARGET 320 |

## Known limits / intentionally deferred

- NPCs do not collide with the car or avoid one another; they follow fixed sidewalk/park routes (may clip through each other on shared paths).
- Park paths and flower beds in Riny Park are visual only; pond/gazebo use box colliders.
- Skid marks, smoke/sparks, moving traffic, ghost/replay, key rebinding UI, GLB model swap, touch controls and gamepad menus remain out of scope.
- Terrain is flat inside the 486 m pad except canal/pond basins; grass height follows terrain, paving stays flat at groundY + 0.13. Canal/pond barriers are box rings (approximate circles); bridges have box parapet colliders (`blocksCamera=false`), so the camera can pass over low parapets.
- GitHub repo URL/local folder still use the old `sagebrook-street-circuit` slug; app/package/docs branding is Riny Land.
- `window.__game` debug API and `screenshots/` are DEV/test surfaces.

## Commands

```bash
npm install
npm run dev
npm run build
npm run test:unit
npm run test:e2e
```

Node 24 recommended (22.18+ for native TS type stripping in `node --test`); E2E uses installed Google Chrome (`channel: 'chrome'`).
