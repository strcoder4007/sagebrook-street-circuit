import { Vector3 } from 'three';
import { CONFIG } from '../config';
import {
  createRoadContact,
  createTrackFrame,
  type RoadContact,
  type Track,
} from '../world/Track';
import { clamp, damp, lerp, lerpAngle } from '../utils/MathUtils';
import { CarModel } from './CarModel';
import type { CarControls } from './CarController';

export interface CarResetOptions {
  lateral?: number;
  speed?: number;
  yawOffset?: number;
  /** Nitrous fraction 0..1; omitted keeps the current tank. */
  nitro?: number;
}

/**
 * Arcade-simulation car: speed-based longitudinal dynamics, speed-sensitive
 * bicycle steering, nitrous tank, and strict road confinement through Track.
 * It knows nothing about input devices or camera implementation.
 */
export class Car {
  readonly position = new Vector3();
  readonly previousPosition = new Vector3();
  readonly model: CarModel;

  yaw = 0;
  previousYaw = 0;
  speed = 0;
  steeringAngle = 0;
  wheelSpin = 0;

  nitroTank = 1;
  nitroActive = false;
  braking = false;
  reversing = false;
  handbrake = false;

  trackProgress = 0;
  trackLateral = 0;
  tangentYaw = 0;
  cornerLateralMax = 0;
  edgeContact = false;
  longitudinalAccel = 0;
  lateralAccel = 0;

  private readonly contact: RoadContact = createRoadContact();
  private readonly frame = createTrackFrame();
  private nitroRegenTimer = 0;
  private time = 0;

  constructor(track: Track, startProgress: number, startLateral: number) {
    this.model = new CarModel();
    this.reset(track, startProgress, { lateral: startLateral, speed: 0, nitro: 1 });
  }

  get speedKmh(): number {
    return Math.abs(this.speed) * 3.6;
  }

  get gear(): string {
    if (this.speed < -0.3) return 'R';
    if (this.speed < 0.3) return 'N';
    const max = CONFIG.car.maxSpeed;
    const ratio = this.speed / max;
    if (ratio < 0.17) return '1';
    if (ratio < 0.34) return '2';
    if (ratio < 0.52) return '3';
    if (ratio < 0.7) return '4';
    if (ratio < 0.86) return '5';
    return '6';
  }

  /** Place the car on the road with zeroed dynamics; used at startup and by debug teleport. */
  reset(track: Track, progress: number, options: CarResetOptions = {}): void {
    const cfg = CONFIG.car;
    const lateral = options.lateral ?? 0;
    const speed = options.speed ?? 0;

    track.frameAt(progress, lateral, this.frame);
    this.position.set(this.frame.x, track.roadY, this.frame.z);
    this.previousPosition.copy(this.position);
    this.yaw = this.frame.yaw + (options.yawOffset ?? 0);
    this.previousYaw = this.yaw;
    this.speed = speed;
    this.steeringAngle = 0;
    this.wheelSpin = 0;
    this.longitudinalAccel = 0;
    this.lateralAccel = 0;
    this.braking = false;
    this.reversing = speed < -0.3;
    this.handbrake = false;
    this.edgeContact = false;
    this.nitroActive = false;
    this.nitroRegenTimer = 0;
    if (options.nitro !== undefined) this.nitroTank = clamp(options.nitro, 0, 1);

    // Keep even debug placements inside the asphalt.
    track.constrainVehicle(this.position, this.yaw, cfg.halfWidth, cfg.halfLength, this.contact);
    this.position.y = track.roadY;
    this.trackProgress = this.contact.progress;
    this.trackLateral = this.contact.lateral;
    this.tangentYaw = this.contact.tangentYaw;
    this.cornerLateralMax = this.contact.cornerLateralMax;

    this.applyModelState(0);
    this.syncModel(1);
  }

