import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { BoxCollider } from '../physics/CollisionWorld';
import { makeBoxCollider } from '../physics/carCollision';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { CRESCENT, EXTRA_STRAIGHTS, OUTER_RING, PARKWAY, PONDS, inTownSquare } from './Layout';
import { createSurfaceInfo, type Track } from './Track';

interface LampState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  broken: boolean;
  falling: boolean;
  angle: number;
  omega: number;
  axisX: number;
  axisZ: number;
  dirX: number;
  dirZ: number;
}

const BODY_COLOR = 0x1d2428;
const GLASS_COLOR = 0xffe3a8;

function translated(
  geometry: BufferGeometry,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  geometry.translate(x, y, z);
  return geometry;
}

/**
 * Cast-iron street lamps rendered as two InstancedMeshes (iron body + warm
 * glass lantern) so a whole town of lamps costs two draw calls. Each lamp also
 * owns a box collider; when the car touches it the collider is removed and the
 * lamp pivots over at its base with a short deterministic fall animation.
 */
export class BreakableLamps {
  readonly group = new Group();
  readonly colliders: BoxCollider[] = [];
  lampCount = 0;

  private readonly lamps: LampState[] = [];
  private readonly colliderById = new Map<string, number>();
  private readonly bodyMesh: InstancedMesh;
  private readonly glassMesh: InstancedMesh;
  private readonly bodyGeometry: BufferGeometry;
  private readonly glassGeometry: BufferGeometry;
  private readonly bodyMaterial: MeshStandardMaterial;
  private readonly glassMaterial: MeshBasicMaterial;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly quaternion = new Quaternion();
  private readonly yawQuaternion = new Quaternion();
  private readonly axisQuaternion = new Quaternion();
  private readonly axis = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);
  private brokenLampInstances: number[] = [];

  constructor(track: Track) {
    this.group.name = 'BreakableLamps';

    // ---- Shared lamp geometry (origin at base) -----------------------------
    const parts: BufferGeometry[] = [
      translated(new CylinderGeometry(0.2, 0.24, 0.55, 8), 0, 0.275, 0),
      translated(new CylinderGeometry(0.055, 0.08, 3.95, 6), 0, 2.5, 0),
      translated(new CylinderGeometry(0.11, 0.11, 0.1, 8), 0, 4.39, 0),
      translated(new BoxGeometry(0.32, 0.12, 0.32), 0, 4.45, 0),
      translated(new ConeGeometry(0.34, 0.3, 4), 0, 4.95, 0).rotateY(Math.PI / 4),
      translated(new CylinderGeometry(0.035, 0.035, 0.14, 6), 0, 5.17, 0),
    ];
    // Four thin corner posts framing the glass lantern.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push(
          translated(new BoxGeometry(0.035, 0.4, 0.035), sx * 0.135, 4.63, sz * 0.135),
        );
      }
    }
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error('Failed to build lamp geometry');
    this.bodyGeometry = merged;
    this.glassGeometry = translated(new BoxGeometry(0.23, 0.34, 0.23), 0, 4.63, 0);
    // ConeGeometry base sits on y=0 after translate? Center is at y; cone spans 4.8..5.1.
    this.bodyMaterial = new MeshStandardMaterial({
      color: BODY_COLOR,
      roughness: 0.58,
      metalness: 0.35,
      flatShading: true,
    });
    this.glassMaterial = new MeshBasicMaterial({ color: GLASS_COLOR, toneMapped: true });

    // ---- Sites -------------------------------------------------------------
    const sites = this.collectSites(track);
    this.lampCount = sites.length;
    this.bodyMesh = new InstancedMesh(this.bodyGeometry, this.bodyMaterial, Math.max(1, sites.length));
    this.glassMesh = new InstancedMesh(this.glassGeometry, this.glassMaterial, Math.max(1, sites.length));
    this.bodyMesh.name = 'LampBodies';
    this.glassMesh.name = 'LampGlass';
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.glassMesh.castShadow = false;
    this.bodyMesh.frustumCulled = false;
    this.glassMesh.frustumCulled = false;
    this.bodyMesh.count = sites.length;
    this.glassMesh.count = sites.length;

    sites.forEach((site, index) => {
      const yaw = site.yaw ?? ((index * 1.37) % (Math.PI * 2));
      const state: LampState = {
        x: site.x,
        y: site.y,
        z: site.z,
        yaw,
        broken: false,
        falling: false,
        angle: 0,
        omega: 0,
        axisX: 0,
        axisZ: 0,
        dirX: 0,
        dirZ: 0,
      };
      this.lamps.push(state);
      const collider = makeBoxCollider(
        `lamp-${index}`,
        site.x,
        site.z,
        0.17,
        0.17,
        0,
        site.y,
        site.y + 5.3,
      );
      this.colliders.push(collider);
      this.colliderById.set(collider.id, index);
      this.writeMatrix(index, state);
    });
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.glassMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.bodyMesh, this.glassMesh);
  }

  get brokenCount(): number {
    return this.brokenLampInstances.length;
  }

  /** Breaks the lamp for a collider id; returns true when a lamp was hit. */
  breakFromCollider(colliderId: string, dirX = 0, dirZ = 0): boolean {
    const index = this.colliderById.get(colliderId);
    if (index === undefined) return false;
    const lamp = this.lamps[index]!;
    if (lamp.broken) return false;
    lamp.broken = true;
    lamp.falling = true;
    let dx = dirX;
    let dz = dirZ;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) {
      // No momentum (e.g. nudged while stationary): topple away from the road.
      dx = lamp.x;
      dz = lamp.z - 55;
      const fallback = Math.hypot(dx, dz);
      if (fallback < 0.1) {
        dx = 1;
        dz = 0;
      } else {
        dx /= fallback;
        dz /= fallback;
      }
    } else {
      dx /= length;
      dz /= length;
    }
    lamp.dirX = dx;
    lamp.dirZ = dz;
    // Rotation axis = Y × d so the pole tips over toward d.
    lamp.axisX = dz;
    lamp.axisZ = -dx;
    lamp.angle = 0.02;
    lamp.omega = 3.1;
    this.brokenLampInstances.push(index);
    this.writeMatrix(index, lamp);
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.glassMesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  /** Advances falling lamps. Called from the fixed simulation step. */
  fixedUpdate(dt: number): void {
    if (this.brokenLampInstances.length === 0) return;
    let dirty = false;
    for (const index of this.brokenLampInstances) {
      const lamp = this.lamps[index]!;
      if (!lamp.falling) continue;
      lamp.omega += 5.8 * dt;
      lamp.angle += lamp.omega * dt;
      if (lamp.angle >= Math.PI / 2) {
        lamp.angle = Math.PI / 2;
        // One small ground bounce, then settle flat.
        if (lamp.omega > 1.6) {
          lamp.omega = -lamp.omega * 0.22;
        } else {
          lamp.omega = 0;
          lamp.falling = false;
        }
      } else if (lamp.angle < 0 && lamp.omega < 0) {
        lamp.angle = 0;
        lamp.omega = 0;
        lamp.falling = false;
      }
      this.writeMatrix(index, lamp);
      dirty = true;
    }
    if (dirty) {
      this.bodyMesh.instanceMatrix.needsUpdate = true;
      this.glassMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.bodyGeometry.dispose();
    this.glassGeometry.dispose();
    this.bodyMaterial.dispose();
    this.glassMaterial.dispose();
    this.bodyMesh.dispose();
    this.glassMesh.dispose();
    this.group.removeFromParent();
    this.group.clear();
    this.colliders.length = 0;
    this.lamps.length = 0;
    this.colliderById.clear();
    this.brokenLampInstances = [];
  }

  private writeMatrix(index: number, lamp: LampState): void {
    if (lamp.angle > 0) {
      this.axis.set(lamp.axisX, 0, lamp.axisZ);
      this.axisQuaternion.setFromAxisAngle(this.axis, lamp.angle);
      this.yawQuaternion.setFromAxisAngle(new Vector3(0, 1, 0), lamp.yaw);
      this.quaternion.copy(this.axisQuaternion).multiply(this.yawQuaternion);
      const drop = Math.sin(lamp.angle);
      this.position.set(
        lamp.x + lamp.dirX * drop * 0.35,
        lamp.y + drop * 0.16,
        lamp.z + lamp.dirZ * drop * 0.35,
      );
    } else {
      this.yawQuaternion.setFromAxisAngle(new Vector3(0, 1, 0), lamp.yaw);
      this.quaternion.copy(this.yawQuaternion);
      this.position.set(lamp.x, lamp.y, lamp.z);
    }
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.bodyMesh.setMatrixAt(index, this.matrix);
    this.glassMesh.setMatrixAt(index, this.matrix);
  }

  private collectSites(track: Track): Array<{ x: number; z: number; y: number; yaw?: number }> {
    const sites: Array<{ x: number; z: number; y: number; yaw?: number }> = [];
    const info = createSurfaceInfo();

    const tryAdd = (x: number, z: number): void => {
      if (Math.hypot(x, z) > CONFIG.world.boundaryRadius - 4) return;
      track.surfaceInfoAt(x, z, info);
      if (info.surface === 'road') return;
      if (inTownSquare(x, z)) return;
      // Skip water basins / canal bed (deeply depressed grass heights).
      if (info.surface === 'grass' && info.height < track.groundY - 0.16) return;
      for (const site of sites) {
        if ((site.x - x) * (site.x - x) + (site.z - z) * (site.z - z) < 2.2 * 2.2) return;
      }
      sites.push({ x, z, y: info.height });
    };

    // Grid streets: both pavements, spaced along every edge.
    const { halfWidth, kerbWidth } = CONFIG.track;
    const lateral = halfWidth + kerbWidth + 0.42;
    for (const edge of track.edges) {
      for (const side of [-1, 1] as const) {
        for (let along = 7; along <= edge.length - 7; along += 17.5) {
          const x = edge.ax + edge.dirX * along + edge.rightX * side * lateral;
          const z = edge.az + edge.dirZ * along + edge.rightZ * side * lateral;
          tryAdd(x, z);
        }
      }
    }

    // Crescent boulevard: both kerb lines following the curve.
    const outerR = CRESCENT.radius + CRESCENT.halfWidth + CRESCENT.kerbWidth + 0.42;
    const innerR = CRESCENT.radius - CRESCENT.halfWidth - CRESCENT.kerbWidth - 0.42;
    const start = 0.36;
    const end = Math.PI - 0.36;
    const steps = 13;
    for (let i = 0; i <= steps; i++) {
      const angle = start + ((end - start) * i) / steps;
      for (const r of [outerR, innerR]) {
        tryAdd(
          CRESCENT.cx + Math.cos(angle) * r,
          CRESCENT.cz + Math.sin(angle) * r,
        );
      }
    }

    // Town square perimeter.
    for (const x of [-16.6, 16.6]) {
      for (const z of [11.5, 23.5, 36]) {
        tryAdd(x, z);
      }
    }

    // Outer avenues, drives and the ring boulevard.
    for (const def of EXTRA_STRAIGHTS) {
      const dx = def.bx - def.ax;
      const dz = def.bz - def.az;
      const len = Math.hypot(dx, dz);
      const dirX = dx / len;
      const dirZ = dz / len;
      const rightX = -dirZ;
      const rightZ = dirX;
      const lateral = def.halfWidth + def.kerbWidth + 0.42;
      const step = def.id.startsWith('avenue-') ? 20 : 15;
      for (let along = 8; along <= len - 6; along += step) {
        for (const side of [-1, 1] as const) {
          tryAdd(
            def.ax + dirX * along + rightX * side * lateral,
            def.az + dirZ * along + rightZ * side * lateral,
          );
        }
      }
    }
    for (const ring of [OUTER_RING, PARKWAY]) {
      const ringOuter = ring.radius + ring.halfWidth + ring.kerbWidth + 0.42;
      const ringInner = ring.radius - ring.halfWidth - ring.kerbWidth - 0.42;
      const ringSteps = ring.radius > 300 ? 96 : 44;
      for (let i = 0; i < ringSteps; i++) {
        const angle = (i / ringSteps) * Math.PI * 2;
        const r = i % 2 === 0 ? ringOuter : ringInner;
        tryAdd(Math.cos(angle) * r, Math.sin(angle) * r);
      }
    }
    // Pond park lamps.
    for (const pond of PONDS) {
      for (const [angle, extra] of [
        [0.5, 10],
        [2.1, 11],
        [3.8, 10],
        [5.2, 11],
      ] as const) {
        tryAdd(
          pond.x + Math.cos(angle) * (pond.r + extra),
          pond.z + Math.sin(angle) * (pond.r + extra),
        );
      }
    }

    // Landmark forecourts and Riny Park.
    for (const [x, z] of [
      [116, 18], [134, 18], // hospital forecourt
      [-128, 18], [-110, 18], // school forecourt
      [-38, -136], [-38, -152], // academy forecourt
      [25, -108], [25, -116], // park entrance
      [62, -116], [52, -148], // Riny Park
    ] as const) {
      tryAdd(x, z);
    }

    // Central park behind the Town Hall.
    for (const [x, z] of [
      [-6.2, -11],
      [6.2, -11],
      [-6.2, -24],
      [6.2, -24],
    ] as const) {
      tryAdd(x, z);
    }

    return sites;
  }
}
