# Architecture

Sagebrook Street Circuit is a single-page Three.js game with a deliberately small set of systems. Each system owns one concern and communicates through small data objects, so rendering, vehicle physics, world generation, camera and UI can change independently.

## System map

```text
Browser events
   │
   ▼
InputManager ──named actions──► CarController ──CarControls──► Car ──► CarModel
   │                                                            │
   │ mouse delta / wheel                                        ├──► Track.constrainVehicle
   ▼                                                            ▼
ThirdPersonCamera ◄──interpolated pose, speed, nitro────── Game orchestration
   │                                                            │
   └────────────► CollisionWorld (raycast + ground) ◄───────────┤
                                                                ▼
Renderer ◄── Scene ◄── World (Terrain, Track, Townhouse rows, Streetscape, Environment)
   │
   ▼
HUD (DOM overlay, updated in renderFrame)
```

## Frame lifecycle

`GameLoop` owns `requestAnimationFrame`:

1. Clamp the raw frame delta to `CONFIG.loop.maxFrameTime` (0.1 s) after computing the FPS readout.
2. Accumulate time and run up to `maxSubSteps` (5) `fixedUpdate(1/60)` steps. Excess accumulator is dropped to avoid a death spiral.
3. Call `renderFrame(frameDt, alpha)` with `alpha = accumulator / fixedDelta`.

`Game.fixedUpdate(dt)`:

```text
CarController.update()                     // actions → CarControls
Car.fixedUpdate(dt, controls, track)       // physics, nitro, road confinement, model state
LapTracker.fixedUpdate(dt, progress, speed)
InputManager.endFixedStep()                // expire edge-triggered input
```

`Game.renderFrame(frameDt, alpha)`:

```text
InputManager.consumePointerDelta() → ThirdPersonCamera.rotate()
InputManager.consumeWheelDelta()   → ThirdPersonCamera.zoom()
Car.syncModel(alpha)                         // interpolate root position/yaw
Car.getInterpolatedPosition(alpha, focus)
ThirdPersonCamera.update(frameDt, focus, interpolatedYaw, speed, nitroActive, collisionWorld)
World.updateEnvironment(focus)               // sun shadow frustum + sky dome follow the car
Renderer.render(scene, camera)
HUD.update({ fps, speedKmh, gear, nitro, lap... })
```

Nothing in `renderFrame` mutates simulation state. Camera follow uses the clamped render delta, so a stalled tab produces one large-but-bounded camera step instead of a jump.

## Vehicle simulation (`src/car/Car.ts`)

State: `position`, `previousPosition`, `yaw`, `previousYaw`, `speed` (signed m/s), `steeringAngle`, `wheelSpin`, `nitroTank`, `nitroActive`, timers/flags and `RoadContact` data.

Fixed-step ordering:

1. **Steering target** — input `-1 / 0 / +1`; speed-sensitive lock:
   `maxSteer(v) = min(0.55, atan(14 × 3.06 / max(v², 1e-4)))`.
   Steering angle is exponentially damped at `steerSharpness` (6.5) toward target and `steerReturnSharpness` (8.5) back to 0. Handbrake multiplies target by 1.18 above 2 m/s.
2. **Longitudinal acceleration**:
   - Throttle (forward): `engineAcceleration × (1 − (v / maxSpeed)²)` → 8.4 m/s² at rest, tapering smoothly to 0 at 43 m/s (≈155 km/h).
   - Throttle while reversing acts as a brake.
   - Brake while moving forward: `−20 m/s²` until 0.3 m/s; at rest/low speed it becomes reverse acceleration `−4.6 × (1 − (|v| / 10)²)`.
   - Coasting / neither pedal: `−sign(v) × (0.5 + 0.0012 × v²)` m/s²; stops at zero and never rolls backwards.
   - Handbrake: `−sign(v) × 15 m/s²` and a 1.35× yaw-rate boost above 3 m/s.
   - Nitrous: when requested, tank > 0, not service-braking and not reversing, adds `8.8 × (1 − (v / 58)²)` m/s². Top speed is clamped to 58 m/s (≈209 km/h).
   - Zero-crossing guards keep braking from immediately engaging reverse inside one step and keep coasting from flipping sign.
