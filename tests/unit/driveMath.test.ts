import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import {
  coastDecelAtSpeed,
  engineAccelAtSpeed,
  maxSteerAtSpeed,
  nitroAccelAtSpeed,
  pedalStep,
  reverseAccelAtSpeed,
} from '../../src/car/driveMath.ts';

test('0-100 km/h with the natural engine curve takes over 10 seconds', () => {
  const target = 100 / 3.6;
  let speed = 0;
  let time = 0;
  const dt = 1 / 600;
  while (speed < target && time < 30) {
    speed += engineAccelAtSpeed(speed) * dt;
    time += dt;
  }
  assert.ok(speed >= target, 'car eventually reaches 100 km/h');
  assert.ok(time > 10, `expected >10 s, got ${time.toFixed(2)} s`);
  assert.ok(time < 13, `expected realistic pickup time, got ${time.toFixed(2)} s`);
  assert.equal(engineAccelAtSpeed(0), CONFIG.car.engineAcceleration);
  assert.ok(engineAccelAtSpeed(CONFIG.car.maxSpeed) < 1e-9);
  assert.ok(engineAccelAtSpeed(35) < engineAccelAtSpeed(10));
});

test('braking at ~0.97 g stops a 100 km/h Hilux in roughly 40 metres', () => {
  const decel = CONFIG.car.brakeDeceleration;
  assert.ok(decel > 8.5 && decel < 11, 'brake deceleration should be around 1 g');
  const v0 = 100 / 3.6;
  const distance = (v0 * v0) / (2 * decel);
  assert.ok(distance > 38 && distance < 44, `expected 100-0 in ~40 m, got ${distance.toFixed(1)} m`);
});

test('pedal travel ramps instead of switching instantly', () => {
  let throttle = 0;
  throttle = pedalStep(throttle, 1, 0.05, CONFIG.car.throttleRiseTime, CONFIG.car.throttleFallTime);
  assert.ok(throttle > 0.15 && throttle < 0.3, 'partial throttle after 50 ms');
  for (let i = 0; i < 5; i++) {
    throttle = pedalStep(throttle, 1, 0.05, CONFIG.car.throttleRiseTime, CONFIG.car.throttleFallTime);
  }
  assert.equal(throttle, 1);
  const released = pedalStep(1, 0, 0.05, CONFIG.car.throttleRiseTime, CONFIG.car.throttleFallTime);
  assert.ok(released > 0.4 && released < 0.75, 'partial release after 50 ms');
  assert.equal(pedalStep(released, 0, 1, CONFIG.car.throttleRiseTime, CONFIG.car.throttleFallTime), 0);
});

test('steering authority at 30 m/s is usable for a 30 m bend', () => {
  const lowSpeed = maxSteerAtSpeed(0);
  const at30 = maxSteerAtSpeed(30);
  const at40 = maxSteerAtSpeed(40);
  assert.equal(lowSpeed, CONFIG.car.maxSteerAngle);
  assert.ok(at30 > at40);
  const degrees = (at30 * 180) / Math.PI;
  assert.ok(degrees > 4, `expected >4° lock at 30 m/s (was 2.7°), got ${degrees.toFixed(2)}°`);
  const yawRate = (30 / CONFIG.car.wheelbase) * Math.tan(at30);
  assert.ok(30 * yawRate > 24, 'at least 24 m/s² cornering authority at 30 m/s');
});

test('nitrous adds thrust beyond the engine ceiling; reverse and coast curves behave', () => {
  assert.ok(nitroAccelAtSpeed(0) > CONFIG.car.engineAcceleration);
  assert.equal(nitroAccelAtSpeed(CONFIG.car.nitroMaxSpeed), 0);
  assert.ok(nitroAccelAtSpeed(40) > 0, 'nitrous still pulls above the natural top speed');
  assert.ok(engineAccelAtSpeed(40) < 1);
  assert.ok(nitroAccelAtSpeed(40) + engineAccelAtSpeed(40) > engineAccelAtSpeed(40) * 2);

  assert.equal(reverseAccelAtSpeed(0), CONFIG.car.reverseAcceleration);
  assert.ok(reverseAccelAtSpeed(CONFIG.car.reverseMaxSpeed) < 1e-9);
  assert.ok(coastDecelAtSpeed(30) > coastDecelAtSpeed(5));
  assert.ok(coastDecelAtSpeed(0) > 0);
});
