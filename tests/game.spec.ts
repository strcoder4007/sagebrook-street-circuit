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

const PIVOT_LOOK_AHEAD = 2.2;
const PIVOT_HEIGHT = 1.45;
const ROAD_HALF_WIDTH = 5.8;
const CAR_HALF_WIDTH = 1.02;
const CAR_HALF_LENGTH = 2.72;
const SOUTH_STREET_Z = 55;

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
  await page.waitForTimeout(500);
  return messages;
}

async function getState(page: Page): Promise<GameState> {
  return page.evaluate(() => (window as any).__game.getState());
}

async function carScreen(page: Page): Promise<ScreenPoint> {
  return page.evaluate(() => (window as any).__game.getCarScreenPosition());
}

/** Places the car at world (x, z); x east, z south. */
async function teleport(
  page: Page,
  x: number,
  z: number,
  options: Record<string, unknown> = {},
): Promise<void> {
  await page.evaluate(
    (args) => (window as any).__game.teleportCar(args.x, args.z, args.options),
    { x, z, options },
  );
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
        y: s.car.position.y,
        yaw: s.car.yaw,
        steer: s.car.steeringAngle,
        braking: s.car.braking,
        reversing: s.car.reversing,
        drifting: s.car.drifting,
        gear: s.car.gear,
        surface: s.car.surface,
        nitro: s.car.nitro.tank,
        nitroActive: s.car.nitro.active,
        fov: s.camera.fov,
        collisions: s.car.collisions,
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

/** True when none of the car's four corners lies inside the given box collider. */
function carClearOfBox(car: { x: number; z: number; yaw: number }, box: any): boolean {
  const margin = 0.06;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx =
        car.x + Math.cos(car.yaw) * sx * CAR_HALF_WIDTH + Math.sin(car.yaw) * sz * CAR_HALF_LENGTH;
      const cz =
        car.z - Math.sin(car.yaw) * sx * CAR_HALF_WIDTH + Math.cos(car.yaw) * sz * CAR_HALF_LENGTH;
      const local = toLocal(box, { x: cx, z: cz });
      if (
        Math.abs(local.x) < box.halfWidth - margin &&
        Math.abs(local.z) < box.halfDepth - margin
      ) {
        return false;
      }
    }
  }
  return true;
}

test('loads Riny Land open world with detailed streets and a minimal clean HUD', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  expect(state.world.name).toBe('Riny Land');
  expect(state.world.edgeCount).toBe(12);
  expect(state.world.roadHalfWidth).toBeCloseTo(ROAD_HALF_WIDTH, 5);
  expect(state.world.terraceRows).toBe(26);
  expect(state.world.townhouseUnits).toBe(124);
  expect(state.world.treeCount).toBeGreaterThanOrEqual(850);
  expect(state.world.bushCount).toBeGreaterThanOrEqual(380);
  expect(state.world.flowerCount).toBeGreaterThanOrEqual(280);
  expect(state.world.treeSpecies.plane).toBeGreaterThan(100);
  expect(state.world.treeSpecies.oak).toBeGreaterThan(40);
  expect(state.world.treeSpecies.conifer).toBeGreaterThan(20);
  expect(state.world.treeSpecies.blossom).toBeGreaterThan(40);
  expect(state.world.treeSpecies.birch).toBeGreaterThan(20);
  expect(state.world.parkedCarCount).toBe(7);
  expect(state.world.lampCount).toBeGreaterThanOrEqual(380);
  expect(state.world.brokenLamps).toBe(0);
  expect(state.world.bounds).toEqual({ minX: -480, maxX: 480, minZ: -470, maxZ: 470 });
  expect(state.world.cameraColliderCount).toBeGreaterThanOrEqual(150);
  expect(state.world.vehicleColliderCount).toBeGreaterThan(1500);
  expect(state.world.npcCount).toBeGreaterThanOrEqual(180);
  expect(state.world.npcTypes).toBe(8);
  expect(state.world.clothingPaletteSize).toBe(512);
  expect(state.world.uniqueClothingColors).toBeGreaterThanOrEqual(120);
  expect(state.world.spawn.x).toBeCloseTo(-10, 1);

  // Rendering stays lean after static merging.
  expect(state.renderer.calls).toBeLessThan(900);
  expect(state.renderer.triangles).toBeGreaterThan(500000);
  expect(state.renderer.quality).toBe('high');
  expect(state.renderer.width).toBe(1440);
  expect(state.renderer.height).toBe(900);
  expect(await page.locator('#game').boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
  });

  // Parked at the RINY LAND gateway, on asphalt, ready to roam.
  expect(state.car.speed).toBe(0);
  expect(state.car.surface).toBe('road');
  expect(state.car.modelVisible).toBe(true);
  expect(Math.abs(state.car.position.y - state.world.roadY)).toBeLessThan(0.001);
  expect(state.paused).toBe(false);

  // No race systems remain anywhere in the debug surface or stored best lap.
  expect(state.race).toBeUndefined();
  expect(state.rivals).toBeUndefined();
  expect(
    await page.evaluate(() => localStorage.getItem('sagebrook-street-circuit-best-lap-v1')),
  ).toBeNull();

  // Chase camera starts behind the Hilux looking ahead.
  const forwardX = Math.sin(state.car.yaw);
  const forwardZ = Math.cos(state.car.yaw);
  expect(state.camera.pivot.x).toBeCloseTo(state.car.position.x + forwardX * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.z).toBeCloseTo(state.car.position.z + forwardZ * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.y).toBeCloseTo(state.car.position.y + PIVOT_HEIGHT, 1);
  expect(Math.abs(wrapAngle(state.camera.yaw - (state.car.yaw + Math.PI)))).toBeLessThan(0.02);
  expect(state.camera.distance).toBeCloseTo(8.8, 2);
  const behind =
    (state.camera.position.x - state.car.position.x) * forwardX +
    (state.camera.position.z - state.car.position.z) * forwardZ;
  expect(behind).toBeLessThan(-5);
  const screen = await carScreen(page);
  expect(screen.visible).toBe(true);
  expect(Math.abs(screen.x - 720)).toBeLessThan(30);
  expect(screen.y).toBeGreaterThan(380);
  expect(screen.y).toBeLessThan(820);

  // Page title carries the new name; the HUD itself shows neither name nor controls.
  await expect(page).toHaveTitle(/Riny Land/);
  const hudText = await page.locator('#hud').innerText();
  expect(hudText).not.toMatch(/riny|sagebrook|circuit/i);
  expect(hudText).not.toMatch(/wasd|arrows|space|shift|pause|resume|mute|click/i);
  await expect(page.locator('.hud__place, .hud__title, .hud__controls, .hud__hint')).toHaveCount(0);
  await expect(page.locator('[data-lap], [data-position], [data-best-lap]')).toHaveCount(0);

  // Minimal counters and speedometer.
  await expect(page.locator('[data-speed]')).toHaveText('0');
  await expect(page.locator('[data-gear]')).toHaveText('N');
  await expect(page.locator('[data-surface]')).toHaveText('ROAD');
  await expect(page.locator('[data-heading]')).toHaveText(/^\d{3}°$/);
  await expect(page.locator('[data-coords]')).toHaveText(/,/);
  await expect(page.locator('[data-nitro-fill]')).toBeVisible();
  await expect(page.locator('.hud__gauge svg')).toBeVisible();
  await expect(page.locator('[data-minimap]')).toBeVisible();
  const minimapBox = await page.locator('[data-minimap]').boundingBox();
  expect(minimapBox).toBeTruthy();
  expect(minimapBox!.width).toBeGreaterThan(100);
  expect(Math.abs(minimapBox!.width - minimapBox!.height)).toBeLessThan(2);
  expect(minimapBox!.x).toBeLessThan(300);
  expect(minimapBox!.y).toBeGreaterThan(500);
  await expect(page.locator('[data-overlay]')).toBeHidden();
  await expect.poll(async () => (await getState(page)).fps, { timeout: 5000 }).toBeGreaterThan(20);
  await expect(page.locator('[data-fps]')).toHaveText(/^\d+$/);
  await page.screenshot({ path: 'screenshots/01-riny-land.png' });

  // Clean showcase shots of the Hilux and the RINY LAND gateway with HUD hidden.
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = 'none';
  });
  await teleport(page, 12, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, 2.45, 0.2, 6.4);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/02-hilux-front.png' });
  await teleport(page, -22, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, 0.5, 0.22, 7.2);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/03-hilux-rear-gateway.png' });
  await teleport(page, -18, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI - 0.35, 0.18, 9.5);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/04-gateway-front.png' });
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = '';
  });

  expect(messages).toEqual([]);
});