3. **Nitrous tank** — normalised 0..1. Drains `24 / 100` per second while active. On release of Shift, a 0.9 s regen delay precedes recharge at `6.5 / 100` per second. Holding Shift with an empty tank does not recharge, preventing stutter-boost.
4. **Yaw and translation** — bicycle model: `yawRate = (v / wheelbase) × tan(steer) × handbrakeBoost`; `yaw += yawRate × dt`; position advances along `(sin yaw, cos yaw)` using the average of previous/current speed.
5. **Road confinement** — see below. If corrected, speed is multiplied by `1 − clamp(correctedAmount × 0.6, 0.0015, 0.012)`.
6. **Derived values** — actual longitudinal acceleration, lateral acceleration `speed × yawRate`, braking/reversing flags, wheel spin `(wheelSpin + speed / wheelRadius × dt) mod 2π`, then `CarModel.applyState(state, dt)`.

The renderer-facing root transform is interpolated in `syncModel(alpha)` / `getInterpolatedYaw(alpha)`. Body pitch/roll, wheel rotation/steer, lamps and flames were already written during the fixed step.

### Road confinement (`Track.constrainVehicle`)

The circuit is a closed `CatmullRomCurve3` sampled at 600 evenly spaced points. `closestPoint(x, z, out)` scans the 600 segments (cheap at this scale), projects onto the nearest segment, and returns smooth spline tangent/right vectors, signed lateral offset, normalised progress and distance.

`constrainVehicle(position, yaw, halfWidth, halfLength, out)`:

1. Compute the four car corners in world space from local `(±halfWidth, ±halfLength)` using the car yaw.
2. For each corner, run `closestPoint` and compare `|lateral|` with `limit = halfWidth − edgeMargin` (5.8 − 0.1 = 5.7 m).
3. If a corner overhangs on the left/right, shift the car centre along the centreline right vector by the largest overhang; repeat for a second pass so bends converge.
4. Recompute the final corner maximum, centre progress/lateral, tangent yaw and total correction into `RoadContact`.

This keeps every corner on the asphalt rather than only the car centre. `cornerLateralMax` and `edgeContact` are exposed in the debug state and asserted in the browser tests. A missed bend behaves like a guardrail: the car slides along the boundary while scrubbing speed.

## Camera (`src/camera/ThirdPersonCamera.ts`)

- Pivot is damped toward `car position + forward × lookAhead + (0, targetHeight, 0)`. `lookAhead` (2.2 m) scales down to 0.33 m as zoom approaches the 5 m minimum, which keeps the whole Hilux in frame when zoomed in.
- Boom yaw follows `carYaw + π + orbitOffset` with exponential damping (`yawFollowSharpness` 4.8). `orbitOffset` is changed by mouse look, wrapped to `[-π, π]`.
- Manual look starts a `manualLookHold` (2 s) timer. While moving faster than `recenterMinSpeed` (1.5 m/s) and the timer has expired, `orbitOffset` damps back to 0 (behind the car). Stationary orbit is preserved.
- Elevation is clamped `[0.07, 1.05]`; zoom Eases toward `[5, 14]` m (`zoomSharpness` 10).
- FOV is damped toward `58 + 7 × clamp(|speed| / 43, 0, 1.15) + 5 (nitro)`.
- Boom collision: a ray from pivot to desired camera position is tested against `CollisionWorld` OBBs (one per terrace row); a hit shortens the boom to `max(minCollisionDistance, hitDistance − obstacleMargin)`. Fourteen samples along the boom check terrain clearance. Shortening is immediate; recovery eases at 5/s. The final camera height is clamped above terrain clearance.
- `snapTo()` places the rig instantly for startup, debug teleport and debug camera placement.

`CollisionWorld` implements the two-method `CollisionQuery` interface (`getGroundHeight`, `raycastObstacles`). The camera has no dependency on `World` or `Car`.

## World (`src/world/`)

### Terrain and environment

