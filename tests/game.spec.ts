import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  CITY_BOUNDS,
  CLUSTERS,
  LANDMARKS,
  LAYOUT_SCALE,
  PARKS,
  ROADS,
  ROUNDABOUTS,
  SAHARA_CLUB_MEDIAN,
  distanceToSegment,
  lakeShoreXAt,
  mapX,
  mapZ,
  swX,
  swZ,
} from '../src/world/Layout.ts';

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
const ROAD_HALF_WIDTH = 5.2;
const CAR_HALF_WIDTH = 1.02;
const CAR_HALF_LENGTH = 2.72;
/** Clear straight stretch of Colony Road 3 (colony-h835) used for driving tests. */
const STREET_Z = mapZ(835);
const STREET_X0 = 402 * LAYOUT_SCALE;
const STREET_X1 = mapX(2180) - 6 * LAYOUT_SCALE;
const ROUNDABOUT = ROUNDABOUTS[0]!;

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

async function getColliders(page: Page): Promise<any[]> {
  return page.evaluate(() => (window as any).__game.getColliders());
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

/** Teleports the car to the nearest road point facing a target and returns the pose. */
async function teleportFacing(page: Page, x: number, z: number): Promise<void> {
  let best = { dist: Infinity, road: ROADS[0]!, t: 0 };
  for (const road of ROADS) {
    const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz);
    if (d.distance < best.dist) best = { dist: d.distance, road, t: d.t };
  }
  const road = best.road;
  const px = road.ax + (road.bx - road.ax) * best.t;
  const pz = road.az + (road.bz - road.az) * best.t;
  await teleport(page, px, pz, { yaw: Math.atan2(x - px, z - pz), speed: 0 });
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

async function startSampling(page: Page, durationMs: number): Promise<void> {
  await page.evaluate((duration) => {
    const w = window as any;
    if (w.__sampleTimer) clearInterval(w.__sampleTimer);
    w.__samples = [];
    w.__sampling = true;
    const started = performance.now();
    w.__sampleStarted = started;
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

function carClearOfBox(car: { x: number; z: number; yaw: number }, box: any): boolean {
  const margin = 0.06;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx =
        car.x + Math.cos(car.yaw) * sx * CAR_HALF_WIDTH + Math.sin(car.yaw) * sz * CAR_HALF_LENGTH;
      const cz =
        car.z - Math.sin(car.yaw) * sx * CAR_HALF_WIDTH + Math.cos(car.yaw) * sz * CAR_HALF_LENGTH;
      const local = toLocal(box, { x: cx, z: cz });
      if (Math.abs(local.x) < box.halfWidth - margin && Math.abs(local.z) < box.halfDepth - margin) {
        return false;
      }
    }
  }
  return true;
}

function isPropCollider(id: string): boolean {
  return (
    id.includes('tree') ||
    id.startsWith('lamp-') ||
    id.startsWith('bench-') ||
    id.startsWith('bin-') ||
    id.startsWith('postbox-') ||
    id.startsWith('parked-car-') ||
    id.startsWith('gateway-post-') ||
    id.startsWith('welcome-board-') ||
    id.startsWith('bus-')
  );
}

/** True when no prop collider sits in the straight strip (x ± halfSpan, z range). */
function corridorClear(
  colliders: any[],
  x: number,
  zA: number,
  zB: number,
  halfSpan = 2.2,
): boolean {
  const lo = Math.min(zA, zB) - 1.5;
  const hi = Math.max(zA, zB) + 1.5;
  return !colliders.some(
    (box) =>
      isPropCollider(box.id) &&
      Math.abs(box.centerX - x) < halfSpan + Math.max(box.halfWidth, box.halfDepth) &&
      box.centerZ > lo &&
      box.centerZ < hi,
  );
}

test('loads Riny Land open world with detailed streets and a minimal clean HUD', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  expect(state.world.name).toBe('Riny Land');
  expect(state.world.edgeCount).toBeGreaterThan(150);
  expect(state.world.roadHalfWidth).toBeCloseTo(ROAD_HALF_WIDTH, 5);
  expect(state.world.terraceRows).toBe(0);
  expect(state.world.townhouseUnits).toBe(0);
  expect(state.world.treeCount).toBeGreaterThanOrEqual(850);
  expect(state.world.bushCount).toBeGreaterThanOrEqual(380);
  expect(state.world.flowerCount).toBeGreaterThanOrEqual(280);
  expect(state.world.treeSpecies.plane).toBeGreaterThan(200);
  expect(state.world.treeSpecies.oak).toBeGreaterThan(60);
  expect(state.world.treeSpecies.conifer).toBeGreaterThan(40);
  expect(state.world.treeSpecies.blossom).toBeGreaterThan(100);
  expect(state.world.treeSpecies.birch).toBeGreaterThan(30);
  expect(state.world.parkedCarCount).toBe(7);
  expect(state.world.lampCount).toBeGreaterThanOrEqual(100);
  expect(state.world.lampCount).toBeLessThanOrEqual(130);
  expect(state.world.brokenLamps).toBe(0);
  expect(state.world.bounds).toEqual(CITY_BOUNDS);
  expect(state.world.cameraColliderCount).toBeGreaterThanOrEqual(500);
  expect(state.world.vehicleColliderCount).toBeGreaterThan(1650);
  expect(state.world.npcCount).toBeGreaterThanOrEqual(180);
  expect(state.world.npcTypes).toBe(8);
  expect(state.world.clothingPaletteSize).toBe(512);
  expect(state.world.uniqueClothingColors).toBeGreaterThanOrEqual(120);
  expect(state.world.spawn.x).toBeCloseTo(-661.419 * LAYOUT_SCALE, 1);
  expect(state.world.spawn.z).toBeCloseTo(316.1 * LAYOUT_SCALE, 1);
  expect(Math.cos(state.car.yaw)).toBeCloseTo(0, 2);
  expect(Math.sin(state.car.yaw)).toBeCloseTo(1, 2);

  expect(state.renderer.calls).toBeLessThan(900);
  expect(state.renderer.triangles).toBeGreaterThan(150000);
  expect(state.renderer.quality).toBe('high');
  expect(state.renderer.width).toBe(1440);
  expect(state.renderer.height).toBe(900);
  expect(await page.locator('#game').boundingBox()).toEqual({
    x: 0,
    y: 0,
    width: 1440,
    height: 900,
  });

  // Parked on the road directly in front of Bharat Mata Mandir, on asphalt, ready to roam.
  expect(state.car.speed).toBe(0);
  expect(state.car.surface).toBe('road');
  expect(state.car.modelVisible).toBe(true);
  expect(Math.abs(state.car.position.y - state.world.roadY)).toBeLessThan(0.001);
  expect(state.paused).toBe(false);
  expect(state.mapOpen).toBe(false);

  expect(state.race).toBeUndefined();
  expect(state.rivals).toBeUndefined();
  expect(
    await page.evaluate(() => localStorage.getItem('sagebrook-street-circuit-best-lap-v1')),
  ).toBeNull();

  const forwardX = Math.sin(state.car.yaw);
  const forwardZ = Math.cos(state.car.yaw);
  expect(state.camera.pivot.x).toBeCloseTo(state.car.position.x + forwardX * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.z).toBeCloseTo(state.car.position.z + forwardZ * PIVOT_LOOK_AHEAD, 1);
  expect(state.camera.pivot.y).toBeCloseTo(state.car.position.y + PIVOT_HEIGHT, 1);
  expect(Math.abs(wrapAngle(state.camera.yaw - (state.car.yaw + Math.PI)))).toBeLessThan(0.02);
  expect(state.camera.distance).toBeCloseTo(8.8, 2);
  const mandir = LANDMARKS.find((l) => l.id === 'landmark-bharat-mata')!;
  expect(mandir.z).toBeLessThan(state.car.position.z);
  expect(Math.abs(mandir.x - state.car.position.x)).toBeLessThan(1);
  const behind =
    (state.camera.position.x - state.car.position.x) * forwardX +
    (state.camera.position.z - state.car.position.z) * forwardZ;
  expect(behind).toBeLessThan(-5);
  const screen = await carScreen(page);
  expect(screen.visible).toBe(true);
  expect(Math.abs(screen.x - 720)).toBeLessThan(30);
  expect(screen.y).toBeGreaterThan(380);
  expect(screen.y).toBeLessThan(820);

  await expect(page).toHaveTitle(/Riny Land/);
  const hudText = await page.locator('#hud').innerText();
  expect(hudText).not.toMatch(/riny|sagebrook|circuit/i);
  expect(hudText).not.toMatch(/wasd|arrows|space|shift|pause|resume|mute|click/i);
  await expect(page.locator('.hud__place, .hud__title, .hud__controls, .hud__hint')).toHaveCount(0);
  await expect(page.locator('[data-lap], [data-position], [data-best-lap]')).toHaveCount(0);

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
  expect(minimapBox!.width).toBeGreaterThan(180);
  // The minimap is a wide rectangle matching the 1400 x 814 m city map.
  expect(minimapBox!.width / minimapBox!.height).toBeCloseTo(512 / 298, 1);
  expect(minimapBox!.x).toBeLessThan(300);
  expect(minimapBox!.y).toBeGreaterThan(500);
  await expect(page.locator('[data-overlay]')).toBeHidden();
  await expect.poll(async () => (await getState(page)).fps, { timeout: 5000 }).toBeGreaterThan(20);
  await expect(page.locator('[data-fps]')).toHaveText(/^\d+$/);
  await page.screenshot({ path: 'screenshots/01-riny-land.png' });

  // Clean showcase shots of the Hilux and the RINY LAND gateway.
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = 'none';
  });
  await teleport(page, -335 * LAYOUT_SCALE, -381.6 * LAYOUT_SCALE, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, 2.45, 0.2, 6.4);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/02-hilux-front.png' });
  await teleport(page, -305 * LAYOUT_SCALE, -382.0 * LAYOUT_SCALE, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, 0.5, 0.22, 7.2);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/03-hilux-rear-gateway.png' });
  await teleport(page, -243 * LAYOUT_SCALE, -381.0 * LAYOUT_SCALE, { yaw: -Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI - 0.35, 0.18, 9.5);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/04-gateway-front.png' });
  await page.evaluate(() => {
    (document.getElementById('hud') as HTMLElement).style.display = '';
  });

  expect(messages).toEqual([]);
});

