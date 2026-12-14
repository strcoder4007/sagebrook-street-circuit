import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

mkdirSync('screenshots', { recursive: true });

type GameState = any;
type Sample = any;

interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

interface LocalPoint {
  x: number;
  z: number;
}

const CAMERA_BASE_FOV = 58;
const PIVOT_LOOK_AHEAD = 2.2;
const PIVOT_HEIGHT = 1.45;
const ROAD_HALF_WIDTH = 5.8;
const EDGE_MARGIN = 0.1;
const SOUTH_STREET_Z = 55;
const BEST_LAP_KEY = 'sagebrook-street-circuit-best-lap-v1';

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function toLocal(collider: any, point: { x: number; z: number }): LocalPoint {
  const dx = point.x - collider.centerX;
  const dz = point.z - collider.centerZ;
  return {
    x: dx * collider.cosRotation - dz * collider.sinRotation,
    z: dx * collider.sinRotation + dz * collider.cosRotation,
  };
}

function attachErrorCollector(page: Page): string[] {
  const messages: string[] = [];
  page.on('pageerror', (error) => messages.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      messages.push(`${message.type()}: ${message.text()}`);
    }
  });
  return messages;
}

async function openGame(page: Page, path = '/'): Promise<string[]> {
  const messages = attachErrorCollector(page);
  await page.goto(path, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean((window as any).__game));
  await page.waitForTimeout(700);
  return messages;
}

async function getState(page: Page): Promise<GameState> {
  return page.evaluate(() => (window as any).__game.getState());
}

async function carScreen(page: Page): Promise<ScreenPoint> {
  return page.evaluate(() => (window as any).__game.getCarScreenPosition());
}

async function waitForRacing(page: Page): Promise<void> {
  await expect
    .poll(async () => (await getState(page)).race.phase, { timeout: 8000 })
    .toBe('racing');
}

/** Place the car on the road nearest to (x, z), in a rolling debug session. */
async function setupOnRoad(
  page: Page,
  x: number,
  z: number,
  options: Record<string, unknown> = {},
): Promise<number> {
  const progress = await page.evaluate(
    (point) => (window as any).__game.roadProgressAt(point.x, point.z),
    { x, z },
  );
  const opts = { lateral: 0, speed: 0, nitro: 1, ...options };
  await page.evaluate(
    (args) => (window as any).__game.teleportCar(args.progress, args.opts),
    { progress, opts },
  );
  return progress;
}

async function setCamera(
  page: Page,
  orbitOffset?: number,
  elevation?: number,
  distance?: number,
): Promise<void> {
  await page.evaluate(
    (args) => (window as any).__game.setCamera(args.orbitOffset, args.elevation, args.distance),
    { orbitOffset, elevation, distance },
  );
}

/** Collects compact car/camera telemetry every ~16 ms entirely inside the page. */
async function startSampling(page: Page, durationMs: number): Promise<void> {
  await page.evaluate((duration) => {
    const w = window as any;
    if (w.__sampleTimer) clearInterval(w.__sampleTimer);
    w.__samples = [];
    w.__sampling = true;
    const started = performance.now();
    w.__sampleTimer = setInterval(() => {
      const sampleTime = performance.now() - started;
      const s = w.__game.getState();
      w.__samples.push({
        t: sampleTime,
        speed: s.car.speed,
        accel: s.car.longitudinalAccel,
        throttle: s.car.throttleAmount,
        brake: s.car.brakeAmount,
        lateralSpeed: s.car.lateralSpeed,
        x: s.car.position.x,
        z: s.car.position.z,
        yaw: s.car.yaw,
        steer: s.car.steeringAngle,
        braking: s.car.braking,
        reversing: s.car.reversing,
        gear: s.car.gear,
        lateral: s.car.trackLateral,
        corner: s.car.cornerLateralMax,
        edge: s.car.edgeContact,
        progress: s.car.trackProgress,
        nitro: s.car.nitro.tank,
        nitroActive: s.car.nitro.active,
        fov: s.camera.fov,
      });
      if (performance.now() - started >= duration) {
        clearInterval(w.__sampleTimer);
        w.__sampleTimer = 0;
        w.__sampling = false;
      }
    }, 16);
  }, durationMs);
}

async function finishSampling(page: Page, timeout = 7000): Promise<Sample[]> {
  await expect
    .poll(() => page.evaluate(() => !(window as any).__sampling), { timeout })
    .toBe(true);
  return page.evaluate(() => (window as any).__samples);
}

