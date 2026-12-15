# Architecture

## Overview

Riny Land is a static Three.js + TypeScript application. `main.ts` creates a `Game` bound to `#game` and (in dev) exposes `window.__game`. `Game` owns the fixed-step simulation, renderer, camera, car, audio, HUD and `World`. `World` composes terrain, environment, road network, traced city district, streetscape, breakable lamps and NPCs.

```
main.ts ──► Game
              ├── InputManager / Gamepad ──► CarController ──► Car (fixed 60 Hz)
              ├── ThirdPersonCamera (uses CollisionQuery, never World)
              ├── GameAudio (procedural Web Audio)
              ├── HUD ──► Minimap (static cached bitmap + player arrow)
              ├── Renderer
              └── World
                    ├── Terrain (height field + flat city pad)
                    ├── Environment (sky, lights, fog, clouds)
                    ├── Track (ROADS + ROUNDABOUTS meshes, surface queries)
                    ├── CityDistrict (parks/signs, landmarks, traced buildings, planters)
                    ├── Streetscape (trees, bushes, flowers, furniture, parked cars, gateway, wall)
                    ├── BreakableLamps (instanced)
                    └── NPCManager (8 types, instanced)
```

## Coordinate system & map trace

- World +X east, +Y up, +Z south. Car local +Z forward, +X left.
- The city is traced from a 2496 × 1450 px reference map screenshot using `mapX(px) = (px - 1248) * 0.561` and `mapZ(py) = (py - 725) * 0.561`. `CITY_BOUNDS = { minX: -700, maxX: 700, minZ: -407, maxZ: 407 }` (1,400 × 814 m).
- `src/world/Layout.ts` is pure data + helpers (no Three.js):
  - `ROAD_TRACES` → `ROADS`: 66 named pixel polylines expanded to 213 `StraightRoadDef` segments (~14.7 km) with local (half 4.9 m, kerb 0.2, sidewalk 1.4) or arterial (5.2 / 0.22 / 2.0) styles.
  - `ROUNDABOUTS`: West Roundabout at (-631.686, 323.697), centerline radius 15.147 m, half-width 5 m.
  - `PARKS` → 10 named parks (Atharav, Janta, Singh, Cluster 4, Vrindavani, Lalji, Durga, Bahubali, Cluster 5, Malhar) with world rects, label centres and `shaded` flags.
  - `LANDMARKS` → NHAI PIU Gorakhpur office, Saumya's Sugarplum, Solarova Energy, Henry Harvin, The Indian Revolutionary School, each with world footprint, sign width and facing.
  - `GATEWAY` → RINY LAND arch on the northern arterial at (-273.8, -382.0), yaw following the road.
  - `distanceToSegment`, `distanceToRoundabout`, `insideCity`, `inPark`, `mapX`, `mapZ`.
- `src/world/mapBuildings.ts` holds 738 traced building footprints as pixel rects `[x, y, w, h, cream]`. The extraction classified building gray/cream pixels on the reference screenshot, decomposed connected clusters (878 raw rects) into ≤64 px rectangles, then filtered against road corridors (incl. pavements), the roundabout, parks, landmark zones and bounds. `CityDistrict` re-checks clearance/bounds at runtime and places 731 buildings.

## Terrain & configuration

`src/config.ts` centralises tuning:
- `world`: `terrainSize 1900`, `terrainSegments 300`, `townPadRadius 850`, `townPadBlend 45`, fog 150–780 m.
- `track`: half width 5.2 (debug/reference), sidewalk 1.4, kerb 0.22, road/sidewalk lift 0.13, marking lift 0.008.
- `car`: spawn (-357.9, -382.1, yaw π/2), handling, nitrous, drift, collision tuning; `camera.far 1900`.

`Terrain` builds one vertex-coloured low-poly height field; `World` passes a single flat pad (`baseTerrainHeight(0,0) = 2.24`) large enough to cover the entire rectangle. Ground/road heights are flat inside the city, rolling hills outside the pad.

## Track

