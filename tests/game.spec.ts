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

async function openGame(page: Page): Promise<string[]> {
  const messages: string[] = [];
  page.on('pageerror', (error) => messages.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      messages.push(`${message.type()}: ${message.text()}`);
    }
  });
  await page.goto('/', { waitUntil: 'networkidle' });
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

/** Place the car on the road nearest to (x, z) with deterministic state. */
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

async function finishSampling(page: Page, timeout = 6000): Promise<Sample[]> {
  await expect
    .poll(() => page.evaluate(() => !(window as any).__sampling), { timeout })
    .toBe(true);
  return page.evaluate(() => (window as any).__samples);
}

test('loads the Hilux street circuit cleanly with London terraces and racing HUD', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  expect(messages).toEqual([]);

  // World: closed circuit, packed terraced rows, flat town pad.
  expect(state.world.trackLength).toBeGreaterThan(450);
  expect(state.world.roadHalfWidth).toBeCloseTo(ROAD_HALF_WIDTH, 5);
  expect(state.world.edgeMargin).toBeCloseTo(EDGE_MARGIN, 5);
  expect(state.world.terraceRows).toBe(8);
  expect(state.world.townhouseUnits).toBeGreaterThanOrEqual(36);
  expect(state.world.colliderCount).toBe(8);
  expect(state.world.colliders.every((box: any) => box.maxY - box.minY > 10)).toBe(true);

  // Car starts on the grid, aligned with the road, fully inside the asphalt.
  expect(state.player).toBeUndefined();
  expect(state.car.speed).toBe(0);
  expect(state.car.gear).toBe('N');
  expect(state.car.modelVisible).toBe(true);
  expect(state.car.cornerLateralMax).toBeLessThan(ROAD_HALF_WIDTH - EDGE_MARGIN);
  expect(Math.abs(state.car.position.y - state.world.roadY)).toBeLessThan(0.001);
  expect(state.race.started).toBe(false);
  expect(state.race.lap).toBe(1);

  // Chase camera starts directly behind the car and looks ahead of it.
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

  // Rendering and layout.
  expect(state.renderer.width).toBe(1440);
  expect(state.renderer.height).toBe(900);
  expect(state.renderer.calls).toBeGreaterThan(400);
  expect(state.renderer.triangles).toBeGreaterThan(40000);
  expect(await page.locator('#game').boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
  });

  const screen = await carScreen(page);
  expect(screen.visible).toBe(true);
  expect(Math.abs(screen.x - 720)).toBeLessThan(30);
  expect(screen.y).toBeGreaterThan(380);
  expect(screen.y).toBeLessThan(820);

  // Minimal racing HUD.
  await expect(page.locator('.hud__place')).toHaveText('Sagebrook Street Circuit');
  await expect(page.locator('.hud__subtitle')).toContainText('London Loop');
  await expect(page.locator('.hud__controls')).toContainText('Accelerate');
  await expect(page.locator('.hud__controls')).toContainText('Brake / reverse');
  await expect(page.locator('.hud__controls')).toContainText('Nitrous boost');
  await expect(page.locator('.hud__controls')).toContainText('Handbrake');
  await expect(page.locator('.hud__dash')).toContainText('Toyota Hilux');
  await expect(page.locator('[data-speed]')).toHaveText('0');
  await expect(page.locator('[data-gear]')).toHaveText('N');
  await expect(page.locator('[data-nitro-state]')).toHaveText('Ready');
  await expect(page.locator('[data-lap]')).toHaveText('1');
  await expect(page.locator('[data-lap-time]')).toHaveText('00:00.00');
  await expect(page.locator('[data-best-lap]')).toHaveText('--:--.--');
  await expect(page.locator('.hud__hint')).toContainText('Click to capture mouse');

  await expect.poll(async () => (await getState(page)).fps, { timeout: 5_000 }).toBeGreaterThan(20);
  await page.screenshot({ path: 'screenshots/01-initial.png' });

  // Showcase views of the detailed Hilux (HUD hidden for clean inspection shots).
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = 'none';
  });
  await setupOnRoad(page, 12, 58, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 2.45, 0.2, 6.4);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/02-hilux-front-three-quarter.png' });
  await setCamera(page, 0.58, 0.22, 6.8);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/03-hilux-rear-three-quarter.png' });
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = '';
  });

  expect(messages).toEqual([]);
});