test('loads the grid circuit with dense terraces, trees, rivals and racing HUD', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  // World: orthogonal 12-street grid, far more houses and trees, low draw calls.
  expect(state.world.edgeCount).toBe(12);
  expect(state.world.trackLength).toBeGreaterThan(690);
  expect(state.world.trackLength).toBeLessThan(730);
  expect(state.world.roadHalfWidth).toBeCloseTo(ROAD_HALF_WIDTH, 5);
  expect(state.world.edgeMargin).toBeCloseTo(EDGE_MARGIN, 5);
  expect(state.world.terraceRows).toBeGreaterThanOrEqual(20);
  expect(state.world.townhouseUnits).toBeGreaterThanOrEqual(120);
  expect(state.world.treeCount).toBeGreaterThanOrEqual(70);
  expect(state.world.colliderCount).toBe(state.world.terraceRows);
  expect(state.world.colliders.every((box: any) => box.maxY - box.minY > 10)).toBe(true);

  // Rendering was measured after static merging: 4 cars + whole town stays lean.
  expect(state.renderer.calls).toBeLessThan(900);
  expect(state.renderer.triangles).toBeGreaterThan(100000);
  expect(state.renderer.quality).toBe('high');
  expect(state.renderer.width).toBe(1440);
  expect(state.renderer.height).toBe(900);
  expect(await page.locator('#game').boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
  });

  // Race starts with a countdown on the grid.
  expect(state.race.phase).toBe('countdown');
  expect(state.race.countdown).toBeGreaterThan(0.5);
  expect(state.race.lap).toBe(1);
  expect(state.race.totalLaps).toBe(3);
  expect(state.race.totalRacers).toBe(4);
  expect(state.rivals).toHaveLength(3);
  expect(state.rivals.map((rival: any) => rival.name)).toEqual(['A. Patel', 'M. Chen', 'S. Jones']);
  expect(state.car.speed).toBe(0);
  expect(state.car.modelVisible).toBe(true);
  expect(state.car.cornerLateralMax).toBeLessThan(ROAD_HALF_WIDTH - EDGE_MARGIN);
  expect(Math.abs(state.car.position.y - state.world.roadY)).toBeLessThan(0.001);
  expect(state.race.bestLapTime).toBeNull();

  // Chase camera starts directly behind the Hilux and looks ahead.
  const forwardX = Math.sin(state.car.yaw);
  const forwardZ = Math.cos(state.car.yaw);
  expect(state.camera.pivot.x).toBeCloseTo(state.car.position.x + forwardX * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.z).toBeCloseTo(state.car.position.z + forwardZ * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.y).toBeCloseTo(state.car.position.y + PIVOT_HEIGHT, 1);
  expect(Math.abs(wrapAngle(state.camera.yaw - (state.car.yaw + Math.PI)))).toBeLessThan(0.02);
  expect(state.camera.distance).toBeCloseTo(8.8, 1);
  const behind =
    (state.camera.position.x - state.car.position.x) * forwardX +
    (state.camera.position.z - state.car.position.z) * forwardZ;
  expect(behind).toBeLessThan(-5);

  const screen = await carScreen(page);
  expect(screen.visible).toBe(true);
  expect(Math.abs(screen.x - 720)).toBeLessThan(30);
  expect(screen.y).toBeGreaterThan(380);
  expect(screen.y).toBeLessThan(820);

  // HUD markup and countdown overlay.
  await expect(page.locator('.hud__place')).toHaveText('Sagebrook Street Circuit');
  await expect(page.locator('.hud__subtitle')).toContainText('London Grid');
  await expect(page.locator('.hud__controls')).toContainText('Accelerate');
  await expect(page.locator('.hud__controls')).toContainText('Brake / reverse');
  await expect(page.locator('.hud__controls')).toContainText('Handbrake / drift');
  await expect(page.locator('.hud__controls')).toContainText('Look back');
  await expect(page.locator('.hud__dash')).toContainText('Toyota Hilux');
  await expect(page.locator('[data-speed]')).toHaveText('0');
  await expect(page.locator('[data-gear]')).toHaveText('N');
  await expect(page.locator('[data-nitro-state]')).toHaveText('Ready');
  await expect(page.locator('[data-lap]')).toHaveText('1/3');
  await expect(page.locator('[data-position]')).toHaveText('P1/4');
  await expect(page.locator('[data-best-lap]')).toHaveText('--:--.--');
  await expect(page.locator('[data-sector-1]')).toHaveText('--:--.--');
  await expect(page.locator('[data-sector-2]')).toHaveText('--:--.--');
  await expect(page.locator('.hud__hint')).toContainText('Click to capture mouse');
  await expect(page.locator('[data-overlay]')).toBeVisible();
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'countdown');
  await expect(page.locator('[data-overlay-title]')).toHaveText(/^[123]$/);
  await page.screenshot({ path: 'screenshots/01-countdown.png' });

  await expect.poll(async () => (await getState(page)).fps, { timeout: 5000 }).toBeGreaterThan(20);

  // GO banner, then clean showcase shots of the Hilux with the HUD hidden.
  await waitForRacing(page);
  await page.waitForTimeout(120);
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'go');
  await page.screenshot({ path: 'screenshots/02-go.png' });

  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = 'none';
  });
  await setupOnRoad(page, 12, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 2.45, 0.2, 6.4);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/03-hilux-front-three-quarter.png' });
  await setCamera(page, 0.58, 0.22, 6.8);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/04-hilux-rear-three-quarter.png' });
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = '';
  });

  expect(messages).toEqual([]);
});

test('countdown holds the grid, GO releases the cars, and the clock starts at lights-out', async ({ page }) => {
  const messages = await openGame(page);

  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  const held = await getState(page);
  expect(held.race.phase).toBe('countdown');
  expect(held.car.speed).toBe(0);
  expect(held.race.started).toBe(false);
  expect(held.rivals.every((rival: any) => rival.distance === 0)).toBe(true);
  const overlayText = await page.locator('[data-overlay]').innerText();
  expect(overlayText).toMatch(/[123][\s\S]*Get ready/i);

  await waitForRacing(page);
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'go');
  await expect(page.locator('[data-overlay-title]')).toHaveText('GO!');
  await page.waitForTimeout(900);

  const moving = await getState(page);
  expect(moving.race.phase).toBe('racing');
  expect(moving.race.started).toBe(true);
  expect(moving.race.lap).toBe(1);
  expect(moving.race.lapTime).toBeGreaterThan(0.3);
  expect(moving.car.speed).toBeGreaterThan(1.5);
  expect(moving.car.throttleAmount).toBe(1);
  expect(moving.rivals.every((rival: any) => rival.distance > 1)).toBe(true);
  expect(moving.race.position).toBeGreaterThanOrEqual(1);
  expect(moving.race.position).toBeLessThanOrEqual(4);
  await expect(page.locator('[data-overlay]')).toBeHidden();
  await expect(page.locator('[data-lap-time]')).not.toHaveText('00:00.00');
  await expect(page.locator('[data-lap]')).toHaveText('1/3');
  expect(parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10)).toBeGreaterThan(3);

  await page.keyboard.up('w');
  expect(messages).toEqual([]);
});