test('low boundary keeps the car on roads and pavements while HUD counters follow', async ({ page }) => {
  const messages = await openGame(page);
  const colliders = await getColliders(page);

  // Pick a clear spot on the north arterial and try to drive onto the grass north of it.
  let laneX = mapX(1300);
  let laneZ = mapZ(62);
  for (const px of [1300, 1360, 1420, 1480, 1540, 1600]) {
    const x = mapX(px);
    const edge = ROADS.find((r) => r.id.startsWith('top-arterial') && px >= (r.ax + 1248 * 0.561) / 0.561 && px <= (r.bx + 1248 * 0.561) / 0.561);
    let z = edge?.az ?? mapZ(62);
    if (edge) {
      const t = (x - edge.ax) / (edge.bx - edge.ax);
      z = edge.az + (edge.bz - edge.az) * Math.max(0, Math.min(1, t));
    }
    if (corridorClear(colliders, x, z, CITY_BOUNDS.minZ + 12)) {
      laneX = x;
      laneZ = z;
      break;
    }
  }

  await teleport(page, laneX, laneZ, { yaw: Math.PI, speed: 0, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(1800);
  const blocked = await getState(page);
  await page.waitForTimeout(500);
  const blockedLater = await getState(page);
  await page.keyboard.up('w');

  expect(['road', 'pavement']).toContain(blockedLater.car.surface);
  expect(blockedLater.car.position.z).toBeLessThan(laneZ);
  expect(blockedLater.car.position.z).toBeGreaterThan(laneZ - 5.4);
  expect(Math.abs(blockedLater.car.position.z - blocked.car.position.z)).toBeLessThan(0.2);
  expect(blockedLater.car.position.y).toBeCloseTo(blockedLater.world.roadY, 2);
  await expect(page.locator('[data-surface]')).not.toHaveText('GRASS');
  await expect(page.locator('[data-coords]')).toContainText(',');
  await page.screenshot({ path: 'screenshots/05-boundary-stop.png' });

  // Driving back onto the road keeps ride height and HUD normal.
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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

  // Pavement is drivable too: parking on the sidewalk shows PAVEMENT on the HUD.
  const paveRoad = ROADS.find((r) => r.id.startsWith('top-arterial') && Math.hypot(r.bx - r.ax, r.bz - r.az) > 30)!;
  const paveLen = Math.hypot(paveRoad.bx - paveRoad.ax, paveRoad.bz - paveRoad.az);
  const paveDirX = (paveRoad.bx - paveRoad.ax) / paveLen;
  const paveDirZ = (paveRoad.bz - paveRoad.az) / paveLen;
  const paveOffset =
    (paveRoad.halfWidth + paveRoad.kerbWidth + paveRoad.sidewalkWidth * 0.78);
  const paveX =
    (paveRoad.ax + paveRoad.bx) / 2 + -paveDirZ * paveOffset;
  const paveZ =
    (paveRoad.az + paveRoad.bz) / 2 + paveDirX * paveOffset;
  await teleport(page, paveX, paveZ, {
    yaw: Math.atan2(paveDirX, paveDirZ),
    speed: 0,
    nitro: 1,
  });
  await page.waitForTimeout(120);
  const onPavement = await getState(page);
  expect(onPavement.car.surface).toBe('pavement');
  await expect(page.locator('[data-surface]')).toHaveText('PAVEMENT');

  expect(messages).toEqual([]);
});

test('pedals ramp, acceleration tapers realistically, coasting is gentle, and W+S brakes', async ({ page }) => {
  const messages = await openGame(page);
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });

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

  const firstThrottle = accelSamples.find((sample) => sample.throttle > 0.001);
  expect(firstThrottle).toBeTruthy();
  expect(firstThrottle.throttle).toBeLessThan(0.6);
  const fullThrottle = accelSamples.find((sample) => sample.throttle >= 0.999);
  expect(fullThrottle).toBeTruthy();
  expect(fullThrottle.t - firstThrottle.t).toBeGreaterThan(60);
  expect(fullThrottle.t - firstThrottle.t).toBeLessThan(420);

  const launchWindow = accelSamples.filter(
    (sample) => sample.t >= firstThrottle.t && sample.t <= firstThrottle.t + 2200,
  );
  const launchAccel = Math.max(...launchWindow.map((sample) => sample.accel));
  expect(launchAccel).toBeGreaterThan(3.8);
  expect(launchAccel).toBeLessThan(4.5);
  for (let i = 1; i < launchWindow.length; i++) {
    expect(launchWindow[i].speed).toBeGreaterThanOrEqual(launchWindow[i - 1].speed - 0.02);
  }
  // Sampled deltas jitter with fixed-step phase; sustained pace must still follow the engine cap.
  for (let i = 0; i < launchWindow.length; i++) {
    let j = i + 1;
    while (j < launchWindow.length && launchWindow[j].t - launchWindow[i].t < 250) j++;
    if (j >= launchWindow.length) break;
    const rate = (launchWindow[j].speed - launchWindow[i].speed) / ((launchWindow[j].t - launchWindow[i].t) / 1000);
    expect(rate).toBeLessThan(4.8);
  }
  const speedAt2s = launchWindow.find((sample) => sample.t >= firstThrottle.t + 1950);
  expect(speedAt2s.speed).toBeGreaterThan(6.8);
  expect(speedAt2s.speed).toBeLessThan(10.5);

  await page.waitForTimeout(60);
  const beforeCoast = await getState(page);
  await page.waitForTimeout(350);
  const afterCoast = await getState(page);
  expect(afterCoast.car.speed).toBeLessThan(beforeCoast.car.speed);
  expect(afterCoast.car.speed).toBeGreaterThan(beforeCoast.car.speed - 0.6);
  expect(afterCoast.car.throttleAmount).toBe(0);

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 35, nitro: 1 });
  await page.waitForTimeout(50);
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  const fast = await getState(page);
  await page.keyboard.up('w');
  expect(fast.car.speed).toBeGreaterThan(35.4);
  expect(fast.car.longitudinalAccel).toBeGreaterThan(1.5);
  expect(fast.car.longitudinalAccel).toBeLessThan(3.1);
  expect(fast.car.longitudinalAccel).toBeLessThan(launchAccel * 0.8);

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 20, nitro: 1 });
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
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 28, nitro: 1 });
  await page.waitForTimeout(40);

  await startSampling(page, 4400);
  await page.evaluate(() => {
    const w = window as any;
    w.__brakeKeyAt = null;
    w.addEventListener('keydown', () => { if (w.__brakeKeyAt === null) w.__brakeKeyAt = performance.now(); }, { capture: true, once: true });
  });
  await page.keyboard.down('s');
  await page.waitForTimeout(4050);
  const reversingState = await getState(page);
  await page.keyboard.up('s');
  const samples = await finishSampling(page, 7000);

  const firstBrake = samples.find((sample) => sample.brake > 0.001);
  expect(firstBrake).toBeTruthy();
  expect(firstBrake.brake).toBeLessThanOrEqual(1);
  const keyTiming = await page.evaluate(() => {
    const w = window as any;
    return { keyAt: w.__brakeKeyAt, started: w.__sampleStarted };
  });
  // Only require an intermediate ramp sample when the first sample arrived before the ramp finished.
  if (keyTiming.keyAt !== null && firstBrake.t - (keyTiming.keyAt - keyTiming.started) < 75) {
    expect(firstBrake.brake).toBeLessThan(0.85);
  }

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
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);

  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const noThrottle = await getState(page);
  await page.keyboard.up('Shift');
  expect(noThrottle.car.nitro.active).toBe(false);
  expect(noThrottle.car.nitro.tank).toBeCloseTo(1, 5);
  expect(noThrottle.car.speed).toBeLessThan(24.5);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'ready');

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 25, nitro: 1 });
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

  // Key X is a second nitrous binding alongside Shift.
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 25, nitro: 1 });
  await page.waitForTimeout(40);
  await page.keyboard.down('w');
  await page.keyboard.down('x');
  await page.waitForTimeout(450);
  const xBoost = await getState(page);
  expect(xBoost.car.nitro.active).toBe(true);
  expect(xBoost.car.nitro.tank).toBeLessThan(0.99);
  expect(xBoost.car.nitro.tank).toBeGreaterThan(0.75);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'active');
  await page.keyboard.up('x');
  await page.keyboard.up('w');

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 0.3 });
  await page.waitForTimeout(350);
  const partial = await getState(page);
  expect(partial.car.nitro.tank).toBeGreaterThan(0.305);
  expect(partial.car.nitro.tank).toBeLessThan(0.34);
  await page.waitForTimeout(1500);
  const recharged = await getState(page);
  expect(recharged.car.nitro.tank).toBeGreaterThan(0.37);
  expect(recharged.car.nitro.tank).toBeLessThan(0.46);
  expect(recharged.car.nitro.active).toBe(false);

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 0 });
  await page.keyboard.down('w');
  await page.keyboard.down('Shift');
  await page.waitForTimeout(650);
  const empty = await getState(page);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  expect(empty.car.nitro.active).toBe(false);
  expect(empty.car.nitro.tank).toBe(0);
  expect(empty.car.speed).toBeLessThan(3.1);
  await expect(page.locator('[data-nitro]')).toHaveAttribute('data-mode', 'empty');

  expect(messages).toEqual([]);
});