`Track` (Three.js, DOM-safe in Node when `document` is undefined):
- Builds `edges: StreetEdge[]` from `ROADS` (213) and concatenated segments for legacy `closestPoint`/`frameAt`.
- `buildSurfaceMeshes()` renders per road: full-width pavement slab + kerb strips at `roadY - 0.006` (+ tiny lifts), 4 asphalt shading bands at `roadY + (index % 5) * 0.00022`, dashed centre lines (yellow for arterials/Boulevard) at `roadY + markingLift`. Roads are opaque with tarmac/paving canvas textures and vertex colours (textures are null in Node).
- Roundabout: ring pavement/apron, kerb, two asphalt bands, dashed centre circle, grass ring + sand centre disc.
- `surfaceInfoAt(x, z, out)`: checks all `ROADS` (road wins over pavement) then roundabout (ring = road; island and outer apron = pavement); otherwise grass with `terrain.getHeightAt`. Bridge code has been removed (no river/bridges in this map).
- `pavedClearance(x, z)`: minimum signed distance to any road corridor or roundabout outer ring (negative inside paving).
- `dispose()` releases geometry/materials/textures.

## CityDistrict (`src/world/CityBuildings.ts`)

Owns `group`, `colliders`, `cameraColliders`, `reservedBoxes`, `reservedCircles`, `geometries`. `CityKit` supplies shared box/plane/cylinder/cone/prism geometry, cached flat-shaded materials and canvas sign textures. Construction order:
1. **Parks** — lawn plane (green shade), 2.2 m cross paths slightly above the grass, an English/Hindi signboard near the south edge (`park-sign-<id>` collider, `blocksCamera=false`), reserved sign box.
2. **Landmarks** — plinth, body, cornice, roof slab, facade sign mounted on front facade, windows/doors; school adds wings + entrance portico; bakery adds awnings. Colliders `landmark-<name>-<serial>` block camera and cars.
3. **Traced buildings** — converts `MAP_BUILDINGS` to world boxes, checks `footprintClear` (all corners + centre vs every road corridor, roundabout, park and bounds inset), derives 1–4 storeys from footprint area, wall colour/roof from hash, windows on all four facades, doors/awnings on ±Z, flat roof + parapet + roof tank or pitched prism roof, collider `grid-b-<index>-<serial>`.
4. **Roundabout planters** — stone ring, soil disc, flower cones and a `roundabout-planter-*` collider inside the island.
5. `mergeStaticGroup(this.group)` merges all meshes by material.

`footprintClear` and the bounds check are the overlap guard; a geometric audit (building colliders vs all road corridors/parks/bounds) reports 0 unintended offenders.

## Streetscape

`Streetscape` merges all props by material:
- **Trees** (900 target, 5 species): park grove grids (15 m spacing capped to target), street trees on alternating pavements (~34 m spacing), random open-plot/boundary fill. Park/road data comes from `Layout.PARKS` and `track.edges`. Each tree has a trunk collider.
- **Bushes/flowers**: 420 flowering bushes and 320 flower clusters scattered on grass clear of paving/reserved boxes.
- **Street furniture**: benches/bins along selected road edges, pillar boxes, bus shelter + sign on Main Boulevard.
- **Parked cars**: 7 low-poly collidable hatchbacks on quiet kerbs.
- **Gateway**: RINY LAND arch across the northern arterial at `GATEWAY` (post colliders `gateway-post-*`), welcome board near spawn (`welcome-board-*`).
- **Boundary wall**: rectangular stone wall + caps + pillars just outside `CITY_BOUNDS`.

## BreakableLamps

Two `InstancedMesh` (iron body merged geometry, warm glass lantern). Sites: both kerbs of every road segment (38 m spacing, edges ≥20 m), 6 around the roundabout, 5 per park. Each lamp creates a `lamp-<n>` box collider. `World.onCarCollisions` calls `breakFromCollider(id, vx, vz)`, removes the collider from `vehicleColliders`, and `fixedUpdate` integrates the toppling lamp (base pivot, gravity, bounce, rest). ~804 lamps → 2 draw calls.

## NPCs

8 types (`commuter`, `shopper`, `jogger`, `student`, `tourist`, `worker`, `elder`, `gardener`) with merged outfit/body geometry (`vertexColors`), two `InstancedMesh` per type (16 draw calls). Routes: one pavement route per road edge (alternating side, trimmed at ends), roundabout perimeter loop, and three routes per park (internal loop, two cross paths, south promenade). One walker per route (~245) with deterministic speeds, directions, phases and 512-colour HSL outfit palette via `setColorAt`; heights come from `track.surfaceInfoAt` (+4 cm on grass). `fixedUpdate` advances along cumulative route length; no car collision.

## Physics & collisions

