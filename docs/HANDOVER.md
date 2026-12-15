# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name is `riny-land` v0.6.0 |
| Map | **Real rectangular city (960 × 940 m, overlap-audited)**: bounds x -480..480, z -470..470 with rectangular stone limit wall; 12-street old-town grid + Crescent + inner Ring (R170) + 4 avenues to ±448 + 4 drives + Warehouse Way / Foundry Road + outer grid North Cross / East End / West End / Lake Road; winding **Riny River** with 3 stone-arch bridges; Town Square, central park, Riny Park, East Lake/Northwood/Meadow pond parks; hospital, school, academy, chapel, bandstand; 26 terrace rows / 124 units; 10 warehouses + 70+ city blocks |
| Nature | **900 trees** across 5 species (plane/oak/conifer/blossom/birch), **420 flowering bushes**, **320 flower clusters** |
| People | **8 NPC types**; 512-colour HSL clothing palette; ~197 walkers rendered with 16 instanced draw calls, following bridge/terrain heights |
| Lamps | **692 breakable cast-iron lamps** (2 instanced draw calls), incl. bridges/pond parks/outer grid; hit → collider removed, lamp topples |
| Lighting/HUD | Procedural Web Audio + crash thud; minimal HUD counters, speedometer, **rectangular minimap** (cached bitmap + live player arrow), plain PAUSED card |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **17/17 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 35 verification PNGs in git-ignored `screenshots/` |

## Map overlap audit & fixes (0.9.1)

A geometric audit compared every building collider (178 building/landmark colliders) against all road corridors (old grid, Crescent, inner ring, avenues, drives, outer grid, warehouse roads), the river basin/banks (±21 m from centerline) and all pond basins, plus sampled the river centerline/banks against every road outside bridge footprints.

Findings fixed:
- **River overlapped the inner Ring boulevard** on its south-west arc (no bridge there): river centerline base moved +22 m south (`riverZAt` base 180 → **202**), giving ≥6 m grass clearance between river basin and inner-ring corridor. Bridges and all dependent tests/screenshots now sit at new z values (x=0 → z≈221.9; x=230 → z≈208.4; x=-230 → z≈185.4). Bridge sidewalks widened (3.3 m south / 3.2 m east/west) so bridge decks cover the full road corridor and river banks never touch pavement beside the deck.
- **Warehouses overlapped Warehouse Way / Foundry Road**: loading docks/canopies and yard slabs projected into the road corridor/asphalt. Facade gap raised 0.7 → 3.8 m, yard slab resized to W+4 × D+10 and moved so its front aligns with the dock front behind the pavement line. Corridor penetration dropped from 2.05 m to 0.
- **Hospital** front collider/paving projected 1.9 m into the hospital drive corridor: hospital drive shortened to end at z=23 (from 19) and forecourt slab/PAVED_PLAZAS extended to z=23.
- **Academy** collided with the inner Ring boulevard (0.88 m into asphalt) and its collider had local width/depth swapped: moved inward to (-43, -112), aligned drive-academy along z=-112 ending at x=-29, corrected collider orientation/axes and forecourt plaza/lamp/NPC routes.
- **Square apartments** (west/east of Town Square) overlapped the old grid sidewalk corridors by 2.77 m: building depth reduced 9.0 → 5.8 m (facade unchanged, backs clear of grid corridors by 0.43 m).
- **Chapel** tower protruded 0.92 m into the Crescent outer sidewalk: tower recessed (towerZ = naveD/2 - 1.5), collider resized to the visual footprint, and chapel block shifted 0.8 m further from the road.
- **Outer avenue blocks**: east/west north-side blocks at x=115/-115 overlapped hospital/school drives in asphalt (0.55 / 3.32 m) — removed and x=138/-139 blocks moved to x=142/-142; south-side blocks at x=±138 overlapped the inner-ring sidewalk by 1.08 m — removed (lists now [100,124,187,208] and [-100,-124,-187,-208]).
- **East End block near the shifted river bridge** moved from z=250 to z=258 for clearance.
- Final audit: **0 building/road offenders, 0 building/river offenders, 0 building/pond offenders, 0 river/road samples outside bridge footprints**; `npm run build`, 12/12 unit, 17/17 E2E passed; screenshots 01–35 inspected.

## Latest pass — real rectangular city (no circular map), river, ponds, warehouses

- **No circular map**: replaced circular boundary/wall, circular minimap, circular outer parkway and circular ring canal. City limits are now rectangular `CITY_BOUNDS = {minX:-480,maxX:480,minZ:-470,maxZ:470}` (960 × 940 m), enforced analytically per car corner in `resolveCarCollisions` against `world.bounds`; the stone limit wall is a rectangular perimeter with water gates where the river leaves east/west; the minimap card is rounded-rectangular and maps the whole rectangular city.
- **Winding Riny River**: east-west meandering river `z = 202 + 24 sin((x+60)/95) + 8 sin(x/38+0.8)` from x −476..476, terrain-depressed basin (pads every 14 m, depth 1.8), water ribbon at groundY−0.35, stone bank walls at ±16.5 with copings and chord barrier colliders.
- **Three stone-arch bridges**: South Avenue (x=0, z≈221.9), East End Road (x=230, z≈208.4), West End Road (x=−230, z≈185.4); 68 m long, road half 5.6/5.0, sidewalk 3.3/3.2, arch 2.3 m; cars/NPCs/lamps ride the deck height; single merged mesh + 2 parapet colliders each.
- **Rectilinear outer city grid**: North Cross Road (z=−230, x −448..448), East End Road (x=230, z −420..300), West End Road (x=−230, z −420..440), Lake Road (z=−70, x 230..448) replace the outer circular parkway; 33 new grid-facing blocks + removed ring blocks that conflicted with the river (ring angle 2.02, south avenue blocks z=191/207).
- **Ponds/parks**: East Lake (300,−120 r18), Northwood (−105,−315 r20), Meadow (−280,250 r17, moved clear of river) with basins, water discs, rocks, jetties, signs, flower beds, bank barrier rings, tree groves, NPC loops and lamps.
- **Warehouse district** unchanged: 10 brick/metal warehouses along Warehouse Way (z=300) and Foundry Road (x=260) with docks, roller doors, canopies, signs, silos, chimneys, containers.
- **Nature/minimap**: 900 trees (5 species; scatter inside rectangular bounds inset 40 m), 420 bushes, 320 flowers, 692 breakable lamps. Minimap draws rectangular limits, river, ponds, bridges, all grid/outer/warehouse roads, warehouses and markers.
- **Verification**: 17/17 E2E, 12/12 unit, build passes. Bugs fixed during screenshot review: bridge parapet quad triangulation holes; old canal/ring building positions conflicting with the new river (removed conflicting ring/south-avenue blocks, moved Meadow Pond to −280,250); boundary camera tree clipping handled by inset tree bounds.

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

