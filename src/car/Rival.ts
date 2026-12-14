import { Vector3 } from 'three';
import { CONFIG } from '../config';
import {
  createTrackFrame,
  type Track,
  type TrackFrame,
} from '../world/Track';
import { clamp, damp, dampAngle, lerp, lerpAngle, wrapAngle } from '../utils/MathUtils';
import { CarModel, type CarVisualState } from './CarModel';
import { engineAccelAtSpeed } from './driveMath';

export interface RivalSetup {
  name: string;
  color: number;
  startBack: number;
  lateral: number;
  pace: number;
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
 * AI rival. It follows the grid centerline at a fixed lane offset using the
 * same Track progress space as the player, brakes for each 90° corner and uses
 * a CarModel with a unique paint colour. No physical car-to-car collisions are
 * simulated; rivals are ranked by distance travelled / finish time.
 */
export class Rival {
  readonly name: string;
  readonly setup: RivalSetup;
  readonly model: CarModel;
  readonly position = new Vector3();
  readonly previousPosition = new Vector3();

  yaw = 0;
  previousYaw = 0;
  speed = 0;
  distance = 0;
  lap = 1;
  finished = false;
  finishTime: number | null = null;

  private readonly startProgress: number;
  private readonly startOffsetFromLine: number;
  private readonly lane: number;
  private readonly track: Track;
  private readonly frame: TrackFrame = createTrackFrame();
  private readonly previousVisual: CarVisualState = createVisualState();
  private readonly currentVisual: CarVisualState = createVisualState();
  private readonly renderVisual: CarVisualState = createVisualState();

  private steeringAngle = 0;
  private wheelSpin = 0;
  private time = 0;

  constructor(track: Track, setup: RivalSetup) {
    this.track = track;
    this.setup = setup;
    this.name = setup.name;
    this.lane = setup.lateral;
    this.startOffsetFromLine = CONFIG.car.startOffset + setup.startBack;
    this.startProgress = (1 - this.startOffsetFromLine / track.totalLength) % 1;
    this.model = new CarModel({ paintColor: setup.color });
    this.reset(track);
  }

  /** Normalised circuit progress derived from distance travelled. */
  get progress(): number {
    return (this.startProgress + this.distance / this.track.totalLength) % 1;
  }

  reset(track: Track): void {
    this.distance = 0;
    this.speed = 0;
    this.lap = 1;
    this.finished = false;
    this.finishTime = null;
    this.steeringAngle = 0;
    this.wheelSpin = 0;
    this.time = 0;

    track.frameAt(this.startProgress, this.lane, this.frame);
    this.position.set(this.frame.x, track.roadY, this.frame.z);
    this.previousPosition.copy(this.position);
    this.yaw = this.frame.yaw;
    this.previousYaw = this.yaw;
    this.captureVisual();
    this.copyVisual(this.previousVisual, this.currentVisual);
    this.model.resetPose();
    this.syncModel(1, 0);
  }

  fixedUpdate(dt: number, track: Track, raceTime: number): void {
    this.previousPosition.copy(this.position);
    this.previousYaw = this.yaw;
    this.copyVisual(this.previousVisual, this.currentVisual);

    const cfg = CONFIG.car;
    const pace = this.setup.pace;
    const prevSpeed = this.speed;
    const progress = (this.startProgress + this.distance / track.totalLength) % 1;

    if (!this.finished) {
      // Find the next 90° corner and the braking speed it allows.
      let nextCornerDistance = Infinity;
      let nextTurn = 0;
      for (const corner of track.routeCorners) {
        const d = ((corner.progress - progress + 1) % 1) * track.totalLength;
        if (d > 0.05 && d < nextCornerDistance) {
          nextCornerDistance = d;
          nextTurn = corner.turnSign;
        }
      }

      const topSpeed = cfg.maxSpeed * (0.66 + 0.34 * pace);
      const cornerSpeed = 15.2 * (0.7 + 0.3 * pace);
      const cornerBuffer = 8.5;
      const aiBrake = 7.6;
      const distanceToBrake = Math.max(0, nextCornerDistance - cornerBuffer);
      const allowedByCorner = Math.sqrt(cornerSpeed * cornerSpeed + 2 * aiBrake * distanceToBrake);
      const targetSpeed = Math.min(topSpeed, allowedByCorner);

      if (this.speed < targetSpeed) {
        const aiEngine = engineAccelAtSpeed(
          this.speed,
          cfg.engineAcceleration * (0.95 + 0.12 * pace),
          topSpeed,
        );
        this.speed = Math.min(targetSpeed, this.speed + aiEngine * dt);
      } else {
        this.speed = Math.max(targetSpeed, this.speed - aiBrake * dt);
      }

      this.distance += this.speed * dt;
      const progressAfter = (this.startProgress + this.distance / track.totalLength) % 1;
      track.frameAt(progressAfter, this.lane, this.frame);
      this.position.set(this.frame.x, track.roadY, this.frame.z);
      this.yaw = dampAngle(this.yaw, this.frame.yaw, 10, dt);

      const cornerProximity = clamp(1 - nextCornerDistance / 15, 0, 1);
      const steerTarget = clamp(
        wrapAngle(this.frame.yaw - this.yaw) * 2.5 + nextTurn * 0.42 * cornerProximity,
        -0.5,
        0.5,
      );
      this.steeringAngle = damp(this.steeringAngle, steerTarget, 8, dt);

      const completedLaps =
        this.distance >= this.startOffsetFromLine
          ? Math.floor((this.distance - this.startOffsetFromLine) / track.totalLength)
          : 0;
      this.lap = Math.min(completedLaps + 1, CONFIG.race.laps);
      if (completedLaps >= CONFIG.race.laps) {
        this.finished = true;
        this.finishTime = raceTime;
      }
    } else {
      // Ease to a stop after the flag.
      this.speed = Math.max(0, this.speed - 4 * dt);
      if (this.speed > 0) {
        this.distance += this.speed * dt;
        const progressAfter = (this.startProgress + this.distance / track.totalLength) % 1;
        track.frameAt(progressAfter, this.lane, this.frame);
        this.position.set(this.frame.x, track.roadY, this.frame.z);
        this.yaw = dampAngle(this.yaw, this.frame.yaw, 10, dt);
      }
      this.steeringAngle = damp(this.steeringAngle, 0, 6, dt);
    }

    this.wheelSpin += (this.speed / cfg.wheelRadius) * dt;
    this.time += dt;

    const target = this.currentVisual;
    target.speed = this.speed;
    target.steeringAngle = this.steeringAngle;
    target.wheelSpin = this.wheelSpin;
    const longAccel = clamp((this.speed - prevSpeed) / dt, -12, 8);
    target.longitudinalAccel = longAccel;
    target.lateralAccel = clamp((this.speed * this.speed) / 22, 0, 15) * (this.steeringAngle >= 0 ? 1 : -1);
    target.braking = longAccel < -1.4 || this.speed < 1;
    target.reversing = false;
    target.nitroActive = false;
    target.time = this.time;
  }

  syncModel(alpha: number, frameDt: number): void {
    this.model.root.position.set(
      lerp(this.previousPosition.x, this.position.x, alpha),
      lerp(this.previousPosition.y, this.position.y, alpha),
      lerp(this.previousPosition.z, this.position.z, alpha),
    );
    this.model.root.rotation.y = lerpAngle(this.previousYaw, this.yaw, alpha);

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
    out.reversing = false;
    out.nitroActive = false;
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
    target.longitudinalAccel = 0;
    target.lateralAccel = 0;
    target.braking = false;
    target.reversing = false;
    target.nitroActive = false;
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
