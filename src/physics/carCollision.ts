import type { BoxCollider } from './CollisionWorld.ts';
import type { CityBounds } from '../world/Layout.ts';

export interface CarKinematics {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
}

export interface CarCollisionTuning {
  restitution: number;
  tangentialFriction: number;
  frictionMax: number;
  yawFactor: number;
  maxYawKick: number;
  slop: number;
}

export interface CarCollisionResponse {
  hit: boolean;
  /** Number of impulse-producing impacts (used for crash audio/camera feedback). */
  hits: number;
  impactSpeed: number;
  normalX: number;
  normalZ: number;
  yawKick: number;
  /** Collider ids that produced an impulse this step (e.g. lamp-12, terrace-0-left). */
  hitIds: string[];
}

export function createCollisionResponse(): CarCollisionResponse {
  return { hit: false, hits: 0, impactSpeed: 0, normalX: 0, normalZ: 0, yawKick: 0, hitIds: [] };
}

/** Creates an oriented box collider from a centre, half extents and Y rotation. */
export function makeBoxCollider(
  id: string,
  centerX: number,
  centerZ: number,
  halfWidth: number,
  halfDepth: number,
  rotation: number,
  minY: number,
  maxY: number,
): BoxCollider {
  return {
    id,
    centerX,
    centerZ,
    halfWidth,
    halfDepth,
    rotation,
    cosRotation: Math.cos(rotation),
    sinRotation: Math.sin(rotation),
    minY,
    maxY,
  };
}

function applyImpact(
  k: CarKinematics,
  nx: number,
  nz: number,
  rx: number,
  rz: number,
  tuning: CarCollisionTuning,
  out: CarCollisionResponse,
  colliderId: string,
): void {
  const vn = k.vx * nx + k.vz * nz;
  if (vn >= 0) return; // already moving away from the obstacle
  const impact = -vn;
  const tx = -nz;
  const tz = nx;
  const vt = k.vx * tx + k.vz * tz;
  const frictionLoss = Math.min(tuning.frictionMax, impact * tuning.tangentialFriction);
  const newVt = vt * (1 - frictionLoss);
  const newVn = impact * tuning.restitution;
  k.vx = nx * newVn + tx * newVt;
  k.vz = nz * newVn + tz * newVt;

  // Off-centre impacts twist the car: cross(r, n) is the yaw torque arm.
  const cross = rz * nx - rx * nz;
  const rawKick = cross * impact * tuning.yawFactor;
  let kick = Math.max(-tuning.maxYawKick, Math.min(tuning.maxYawKick, rawKick));
  const remaining = tuning.maxYawKick * 1.35 - Math.abs(out.yawKick);
  if (remaining <= 0) kick = 0;
  else if (Math.abs(kick) > remaining) kick = Math.sign(kick) * remaining;
  k.yaw += kick;
  out.yawKick += kick;

  out.hit = true;
  out.hits += 1;
  out.impactSpeed = Math.max(out.impactSpeed, impact);
  out.normalX = nx;
  out.normalZ = nz;
  out.hitIds.push(colliderId);
}

/**
 * Resolves a car OBB against static OBB obstacles and the circular map boundary.
 * Uses Separating Axis Theorem for box-vs-box overlap, pushes the car out along
 * the minimum translation vector, reflects the normal velocity and adds a yaw
 * kick proportional to impact speed and the offset of the contact point.
 * Pure function: no Three.js or DOM dependencies, so it is unit tested in Node.
 */
