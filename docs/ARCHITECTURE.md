# Architecture

Sagebrook Street Circuit is a single-page Three.js game with small systems that own one concern each. Rendering, vehicle physics, AI rivals, race flow, camera, audio and world generation communicate through small data contracts and can change independently.

## System map

```text
Keyboard / mouse / gamepad
        │
        ▼
InputManager ──named actions──► CarController ──CarControls──► Car ──► CarModel (merged body + wheels + flames)
   │                                                            │
   │ mouse / wheel                                              ├──► Track.constrainVehicle (4-corner clamp + kerb data)
   ▼                                                            ▼
ThirdPersonCamera ◄──interpolated car pose/speed/nitro/impact── Game orchestration ──► LapTracker
   │                                                            │
   └────────► CollisionWorld (OBB rays + ground) ◄──────────────┤
                                                                ├──► Rival ×3 (Track progress AI, CarModel)
                                                                ├──► GameAudio (procedural Web Audio)
                                                                ├──► HUD (DOM overlay + race overlays)
                                                                └──► Renderer ◄── Scene ◄── World
                                                                                        (Terrain, Track, merged Terraces,
                                                                                         merged Streetscape, Environment)
```

## Frame lifecycle

`GameLoop` (`src/core/GameLoop.ts`) uses `requestAnimationFrame`:

1. Clamp raw delta to `CONFIG.loop.maxFrameTime` (0.1 s) for simulation; compute FPS separately (raw delta clamped to 0.25 s).
2. Accumulate time and run up to 5 `fixedUpdate(1/60)` steps; drop excess accumulator.
3. Call `renderFrame(frameDt, alpha)`.

`Game.fixedUpdate(dt)` (`src/core/Game.ts`):

1. Edge-triggered global keys (via `InputManager.wasPressed`): `M` mute, `R` restart, `P` pause (ignored after finish).
2. If paused: expire edge input and return (race clock, car, rivals, countdown, audio state all freeze).
3. If `racePhase === 'countdown'`: run the car with neutral controls, decrement `countdownRemaining`, beep on each number change; at 0 call `beginRacing()` (phase `racing`, `raceTime=0`, `lapTracker.beginRace`, GO banner timer, GO beep).
4. If `racing`: `CarController.update()` → `Car.fixedUpdate` → `LapTracker.fixedUpdate` → `raceTime += dt` → each `Rival.fixedUpdate` → on lap count change play chime and possibly `finishRace()` → persist a new best lap → update live position.
5. If `finished`: let the car coast with neutral controls; timers/rivals are frozen behind the results overlay.

`Game.renderFrame(frameDt, alpha)`:

```text
InputManager.consumePointerDelta() → ThirdPersonCamera.rotate()
InputManager.consumeWheelDelta()   → ThirdPersonCamera.zoom()
Car.syncModel(alpha, frameDt)                  // pose + wheel spin + steering + lean interpolated
Rivals[].syncModel(alpha, frameDt)
Car.getInterpolatedPosition(alpha, focus)
ThirdPersonCamera.update(frameDt, focus, interpolatedYaw, speed, nitroActive, lookBack, kerbImpact, collisionWorld)
World.updateEnvironment(focus)                 // sun shadow target + sky dome follow
GameAudio.update({ speedRatio, throttle, lateralSpeed, edgeContact, kerbImpact, nitroActive, paused })
Renderer.render(scene, camera)
HUD.update(buildHudState())                    // sectors, timers, overlays, nitro, position
```

Nothing in `renderFrame` changes simulation state.

## Vehicle physics (`src/car/Car.ts`, `driveMath.ts`)

State: `position`, previous pose, `yaw`, signed longitudinal `speed`, world `velocityX/velocityZ`, `lateralSpeed`, `steeringAngle`, unbounded `wheelSpin`, `throttleAmount`, `brakeAmount`, nitro tank/timer, race flags, `RoadContact`, and `previousVisual`/`currentVisual` snapshots.

### Pedals

`CarController` produces numeric `CarControls { throttle, brake, steer, handbrake, nitrous }`: keyboard gives 0/1 throttle/brake and ±1 steer; a connected standard-mapping gamepad contributes analog RT/LT triggers, dead-zoned left-stick steering and X/B nitrous + A handbrake. `Car` maps them through `pedalStep` ramps:

- throttle rise 0.22 s, fall 0.12 s;
- brake rise 0.14 s, fall 0.10 s.

Brake wins: if `controls.brake > 0.001`, the throttle target is 0 and only the brake branch applies that step.

### Longitudinal model

Pure functions in `driveMath.ts` (unit-tested):