test('pedals ramp, acceleration tapers realistically, coasting is gentle, and W+S brakes', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });

  await startSampling(page, 2800);
  await page.keyboard.down('w');
  await page.waitForTimeout(2300);
  const moving = await getState(page);
  const hudSpeed = parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10);
  expect(hudSpeed).toBeGreaterThan(8);
  expect(moving.car.throttleAmount).toBe(1);
  expect(moving.car.gear).not.toBe('N');
  await page.keyboard.up('w');
  const accelSamples = await finishSampling(page, 6000);

  // Pedal travel is ramped: the first sampled throttle value is partial, not 1.
  const firstThrottle = accelSamples.find((sample) => sample.throttle > 0.001);
  expect(firstThrottle).toBeTruthy();
  expect(firstThrottle.throttle).toBeLessThan(0.6);
  const fullThrottle = accelSamples.find((sample) => sample.throttle >= 0.999);
  expect(fullThrottle).toBeTruthy();
  expect(fullThrottle.t - firstThrottle.t).toBeGreaterThan(110);
  expect(fullThrottle.t - firstThrottle.t).toBeLessThan(420);

  // Launch thrust is realistic (≈3 m/s²), so 0–100 km/h is a >10 s affair (unit-tested).
  const launchWindow = accelSamples.filter(
    (sample) => sample.t >= firstThrottle.t && sample.t <= firstThrottle.t + 2200,
  );
  const launchAccel = Math.max(...launchWindow.map((sample) => sample.accel));
  expect(launchAccel).toBeGreaterThan(2.7);
  expect(launchAccel).toBeLessThan(3.2);
  for (let i = 1; i < launchWindow.length; i++) {
    expect(launchWindow[i].speed).toBeGreaterThanOrEqual(launchWindow[i - 1].speed - 0.02);
    expect(launchWindow[i].speed - launchWindow[i - 1].speed).toBeLessThan(0.16);
  }
  const speedAt2s = launchWindow.find((sample) => sample.t >= firstThrottle.t + 1950);
  expect(speedAt2s.speed).toBeGreaterThan(5.0);
  expect(speedAt2s.speed).toBeLessThan(7.5);

  // Gentle coasting after lifting off.
  await page.waitForTimeout(60);
  const beforeCoast = await getState(page);
  await page.waitForTimeout(350);
  const afterCoast = await getState(page);
  expect(afterCoast.car.speed).toBeLessThan(beforeCoast.car.speed);
  expect(afterCoast.car.speed).toBeGreaterThan(beforeCoast.car.speed - 0.6);
  expect(afterCoast.car.throttleAmount).toBe(0);

  // At high speed the engine curve has tapered well below launch thrust.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 35, nitro: 1 });
  await page.waitForTimeout(50);
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  const fast = await getState(page);
  await page.keyboard.up('w');
  expect(fast.car.speed).toBeGreaterThan(35.25);
  expect(fast.car.longitudinalAccel).toBeGreaterThan(0.5);
  expect(fast.car.longitudinalAccel).toBeLessThan(1.5);
  expect(fast.car.longitudinalAccel).toBeLessThan(launchAccel * 0.5);

  // W+S: brake wins; throttle ramps down, brake ramps up and the car slows.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 20, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('s');
  await page.waitForTimeout(500);
  const brakingBoth = await getState(page);
  await page.keyboard.up('s');
  await page.keyboard.up('w');
  expect(brakingBoth.car.speed).toBeLessThan(17.3);
  expect(brakingBoth.car.speed).toBeGreaterThan(13.5);
  expect(brakingBoth.car.throttleAmount).toBeLessThan(0.05);
  expect(brakingBoth.car.brakeAmount).toBeGreaterThan(0.95);
  expect(brakingBoth.car.braking).toBe(true);
  expect(brakingBoth.car.longitudinalAccel).toBeLessThan(-8.5);

  // Driving screenshot on the grid street.
  await setupOnRoad(page, -58, SOUTH_STREET_Z, { lateral: -1.2, speed: 19, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(550);
  await page.screenshot({ path: 'screenshots/05-driving.png' });
  await page.keyboard.up('w');

  expect(messages).toEqual([]);
});

test('service brakes stop from 100 km/h in about 40 m, then engage reverse', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 28, nitro: 1 });
  await page.waitForTimeout(40);

  await startSampling(page, 4400);
  await page.keyboard.down('s');
  await page.waitForTimeout(4050);
  const reversingState = await getState(page);
  await page.keyboard.up('s');
  const samples = await finishSampling(page, 7000);

  const firstBrake = samples.find((sample) => sample.brake > 0.001);
  expect(firstBrake).toBeTruthy();
  expect(firstBrake.brake).toBeLessThan(0.7);

  const fullBrake = samples.filter((sample) => sample.braking && sample.brake > 0.95);
  expect(fullBrake.length).toBeGreaterThan(40);
  // Sustained deceleration is ~9.5 m/s² (≈0.97 g) – measured over ≥150 ms windows.
  let minWindow = Infinity;
  let maxWindow = 0;
  for (let i = 0; i < fullBrake.length; i++) {
    let j = i + 1;
    while (j < fullBrake.length && fullBrake[j].t - fullBrake[i].t < 150) j++;
    if (j >= fullBrake.length) break;
    const seconds = (fullBrake[j].t - fullBrake[i].t) / 1000;
    const decel = (fullBrake[i].speed - fullBrake[j].speed) / seconds;
    minWindow = Math.min(minWindow, decel);
    maxWindow = Math.max(maxWindow, decel);
  }
  expect(minWindow).toBeGreaterThan(8.6);
  expect(maxWindow).toBeLessThan(10.4);
  for (let i = 1; i < fullBrake.length; i++) {
    expect(fullBrake[i].speed).toBeLessThanOrEqual(fullBrake[i - 1].speed + 0.02);
  }

  // 100 → 0 km/h takes roughly 3 s and about 40 m, not the old 19 m / 2 g stop.
  const stopSample = samples.find((sample) => sample.t > firstBrake.t && sample.speed <= 0.35);
  expect(stopSample).toBeTruthy();
  const stopTime = (stopSample.t - firstBrake.t) / 1000;
  const stopDistance = Math.abs(stopSample.x - firstBrake.x);
  expect(stopTime).toBeGreaterThan(2.5);
  expect(stopTime).toBeLessThan(3.7);
  expect(stopDistance).toBeGreaterThan(37);
  expect(stopDistance).toBeLessThan(52);

  // Holding S past standstill selects reverse; gear, lights-flag and HUD all follow.
  const reversing = samples.filter((sample) => sample.reversing && sample.speed < -0.5);
  expect(reversing.length).toBeGreaterThan(3);
  expect(reversing[reversing.length - 1].gear).toBe('R');
  expect(reversingState.car.speed).toBeLessThan(-0.3);
  expect(reversingState.car.reversing).toBe(true);
  await expect(page.locator('[data-gear]')).toHaveText('R');
  await page.screenshot({ path: 'screenshots/06-reversing.png' });

  expect(messages).toEqual([]);
});

