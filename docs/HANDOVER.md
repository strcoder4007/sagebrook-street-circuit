# Handover

## Status snapshot

| Item | State |
| --- | --- |
| Game | **Sagebrook Street Circuit** — 3-lap Hilux street race against 3 AI rivals on a 12-street London grid |
| Stack | Three.js 0.187, TypeScript 7, Vite 8, Vite/Playwright dev tooling only |
| Repository | `https://github.com/strcoder4007/sagebrook-street-circuit` (`main`) |
| World | 710 m orthogonal grid, 12 right-angle corners, 22 terrace rows / **148 townhouses**, **92 trees**, lamps, benches, bins, post boxes, bollards, bus shelter, start gantry |
| Handling | Ramped pedals, realistic acceleration/braking, throttle-gated nitrous, velocity-vector drift |
| Race flow | 3-2-1-GO countdown, 3 laps, position, S1/S2 sectors, finish overlay, `R` restart, `P` pause, best lap in `localStorage` |
| Audio | Procedural Web Audio engine/tyres/nitrous/kerb/beeps/chimes, `M` mute |
| Build | `npm run build` passes (Vite advisory chunk-size warning only) |
| Unit tests | `npm run test:unit` — **13/13 passed** |
| Browser tests | `npm run test:e2e` — **13/13 passed** in installed Google Chrome, no console errors/warnings |
| Screenshots | 17 verification PNGs in `screenshots/` |

## What changed in this pass

This pass implemented the review backlog and the follow-up world direction (“way more houses and trees; road in grids like London streets”):

### Driving feel
- **Braking:** `brakeDeceleration` 20 → **9.5 m/s²** (≈0.97 g); 100–0 km/h now ≈41–43 m with pedal ramp (measured in E2E and unit tests).
- **Acceleration:** `engineAcceleration` 8.4 → **3.0 m/s²**, giving 0–100 km/h ≈11 s; high-speed thrust visibly tapers (unit + E2E tested).
- **Pedal ramps:** `throttleAmount`/`brakeAmount` are ramped (0.22 s / 0.14 s rise, faster releases). Gamepad RT/LT are analog too.
- **Nitrous:** only works with throttle (and not while braking/reversing); expressed as seconds: 4.5 s usable, 16 s recharge after a 1.2 s delay. Empty tank + Shift does nothing.
- **W+S:** brake wins (throttle target forced to 0, brake force applies).
- **Kerb contact:** scrub reduced to 0.04–0.35% per step, outward lateral velocity is gently reflected (0.28 restitution) and yaw is nudged back toward the road. Camera shake + kerb audio rumble added.
- **Steering authority:** `lateralAccelLimit` 14 → **26 m/s²**, lock ≈5° at 30 m/s (was 2.7°), max lock 0.58 rad low speed.
- **Slip/drift:** car now carries a world velocity vector; momentum is re-projected after each yaw change, with lateral grip decaying it at 10/s (1.9/s with handbrake). Handbrake turns produce real lateral slip (E2E: ~8 m/s lateral vs ~2 m/s normal at 18 m/s).
- **Visual interpolation:** wheel spin, steering angle, acceleration pitch/roll, brake/reverse lights, flames and clock time are stored in previous/current snapshots and interpolated in `Car.syncModel(alpha, frameDt)`.

