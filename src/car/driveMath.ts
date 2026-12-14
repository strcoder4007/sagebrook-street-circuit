import { CONFIG } from '../config.ts';
import { clamp, moveTowards } from '../utils/MathUtils.ts';

/** Pure longitudinal/steering math shared by Car and Node unit tests. */

/** Forward engine acceleration in m/s² at a given forward speed. */
export function engineAccelAtSpeed(
  speed: number,
  acceleration: number = CONFIG.car.engineAcceleration,
  maxSpeed: number = CONFIG.car.maxSpeed,
): number {
  const ratio = clamp(speed / maxSpeed, 0, 1);
  return acceleration * Math.max(0, 1 - ratio * ratio);
}

/** Extra nitrous acceleration in m/s² at a given forward speed. */
export function nitroAccelAtSpeed(
  speed: number,
  acceleration: number = CONFIG.car.nitroAcceleration,
  maxSpeed: number = CONFIG.car.nitroMaxSpeed,
): number {
  const ratio = clamp(speed / maxSpeed, 0, 1);
  return acceleration * Math.max(0, 1 - ratio * ratio);
}

/** Reverse gear acceleration in m/s² at a given reverse speed magnitude. */
export function reverseAccelAtSpeed(
  reverseSpeed: number,
  acceleration: number = CONFIG.car.reverseAcceleration,
  maxSpeed: number = CONFIG.car.reverseMaxSpeed,
): number {
  const ratio = clamp(reverseSpeed / maxSpeed, 0, 1);
  return acceleration * Math.max(0, 1 - ratio * ratio);
}

/** Coasting deceleration magnitude in m/s² (engine braking + aero drag). */
export function coastDecelAtSpeed(
  speed: number,
  rolling: number = CONFIG.car.coastDeceleration,
  drag: number = CONFIG.car.coastDrag,
): number {
  return rolling + drag * speed * speed;
}

/** Speed-sensitive steering lock in radians: full lock at rest, gentler at speed. */
export function maxSteerAtSpeed(
  speed: number,
  maxSteerAngle: number = CONFIG.car.maxSteerAngle,
  lateralAccelLimit: number = CONFIG.car.lateralAccelLimit,
  wheelbase: number = CONFIG.car.wheelbase,
): number {
  return Math.min(
    maxSteerAngle,
    Math.atan((lateralAccelLimit * wheelbase) / Math.max(speed * speed, 1e-4)),
  );
}

/**
 * Advances a pedal axis (0..1) toward its target using separate press/release
 * travel times. Holding a key reaches full force in `riseTime` seconds.
 */
export function pedalStep(
  current: number,
  target: number,
  dt: number,
  riseTime: number,
  fallTime: number,
): number {
  const rate = target > current ? 1 / Math.max(riseTime, 1e-4) : 1 / Math.max(fallTime, 1e-4);
  return clamp(moveTowards(current, target, rate * dt), 0, 1);
}