- Forward engine: `a = 3.0 × (1 − (v/43)²)` m/s² → 0–100 km/h in ≈11 s, top speed 43 m/s (155 km/h).
- Nitrous: `a = 5.8 × (1 − (v/55)²)`, active only when `controls.nitrous && controls.throttle > 0.05 && brake <= 0.01 && throttleAmount > 0.05 && tank > 0 && v >= −0.2`. Tank drains in 4.5 s; recharge is 16 s after a 1.2 s delay, and only when Shift is released. Holding Shift alone or with an empty tank does nothing.
- Service brake: `−9.5 × brakeAmount` m/s² above 0.3 m/s (≈0.97 g, 100–0 in ≈41 m); below 0.3 m/s it becomes reverse acceleration `−2.6 × (1 − (|v|/9)²)`.
- Throttle while reversing brakes toward zero. Coasting: `−sign(v) × (0.45 + 0.0012 v²)`. Handbrake adds `−sign(v) × 5.5` m/s².
- Zero-crossing guards stop coasting/braking at 0 before reverse engages; speeds clamp to `[−9, 55]` m/s.
- `longitudinalAccel = (newLong − prevLong)/dt` drives visual pitch.

### Steering, yaw and drift

- Steering lock: `min(0.58, atan(26 × 3.06 / max(v², 1e-4)))` rad; at 30 m/s that is ≈5° and 26 m/s² cornering authority. Handbrake adds 1.15× lock above 2 m/s.
- Steering angle is exponentially damped (7.0 toward target, 8.5 back to centre).
- Yaw rate: `(v / 3.06) × tan(steer) × (handbrake && |v| > 3 ? 1.3 : 1)`; `yaw += yawRate × dt`.
- World momentum is then re-projected on the new heading: `vLong = v·forward`, `vLat = v·right` (`right = (−cos yaw, sin yaw)`). Rotating the nose while momentum keeps its old direction creates slip.
- Lateral velocity decays by `exp(−grip×dt)`, grip = 10/s normally, 1.9/s with Space held. Handbrake likewise lowers longitudinal braking to allow drifting instead of stopping instantly.
- World velocity = `forward×newLong + right×newLat`; position integrates from world velocity.

### Road confinement and kerbs (`Track.constrainVehicle`)

The grid centerline consists of 13 straight segments (progress 0 at the start line inside the south street). `closestPoint(x, z, out)` scans the 13 segments, projects, and yields tangent/right, signed lateral offset, progress and distance. `constrainVehicle` tests all four car corners (local ±halfWidth, ±halfLength) against `limit = 5.8 − 0.1 = 5.7 m`, shifts the centre along the road right vector for up to three passes, then reports final centre lateral, progress, tangent/right and `cornerLateralMax`.

If corrected:

1. the road-relative lateral velocity component is reflected if it pointed outward (`−vR × 0.28`);
2. longitudinal speed is scrubbed by `clamp(corrected × 0.35, 0.0004, 0.0035)` per step (≈8.6%–19%/s worst case instead of the old ~50%/s);
3. the yaw is nudged toward the street tangent (`dampAngle` at 2.2/s, toward tangent+π when reversing);
4. `kerbImpact` (0..1) feeds camera shake, kerb audio and (future) sparks.

`cornerLateralMax`, `kerbImpact`, `edgeContact`, `trackProgress`, `trackLateral` are exposed in debug state and covered by unit + browser tests.

### Visual interpolation

At the start of each fixed step `previousVisual` copies `currentVisual`; at the end the new numeric/flag state is captured. In `renderFrame`, `Car.syncModel(alpha, frameDt)` lerps position, yaw, speed, steering, wheel spin, accelerations and time, picks booleans at alpha ≥ 0.5, and calls `CarModel.applyState(state, frameDt)`. `CarModel` damps body pitch/roll there with the real frame delta, so wheel rotation, steering and lean are smooth at 120/144 Hz. Rivals use the same snapshot pattern. Position/yaw use `lerp`/`lerpAngle`.

## Camera (`src/camera/ThirdPersonCamera.ts`)

- Pivot = car position + forward × lookAhead + (0, 1.45, 0), damped at 11/s. `lookAhead` (2.2 m) scales from 0.33 m at the 5 m minimum zoom up to 2.2 m at the 8.8 m default; above that the road view stays.
- Boom yaw follows `carYaw + π + orbitOffset` (4.8/s). Holding `B` (look-back) targets `carYaw + orbitOffset` at 12/s; releasing returns behind. Mouse drag/pointer lock changes `orbitOffset` and elevation (0.07..1.05 rad) and resets a 2 s manual-look hold; while moving > 1.5 m/s with no fresh look input, `orbitOffset` recentres at 2.6/s.
- Zoom eases toward 5..14 m at 10/s. FOV eases toward `58 + 7×clamp(|v|/43, 0, 1.15) + 5 (nitro)`.
- Obstacle avoidance: ray from pivot to desired camera against `CollisionWorld` OBBs (one per terrace row), boom shortened to `max(0.45, hitDist − 0.3)`; 14 terrain-clearance probes; immediate pull-in and 5/s recovery; final camera height clamped above terrain. `kerbImpact` adds a deterministic high-frequency positional shake after look-at.