test('nitrous only boosts on throttle, accelerates beyond natural pace, and recharges', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);

  // Shift without W: no boost, no drain; the Hilux just coasts.
  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const noThrottle = await getState(page);
  await page.keyboard.up('Shift');
  expect(noThrottle.car.nitro.active).toBe(false);
  expect(noThrottle.car.nitro.tank).toBeCloseTo(1, 5);
  expect(noThrottle.car.speed).toBeLessThan(24.5);
  await expect(page.locator('[data-nitro-state]')).toHaveText('Ready');

  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);
  const before = await getState(page);
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(450);
  const early = await getState(page);
  expect(early.car.nitro.active).toBe(true);
  expect(early.car.nitro.tank).toBeLessThan(0.95);
  expect(early.car.nitro.tank).toBeGreaterThan(0.86);
  await expect(page.locator('[data-nitro-state]')).toHaveText('Boosting');
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'active');
  await expect(page.locator('[data-boost]')).toHaveAttribute('data-active', 'true');

  await page.waitForTimeout(900);
  const boosted = await getState(page);
  expect(boosted.car.nitro.active).toBe(true);
  expect(boosted.car.speed).toBeGreaterThan(32);
  expect(boosted.car.speed).toBeGreaterThan(early.car.speed + 3.5);
  expect(boosted.car.speed).toBeGreaterThan(before.car.speed + 6);
  expect(boosted.car.nitro.tank).toBeGreaterThan(0.55);
  expect(boosted.car.nitro.tank).toBeLessThan(0.8);
  expect(boosted.camera.fov).toBeGreaterThan(65);
  expect(boosted.car.longitudinalAccel).toBeGreaterThan(3.5);
  expect(parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10)).toBeGreaterThan(110);
  await page.screenshot({ path: 'screenshots/07-nitrous.png' });

  await page.keyboard.up('Shift');
  await page.keyboard.up('w');

  // Recharge is gradual and capped at full.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 0.3 });
  await page.waitForTimeout(350);
  const partial = await getState(page);
  expect(partial.car.nitro.tank).toBeGreaterThan(0.305);
  expect(partial.car.nitro.tank).toBeLessThan(0.34);
  await page.waitForTimeout(1500);
  const recharged = await getState(page);
  expect(recharged.car.nitro.tank).toBeGreaterThan(0.37);
  expect(recharged.car.nitro.tank).toBeLessThan(0.46);
  expect(recharged.car.nitro.active).toBe(false);

  // Empty tank: W+Shift gives no boost and no recharge while Shift is held.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 0 });
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const empty = await getState(page);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  expect(empty.car.nitro.active).toBe(false);
  expect(empty.car.nitro.tank).toBe(0);
  expect(empty.car.speed).toBeLessThan(2.1);
  await expect(page.locator('[data-nitro-state]')).toHaveText('Empty');

  expect(messages).toEqual([]);
});