  fixedUpdate(dt: number, controls: CarControls, track: Track): void {
    const cfg = CONFIG.car;
    this.previousPosition.copy(this.position);
    this.previousYaw = this.yaw;

    const absSpeed = Math.abs(this.speed);
    const prevSpeed = this.speed;

    // --- Steering: full lock at low speed, gentler at speed to limit lateral g. ---
    const steerInput = (controls.steerLeft ? 1 : 0) - (controls.steerRight ? 1 : 0);
    const maxSteerAtSpeed = Math.min(
      cfg.maxSteerAngle,
      Math.atan((cfg.lateralAccelLimit * cfg.wheelbase) / Math.max(absSpeed * absSpeed, 1e-4)),
    );
    let targetSteer = steerInput * maxSteerAtSpeed;
    if (controls.handbrake && absSpeed > 2) targetSteer *= cfg.handbrakeSteerBoost;
    this.steeringAngle = damp(
      this.steeringAngle,
      targetSteer,
      steerInput !== 0 ? cfg.steerSharpness : cfg.steerReturnSharpness,
      dt,
    );

    // --- Longitudinal forces: tapering engine curve, brakes, reverse, coasting. ---
    const throttle = controls.throttle && !controls.brake;
    const serviceBrake = controls.brake && !controls.throttle;
    const handbrakeActive = controls.handbrake && absSpeed > 0.01;
    let accel = 0;

    if (throttle) {
      if (prevSpeed < -0.3) {
        accel += cfg.brakeDeceleration;
      } else {
        const ratio = clamp(Math.max(prevSpeed, 0) / cfg.maxSpeed, 0, 1);
        accel += cfg.engineAcceleration * Math.max(0, 1 - ratio * ratio);
      }
    } else if (serviceBrake) {
      if (prevSpeed > 0.3) {
        accel -= cfg.brakeDeceleration;
      } else {
        const reverseRatio = clamp(Math.max(0, -prevSpeed) / cfg.reverseMaxSpeed, 0, 1);
        accel -= cfg.reverseAcceleration * Math.max(0, 1 - reverseRatio * reverseRatio);
      }
    } else if (!handbrakeActive) {
      // Coasting and engine braking: stronger with speed, never reverses direction.
      if (absSpeed > 0.001) {
        accel -= Math.sign(prevSpeed) * (cfg.coastDeceleration + cfg.coastDrag * prevSpeed * prevSpeed);
      }
    }

    if (handbrakeActive) {
      accel -= Math.sign(prevSpeed) * cfg.handbrakeDeceleration;
    }

    // Nitrous adds forward thrust with its own higher speed ceiling.
    const nitroRequested = controls.nitrous && this.nitroTank > 0.001 && !serviceBrake && prevSpeed >= -0.2;
    this.nitroActive = nitroRequested;
    if (this.nitroActive) {
      const boostRatio = clamp(Math.max(prevSpeed, 0) / cfg.nitroMaxSpeed, 0, 1);
      accel += cfg.nitroAcceleration * Math.max(0, 1 - boostRatio * boostRatio);
    }

    let newSpeed = prevSpeed + accel * dt;

    // Smooth zero crossings: braking stops before reverse engages, coasting ends at rest.
    if (!throttle && !serviceBrake) {
      if (prevSpeed > 0 && newSpeed < 0) newSpeed = 0;
      else if (prevSpeed < 0 && newSpeed > 0) newSpeed = 0;
    } else if (serviceBrake && prevSpeed > 0.3 && newSpeed < 0) {
      newSpeed = 0;
    } else if (throttle && prevSpeed < -0.3 && newSpeed > 0) {
      newSpeed = 0;
    }

    newSpeed = clamp(newSpeed, -cfg.reverseMaxSpeed, cfg.nitroMaxSpeed);
    if (Math.abs(newSpeed) < 0.01 && !throttle && !serviceBrake) newSpeed = 0;
    this.speed = newSpeed;

    // Nitrous tank: drains while boosting, recharges only after Shift is released.
    if (this.nitroActive) {
      this.nitroTank = Math.max(
        0,
        this.nitroTank - (cfg.nitroDrainPerSecond / cfg.nitroCapacity) * dt,
      );
      this.nitroRegenTimer = cfg.nitroRegenDelay;
      if (this.nitroTank <= 0) this.nitroActive = false;
    } else if (!controls.nitrous) {
      if (this.nitroRegenTimer > 0) this.nitroRegenTimer = Math.max(0, this.nitroRegenTimer - dt);
      else {
        this.nitroTank = Math.min(
          1,
          this.nitroTank + (cfg.nitroRegenPerSecond / cfg.nitroCapacity) * dt,
        );
      }
    }

    // --- Bicycle-model yaw, then integrate and clamp every corner onto the asphalt. ---
    const speedForTurn = (prevSpeed + this.speed) * 0.5;
    const yawBoost = controls.handbrake && absSpeed > 3 ? cfg.handbrakeYawBoost : 1;
    const yawRate = (speedForTurn / cfg.wheelbase) * Math.tan(this.steeringAngle) * yawBoost;
    this.yaw += yawRate * dt;

    this.position.x += Math.sin(this.yaw) * speedForTurn * dt;
    this.position.z += Math.cos(this.yaw) * speedForTurn * dt;

    track.constrainVehicle(this.position, this.yaw, cfg.halfWidth, cfg.halfLength, this.contact);
    this.position.y = track.roadY;
    this.trackProgress = this.contact.progress;
    this.trackLateral = this.contact.lateral;
    this.tangentYaw = this.contact.tangentYaw;
    this.cornerLateralMax = this.contact.cornerLateralMax;
    this.edgeContact = this.contact.correctedAmount > 1e-4;

    if (this.edgeContact) {
      const scrub = clamp(
        this.contact.correctedAmount * cfg.edgeScrubScale,
        cfg.edgeScrubMin,
        cfg.edgeScrubMax,
      );
      this.speed *= 1 - scrub;
      if (Math.abs(this.speed) < 0.03) this.speed = 0;
    }

    this.longitudinalAccel = clamp((this.speed - prevSpeed) / dt, -30, 20);
    this.lateralAccel = clamp(this.speed * yawRate, -20, 20);
    this.braking =
      (serviceBrake && this.speed > 0.2) || (controls.handbrake && Math.abs(this.speed) > 0.5);
    this.reversing = this.speed < -0.3;
    this.handbrake = controls.handbrake;

    this.wheelSpin = (this.wheelSpin + (this.speed / cfg.wheelRadius) * dt) % (Math.PI * 2);
    this.time += dt;
    this.applyModelState(dt);
  }

  getInterpolatedPosition(alpha: number, out: Vector3): Vector3 {
    return out.set(
      lerp(this.previousPosition.x, this.position.x, alpha),
      lerp(this.previousPosition.y, this.position.y, alpha),
      lerp(this.previousPosition.z, this.position.z, alpha),
    );
  }

  getInterpolatedYaw(alpha: number): number {
    return lerpAngle(this.previousYaw, this.yaw, alpha);
  }

  /** Root transform is render-interpolated; body lean and wheels were set in the fixed step. */
  syncModel(alpha: number): void {
    this.getInterpolatedPosition(alpha, this.model.root.position);
    this.model.root.rotation.y = this.getInterpolatedYaw(alpha);
  }

  dispose(): void {
    this.model.dispose();
  }

  private applyModelState(dt: number): void {
    this.model.applyState(
      {
        speed: this.speed,
        steeringAngle: this.steeringAngle,
        wheelSpin: this.wheelSpin,
        longitudinalAccel: this.longitudinalAccel,
        lateralAccel: this.lateralAccel,
        braking: this.braking,
        reversing: this.reversing,
        nitroActive: this.nitroActive,
        time: this.time,
      },
      dt,
    );
  }
}
