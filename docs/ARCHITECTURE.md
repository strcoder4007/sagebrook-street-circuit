# Architecture

Riny Land is a single-page Three.js open-world driving game composed of small systems that each own one concern. Vehicle physics, input, camera, HUD (including the minimap), audio, world generation, breakable lamps, NPCs and collision queries communicate through small data contracts and can change independently.

## System map

```text
InputManager ──► CarController ──► CarControls
                                     │
                                     ▼
World (Terrain, Track, Terraces, CityDistrict, Streetscape, BreakableLamps, NPCs) ──► surfaceInfoAt / vehicleColliders / bounds
                                     │
                                     ▼
Game.fixedUpdate ──► Car.fixedUpdate ──► carCollision.resolveCarCollisions (pure)
       │                     │
       │                     └─► impact / collisionImpact ──► GameAudio.playCrash
       │
Game.renderFrame ──► Car.syncModel(alpha, frameDt) ──► CarModel.applyState
       ├──► Minimap.update(x, z, yaw) (via HUD)
       ├──► ThirdPersonCamera.update(..., CollisionQuery)
       ├──► World.updateEnvironment / GameAudio.update
       ├──► Renderer.render
       └──► HUD.update(HudState)
```

## Frame loop and orchestration (`src/core/Game.ts`)

`GameLoop` drives a fixed 60 Hz simulation (`CONFIG.loop.fixedDelta = 1/60`, max frame time 0.1 s, max 5 sub-steps) and renders with an interpolation `alpha`. A long stall is clamped, not replayed.

`Game.fixedUpdate(dt)`:

1. `M` toggles audio mute.
2. `R` resets the car to `world.spawn` (gateway) at rest, snaps the camera and ends the step.
3. `P` toggles pause. While paused, the simulation freezes and only HUD rendering continues (with a `PAUSED` card).
4. `CarController.update()` merges keyboard/gamepad into `CarControls`.
5. `Car.fixedUpdate(dt, controls, track, vehicleColliders, bounds)` runs.
6. `world.onCarCollisions(car.collisionIds, incomingVelocity)` breaks any hit lamp and removes its collider.
7. If `car.collisionImpact > 1.2 m/s` and a 0.22 s cooldown elapsed, `GameAudio.playCrash(...)` fires.
8. `world.fixedUpdate(dt)` advances falling lamps and walking NPCs.

`Game.renderFrame(frameDt, alpha)`:

1. Consume mouse drag/pointer-lock movement and wheel zoom; feed `ThirdPersonCamera`.
2. `Car.syncModel(alpha, frameDt)` interpolates pose and visual state.
3. Interpolated car position feeds camera pivot, environment follow point and HUD position.
4. `ThirdPersonCamera.update(...)` runs with speed, nitro, look-back, `car.impact`, `world.collisionWorld`.
5. `GameAudio.update(...)` gets speed/throttle/lateral slip/nitro/off-road state.
6. `Renderer.render(...)`, then `HUD.update(buildHudState())`, which also calls `Minimap.update(x, z, yaw)`.

There is no countdown, race clock, lap tracker, ranking, rival, finish overlay or `localStorage` best-lap persistence. `src/race/` and `src/car/Rival.ts` were removed.

## Input (`src/input/InputManager.ts`, `src/car/CarController.ts`)

`InputManager` converts raw browser events into named actions: `accelerate`, `brake`, `steerLeft`, `steerRight`, `nitrous`, `drift`, `pause`, `reset`, `lookBack`, `mute`. `bind(action, ...codes)` replaces bindings. Pointer lock on click (under 5 px movement) or click-drag fallback orbits the camera; wheel deltas are clamped to ±240/event. Window blur/tab hide clears pressed and transient state.

`CarController` produces numeric `CarControls { throttle, brake, steer, drift, nitrous }`: keyboard gives 0/1 throttle/brake, ±1 steer and booleans; a standard-mapping gamepad contributes analog RT/LT triggers, dead-zoned left-stick steering, A drift and X/B nitrous. `Car` never touches input directly.

## Vehicle physics (`src/car/Car.ts`, `src/car/driveMath.ts`)