- `Terrain` builds a 520 m × 520 m, 150-segment non-indexed height field with vertex-coloured flat-shaded grass triangles. The analytic `getHeightAt(x,z)` blends rolling sine-based hills with flat pads. The town uses one circular flat pad (radius 112 m, 30 m blend) so the entire circuit, pavements and terraces sit level.
- `Environment` provides the gradient shader sky dome (fog-coloured horizon so distant terrain blends), `Fog`, hemisphere fill, and a directional sun with a 2048² PCF shadow map (`shadow.radius = 3`). The sun rig and sky dome follow the car; the shadow target is snapped to a 1 m grid to limit swimming. Extent is ±46 m, enough for the car and nearby terraces.

### Circuit (`Track.ts`)

`TRACK_POINTS` is a 21-point closed loop. Extents are roughly x ∈ [−82, 82], z ∈ [−66, 58]; total length ≈ 518 m. The start/finish line is progress 0 at (0, 58), heading east. `frameAt(progress, lateral, out)` returns world position/tangent/yaw for placement.

`Track` builds static meshes from 600 centreline frames:

- asphalt ribbon in six tonal bands with subtle per-segment colour variation;
- raised pavement ribbons and kerb tops (both sides) plus vertical kerb riser faces;
- two continuous yellow lines per side (London double yellow lines) offset from the kerbs;
- a 14 × 2 chequered start/finish line.

Surfaces are slightly lifted above the terrain pad (`roadLift 0.08`, `sidewalkLift 0.16`, markings `0.014`) so they never z-fight the grass. The meshes are static (`matrixAutoUpdate = false`).

### Terraced townhouses (`Townhouse.ts`, `World.ts`)

`TownhouseKit` is one shared resource kit owned by `World`:

- one unit box, unit plane, unit cylinder and one extruded roof prism (shape in Z/Y, extruded across the 5.2 m unit width);
- colour-keyed `MeshStandardMaterial` cache;
- procedural `CanvasTexture` assets: a Georgian sash window (glass gradient, reflection, white sash bars/frame/sill) and a panel door per door colour (fanlight, four raised panels, brass knob, surround).

`TerraceRow` builds `units` attached houses of 5.2 m frontage × 6.8 m depth, 8.55 m body height, 2.25 m roof rise. Each unit adds: body, plinth, two string courses, cornice, slate roof prism, fascia, chimney stack with cap and two terracotta pots, door plane, stone step, canopy, downpipe, and six sash-window planes (one ground floor, two per upper storey). Adjacent boxes abut exactly, producing continuous London street walls. Chimney side, door side, door/window position, door colour and wall variation alternate deterministically by unit index and row `variation`. Each row exposes one OBB collider (width = all units, depth = house depth + 0.66 m for steps) for camera avoidance.

`World.ROW_LAYOUT` has 8 rows / 44 units:

| Row | Centre | Rotation (local +Z faces road) | Units | Style |
| --- | --- | --- | --- | --- |
| `south-outer` | (−3, 58 + offset) | π | 9 | redbrick |
| `south-inner` | (15, 58 − offset) | 0 | 6 | cream |
| `east-outer` | (82 + offset, −11) | −π/2 | 5 | stock |
| `east-inner` | (82 − offset, −19) | π/2 | 4 | umber |
| `north-outer` | (−10, −66 − offset) | 0 | 6 | stock |
| `north-inner` | (−38, −66 + offset) | π | 5 | redbrick |
| `west-outer` | (−82 − offset, 11) | π/2 | 5 | redbrick |
| `west-inner` | (−82 + offset, 11) | −π/2 | 4 | cream |

`offset = halfWidth + sidewalkWidth + terraceSetback + depth / 2 = 11.98 m`.

### Streetscape (`Streetscape.ts`)

- 26 cast-iron lamp posts (loop every 0.075 progress, both sides, near the kerb) with base, pole, brass collar, warm emissive glass, four-sided cap and finial.
- 16 low-poly plane trees (trunk + three `IcosahedronGeometry(1,1)` blobs, three leaf tones): 8 in the central park inside the circuit and 8 at the outer corners between terrace rows.
- Start/finish gantry at progress 0: posts on both pavements, truss beam, hanging banner box and two banner planes using an auto-fitted canvas texture `SAGEBROOK STREET CIRCUIT` with chequered edging.