test('Space drifts above the speed threshold and acts as a handbrake below it', async ({ page }) => {
  const messages = await openGame(page);

  const driftStartZ = STREET_Z + 1.4;
  await teleport(page, STREET_X0, driftStartZ, { yaw: Math.PI / 2, speed: 18, nitro: 1 });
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

  await teleport(page, STREET_X0, driftStartZ, { yaw: Math.PI / 2, speed: 18, nitro: 1 });
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await page.keyboard.down('Space');
  await page.waitForTimeout(450);
  const drift = await getState(page);
  await expect(page.locator('[data-drift]')).toHaveAttribute('data-active', 'true');
  await page.waitForTimeout(120);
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

  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 4, nitro: 1 });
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
  const colliders = await getColliders(page);

  // Drive into the roundabout planter on the paved island: square and oblique hits.
  const target = colliders.find((box) => box.id.startsWith('roundabout-planter-west-roundabout-'))!;
  expect(target).toBeTruthy();
  const startX = ROUNDABOUT.x;
  const startZ = ROUNDABOUT.z - (ROUNDABOUT.radius + 0.5);

  // Square-on into the planter: no yaw spin, bounces back, never penetrates.
  await teleport(page, startX, startZ, { yaw: 0, speed: 15, nitro: 1 });
  await page.waitForTimeout(1600);
  const square = await getState(page);
  expect(square.car.collisions).toBeGreaterThanOrEqual(1);
  expect(square.car.speed).toBeLessThan(3);
  expect(Math.abs(wrapAngle(square.car.yaw))).toBeLessThan(0.05);
  expect(carClearOfBox(square.car.position, target)).toBe(true);
  expect(square.car.position.z).toBeLessThan(target.centerZ - target.halfDepth);

  // Oblique hit twists the heading and bleeds most of the speed.
  const obliqueYaw = 0.3;
  await teleport(page, startX - 0.6, startZ + 0.3, { yaw: obliqueYaw, speed: 16, nitro: 1 });
  await page.waitForTimeout(1600);
  const oblique = await getState(page);
  expect(oblique.car.collisions).toBeGreaterThanOrEqual(1);
  const yawKick = wrapAngle(oblique.car.yaw - obliqueYaw);
  expect(Math.abs(yawKick)).toBeGreaterThan(0.02);
  expect(Math.abs(yawKick)).toBeLessThan(0.35);
  expect(Math.abs(oblique.car.speed)).toBeLessThan(4.5);

  // The low pavement boundary keeps the car on the paved network inside the city limits.
  const bounds = (await getState(page)).world.bounds;
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI, speed: 25, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(1400);
  await page.keyboard.up('w');
  const edge = await getState(page);
  expect(['road', 'pavement']).toContain(edge.car.surface);
  expect(edge.car.position.z).toBeGreaterThan(STREET_Z - 5.0);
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
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 10, nitro: 0.6 });
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  await page.keyboard.up('w');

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

  // N toggles audio mute (M is reserved for the full-map modal).
  await page.keyboard.press('n');
  await expect.poll(async () => (await getState(page)).audioMuted).toBe(true);
  await page.keyboard.press('n');
  await expect.poll(async () => (await getState(page)).audioMuted).toBe(false);

  // M opens a borderless full-map modal and pauses the simulation; M/Escape closes it.
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(true);
  const mapModal = page.locator('[data-map-modal]');
  await expect(mapModal).toBeVisible();
  const mapCanvas = mapModal.locator('canvas');
  const modalStyle = await mapCanvas.evaluate((el) => {
    const s = getComputedStyle(el);
    const m = getComputedStyle(el.parentElement as HTMLElement);
    return { border: s.borderTopWidth, radius: s.borderTopLeftRadius, shadow: s.boxShadow, modalBorder: m.borderTopWidth };
  });
  expect(parseFloat(modalStyle.border)).toBe(0);
  expect(parseFloat(modalStyle.radius)).toBe(0);
  expect(modalStyle.shadow).toBe('none');
  expect(parseFloat(modalStyle.modalBorder)).toBe(0);
  const mapBox = await mapCanvas.boundingBox();
  const mapPixels = await mapCanvas.evaluate((el: HTMLCanvasElement) => ({
    width: el.width,
    height: el.height,
  }));
  const viewport = page.viewportSize()!;
  expect(mapBox!.width / mapBox!.height).toBeCloseTo(mapPixels.width / mapPixels.height, 3);
  expect(mapBox!.width).toBeLessThanOrEqual(viewport.width * 0.96 + 1);
  expect(mapBox!.height).toBeLessThanOrEqual(viewport.height * 0.96 + 1);
  expect(mapBox!.height).toBeGreaterThan(viewport.height * 0.96 - 2);
  expect(mapBox!.width).toBeGreaterThan(600);
  const frozenA = await getState(page);
  await page.waitForTimeout(300);
  const frozenB = await getState(page);
  expect(frozenB.car.position.x).toBeCloseTo(frozenA.car.position.x, 4);
  await page.screenshot({ path: 'screenshots/41-full-map.png' });
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(false);
  await expect(mapModal).toBeHidden();
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(false);
  await expect(mapModal).toBeHidden();

  expect(messages).toEqual([]);
});

