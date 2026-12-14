import { Vector3 } from 'three';
import { CONFIG } from '../config';
import {
  createRoadContact,
  createTrackFrame,
  type RoadContact,
  type Track,
} from '../world/Track';
import { clamp, damp, dampAngle, lerp, lerpAngle } from '../utils/MathUtils';
import { CarModel, type CarVisualState } from './CarModel';
import type { CarControls } from './CarController';
import {
  coastDecelAtSpeed,
  engineAccelAtSpeed,
  maxSteerAtSpeed,
  nitroAccelAtSpeed,
  pedalStep,
  reverseAccelAtSpeed,
} from './driveMath';

export interface CarResetOptions {
  lateral?: number;
  speed?: number;
  yawOffset?: number;
  /** Nitrous fraction 0..1; omitted keeps the current tank. */
  nitro?: number;
}

function createVisualState(): CarVisualState {
  return {
    speed: 0,
    steeringAngle: 0,
    wheelSpin: 0,
    longitudinalAccel: 0,
    lateralAccel: 0,
    braking: false,
    reversing: false,
    nitroActive: false,
    time: 0,
  };
}

/**
 * Arcade-simulation pickup:
 * - ramped throttle/brake pedals and tapering engine thrust,
 * - a world-space velocity vector with separate longitudinal/lateral grip
 *   (handbrake lowers rear grip, so momentum carries into a drift),
 * - nitrous that only works while the throttle is applied,
 * - kerb contact with a small bounce, yaw alignment and gentle speed scrub,
 * - four-corner road confinement through Track.
 * Visual wheel/steer/lean state is stored per step and interpolated in syncModel.
 */
export class Car {
  readonly position = new Vector3();
  readonly previousPosition = new Vector3();
  readonly model: CarModel;

  yaw = 0;
  previousYaw = 0;
  /** Signed longitudinal speed in m/s (the component along the car's nose). */
  speed = 0;
  /** World planar velocity (m/s). */
  velocityX = 0;
  velocityZ = 0;
  /** Velocity component toward the car's right, m/s (positive = sliding right). */
  lateralSpeed = 0;
  steeringAngle = 0;
  wheelSpin = 0;
  throttleAmount = 0;
  brakeAmount = 0;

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
  kerbImpact = 0;
  longitudinalAccel = 0;
  lateralAccel = 0;
  /** Actual distance travelled since reset, metres (for race ranking). */
  distance = 0;

  private readonly contact: RoadContact = createRoadContact();
  private readonly frame = createTrackFrame();
  private readonly previousVisual: CarVisualState = createVisualState();
  private readonly currentVisual: CarVisualState = createVisualState();
  private readonly renderVisual: CarVisualState = createVisualState();
  private nitroRegenTimer = 0;
  private time = 0;

  constructor(track: Track, startProgress: number, startLateral: number, paintColor?: number) {
    this.model = new CarModel(paintColor === undefined ? {} : { paintColor });
    this.reset(track, startProgress, { lateral: startLateral, speed: 0, nitro: 1 });
  }

  get speedKmh(): number {
    return Math.abs(this.speed) * 3.6;
  }

  get gear(): string {
    if (this.speed < -0.3) return 'R';
    if (this.speed < 0.3) return 'N';
    const ratio = this.speed / CONFIG.car.maxSpeed;
    if (ratio < 0.14) return '1';
    if (ratio < 0.28) return '2';
    if (ratio < 0.45) return '3';
    if (ratio < 0.63) return '4';
    if (ratio < 0.82) return '5';
    return '6';
  }

  /** Place the car on the road with zeroed dynamics; used at startup, restart and debug teleport. */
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
    this.velocityX = Math.sin(this.yaw) * speed;
    this.velocityZ = Math.cos(this.yaw) * speed;
    this.lateralSpeed = 0;
    this.steeringAngle = 0;
    this.wheelSpin = 0;
    this.throttleAmount = 0;
    this.brakeAmount = 0;
    this.longitudinalAccel = 0;
    this.lateralAccel = 0;
    this.braking = false;
    this.reversing = speed < -0.3;
    this.handbrake = false;
    this.edgeContact = false;
    this.kerbImpact = 0;
    this.distance = 0;
    this.time = 0;
    this.nitroActive = false;
    this.nitroRegenTimer = 0;
    if (options.nitro !== undefined) this.nitroTank = clamp(options.nitro, 0, 1);