State: `position`, previous position, `yaw`, signed longitudinal `speed`, world `velocityX`/`velocityZ`, `lateralSpeed`, `steeringAngle`, wheel spin, `throttleAmount`/`brakeAmount`, nitro tank/timer, `drifting`, `surface`, `impact`, `collisionImpact`, `collisions`, and `previousVisual`/`currentVisual` snapshots. `speed` is the velocity component along the nose.

Each fixed step:

1. **Pedals:** `throttleAmount` and `brakeAmount` ramp through `pedalStep` (rise 0.22 s / 0.14 s, faster fall). When both pedals are down, brake wins (`throttlePedal = 0`).
2. **Steering:** speed-sensitive lock from `maxSteerAtSpeed(speed, maxSteerAngle, lateralAccelLimit, wheelbase)` (lateralAccelLimit 26 m/s² → about 5° at 30 m/s). Lock approaches the target with `steerSharpness` and returns with `steerReturnSharpness`.
3. **Yaw:** `yawRate = (v / wheelbase) × tan(steer) × yawBoost`; `yaw += yawRate × dt`. `yawBoost` is `driftYawBoost` while drifting, else 1.
4. **Momentum re-projection:** existing world velocity is projected onto the new heading's forward/right axes:
   - `vLong = velocityX·fx + velocityZ·fz`
   - `vLat = velocityX·rx + velocityZ·rz`
   where `forward = (sin yaw, cos yaw)` and `right = (-cos yaw, sin yaw)`. Turning the nose converts longitudinal speed into lateral slip.
5. **Longitudinal forces:** throttle adds `engineAccelAtSpeed` (3.0 m/s² at rest, tapering with `(1 - (v/maxSpeed)²)`), brake applies 9.5 m/s² forward or reverse thrust when nearly stopped, coasting applies `coastDeceleration + coastDrag·v²`. Grass adds `offRoadDrag` (0.7 m/s²). Nitrous adds `nitroAccelAtSpeed`, requires throttle > 0.05, brake ≤ 0.01, tank > 0 and forward-ish motion; it drains over 4.5 s and recharges over 16 s after a 1.2 s delay only while Shift is released. Speed is clamped to `[-reverseMaxSpeed, nitroMaxSpeed]`; zero crossings are snapped when no pedal is engaged so coasting stops cleanly.
6. **Lateral grip:** `vLat *= exp(-grip × dt)` where `grip = lateralGrip (10)` normally, `lateralGrip × 0.85` on grass, or `driftLateralGrip (1.45)` while drifting. Small lateral speeds snap to zero.
7. **Integrate:** velocity is rebuilt from the new heading and `position.x/z += velocity × dt`.
8. **Collisions:** the car is resolved against every static box collider and the rectangular city limits (see below); position, yaw and world velocity are written back and `speed`/`lateralSpeed` are recomputed in the car frame.
9. **Surface height:** `track.surfaceInfoAt(x, z, out)` returns `road`, `pavement` or `grass` plus height. Surface transitions add a small `impact` bump, and `position.y` damps to the surface height (rate 20/s).

### Drift

Space sets `controls.drift`. Above `driftMinSpeed` (6 m/s) the car enters drift mode: `drifting = true`, lateral grip drops from 10 to 1.45, braking deceleration is replaced by `driftDeceleration` (2.3 m/s²), steering lock is multiplied by `driftSteerBoost` (1.22), and yaw rate by `driftYawBoost` (1.3). Momentum therefore keeps carrying the car along its old direction while the nose rotates, producing measurable lateral velocity (`lateralSpeed`) and tyre squeal. Below 6 m/s the same key applies `lowSpeedHandbrakeDecel` (5.5 m/s²) as a handbrake and does not set `drifting`. `speed` remains the signed longitudinal component, not total speed.

### Visual interpolation

At the start of each fixed step `previousVisual` copies `currentVisual`; at the end new numeric/flag state is captured. In `renderFrame`, `Car.syncModel(alpha, frameDt)` lerps position, yaw (`lerpAngle`), speed, steering, wheel spin, accelerations and time, picks booleans at alpha ≥ 0.5, and calls `CarModel.applyState(state, frameDt)`. `CarModel` damps body pitch/roll there with the real frame delta, so wheels, steering and lean stay smooth at 120/144 Hz. `Car.reset` grounds `position.y` **before** copying `previousPosition`, so the first interpolated frame starts at the correct surface height.