## Race flow, rivals and persistence

### Lap tracker (`src/race/LapTracker.ts`)

Pure TypeScript. `beginRace(progress)` starts the clock at GO without waiting for the first line crossing. `fixedUpdate(dt, progress, speed)`:

- Forward line crossing = `lastProgress > 0.8 && progress < 0.2 && speed > 0.5`.
- Completion requires forward progress accumulated since the lap began > 0.8 (blocks reverse-over-line cheating and prevents the initial 6.5 m run to the line from counting as a lap).
- On completion: record `lastLapTime`, update `bestLapTime`, increment `lap`, reset sectors/timer. When `lap > totalLaps` (3) set `finished = true`. `lap` becomes 4 for the finish state; HUD clamps display to 3/3.
- Sectors: when accumulated forward progress crosses 1/3 and 2/3 of the loop, `sectorTimes[0]`/`[1]` record the split; S3 is the line crossing. Splits reset each lap.
- `reset(progress)` keeps the best lap; `setBestLap`/`beginRace` exist for persistence and override.

`Game.loadBestLap()` reads `localStorage["sagebrook-street-circuit-best-lap-v1"]`; `persistBestIfNeeded()` writes a new best after any lap and at finish. Storage failures are swallowed (private mode). Restart keeps best; page reload restores it into LapTracker + HUD.

### Game race state (`src/core/Game.ts`)

- `racePhase`: `countdown → racing → finished`; `R` returns to countdown from any phase; `P` toggles `paused` (not while finished).
- Countdown: 3 s; overlay shows 3, 2, 1, Get ready; cars are parked with neutral controls; held throttle launches at GO automatically.
- GO: `goTimer = 0.9 s`; overlay shows GO! with `3 laps · 4 cars`; clock starts.
- Finish: when `lapTracker.lap > totalLaps`; `playerFinishTime = raceTime`; final position counts rivals with a smaller finish time; car coasts under neutral controls; overlay shows `FINISH · Pn`, total time, best lap and `R Restart · M Mute`.
- Overlays are pure derived state (`overlayState()`), only rewritten by HUD when the signature changes.

### Rivals (`src/car/Rival.ts`)

Three rivals (A. Patel blue, M. Chen yellow, S. Jones green) start staggered behind the player's left-lane slot. Each uses a `CarModel` with a unique `paintColor`. AI state: `distance` since GO, speed, lane (`±1.6 m`), lap, finished/finishTime. Every fixed step:

- Compute distance to the next `track.routeCorners` entry; target corner speed `15.2 × (0.7 + 0.3×pace)`; allowed speed `sqrt(vCorner² + 2×7.6×max(0, dist − 8.5))`; target = min(topSpeed=`43×(0.66+0.34×pace)`, allowed).
- Accelerate with `engineAccelAtSpeed(v, 3.0×(0.95+0.12×pace), topSpeed)` or brake at 7.6 m/s².
- Advance `distance`; progress = `startProgress + distance/totalLength`; place via `track.frameAt(progress, lane)`; damp yaw toward tangent (10/s); steering visual from yaw error + upcoming corner; body roll from `v²/22`.
- Completed laps = `floor((distance − (startOffset + startBack)) / totalLength)` once past the line. On reaching `CONFIG.race.laps`, set `finished`, `finishTime = raceTime`, then ease to a stop; no further rank changes for unfinished players.

Rivals never leave the asphalt (they are placed by Track frames) and do not collide with cars. Live player position = 1 + rivals that are finished or have greater distance. Final position = 1 + rivals finished with earlier finishTime.

## World

### Grid circuit (`src/world/Track.ts`)

`STREET_CORNERS` (12 vertices, clockwise) with `START_LINE=(0,55)` inside the south edge (`C11 → C0`, 140 m). Edges: 140, 30, 35, 50, 45, 45, 160, 45, 45, 50, 35, 30 = 710 m. Physics segments: `START → C0 → … → C11 → START` (13 straight segments). Progress 0 at the start line; `routeCorners[0..11]` hold each corner's progress and turn sign (+1 left / −1 right).