test('free roam drives onto pavement and grass while HUD counters follow', async ({ page }) => {
  const messages = await openGame(page);

  // Leave the south street through the open junction corner toward the outer field.
  await teleport(page, 62, 56, { yaw: Math.PI / 4, speed: 0, nitro: 1 });
  await page.keyboard.down('w');
  await expect
    .poll(async () => (await getState(page)).car.surface, { timeout: 5000 })
    .toBe('grass');
  await page.waitForTimeout(400);
  const roaming = await getState(page);
  await page.keyboard.up('w');

  expect(roaming.car.collisions).toBe(0);
  expect(roaming.car.speed).toBeGreaterThan(2);
  expect(roaming.car.position.x).toBeGreaterThan(68);
  expect(roaming.car.position.z).toBeGreaterThan(60);
  // Grass sits lower than the raised road and the car settles onto it.
  expect(roaming.car.position.y).toBeCloseTo(roaming.world.terrainHeightAtCar, 2);
  expect(roaming.car.position.y).toBeLessThan(roaming.world.roadY - 0.03);
  await expect(page.locator('[data-surface]')).toHaveText('GRASS');
  await expect(page.locator('[data-coords]')).toContainText(',');
  await page.screenshot({ path: 'screenshots/05-free-roam-grass.png' });

  // Back on the asphalt the HUD and ride height return to normal.
  await teleport(page, 10, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(600);
  const onRoad = await getState(page);
  await page.keyboard.up('w');
  expect(onRoad.car.surface).toBe('road');
  expect(onRoad.car.position.y).toBeCloseTo(onRoad.world.roadY, 3);
  await expect(page.locator('[data-surface]')).toHaveText('ROAD');
  await expect(page.locator('[data-gear]')).not.toHaveText('N');
  expect(
    parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10),
  ).toBeGreaterThan(3);

  expect(messages).toEqual([]);
});

test('pedals ramp, acceleration tapers realistically, coasting is gentle, and W+S brakes', async ({ page }) => {
  const messages = await openGame(page);
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });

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
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 35, nitro: 1 });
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
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 20, nitro: 1 });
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

  expect(messages).toEqual([]);
});