## Collisions (`src/physics/carCollision.ts`, `src/world/World.ts`, `src/world/Streetscape.ts`)

`World.vehicleColliders` is assembled from:
- the 26 terrace row segment boxes (same boxes used for camera obstruction),
- every `CityDistrict` collider: Town Hall, clock tower, Riny Tower, square apartments, Crescent blocks + chapel, bandstand, fountain, planters, hospital, school, academy, Riny Park pond/gazebo/arch posts and 40+ outer city blocks,
- `Streetscape` props: 520 tree trunks, benches, bins, post boxes, bollards, bus shelter/sign, gateway posts, welcome board, 7 parked cars,
- 205 breakable lamp colliders (removed individually when broken).

The resolver also collects `hitIds` (collider ids that produced an impulse) so the world can react (lamp breakage).

`resolveCarCollisions(kinematics, halfWidth=1.02, halfLength=2.72, boxes, bounds, tuning, out)` is a pure function (no Three.js/DOM) unit-tested in Node:

1. Broad-phase reject by bounding radius.
2. SAT over 4 axes (car forward, car right, box local X, box local Z). If all overlap, push the car out along the **minimum translation vector** plus `collisionSlop`.
3. Contact lever arm: support corner opposite the normal, with an alignment factor (`|component| / 0.25`, clamped to 1) so flat face-on hits have zero torque arm and never spin the car, while oblique/corner hits use the corner.
4. `applyImpact`: if velocity is moving into the obstacle (`v·n < 0`), normal speed is reflected with restitution 0.18, tangential speed loses `min(frictionMax, impact × tangentialFriction)` (capped 28%), and yaw gets `cross(r, n) × impact × yawFactor` (0.011), clamped per hit to 0.17 rad and per step to ~1.35× that. The impact sound uses the incoming normal speed (`impactSpeed`).
5. Up to 3 passes for overlapping boxes and multiple corners.

The rectangular city limits are enforced analytically per pass: all four car corners are tested against `bounds` (`minX:-480, maxX:480, minZ:-470, maxZ:470`); the largest violating side/corner defines the inward normal, the car is pushed in along it, and the same impulse/yaw-kick response applies. The visible rectangular stone limit wall sits just outside the bounds (with a gap where the river leaves the city). `World` registers no proxy box for the boundary.

`Game` debounces crash audio: only impacts over 1.2 m/s with a 0.22 s cooldown call `GameAudio.playCrash`; leaning on a wall only produces sub-1 m/s contact.

## World (`src/world/`)

### Layout and road network (`Layout.ts`, `Track.ts`)

