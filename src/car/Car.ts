import { Vector3 } from 'three';
import { CONFIG } from '../config.ts';
import {
  createCollisionResponse,
  resolveCarCollisions,
  type CarCollisionResponse,
  type CarCollisionTuning,
  type CarKinematics,
} from '../physics/carCollision.ts';
import type { BoxCollider } from '../physics/CollisionWorld';
import type { CityBounds } from '../world/Layout';
import {
  createPavedPoint,
  createSurfaceInfo,
  type PavedPoint,
  type SurfaceInfo,
  type SurfaceKind,
  type Track,
} from '../world/Track';
import { clamp, damp, lerp, lerpAngle } from '../utils/MathUtils';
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
  speed?: number;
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
 * Free-roaming pickup:
 * - ramped throttle/brake pedals and tapering engine thrust,
 * - world-space velocity vector with lateral grip; Space engages drift above
 *   `driftMinSpeed` (lower rear grip, extra yaw/steer authority, mild drag),
 * - nitrous gated on throttle,
 * - realistic collision response against buildings, props, parked cars and
 *   the circular map boundary (SAT push-out, bounce, friction and speed/angle
 *   dependent yaw kick),
 * - ride height follows asphalt or raised pavement; the low boundary kerb keeps
 *   the car on the paved network (grass is only reachable via debug teleport).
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
  drifting = false;

  surface: SurfaceKind = 'road';
  /** Transient collision / kerb bump strength 0..1 for camera shake and crash audio. */
  impact = 0;
  /** Incoming impact speed (m/s) of the latest collision step, 0 when nothing hit. */
  collisionImpact = 0;
  /** Collider ids hit during the latest fixed step (reused array). */
  readonly collisionIds: string[] = [];
  /** Pre-impact planar velocity of the latest step (used to aim falling props). */
  incomingVelocityX = 0;
  incomingVelocityZ = 0;
  collisions = 0;
  longitudinalAccel = 0;
  lateralAccel = 0;
  distance = 0;

  private readonly previousVisual: CarVisualState = createVisualState();
  private readonly currentVisual: CarVisualState = createVisualState();
  private readonly renderVisual: CarVisualState = createVisualState();
  private readonly surfaceInfo: SurfaceInfo = createSurfaceInfo();
  private readonly cornerInfo: SurfaceInfo = createSurfaceInfo();
  private readonly pavedPoint: PavedPoint = createPavedPoint();
  private readonly kinematics: CarKinematics = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  private readonly collisionResponse: CarCollisionResponse = createCollisionResponse();
  private readonly collisionTuning: CarCollisionTuning;
  private nitroRegenTimer = 0;
  private time = 0;
  private surfaceHeight = 0;

  constructor(track: Track, x: number, z: number, yaw: number, paintColor?: number) {
    this.collisionTuning = {
      restitution: CONFIG.car.collisionRestitution,
      tangentialFriction: CONFIG.car.collisionTangentialFriction,
      frictionMax: CONFIG.car.collisionFrictionMax,
      yawFactor: CONFIG.car.collisionYawFactor,
      maxYawKick: CONFIG.car.collisionMaxYawKick,
      slop: CONFIG.car.collisionSlop,
    };
    this.model = new CarModel(paintColor === undefined ? {} : { paintColor });
    this.reset(track, x, z, yaw, { speed: 0, nitro: 1 });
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

  /** Place the car anywhere in the world with zeroed dynamics (startup, reset, debug). */
  reset(track: Track, x: number, z: number, yaw: number, options: CarResetOptions = {}): void {
    const speed = options.speed ?? 0;
    this.position.set(x, 0, z);
    this.yaw = yaw;
    this.previousYaw = yaw;
    this.speed = speed;
    this.velocityX = Math.sin(yaw) * speed;
    this.velocityZ = Math.cos(yaw) * speed;
    this.lateralSpeed = 0;
    this.steeringAngle = 0;
    this.wheelSpin = 0;
    this.throttleAmount = 0;
    this.brakeAmount = 0;
    this.longitudinalAccel = 0;
    this.lateralAccel = 0;
    this.braking = false;
    this.reversing = speed < -0.3;
    this.drifting = false;
    this.impact = 0;
    this.collisionImpact = 0;
    this.collisionIds.length = 0;
    this.incomingVelocityX = 0;
    this.incomingVelocityZ = 0;
    this.collisions = 0;
    this.distance = 0;
    this.time = 0;
    this.nitroActive = false;
    this.nitroRegenTimer = 0;
    if (options.nitro !== undefined) this.nitroTank = clamp(options.nitro, 0, 1);

    track.surfaceInfoAt(x, z, this.surfaceInfo);
    this.surface = this.surfaceInfo.surface;
    this.surfaceHeight = this.surfaceInfo.height;
    this.position.y = this.surfaceHeight;
    // Snapshot only after grounding so the first interpolated frame has the right height.
    this.previousPosition.copy(this.position);

    this.captureVisual();
    this.copyVisual(this.previousVisual, this.currentVisual);
    this.model.resetPose();
    this.syncModel(1, 0);
  }

  fixedUpdate(
    dt: number,
    controls: CarControls,
    track: Track,
    collisionBoxes: readonly BoxCollider[],
    bounds: CityBounds,
  ): void {
    const cfg = CONFIG.car;
    this.previousPosition.copy(this.position);
    this.previousYaw = this.yaw;
    this.copyVisual(this.previousVisual, this.currentVisual);
    this.impact = Math.max(0, this.impact - dt * 3.4);
    this.collisionImpact = 0;
    this.collisionIds.length = 0;

    const prevLong = this.speed;
    const absSpeed = Math.abs(prevLong);

    // ---- Pedal travel: ~0.2 s ramps so keyboard input is not binary ----------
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

    // ---- Steering, drift mode and yaw ---------------------------------------
    const wantsDrift = controls.drift;
    const canDrift = wantsDrift && absSpeed >= cfg.driftMinSpeed;
    const lowSpeedHandbrake = wantsDrift && !canDrift;
    const steerInput = clamp(controls.steer, -1, 1);
    const targetSteer =
      steerInput * maxSteerAtSpeed(absSpeed) * (canDrift ? cfg.driftSteerBoost : 1);
    this.steeringAngle = damp(
      this.steeringAngle,
      targetSteer,
      steerInput !== 0 ? cfg.steerSharpness : cfg.steerReturnSharpness,
      dt,
    );

    const yawBoost = canDrift ? cfg.driftYawBoost : 1;
    const yawRate = (prevLong / cfg.wheelbase) * Math.tan(this.steeringAngle) * yawBoost;
    this.yaw += yawRate * dt;

    // Re-project existing world momentum onto the new heading. Rotating the
    // nose converts some longitudinal speed into lateral slip.
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    let vLong = this.velocityX * fx + this.velocityZ * fz;
    let vLat = this.velocityX * rx + this.velocityZ * rz;

    // ---- Longitudinal acceleration -----------------------------------------
    let accel = 0;
    if (brakePedal > 0.001) {
      if (vLong > 0.3) accel -= this.brakeAmount * cfg.brakeDeceleration;
      else accel -= this.brakeAmount * reverseAccelAtSpeed(Math.max(0, -vLong));
    } else if (this.throttleAmount > 0.001) {
      if (vLong < -0.3) accel += this.throttleAmount * cfg.brakeDeceleration;
      else accel += this.throttleAmount * engineAccelAtSpeed(Math.max(0, vLong));
    } else if (!lowSpeedHandbrake) {
      if (Math.abs(vLong) > 0.001) {
        accel -= Math.sign(vLong) * coastDecelAtSpeed(vLong);
      }
    }

    if (canDrift) accel -= Math.sign(vLong) * cfg.driftDeceleration;
    else if (lowSpeedHandbrake) accel -= Math.sign(vLong) * cfg.lowSpeedHandbrakeDecel;

    // Grass/garden drag: free roam is allowed, but off-road costs a little speed.
    if (this.surface === 'grass' && Math.abs(vLong) > 0.01) {
      accel -= Math.sign(vLong) * cfg.offRoadDrag;
    }

    const nitroRequested =
      controls.nitrous &&
      controls.throttle > 0.05 &&
      brakePedal <= 0.01 &&
      this.throttleAmount > 0.05 &&
      this.nitroTank > 0.0005 &&
      vLong >= -0.2;
    this.nitroActive = nitroRequested;
    if (this.nitroActive) accel += nitroAccelAtSpeed(Math.max(0, vLong));

    let newLong = vLong + accel * dt;
    const throttleEngaged = brakePedal <= 0.001 && this.throttleAmount > 0.001;
    const brakeEngaged = brakePedal > 0.001 && this.brakeAmount > 0.001;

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

    // ---- Lateral grip: planted normally, sliding when drifting or on grass --
    const grip = canDrift ? cfg.driftLateralGrip : this.surface === 'grass' ? cfg.lateralGrip * 0.85 : cfg.lateralGrip;
    let newLat = vLat * Math.exp(-grip * dt);
    if (Math.abs(newLat) < 0.008) newLat = 0;

    this.velocityX = fx * newLong + rx * newLat;
    this.velocityZ = fz * newLong + rz * newLat;
    this.speed = newLong;
    this.lateralSpeed = newLat;

    // ---- Integrate; collisions with the town, props and map boundary --------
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

    this.incomingVelocityX = this.velocityX;
    this.incomingVelocityZ = this.velocityZ;
    const k = this.kinematics;
    k.x = this.position.x;
    k.z = this.position.z;
    k.yaw = this.yaw;
    k.vx = this.velocityX;
    k.vz = this.velocityZ;
    resolveCarCollisions(
      k,
      cfg.halfWidth,
      cfg.halfLength,
      collisionBoxes,
      bounds,
      this.collisionTuning,
      this.collisionResponse,
    );
    this.position.x = k.x;
    this.position.z = k.z;
    this.yaw = k.yaw;
    this.velocityX = k.vx;
    this.velocityZ = k.vz;

    // Low pavement boundary: while driving, keep the whole car on road/pavement.
    if (
      Math.abs(this.speed) > 0.001 ||
      this.throttleAmount > 0.001 ||
      this.brakeAmount > 0.001
    ) {
      this.constrainToPavement(track);
    }

    if (this.collisionResponse.hit) {
      this.collisions += this.collisionResponse.hits;
      this.collisionImpact = this.collisionResponse.impactSpeed;
      for (const id of this.collisionResponse.hitIds) this.collisionIds.push(id);
      this.impact = Math.max(
        this.impact,
        clamp(this.collisionResponse.impactSpeed / 12, 0.12, 1),
      );
      const nfx = Math.sin(this.yaw);
      const nfz = Math.cos(this.yaw);
      const nrx = -Math.cos(this.yaw);
      const nrz = Math.sin(this.yaw);
      this.speed = this.velocityX * nfx + this.velocityZ * nfz;
      this.lateralSpeed = this.velocityX * nrx + this.velocityZ * nrz;
    }

    // ---- Surface height: asphalt, raised pavement or grass ------------------
    track.surfaceInfoAt(this.position.x, this.position.z, this.surfaceInfo);
    if (this.surfaceInfo.surface !== this.surface) {
      const step = Math.abs(this.surfaceInfo.height - this.surfaceHeight);
      if (step > 0.03) {
        this.impact = Math.max(
          this.impact,
          clamp(step * 3.5 + Math.abs(this.speed) * 0.003, 0.08, 0.35),
        );
      }
      this.surface = this.surfaceInfo.surface;
    }
    this.surfaceHeight = this.surfaceInfo.height;
    this.position.y = damp(this.position.y, this.surfaceHeight, 20, dt);

    this.distance += Math.hypot(
      this.position.x - this.previousPosition.x,
      this.position.z - this.previousPosition.z,
    );
    this.longitudinalAccel = clamp((this.speed - prevLong) / dt, -30, 15);
    this.lateralAccel = clamp(this.speed * yawRate, -25, 25);
    this.braking =
      (brakePedal > 0.01 && this.brakeAmount > 0.05 && this.speed > 0.2) ||
      (lowSpeedHandbrake && Math.abs(this.speed) > 0.5);
    this.reversing = this.speed < -0.3;
    this.drifting = canDrift;
    this.wheelSpin += (this.speed / cfg.wheelRadius) * dt;
    this.time += dt;
    this.captureVisual();
  }

  /** Push grass corners back inside the paved corridor and cancel outward velocity. */
  private constrainToPavement(track: Track): void {
    const cfg = CONFIG.car;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const hw = cfg.halfWidth - 0.25;
    const hl = cfg.halfLength - 0.2;
    let touched = false;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const cx = this.position.x + cosY * sx * hw + sinY * sz * hl;
          const cz = this.position.z - sinY * sx * hw + cosY * sz * hl;
          track.surfaceInfoAt(cx, cz, this.cornerInfo);
          if (this.cornerInfo.surface !== 'grass') continue;
          track.closestPavedPoint(cx, cz, this.pavedPoint);
          const margin = 0.06;
          const tx = this.pavedPoint.x + this.pavedPoint.nx * margin;
          const tz = this.pavedPoint.z + this.pavedPoint.nz * margin;
          this.position.x += tx - cx;
          this.position.z += tz - cz;
          const vn = this.velocityX * this.pavedPoint.nx + this.velocityZ * this.pavedPoint.nz;
          if (vn < 0) {
            this.velocityX -= vn * this.pavedPoint.nx;
            this.velocityZ -= vn * this.pavedPoint.nz;
            this.impact = Math.max(this.impact, clamp(-vn / 14, 0.06, 0.25));
          }
          touched = true;
          moved = true;
          break;
        }
        if (moved) break;
      }
      if (!moved) break;
    }
    if (touched) {
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const rx = -Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      this.speed = this.velocityX * fx + this.velocityZ * fz;
      this.lateralSpeed = this.velocityX * rx + this.velocityZ * rz;
    }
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
   * interpolated between fixed steps, so high-refresh displays stay smooth.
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