### Race flow, rivals and gameplay
- **Countdown:** 3 s overlay (3, 2, 1, Get ready) with beeps; cars parked until GO, held throttle launches at lights-out. 0.9 s GO! banner.
- **Laps/finish:** 3 laps; finish overlay shows final position, total time, best lap; car coasts behind the panel. HUD shows `Lap n/3`, `Pn/4`.
- **Restart/pause:** `R` restarts from grid countdown; `P` toggles pause (clock, cars, countdown and rivals freeze); `M` mutes audio.
- **Best lap persistence:** saved under `localStorage["sagebrook-street-circuit-best-lap-v1"]` on a faster lap/finish, loaded on page start, preserved on restart. E2E covers finish → save → reload.
- **Sectors:** S1/S2 split times recorded at 1/3 and 2/3 lap progress and shown in the timing card.
- **Opponents:** 3 AI rivals (`Rival.ts`) in blue/yellow/green Hiluxes; follow the grid at ±1.6 m lanes, brake for every 90° corner, race 3 laps with their own pace/finish times. Live/final position is ranked by distance and finish time. No car-to-car collision physics.
- **Track variety / new world:** the oval is replaced by a 12-street horizontal/vertical grid circuit with 12 right-angle corners and jog chicanes; all streets are generated from `STREET_CORNERS`.
- **Way more world:** 22 packed terrace rows (148 units) cover every street edge within inner/outer corner clearances; 92 plane trees are scattered in back gardens/blocks/corners; lamps line both pavements; benches, bins, pillar boxes, bollards and a bus shelter add street life. None of the furniture has colliders (the car stays on the road anyway).
- **Gamepad:** standard mapping (left stick steer, RT throttle, LT brake, A handbrake, X/B nitrous) merged with keyboard controls.
- **Look-back:** hold `B` to swing the chase camera in front of the car; release to return behind.

### Audio and feedback
- **Procedural audio** (`src/audio/GameAudio.ts`): engine saw/square through low-pass driven by speed/throttle, tyre squeal from lateral slip, nitrous whoosh, kerb rumble from edge contact, countdown/GO beeps and lap/finish chimes. Lazy AudioContext unlock on first key/pointer; graceful failure.
- **Feedback:** kerb impact camera shake, HUD blue/orange boost vignette, exhaust flames, FOV kick, nitro gauge states.

### Visuals, performance and robustness
- **Fog is now applied** (`scene.fog = Fog(fogColor, 48, 158)`) and ends before the terrain edge can show from the grid/camera envelope.
- **Environment map:** PMREM `RoomEnvironment` applied via `scene.environment` (intensity 0.38) so paint, chrome, glass and rims pick up reflections.
- **Camera:** near plane 0.1 → 0.3, minimum collision distance 0.45, look-ahead shortens when zooming in so the whole Hilux stays in frame.
- **Shadows:** extent ±46 → **±74 m**, far 230, map 2048 (1024 on low quality).
- **Ground:** procedural tarmac noise texture with world-space UVs; band tint variation reduced; soft contact shadows under every car and terrace footprint.
- **Performance:** `mergeStaticGroup()` bakes all terrace geometry into ~25 material/geometry buckets, Streetscape into a handful of meshes, and each `CarModel`'s ~120 static body parts into material buckets. Draw calls on the grid fell from ~1,300+ to **~555–650** with 4 cars; HUD `backdrop-filter` blurs removed. `?quality=low` uses no MSAA, pixel ratio cap 1 and 1024² shadows.
- **HUD accessibility:** labels raised to 11–12.5 px with higher contrast/opacity; larger keycaps; overlay text is large and high contrast.
- **WebGL fallback:** startup failure renders a `.fatal` card explaining WebGL 2/hardware acceleration instead of a blank page.
- **Debug API is DEV-only:** `window.__game` is no longer attached in production builds.

### Code, tests and docs
- **Unit tests:** now 13 tests across `driveMath.test.ts`, `lapTracker.test.ts`, `trackConstraint.test.ts`, run via `npm run test:unit` (`node --test tests/unit/*.test.ts`). E2E matches `**/*.spec.ts`; `npm test` runs both.
- **Cleanup:** removed unused `InputManager.isMouseDown`/mouse-button set, `Terrain.getSurfaceHeightAt` and grid cache, `SceneManager.remove`, `ThirdPersonCamera.currentDistance`; replaced nitro capacity/drain constants with seconds.
- **Documentation:** README, AGENTS, ARCHITECTURE and this file fully rewritten for the grid racing build.

## Verification summary

