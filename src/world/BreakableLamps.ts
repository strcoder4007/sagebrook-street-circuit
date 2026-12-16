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
import { LAYOUT_SCALE, PARKS, ROUNDABOUTS, inLake, insideCity } from './Layout';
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

    const scale = LAYOUT_SCALE;
    const minSpacing = 2.2 * scale;
    const tryAdd = (x: number, z: number): void => {
      if (!insideCity(x, z, 4 * scale)) return;
      if (inLake(x, z, 1.0 * scale)) return;
      track.surfaceInfoAt(x, z, info);
      if (info.surface === 'road') return;
      for (const site of sites) {
        if ((site.x - x) * (site.x - x) + (site.z - z) * (site.z - z) < minSpacing * minSpacing) return;
      }
      sites.push({ x, z, y: info.height });
    };

    // Street lamps along both kerbs of every traced road.
    for (const edge of track.edges) {
      const lateral = edge.halfWidth + edge.kerbWidth + 0.42 * scale;
      for (const side of [-1, 1] as const) {
        if (edge.length < 20 * scale) continue;
        for (let along = 9 * scale; along <= edge.length - 9 * scale; along += 38 * scale) {
          const x = edge.ax + edge.dirX * along + edge.rightX * side * lateral;
          const z = edge.az + edge.dirZ * along + edge.rightZ * side * lateral;
          tryAdd(x, z);
        }
      }
    }

    // Roundabout perimeter lamps.
    for (const rb of ROUNDABOUTS) {
      const r = rb.radius + rb.halfWidth + rb.kerbWidth + 0.5;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        tryAdd(rb.x + Math.cos(a) * r, rb.z + Math.sin(a) * r);
      }
    }

    // Park path lamps.
    for (const park of PARKS) {
      const cx = (park.minX + park.maxX) / 2;
      const cz = (park.minZ + park.maxZ) / 2;
      tryAdd(cx - 3.2, cz - 3.2);
      tryAdd(cx + 3.2, cz - 3.2);
      tryAdd(cx - 3.2, cz + 3.2);
      tryAdd(cx + 3.2, cz + 3.2);
      tryAdd(cx, park.minZ + 4.5);
    }

    // Keep only 10% of lamp posts (every 10th site) for a much sparser streetscape.
    return sites.filter((_, index) => index % 10 === 0);
  }
}