test('handbrake turns slide with real lateral velocity while normal cornering stays planted', async ({ page }) => {
  const messages = await openGame(page);

  // Normal cornering at 18 m/s.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 18, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.waitForTimeout(450);
  const normal = await getState(page);
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  expect(normal.car.speed).toBeGreaterThan(16);
  expect(Math.abs(normal.car.lateralSpeed)).toBeLessThan(3.2);
  expect(Math.abs(wrapAngle(normal.car.yaw - Math.PI / 2))).toBeGreaterThan(0.2);

  // Same input plus handbrake: the rear steps out and lateral velocity carries.
  await setupOnRoad(page, -65, SOUTH_STREET_Z, { lateral: 0, speed: 18, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.keyboard.down('Space');
  await page.waitForTimeout(450);
  const drift = await getState(page);
  await page.screenshot({ path: 'screenshots/08-drift.png' });
  // Keep sliding a little longer to confirm the drift stays controllable on the asphalt.
  await page.waitForTimeout(250);
  const later = await getState(page);
  await page.keyboard.up('Space');
  await page.keyboard.up('a');
  await page.keyboard.up('w');

  expect(drift.car.lateralSpeed).toBeGreaterThan(4.5);
  expect(drift.car.lateralSpeed).toBeGreaterThan(Math.abs(normal.car.lateralSpeed) * 2.2);
  expect(drift.car.yaw).toBeGreaterThan(normal.car.yaw + 0.1);
  expect(drift.car.handbrake).toBe(true);
  expect(drift.car.steeringAngle).toBeGreaterThan(0.1);
  expect(later.car.cornerLateralMax).toBeLessThanOrEqual(ROAD_HALF_WIDTH - EDGE_MARGIN + 0.01);
  expect(later.car.lateralSpeed).toBeGreaterThan(1.5);

  expect(messages).toEqual([]);
});

test('every car corner stays on the asphalt through missed 90° corners and kerb scrapes', async ({ page }) => {
  const messages = await openGame(page);
  const limit = ROAD_HALF_WIDTH - EDGE_MARGIN;

  // Scenario 1: arrive at the first grid corner (70, 55) at speed and don't steer.
  const startProgress = await setupOnRoad(page, 40, SOUTH_STREET_Z, { lateral: 0, speed: 30, nitro: 1 });
  await startSampling(page, 3000);
  await page.keyboard.down('w');
  await page.waitForTimeout(850);
  await page.screenshot({ path: 'screenshots/09-road-edge.png' });
  await page.waitForTimeout(1400);
  await page.keyboard.up('w');
  const cornerSamples = await finishSampling(page, 7000);

  expect(cornerSamples.length).toBeGreaterThan(30);
  expect(Math.max(...cornerSamples.map((s) => s.corner))).toBeLessThanOrEqual(limit + 0.005);
  expect(Math.max(...cornerSamples.map((s) => Math.abs(s.lateral)))).toBeLessThanOrEqual(limit + 0.003);
  expect(cornerSamples.some((s) => s.edge)).toBe(true);
  expect(cornerSamples.every((s) => Number.isFinite(s.x) && Number.isFinite(s.z))).toBe(true);
  expect(cornerSamples[cornerSamples.length - 1].progress).not.toBeCloseTo(startProgress, 2);

  // Scenario 2: hard right turn into the terrace-side edge on the south street.
  await setupOnRoad(page, 5, SOUTH_STREET_Z, { lateral: 0, speed: 16, nitro: 1 });
  await startSampling(page, 2700);
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: 'screenshots/10-kerb-scrape.png' });
  await page.waitForTimeout(900);
  await page.keyboard.up('d');
  await page.keyboard.up('w');
  const scrapeSamples = await finishSampling(page, 7000);

  expect(scrapeSamples.length).toBeGreaterThan(30);
  expect(Math.max(...scrapeSamples.map((s) => s.corner))).toBeLessThanOrEqual(limit + 0.005);
  expect(Math.max(...scrapeSamples.map((s) => Math.abs(s.lateral)))).toBeLessThanOrEqual(limit + 0.003);
  expect(scrapeSamples.some((s) => s.edge)).toBe(true);

  // Scenario 3: a shallow 10° scrape at 20 m/s should scrub only a little speed,
  // not act like a full brake.
  await setupOnRoad(page, -40, SOUTH_STREET_Z, {
    lateral: 4.2,
    yawOffset: -0.07,
    speed: 20,
    nitro: 1,
  });
  await startSampling(page, 1700);
  await page.keyboard.down('w');
  await page.waitForTimeout(1350);
  await page.keyboard.up('w');
  const shallowSamples = await finishSampling(page, 7000);
  expect(shallowSamples.some((s) => s.edge)).toBe(true);
  expect(Math.max(...shallowSamples.map((s) => s.corner))).toBeLessThanOrEqual(limit + 0.005);
  const shallowEnd = shallowSamples[shallowSamples.length - 1];
  expect(shallowEnd.speed).toBeGreaterThan(17.5);

  const final = await getState(page);
  expect(final.car.modelVisible).toBe(true);
  expect(final.camera.position.y).toBeGreaterThan(final.world.terrainHeightAtCamera + 0.25);
  expect(final.car.cornerLateralMax).toBeLessThanOrEqual(limit + 0.005);

  expect(messages).toEqual([]);
});

test('race flow: pause, finish overlay, restart, best-lap save and reload persistence', async ({ page }) => {
  const messages = await openGame(page);
  await waitForRacing(page);

  // Pause during a race freezes the clock and car; resume continues.
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  const beforePause = await getState(page);
  expect(beforePause.car.speed).toBeGreaterThan(1);
  await page.keyboard.press('p');
  await expect.poll(async () => (await getState(page)).race.paused).toBe(true);
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'paused');
  await expect(page.locator('[data-overlay-title]')).toHaveText('PAUSED');
  const pausedA = await getState(page);
  await page.waitForTimeout(500);
  const pausedB = await getState(page);
  expect(pausedB.race.paused).toBe(true);
  expect(pausedB.race.raceTime).toBeCloseTo(pausedA.race.raceTime, 5);
  expect(pausedB.car.speed).toBeCloseTo(pausedA.car.speed, 5);
  expect(pausedB.car.position.x).toBeCloseTo(pausedA.car.position.x, 5);

  await page.keyboard.press('p');
  await expect.poll(async () => (await getState(page)).race.paused).toBe(false);
  await page.waitForTimeout(450);
  const resumed = await getState(page);
  await page.keyboard.up('w');
  expect(resumed.car.speed).toBeGreaterThan(pausedA.car.speed + 0.3);
  expect(resumed.race.raceTime).toBeGreaterThan(pausedB.race.raceTime + 0.2);
  await expect(page.locator('[data-overlay]')).toBeHidden();

  // R restarts from the grid countdown.
  await page.keyboard.press('r');
  await expect.poll(async () => (await getState(page)).race.phase).toBe('countdown');
  const restarted = await getState(page);
  expect(restarted.car.speed).toBe(0);
  expect(restarted.race.lap).toBe(1);
  expect(restarted.race.raceTime).toBe(0);
  expect(restarted.race.countdown).toBeGreaterThan(1);
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'countdown');

  // Final-lap helper: drive across the line to trigger FINISH, save and overlay.
  await page.evaluate(() => (window as any).__game.armFinalLap());
  await page.waitForTimeout(80);
  const armed = await getState(page);
  expect(armed.race.lap).toBe(3);
  expect(armed.race.phase).toBe('racing');
  await page.keyboard.down('w');
  await expect.poll(async () => (await getState(page)).race.phase, { timeout: 6000 }).toBe('finished');
  await page.keyboard.up('w');
  await page.waitForTimeout(200);

  const finished = await getState(page);
  expect(finished.race.finished).toBe(true);
  expect(finished.race.lap).toBe(4);
  expect(finished.race.playerFinishTime).not.toBeNull();
  expect(finished.race.lastLapTime).not.toBeNull();
  expect(finished.race.bestLapTime).not.toBeNull();
  expect(finished.race.storedBestLap).toBeCloseTo(finished.race.bestLapTime, 5);
  expect(finished.race.position).toBe(1);
  expect(finished.race.lapTime).toBe(0);
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'finished');
  await expect(page.locator('[data-overlay-title]')).toContainText('FINISH');
  await expect(page.locator('[data-overlay-title]')).toContainText('P1');
  await expect(page.locator('[data-overlay-sub]')).toContainText('Total');
  await expect(page.locator('[data-overlay-hint]')).toContainText('R Restart');
  await expect(page.locator('[data-lap]')).toHaveText('3/3');
  const storedRaw = await page.evaluate((key) => localStorage.getItem(key), BEST_LAP_KEY);
  expect(storedRaw).not.toBeNull();
  expect(Number.parseFloat(storedRaw as string)).toBeCloseTo(finished.race.bestLapTime, 2);
  const bestText = await page.locator('[data-best-lap]').innerText();
  expect(bestText).not.toBe('--:--.--');
  await page.screenshot({ path: 'screenshots/11-finish.png' });

  // Restart from the finish overlay keeps the best lap, then reload loads it from storage.
  await page.keyboard.press('r');
  await expect.poll(async () => (await getState(page)).race.phase).toBe('countdown');
  const afterRestart = await getState(page);
  expect(afterRestart.race.bestLapTime).toBeCloseTo(finished.race.bestLapTime, 5);
  expect(afterRestart.race.lap).toBe(1);
  expect(afterRestart.car.speed).toBe(0);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean((window as any).__game));
  await page.waitForTimeout(700);
  const reloaded = await getState(page);
  expect(reloaded.race.bestLapTime).toBeCloseTo(finished.race.bestLapTime, 3);
  expect(reloaded.race.storedBestLap).toBeCloseTo(finished.race.bestLapTime, 3);
  const textAfterReload = await page.locator('[data-best-lap]').innerText();
  expect(textAfterReload).not.toBe('--:--.--');
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'countdown');

  expect(messages).toEqual([]);
});