Surface meshes (built from the 12 physical edges, no spline ribbons):

- Road: non-overlapping asphalt strips shortened by `halfWidth` at each end + axis-aligned `2×halfWidth` square junction pads at all 12 corners and at the straight start-line joint; 4 colour bands, subtle per-quad tint, world-space UVs (`x/3.2, z/3.2`) with a 128² procedural tarmac CanvasTexture; roughness .95.
- Pavements/kerbs: strips from vertex to vertex on both sides; per-edge sub-centimetre lift `(index % 5) × 0.0016` avoids z-fighting where inner-corner strips overlap. Kerb risers line road strips and all four sides of junction pads.
- Double yellow lines along every street between junctions (4 strips per edge, cut back from the corners), plus 14×2 chequered start/finish line.
- `frameAt`, `closestPoint`, `constrainVehicle`, `distanceToCenterline`, `sidewalkYForEdge`.

### Terraces (`src/world/Townhouse.ts`, `World.createTerraceRows`)

`TownhouseKit` owns one box/plane/cylinder/roof-extrusion geometry set, colour-keyed standard materials, a CanvasTexture sash window, panel-door textures per door colour and a soft contact-shadow texture. `TerraceRow` builds 3-storey, 5.2 m-frontage × 6.8 m-deep houses (body 8.55 m, roof rise 2.25 m): body, plinth, two string courses, cornice, slate roof prism, fascia, chimney stack + cap + two terracotta pots, door plane/step/canopy, downpipe, six sash windows per unit, plus a footprint contact shadow. Party walls touch exactly.

`World` auto-packs both sides of every street edge:

- `ROW_OFFSET = 5.8 + 0.22 + 2.6 + 0.18 + 3.4 = 12.2 m`.
- Inside-of-turn clearance = `ROW_OFFSET + depth/2 + 0.08 = 15.68 m` (adjacent inner rows cannot overlap at the back); outside clearance = corridor half-width `8.62 + 0.28 = 8.9 m`.
- Units = `floor((edgeLength − cStart − cEnd) / 5.2)`; all units are centred in the leftover space. Current result: **22 rows, 148 townhouses**, with 22 OBB colliders (one per row) for camera avoidance.
- Style cycles redbrick / cream / stock / umber; wall colour, chimney side, door position, door colour and window rhythm vary deterministically by unit index + row variation.

After all rows are created, `mergeStaticGroup(terraces)` bakes every townhouse mesh into material/geometry buckets (≈25 meshes total for the entire town) and returns merged geometries owned/disposed by World.

### Streetscape (`src/world/Streetscape.ts`)

- Lamp posts on both pavements of every edge (4.5..length−4.5 every 17.5 m): base, pole, brass collar, emissive glass, 4-sided cap, finial.
- Plane trees: deterministic scatter (seed 20261215, attempts 5000, target 92, min spacing 5 m, radius 104 m) rejecting points inside the street corridor (`distanceToCenterline < 8.77 m`) or any row OBB inflated by 1.1–1.4 m. 92 trees currently; trunk + three icosahedron blobs.
- Street furniture: 11 benches + bins near the kerb, 8 red pillar boxes, 12 bollards, and a bus shelter + sign on the south street's north pavement.
- Start/finish gantry at progress 0: posts, trusses, banner box and two banner planes with an auto-fitted canvas texture `SAGEBROOK STREET CIRCUIT`.
- Everything (including nested groups) is merged by `mergeStaticGroup(this.group)` into a handful of meshes; merged geometries are disposed on teardown.

### Terrain, environment and rendering

- `Terrain`: 520 m × 520 m, 150-segment non-indexed height field; analytic rolling sine hills blended into a circular flat town pad (radius 112 m, blend 30 m). Vertex colours give low-poly grass variation.
- `Environment`: gradient sky dome (horizon = fog colour), hemisphere fill, directional sun with follow rig (1 m snapped target, ±74 m shadow extents, far 230, map 2048 high / 1024 low, radius 2.5, bias −0.0004, normalBias 0.045). PCFShadowMap.
- `SceneManager`: scene background = fog colour, **`Fog(fogColor, 48, 158)`** so the ±260 m terrain boundary never shows from the grid/camera envelope; environment texture (PMREM of `RoomEnvironment`) with intensity 0.38 for paint, chrome, glass and rims; disposed on teardown.
- `Renderer`: WebGL2, antialias on high only, pixel ratio cap 2 high / 1 low, ACES Filmic tone mapping, sRGB, PCF shadows, resize handling, `?quality=low` preset (`main.ts` reads `quality` query) uses 1024² shadows, no MSAA and ratio cap 1.
- `CarModel`: three extruded body profiles (shell, greenhouse, roof), shared unit box/cylinder/plane, emissive materials for lamps, instanced 11-lug tread and 6 lug nuts per wheel, two additive flame cones per exhaust, contact-shadow plane on the root, and three chrome emblem tori. Before exhausts are built, `mergeStaticGroup(this.body)` bakes ~120 static body parts into material buckets; wheels (4×14 meshes) and two flame groups stay dynamic. Light materials (`tailLight`, `reverseLight`) are shared references so dimming/brightening still works after merging.