The map is a rectangular real-city layout (bounds 960 × 940 m, flat town pad 486 m, terrain 1400 m / 260 segments, fog 130–620 m, camera far 1500). Terrain pads add the winding Riny River basin (negative pads every 14 m along the river, depth 1.8 m) and three pond basins (depth 1.8 m). `Layout.ts` defines every road and zone as pure data:
- **Old-town grid:** 12 axis-aligned streets (`STREET_CORNERS`, 710 m loop), with `ROW_GAPS` carving openings for the town square entrance, two Crescent mouths and North Avenue, plus `SOUTH_PAVEMENT_CUTS` / `NORTH_PAVEMENT_CUTS` for markings.
- **Crescent boulevard:** semicircular road centred (0,55), radius 42, half-width 4.9, with trimmed curved pavements, double yellow lines, centre dashes, manholes, mouth aprons and 7 outer blocks (chapel at slot 2, slot 3 left open for South Avenue).
- **Inner Ring boulevard (R 170):** full circle with half-width 6.2, sidewalk 3.0, 180 road segments; markings skip around arterial crossings computed from segment/circle intersections. This is the only ring road remaining (a downtown ring boulevard); the old circular outer parkway was removed.
- **Riny River:** meandering east-west waterway `z = 202 + 24 sin((x+60)/95) + 8 sin(x/38 + 0.8)` from x −476..476; water ribbon at groundY − 0.35; stone bank walls at offset ±16.5 with copings (skipped at bridges) and ~16 m chord barrier colliders (blocksCamera=false).
- **Stone-arch bridges (`src/world/Bridges.ts`):** three bridges along `axis:'z'` at x=0 (z≈221.9), x=230 (z≈208.4) and x=-230 (z≈185.4), half-length 34, road half 5.6 (5.0 for East/West End bridges), sidewalk 3.3/3.2 (deck half 8.9/8.2 so it covers the full road corridor), arch 2.3 m. `Track.surfaceInfoAt` returns `roadY + bridgeElevation(bridge, along)` inside the deck footprint (pavement outside the road strip), so the Hilux climbs the arch and the camera follows. `Bridges` bakes deck bands, kerbs, slabs, parapets with caps, newel posts, piers, yellow edge lines and centre dashes into one vertex-coloured mesh and adds two side parapet colliders per bridge (vehicle-only).
- **Outer grid & warehouse roads:** avenues now run from ±75.8 to ±448; Warehouse Way (z=300, x 25..310) and Foundry Road (x=260, z 300..386); rectilinear outer grid roads North Cross (z=-230, x -448..448), East End (x=230, z -420..300), West End (x=-230, z -420..440) and Lake Road (z=-70, x 230..448). All are marked extra straight roads with junction cuts at ring/arterial crossings and each other.
- **Radial avenues + drives:** East/West avenues along z=55 from ±75.8 to ±216; North/South avenues along x=0; hospital drive (x=125), school drive (x=-118), academy drive (z=-144), park drive (z=-112). Each is a straight `EXTRA_STRAIGHTS` definition rendered as asphalt bands + pavements + yellow/centre markings with junction cuts.
- **Surface queries:** `surfaceInfoAt` checks bridge decks first, then grid closest point, Town Square, crescent, all extra straight roads and arcs; any road wins over pavement. Grass height comes from `terrain.getHeightAt(x,z)` so river/pond basins are depressed; paving/pavement remain at `roadY`/`sidewalkY` (both 0.13 above groundY). `pavedClearance` returns signed distance to the nearest paved surface for scatter avoidance, including mouth aprons and paved plaza forecourts.
- **Junction fix & layering:** all pavements sit at `roadY - 0.004` (+tiny per-edge lift) while roads layer from `roadY` to `+0.0019` and markings at `+0.008`; grid pavements are trimmed to `[hw, L-hw]` with L-shaped outer corner apron quads and only closed-side kerb risers. This fixes the old green corners (downward pad winding) and the footpath overflowing across junctions/crescent mouths.

### Landmarks and districts (`CityBuildings.ts`)

`CityDistrict` builds merged static meshes, colliders and reserved zones:
- **Town Square:** 1024×848 paving canvas with RINY LAND mosaic + compass medallion, fountain, four planter trees, entrance promenade; Town Hall (columns, pediment, clock tower with 4 clock faces, `RINY LAND TOWN HALL` frieze, steps) and clock-tower collider.
- **Riny Tower:** glass/steel skyscraper (~79 m) with podium, mullions, setbacks, crown, antenna and rooftop `RINY LAND` signs on three faces.
- **Square apartments:** four 5–6 storey blocks with balconies and signs (`RINY LAND CAFE/BOOKS/HOTEL/BAKERY`).
- **Crescent blocks & chapel:** 6 shopfront blocks around the ring plus the brick chapel with tall spire and `RINY LAND CHAPEL` plaque; bandstand in Crescent Gardens with `RINY LAND GARDENS` sign and flower beds.
- **Hospital** at (126, 3), drive ends at z=23 clear of the frontage: white/teal 6-storey block, glazing ribbons, red accents, entrance canopy, `H` emblem, `RINY LAND HOSPITAL` sign, emergency wing, helipad, paving forecourt.
- **School** at (-120, 3): brick two-storey school with central gable/bellcote, clock, `RINY LAND SCHOOL` sign, paved forecourt and green sports court.
- **Academy** at (-43, -112): 3-storey cream/glass college facing its drive with `RINY LAND ACADEMY` sign and forecourt.
- **Riny Park:** pond with stone rim and tiered fountain, gazebo, paths, flower beds and `RINY LAND PARK` arch sign.
- **Outer city blocks:** core avenue/ring blocks plus extended avenue terraces (E/W x ±282/333/405/436, N/S z ±292/336/408/438), 33 rectilinear outer grid blocks along North Cross, East End, West End and Lake Road, and 7 inner ring blocks — mixed 4–7 storey walls, cornices, window grids, balconies, roofs and rotating shop signs.
- **Waterworks:** Riny River water ribbon, stone bank walls/copings and chord barrier colliders, plus three outer pond parks (East Lake 300,-120 r18; Northwood -105,-315 r20; Meadow -280,250 r17) with water discs, rocks, wooden jetties, RINY LAND park signs, flower beds, 12-box bank barriers and reserved circles.
- **Warehouse district (`buildWarehouseDistrict` / `buildWarehouse`):** 10 warehouses along Warehouse Way and Foundry Road (brick gabled or corrugated-metal variants). Each has a concrete yard slab, hall, plinth/cornice, pilasters or cladding ribs, roof/gable or monitor roof, high strip windows, concrete loading dock + ramp, three roller doors with slats, hazard bollards, canopy with steel posts, facade sign (Freight Depot / Storage / Brewery / Mill / Logistics), optional side office, optional rear silos/chimney, and rear stacked containers. Main/silo/chimney colliders block the camera; container colliders are vehicle-only.