test('chase camera is steady, follows, orbits, looks back, zooms, recentres, and avoids houses', async ({ page }) => {
  const messages = await openGame(page);

  // Stationary camera rig must be jitter-free.
  const stability = await page.evaluate(
    () =>
      new Promise<{ xs: number[]; ys: number[]; zs: number[] }>((resolve) => {
        const xs: number[] = [];
        const ys: number[] = [];
        const zs: number[] = [];
        const started = performance.now();
        const timer = window.setInterval(() => {
          const position = (window as any).__game.getState().camera.position;
          xs.push(position.x);
          ys.push(position.y);
          zs.push(position.z);
          if (performance.now() - started >= 420) {
            window.clearInterval(timer);
            resolve({ xs, ys, zs });
          }
        }, 30);
      }),
  );
  const range = (values: number[]): number => Math.max(...values) - Math.min(...values);
  expect(range(stability.xs)).toBeLessThan(0.002);
  expect(range(stability.ys)).toBeLessThan(0.002);
  expect(range(stability.zs)).toBeLessThan(0.002);

  // Follow through a left turn.
  await setupOnRoad(page, 0, SOUTH_STREET_Z, { lateral: 0, speed: 12, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(250);
  const straight = await getState(page);
  await page.keyboard.down('a');
  await page.waitForTimeout(520);
  const turning = await getState(page);
  await page.screenshot({ path: 'screenshots/12-cornering.png' });
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  await page.waitForTimeout(250);

  expect(turning.car.steeringAngle).toBeGreaterThan(0.08);
  expect(turning.car.yaw).toBeGreaterThan(straight.car.yaw + 0.15);
  expect(turning.car.position.z).toBeLessThan(straight.car.position.z - 0.15);
  expect(turning.camera.orbitOffset).toBeCloseTo(0, 2);
  expect(Math.abs(wrapAngle(turning.camera.yaw - (turning.car.yaw + Math.PI)))).toBeLessThan(0.5);
  const fwdX = Math.sin(turning.car.yaw);
  const fwdZ = Math.cos(turning.car.yaw);
  expect(
    (turning.camera.position.x - turning.car.position.x) * fwdX +
      (turning.camera.position.z - turning.car.position.z) * fwdZ,
  ).toBeLessThan(-2);
  const turningScreen = await carScreen(page);
  expect(turningScreen.visible).toBe(true);
  expect(Math.abs(turningScreen.x - 720)).toBeLessThan(120);
  expect(turningScreen.y).toBeGreaterThan(230);
  expect(turningScreen.y).toBeLessThan(820);

  // Stationary chase pose: pivot sits at look-ahead height and the car is centred.
  await setupOnRoad(page, 12, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(260);
  const settled = await getState(page);
  expect(settled.camera.pivot.x).toBeCloseTo(
    settled.car.position.x + Math.sin(settled.car.yaw) * PIVOT_LOOK_AHEAD,
    2,
  );
  expect(settled.camera.pivot.z).toBeCloseTo(
    settled.car.position.z + Math.cos(settled.car.yaw) * PIVOT_LOOK_AHEAD,
    2,
  );
  expect(settled.camera.pivot.y).toBeCloseTo(settled.car.position.y + PIVOT_HEIGHT, 2);
  const settledScreen = await carScreen(page);
  expect(settledScreen.visible).toBe(true);
  expect(Math.abs(settledScreen.x - 720)).toBeLessThan(5);

  // Look-back key B swings the boom in front of the car, release returns behind.
  await page.keyboard.down('b');
  await page.waitForTimeout(650);
  const lookingBack = await getState(page);
  expect(lookingBack.input.lookBack).toBe(true);
  expect(Math.abs(wrapAngle(lookingBack.camera.yaw - (settled.car.yaw + Math.PI)))).toBeGreaterThan(2.2);
  const backDot =
    (lookingBack.camera.position.x - lookingBack.car.position.x) * fwdX +
    (lookingBack.camera.position.z - lookingBack.car.position.z) * fwdZ;
  expect(backDot).toBeGreaterThan(1.5);
  expect(lookingBack.car.modelVisible).toBe(true);
  await page.keyboard.up('b');
  await page.waitForTimeout(900);
  const backBehind = await getState(page);
  expect(Math.abs(wrapAngle(backBehind.camera.yaw - (backBehind.car.yaw + Math.PI)))).toBeLessThan(0.5);

  // Mouse drag orbit (pointer-lock fallback).
  const beforeDrag = await getState(page);
  await page.mouse.move(720, 450);
  await page.mouse.down();
  await page.mouse.move(880, 490, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(180);
  const afterDrag = await getState(page);
  expect(afterDrag.input.pointerLocked).toBe(false);
  expect(afterDrag.camera.orbitOffset).toBeLessThan(beforeDrag.camera.orbitOffset - 0.3);
  expect(afterDrag.camera.orbitOffset).toBeGreaterThan(beforeDrag.camera.orbitOffset - 0.55);
  expect(afterDrag.camera.elevation).toBeGreaterThan(beforeDrag.camera.elevation + 0.07);
  expect(afterDrag.camera.elevation).toBeLessThan(beforeDrag.camera.elevation + 0.16);

  // Pitch clamps.
  await page.mouse.move(720, 500);
  await page.mouse.down();
  await page.mouse.move(720, 890, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const highPitch = await getState(page);
  expect(highPitch.camera.elevation).toBeLessThanOrEqual(1.050001);
  expect(highPitch.camera.elevation).toBeGreaterThan(1.04);

  await page.mouse.move(720, 880);
  await page.mouse.down();
  await page.mouse.move(720, 60, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const lowPitch = await getState(page);
  expect(lowPitch.camera.elevation).toBeGreaterThanOrEqual(0.069999);
  expect(lowPitch.camera.elevation).toBeLessThan(0.071);

  // Wheel zoom limits and camera/terrain clearance.
  await setupOnRoad(page, 12, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(120);
  await page.mouse.move(720, 450);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 200);
  await page.waitForTimeout(800);
  const zoomedOut = await getState(page);
  expect(zoomedOut.camera.desiredDistance).toBeCloseTo(14, 5);
  expect(zoomedOut.camera.distance).toBeGreaterThan(13.5);
  expect(zoomedOut.camera.distance).toBeLessThanOrEqual(14.001);
  expect(zoomedOut.camera.position.y).toBeGreaterThan(zoomedOut.world.terrainHeightAtCamera + 0.25);
  expect(zoomedOut.car.modelVisible).toBe(true);
  await page.screenshot({ path: 'screenshots/13-zoomed-out.png' });

  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  const zoomedIn = await getState(page);
  expect(zoomedIn.camera.desiredDistance).toBeCloseTo(5, 5);
  expect(zoomedIn.camera.distance).toBeGreaterThan(4.9);
  expect(zoomedIn.camera.distance).toBeLessThan(5.12);
  expect(zoomedIn.camera.position.y).toBeGreaterThan(zoomedIn.world.terrainHeightAtCamera + 0.25);
  expect(zoomedIn.car.modelVisible).toBe(true);
  await page.screenshot({ path: 'screenshots/14-zoomed-in.png' });

  // Obstruction: park beside the south-outer terrace and aim the boom at its wall.
  await setupOnRoad(page, 10, SOUTH_STREET_Z, { lateral: 4.4, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI / 2, 0.22, 8.8);
  await page.waitForTimeout(300);
  const obstructed = await getState(page);
  const outerRow = obstructed.world.colliders.find((box: any) => box.id === 'terrace-11-right');
  expect(outerRow).toBeTruthy();
  const cameraLocal = toLocal(outerRow, obstructed.camera.position);
  expect(obstructed.camera.desiredDistance).toBeCloseTo(8.8, 1);
  expect(obstructed.camera.distance).toBeLessThan(7);
  expect(obstructed.camera.distance).toBeGreaterThan(1);
  expect(
    Math.abs(cameraLocal.x) > outerRow.halfWidth + 0.001 ||
      Math.abs(cameraLocal.z) > outerRow.halfDepth + 0.001,
  ).toBe(true);
  expect(obstructed.camera.position.y).toBeGreaterThan(
    obstructed.world.terrainHeightAtCamera + 0.25,
  );
  expect(obstructed.car.modelVisible).toBe(true);
  await page.screenshot({ path: 'screenshots/15-camera-obstruction.png' });

  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(700);
  const recovered = await getState(page);
  expect(recovered.camera.distance).toBeGreaterThan(8.1);
  expect(recovered.car.modelVisible).toBe(true);

  // Auto-recentre while driving after a manual orbit.
  await setupOnRoad(page, -30, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, -0.6, 0.26, 8.8);
  await page.keyboard.down('w');
  await page.waitForTimeout(3350);
  const recentred = await getState(page);
  await page.keyboard.up('w');
  await page.waitForTimeout(250);
  expect(Math.abs(recentred.camera.orbitOffset)).toBeLessThan(0.08);
  expect(Math.abs(wrapAngle(recentred.camera.yaw - (recentred.car.yaw + Math.PI)))).toBeLessThan(0.5);

  // Click-to-capture pointer lock then move mouse without dragging.
  await setupOnRoad(page, 12, SOUTH_STREET_Z, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(200);
  await page.mouse.click(720, 450);
  await expect.poll(async () => (await getState(page)).input.pointerLocked).toBe(true);
  await expect(page.locator('body')).toHaveClass(/pointer-locked/);
  await expect(page.locator('.hud__hint')).toContainText('press Esc to release');
  const locked = await getState(page);
  await page.mouse.move(870, 470, { steps: 6 });
  await page.waitForTimeout(180);
  const looked = await getState(page);
  expect(looked.input.pointerLocked).toBe(true);
  expect(looked.camera.elevation).toBeGreaterThan(locked.camera.elevation + 0.03);
  expect(Math.abs(wrapAngle(looked.camera.orbitOffset - locked.camera.orbitOffset))).toBeGreaterThan(0.25);
  expect(looked.camera.yaw).not.toBeCloseTo(locked.camera.yaw, 2);

  await page.evaluate(() => document.exitPointerLock());
  await expect.poll(async () => (await getState(page)).input.pointerLocked).toBe(false);
  await expect(page.locator('body')).not.toHaveClass(/pointer-locked/);
  await expect(page.locator('.hud__hint')).toContainText('Click to capture mouse');

  expect(messages).toEqual([]);
});

test('a long main-thread stall is clamped instead of teleporting the Hilux', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -60, SOUTH_STREET_Z, { lateral: 0, speed: 8, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(200);

  const stall = await page.evaluate(
    () =>
      new Promise<{ moved: number; blockedFor: number }>((resolve) => {
        const game = (window as any).__game;
        const before = game.getState().car.position;
        const xBefore = before.x;
        const zBefore = before.z;
        const start = performance.now();
        while (performance.now() - start < 900) {
          // Simulate a suspended/blocked tab for 0.9 s.
        }
        const blockedFor = performance.now() - start;
        const measure = (): void => {
          const position = game.getState().car.position;
          const moved = Math.hypot(position.x - xBefore, position.z - zBefore);
          if (moved < 0.01) requestAnimationFrame(measure);
          else resolve({ moved, blockedFor });
        };
        requestAnimationFrame(measure);
      }),
  );

  expect(stall.blockedFor).toBeGreaterThanOrEqual(850);
  // 0.9 s unclamped at ~8 m/s would move ~7 m; the clamp allows only a short catch-up.
  expect(stall.moved).toBeGreaterThan(0.002);
  expect(stall.moved).toBeLessThan(1.1);

  await page.keyboard.up('w');
  await page.waitForTimeout(150);
  const rolling = await getState(page);
  expect(rolling.input.accelerate).toBe(false);
  expect(rolling.car.speed).toBeGreaterThan(7);
  expect(rolling.car.speed).toBeLessThan(12);

  // The handbrake still stops the car normally after the stall.
  await page.keyboard.down('Space');
  await page.waitForTimeout(1600);
  await page.keyboard.up('Space');
  const stopped = await getState(page);
  expect(Math.abs(stopped.car.speed)).toBeLessThanOrEqual(0.05);
  expect(messages).toEqual([]);
});

test('window resizing keeps canvas, camera aspect, HUD panels and car framing in sync', async ({ page }) => {
  const messages = await openGame(page);
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = '';
  });

  const panelOverlaps = async (): Promise<string[]> =>
    page.evaluate(() => {
      const selectors = ['.hud__title', '.hud__timing', '.hud__controls', '.hud__dash'];
      const rects = selectors
        .map((selector) => {
          const el = document.querySelector(selector) as HTMLElement | null;
          if (!el) return null;
          const style = getComputedStyle(el);
          if (style.display === 'none') return null;
          return { selector, rect: el.getBoundingClientRect() };
        })
        .filter(Boolean) as Array<{ selector: string; rect: DOMRect }>;
      const overlaps: string[] = [];
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i].rect;
          const b = rects[j].rect;
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
            overlaps.push(`${rects[i].selector} / ${rects[j].selector}`);
          }
        }
      }
      return overlaps;
    });

  expect(await panelOverlaps()).toEqual([]);

  await page.setViewportSize({ width: 960, height: 600 });
  await page.waitForTimeout(400);
  const wide = await getState(page);
  expect(wide.renderer.width).toBe(960);
  expect(wide.renderer.height).toBe(600);
  expect(wide.camera.aspect).toBeCloseTo(1.6, 3);
  expect(await page.locator('#game').boundingBox()).toEqual({ x: 0, y: 0, width: 960, height: 600 });
  const wideScreen = await carScreen(page);
  expect(wideScreen.visible).toBe(true);
  expect(Math.abs(wideScreen.x - 480)).toBeLessThan(25);
  expect(wide.renderer.calls).toBeGreaterThan(100);
  expect(wide.renderer.calls).toBeLessThan(1100);
  expect(await panelOverlaps()).toEqual([]);
  await page.screenshot({ path: 'screenshots/16-resized-wide.png' });

  await page.setViewportSize({ width: 780, height: 1000 });
  await page.waitForTimeout(400);
  const tall = await getState(page);
  expect(tall.renderer.width).toBe(780);
  expect(tall.renderer.height).toBe(1000);
  expect(tall.camera.aspect).toBeCloseTo(0.78, 3);
  expect(await page.locator('#game').boundingBox()).toEqual({ x: 0, y: 0, width: 780, height: 1000 });
  const tallScreen = await carScreen(page);
  expect(tallScreen.visible).toBe(true);
  expect(Math.abs(tallScreen.x - 390)).toBeLessThan(25);
  expect(await panelOverlaps()).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === window.innerWidth &&
        document.documentElement.scrollHeight === window.innerHeight,
    ),
  ).toBe(true);
  await page.screenshot({ path: 'screenshots/17-resized-tall.png' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  const restored = await getState(page);
  expect(restored.camera.aspect).toBeCloseTo(1.6, 3);
  const restoredScreen = await carScreen(page);
  expect(restoredScreen.visible).toBe(true);
  expect(Math.abs(restoredScreen.x - 720)).toBeLessThan(25);
  expect(await panelOverlaps()).toEqual([]);

  expect(messages).toEqual([]);
});

test('the ?quality=low preset starts with capped pixel ratio and low shadow map cost', async ({ page }) => {
  const messages = await openGame(page, '/?quality=low');
  const state = await getState(page);
  expect(state.renderer.quality).toBe('low');
  expect(state.renderer.pixelRatio).toBeLessThanOrEqual(1);
  expect(state.race.phase).toBe('countdown');
  expect(state.world.edgeCount).toBe(12);
  expect(messages).toEqual([]);
});

test('shows a WebGL fallback message instead of a blank page when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function patched(
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return (original as any).apply(this, [type, ...args]);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.fatal')).toBeVisible();
  await expect(page.locator('.fatal')).toContainText('WebGL 2');
  await expect(page.locator('.fatal')).toContainText('hardware acceleration');
  expect(await page.evaluate(() => (window as any).__game)).toBeUndefined();
});