test('service brakes stop from 100 km/h in about 40 m, then engage reverse', async ({ page }) => {
  const messages = await openGame(page);
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 28, nitro: 1 });
  await page.waitForTimeout(40);

  await startSampling(page, 4400);
  await page.keyboard.down('s');
  await page.waitForTimeout(4050);
  const reversingState = await getState(page);
  await page.keyboard.up('s');
  const samples = await finishSampling(page, 7000);

  const firstBrake = samples.find((sample) => sample.brake > 0.001);
  expect(firstBrake).toBeTruthy();
  expect(firstBrake.brake).toBeLessThan(0.85);

  const fullBrake = samples.filter(
    (sample) => sample.braking && sample.brake > 0.95 && sample.speed > 2,
  );
  expect(fullBrake.length).toBeGreaterThan(40);
  let minWindow = Infinity;
  let maxWindow = 0;
  for (let i = 0; i < fullBrake.length; i++) {
    let j = i + 1;
    while (j < fullBrake.length && fullBrake[j].t - fullBrake[i].t < 500) j++;
    if (j >= fullBrake.length) break;
    const seconds = (fullBrake[j].t - fullBrake[i].t) / 1000;
    const decel = (fullBrake[i].speed - fullBrake[j].speed) / seconds;
    minWindow = Math.min(minWindow, decel);
    maxWindow = Math.max(maxWindow, decel);
  }
  expect(minWindow).toBeGreaterThan(8.2);
  expect(maxWindow).toBeLessThan(10.8);
  for (let i = 1; i < fullBrake.length; i++) {
    expect(fullBrake[i].speed).toBeLessThanOrEqual(fullBrake[i - 1].speed + 0.02);
  }

  const stopSample = samples.find((sample) => sample.t > firstBrake.t && sample.speed <= 0.35);
  expect(stopSample).toBeTruthy();
  const stopTime = (stopSample.t - firstBrake.t) / 1000;
  const stopDistance = Math.abs(stopSample.x - firstBrake.x);
  expect(stopTime).toBeGreaterThan(2.5);
  expect(stopTime).toBeLessThan(3.7);
  expect(stopDistance).toBeGreaterThan(37);
  expect(stopDistance).toBeLessThan(52);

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
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);

  // Shift without W: no boost, no drain; the Hilux just coasts.
  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const noThrottle = await getState(page);
  await page.keyboard.up('Shift');
  expect(noThrottle.car.nitro.active).toBe(false);
  expect(noThrottle.car.nitro.tank).toBeCloseTo(1, 5);
  expect(noThrottle.car.speed).toBeLessThan(24.5);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'ready');

  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);
  const before = await getState(page);
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(450);
  const early = await getState(page);
  expect(early.car.nitro.active).toBe(true);
  expect(early.car.nitro.tank).toBeLessThan(0.99);
  expect(early.car.nitro.tank).toBeGreaterThan(0.75);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'active');
  await expect(page.locator('[data-boost]')).toHaveAttribute('data-active', 'true');

  await page.waitForTimeout(900);
  const boosted = await getState(page);
  expect(boosted.car.nitro.active).toBe(true);
  expect(boosted.car.speed).toBeGreaterThan(30);
  expect(boosted.car.speed).toBeGreaterThan(early.car.speed + 2.5);
  expect(boosted.car.speed).toBeGreaterThan(before.car.speed + 5);
  expect(boosted.car.nitro.tank).toBeGreaterThan(0.5);
  expect(boosted.car.nitro.tank).toBeLessThan(0.85);
  expect(boosted.camera.fov).toBeGreaterThan(64);
  expect(boosted.car.longitudinalAccel).toBeGreaterThan(3.2);
  expect(
    parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10),
  ).toBeGreaterThan(110);
  await page.screenshot({ path: 'screenshots/07-nitrous.png' });

  await page.keyboard.up('Shift');
  await page.keyboard.up('w');

  // Recharge is gradual and capped at full.
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 0.3 });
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
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 0 });
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const empty = await getState(page);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  expect(empty.car.nitro.active).toBe(false);
  expect(empty.car.nitro.tank).toBe(0);
  expect(empty.car.speed).toBeLessThan(2.1);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'empty');

  expect(messages).toEqual([]);
});

test('Space drifts above the speed threshold and acts as a handbrake below it', async ({ page }) => {
  const messages = await openGame(page);

  // Normal cornering at 18 m/s stays planted.
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 18, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.waitForTimeout(450);
  const normal = await getState(page);
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  expect(normal.car.drifting).toBe(false);
  expect(normal.car.speed).toBeGreaterThan(16);
  expect(Math.abs(normal.car.lateralSpeed)).toBeLessThan(3.2);
  expect(Math.abs(wrapAngle(normal.car.yaw - Math.PI / 2))).toBeGreaterThan(0.2);

  // Same input plus Space: the rear steps out and real lateral velocity carries.
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 18, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.keyboard.down('Space');
  await page.waitForTimeout(450);
  const drift = await getState(page);
  await expect(page.locator('[data-drift]')).toHaveAttribute('data-active', 'true');
  await page.waitForTimeout(250);
  const later = await getState(page);
  await page.screenshot({ path: 'screenshots/08-drift.png' });
  await page.keyboard.up('Space');
  await page.keyboard.up('a');
  await page.keyboard.up('w');

  expect(drift.car.drifting).toBe(true);
  expect(drift.car.lateralSpeed).toBeGreaterThan(4.5);
  expect(drift.car.lateralSpeed).toBeGreaterThan(Math.abs(normal.car.lateralSpeed) * 2.2);
  expect(drift.car.yaw).toBeGreaterThan(normal.car.yaw + 0.1);
  expect(drift.car.steeringAngle).toBeGreaterThan(0.1);
  expect(later.car.drifting).toBe(true);
  expect(later.car.lateralSpeed).toBeGreaterThan(1.5);
  await page.waitForTimeout(150);
  await expect(page.locator('[data-drift]')).toHaveAttribute('data-active', 'false');

  // Below driftMinSpeed Space is a handbrake: no drift flag, the car stops fast.
  await teleport(page, -65, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 4, nitro: 1 });
  await page.keyboard.down('Space');
  await page.waitForTimeout(250);
  const lowSpeed = await getState(page);
  await page.waitForTimeout(1100);
  const stopped = await getState(page);
  await page.keyboard.up('Space');
  expect(lowSpeed.car.drifting).toBe(false);
  expect(lowSpeed.car.braking).toBe(true);
  expect(Math.abs(stopped.car.speed)).toBeLessThan(0.05);

  expect(messages).toEqual([]);
});