export function resolveCarCollisions(
  k: CarKinematics,
  halfWidth: number,
  halfLength: number,
  boxes: readonly BoxCollider[],
  bounds: CityBounds,
  tuning: CarCollisionTuning,
  out: CarCollisionResponse,
): void {
  out.hit = false;
  out.hits = 0;
  out.impactSpeed = 0;
  out.normalX = 0;
  out.normalZ = 0;
  out.yawKick = 0;
  out.hitIds.length = 0;

  const maxPasses = 3;
  for (let pass = 0; pass < maxPasses; pass++) {
    let any = false;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i]!;
      if (box.minY !== undefined && box.maxY !== undefined && box.maxY - box.minY < 0.15) continue;

      const fx = Math.sin(k.yaw);
      const fz = Math.cos(k.yaw);
      const rxx = -Math.cos(k.yaw);
      const rxz = Math.sin(k.yaw);
      const ux = box.cosRotation;
      const uz = -box.sinRotation;
      const vx = box.sinRotation;
      const vz = box.cosRotation;
      const dx = k.x - box.centerX;
      const dz = k.z - box.centerZ;

      // Cheap broad-phase reject using bounding radii.
      const maxReach = Math.hypot(halfWidth, halfLength) + Math.hypot(box.halfWidth, box.halfDepth);
      if (dx * dx + dz * dz > maxReach * maxReach) continue;

      let minOverlap = Infinity;
      let nx = 0;
      let nz = 0;
      let separated = false;

      for (let axisIndex = 0; axisIndex < 4; axisIndex++) {
        let ax: number;
        let az: number;
        if (axisIndex === 0) {
          ax = fx;
          az = fz;
        } else if (axisIndex === 1) {
          ax = rxx;
          az = rxz;
        } else if (axisIndex === 2) {
          ax = ux;
          az = uz;
        } else {
          ax = vx;
          az = vz;
        }

        const carRadius =
          halfLength * Math.abs(fx * ax + fz * az) + halfWidth * Math.abs(rxx * ax + rxz * az);
        const boxRadius =
          box.halfWidth * Math.abs(ux * ax + uz * az) + box.halfDepth * Math.abs(vx * ax + vz * az);
        const distance = dx * ax + dz * az;
        const overlap = carRadius + boxRadius - Math.abs(distance);
        if (overlap <= 0) {
          separated = true;
          break;
        }
        if (overlap < minOverlap) {
          minOverlap = overlap;
          const sign = distance >= 0 ? 1 : -1;
          nx = ax * sign;
          nz = az * sign;
        }
      }

      if (separated) continue;
      any = true;

      // Push out along the minimum translation vector.
      k.x += nx * (minOverlap + tuning.slop);
      k.z += nz * (minOverlap + tuning.slop);

      // Support corner opposite the normal. The alignment factor fades the lever
      // arm out for flat face-on hits (e.g. straight into a wall) so the car
      // only twists from oblique or corner impacts, never from a square hit.
      const leftX = Math.cos(k.yaw);
      const leftZ = -Math.sin(k.yaw);
      const dotLeft = leftX * nx + leftZ * nz;
      const dotForward = fx * nx + fz * nz;
      const alignLeft = Math.min(1, Math.abs(dotLeft) / 0.25);
      const alignForward = Math.min(1, Math.abs(dotForward) / 0.25);
      const lx = -Math.sign(dotLeft || 1) * halfWidth * alignLeft;
      const lz = -Math.sign(dotForward || 1) * halfLength * alignForward;
      const contactX = leftX * lx + fx * lz;
      const contactZ = leftZ * lx + fz * lz;
      applyImpact(k, nx, nz, contactX, contactZ, tuning, out, box.id);
    }

    // Rectangular city limits: all four car corners must stay inside the bounds.
    const cosYaw = Math.cos(k.yaw);
    const sinYaw = Math.sin(k.yaw);
    let worstPen = 0;
    let boundNx = 0;
    let boundNz = 0;
    let boundRx = 0;
    let boundRz = 0;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rx = cosYaw * sx * halfWidth + sinYaw * sz * halfLength;
        const rz = -sinYaw * sx * halfWidth + cosYaw * sz * halfLength;
        const cx = k.x + rx;
        const cz = k.z + rz;
        const checks: Array<[number, number, number]> = [
          [bounds.minX - cx, 1, 0],
          [cx - bounds.maxX, -1, 0],
          [bounds.minZ - cz, 0, 1],
          [cz - bounds.maxZ, 0, -1],
        ];
        for (const [pen, nx, nz] of checks) {
          if (pen > worstPen) {
            worstPen = pen;
            boundNx = nx;
            boundNz = nz;
            boundRx = rx;
            boundRz = rz;
          }
        }
      }
    }
    if (worstPen > 0) {
      any = true;
      k.x += boundNx * (worstPen + tuning.slop);
      k.z += boundNz * (worstPen + tuning.slop);
      applyImpact(k, boundNx, boundNz, boundRx, boundRz, tuning, out, 'map-boundary');
    }

    if (!any) break;
  }
}
