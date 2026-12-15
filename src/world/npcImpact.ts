import { CONFIG } from '../config.ts';

/** Throw impulse applied to a pedestrian hit by the car (m/s). */
export interface NpcThrow {
  horizontal: number;
  vertical: number;
  spin: number;
}

/** Stronger car impacts throw pedestrians farther, higher and with more spin. */
export function npcThrowForSpeed(carSpeed: number): NpcThrow {
  const speed = Math.min(Math.abs(carSpeed), CONFIG.car.nitroMaxSpeed);
  if (speed < 1) return { horizontal: 0, vertical: 0, spin: 0 };
  return {
    horizontal: Math.min(38, 2.5 + speed * 0.7),
    vertical: Math.min(8, 0.8 + speed * 0.16),
    spin: 1 + speed * 0.05,
  };
}