test('collisions stop a square hit, twist the car on oblique hits, and the map boundary holds', async ({ page }) => {
  const messages = await openGame(page);
  const colliders = await page.evaluate(() => (window as any).__game.getColliders());
  const northRow = colliders.find(
    (box: any) =>
      box.id.startsWith('terrace-11-left') &&
      box.centerX - box.halfWidth <= -20 &&
      box.centerX + box.halfWidth >= -20,
  );
  expect(northRow).toBeTruthy();

  // Square-on into the terrace row at 15 m/s: no yaw spin, bounces back, never penetrates.
  await teleport(page, -20, SOUTH_STREET_Z, { yaw: Math.PI, speed: 15, nitro: 1 });
  await page.waitForTimeout(1500);
  const square = await getState(page);
  expect(square.car.collisions).toBeGreaterThanOrEqual(1);
  expect(square.car.speed).toBeLessThan(3);
  expect(Math.abs(wrapAngle(square.car.yaw - Math.PI))).toBeLessThan(0.04);
  expect(carClearOfBox(square.car.position, northRow)).toBe(true);
  const squareZ = square.car.position.z;
  expect(squareZ).toBeGreaterThan(northRow.centerZ + northRow.halfDepth);

  // Oblique hit: the same wall twists the heading and bleeds most of the speed.
  const obliqueYaw = Math.PI - 0.5;
  await teleport(page, -20, SOUTH_STREET_Z, { yaw: obliqueYaw, speed: 16, nitro: 1 });
  await page.waitForTimeout(1500);
  const oblique = await getState(page);
  expect(oblique.car.collisions).toBeGreaterThanOrEqual(1);
  const yawKick = wrapAngle(oblique.car.yaw - obliqueYaw);
  expect(Math.abs(yawKick)).toBeGreaterThan(0.02);
  expect(Math.abs(yawKick)).toBeLessThan(0.25);
  expect(Math.abs(oblique.car.speed)).toBeLessThan(4);
  expect(carClearOfBox(oblique.car.position, northRow)).toBe(true);

  // Rectangular city limits catch the car at the east edge and keep all corners inside.
  const bounds = (await getState(page)).world.bounds;
  await teleport(page, bounds.maxX - 16, 0, { yaw: Math.PI / 2, speed: 35, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(1500);
  await page.keyboard.up('w');
  const edge = await getState(page);
  expect(edge.car.collisions).toBeGreaterThanOrEqual(1);
  expect(edge.car.position.x).toBeLessThan(bounds.maxX);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx =
        edge.car.position.x +
        Math.cos(edge.car.yaw) * sx * CAR_HALF_WIDTH +
        Math.sin(edge.car.yaw) * sz * CAR_HALF_LENGTH;
      const cz =
        edge.car.position.z -
        Math.sin(edge.car.yaw) * sx * CAR_HALF_WIDTH +
        Math.cos(edge.car.yaw) * sz * CAR_HALF_LENGTH;
      expect(cx).toBeLessThanOrEqual(bounds.maxX + 0.05);
      expect(cx).toBeGreaterThanOrEqual(bounds.minX - 0.05);
      expect(cz).toBeLessThanOrEqual(bounds.maxZ + 0.05);
      expect(cz).toBeGreaterThanOrEqual(bounds.minZ - 0.05);
    }
  }
  await page.screenshot({ path: 'screenshots/09-boundary.png' });

  expect(messages).toEqual([]);
});

