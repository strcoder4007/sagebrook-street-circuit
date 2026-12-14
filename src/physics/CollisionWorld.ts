import type { Vector3 } from 'three';

/**
 * Oriented bounding box used for camera obstacle queries (terrace rows).
 * The car's road confinement is handled separately by Track's centerline.
 */
export interface BoxCollider {
  id: string;
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  /** Rotation around Y in radians. */
  rotation: number;
  cosRotation: number;
  sinRotation: number;
  minY: number;
  maxY: number;
}

/**
 * The collision surface camera and gameplay systems depend on. A physics
 * engine adapter can implement this interface without touching the camera.
 */
export interface CollisionQuery {
  getGroundHeight(x: number, z: number): number;
  /** Returns the fraction [0, 1] of the first obstacle hit, or null. */
  raycastObstacles(origin: Vector3, target: Vector3): number | null;
}

/** Lightweight static obstacle world: terrain height sampler plus oriented boxes. */
export class CollisionWorld implements CollisionQuery {
  private readonly boxes: BoxCollider[] = [];
  private readonly groundSampler: (x: number, z: number) => number;

  constructor(groundSampler: (x: number, z: number) => number) {
    this.groundSampler = groundSampler;
  }

  addBox(box: BoxCollider): void {
    this.boxes.push(box);
  }

  getBoxes(): readonly BoxCollider[] {
    return this.boxes;
  }

  clear(): void {
    this.boxes.length = 0;
  }

  getGroundHeight(x: number, z: number): number {
    return this.groundSampler(x, z);
  }

  raycastObstacles(origin: Vector3, target: Vector3): number | null {
    let nearest: number | null = null;

    for (let i = 0; i < this.boxes.length; i++) {
      const box = this.boxes[i]!;
      const cos = box.cosRotation;
      const sin = box.sinRotation;

      // Ray in box-local XZ coordinates, keeping world Y.
      const rox = origin.x - box.centerX;
      const roz = origin.z - box.centerZ;
      const rtx = target.x - box.centerX;
      const rtz = target.z - box.centerZ;
      const ox = rox * cos - roz * sin;
      const oz = rox * sin + roz * cos;
      const dx = rtx * cos - rtz * sin - ox;
      const dz = rtx * sin + rtz * cos - oz;
      const dy = target.y - origin.y;
      const oy = origin.y;

      let tMin = 0;
      let tMax = 1;

      // X slab
      if (Math.abs(dx) < 1e-9) {
        if (ox < -box.halfWidth || ox > box.halfWidth) continue;
      } else {
        let t1 = (-box.halfWidth - ox) / dx;
        let t2 = (box.halfWidth - ox) / dx;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      // Y slab
      if (Math.abs(dy) < 1e-9) {
        if (oy < box.minY || oy > box.maxY) continue;
      } else {
        let t1 = (box.minY - oy) / dy;
        let t2 = (box.maxY - oy) / dy;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      // Z slab
      if (Math.abs(dz) < 1e-9) {
        if (oz < -box.halfDepth || oz > box.halfDepth) continue;
      } else {
        let t1 = (-box.halfDepth - oz) / dz;
        let t2 = (box.halfDepth - oz) / dz;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }

      if (nearest === null || tMin < nearest) nearest = tMin;
    }

    return nearest;
  }
}