    track.constrainVehicle(this.position, this.yaw, cfg.halfWidth, cfg.halfLength, this.contact);
    this.position.y = track.roadY;
    this.trackProgress = this.contact.progress;
    this.trackLateral = this.contact.lateral;
    this.tangentYaw = this.contact.tangentYaw;
    this.cornerLateralMax = this.contact.cornerLateralMax;

    this.captureVisual();
    this.copyVisual(this.previousVisual, this.currentVisual);
    this.model.resetPose();
    this.syncModel(1, 0);
  }

  fixedUpdate(dt: number, controls: CarControls, track: Track): void {
    const cfg = CONFIG.car;
    this.previousPosition.copy(this.position);
    this.previousYaw = this.yaw;
    this.copyVisual(this.previousVisual, this.currentVisual);

    const prevLong = this.speed;
    const absSpeed = Math.abs(prevLong);

    // ---- Pedal travel: ~0.2 s ramps so keyboard input is not binary ----------
    // Brake wins when both pedals are pressed (keyboard W+S or gamepad triggers).
    const brakePedal = clamp(controls.brake, 0, 1);
    const throttlePedal = brakePedal > 0.001 ? 0 : clamp(controls.throttle, 0, 1);
    this.throttleAmount = pedalStep(
      this.throttleAmount,
      throttlePedal,
      dt,
      cfg.throttleRiseTime,
      cfg.throttleFallTime,
    );
    this.brakeAmount = pedalStep(
      this.brakeAmount,
      brakePedal,
      dt,
      cfg.brakeRiseTime,
      cfg.brakeFallTime,
    );

    // ---- Steering and yaw ------------------------------------------------
    const steerInput = clamp(controls.steer, -1, 1);
    let targetSteer = steerInput * maxSteerAtSpeed(absSpeed);
    if (controls.handbrake && absSpeed > 2) targetSteer *= cfg.handbrakeSteerBoost;
    this.steeringAngle = damp(
      this.steeringAngle,
      targetSteer,
      steerInput !== 0 ? cfg.steerSharpness : cfg.steerReturnSharpness,
      dt,
    );

    const yawBoost = controls.handbrake && absSpeed > 3 ? cfg.handbrakeYawBoost : 1;
    const yawRate = (prevLong / cfg.wheelbase) * Math.tan(this.steeringAngle) * yawBoost;
    this.yaw += yawRate * dt;

    // Re-project existing world momentum onto the new heading. Rotating the
    // nose converts some longitudinal speed into lateral slip.
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -Math.cos(this.yaw); // car's right vector
    const rz = Math.sin(this.yaw);
    let vLong = this.velocityX * fx + this.velocityZ * fz;
    let vLat = this.velocityX * rx + this.velocityZ * rz;

    // ---- Longitudinal acceleration ---------------------------------------
    const handbrakeActive = controls.handbrake && (Math.abs(vLong) > 0.02 || absSpeed > 0.02);
    let accel = 0;

    if (brakePedal > 0.001) {
      // Brake wins over throttle: W+S is treated as a brake pedal, never a coast.
      if (vLong > 0.3) accel -= this.brakeAmount * cfg.brakeDeceleration;
      else accel -= this.brakeAmount * reverseAccelAtSpeed(Math.max(0, -vLong));
    } else if (this.throttleAmount > 0.001) {
      if (vLong < -0.3) accel += this.throttleAmount * cfg.brakeDeceleration;
      else accel += this.throttleAmount * engineAccelAtSpeed(Math.max(0, vLong));
    } else if (!handbrakeActive) {
      if (Math.abs(vLong) > 0.001) {
        accel -= Math.sign(vLong) * coastDecelAtSpeed(vLong);
      }
    }

    if (handbrakeActive) accel -= Math.sign(vLong) * cfg.handbrakeDeceleration;

    // Nitrous is throttle-gated and unavailable while braking/reversing.
    const nitroRequested =
      controls.nitrous &&
      controls.throttle > 0.05 &&
      brakePedal <= 0.01 &&
      this.throttleAmount > 0.05 &&
      this.nitroTank > 0.0005 &&
      vLong >= -0.2;
    this.nitroActive = nitroRequested;
    if (this.nitroActive) {
      accel += nitroAccelAtSpeed(Math.max(0, vLong));
    }

    let newLong = vLong + accel * dt;
    const throttleEngaged = brakePedal <= 0.001 && this.throttleAmount > 0.001;
    const brakeEngaged = brakePedal > 0.001 && this.brakeAmount > 0.001;

    // Smooth zero crossings so brakes stop before reverse and coasting stops at rest.
    if (!throttleEngaged && !brakeEngaged) {
      if (vLong > 0 && newLong < 0) newLong = 0;
      else if (vLong < 0 && newLong > 0) newLong = 0;
    } else if (brakePedal > 0.001 && vLong > 0.3 && newLong < 0) {
      newLong = 0;
    } else if (throttleEngaged && vLong < -0.3 && newLong > 0) {
      newLong = 0;
    }
    newLong = clamp(newLong, -cfg.reverseMaxSpeed, cfg.nitroMaxSpeed);
    if (Math.abs(newLong) < 0.008 && !throttleEngaged && !brakeEngaged) newLong = 0;

    // ---- Lateral grip: normal driving stays planted; handbrake lets the tail slide
    const grip = controls.handbrake ? cfg.handbrakeLateralGrip : cfg.lateralGrip;
    let newLat = vLat * Math.exp(-grip * dt);
    if (Math.abs(newLat) < 0.008) newLat = 0;

    this.velocityX = fx * newLong + rx * newLat;
    this.velocityZ = fz * newLong + rz * newLat;
    this.speed = newLong;
    this.lateralSpeed = newLat;

    // ---- Integrate, then enforce the four-corner road constraint ----------
    this.position.x += this.velocityX * dt;
    this.position.z += this.velocityZ * dt;

    if (this.nitroActive) {
      this.nitroTank = Math.max(0, this.nitroTank - dt / cfg.nitroDurationSeconds);
      this.nitroRegenTimer = cfg.nitroRegenDelay;
      if (this.nitroTank <= 0) this.nitroActive = false;
    } else if (!controls.nitrous) {
      if (this.nitroRegenTimer > 0) this.nitroRegenTimer = Math.max(0, this.nitroRegenTimer - dt);
      else this.nitroTank = Math.min(1, this.nitroTank + dt / cfg.nitroRechargeSeconds);
    }

    track.constrainVehicle(this.position, this.yaw, cfg.halfWidth, cfg.halfLength, this.contact);
    this.position.y = track.roadY;
    this.trackProgress = this.contact.progress;
    this.trackLateral = this.contact.lateral;
    this.tangentYaw = this.contact.tangentYaw;
    this.cornerLateralMax = this.contact.cornerLateralMax;
    this.kerbImpact = Math.max(0, this.kerbImpact - dt * 4.5);

    if (this.contact.correctedAmount > 1e-4) {
      this.edgeContact = true;
      const side = Math.sign(this.contact.lateral);
      let vT =
        this.velocityX * this.contact.tangentX + this.velocityZ * this.contact.tangentZ;
      let vR = this.velocityX * this.contact.rightX + this.velocityZ * this.contact.rightZ;
      const outwardBefore = Math.abs(vR);

      // Reflect the outward component gently off the kerb.
      if (side > 0 && vR > 0) vR = -vR * cfg.kerbBounceRestitution;
      else if (side < 0 && vR < 0) vR = -vR * cfg.kerbBounceRestitution;

      const scrub = clamp(
        this.contact.correctedAmount * cfg.edgeScrubScale,
        cfg.edgeScrubMin,
        cfg.edgeScrubMax,
      );
      vT *= 1 - scrub;
      this.velocityX = this.contact.tangentX * vT + this.contact.rightX * vR;
      this.velocityZ = this.contact.tangentZ * vT + this.contact.rightZ * vR;

      // Nudge the nose toward the street instead of leaving the car pinned sideways.
      const targetYaw = vT < -0.5 ? this.contact.tangentYaw + Math.PI : this.contact.tangentYaw;
      this.yaw = dampAngle(this.yaw, targetYaw, cfg.kerbYawNudge, dt);

      const nfx = Math.sin(this.yaw);
      const nfz = Math.cos(this.yaw);
      const nrx = -Math.cos(this.yaw);
      const nrz = Math.sin(this.yaw);
      this.speed = this.velocityX * nfx + this.velocityZ * nfz;
      this.lateralSpeed = this.velocityX * nrx + this.velocityZ * nrz;
      this.kerbImpact = Math.max(
        this.kerbImpact,
        clamp(outwardBefore / 8 + this.contact.correctedAmount * 3, 0.08, 1),
      );
    } else {
      this.edgeContact = false;
    }

    this.distance += Math.hypot(
      this.position.x - this.previousPosition.x,
      this.position.z - this.previousPosition.z,
    );

    this.longitudinalAccel = clamp((this.speed - prevLong) / dt, -30, 15);
    this.lateralAccel = clamp(this.speed * yawRate, -25, 25);
    this.braking =
      (brakePedal > 0.01 && this.brakeAmount > 0.05 && this.speed > 0.2) ||
      (controls.handbrake && Math.abs(this.speed) > 0.5);
    this.reversing = this.speed < -0.3;
    this.handbrake = controls.handbrake;
    this.wheelSpin += (this.speed / cfg.wheelRadius) * dt;
    this.time += dt;
    this.captureVisual();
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

  /**
   * Render-frame sync: root pose, wheel spin, steering and body lean are all
   * interpolated between fixed steps, so 120/144 Hz displays stay smooth.
   */
  syncModel(alpha: number, frameDt: number): void {
    this.getInterpolatedPosition(alpha, this.model.root.position);
    this.model.root.rotation.y = this.getInterpolatedYaw(alpha);

    const prev = this.previousVisual;
    const curr = this.currentVisual;
    const out = this.renderVisual;
    out.speed = lerp(prev.speed, curr.speed, alpha);
    out.steeringAngle = lerp(prev.steeringAngle, curr.steeringAngle, alpha);
    out.wheelSpin = lerp(prev.wheelSpin, curr.wheelSpin, alpha);
    out.longitudinalAccel = lerp(prev.longitudinalAccel, curr.longitudinalAccel, alpha);
    out.lateralAccel = lerp(prev.lateralAccel, curr.lateralAccel, alpha);
    out.time = lerp(prev.time, curr.time, alpha);
    const useCurrent = alpha >= 0.5;
    out.braking = useCurrent ? curr.braking : prev.braking;
    out.reversing = useCurrent ? curr.reversing : prev.reversing;
    out.nitroActive = useCurrent ? curr.nitroActive : prev.nitroActive;

    this.model.applyState(out, frameDt);
  }

  dispose(): void {
    this.model.dispose();
  }

  private captureVisual(): void {
    const target = this.currentVisual;
    target.speed = this.speed;
    target.steeringAngle = this.steeringAngle;
    target.wheelSpin = this.wheelSpin;
    target.longitudinalAccel = this.longitudinalAccel;
    target.lateralAccel = this.lateralAccel;
    target.braking = this.braking;
    target.reversing = this.reversing;
    target.nitroActive = this.nitroActive;
    target.time = this.time;
  }

  private copyVisual(target: CarVisualState, source: CarVisualState): void {
    target.speed = source.speed;
    target.steeringAngle = source.steeringAngle;
    target.wheelSpin = source.wheelSpin;
    target.longitudinalAccel = source.longitudinalAccel;
    target.lateralAccel = source.lateralAccel;
    target.braking = source.braking;
    target.reversing = source.reversing;
    target.nitroActive = source.nitroActive;
    target.time = source.time;
  }
}