### Nature and streetscape (`Streetscape.ts`)

- **Trees:** target 900 inside rectangular bounds inset 40 m (clean boundary lawn so the camera never clips trees at the city-limit wall). Five species (plane/oak/conifer/blossom/birch) with trunks, root flares, branches, layered leaf blobs or stacked cones, plus avenue and inner-ring street trees set into pavements, pond-park groves and riverbank trees. Placements reject depressed water basins. Each tree has a trunk collider.
- **Bushes & flowers:** 420 flowering bushes (2–3 blobs + flower heads) and 320 low flower clusters (stems + blooms) scattered across the expanded grass, respecting paving/reserved/water zones.
- **Props:** benches, bins, pillar boxes, bollards, bus shelter + sign, 7 parked cars, RINY LAND gateway arch, welcome board, and a rectangular stone city-limit wall (12 m segments + pillars every ~44 m, with water gates where the river crosses the east/west limits). All merged by material.

### Breakable lamps (`BreakableLamps.ts`)

692 lamp sites along grid streets, Crescent, extended avenues/drives, warehouse roads, outer grid roads, inner ring, bridges (at deck height), pond parks and forecourts/parks. Bodies are merged into one shared geometry and rendered with two `InstancedMesh` (iron body + glass lantern), each lamp having a `lamp-<n>` OBB collider. On hit, `World.onCarCollisions` splices the collider out, picks the car's pre-impact velocity as the topple direction, and the instance rotates about a base pivot with gravity + a small bounce in `fixedUpdate(dt)` until settled.

### NPCs (`NPCs.ts`)

Eight types — commuter, shopper, jogger, student, tourist, worker, elder, gardener — built from box/cylinder/sphere parts merged into two geometries per type: white-vertex outfit parts (tinted per instance with `InstancedMesh.setColorAt`) and vertex-coloured body/skin/accessory parts. Clothing colours come from a generated 512-colour HSL palette; ~197 NPCs walk route polylines covering grid pavements, Crescent, Town Square, central park, avenues/outer grid roads (crossing river bridges), drives, warehouse roads, inner-ring sidewalks, Riny Park, pond-park loops and forecourts. Route height is resampled each step via `surfaceInfoAt`, so walkers climb bridge arches and follow grass terrain; movement uses ping-pong/loop motion, bob/sway and mid-stride limb poses. Total cost: 16 draw calls, updated in fixed steps.

## Road network, old sections