- Riny Land rebrand, green road corner fix (junction pad winding), detailed roads/pavements, free roam (originally circular boundary, since replaced by rectangular city limits), removal of racing/rivals/LapTracker/race HUD, Space drift vs low-speed handbrake, SAT OBB collisions with restitution/friction/yaw kick, minimal HUD counters + speedometer, procedural crash/off-road audio.
- Startup camera-height interpolation bug fixed (`Car.reset` grounds position before snapshotting `previousPosition`).

## Verification performed

- `npm run build` — passes (only expected Three.js >500 kB advisory).
- `npm run test:unit` — **12/12 passed**: drive math (5), car collisions (5 incl. hitIds), grid/crescent/plaza/ring/avenue surfaces (2).
- `npm run test:e2e` — **17/17 passed** on fresh dev server, Chrome, clean console, including river/bridges/ponds/warehouse district:
  - load/HUD/minimap/draw budget, free roam, pedal ramps/brake priority, 100–0 braking + reverse, nitrous, Space drift vs handbrake, square/oblique collisions + rectangular city limits, pause/reset/mute, full camera suite + pointer lock, stall clamp, resize, Crescent/town square/landmarks, lamp break, expanded city tour (NPCs, plants, hospital, school, academy, Riny Park, avenues, inner ring, outer grid, minimap pixels/update), river/bridge drive/basin/river-wall collision/warehouse screenshots, quality low, WebGL fallback.
- 28 screenshots inspected, including: spawn with minimap/NPCs, town square crowd + RINY LAND mosaic, east/south avenues, outer ring, hospital front/sign, school + court, academy front/sign, Riny Park arch/pond/flowers, outer blocks, crescent mouths, broken lamp, resized HUD.

## Tuning cheat sheet (`src/config.ts` / layout)

| Area | Values |
| --- | --- |
| World | terrainSize 1400, terrainSegments 260, townPadRadius 486, fog 130–620, bounds {minX:-480,maxX:480,minZ:-470,maxZ:470} |
| Track | halfWidth 5.8, kerb 0.22, sidewalk 2.6, roadLift/sidewalkLift 0.13, markingLift 0.008 |
| Road network | Crescent R42 hw4.9; Ring R170 hw6.2; avenues hw5.6; hospital/school drives hw4.2; academy hw3.8; park hw3.4 |
| Car | maxSpeed 43, nitroMaxSpeed 55, engine 3.0, brake 9.5, lateralGrip 10, driftMinSpeed 6, driftLateralGrip 1.45, driftYawBoost 1.3, driftDeceleration 2.3 |
| Collisions | restitution 0.18, tangentialFriction 0.025, frictionMax 0.28, yawFactor 0.011, maxYawKick 0.17 |
| River/bridges | riverZAt(x)=202+24sin((x+60)/95)+8sin(x/38+0.8), x −476..476, water offset −0.35, walls ±16.5; bridges at x=0,230,−230 (z≈221.9/208.4/185.4), halfLength 34, arch 2.3 |
| Ponds | East Lake (300,-120,r18), Northwood (-105,-315,r20), Meadow (-280,250,r17); basin depth 1.8 |
| Roads | Downtown grid 710 m + inner ring R170; avenues to ±448; outer grid North Cross z=-230, East End x=230, West End x=-230, Lake Rd z=-70; Warehouse Way z=300, Foundry Rd x=260 |
| Spawn | (-10, 53.4), yaw π/2 |
| NPCs | 8 types, 512-colour palette, 2–3 per route (~150 total) |
| Plants | TREE_TARGET 900, TREE_MAX_RADIUS 444, BUSH_TARGET 420, FLOWER_TARGET 320 |

## Known limits / intentionally deferred

- NPCs do not collide with the car or avoid one another; they follow fixed sidewalk/park routes (may clip through each other on shared paths).
- Park paths and flower beds in Riny Park are visual only; pond/gazebo use box colliders.
- Skid marks, smoke/sparks, moving traffic, ghost/replay, key rebinding UI, GLB model swap, touch controls and gamepad menus remain out of scope.
- Terrain is flat inside the 486 m pad except river/pond basins; grass height follows terrain, paving stays flat at groundY + 0.13. River banks use chord-box barriers and pond banks use box rings; bridges have box parapet colliders (`blocksCamera=false`), so the camera can pass over low parapets.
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