### Draw-call budget (measured via `getState().renderer.calls`)

| Scene | Before merging | After merging |
| --- | --- | --- |
| Grid countdown (4 cars + town) | ~1,300+ | **~555** |
| Racing near start | — | **~603–650** |

Merged geometry increases the triangle count on screen (~220k incl. shadows; ~50k for townhouses because buckets span the whole town and lose per-row culling) but cut draw-call CPU cost is the win. No CSS `backdrop-filter` blurs remain over the WebGL canvas.

## Audio (`src/audio/GameAudio.ts`)

No files. On the first keydown/pointerdown the class creates an AudioContext, a master gain (0.32, mute-toggleable) and a shared 1.2 s white-noise buffer. Sources:

- Engine: sawtooth + detuned square (0.35 gain) → lowpass (230–1730 Hz depending on speed/throttle) → gain `0.018 + 0.036×throttle + 0.017×speedRatio` (near-silent when paused).
- Tyres: looped noise → bandpass 950 Hz Q1.6 → gain from `clamp((|lateralSpeed| − 0.8)/5, 0, 1) × 0.085`.
- Nitrous: noise → highpass 1600 Hz → gain 0.1 while boosting and not paused.
- Kerb: noise → lowpass 160 Hz → gain `clamp(kerbImpact, 0.18, 1) × 0.16` while `edgeContact`.
- One-shot oscillators: `playBeep` for countdown (440 Hz) and GO (880 Hz); `playChime` (880/1108/1319 Hz triangle arpeggio) for lap completion and finish. Mute is `M` / `toggleMute()`.

All parameter automation uses `setTargetAtTime`; audio failures are swallowed so the game never breaks without Web Audio.

## Input, HUD, accessibility and robustness

- `InputManager` actions: `accelerate` (W, ↑), `brake` (S, ↓), `steerLeft` (A, ←), `steerRight` (D, →), `nitrous` (Shift L/R), `handbrake` (Space), `pause` (P), `restart` (R), `lookBack` (B), `mute` (M). `bind(action, ...codes)` replaces a binding. Keyboard preventDefault applies to mapped codes except when Meta/Ctrl/Alt is held. Window blur/tab hide clears pressed + transient state. Pointer lock on canvas click (movement < 5 px) or click-drag fallback; wheel normalised and clamped ±240/event.
- `HUD`: timing card (lap/3, position, FPS, timer, best lap, S1/S2), dash (speed, gear, nitrous state + bar, model label), controls (keys + B/P/R/M hint line), mouse hint, boost vignette (`data-active`), full-screen overlay (`countdown`, `go`, `paused`, `finished`). DOM writes are guarded by previous-value caches. Fonts are 11–12 px minimum for labels with ≥0.8 alpha; panels are opaque glass without backdrop blur.
- WebGL fallback: `main.ts` wraps `new Game(...)` in try/catch; `showFatalError()` replaces `#app` with a styled `.fatal` card explaining WebGL 2 is required. Tested by nulling `getContext('webgl2'/'webgl')` in Playwright.
- Debug API: attached only when `import.meta.env.DEV`; the production build contains no callable `window.__game`.

## Extension seams

- New race features live in `Game.fixedUpdate`/`finishRace` and `LapTracker`; keep HUD rendering derived from `getHudState`.
- Ghost: record interpolated poses + `trackProgress` per fixed step of the best lap, persist compressed samples under a second localStorage key, replay in renderFrame; `Rival` already demonstrates track-frame playback.
- Real GLB Hilux: implement `applyState` + `resetPose` on a view wrapper, keep `paintColor` option for variants and `CarModel`/`HILUX` dimensions for physics.
- Car-to-car collisions: add a vehicle contact resolver in Game or a shared `RaceWorld` layer using track progress/lateral separation; do not hide it inside `Rival` or `CarModel`.
- Extra city blocks: `STREET_CORNERS` drives roads, rows, lamps, rivals; trees/furniture are generated procedurally and merged automatically. If adding non-route decorative streets, extend `Track` mesh generation rather than drawing ad-hoc boxes so progress/pavement geometry stays consistent.