- `Car.fixedUpdate(dt, controls, track, colliders, bounds)` integrates pedals, engine/brake, steering, drift, nitrous, surface drag and collision resolution.
- `resolveCarCollisions(kinematics, halfWidth, halfLength, boxes, bounds, tuning, out)` is a pure function (no Three.js/DOM) unit-tested in Node:
  - OBB vs box SAT minimum translation with restitution, tangential friction, yaw kick, and `hitIds` reporting.
  - Rectangular `bounds` clamp: checks all four car corners against `minX/maxX/minZ/maxZ`, picks largest violation, pushes the car inward, reflects normal velocity, applies friction/yaw kick, and reports `map-boundary`.
  - `makeBoxCollider` produces colliders with `cosRotation`/`sinRotation` used by SAT and camera tests.
- `CollisionWorld` checks camera ray vs building boxes (`cameraColliders`, excluding low signs/planters) and terrain height clearance.

## Game loop

`Game.fixedUpdate` (60 Hz fixed steps): handles pause/mute/reset keys, reads `CarController` controls, runs `Car.fixedUpdate`, calls `World.onCarCollisions` to break lamps, updates crash audio, `World.fixedUpdate` (lamps + NPCs). `Game.renderFrame` applies mouse/wheel input, interpolates car position/yaw and wheel/time states into `CarModel.applyState`, updates camera, environment focus, audio listener/engine, renderer and HUD (including minimap arrow). Long stalls are clamped to 5 fixed substeps.

## HUD & Minimap

- `HUD` renders top-right stats (FPS/HDG/POS/SURFACE), bottom-right speedometer (speed, gear, nitro bar, drift indicator), bottom-left minimap canvas, and plain `PAUSED` overlay.
- `Minimap` uses a 512×298 canvas mapped to `CITY_BOUNDS` with uniform scale and rounded aspect in CSS (`aspect-ratio: 512 / 298`). Static background painted once: pale land tint, park rects (shaded/unshaded green + green dot), building footprints from `city.colliders` (light gray; school/landmarks tinted), road sidewalk halos + blue-grey asphalt from `ROADS`, roundabout ring/island, landmark dots, city-limit border, compass N. Each update blits the cache and draws the orange/red player arrow rotated to car yaw.

## Debug API (`window.__game`, DEV only)

Attached in `src/main.ts` only when `import.meta.env.DEV`. `Game.getState()` exposes:
- `car`, `camera`, `input`, `paused`, `audioMuted`.
- `world`: `name: 'Riny Land'`, `bounds`, `edgeCount` (213), `roadHalfWidth` (5.2), `roadY`, `terraceRows` (0), `townhouseUnits` (0), tree/bush/flower counts and species, parkedCarCount (7), lampCount (~804), brokenLamps, npcCount (~245), npcTypes (8), uniqueClothingColors, clothingPaletteSize (512), cameraColliderCount (~736), vehicleColliderCount (~2497), terrain heights, spawn.
- `renderer`: calls (~369), triangles (~2.38M), size, pixelRatio, quality.
- Methods: `teleportCar(x, z, { yaw?, speed?, nitro? })`, `resetCar()`, `getColliders()`, `setCamera(orbitOffset?, elevation?, distance?)`, `getCarScreenPosition()`.

## Testing

- Unit (`tests/unit/*.test.ts`, Node test runner with native TS stripping, explicit `.ts` imports in Node-tested files): `driveMath` (5), `carCollision` (5, SAT + rectangular bounds + `hitIds`), `surface` (2, dense network/bounds + road/pavement/grass/roundabout classification). `Track`/`Terrain` run headless (no canvas textures).
- E2E (`tests/game.spec.ts`, Playwright/Chrome 1440×900, one worker): 17 tests covering HUD/minimap layout, free roam, pedals/braking/nitrous/drift, collisions + city bounds, pause/reset/mute, camera suite + pointer lock + obstruction, stall clamp, resize sync, traced street/roundabout/park/landmarks, breakable lamps, traced city tour with screenshots, full road-network surface sampling + roundabout drive + school collision, quality low, WebGL fallback. Tests import `Layout.ts` directly for coordinates/park/road names.

## Performance

- Static merge by material in `CityDistrict` and `Streetscape`; lamps and NPCs instanced; car body merged separately.
- Typical full-city scene: ~369 draw calls, ~2.38M triangles at 1440×900, 60 FPS in test Chrome; scene construction ~2–3 s.
- Textures: 3 procedural canvas textures for roads/paving + sign canvases; no runtime asset requests.