test('accelerates smoothly with tapering thrust, coasts gently, and arms the lap timer at the line', async ({ page }) => {
  const messages = await openGame(page);

  // Launch from the grid: the car crosses the start line during this run.
  await startSampling(page, 2700);
  await page.keyboard.down('w');
  await page.waitForTimeout(2300);

  const moving = await getState(page);
  expect(moving.car.speed).toBeGreaterThan(15);
  expect(moving.car.gear).not.toBe('N');
  expect(moving.race.started).toBe(true);
  expect(moving.race.lap).toBe(1);
  expect(moving.race.lapTime).toBeGreaterThan(0.5);
  await expect(page.locator('[data-lap-time]')).not.toHaveText('00:00.00');
  expect(parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10)).toBeGreaterThan(40);
  expect(moving.camera.fov).toBeGreaterThan(CAMERA_BASE_FOV + 0.8);
  await page.screenshot({ path: 'screenshots/04-driving.png' });

  await page.keyboard.up('w');
  const samples = await finishSampling(page, 5000);

  const firstMoving = samples.find((sample) => sample.speed > 0.1);
  expect(firstMoving).toBeTruthy();
  const launchSamples = samples.filter((s) => s.t >= firstMoving.t + 20 && s.t <= firstMoving.t + 350);
  expect(launchSamples.length).toBeGreaterThan(5);
  expect(Math.max(...launchSamples.map((s) => s.accel))).toBeGreaterThan(7.5);

  const afterLaunch = samples.filter((s) => s.t <= firstMoving.t + 2200);
  for (let i = 1; i < afterLaunch.length; i++) {
    expect(afterLaunch[i].speed).toBeGreaterThanOrEqual(afterLaunch[i - 1].speed - 0.02);
    expect(afterLaunch[i].speed - afterLaunch[i - 1].speed).toBeLessThan(0.45);
  }
  expect(firstMoving.speed).toBeLessThan(3.5);

  // Coasting: releasing the throttle slows the Hilux gently, not abruptly.
  const beforeCoast = await getState(page);
  await page.waitForTimeout(350);
  const afterCoast = await getState(page);
  expect(afterCoast.car.speed).toBeLessThan(beforeCoast.car.speed);
  expect(afterCoast.car.speed).toBeGreaterThan(beforeCoast.car.speed * 0.9);

  // At high speed the engine's thrust tapers well below its launch value.
  await setupOnRoad(page, -40, 58, { lateral: 0, speed: 35, nitro: 1 });
  await page.waitForTimeout(60);
  await page.keyboard.down('w');
  await page.waitForTimeout(450);
  const fast = await getState(page);
  await page.keyboard.up('w');
  expect(fast.car.speed).toBeGreaterThan(35.4);
  expect(fast.car.longitudinalAccel).toBeGreaterThan(0.8);
  expect(fast.car.longitudinalAccel).toBeLessThan(4.2);
  expect(fast.car.longitudinalAccel).toBeLessThan(
    Math.max(...launchSamples.map((s) => s.accel)) * 0.55,
  );

  expect(messages).toEqual([]);
});

