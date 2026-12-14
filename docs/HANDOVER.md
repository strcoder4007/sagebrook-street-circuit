# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Riny Land** — open-world free-roam Hilux driving around a 12-street London-style grid, no racing or opponents |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Vite/Playwright dev tooling only |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) — remote name may still say sagebrook; package/build is Riny Land |
| World | 710 m orthogonal grid, 12 right-angle junctions, 22 terrace rows / **148 townhouses**, **104 plane trees**, 7 parked cars, lamps, benches, bins, post boxes, bollards, bus shelter, RINY LAND gateway arch + welcome board, circular stone boundary wall (118.35 m radius; car boundary 118 m) |
| Handling | Ramped pedals, realistic acceleration/braking, throttle-gated nitrous, Space drift above 6 m/s / handbrake below, extra grass drag |
| Collisions | Pure SAT OBB resolver + circular boundary: push-out, restitution 0.18, tangential friction, speed/angle-dependent yaw kick; colliders for rows, trees, lamps, furniture, parked cars, gateway posts, welcome board |
| HUD | Minimal: top-right FPS/HDG/POS/SURFACE counters; bottom-right SVG speedometer (km/h, gear, nitrous, DRIFT tag); `PAUSED` overlay only. No world name, no controls, no race UI |
| Audio | Procedural Web Audio engine/tyres/nitrous/off-road rumble + crash thud, `M` mute |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **12/12 passed** |
| Browser tests | `npm run test:e2e` — **13/13 passed** in installed Google Chrome, no console errors/warnings |
| Screenshots | 15 verification PNGs in `screenshots/` |

## Requirements delivered in the latest pass

1. **Green road corners fixed + street detail upgraded**
   - Root cause: old `Track.buildSurfaceMeshes` emitted junction pad quads in `(NW, NE, SW, SE)` order, which had downward normals and were back-face culled, showing the green terrain through the hole. New junction pads use `(west-south, east-south, west-north, east-north)` winding with an explicit comment and unit-verified surface classification. Visual check: `screenshots/10-cornering.png` and junction shots show asphalt at every corner.
   - Track detail: shaded tarmac bands with noise texture, slab-pattern pavement texture, double yellow lines, broken white centre lines, zebra crossings and stop bars before every junction, circular cast-iron manholes with inner rings, kerb faces.
   - Streetscape detail: parked low-poly cars with wheels/glass/lamps, expanded props list (bus shelter, bus sign, bollards, benches, bins, post boxes), 104 trees.
2. **Free roam + map boundary**
   - Removed `Track.constrainVehicle` / `roadContact` / `routeCorners`. `Track.surfaceInfoAt` returns `road | pavement | grass` and surface height; `Car` rides on whatever is underneath and takes extra drag on grass.
   - Circular boundary radius 118 m enforced per car corner in `resolveCarCollisions`; visible stone wall segments + pillars at 118.35 m. Terrain pad radius raised to 126 m so the playable area stays flat; terrain mesh enlarged to 700 m / 170 segments and fog ends at 156 m to hide the outer edge.
3. **No racing elements**
   - Deleted `src/car/Rival.ts`, `src/race/LapTracker.ts`, `tests/unit/lapTracker.test.ts`, `tests/unit/trackConstraint.test.ts`. `Game.ts` has no countdown, timer, lap, sector, rank, finish or best-lap storage. `R` resets the car to spawn. Old checker start line and racing HUD/control-limit/welcome-copy removed.
4. **Richer map/world**
   - 12-street grid retained with 22 rows / 148 townhouses, 104 trees, 7 parked cars, detailed roads and pavements, RINY LAND gateway and welcome board, stone boundary wall.
5. **Rename to Riny Land**
   - `index.html` title/description/aria, package name `riny-land` v0.4.0, README/docs, fallback card, debug `world.name = 'Riny Land'`.
   - In-world text: gateway banner reads **RINY LAND — OPEN COUNTRY DRIVE**; welcome board reads **RINY LAND — ROAM FREELY · EXPLORE THE TOWN**.
   - Note: the physical directory `/Users/str/Projects/sahara-sim-threejs`, git remote URL and GitHub repo name were not renamed automatically; only app/package/docs branding changed.
6. **Minimal clean HUD with counters + speedometer**
   - Removed title, place, controls legend, hint, lap/position/sectors/best/race timer. Added top-right FPS/HDG/POS/SURFACE counters and bottom-right speedometer cluster (SVG arc, km/h, gear, nitrous bar, DRIFT tag). Pause overlay is a plain `PAUSED` card with no controls text.
7. **Space drift with speed threshold**
   - `controls.drift` (Space, gamepad A) engages drift at ≥ `driftMinSpeed` 6 m/s: `driftLateralGrip` 1.45, `driftDeceleration` 2.3, `driftYawBoost` 1.3, `driftSteerBoost` 1.22. Below 6 m/s it applies `lowSpeedHandbrakeDecel` 5.5 and keeps `drifting = false`. HUD shows `DRIFT` tag and tyre squeal rises with lateral slip.
