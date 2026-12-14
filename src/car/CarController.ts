import type { InputManager } from '../input/InputManager';

/** Camera-independent driver inputs for one fixed simulation step. */
export interface CarControls {
  /** Accelerator pedal 0..1 (keyboard is 0/1, gamepad trigger is analog). */
  throttle: number;
  /** Brake / reverse pedal 0..1. */
  brake: number;
  /** Steering axis -1 (right) .. +1 (left). */
  steer: number;
  /** Space: engage drift above the required speed; low-speed handbrake below it. */
  drift: boolean;
  nitrous: boolean;
}

const STICK_DEADZONE = 0.12;

function triggerValue(value: number | undefined): number {
  if (value === undefined || value < 0.05) return 0;
  return Math.min(1, value);
}

function stickValue(axis: number | undefined): number {
  if (axis === undefined || Math.abs(axis) <= STICK_DEADZONE) return 0;
  const magnitude = (Math.abs(axis) - STICK_DEADZONE) / (1 - STICK_DEADZONE);
  return Math.sign(axis) * Math.min(1, magnitude);
}

/**
 * Merges named keyboard actions with an optional standard-mapping gamepad
 * (left stick steer, RT throttle, LT brake, A drift/handbrake, X/B nitrous).
 */
export class CarController {
  readonly controls: CarControls = {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    nitrous: false,
  };

  private readonly input: InputManager;

  constructor(input: InputManager) {
    this.input = input;
  }

  update(): void {
    const input = this.input;
    let throttle = input.isDown('accelerate') ? 1 : 0;
    let brake = input.isDown('brake') ? 1 : 0;
    let steer = (input.isDown('steerLeft') ? 1 : 0) - (input.isDown('steerRight') ? 1 : 0);
    let drift = input.isDown('drift');
    let nitrous = input.isDown('nitrous');

    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    if (pads) {
      let pad: Gamepad | null = null;
      for (let i = 0; i < pads.length; i++) {
        const candidate = pads[i];
        if (candidate && candidate.connected) {
          pad = candidate;
          break;
        }
      }
      if (pad) {
        throttle = Math.max(throttle, triggerValue(pad.buttons[7]?.value));
        brake = Math.max(brake, triggerValue(pad.buttons[6]?.value));
        const padSteer = -stickValue(pad.axes[0]);
        if (Math.abs(padSteer) > Math.abs(steer)) steer = padSteer;
        drift = drift || Boolean(pad.buttons[0]?.pressed);
        nitrous = nitrous || Boolean(pad.buttons[2]?.pressed || pad.buttons[1]?.pressed);
      }
    }

    const controls = this.controls;
    controls.throttle = throttle;
    controls.brake = brake;
    controls.steer = steer;
    controls.drift = drift;
    controls.nitrous = nitrous;
  }
}