test('service brakes are progressive, stop the car, then engage reverse', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -45, 58, { lateral: 0, speed: 30, nitro: 1 });
  await page.waitForTimeout(60);

  await startSampling(page, 2600);
  await page.keyboard.down('s');
  await page.waitForTimeout(1800);
  const midReverse = await getState(page);
  await page.waitForTimeout(650);
  await page.keyboard.up('s');
  const samples = await finishSampling(page, 5000);

  const braking = samples.filter((sample) => sample.braking);
  expect(braking.length).toBeGreaterThan(20);
  const brakeStart = braking[0];
  const brakeEnd = braking[braking.length - 1];
  const brakeDuration = (brakeEnd.t - brakeStart.t) / 1000;
  const drop = brakeStart.speed - brakeEnd.speed;
  expect(brakeDuration).toBeGreaterThan(0.8);
  // Roughly 16-22 m/s^2 of sustained, smooth deceleration.
  expect(drop / brakeDuration).toBeGreaterThan(16);
  expect(drop / brakeDuration).toBeLessThan(22.5);

  // Measure deceleration over >=150 ms windows so timer jitter cannot create spikes.
  let maxWindowDeceleration = 0;
  for (let i = 0; i < braking.length; i++) {
    let j = i + 1;
    while (j < braking.length && braking[j].t - braking[i].t < 150) j++;
    if (j >= braking.length) break;
    const windowSeconds = (braking[j].t - braking[i].t) / 1000;
    const windowDecel = (braking[i].speed - braking[j].speed) / windowSeconds;
    maxWindowDeceleration = Math.max(maxWindowDeceleration, windowDecel);
    expect(windowDecel).toBeLessThan(25);
  }
  for (let i = 1; i < braking.length; i++) {
    expect(braking[i].speed).toBeLessThanOrEqual(braking[i - 1].speed + 0.02);
  }
  expect(maxWindowDeceleration).toBeGreaterThan(15);
  expect(brakeEnd.speed).toBeLessThan(1.2);

  // Holding S past standstill selects reverse; gear and reverse flag follow.
  const reversing = samples.filter((sample) => sample.reversing && sample.speed < -0.8);
  expect(reversing.length).toBeGreaterThan(3);
  expect(reversing[reversing.length - 1].gear).toBe('R');
  expect(midReverse.car.speed).toBeLessThan(-0.2);
  expect(midReverse.car.reversing).toBe(true);
  await expect(page.locator('[data-gear]')).toHaveText('R');
  await page.screenshot({ path: 'screenshots/05-reversing.png' });

  const stopped = await getState(page);
  await page.waitForTimeout(500);
  const settled = await getState(page);
  expect(Math.abs(settled.car.speed)).toBeLessThanOrEqual(Math.abs(stopped.car.speed) + 0.05);

  expect(messages).toEqual([]);
});

test('nitrous accelerates beyond the natural top speed, drains, shows flames, and recharges', async ({ page }) => {
  const messages = await openGame(page);
  await setupOnRoad(page, -40, 58, { lateral: 0, speed: 41, nitro: 1 });
  await page.waitForTimeout(80);

  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(450);
  const early = await getState(page);
  expect(early.car.nitro.active).toBe(true);
  expect(early.car.nitro.tank).toBeLessThan(0.97);
  expect(early.car.nitro.tank).toBeGreaterThan(0.82);
  await expect(page.locator('[data-nitro-state]')).toHaveText('Boosting');
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'active');

  await page.waitForTimeout(800);
  const boosted = await getState(page);
  expect(boosted.car.nitro.active).toBe(true);
  expect(boosted.car.speed).toBeGreaterThan(44);
  expect(boosted.car.speed).toBeGreaterThan(early.car.speed + 1.5);
  expect(boosted.car.nitro.tank).toBeGreaterThan(0.55);
  expect(boosted.car.nitro.tank).toBeLessThan(0.8);
  expect(boosted.camera.fov).toBeGreaterThan(CAMERA_BASE_FOV + 5);
  expect(parseInt((await page.locator('[data-speed]').innerText()).replace(',', ''), 10)).toBeGreaterThan(150);
  await page.screenshot({ path: 'screenshots/06-nitrous.png' });

  await page.keyboard.up('Shift');
  await page.keyboard.up('w');

  // With Shift released, the tank tops back up gradually without overshooting.
  await setupOnRoad(page, -10, 58, { lateral: 0, speed: 0, nitro: 0.3 });
  await page.waitForTimeout(350);
  const delayState = await getState(page);
  expect(delayState.car.nitro.tank).toBeGreaterThan(0.305);
  expect(delayState.car.nitro.tank).toBeLessThan(0.332);
  await page.waitForTimeout(1500);
  const recharged = await getState(page);
  expect(recharged.car.nitro.tank).toBeGreaterThan(0.38);
  expect(recharged.car.nitro.tank).toBeLessThan(0.46);
  expect(recharged.car.nitro.active).toBe(false);

  // A tiny shift tap with an empty tank cannot boost.
  await setupOnRoad(page, -10, 58, { lateral: 0, speed: 0, nitro: 0 });
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(500);
  const empty = await getState(page);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  expect(empty.car.nitro.active).toBe(false);
  expect(empty.car.nitro.tank).toBe(0);
  expect(empty.car.speed).toBeLessThan(6);

  expect(messages).toEqual([]);
});