test('chase camera is steady, follows, orbits, looks back, zooms, recentres, and avoids houses', async ({ page }) => {
  const messages = await openGame(page);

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

  // Follow through a left turn (northwards, -Z) on the straight test street.
  await teleport(page, STREET_X0 + 10, STREET_Z, { yaw: Math.PI / 2, speed: 12, nitro: 1 });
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

  await teleport(page, STREET_X0 + 40, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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
  await teleport(page, STREET_X0 + 40, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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

  // Obstruction: pick a traced building and park just north of it with the boom aimed into it.
  const colliders = await getColliders(page);
  const houses = colliders
    .filter(
      (box) =>
        box.id.startsWith('grid-b-') &&
        box.rotation === 0 &&
        box.halfWidth > 5 &&
        box.halfDepth > 5,
    )
    .sort(
      (a, b) =>
        Math.hypot(a.centerX - (STREET_X0 + 10), a.centerZ - STREET_Z) -
        Math.hypot(b.centerX - (STREET_X0 + 10), b.centerZ - STREET_Z),
    );
  const house = houses.find((box) => {
    const northFace = box.centerZ - box.halfDepth;
    return !colliders.some(
      (other) =>
        other.id !== box.id &&
        !isPropCollider(other.id) &&
        Math.abs(other.centerX - box.centerX) < box.halfWidth + 2 &&
        other.centerZ + other.halfDepth > northFace - 9 &&
        other.centerZ - other.halfDepth < northFace + 0.1,
    );
  })!;
  expect(house).toBeTruthy();
  const houseNorthFace = house.centerZ - house.halfDepth;
  await teleport(page, house.centerX, houseNorthFace - 4.0, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  await setCamera(page, Math.PI / 2, 0.22, 8.8);
  await page.waitForTimeout(350);
  const obstructed = await getState(page);
  const cameraLocal = toLocal(house, obstructed.camera.position);
  expect(obstructed.camera.desiredDistance).toBeCloseTo(8.8, 1);
  expect(obstructed.camera.distance).toBeLessThan(7);
  expect(obstructed.camera.distance).toBeGreaterThan(1);
  expect(
    Math.abs(cameraLocal.x) > house.halfWidth + 0.001 ||
      Math.abs(cameraLocal.z) > house.halfDepth + 0.001,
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
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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
  await teleport(page, STREET_X0 + 20, STREET_Z, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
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
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 8, nitro: 1 });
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
  expect(wide.renderer.calls).toBeGreaterThan(40);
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

test('traced street map, roundabout and named landmarks are drivable and detailed', async ({ page }) => {
  const messages = await openGame(page);

  // Main arterial from spawn at the gateway.
  await teleport(page, -330 * LAYOUT_SCALE, -381.6 * LAYOUT_SCALE, { yaw: Math.PI / 2, speed: 12, nitro: 1 });
  await setCamera(page, 0, 0.2, 10);
  await page.waitForTimeout(350);
  let state = await getState(page);
  expect(state.car.surface).toBe('road');
  expect(state.car.position.y).toBeCloseTo(state.world.roadY, 3);
  await page.screenshot({ path: 'screenshots/16-arterial-street.png' });

  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await page.keyboard.up('w');
  const moved = await getState(page);
  expect(moved.car.surface).toBe('road');
  expect(moved.car.position.x).toBeGreaterThan(state.car.position.x + 5);

  // Roundabout at the south-west junction: ring is asphalt, island is paved.
  await teleport(page, ROUNDABOUT.x, ROUNDABOUT.z - ROUNDABOUT.radius, { yaw: Math.PI / 2, speed: 0 });
  state = await getState(page);
  expect(state.car.surface).toBe('road');
  await setCamera(page, 0, 0.34, 13);
  await page.waitForTimeout(350);
  await page.screenshot({ path: 'screenshots/17-roundabout.png' });
  // Roundabout island pavement classification is covered by the unit test; the shrunken
  // roundabout is smaller than the car, so E2E checks the drivable ring road instead.
  await expect(page.locator('[data-surface]')).toHaveText('ROAD');

  // Singh Park: lawn, park sign and walkers facing the road.
  await teleport(page, -54.4 * LAYOUT_SCALE, mapZ(573), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.32, 12);
  await page.waitForTimeout(450);
  state = await getState(page);
  expect(state.car.surface).toBe('road');
  await page.screenshot({ path: 'screenshots/18-singh-park.png' });

  // Named traced landmarks and buildings are solid obstacles.
  const colliders = await getColliders(page);
  const ids = colliders.map((box) => box.id);
  for (const prefix of [
    'grid-b-',
    'landmark-nhai-',
    'landmark-saumya-',
    'landmark-solarova-',
    'landmark-henry-',
    'landmark-hp-academy-',
    'park-sign-atharav-',
    'park-sign-singh-',
    'roundabout-planter-',
    'roundabout-pole-',
    'gateway-post-',
    'welcome-board-',
  ]) {
    expect(ids.some((id: string) => id.startsWith(prefix)), `missing collider ${prefix}`).toBe(true);
  }

  expect(messages).toEqual([]);
});

test('lamp posts break when the car touches them', async ({ page }) => {
  const messages = await openGame(page);
  const before = await getState(page);
  const colliders = await getColliders(page);
  const lamps = colliders.filter((box) => box.id.startsWith('lamp-'));
  expect(lamps.length).toBeGreaterThanOrEqual(100);
  expect(lamps.length).toBeLessThanOrEqual(130);

  const nearestRoad = (x: number, z: number) => {
    let best = Infinity;
    let road: (typeof ROADS)[number] | null = null;
    for (const candidate of ROADS) {
      const d = distanceToSegment(x, z, candidate.ax, candidate.az, candidate.bx, candidate.bz).distance;
      if (d < best) {
        best = d;
        road = candidate;
      }
    }
    return road!;
  };

  // Find a lamp with a clear approach along its own road/pavement.
  let lamp: any = null;
  let dirX = 1;
  let dirZ = 0;
  for (const candidate of lamps) {
    if (candidate.centerX < CITY_BOUNDS.minX + 20 || candidate.centerX > CITY_BOUNDS.maxX - 20) continue;
    if (candidate.centerZ < CITY_BOUNDS.minZ + 10 || candidate.centerZ > CITY_BOUNDS.maxZ - 10) continue;
    const road = nearestRoad(candidate.centerX, candidate.centerZ);
    const length = Math.hypot(road.bx - road.ax, road.bz - road.az);
    if (length < 40) continue;
    const tx = (road.bx - road.ax) / length;
    const tz = (road.bz - road.az) / length;
    const clear = !colliders.some((box) => {
      if (box.id === candidate.id) return false;
      const dx = box.centerX - candidate.centerX;
      const dz = box.centerZ - candidate.centerZ;
      const along = dx * tx + dz * tz;
      const across = -dx * tz + dz * tx;
      if (along < -11 || along > 5 || Math.abs(across) > 2.4) return false;
      if (isPropCollider(box.id)) {
        if (box.id.startsWith('lamp-') && Math.abs(along) < 0.5 && Math.abs(across) < 0.5) return false;
        return true;
      }
      return true;
    });
    if (clear) {
      lamp = candidate;
      dirX = tx;
      dirZ = tz;
      break;
    }
  }
  expect(lamp).toBeTruthy();
  const lampYaw = Math.atan2(dirX, dirZ);

  await teleport(page, lamp.centerX - dirX * 9, lamp.centerZ - dirZ * 9, { yaw: lampYaw, speed: 11 });
  await expect
    .poll(async () => (await getState(page)).world.brokenLamps, { timeout: 4000 })
    .toBe(1);
  const broken = await getState(page);
  expect(broken.world.vehicleColliderCount).toBe(before.world.vehicleColliderCount - 1);
  expect(broken.car.collisions).toBeGreaterThanOrEqual(1);
  const remaining = await getColliders(page);
  expect(remaining.some((box: any) => box.id === lamp.id)).toBe(false);

  // The fallen lamp no longer blocks the car: drive through its old spot.
  await page.waitForTimeout(500);
  await teleport(page, lamp.centerX - dirX * 6, lamp.centerZ - dirZ * 6, { yaw: lampYaw, speed: 8 });
  await page.waitForTimeout(1600);
  const passed = await getState(page);
  const progressed = (passed.car.position.x - lamp.centerX) * dirX + (passed.car.position.z - lamp.centerZ) * dirZ;
  expect(progressed).toBeGreaterThan(1);
  expect(passed.world.brokenLamps).toBe(1);

  await page.evaluate(
    (args) => {
      const game = (window as any).__game;
      game.teleportCar(args.x - args.dx * 8, args.z - args.dz * 8, { yaw: args.yaw, speed: 0 });
      game.setCamera(0, 0.42, 7);
    },
    { x: lamp.centerX, z: lamp.centerZ, dx: dirX, dz: dirZ, yaw: lampYaw },
  );
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'screenshots/19-lamp-broken.png' });

  expect(messages).toEqual([]);
});

test('car impacts throw pedestrians away from the road', async ({ page }) => {
  const messages = await openGame(page);
  const npcs = await page.evaluate(() => (window as any).__game.getNpcs());
  expect(npcs.length).toBeGreaterThan(180);

  // Pick a walker on the colony-h835 pavement with a prop-free approach along the kerb.
  const colliders = await getColliders(page);
  let targetIndex = -1;
  let targetRoad: (typeof ROADS)[number] | null = null;
  let targetAlong = 0;
  let targetApproach = 6;
  let targetInset = 0.1;
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    if (Math.abs(npc.z - STREET_Z) > 8 || npc.x < mapX(1200) || npc.x > mapX(2300)) continue;
    let best = Infinity;
    let road: (typeof ROADS)[number] | null = null;
    let t = 0;
    for (const candidate of ROADS) {
      const d = distanceToSegment(npc.x, npc.z, candidate.ax, candidate.az, candidate.bx, candidate.bz);
      if (d.distance < best) {
        best = d.distance;
        road = candidate;
        t = d.t;
      }
    }
    if (!road || !road.id.startsWith('colony-h835')) continue;
    const length = Math.hypot(road.bx - road.ax, road.bz - road.az);
    if (length < 100 * LAYOUT_SCALE || t < 0.15 || t > 0.85) continue;
    const dirX = (road.bx - road.ax) / length;
    const dirZ = (road.bz - road.az) / length;
    const rightX = -dirZ;
    const rightZ = dirX;
    const centerX = road.ax + dirX * (t * length);
    const centerZ = road.az + dirZ * (t * length);
    const lateral = (npc.x - centerX) * rightX + (npc.z - centerZ) * rightZ;
    // Swept car path from 6 m behind the walker to 1 m past it.
    const sweepAlong = -targetApproach / 2 + 0.5;
    const sweepHalfAlong = targetApproach / 2 + 0.5;
    const clearLateral = [0.1, 0.3, 0.45, 0.5, 0.55].find((inset) => {
      const testLateral = Math.sign(lateral) * (road.halfWidth - inset);
      if (Math.abs(lateral - testLateral) > CAR_HALF_WIDTH + 0.345) return false;
      return !colliders.some((col: any) => {
      const ux = col.cosRotation;
      const uz = -col.sinRotation;
      const vx = col.sinRotation;
      const vz = col.cosRotation;
      const dx = col.centerX - (centerX + dirX * sweepAlong + rightX * testLateral);
      const dz = col.centerZ - (centerZ + dirZ * sweepAlong + rightZ * testLateral);
      const axes: Array<[number, number]> = [
        [dirX, dirZ],
        [rightX, rightZ],
        [ux, uz],
        [vx, vz],
      ];
      for (const [ax, az] of axes) {
        const dist = Math.abs(dx * ax + dz * az);
        const rCar =
          sweepHalfAlong * Math.abs(dirX * ax + dirZ * az) +
          (CAR_HALF_WIDTH + 0.02) * Math.abs(rightX * ax + rightZ * az);
        const rBox =
          col.halfWidth * Math.abs(ux * ax + uz * az) +
          col.halfDepth * Math.abs(vx * ax + vz * az);
        if (dist >= rCar + rBox) return false;
      }
      return true;
      });
    });
    if (clearLateral === undefined) continue;
    targetInset = clearLateral;
    targetIndex = i;
    targetRoad = road;
    targetAlong = t * length;
    break;
  }
  expect(targetIndex).toBeGreaterThanOrEqual(0);
  expect(targetRoad).toBeTruthy();
  const road = targetRoad!;
  const length = Math.hypot(road.bx - road.ax, road.bz - road.az);
  const dirX = (road.bx - road.ax) / length;
  const dirZ = (road.bz - road.az) / length;
  const rightX = -dirZ;
  const rightZ = dirX;
  const centerX = road.ax + dirX * targetAlong;
  const centerZ = road.az + dirZ * targetAlong;
  const client = npcs[targetIndex];
  const lateral = (client.x - centerX) * rightX + (client.z - centerZ) * rightZ;
  const carLateral = Math.sign(lateral) * (road.halfWidth - targetInset);
  const startX = centerX - dirX * targetApproach + rightX * carLateral;
  const startZ = centerZ - dirZ * targetApproach + rightZ * carLateral;
  const carYaw = Math.atan2(dirX, dirZ);
  const before = await getState(page);

  await teleport(page, startX, startZ, { yaw: carYaw, speed: 24, nitro: 1 });
  await page.keyboard.down('w');
  await expect
    .poll(async () => (await getState(page)).world.npcHits, { timeout: 5000 })
    .toBeGreaterThanOrEqual(1);
  await page.keyboard.up('w');
  await page.waitForTimeout(180);
  const hitNpcs = await page.evaluate(() => (window as any).__game.getNpcs());
  expect(hitNpcs[targetIndex].knocked).toBe(true);
  const thrownDistance = Math.hypot(
    hitNpcs[targetIndex].x - client.x,
    hitNpcs[targetIndex].z - client.z,
  );
  expect(thrownDistance).toBeGreaterThan(3);
  expect((await getState(page)).world.npcHits).toBeGreaterThanOrEqual(1);
  expect(before.world.npcHits).toBe(0);

  await page.waitForTimeout(700);
  const after = await page.evaluate(() => (window as any).__game.getNpcs());
  const settledDistance = Math.hypot(
    after[targetIndex].x - hitNpcs[targetIndex].x,
    after[targetIndex].z - hitNpcs[targetIndex].z,
  );
  expect(settledDistance).toBeGreaterThan(0.5);
  expect(after[targetIndex].knocked).toBe(true);
  expect(after[targetIndex].knockAngle).toBeLessThanOrEqual(Math.PI / 2 + 0.001);
  await page.waitForTimeout(500);
  const settled = await page.evaluate(() => (window as any).__game.getNpcs());
  expect(settled[targetIndex].knockAngle).toBeCloseTo(after[targetIndex].knockAngle, 2);

  expect(messages).toEqual([]);
});

test('traced city: ten fenced parks, NPC crowd, plants, landmarks, local minimap and full-map modal', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);

  expect(state.world.bounds).toEqual(CITY_BOUNDS);
  expect(state.world.treeCount).toBeGreaterThanOrEqual(850);
  expect(state.world.bushCount).toBeGreaterThanOrEqual(380);
  expect(state.world.flowerCount).toBeGreaterThanOrEqual(280);
  expect(state.world.lampCount).toBeGreaterThanOrEqual(100);
  expect(state.world.lampCount).toBeLessThanOrEqual(130);
  expect(Object.values(state.world.treeSpecies).filter((n: any) => n > 0).length).toBe(5);

  expect(state.world.npcCount).toBeGreaterThanOrEqual(180);
  expect(state.world.npcTypes).toBe(8);
  expect(state.world.clothingPaletteSize).toBe(512);
  expect(state.world.uniqueClothingColors).toBeGreaterThanOrEqual(120);

  const colliders = await getColliders(page);
  const ids = colliders.map((box: any) => box.id);
  for (const prefix of [
    'landmark-nhai-',
    'landmark-saumya-',
    'landmark-solarova-',
    'landmark-henry-',
    'landmark-hp-academy-',
    'roundabout-planter-',
    'gateway-post-',
    'welcome-board-',
    'parked-car-',
    'bench-',
    'postbox-',
    'bus-shelter-',
    'grid-b-',
    'grid-sw-',
    'lake-bank-',
    'landmark-bharat-mata-',
    'landmark-7taxi-',
    'landmark-sahara-sunset-sign-',
    'park-fence-',
  ]) {
    expect(ids.some((id: string) => id.startsWith(prefix)), `missing collider ${prefix}`).toBe(true);
  }
  expect(ids.some((id: string) => id.startsWith('landmark-lake-view-studio-'))).toBe(false);
  const medianTrees = colliders.filter(
    (box: any) =>
      box.id.includes('-tree-') &&
      SAHARA_CLUB_MEDIAN.some(([mx, mz]) => Math.hypot(box.centerX - mx, box.centerZ - mz) < 8),
  );
  expect(medianTrees.length).toBeGreaterThanOrEqual(3);
  expect(ids.some((id: string) => id.startsWith('park-sign-sahara-'))).toBe(false);
  for (const park of PARKS) {
    expect(
      ids.some((id: string) => id.startsWith(`park-sign-${park.id}-`)),
      `missing park sign for ${park.id}`,
    ).toBe(true);
    expect(
      ids.some((id: string) => id.startsWith(`park-fence-${park.id}-`)),
      `missing park boundary for ${park.id}`,
    ).toBe(true);
  }

  const complex = colliders.find((box: any) => box.id.startsWith('landmark-7taxi-'));
  expect(complex).toBeTruthy();
  expect(complex.maxY - complex.minY).toBeGreaterThan(20);

  // Every building to the right of the vertical road beside Malhar Park is 5 storeys.
  const rightZone = colliders.filter(
    (box: any) => box.id.startsWith('grid-b-') && box.centerX > mapX(1846),
  );
  expect(rightZone.length).toBeGreaterThan(50);
  for (const box of rightZone) {
    expect(box.maxY - box.minY, `right-zone building ${box.id} height`).toBeGreaterThan(18);
  }
  const leftZone = colliders.filter(
    (box: any) => box.id.startsWith('grid-b-') && box.centerX < mapX(1846),
  );
  expect(leftZone.length).toBeGreaterThan(50);
  for (const box of leftZone) {
    expect(box.maxY - box.minY, `house ${box.id} storey height`).toBeLessThan(13);
  }

  // Every numbered/Yaman cluster has a roadside banner and packed one-storey houses.
  for (const cluster of CLUSTERS) {
    expect(
      ids.some((id: string) => id.startsWith(`cluster-banner-${cluster.id}-`)),
      `missing banner for ${cluster.id}`,
    ).toBe(true);
  }
  const clusterHouses = colliders.filter((box: any) => box.id.startsWith('cluster-house-'));
  expect(clusterHouses.length).toBeGreaterThanOrEqual(300);
  const templateHouse = clusterHouses[0];
  const cluster8Houses = clusterHouses.filter((box: any) =>
    box.id.startsWith('cluster-house-cluster-8-'),
  );
  expect(cluster8Houses.length).toBeGreaterThan(25);
  for (const box of clusterHouses) {
    expect(box.maxY - box.minY, `cluster house ${box.id} height`).toBeLessThan(8);
    expect(box.halfWidth, `cluster house ${box.id} width`).toBeCloseTo(templateHouse.halfWidth, 4);
    expect(box.halfDepth, `cluster house ${box.id} depth`).toBeCloseTo(templateHouse.halfDepth, 4);
    expect(box.maxY - box.minY, `cluster house ${box.id} uniform height`).toBeCloseTo(
      templateHouse.maxY - templateHouse.minY,
      4,
    );
    // Front (+Z) and gate of every cluster house face a road centred directly ahead (10–15 m).
    const fx = Math.sin(box.rotation);
    const fz = Math.cos(box.rotation);
    let frontRoadLateral = Infinity;
    for (const road of ROADS) {
      const hit = distanceToSegment(box.centerX, box.centerZ, road.ax, road.az, road.bx, road.bz);
      const px = road.ax + (road.bx - road.ax) * hit.t;
      const pz = road.az + (road.bz - road.az) * hit.t;
      const dx = px - box.centerX;
      const dz = pz - box.centerZ;
      const forward = dx * fx + dz * fz;
      if (forward > 10 && forward < 15) {
        frontRoadLateral = Math.min(frontRoadLateral, Math.abs(dx * fz - dz * fx));
      }
    }
    expect(frontRoadLateral, `${box.id} faces frontage road`).toBeLessThan(0.35);
  }
  // Cluster 8 rows stay square to its streets (no angled kink-connector houses).
  for (const box of cluster8Houses) {
    expect(Math.abs(Math.sin(box.rotation * 2)), `${box.id} cluster 8 alignment`).toBeLessThan(0.25);
  }
  // Houses on the east-spine strip face east toward that road.
  const rowScale = LAYOUT_SCALE / 0.6;
  const eastSpineRow = clusterHouses.filter(
    (box: any) =>
      box.centerX > 130 * rowScale && box.centerX < 155 * rowScale && Math.sin(box.rotation) > 0.9,
  );
  expect(eastSpineRow.length).toBeGreaterThanOrEqual(20);

  const minimapCheck = async (
    readPixels: boolean,
  ): Promise<{ data: string; colored: number; alpha: number; width: number; height: number }> =>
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
      return { data, colored, alpha, width: canvas.width, height: canvas.height };
    }, readPixels);
  const mapAtSpawn = await minimapCheck(true);
  expect(mapAtSpawn.alpha).toBeGreaterThan(400);
  expect(mapAtSpawn.colored).toBeGreaterThan(80);
  expect(mapAtSpawn.width / mapAtSpawn.height).toBeCloseTo(512 / 298, 2);
  // The local minimap rotates with the car heading (same position, different yaw).
  await teleport(page, state.world.spawn.x, state.world.spawn.z, { yaw: 0, speed: 0 });
  await page.waitForTimeout(160);
  const mapAtEast = await minimapCheck(false);
  expect(mapAtEast.data).not.toBe(mapAtSpawn.data);

  // Representative traced streets and park lawns classify correctly.
  for (const roadId of [
    'top-arterial-4',
    'west-spine-upper-1',
    'singh-left-2',
    'singh-top-0',
    'durga-top-0',
    'bahubali-left-0',
    'cluster5-right-0',
    'main-upper-7',
    'main-lower-7',
    'colony-h835-1',
    'colony-h707-0',
    'vrinda-top-0',
    'colony-h1183-0',
  ]) {
    const road = ROADS.find((r) => r.id === roadId)!;
    expect(road, `missing road ${roadId}`).toBeTruthy();
    await teleport(page, (road.ax + road.bx) / 2, (road.az + road.bz) / 2, { yaw: 0, speed: 0 });
    const probe = await getState(page);
    expect(probe.car.surface, `expected road on ${roadId}`).toBe('road');
  }
  await teleport(page, STREET_X0 + 30, STREET_Z, { yaw: Math.PI / 2, speed: 0 });
  const mapAtStreet = await minimapCheck(false);
  expect(mapAtStreet.data).not.toBe(mapAtSpawn.data);
  // The HUD minimap is zoomed to the area around the car, while M opens the whole city map.
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(true);
  const fullMapCheck = await page.evaluate(() => {
    const c = document.querySelector('[data-fullmap]') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let lake = 0;
    for (let i = 0; i < d.length; i += 4 * 997) {
      if (d[i]! < 180 && d[i + 1]! > 190 && d[i + 2]! > 210) lake += 1;
    }
    return { w: c.width, h: c.height, lake };
  });
  expect(fullMapCheck.w).toBeGreaterThan(1000);
  expect(fullMapCheck.lake).toBeGreaterThan(40);
  await page.keyboard.press('m');
  await expect.poll(async () => (await getState(page)).mapOpen).toBe(false);

  // Named parks are grass with trees and signs.
  for (const park of PARKS) {
    await teleport(page, park.cx, park.cz, { yaw: 0, speed: 0 });
    const probe = await getState(page);
    expect(probe.car.surface, `expected grass in ${park.id}`).toBe('grass');
    expect(probe.car.position.y).toBeCloseTo(probe.world.roadY - 0.13, 2);
  }

  // Colony street drive.
  await teleport(page, STREET_X0, STREET_Z, { yaw: Math.PI / 2, speed: 12, nitro: 1 });
  await setCamera(page, 0, 0.22, 11);
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  const streetDrive = await getState(page);
  expect(streetDrive.car.surface).toBe('road');
  expect(streetDrive.car.position.x).toBeGreaterThan(STREET_X0 + 6);
  await page.screenshot({ path: 'screenshots/20-colony-street.png' });

  // Park crowd view.
  await teleport(page, -54.4 * LAYOUT_SCALE, mapZ(573), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.4, 13);
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'screenshots/21-singh-park-crowd.png' });

  // NHAI office landmark at the top of the map.
  const nhai = LANDMARKS.find((l) => l.id === 'landmark-nhai')!;
  await teleport(page, nhai.x, nhai.z + nhai.depth / 2 + 15 * LAYOUT_SCALE, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.24, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/22-nhai-office.png' });

  // Cluster 4 Park from its southern street.
  await teleport(page, 128.7 * LAYOUT_SCALE, mapZ(583), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.32, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/23-cluster4-park.png' });

  // HP Children's Academy in the south-east.
  await teleport(page, 407.8 * LAYOUT_SCALE, 362 * LAYOUT_SCALE, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.24, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/24-hp-childrens-academy.png' });

  // Saumya's Sugarplum bakery.
  const bakery = LANDMARKS.find((l) => l.id === 'landmark-saumya')!;
  await teleport(page, bakery.x, bakery.z - 11 * LAYOUT_SCALE, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.22, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/25-bakery.png' });

  // Henry Harvin in Gorakhpur.
  const henry = LANDMARKS.find((l) => l.id === 'landmark-henry')!;
  await teleport(page, henry.x, henry.z - 12 * LAYOUT_SCALE, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.22, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/26-henry-harvin.png' });

  // Solarova Energy on the west side.
  const solarova = LANDMARKS.find((l) => l.id === 'landmark-solarova')!;
  await teleport(page, solarova.x, solarova.z + 20 * LAYOUT_SCALE, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.24, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/27-solarova.png' });

  // Durga Park lawn and sign.
  await teleport(page, -258.6 * LAYOUT_SCALE, mapZ(1112), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.3, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/28-durga-park.png' });

  expect(messages).toEqual([]);
});

test('parks, roundabout, traced colony streets and landmarks are built and drivable', async ({ page }) => {
  const messages = await openGame(page);
  const state = await getState(page);
  expect(state.world.bounds).toEqual(CITY_BOUNDS);
  const colliders = await getColliders(page);
  const ids = colliders.map((box: any) => box.id);
  for (const prefix of [
    'landmark-nhai-',
    'landmark-saumya-',
    'landmark-solarova-',
    'landmark-henry-',
    'landmark-hp-academy-',
    'roundabout-planter-west-roundabout-',
    'park-sign-atharav-',
    'park-sign-durga-',
    'park-sign-bahubali-',
    'park-sign-cluster4-',
    'park-sign-cluster5-',
    'park-sign-malhar-',
    'park-sign-janta-',
    'park-sign-singh-',
    'park-sign-lalji-',
    'park-sign-vrindavani-',
  ]) {
    expect(ids.some((id: string) => id.startsWith(prefix)), `missing collider ${prefix}`).toBe(true);
  }

  // Every road segment midpoint is asphalt (sampled across the network).
  for (const road of ROADS) {
    const mx = (road.ax + road.bx) / 2;
    const mz = (road.az + road.bz) / 2;
    const probe = await page.evaluate(
      ([x, z]) => {
        const game = (window as any).__game;
        game.teleportCar(x, z, { yaw: 0, speed: 0 });
        return game.getState().car.surface;
      },
      [mx, mz],
    );
    expect(probe, `expected road on ${road.id}`).toBe('road');
  }

  // Roundabout drive around the ring.
  await teleport(page, ROUNDABOUT.x, ROUNDABOUT.z - ROUNDABOUT.radius, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0.5, 0.34, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/29-roundabout.png' });
  await teleport(page, ROUNDABOUT.x, ROUNDABOUT.z - ROUNDABOUT.radius, { yaw: Math.PI / 2, speed: 10, nitro: 1 });
  await page.keyboard.down('w');
  await page.waitForTimeout(320);
  await page.keyboard.up('w');
  const ringDrive = await getState(page);
  expect(ringDrive.car.surface).toBe('road');
  expect(ringDrive.car.position.x).toBeGreaterThan(ROUNDABOUT.x + 2);
  expect(ringDrive.car.collisions).toBe(0);

  // Traced residential colony streets with shops and houses.
  await teleport(page, STREET_X0 + 20, STREET_Z, { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/30-colony-street.png' });

  // Singh Park and Atharav Park.
  await teleport(page, -54.4 * LAYOUT_SCALE, mapZ(573), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.34, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/31-singh-park.png' });
  await teleport(page, -463.7 * LAYOUT_SCALE, mapZ(568), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.34, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/32-atharav-park.png' });

  // Colony loop, park and market views.
  await teleport(page, mapX(1500), mapZ(1303), { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.24, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/33-main-boulevard.png' });
  await teleport(page, mapX(1980), mapZ(1183), { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.24, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/34-colony-road.png' });
  // HP Children's Academy sits beyond the pavement boundary; the car stops on the road corridor.
  const academyRoad = ROADS.find((r) => r.id === 'main-lower-7')!;
  const academyX = (academyRoad.ax + academyRoad.bx) / 2;
  const academyZ = (academyRoad.az + academyRoad.bz) / 2;
  await teleport(page, academyX, academyZ, { yaw: 0, speed: 12, nitro: 1 });
  await page.waitForTimeout(1500);
  const hitSchool = await getState(page);
  expect(['road', 'pavement']).toContain(hitSchool.car.surface);
  expect(hitSchool.car.position.z).toBeLessThan(375 * LAYOUT_SCALE);
  expect(hitSchool.car.position.z).toBeLessThan(LANDMARKS.find((l) => l.id === 'landmark-hp-academy')!.z - 10 * LAYOUT_SCALE);

  // Ramgarh Taal Road beside Riny Lake is raised on a causeway and keeps the car on it.
  const lakeRoad = ROADS.find((r) => r.id === 'sw-north-coast-2')!;
  const lakeX = (lakeRoad.ax + lakeRoad.bx) / 2;
  const lakeZ = (lakeRoad.az + lakeRoad.bz) / 2;
  await teleport(page, lakeX, lakeZ, { yaw: Math.PI / 2, speed: 0, nitro: 1 });
  const onCauseway = await getState(page);
  expect(onCauseway.car.surface).toBe('road');
  expect(onCauseway.car.position.y).toBeGreaterThan(onCauseway.world.roadY + 2.0);
  await page.keyboard.down('d');
  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await page.keyboard.up('w');
  await page.keyboard.up('d');
  const causewayEdge = await getState(page);
  expect(causewayEdge.car.surface).not.toBe('grass');
  expect(causewayEdge.car.position.x).toBeGreaterThan(lakeShoreXAt(causewayEdge.car.position.z) + 5);
  await teleport(page, lakeX, lakeZ, { yaw: 0, speed: 0, nitro: 1 });
  await setCamera(page, 1.05, 0.26, 14);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/35-riny-lake.png' });

  // South-west extension around the roundabout: Sahara Estate roads, temple, 7Taxi and sunset point.
  await teleport(page, ROUNDABOUT.x, ROUNDABOUT.z - 26 * LAYOUT_SCALE, { yaw: 0, speed: 0 });
  await setCamera(page, 0, 0.34, 14);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/36-sw-roundabout.png' });
  const mandir = LANDMARKS.find((l) => l.id === 'landmark-bharat-mata')!;
  await teleport(page, mandir.x, mandir.z + 34 * LAYOUT_SCALE, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.24, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/37-bharat-mata-mandir.png' });
  const taxi = LANDMARKS.find((l) => l.id === 'landmark-7taxi')!;
  await teleport(page, taxi.x, taxi.z + 66 * LAYOUT_SCALE, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.26, 14);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/38-7taxi.png' });
  const sunset = LANDMARKS.find((l) => l.id === 'landmark-sahara-sunset')!;
  await teleport(page, sunset.x, sunset.z + 17 * LAYOUT_SCALE, { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.26, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/39-sahara-sunset.png' });
  await teleport(page, -54.4 * LAYOUT_SCALE, mapZ(573), { yaw: Math.PI, speed: 0 });
  await setCamera(page, 0, 0.32, 12);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/40-park-boundary.png' });

  // North-west extension: F.F.P. Play School.
  const ffp = LANDMARKS.find((l) => l.id === 'landmark-ffp-school')!;
  await teleportFacing(page, ffp.x, ffp.z);
  await setCamera(page, 0, 0.26, 14);
  await page.waitForTimeout(450);
  expect((await getState(page)).car.surface).toBe('road');
  await page.screenshot({ path: 'screenshots/42-ffp-play-school.png' });

  // Southern Sahara Estate extension: cricket ground, lake view club & hotel, swimming pool.
  const cricket = LANDMARKS.find((l) => l.id === 'landmark-cricket-ground')!;
  await teleportFacing(page, cricket.x, cricket.z);
  await setCamera(page, 0, 0.3, 14);
  await page.waitForTimeout(450);
  expect((await getState(page)).car.surface).toBe('road');
  await page.screenshot({ path: 'screenshots/44-cricket-ground.png' });
  const club = LANDMARKS.find((l) => l.id === 'landmark-lake-view-club')!;
  await teleportFacing(page, club.x, club.z);
  await setCamera(page, 0, 0.26, 14);
  await page.waitForTimeout(450);
  expect((await getState(page)).car.surface).toBe('road');
  await page.screenshot({ path: 'screenshots/45-lake-view-hotel.png' });
  const pool = LANDMARKS.find((l) => l.id === 'landmark-swimming-pool')!;
  await teleportFacing(page, pool.x, pool.z);
  await setCamera(page, 0, 0.28, 13);
  await page.waitForTimeout(450);
  expect((await getState(page)).car.surface).toBe('road');
  await page.screenshot({ path: 'screenshots/46-swimming-pool.png' });

  // Indian house style in the residential blocks, and 5-storey buildings right of Malhar Park road.
  await teleport(page, mapX(1780), mapZ(835), { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.2, 10);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/47-house-style.png' });
  await teleport(page, mapX(2000), mapZ(954), { yaw: Math.PI / 2, speed: 0 });
  await setCamera(page, 0, 0.26, 13);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/48-right-five-storeys.png' });

  const cluster3 = CLUSTERS.find((c) => c.id === 'cluster-3')!;
  let clusterRoad = ROADS[0]!;
  let clusterRoadDistance = Infinity;
  for (const road of ROADS) {
    const d = distanceToSegment(
      cluster3.bannerX,
      cluster3.bannerZ,
      road.ax,
      road.az,
      road.bx,
      road.bz,
    ).distance;
    if (d < clusterRoadDistance) {
      clusterRoad = road;
      clusterRoadDistance = d;
    }
  }
  const clusterRoadLength = Math.hypot(
    clusterRoad.bx - clusterRoad.ax,
    clusterRoad.bz - clusterRoad.az,
  );
  const clusterDirX = (clusterRoad.bx - clusterRoad.ax) / clusterRoadLength;
  const clusterDirZ = (clusterRoad.bz - clusterRoad.az) / clusterRoadLength;
  const clusterMidX = (clusterRoad.ax + clusterRoad.bx) / 2;
  const clusterMidZ = (clusterRoad.az + clusterRoad.bz) / 2;
  await teleport(page, clusterMidX - clusterDirX * 12, clusterMidZ - clusterDirZ * 12, {
    yaw: Math.atan2(clusterDirX, clusterDirZ),
    speed: 0,
  });
  await setCamera(page, 0, 0.24, 14);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/49-cluster-banner.png' });

  const clusterHouse = colliders.find(
    (box: any) => box.id.startsWith('cluster-house-cluster-3') && Math.abs(box.rotation) > 0.01,
  );
  expect(clusterHouse).toBeTruthy();
  const frontX = Math.sin(clusterHouse.rotation);
  const frontZ = Math.cos(clusterHouse.rotation);
  await teleport(
    page,
    clusterHouse.centerX + frontX * 11.9,
    clusterHouse.centerZ + frontZ * 11.9,
    { yaw: clusterHouse.rotation + Math.PI, speed: 0 },
  );
  await setCamera(page, 0, 0.3, 10);
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'screenshots/50-cluster-house-front.png' });

  expect(messages).toEqual([]);
});

test('the ?quality=low preset starts with capped pixel ratio and low shadow map cost', async ({ page }) => {
  const messages = await openGame(page, '/?quality=low');
  const state = await getState(page);
  expect(state.renderer.quality).toBe('low');
  expect(state.renderer.pixelRatio).toBeLessThanOrEqual(1);
  expect(state.world.edgeCount).toBeGreaterThan(150);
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