- `npm run test:unit` — **13/13**
  - 0–100 km/h with natural curve: >10 s; brake distance ≈40 m; pedal ramps ramp/release; steering lock at 30 m/s >4° with ≥24 m/s² authority; nitrous/coast/reverse math.
  - Lap arming, beginRace, 3-lap finish, sector splits, best-lap reset/persistence, reverse-over-line guard.
  - Grid has 12 orthogonal edges + 12 corners; all four corners stay within the 5.7 m limit across 30+ poses at street edges/90° corners; progress round-trips all corners.
- `npm run test:e2e` — **13/13** in Google Chrome via Playwright
  1. Load: world counts, low draw calls (<900), countdown grid, rivals present, HUD/sector/position markup, chase pose, showcase screenshots.
  2. Countdown holds grid under held W; GO overlay; clock and rivals released; HUD updates.
  3. Pedal ramp sampling, launch accel ≈3 m/s², speed after 2 s, coasting gentleness, high-speed taper, W+S brake-wins; driving screenshot.
  4. 100→0 km/h in 2.5–3.7 s over 37–52 m, decel windows 8.6–10.4 m/s², stop then reverse gear/R; reversing screenshot.
  5. Shift-only does nothing; W+Shift boosts, drains, raises FOV, flame/vignette/HUD states; gradual recharge; empty tank cannot boost.
  6. Handbrake drift lateral slip >4.5 m/s and >2.2× normal cornering slip; still on asphalt.
  7. Missed 90° corner + hard kerb scrape + shallow 10° scrape: `cornerLateralMax ≤ 5.705`, edge contact occurs, shallow scrape retains >17.5 m/s.
  8. Pause freezes clock/car; resume continues; R restarts countdown; armFinalLap + drive across line finishes, saves best, shows FINISH/P1 overlay; reload restores best from localStorage.
  9. Camera stationarity, follow, look-back, drag orbit, pitch clamps, zoom 14/5, obstruction outside `terrace-11-right`, recentre, pointer lock + unlock.
  10. 0.9 s stall moves the car only a bounded catch-up amount (<1.1 m); handbrake still stops afterwards.
  11. Resize 1440×900 → 960×600 → 780×1000 → restored with HUD panels non-overlapping and car framed.
  12. `?quality=low` reports low quality/pixel ratio.
  13. WebGL denial shows the `.fatal` fallback and no `window.__game`.
- `npm run build` — passes; only the known >500 kB Three.js chunk advisory.
- 17 screenshots generated fresh in `screenshots/`.

## Deliberately deferred (not done in this pass)

| Item | Why / suggested approach |
| --- | --- |
| Ghost car | Medium/big: record normalized best-lap samples (time, progress, lateral, yaw, wheelSpin, steer) to localStorage and replay with a translucent CarModel. Sectors + best-lap storage are already in place. |
| Full key-rebinding UI | `InputManager.bind()` exists and is documented; a settings overlay + persisted JSON is the remaining work. |
| Real GLB Hilux | Needs an external/licensed model asset; keep `applyState`/`resetPose` + `paintColor` seam. |
| Skid marks / tyre smoke / kerb sparks | `lateralSpeed`, `edgeContact`, `kerbImpact` are exposed; add a pooled Points/instanced FX system. Currently feedback is audio + camera shake + vignette. |
| Car-to-car collisions | Rivals are kinematic and pass-through with the player. Add a contact resolver or physics adapter; current ranking/lap logic already supports it. |
| Skid/speed-streak lines | Vignette done; optional speed-line overlay not built. |
| Street props with physics / parked cars | Furniture is visual only and merged; no colliders. No parked cars added. |
| Touch/mobile controls, gamepad menus | Keyboard + gamepad driving only. |
| CI browser matrix | Local Chrome tests pass; add GitHub Actions with bundled Chromium for Linux. |
| Centralised geometry/material helper | `TownhouseKit`, `Streetscape`, and `CarModel` still each own similar box/material helpers for their distinct caching/key needs. Functional, low urgency. |