test('every car corner stays on the asphalt through a missed corner and a deliberate kerb scrape', async ({ page }) => {
  const messages = await openGame(page);
  const limit = ROAD_HALF_WIDTH - EDGE_MARGIN;

  // Scenario 1: arrive at the first bend at speed with no steering input.
  const startProgress = await setupOnRoad(page, 40, 58, { lateral: 0, speed: 30, nitro: 1 });
  await startSampling(page, 3000);
  await page.keyboard.down('w');
  await page.waitForTimeout(850);
  await page.screenshot({ path: 'screenshots/07-road-edge.png' });
  await page.waitForTimeout(1400);
  await page.keyboard.up('w');
  const cornerSamples = await finishSampling(page, 6000);

  expect(cornerSamples.length).toBeGreaterThan(30);
  expect(Math.max(...cornerSamples.map((s) => s.corner))).toBeLessThanOrEqual(limit + 0.004);
  expect(Math.max(...cornerSamples.map((s) => Math.abs(s.lateral)))).toBeLessThanOrEqual(limit + 0.002);
  expect(cornerSamples.some((s) => s.edge)).toBe(true);
  expect(cornerSamples.every((s) => Number.isFinite(s.x) && Number.isFinite(s.z))).toBe(true);
  const last = cornerSamples[cornerSamples.length - 1];
  expect(last.progress).not.toBeCloseTo(startProgress, 2);

  // Scenario 2: turn hard right from the start straight into the terrace-side edge.
  await setupOnRoad(page, 5, 58, { lateral: 0, speed: 0, nitro: 1 });
  await startSampling(page, 2700);
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  await page.waitForTimeout(2400);
  await page.keyboard.up('d');
  await page.keyboard.up('w');
  const scrapeSamples = await finishSampling(page, 6000);

  expect(scrapeSamples.length).toBeGreaterThan(30);
  expect(Math.max(...scrapeSamples.map((s) => s.corner))).toBeLessThanOrEqual(limit + 0.004);
  expect(Math.max(...scrapeSamples.map((s) => Math.abs(s.lateral)))).toBeLessThanOrEqual(limit + 0.002);
  expect(scrapeSamples.some((s) => s.edge)).toBe(true);
  expect(Math.max(...scrapeSamples.map((s) => s.lateral))).toBeGreaterThan(3);
  await page.screenshot({ path: 'screenshots/08-kerb-scrape.png' });

  const final = await getState(page);
  expect(final.car.modelVisible).toBe(true);
  expect(final.camera.position.y).toBeGreaterThan(final.world.terrainHeightAtCamera + 0.25);
  expect(final.car.cornerLateralMax).toBeLessThanOrEqual(limit + 0.004);

  expect(messages).toEqual([]);
});

