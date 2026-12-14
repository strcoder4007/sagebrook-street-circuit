import type { InputManager } from '../input/InputManager';

/** Camera-independent driver inputs for one fixed simulation step. */
export interface CarControls {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  handbrake: boolean;
  nitrous: boolean;
}

/** Translates named input actions into vehicle controls. No vehicle or camera coupling. */
export class CarController {
  readonly controls: CarControls = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    handbrake: false,
    nitrous: false,
  };

  private readonly input: InputManager;

  constructor(input: InputManager) {
    this.input = input;
  }

  update(): void {
    const controls = this.controls;
    controls.throttle = this.input.isDown('accelerate');
    controls.brake = this.input.isDown('brake');
    controls.steerLeft = this.input.isDown('steerLeft');
    controls.steerRight = this.input.isDown('steerRight');
    controls.handbrake = this.input.isDown('handbrake');
    controls.nitrous = this.input.isDown('nitrous');
  }
}
