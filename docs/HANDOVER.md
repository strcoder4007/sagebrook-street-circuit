# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — third-person open-world city driving; no racing, laps or rivals |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Playwright (dev only) |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — app/package name is `riny-land` v0.6.0 |
| Map | **4× area**: 236 m radius boundary; 12-street old-town grid + Crescent + Outer Ring + 4 radial avenues + 4 drives; Town Square, central park, Riny Park, hospital, school, academy, chapel, bandstand, 26 terrace rows / 124 units, 40+ outer blocks |
| Nature | **520 trees** across 5 species (plane/oak/conifer/blossom/birch), **230 flowering bushes**, **170 flower clusters** |
| People | **8 NPC types** (commuter, shopper, jogger, student, tourist, worker, elder, gardener); 512-colour HSL clothing palette; ~150 walkers rendered with 16 instanced draw calls |
| Lamps | **~205 breakable cast-iron lamps** (2 instanced draw calls); hit → collider removed, lamp topples with fall animation |
| Lighting/HUD | Procedural Web Audio + crash thud; minimal HUD counters, speedometer, **circular minimap** (cached bitmap + live player arrow), plain PAUSED card |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **16/16 passed** in Google Chrome, no console errors/warnings |
| Screenshots | 28 verification PNGs in git-ignored `screenshots/` |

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
- `npm run test:e2e` — **16/16 passed** on fresh dev server, Chrome, clean console:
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
| Spawn | (-10, 53.4), yaw π/2 |
| NPCs | 8 types, 512-colour palette, 2–3 per route (~150 total) |
| Plants | TREE_TARGET 520, TREE_MAX_RADIUS 216, BUSH_TARGET 230, FLOWER_TARGET 170 |

## Known limits / intentionally deferred

- NPCs do not collide with the car or avoid one another; they follow fixed sidewalk/park routes (may clip through each other on shared paths).
- Park paths and flower beds in Riny Park are visual only; pond/gazebo use box colliders.
- Skid marks, smoke/sparks, moving traffic, ghost/replay, key rebinding UI, GLB model swap, touch controls and gamepad menus remain out of scope.
- Terrain is flat inside the 248 m pad (all gameplay area); only the outer visual terrain rolls.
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