- **Terrain** (`Terrain.ts`): one low-poly height-field mesh (700 m square, 170 segments) sampling `getHeightAt(x, z)`. A single flat town pad (radius 126 m, blend 32 m) keeps the entire playable circle at `baseTerrainHeight(0, 0)`, so the car rides the track surface heights. The same height sampler drives camera ground clearance.
- **Track** (`Track.ts`): 12 axis-aligned street edges between `STREET_CORNERS` (710 m loop, clockwise), plus the mid-street `START_LINE` joint at `(0, 55)`. Builds one merged mesh for asphalt strips (5 shaded bands with a tarmac-noise canvas texture), square junction pads, kerbs, sidewalk strips (slab-pattern canvas texture), and risers, plus a separate markings mesh: double yellow lines, broken white centre lines on streets ≥ 50 m, zebra crossings + stop bars before each junction, and 8-sided cast-iron manholes with inner rings. Junction pad winding is `(west-south, east-south, west-north, east-north)` → up-facing; the previous green-corner bug came from downward-facing pad quads that were back-face culled and revealed the grass terrain underneath. `surfaceInfoAt` classifies road (≤ 5.8 m), pavement (≤ 8.62 m) and grass, returning `roadY`/`sidewalkY`/`groundY`. `closestPoint`/`distanceToCenterline`/`frameAt` are still used for prop scattering and placement and camera-agnostic references in tests; the car is **not** constrained to the road.
- **Townhouses** (`Townhouse.ts`): shared kit (geometries/materials) generating 3-storey terraces with slate roofs, chimneys, sash windows, doors and trims. `World.createTerraceRows` packs 22 rows / 148 units along every edge, respecting inside/outside corner clearances. Rows are merged with `mergeStaticGroup` and registered as camera + vehicle OBBs.
- **Streetscape** (`Streetscape.ts`): all props are merged by material into one merged group via `mergeStaticGroup` (trees, bushes, flowers, benches/bins, pillar boxes, bus shelter, bollards, 7 parked cars, RINY LAND gateway arch, welcome board and rectangular city-limit wall). Every collidable prop registers a box collider via `addCollider`.
- **Environment** (`Environment.ts`): gradient sky dome shader, hemisphere + directional sun light following the car with shadow camera, distant fog (`46..156 m`) hiding the terrain edge. `SceneManager` owns the scene and PMREM environment map from `Renderer` for paint/chrome reflections.
- **World.ts**: composes Terrain, Environment, Track, terraces, Streetscape, `CollisionWorld` (camera ray boxes only), `vehicleColliders`, `bounds` and spawn (`CONFIG.car.spawnX/Z/Yaw`). Called once per `Game`; disposes every subsystem.

## Camera (`src/camera/ThirdPersonCamera.ts`)

- Pivot: look-ahead point `car + forward × lookAhead × zoomScale` at `car.y + 1.45`; damped with `followSharpness`.
- Boom: world yaw = `car yaw + π + orbitOffset` (or `car yaw` while holding `B` look-back), damped with `yawFollowSharpness`; elevation clamped 0.07–1.05 rad; distance 5–14 m.
- Obstruction: `raycastObstacles(pivot, desired)` against terrace-row OBBs (CollisionQuery) shortens the boom to `max(0.45, zoomed × hit − 0.3)`; 14 terrain-clearance probes pull it in front of ridges; final camera height is clamped above terrain. Shortened distances recover with sharpness 5; immediate pull-in when an obstacle appears.
- Auto-recentre: manual orbit stays for 2 s (`manualLookHold`); while speed > 1.5 m/s, orbit offset damps to zero.
- FOV: base 58° + up to 7° with speed + 5° during nitrous, damped with sharpness 4.
- Shake: `car.impact` (0..1) drives deterministic sin-based offset (`impactShake = 0.1`).
- `snapTo` resets yaw/pivot/FOV/impact and should be called after teleport/reset; `Game` uses it on startup, `teleportCar` and `resetCar`.

## HUD (`src/ui/HUD.ts`, `src/style.css`)

The HUD is deliberately minimal and world-name-free. Markup:

- Top-right `.hud__stats`: FPS (`[data-fps]`), heading (`[data-heading]`, compass 0° = north/−Z, 90° = east/+X), position (`[data-coords]`, `round(x), round(-z)`), surface (`[data-surface]`, `ROAD | PAVEMENT | GRASS`).
- Bottom-right `.hud__cluster`: SVG semicircle arc gauge (`data-gauge`, path length π×86, 0–200 km/h gradient stroke), digital `[data-speed]` km/h, `[data-gear]` (`R`, `N`, `1`–`6` from speed ratio), `[data-nitro]` with `data-mode="ready|active|low|empty"` and `[data-nitro-fill]` scaleX bar, and a `[data-drift]` tag with `data-active="true"` while drifting.
- Fullscreen `[data-boost]` blue/orange vignette when nitrous is active.
- `[data-overlay]` only used for pause: title `PAUSED`, empty hint, `data-kind="paused"`; hidden otherwise.

