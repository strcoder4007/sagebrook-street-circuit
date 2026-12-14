import { PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from '../config';
import type { CollisionQuery } from '../physics/CollisionWorld';
import { clamp, damp, dampAngle, lerp, wrapAngle } from '../utils/MathUtils';

/**
 * Chase camera for the Hilux. It trails the car's heading with a damped yaw,
 * looks slightly ahead of the car, adds speed/nitrous FOV, and supports
 * mouse-orbit plus wheel zoom. When the player is not looking around, the
 * orbit offset recentres automatically while driving. The boom is shortened
 * in front of terrace rows and terrain ridges so it never clips through them.
 */
export class ThirdPersonCamera {
  readonly camera: PerspectiveCamera;

  /** World boom yaw (direction from pivot to camera). */
  yaw = 0;
  /** User orbit offset relative to directly behind the car. */
  orbitOffset = 0;
  elevation: number = CONFIG.camera.initialElevation;
  desiredDistance: number = CONFIG.camera.initialDistance;
  zoomedDistance: number = CONFIG.camera.initialDistance;
  collisionDistance: number = CONFIG.camera.initialDistance;

  private readonly pivot = new Vector3();
  private readonly offsetDirection = new Vector3();
  private readonly desiredPosition = new Vector3();
  private readonly probe = new Vector3();
  private manualLookTimer = 0;
  private fov: number = CONFIG.camera.fov;
  private shakeTime = 0;
  private initialized = false;

  constructor(aspect: number) {
    const c = CONFIG.camera;
    this.camera = new PerspectiveCamera(c.fov, aspect, c.near, c.far);
  }

  /** Mouse look relative to the car; positive deltaX looks right. */
  rotate(deltaX: number, deltaY: number): void {
    if (deltaX === 0 && deltaY === 0) return;
    const c = CONFIG.camera;
    this.orbitOffset = wrapAngle(this.orbitOffset - deltaX * c.lookSensitivity);
    this.elevation = clamp(this.elevation + deltaY * c.lookSensitivity, c.minElevation, c.maxElevation);
    this.manualLookTimer = c.manualLookHold;
  }

  zoom(wheelDelta: number): void {
    if (wheelDelta === 0) return;
    const c = CONFIG.camera;
    this.desiredDistance = clamp(
      this.desiredDistance + wheelDelta * c.zoomSensitivity,
      c.minDistance,
      c.maxDistance,
    );
  }

  /** Instantly place the boom behind a car pose (startup, debug teleport). */
  snapTo(target: Vector3, targetYaw: number, collision: CollisionQuery): void {
    const c = CONFIG.camera;
    this.zoomedDistance = this.desiredDistance;
    this.collisionDistance = this.desiredDistance;
    this.aimPivot(target, targetYaw, true);
    this.yaw = targetYaw + Math.PI + this.orbitOffset;
    this.manualLookTimer = 0;
    this.shakeTime = 0;
    this.fov = c.fov;
    this.camera.fov = c.fov;
    this.camera.updateProjectionMatrix();
    this.initialized = true;
    this.placeCamera(0, collision, 0);
  }

  update(
    dt: number,
    target: Vector3,
    targetYaw: number,
    speed: number,
    nitroActive: boolean,
    lookBack: boolean,
    kerbImpact: number,
    collision: CollisionQuery,
  ): void {
    const c = CONFIG.camera;
    if (!this.initialized) this.snapTo(target, targetYaw, collision);

    if (dt > 0) {
      if (this.manualLookTimer > 0) this.manualLookTimer = Math.max(0, this.manualLookTimer - dt);

      const moving = Math.abs(speed) > c.recenterMinSpeed;
      if (moving && this.manualLookTimer <= 0) {
        this.orbitOffset = damp(this.orbitOffset, 0, c.recenterSharpness, dt);
      }

      // Holding look-back swings the boom in front of the car (i.e. camera yaw = car yaw).
      const desiredYaw = targetYaw + (lookBack ? 0 : Math.PI) + this.orbitOffset;
      const yawSharpness = lookBack ? 12 : c.yawFollowSharpness;
      this.yaw = dampAngle(this.yaw, desiredYaw, yawSharpness, dt);
      this.zoomedDistance = damp(this.zoomedDistance, this.desiredDistance, c.zoomSharpness, dt);

      const speedRatio = clamp(Math.abs(speed) / CONFIG.car.maxSpeed, 0, 1.15);
      const targetFov =
        c.fov + (nitroActive ? c.nitroFovKick : 0) + c.speedFovBoost * speedRatio;
      this.fov = damp(this.fov, targetFov, 4, dt);
    } else {
      this.yaw = targetYaw + (lookBack ? 0 : Math.PI) + this.orbitOffset;
    }

    const follow = 1 - Math.exp(-c.followSharpness * dt);
    this.aimPivot(target, targetYaw, dt === 0, follow);

    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.placeCamera(dt, collision, kerbImpact);
  }

  /** Copies the damped look-at pivot (used by the read-only debug API). */
  getPivot(out: Vector3): Vector3 {
    return out.copy(this.pivot);
  }

  dispose(): void {
    // No GPU resources are owned by the camera itself.
  }

  private aimPivot(target: Vector3, targetYaw: number, snap: boolean, follow = 1): void {
    const c = CONFIG.camera;
    // Zooming in shortens the look-ahead so the Hilux stays centred in frame
    // instead of sliding off the bottom; zooming out keeps the road view.
    const zoomSpan = Math.max(0.001, c.initialDistance - c.minDistance);
    const lookScale = clamp(
      0.15 + (0.85 * (this.zoomedDistance - c.minDistance)) / zoomSpan,
      0.15,
      1,
    );
    const lookAhead = c.lookAhead * lookScale;
    const x = target.x + Math.sin(targetYaw) * lookAhead;
    const y = target.y + c.targetHeight;
    const z = target.z + Math.cos(targetYaw) * lookAhead;
    if (snap) this.pivot.set(x, y, z);
    else {
      this.pivot.x = lerp(this.pivot.x, x, follow);
      this.pivot.y = lerp(this.pivot.y, y, follow);
      this.pivot.z = lerp(this.pivot.z, z, follow);
    }
  }

  private placeCamera(dt: number, collision: CollisionQuery, kerbImpact: number): void {
    const c = CONFIG.camera;
    const cosElevation = Math.cos(this.elevation);
    const dir = this.offsetDirection.set(
      Math.sin(this.yaw) * cosElevation,
      Math.sin(this.elevation),
      Math.cos(this.yaw) * cosElevation,
    );

    this.desiredPosition.copy(this.pivot).addScaledVector(dir, this.zoomedDistance);
    let allowedDistance = this.zoomedDistance;

    const hit = collision.raycastObstacles(this.pivot, this.desiredPosition);
    if (hit !== null) {
      allowedDistance = Math.min(
        allowedDistance,
        Math.max(c.minCollisionDistance, this.zoomedDistance * hit - c.obstacleMargin),
      );
    }

    // Pull the boom in front of terrain ridges between pivot and camera.
    const terrainSteps = 14;
    for (let i = 3; i <= terrainSteps; i++) {
      const distance = (this.zoomedDistance * i) / terrainSteps;
      this.probe.copy(this.pivot).addScaledVector(dir, distance);
      const clearance = collision.getGroundHeight(this.probe.x, this.probe.z) + c.groundClearance;
      if (this.probe.y < clearance) {
        const safeDistance = (this.zoomedDistance * (i - 1)) / terrainSteps - 0.15;
        allowedDistance = Math.min(
          allowedDistance,
          Math.max(c.minCollisionDistance, safeDistance),
        );
        break;
      }
    }

    if (allowedDistance < this.collisionDistance || dt === 0) {
      this.collisionDistance = allowedDistance;
    } else {
      this.collisionDistance = damp(
        this.collisionDistance,
        allowedDistance,
        c.collisionRecoverSharpness,
        dt,
      );
    }

    const distance = Math.min(this.collisionDistance, this.zoomedDistance);
    this.camera.position.copy(this.pivot).addScaledVector(dir, distance);

    const floor =
      collision.getGroundHeight(this.camera.position.x, this.camera.position.z) +
      c.groundClearance * 0.8;
    if (this.camera.position.y < floor) this.camera.position.y = floor;

    this.camera.lookAt(this.pivot);

    // Short deterministic kerb-strike shake layered on top of the look-at pose.
    this.shakeTime += dt;
    const shake = clamp(kerbImpact, 0, 1) * c.kerbShake;
    if (shake > 0.0002) {
      this.camera.position.x += Math.sin(this.shakeTime * 63) * shake;
      this.camera.position.y += Math.sin(this.shakeTime * 79 + 1.3) * shake * 0.7;
      this.camera.position.z += Math.sin(this.shakeTime * 57 + 2.1) * shake;
    }
  }
}