## Rival AI notes / risks

- Rivals are simulated kinematically on Track frames (not full Car physics), so they always stay on the road and never get stuck on kerbs. They slow to ~12–15 m/s for all 12 grid corners; top speeds 38–42.7 m/s depending on pace.
- They do not collide with each other or the player. A player can drive through a rival visually; ranking is based on distance/finish time.
- Rivals freeze when the player finishes. If a rival had already finished earlier, its finish time counts ahead of the player.
- Only the first corner approach was observed in a throttled headless soak; full 3-lap AI pacing is arithmetic from the progress model rather than a wall-clock E2E test. If you change `STREET_CORNERS`, corner lengths, or rival pace, do a full-race soak in a foreground browser.

## Tuning cheat sheet (`src/config.ts`)

| Want to change | Values |
| --- | --- |
| Top speed / acceleration | `car.maxSpeed` (43 m/s), `car.engineAcceleration` (3.0), `car.engineAcceleration` scaling |
| Brake bite / distance | `car.brakeDeceleration` (9.5), `car.brakeRiseTime` |
| Pedal feel | `car.throttleRiseTime`/`throttleFallTime`, `brakeRiseTime`/`brakeFallTime` |
| Coasting | `car.coastDeceleration`, `car.coastDrag` |
| Steering / grip | `car.maxSteerAngle`, `lateralAccelLimit` (26), `steerSharpness`, `steerReturnSharpness` |
| Drift | `car.lateralGrip` (10), `car.handbrakeLateralGrip` (1.9), `handbrakeYawBoost` (1.3), `handbrakeDeceleration` (5.5) |
| Nitrous | `nitroAcceleration` (5.8), `nitroMaxSpeed` (55), `nitroDurationSeconds` (4.5), `nitroRechargeSeconds` (16), `nitroRegenDelay` (1.2) |
| Kerbs | `edgeScrubMin/Max/Scale`, `kerbBounceRestitution` (0.28), `kerbYawNudge` (2.2) |
| Race | `race.laps` (3), `countdownSeconds`, `goBannerSeconds`, `rivals[]` (name/color/startBack/lateral/pace) |
| Camera | `camera.fov`, `speedFovBoost`, `nitroFovKick`, `lookAhead`, `initialDistance`, `minDistance`, `maxDistance`, `manualLookHold`, `recenterSharpness`, `kerbShake`, `near` |
| World/fog/shadow | `world.fogNear/fogFar` (48/158), `townPadRadius`, `track.halfWidth`, `sidewalkWidth`, `kerbWidth`; Environment constants `SHADOW_EXTENT` (74), map size via quality |
| HUD/world colors | `Track.ts` asphalt/yellow/checker colors, `Townhouse.ts` `TOWNHOUSE_PALETTES`, `CarModel` material colors |

When changing `track.halfWidth`, track fencing, terrace constants or row packing, update the mirrored constants in tests (`ROAD_HALF_WIDTH = 5.8`, `EDGE_MARGIN = 0.1`, `SOUTH_STREET_Z = 55`, `PIVOT_LOOK_AHEAD = 2.2`) and re-run unit + E2E. Better: export/read them from config in tests if you tune frequently.

## Deployment

```bash
npm ci
npm run build
# deploy dist/ to any static host
```

Single-page static app; no backend, auth, analytics or env vars. Vite `base` default `/`; add `vite.config.ts` if hosting under a sub-path. Add `?quality=low` for low-power devices (URL query preserved by static hosts).

## Ownership / credentials

- GitHub repository `strcoder4007/sagebrook-street-circuit`, pushed from this machine via authenticated `gh` CLI. No tokens/secrets in the repo. Use GitHub transfer or add a collaborator to hand over.
- Fan-made prototype; Toyota Hilux is a trademark of Toyota Motor Corporation, used only to describe the procedural vehicle. No third-party art/audio/models bundled.