The HUD does not display "Riny Land" or controls by design; the name lives in the document title, the world gateway banner and the welcome board. `HUD.update` diffs values before touching DOM to avoid per-frame churn. `dispose()` clears the root and removes the pointer-locked body class.

## Audio (`src/audio/GameAudio.ts`)

Fully procedural Web Audio, created lazily on the first keydown/pointerdown gesture (autoplay-safe). `AudioState` = speed ratio, throttle, lateral slip speed, nitro active, paused, off-road. Graph: two detuned oscillators through low-pass for the engine; looped deterministic noise buffer through bandpass tyre layer (lateral slip > 1.2 m/s), highpass nitrous layer and low bandpass off-road surface rumble; master gain. `playCrash(intensity)` builds a one-shot lowpass noise crunch + low sine thud scaled by impact intensity. `M` toggles `muted`; `dispose()` removes listeners and closes the context. No race chimes or beeps exist.

## Minimap (`src/ui/Minimap.ts`)

Rectangular (rounded-corner card) 512×512 canvas in the HUD bottom-left, mapped to the rectangular city bounds. The static city is painted once to an offscreen bitmap (green belt, parks, river, ponds, plaza, sidewalk halos + asphalt + dashed centre hints for grid/crescent/ring/avenues/outer grid/warehouse roads, stone bridge icons, building footprints coloured by landmark id, `H/S/A/P/T/W` markers, rectangular city-limit border and compass N) and blitted each update, followed by the orange player arrow rotated to match car yaw. Redraws are skipped when the car moved <0.08 m and yaw changed <0.02 rad. Layout constants are imported directly; building data comes from `World.getMinimapData()`.

## Rendering and performance (`src/core/Renderer.ts`, `SceneManager.ts`)

- High quality: devicePixelRatio capped at 2, antialiasing on, shadow map 2048², PCFSoft shadows, sun shadow reach 74 m.
- `?quality=low`: pixel ratio capped at 1, MSAA off, shadow map 1024².
- Static merging: terraces (1 mesh per material), streetscape props (1 mesh per material), car body (merged separately from wheels/flames). Current full-city scene is roughly 581 draw calls, ~2.6M triangles at 60 FPS in test Chrome (instanced lamps/NPCs, merged city/terrace/streetscape/waterworks/warehouse/bridge geometry, cached minimap bitmap).
- No post-processing; `#app::after` adds a lightweight CSS vignette. No `backdrop-filter` blurs over the canvas.

## Debug API (`window.__game`, DEV only)

Attached in `src/main.ts` only when `import.meta.env.DEV`. `GameDebugState` (see `Game.ts`) exposes car, camera, input, paused, `audioMuted`, world counts (`name: 'Riny Land'`, `bounds`, etc.) and renderer stats. Methods: `getState()`, `teleportCar(x, z, { yaw?, speed?, nitro? })`, `resetCar()`, `getColliders()`, `setCamera(orbitOffset?, elevation?, distance?)`, `getCarScreenPosition()`. E2E tests rely on these helpers.

## Testing

- Unit tests (Node native TS strip): `driveMath.test.ts`, `carCollision.test.ts`, `surface.test.ts`. Files imported by Node tests must keep explicit `.ts` extensions.
- E2E (`tests/game.spec.ts`, Playwright/Chrome, 1440×900, one worker): 17 tests covering load/HUD/minimap/draw budget, free roam grass + HUD counters, pedals/acceleration/coast/brake priority, 100–0 braking + reverse, nitrous gating/boost/recharge/empty, Space drift vs handbrake, square + oblique collisions + boundary containment at 236 m, pause/reset/mute, full camera suite + pointer lock, stall clamp, responsive resize (minimap/stats/cluster non-overlap), Crescent/town square/landmarks, breakable lamps, expanded city tour (NPC crowd, plants, hospital/school/academy/Riny Park/ring/avenues/outer blocks/minimap pixels), quality low, WebGL fallback. Console `error`/`warning` fails any test except the fallback test. 35 verification screenshots are written to the git-ignored `screenshots/` folder.