test('pause, reset and mute work without racing UI', async ({ page }) => {
  const messages = await openGame(page);
  await teleport(page, -45, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 10, nitro: 0.6 });
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  await page.keyboard.up('w');

  // P pauses the simulation and freezes the car.
  await page.keyboard.press('p');
  await expect.poll(async () => (await getState(page)).paused).toBe(true);
  const pausedA = await getState(page);
  await expect(page.locator('[data-overlay]')).toBeVisible();
  await expect(page.locator('[data-overlay]')).toHaveAttribute('data-kind', 'paused');
  await expect(page.locator('[data-overlay-title]')).toHaveText('PAUSED');
  expect(await page.locator('#hud').innerText()).not.toMatch(/riny|sagebrook/i);
  await page.waitForTimeout(350);
  const pausedB = await getState(page);
  expect(pausedB.car.position.x).toBeCloseTo(pausedA.car.position.x, 5);
  expect(pausedB.car.speed).toBeCloseTo(pausedA.car.speed, 5);

  // P resumes.
  await page.keyboard.press('p');
  await expect.poll(async () => (await getState(page)).paused).toBe(false);
  await page.waitForTimeout(300);
  const resumed = await getState(page);
  expect(resumed.car.position.x).toBeGreaterThan(pausedB.car.position.x + 1);
  await expect(page.locator('[data-overlay]')).toBeHidden();

  // R returns to the Riny Land gateway spawn at rest.
  await page.keyboard.press('r');
  await expect.poll(async () => (await getState(page)).car.speed).toBeLessThan(0.2);
  const reset = await getState(page);
  expect(reset.car.position.x).toBeCloseTo(reset.world.spawn.x, 1);
  expect(reset.car.position.z).toBeCloseTo(reset.world.spawn.z, 1);
  expect(reset.car.yaw).toBeCloseTo(reset.world.spawn.yaw, 3);
  expect(reset.car.nitro.tank).toBeCloseTo(1, 3);

  // M toggles audio mute.
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).audioMuted).toBe(true);
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).audioMuted).toBe(false);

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
  await teleport(page, 0, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 12, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.keyboard.down('w');
  await page.waitForTimeout(250);
  const straight = await getState(page);
  await page.keyboard.down('a');
  await page.waitForTimeout(520);
  const turning = await getState(page);
  await page.screenshot({ path: 'screenshots/10-cornering.png' });
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  await page.waitForTimeout(250);

  expect(turning.car.steeringAngle).toBeGreaterThan(0.08);
  expect(turning.car.yaw).toBeGreaterThan(straight.car.yaw + 0.15);
  expect(turning.car.position.z).toBeLessThan(straight.car.position.z - 0.15);
  expect(turning.camera.orbitOffset).toBeCloseTo(0, 2);
  const turningScreen = await carScreen(page);
  expect(turningScreen.visible).toBe(true);
  expect(Math.abs(turningScreen.x - 720)).toBeLessThan(140);
  expect(turningScreen.y).toBeGreaterThan(230);
  expect(turningScreen.y).toBeLessThan(820);

  // Stationary chase pose: pivot sits at look-ahead height and the car is centred.
  await teleport(page, 12, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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
  const fwdX = Math.sin(settled.car.yaw);
  const fwdZ = Math.cos(settled.car.yaw);

  // Look-back key B swings the boom in front of the car, release returns behind.
  await page.keyboard.down('b');
  await page.waitForTimeout(650);
  const lookingBack = await getState(page);
  expect(lookingBack.input.lookBack).toBe(true);
  expect(
    Math.abs(wrapAngle(lookingBack.camera.yaw - (settled.car.yaw + Math.PI))),
  ).toBeGreaterThan(2.2);
  const backDot =
    (lookingBack.camera.position.x - lookingBack.car.position.x) * fwdX +
    (lookingBack.camera.position.z - lookingBack.car.position.z) * fwdZ;
  expect(backDot).toBeGreaterThan(1.5);
  expect(lookingBack.car.modelVisible).toBe(true);
  await page.keyboard.up('b');
  await page.waitForTimeout(900);
  const backBehind = await getState(page);
  expect(
    Math.abs(wrapAngle(backBehind.camera.yaw - (backBehind.car.yaw + Math.PI))),
  ).toBeLessThan(0.5);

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
  await teleport(page, 12, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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
  await page.screenshot({ path: 'screenshots/11-zoomed-out.png' });

  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  const zoomedIn = await getState(page);
  expect(zoomedIn.camera.desiredDistance).toBeCloseTo(5, 5);
  expect(zoomedIn.camera.distance).toBeGreaterThan(4.9);
  expect(zoomedIn.camera.distance).toBeLessThan(5.12);
  expect(zoomedIn.camera.position.y).toBeGreaterThan(zoomedIn.world.terrainHeightAtCamera + 0.25);
  expect(zoomedIn.car.modelVisible).toBe(true);
  await page.screenshot({ path: 'screenshots/12-zoomed-in.png' });

  // Obstruction: park on the south street and aim the boom at the outer terrace row.
  await teleport(page, 10, SOUTH_STREET_Z + 4.0, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI / 2, 0.22, 8.8);
  await page.waitForTimeout(300);
  const obstructed = await getState(page);
  const outerRow = (await page.evaluate(() => (window as any).__game.getColliders())).find(
    (box: any) =>
      box.id.startsWith('terrace-11-right') &&
      box.centerX - box.halfWidth <= 10 &&
      box.centerX + box.halfWidth >= 10,
  );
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
  await page.screenshot({ path: 'screenshots/13-camera-obstruction.png' });

  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(700);
  const recovered = await getState(page);
  expect(recovered.camera.distance).toBeGreaterThan(8.1);
  expect(recovered.car.modelVisible).toBe(true);

  // Auto-recentre while driving after a manual orbit.
  await teleport(page, -45, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, -0.6, 0.26, 8.8);
  await page.keyboard.down('w');
  await page.waitForTimeout(3350);
  const recentred = await getState(page);
  await page.keyboard.up('w');
  await page.waitForTimeout(250);
  expect(Math.abs(recentred.camera.orbitOffset)).toBeLessThan(0.08);
  expect(
    Math.abs(wrapAngle(recentred.camera.yaw - (recentred.car.yaw + Math.PI))),
  ).toBeLessThan(0.5);

  // Click-to-capture pointer lock then move mouse without dragging.
  await teleport(page, 12, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(200);
  await page.mouse.click(720, 450);
  await expect.poll(async () => (await getState(page)).input.pointerLocked).toBe(true);
  await expect(page.locator('body')).toHaveClass(/pointer-locked/);
  const locked = await getState(page);
  await page.mouse.move(870, 470, { steps: 6 });
  await page.waitForTimeout(180);
  const looked = await getState(page);
  expect(looked.input.pointerLocked).toBe(true);
  expect(looked.camera.elevation).toBeGreaterThan(locked.camera.elevation + 0.03);
  expect(
    Math.abs(wrapAngle(looked.camera.orbitOffset - locked.camera.orbitOffset)),
  ).toBeGreaterThan(0.25);
  expect(looked.camera.yaw).not.toBeCloseTo(locked.camera.yaw, 2);

  await page.evaluate(() => document.exitPointerLock());
  await expect.poll(async () => (await getState(page)).input.pointerLocked).toBe(false);
  await expect(page.locator('body')).not.toHaveClass(/pointer-locked/);

  expect(messages).toEqual([]);
});

test('a long main-thread stall is clamped instead of teleporting the Hilux', async ({ page }) => {
  const messages = await openGame(page);
  await teleport(page, -60, SOUTH_STREET_Z, { yaw: Math.PI / 2, speed: 8, nitro: 1 });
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
  expect(stall.moved).toBeGreaterThan(0.002);
  expect(stall.moved).toBeLessThan(1.1);

  await page.keyboard.up('w');
  await page.waitForTimeout(150);
  const rolling = await getState(page);
  expect(rolling.input.accelerate).toBe(false);
  expect(rolling.car.speed).toBeGreaterThan(7);
  expect(rolling.car.speed).toBeLessThan(12);

  // Service brakes still work normally after the stall: stop, then engage reverse.
  await page.keyboard.down('s');
  await page.waitForTimeout(1800);
  await page.keyboard.up('s');
  const reversed = await getState(page);
  expect(reversed.car.speed).toBeLessThan(-0.3);
  expect(reversed.car.speed).toBeGreaterThan(-5);
  expect(messages).toEqual([]);
});

test('window resizing keeps canvas, camera aspect, HUD panels and car framing in sync', async ({ page }) => {
  const messages = await openGame(page);

  const panelOverlaps = async (): Promise<string[]> =>
    page.evaluate(() => {
      const selectors = ['.hud__stats', '.hud__cluster', '.hud__minimap'];
      const rects = selectors
        .map((selector) => {
          const el = document.querySelector(selector) as HTMLElement | null;
          if (!el) return null;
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

  await expect.poll(() => panelOverlaps()).toEqual([]);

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
  expect(wide.renderer.calls).toBeLessThan(900);
  expect(await panelOverlaps()).toEqual([]);
  await page.screenshot({ path: 'screenshots/14-resized-wide.png' });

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
  await page.screenshot({ path: 'screenshots/15-resized-tall.png' });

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

test('curved Crescent boulevard, town square and city landmarks are drivable and detailed', async ({ page }) => {
  const messages = await openGame(page);

  // Crescent: asphalt on the curved road, raised pavement at its edge, grass in the inner garden.
  await teleport(page, 0, 55 + 42, { yaw: Math.PI / 2, speed: 0 });
  let state = await getState(page);
  expect(state.car.surface).toBe('road');
  expect(state.car.position.y).toBeCloseTo(state.world.roadY, 3);
  await page.evaluate(() => window.__game.setCamera(0, 0.18, 10));
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/16-crescent-road.png' });

  await teleport(page, 41, 62, { yaw: 0, speed: 0 });
  await page.evaluate(() => window.__game.setCamera(0, 0.35, 12));
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/17-crescent-mouth.png' });

  // Drive along the curved arc.
  await teleport(page, 29.7, 84.7, { yaw: 1.9, speed: 10, nitro: 1 });
  const start = await getState(page);
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  const moved = await getState(page);
  expect(moved.car.surface).toBe('road');
  expect(
    Math.hypot(moved.car.position.x - start.car.position.x, moved.car.position.z - start.car.position.z),
  ).toBeGreaterThan(4);
  expect(Math.abs(moved.car.yaw - start.car.yaw)).toBeLessThan(0.3);
  await expect(page.locator('[data-surface]')).toHaveText('ROAD');

  // Town square: paved plaza in front of the Town Hall, with RINY LAND mosaic.
  await teleport(page, 0, 34, { yaw: Math.PI, speed: 0 });
  await page.evaluate(() => window.__game.setCamera(0, 0.55, 13));
  await page.waitForTimeout(350);
  state = await getState(page);
  expect(state.car.surface).toBe('pavement');
  expect(state.car.position.y).toBeCloseTo(state.world.roadY, 2);
  await expect(page.locator('[data-surface]')).toHaveText('PAVEMENT');
  await page.screenshot({ path: 'screenshots/18-town-square.png' });

  // The Town Hall, city blocks, chapel and Riny Tower are solid obstacles.
  const colliders = await page.evaluate(() => (window as any).__game.getColliders());
  const ids = colliders.map((box: any) => box.id);
  expect(ids.some((id: string) => id.startsWith('town-hall-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('town-hall-tower-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('riny-tower-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('square-west-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('square-east-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('crescent-0-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('chapel-'))).toBe(true);
  expect(ids.some((id: string) => id.startsWith('bandstand-'))).toBe(true);

  // Drive into the Town Hall front: the car is stopped and pushed out of the plinth.
  await teleport(page, 0, 22, { yaw: Math.PI, speed: 12, nitro: 1 });
  await page.waitForTimeout(1400);
  const hitHall = await getState(page);
  expect(hitHall.car.collisions).toBeGreaterThanOrEqual(1);
  expect(hitHall.car.position.z).toBeGreaterThan(8);
  expect(Math.abs(hitHall.car.speed)).toBeLessThan(5);

  expect(messages).toEqual([]);
});

test('lamp posts break when the car touches them', async ({ page }) => {
  const messages = await openGame(page);
  const before = await getState(page);
  const lamps = (await page.evaluate(() => (window.__game as any).getColliders())).filter(
    (box: any) => box.id.startsWith('lamp-'),
  );
  expect(lamps.length).toBeGreaterThanOrEqual(90);
  const lamp = lamps.find(
    (box: any) => Math.abs(box.centerX - -28) < 1.5 && Math.abs(box.centerZ - 48.56) < 1.5,
  );
  expect(lamp).toBeTruthy();

  // Approach along the pavement from the west at 11 m/s.
  await teleport(page, lamp.centerX - 9, lamp.centerZ, { yaw: Math.PI / 2, speed: 11 });
  await expect
    .poll(async () => (await getState(page)).world.brokenLamps, { timeout: 4000 })
    .toBe(1);
  const broken = await getState(page);
  expect(broken.world.vehicleColliderCount).toBe(before.world.vehicleColliderCount - 1);
  expect(broken.car.collisions).toBeGreaterThanOrEqual(1);
  const remaining = await page.evaluate(() => (window.__game as any).getColliders());
  expect(remaining.some((box: any) => box.id === lamp.id)).toBe(false);

  // The fallen lamp no longer blocks the car: reverse and drive through its old spot.
  await page.waitForTimeout(500);
  await teleport(page, lamp.centerX - 6, lamp.centerZ, { yaw: Math.PI / 2, speed: 8 });
  await page.waitForTimeout(1600);
  const passed = await getState(page);
  expect(passed.car.position.x).toBeGreaterThan(lamp.centerX + 1);
  expect(passed.world.brokenLamps).toBe(1);

  await page.evaluate(
    (args) => {
      const game = (window as any).__game;
      game.teleportCar(args.x - 8, args.z - 1.2, { yaw: Math.PI / 2, speed: 0 });
      game.setCamera(0, 0.42, 7);
    },
    { x: lamp.centerX, z: lamp.centerZ },
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'screenshots/19-lamp-broken.png' });

  expect(messages).toEqual([]);
});

test('expanded city: 4x map, NPC crowd, plants, parks, hospital, schools and minimap', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  // Real-city rectangular limits (960 x 940 m) and dense outer districts.
  expect(state.world.bounds).toEqual({ minX: -480, maxX: 480, minZ: -470, maxZ: 470 });
  expect(state.world.treeCount).toBeGreaterThanOrEqual(850);
  expect(state.world.bushCount).toBeGreaterThanOrEqual(380);
  expect(state.world.flowerCount).toBeGreaterThanOrEqual(280);
  expect(state.world.lampCount).toBeGreaterThanOrEqual(380);
  expect(Object.values(state.world.treeSpecies).filter((n: any) => n > 0).length).toBe(5);

  // 8 NPC types with a 512-colour clothing palette and 100+ distinct colours in use.
  expect(state.world.npcCount).toBeGreaterThanOrEqual(180);
  expect(state.world.npcTypes).toBe(8);
  expect(state.world.clothingPaletteSize).toBe(512);
  expect(state.world.uniqueClothingColors).toBeGreaterThanOrEqual(120);

  // New landmark colliders exist.
  const colliders = await page.evaluate(() => (window as any).__game.getColliders());
  const ids = colliders.map((box: any) => box.id);
  for (const prefix of [
    'hospital-',
    'school-',
    'academy-',
    'park-pond-',
    'park-gazebo-',
    'park-arch-post-',
    'ring-',
    'east-north-',
  ]) {
    expect(ids.some((id: string) => id.startsWith(prefix)), `missing collider ${prefix}`).toBe(true);
  }

  // Minimap is drawn (non-empty pixels) and follows the player.
  const minimapCheck = async (
    readPixels: boolean,
  ): Promise<{ data: string; colored: number; alpha: number }> =>
    page.evaluate((read) => {
      const canvas = document.querySelector('[data-minimap]') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const data = canvas.toDataURL();
      let colored = 0;
      let alpha = 0;
      if (read) {
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < pixels.length; i += 4 * 97) {
          if (pixels[i + 3]! > 0) alpha += 1;
          if (pixels[i + 3]! > 0 && Math.abs(pixels[i]! - pixels[i + 1]!) + Math.abs(pixels[i + 1]! - pixels[i + 2]!) > 20) {
            colored += 1;
          }
        }
      }
      return { data, colored, alpha };
    }, readPixels);
  const mapAtSpawn = await minimapCheck(true);
  expect(mapAtSpawn.alpha).toBeGreaterThan(400);
  expect(mapAtSpawn.colored).toBeGreaterThan(80);

  // Curved outer ring, avenues and new drives are drivable roads.
  for (const [x, z] of [
    [0, -170],
    [120, -120],
    [170, 0],
    [130, 55],
    [-130, 55],
    [0, -120],
    [0, 140],
    [126, 35],
    [-118, 35],
  ] as const) {
    await teleport(page, x, z, { yaw: 0, speed: 0 });
    const probe = await getState(page);
    expect(probe.car.surface, `expected road at ${x},${z}`).toBe('road');
  }
  await teleport(page, 0, -170, { yaw: Math.PI / 2, speed: 0 });
  const mapAtRing = await minimapCheck(false);
  expect(mapAtRing.data).not.toBe(mapAtSpawn.data);

  // Ring boulevard drive.
  await teleport(page, 0, -170, { yaw: Math.PI / 2, speed: 12, nitro: 1 });
  await setCamera(page, 0, 0.22, 11);
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  const ringDrive = await getState(page);
  expect(ringDrive.car.surface).toBe('road');
  expect(ringDrive.car.position.x).toBeGreaterThan(5);
  await page.screenshot({ path: 'screenshots/20-outer-ring.png' });

  // NPC crowd in the town square (screenshot) and on the streets.
  await teleport(page, 0, 34, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.5, 13);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'screenshots/21-npcs-town-square.png' });

  // East Avenue with shop signs, blossom trees and city blocks.
  await teleport(page, 130, 55, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.3, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/22-east-avenue.png' });

  // South Avenue between the crescent blocks.
  await teleport(page, 0, 135, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.3, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/23-south-avenue.png' });

  // Hospital front + collision with the hospital building.
  await teleport(page, 126, 38, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.2, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/24-hospital.png' });
  await teleport(page, 126, 32, { yaw: Math.PI, speed: 12, nitro: 1 });
  await page.waitForTimeout(1500);
  const hitHospital = await getState(page);
  expect(hitHospital.car.collisions).toBeGreaterThanOrEqual(1);
  expect(hitHospital.car.position.z).toBeGreaterThan(13);

  // School front and sports court.
  await teleport(page, -118, 38, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.26, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/25-school.png' });

  // Academy front.
  await teleport(page, -24, -112, { yaw: -Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.22, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/26-academy.png' });

  // Riny Park: arch sign, pond, gazebo, flowers, varied trees and NPC walkers.
  await teleport(page, 30, -112, { yaw: -Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.45, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/27-riny-park.png' });

  // Outer residential blocks beyond the ring.
  await teleport(page, 196, 55, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.26, 11);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/28-outer-city.png' });

  expect(messages).toEqual([]);
});

test('river, bridges, ponds, outer grid and the warehouse district are built and drivable', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);
  expect(state.world.bounds).toEqual({ minX: -480, maxX: 480, minZ: -470, maxZ: 470 });
  const colliders = await page.evaluate(() => (window as any).__game.getColliders());
  const ids = colliders.map((box: any) => box.id);
  for (const prefix of [
    'bridge-south-avenue-',
    'bridge-east-end-',
    'bridge-west-end-',
    'river-wall-',
    'pond-bank-',
    'pond-sign-',
    'warehouse-',
    'warehouse-silo-',
    'warehouse-chimney-',
    'warehouse-container-',
    'grid-north-cross-',
    'grid-east-end-',
    'grid-west-end-',
    'grid-lake-road-',
  ]) {
    expect(ids.some((id: string) => id.startsWith(prefix)), `missing collider ${prefix}`).toBe(true);
  }

  // Rectilinear outer grid roads, avenues, ring and warehouse roads are asphalt.
  for (const [x, z] of [
    [0, -170],
    [120, -120],
    [170, 0],
    [-200, -230],
    [230, -300],
    [-230, -300],
    [300, -70],
    [150, 300],
    [260, 350],
    [0, 140],
    [230, 100],
    [-230, 100],
  ] as const) {
    await teleport(page, x, z, { yaw: 0, speed: 0 });
    const probe = await getState(page);
    expect(probe.car.surface, `expected road at ${x},${z}`).toBe('road');
  }

  // Three stone-arch bridges cross the Riny River at x = 0, 230 and -230.
  for (const [x, z] of [
    [0, 221.9],
    [230, 208.4],
    [-230, 185.4],
  ] as const) {
    await teleport(page, x, z, { yaw: 0, speed: 0 });
    const mid = await getState(page);
    expect(mid.car.surface, `bridge at ${x},${z}`).toBe('road');
    expect(mid.car.position.y).toBeGreaterThan(mid.world.roadY + 1.9);
  }
  await teleport(page, 0, 221.9, { yaw: 0, speed: 0 });
  await setCamera(page, 0.55, 0.34, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/29-river-bridge.png' });

  // Bridge approach view facing the arch and river.
  await teleport(page, 0, 170, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.26, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/30-river-bridge-approach.png' });

  // Drive south across the South Avenue bridge: arch climbs above 4.5 m and lands flat.
  await teleport(page, 0, 178, { yaw: 0, speed: 28, nitro: 1 });
  await page.evaluate(() => {
    const w = window as any;
    w.__bridgeMaxY = 0;
    w.__bridgeTimer = setInterval(() => {
      w.__bridgeMaxY = Math.max(w.__bridgeMaxY, w.__game.getState().car.position.y);
    }, 16);
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(3200);
  await page.keyboard.up('w');
  const maxY = await page.evaluate(() => {
    const w = window as any;
    clearInterval(w.__bridgeTimer);
    return w.__bridgeMaxY;
  });
  const crossed = await getState(page);
  expect(maxY).toBeGreaterThan(4.5);
  expect(crossed.car.position.z).toBeGreaterThan(260);
  expect(crossed.car.surface).toBe('road');
  expect(crossed.car.position.y).toBeCloseTo(crossed.world.roadY, 1);

  // River and pond basins are depressed terrain (below water level).
  await teleport(page, 60, 230, { yaw: 0, speed: 0 });
  const riverBasin = await getState(page);
  expect(riverBasin.car.surface).toBe('grass');
  expect(riverBasin.car.position.y).toBeLessThan(riverBasin.world.roadY - 1.0);
  await teleport(page, 300, -120, { yaw: 0, speed: 0 });
  const pondBasin = await getState(page);
  expect(pondBasin.car.surface).toBe('grass');
  expect(pondBasin.car.position.y).toBeLessThan(pondBasin.world.roadY - 1.0);

  // River embankment wall stops the car before the water.
  await teleport(page, 160, 170, { yaw: 0, speed: 22, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(1800);
  await page.keyboard.up('w');
  const walled = await getState(page);
  expect(walled.car.collisions).toBeGreaterThanOrEqual(1);
  expect(walled.car.position.z).toBeLessThan(205);

  // East Lake Park pond, sign, flowers & trees.
  await teleport(page, 300, -84, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/31-east-lake-pond.png' });

  // Warehouse Way: loading docks, roller doors, signs, silos and containers.
  await teleport(page, 80, 300, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/32-warehouse-district.png' });
  await teleport(page, 260, 320, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.3, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/33-foundry-road.png' });

  // Rectilinear outer grid street with new blocks.
  await teleport(page, -300, -230, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/34-outer-grid-street.png' });

  // Meadow Pond in the south-west.
  await teleport(page, -280, 292, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/35-meadow-pond.png' });

  expect(messages).toEqual([]);
});

test('the ?quality=low preset starts with capped pixel ratio and low shadow map cost', async ({ page }) => {
  const messages = await openGame(page, '/?quality=low');
  const state = await getState(page);
  expect(state.renderer.quality).toBe('low');
  expect(state.renderer.pixelRatio).toBeLessThanOrEqual(1);
  expect(state.world.edgeCount).toBe(12);
  expect(state.world.name).toBe('Riny Land');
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
  await expect(page.locator('.fatal')).toContainText('Riny Land');
  await expect(page.locator('.fatal')).toContainText('WebGL 2');
  await expect(page.locator('.fatal')).toContainText('hardware acceleration');
  expect(await page.evaluate(() => (window as any).__game)).toBeUndefined();
});