8. **Realistic car collisions**
   - `src/physics/carCollision.ts`: SAT OBB car-vs-static-boxes + circular boundary, minimum-translation push-out, restitution 0.18, capped tangential friction, yaw kick from contact lever arm × impact speed × 0.011 rad clamped at 0.17 rad per hit. Flat head-on hits do not spin; oblique/corner hits do; faster impacts twist more. Camera impact shake + debounced crash thud.

## Verification performed

- `npm run build` — passes (only the expected Three.js >500 kB advisory).
- `npm run test:unit` — **12/12 passed**: drive math (5), car collision (5), surface/grid (2).
- `npm run test:e2e` — **13/13 passed** on fresh dev server in Chrome without console errors/warnings:
  - load/HUD/name/world counts/draw calls (<900; measured ~309), showcase screenshots
  - free roam onto pavement/grass + HUD surface/coords/speed updates
  - pedal ramps, engine taper, coasting, W+S brake priority
  - 100 km/h braking distance (~40 m) and reverse gear/HUD
  - nitrous gating, boost, FOV/vignette, recharge, empty tank
  - Space drift vs normal cornering vs low-speed handbrake, DRIFT tag
  - square hit vs oblique yaw twist vs boundary containment (all 4 corners inside)
  - pause/reset/mute behaviour and clean pause overlay
  - camera stability/follow/look-back/drag orbit/pitch clamps/zoom/recentre/obstruction/pointer lock
  - long-stall clamp, resize HUD/car framing, `?quality=low`, WebGL fallback
- Screenshots inspected: gateway/RINY LAND banner, HUD, drift HUD tag, cornering/junction asphalt, boundary/off-road grass, welcome board.

## Bug fixed during this pass

- `Car.reset()` snapshotted `previousPosition` before grounding `position.y` to the surface height. On the first render before the first fixed step, interpolation produced `y = 0`, causing the camera terrain-clearance probes to shorten the boom at startup (camera settled from ~7.9 m to 8.8 m over two seconds). Now `position.y` is set before snapshotting `previousPosition`; camera stability test passes at ±0.002 m and spawn camera distance is 8.800 m.
- Crash audio spam while leaning against a wall: `Car.collisionImpact` now reports per-step incoming normal speed, and `Game` plays the crash only above 1.2 m/s with a 0.22 s cooldown.

## Tuning cheat sheet (`src/config.ts`)

| Area | Key values |
| --- | --- |
| World | terrainSize 700, terrainSegments 170, townPadRadius 126, fog 46–156, boundaryRadius 118 |
| Car | maxSpeed 43 m/s, nitroMaxSpeed 55 m/s, engineAcceleration 3.0, brakeDeceleration 9.5, reverseMaxSpeed 9, offRoadDrag 0.7, coastDeceleration 0.45, lateralGrip 10 |
| Drift | driftMinSpeed 6, driftLateralGrip 1.45, driftDeceleration 2.3, driftYawBoost 1.3, driftSteerBoost 1.22, lowSpeedHandbrakeDecel 5.5 |
| Nitrous | duration 4.5 s, recharge 16 s, regen delay 1.2 s, nitroAcceleration 5.8 |
| Pedals/steer | throttle rise/fall 0.22/0.12, brake 0.14/0.10, maxSteerAngle 0.58, lateralAccelLimit 26 |
| Collisions | restitution 0.18, tangentialFriction 0.025, frictionMax 0.28, yawFactor 0.011, maxYawKick 0.17, slop 0.003 |
| Spawn | (-10, 53.4), yaw π/2 (east) |
| Camera | fov 58, distance 5–14 (initial 8.8), elevation 0.07–1.05 (initial 0.26), impactShake 0.1, followSharpness 11, yawFollowSharpness 4.8 |

## Known limits / intentionally deferred

- No moving traffic or dynamic car-to-car collision; parked cars are static colliders.
- No skid marks, tyre smoke or spark particles (hooks exist: `car.lateralSpeed`, `car.drifting`, `car.impact`, `car.collisionImpact`).
- No ghost/replay, GLB model swap, key-rebinding UI, touch controls, gamepad menu navigation.
- No wheel-level suspension/damage model; each obstacle is a single OBB. Terrain is flat inside the 126 m pad, so grass driving does not use rolling hills.
- Old localStorage key from the racing build is simply ignored; no migration needed.
- Repo directory/GitHub remote name is unchanged; app/package title is Riny Land.
- `window.__game` debug API and `screenshots/` are DEV/test surfaces.

## Commands

```bash
npm install
npm run dev
npm run build
npm run test:unit
npm run test:e2e
```

Node 24 recommended (22.18+ needed for native TS type stripping in `node --test`); E2E uses installed Google Chrome (`channel: 'chrome'`).
