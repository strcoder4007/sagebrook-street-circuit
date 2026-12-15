import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import {
  createCollisionResponse,
  makeBoxCollider,
  resolveCarCollisions,
  type CarCollisionTuning,
  type CarKinematics,
} from '../../src/physics/carCollision.ts';

const tuning: CarCollisionTuning = {
  restitution: CONFIG.car.collisionRestitution,
  tangentialFriction: CONFIG.car.collisionTangentialFriction,
  frictionMax: CONFIG.car.collisionFrictionMax,
  yawFactor: CONFIG.car.collisionYawFactor,
  maxYawKick: CONFIG.car.collisionMaxYawKick,
  slop: CONFIG.car.collisionSlop,
};

const HALF_WIDTH = CONFIG.car.halfWidth;
const HALF_LENGTH = CONFIG.car.halfLength;

function makeCar(overrides: Partial<CarKinematics> = {}): CarKinematics {
  return { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, ...overrides };
}

test('an overlapping car is pushed out of a static box and registers a hit', () => {
  // Wall spanning x in [-5, 5], z in [4, 5]; car pointing +Z at z = 2 is clear,
  // then shoved into the wall.
  const wall = makeBoxCollider('wall', 0, 4.5, 5, 0.5, 0, 0, 3);
  const car = makeCar({ x: 0, z: 3.0, vx: 0, vz: 6 });
  const out = createCollisionResponse();
  resolveCarCollisions(car, HALF_WIDTH, HALF_LENGTH, [wall], 500, tuning, out);

  assert.equal(out.hit, true);
  assert.ok(out.hits >= 1);
  assert.ok(out.hitIds.includes('wall'));
  assert.ok(out.impactSpeed > 5, `impact speed ${out.impactSpeed}`);
  assert.ok(car.z + HALF_LENGTH <= 4.0 + 1e-3, `car pushed back to z=${car.z}`);
  assert.ok(car.vz < 0, 'normal velocity reflected away from the wall');
  assert.ok(Math.abs(car.vz) < 6 * 0.5, 'restitution absorbs most of the impact');
});

test('a separated car is untouched with no collision response', () => {
  const wall = makeBoxCollider('wall', 0, 10, 5, 0.5, 0, 0, 3);
  const car = makeCar({ x: 0, z: 0, vz: 8 });
  const out = createCollisionResponse();
  resolveCarCollisions(car, HALF_WIDTH, HALF_LENGTH, [wall], 500, tuning, out);
  assert.equal(out.hit, false);
  assert.equal(car.x, 0);
  assert.equal(car.z, 0);
  assert.equal(car.vz, 8);
});

test('an off-centre impact twists the car, and a faster hit twists it more', () => {
  // Rotated wall so the car clips it obliquely rather than square-on.
  const wall = makeBoxCollider('wall', 1.5, 4.2, 4, 0.5, 0.6, 0, 3);
  const slow = makeCar({ x: 0, z: 2.2, vz: 5 });
  const fast = makeCar({ x: 0, z: 2.2, vz: 18 });
  const slowOut = createCollisionResponse();
  const fastOut = createCollisionResponse();
  resolveCarCollisions(slow, HALF_WIDTH, HALF_LENGTH, [wall], 500, tuning, slowOut);
  resolveCarCollisions(fast, HALF_WIDTH, HALF_LENGTH, [wall], 500, tuning, fastOut);

  assert.equal(slowOut.hit, true);
  assert.notEqual(slowOut.yawKick, 0, 'oblique hit should rotate the car');
  assert.ok(Math.abs(fastOut.yawKick) > Math.abs(slowOut.yawKick));
  assert.ok(Math.abs(fastOut.yawKick) <= tuning.maxYawKick + 1e-9);
  assert.equal(slow.yaw, slowOut.yawKick);
});

test('a head-on centred impact does not spin the car', () => {
  const wall = makeBoxCollider('wall', 0, 4.5, 6, 0.5, 0, 0, 3);
  const car = makeCar({ x: 0, z: 2.8, vz: 10 });
  const out = createCollisionResponse();
  resolveCarCollisions(car, HALF_WIDTH, HALF_LENGTH, [wall], 500, tuning, out);
  assert.equal(out.hit, true);
  assert.ok(Math.abs(out.yawKick) < 1e-6, `unexpected spin ${out.yawKick}`);
});

test('the rectangular city limits contain every corner of the car', () => {
  const bounds = { minX: -100, maxX: 100, minZ: -80, maxZ: 80 };
  const car = makeCar({
    x: 102,
    z: 0,
    yaw: 0.4,
    vx: 14,
    vz: 0,
  });
  const out = createCollisionResponse();
  resolveCarCollisions(car, HALF_WIDTH, HALF_LENGTH, [], bounds, tuning, out);

  assert.equal(out.hit, true);
  assert.ok(out.hitIds.includes('map-boundary'));
  assert.ok(car.vx < 0, 'inward velocity after hitting the city limit');
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = car.x + Math.cos(car.yaw) * sx * HALF_WIDTH + Math.sin(car.yaw) * sz * HALF_LENGTH;
      const cz = car.z - Math.sin(car.yaw) * sx * HALF_WIDTH + Math.cos(car.yaw) * sz * HALF_LENGTH;
      assert.ok(cx >= bounds.minX - 0.02 && cx <= bounds.maxX + 0.02, `x corner escaped: ${cx}`);
      assert.ok(cz >= bounds.minZ - 0.02 && cz <= bounds.maxZ + 0.02, `z corner escaped: ${cz}`);
    }
  }

  // South edge as well.
  const southCar = makeCar({ x: 10, z: 82, yaw: 0, vx: 0, vz: 12 });
  const outSouth = createCollisionResponse();
  resolveCarCollisions(southCar, HALF_WIDTH, HALF_LENGTH, [], bounds, tuning, outSouth);
  assert.equal(outSouth.hit, true);
  assert.ok(southCar.vz < 0);
  assert.ok(southCar.z + HALF_LENGTH <= bounds.maxZ + 0.02);
});