### Legacy RPG modules

The previous on-foot RPG (`src/player/*`, `House.ts`, country `Roads.ts`, `Details.ts`, `Trees.ts`, `Props.ts`, `Random.ts`) and its village world were removed during the racing pivot. Git history begins with the racing prototype, so there is no dead RPG code in the tree.

## HUD and input

- `InputManager` binds named actions: `accelerate` (`W`, `↑`), `brake` (`S`, `↓`), `steerLeft` (`A`, `←`), `steerRight` (`D`, `→`), `nitrous` (`ShiftLeft/Right`), `handbrake` (`Space`). `bind(action, ...codes)` replaces bindings for future actions.
- Keyboard events are suppressed for mapped codes unless Meta/Ctrl/Alt is held. Window blur and tab hiding clear all pressed/transient state. Pointer lock is requested on a canvas click when the mouse moved < 5 px; left/right dragging rotates the camera as a fallback. Wheel deltas are normalised and clamped to ±240 per event.
- `HUD` builds a DOM overlay once and only writes changed values. Speed/gear/nitro come from the car each render frame; the timer/best/lap come from `LapTracker`; FPS comes from `GameLoop`. Nitrous states drive `data-mode` (`ready`, `low`, `active`, `empty`) styling. Pointer-lock changes update body class and hint text.

## Race timing (`src/race/LapTracker.ts`)

Pure TypeScript, no Three.js or DOM dependencies. `reset(progress)` is called at startup and after debug teleports. The car starts 6.5 m before the line. On the first forward crossing (`lastProgress > 0.8 && progress < 0.2 && speed > 0.5`) the tracker arms lap 1 and resets the clock. Later forward crossings complete a lap only if accumulated forward progress since the lap began exceeds 0.8 of the loop, which blocks reverse-over-line cheating. `bestLapTime` keeps the minimum; `lastLapTime` is set on completion. Covered by Node unit tests in `tests/unit/lapTracker.test.ts`.

## Rendering and performance

- `Renderer`: WebGL2, antialias, pixel ratio capped at 2, `PCFShadowMap`, `ACESFilmicToneMapping`, sRGB output. Window resize updates renderer size and camera aspect/projection.
- Typical initial view: ~1,000 draw calls and ~88k triangles (including shadows) at 60 FPS in headless Chrome on the development Mac.
- Reuse: every terrace unit shares one box/plane/cylinder/roof geometry set and colour-keyed materials; `CarModel` shares unit geometries and tracks all disposables; wheel tread lugs and lug nuts are `InstancedMesh` (one draw call per set per wheel); lamp/tree materials and geometries are shared in `Streetscape`.
- No post-processing, no per-frame object creation in the hot path (scratch vectors/points for camera, track queries and car interpolation). `startSampling`-style allocations exist only in tests.

## Debug API

`window.__game` (see `GameDebugApi` in `src/core/Game.ts`) is attached in `src/main.ts`:

- `getState()` — deep-enough snapshot (new plain objects each call, so call it only from tests/devtools or HUD-adjacent tooling, not in the game loop).
- `teleportCar(progress, options)` — places car by normalized circuit progress, resets dynamics + lap tracker, snaps camera.
- `roadProgressAt(x, z)` — closest centerline progress for a world point.
- `setCamera(orbitOffset?, elevation?, distance?)` — debug rig placement; snaps camera.
- `getCarScreenPosition()` — projected position of the car above its root plus visibility.

Types for `window.__game` live in `src/vite-env.d.ts`.

## Extending safely

- Add new gameplay as separate systems fed by `Game.fixedUpdate` (simulation) and consumed in `renderFrame` (view). Avoid adding fields to `Game` for domain logic that belongs in a system.
- If you need collision beyond the road, introduce a vehicle-collision adapter rather than putting house checks inside `Car`; keep `CollisionQuery` for the camera.
- If you add resources, add them to the owning system's disposal list, and verify `Game.dispose()` (used by `beforeunload` and Vite HMR dispose) still tears down cleanly.
- Keep the tests' setup hooks (`roadProgressAt`, `teleportCar`) working; they are the deterministic way to place the car on straights and corners.