test('chase camera is steady, follows steering, orbits with mouse/pointer lock, zooms, recentres, and avoids houses', async ({ page }) => {
  const messages = await openGame(page);
  const initial = await getState(page);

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
  await setupOnRoad(page, 0, 58, { lateral: 0, speed: 0, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(650);
  const straight = await getState(page);
  await page.keyboard.down('a');
  await page.waitForTimeout(650);
  const turning = await getState(page);
  await page.screenshot({ path: 'screenshots/09-cornering.png' });
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  await page.waitForTimeout(250);

  expect(turning.car.steeringAngle).toBeGreaterThan(0.06);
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
  expect(Math.abs(turningScreen.x - 720)).toBeLessThan(110);
  expect(turningScreen.y).toBeGreaterThan(250);
  expect(turningScreen.y).toBeLessThan(800);

  // Stationary chase pose: pivot sits at look-ahead height and the car is centred.
  await setupOnRoad(page, 12, 58, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(300);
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
  await setupOnRoad(page, 12, 58, { lateral: 0, speed: 0, nitro: 1 });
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
  await page.screenshot({ path: 'screenshots/10-zoomed-out.png' });

  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  const zoomedIn = await getState(page);
  expect(zoomedIn.camera.desiredDistance).toBeCloseTo(5, 5);
  expect(zoomedIn.camera.distance).toBeGreaterThan(4.9);
  expect(zoomedIn.camera.distance).toBeLessThan(5.12);
  expect(zoomedIn.camera.position.y).toBeGreaterThan(zoomedIn.world.terrainHeightAtCamera + 0.25);
  expect(zoomedIn.car.modelVisible).toBe(true);
  await page.screenshot({ path: 'screenshots/11-zoomed-in.png' });

  // Obstruction: park beside the south-outer terrace and aim the boom at its wall.
  await setupOnRoad(page, 10, 58, { lateral: 4.4, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI / 2, 0.22, 8.8);
  await page.waitForTimeout(300);
  const obstructed = await getState(page);
  const outerRow = obstructed.world.colliders.find((box: any) => box.id === 'south-outer');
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
  await page.screenshot({ path: 'screenshots/12-camera-obstruction.png' });

  await setCamera(page, 0, 0.26, 8.8);
  await page.waitForTimeout(700);
  const recovered = await getState(page);
  expect(recovered.camera.distance).toBeGreaterThan(8.1);
  expect(recovered.car.modelVisible).toBe(true);

  // Auto-recentre while driving after a manual orbit.
  await setupOnRoad(page, -10, 58, { lateral: 0, speed: 0, nitro: 1 });
  await setCamera(page, -0.6, 0.26, 8.8);
  await page.keyboard.down('w');
  await page.waitForTimeout(3350);
  const recentred = await getState(page);
  await page.keyboard.up('w');
  await page.waitForTimeout(250);
  expect(Math.abs(recentred.camera.orbitOffset)).toBeLessThan(0.08);
  expect(Math.abs(wrapAngle(recentred.camera.yaw - (recentred.car.yaw + Math.PI)))).toBeLessThan(0.5);
  expect(recentred.car.trackProgress).not.toBeCloseTo(initial.world.startProgress, 1);

  // Click-to-capture pointer lock then move mouse without dragging.
  await setupOnRoad(page, 12, 58, { lateral: 0, speed: 0, nitro: 1 });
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
  await page.keyboard.down('w');
  await page.waitForTimeout(350);

  const stall = await page.evaluate(
    () =>
      new Promise<{ moved: number; blockedFor: number }>((resolve) => {
        const game = (window as any).__game;
        const zBefore = game.getState().car.position.z;
        const start = performance.now();
        while (performance.now() - start < 900) {
          // Simulate a suspended/blocked tab for 0.9 s.
        }
        const blockedFor = performance.now() - start;
        const measure = (): void => {
          const moved = Math.abs(game.getState().car.position.z - zBefore);
          if (moved < 0.01) requestAnimationFrame(measure);
          else resolve({ moved, blockedFor });
        };
        requestAnimationFrame(measure);
      }),
  );

  expect(stall.blockedFor).toBeGreaterThanOrEqual(850);
  // 0.9 s unclamped at ~3 m/s would move ~2.7 m; the clamp allows at most ~0.1 s of catch-up.
  expect(stall.moved).toBeGreaterThan(0.002);
  expect(stall.moved).toBeLessThan(0.75);

  await page.keyboard.up('w');
  await page.waitForTimeout(150);
  const rolling = await getState(page);
  expect(rolling.input.accelerate).toBe(false);
  expect(rolling.car.speed).toBeGreaterThan(0.5);
  expect(rolling.car.speed).toBeLessThan(8);

  // The handbrake still stops the car normally after the stall.
  await page.keyboard.down('Space');
  await page.waitForTimeout(500);
  await page.keyboard.up('Space');
  const stopped = await getState(page);
  expect(stopped.car.speed).toBeLessThanOrEqual(0.05);
  expect(messages).toEqual([]);
});

test('window resizing keeps canvas, camera aspect, HUD panels and car framing in sync', async ({ page }) => {
  const messages = await openGame(page);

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
  expect(Math.abs(wideScreen.x - 480)).toBeLessThan(20);
  expect(wide.renderer.calls).toBeGreaterThan(300);
  expect(await panelOverlaps()).toEqual([]);
  await page.screenshot({ path: 'screenshots/13-resized-wide.png' });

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
  expect(tall.renderer.calls).toBeGreaterThan(300);
  expect(await panelOverlaps()).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth === window.innerWidth &&
        document.documentElement.scrollHeight === window.innerHeight,
    ),
  ).toBe(true);
  await page.screenshot({ path: 'screenshots/14-resized-tall.png' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  const restored = await getState(page);
  expect(restored.camera.aspect).toBeCloseTo(1.6, 3);
  const restoredScreen = await carScreen(page);
  expect(restoredScreen.visible).toBe(true);
  expect(Math.abs(restoredScreen.x - 720)).toBeLessThan(20);
  expect(await panelOverlaps()).toEqual([]);

  expect(messages).toEqual([]);
});
