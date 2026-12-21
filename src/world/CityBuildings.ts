import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  BoxGeometry,
  SRGBColorSpace,
  type ColorRepresentation,
  type Material,
  type Object3D,
} from 'three';
import { makeBoxCollider } from '../physics/carCollision';
import type { BoxCollider } from '../physics/CollisionWorld';
import { mergeStaticGroup } from '../utils/StaticMerge';
import {
  CITY_BOUNDS,
  CLUSTERS,
  LANDMARKS,
  LAKE_SHORE,
  MAP_SCALE,
  PARKS,
  ROADS,
  ROUNDABOUTS,
  clusterAt,
  distanceToSegment,
  inLake,
  mapX,
  mapZ,
  swX,
  swZ,
  type LandmarkDef,
  type ParkDef,
} from './Layout';
import { westElevationAt } from './Terrain';
import { MAP_BUILDINGS } from './mapBuildings';
import { SW_BUILDINGS } from './swBuildings';
import type { Track } from './Track';

interface SignSpec {
  text: string;
  sub?: string;
  background: string;
  foreground: string;
  border?: string;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  draw(ctx, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createPrismGeometry(): BufferGeometry {
  const positions = new Float32Array([
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5,
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5,
    -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5,
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5,
    -0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Shared geometry/material kit for all city buildings, parks and landmarks. */
class CityKit {
  readonly box = new BoxGeometry(1, 1, 1);
  readonly plane = new PlaneGeometry(1, 1);
  readonly cylinder = new CylinderGeometry(1, 1, 1, 10);
  readonly cone = new ConeGeometry(1, 1, 8);
  readonly prism = createPrismGeometry();

  readonly disposables: Array<{ dispose(): void }> = [];
  private readonly geometries: BufferGeometry[] = [this.box, this.plane, this.cylinder, this.cone, this.prism];
  private readonly materials = new Map<string, MeshStandardMaterial>();

  sign(spec: SignSpec): MeshBasicMaterial {
    const texture = makeCanvasTexture(768, 160, (ctx, w, h) => {
      ctx.fillStyle = spec.background;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = spec.border ?? spec.foreground;
      ctx.lineWidth = 7;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = spec.foreground;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let titleSize = spec.sub ? 58 : 68;
      do {
        ctx.font = `700 ${titleSize}px Georgia, "Times New Roman", serif`;
        titleSize -= 3;
      } while (ctx.measureText(spec.text).width > w - 76 && titleSize > 24);
      ctx.fillText(spec.text, w / 2, spec.sub ? 62 : 84);
      if (spec.sub) {
        let subSize = 29;
        do {
          ctx.font = `600 ${subSize}px "Avenir Next", "Segoe UI", Arial, sans-serif`;
          subSize -= 1;
        } while (ctx.measureText(spec.sub).width > w - 96 && subSize > 12);
        ctx.fillText(spec.sub, w / 2, 124);
      }
    });
    const material = new MeshBasicMaterial({ map: texture, toneMapped: true });
    this.disposables.push(texture, material);
    return material;
  }

  material(color: ColorRepresentation, roughness = 0.88, metalness = 0): MeshStandardMaterial {
    const key = `${String(color)}:${roughness}:${metalness}`;
    let mat = this.materials.get(key);
    if (!mat) {
      mat = new MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
      this.materials.set(key, mat);
    }
    return mat;
  }

  addBox(
    parent: Object3D,
    mat: Material,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rotationY = 0,
    rotationZ = 0,
    rotationX = 0,
    castShadow = true,
  ): Mesh {
    const mesh = new Mesh(this.box, mat);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rotationX, rotationY, rotationZ);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addCylinder(
    parent: Object3D,
    mat: Material,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotationY = 0,
  ): Mesh {
    const mesh = new Mesh(this.cylinder, mat);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addCone(
    parent: Object3D,
    mat: Material,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotationY = Math.PI / 4,
  ): Mesh {
    const mesh = new Mesh(this.cone, mat);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addPrism(
    parent: Object3D,
    mat: Material,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rotationY = 0,
  ): Mesh {
    const mesh = new Mesh(this.prism, mat);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addPlane(
    parent: Object3D,
    mat: Material,
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rotationY = 0,
    rotationX = 0,
    rotationZ = 0,
    receiveShadow = false,
  ): Mesh {
    const mesh = new Mesh(this.plane, mat);
    mesh.scale.set(width, height, 1);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rotationX, rotationY, rotationZ);
    mesh.castShadow = false;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    for (const item of this.disposables) item.dispose();
    this.disposables.length = 0;
  }
}

export interface ReservedBox {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  rotation: number;
}

const HOUSE_WALLS = [0xdfd8ba, 0xe9dfc4, 0xd7ceb6, 0xccc0af, 0xe3c9ab, 0xefe9db, 0xcdd2bd, 0xd9c6a8, 0xd8d4b6, 0xe5d3b3] as const;
const HOUSE_TRIMS = [0x7a4a32, 0x6e3d2d, 0xf2ede0, 0x8a5a3e, 0x9b6b4f, 0xb7a58c] as const;
const HOUSE_ROOFS = [0xb8b3a8, 0xc4beb2, 0xa8a397, 0xcfc9bd] as const;

function hashSeed(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Riny Land city district traced from the reference map:
 * - ten named neighbourhood parks with lawns, signs and planted borders,
 * - signposted landmarks (NHAI office, Saumya's Sugarplum, Solarova Energy,
 *   Henry Harvin, HP Children's Academy, Bharat Mata Mandir, Complex (formerly 7Taxi), Sahara Sunset Point, F.F.P. Play School, Lake View Studio, Sahara Estate Cricket Ground, Sahara Estate Lake View Club & Hotel, Lake View Swimming Pool),
 * - hundreds of low-rise residential and commercial buildings placed on the
 *   exact footprints from the reference map,
 * - the south-west roundabout planter.
 */
export class CityDistrict {
  readonly group = new Group();
  readonly colliders: BoxCollider[] = [];
  readonly cameraColliders: BoxCollider[] = [];
  readonly reservedBoxes: ReservedBox[] = [];
  readonly reservedCircles: Array<{ x: number; z: number; r: number }> = [];
  readonly geometries: BufferGeometry[] = [];

  private readonly kit = new CityKit();
  private readonly track: Track;
  private colliderSerial = 0;

  constructor(track: Track) {
    this.group.name = 'CityDistrict';
    this.track = track;

    this.buildParks();
    this.buildLandmarks();
    this.buildClusterBanners();
    this.buildMapBuildings();
    this.buildClusterInfill();
    this.buildLake();
    this.buildRoundaboutPlanters();

    this.geometries.push(...mergeStaticGroup(this.group));
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.length = 0;
    this.kit.dispose();
    this.colliders.length = 0;
    this.cameraColliders.length = 0;
    this.reservedBoxes.length = 0;
    this.reservedCircles.length = 0;
    this.group.removeFromParent();
    this.group.clear();
  }

  private addCollider(
    id: string,
    x: number,
    z: number,
    halfWidth: number,
    halfDepth: number,
    rotation: number,
    baseY: number,
    topY: number,
    reserve = true,
    blocksCamera = true,
  ): void {
    this.colliderSerial += 1;
    const collider = makeBoxCollider(
      `${id}-${this.colliderSerial}`,
      x,
      z,
      halfWidth,
      halfDepth,
      rotation,
      baseY,
      topY,
    );
    this.colliders.push(collider);
    if (blocksCamera) this.cameraColliders.push(collider);
    if (reserve) this.reservedBoxes.push({ x, z, halfWidth, halfDepth, rotation });
  }

  private nearestRoad(x: number, z: number): {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    px: number;
    pz: number;
    distance: number;
    full: number;
  } | null {
    let best: {
      ax: number;
      az: number;
      bx: number;
      bz: number;
      px: number;
      pz: number;
      distance: number;
      full: number;
    } | null = null;
    for (const road of ROADS) {
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz);
      if (!best || d.distance < best.distance) {
        best = {
          ax: road.ax,
          az: road.az,
          bx: road.bx,
          bz: road.bz,
          px: road.ax + (road.bx - road.ax) * d.t,
          pz: road.az + (road.bz - road.az) * d.t,
          distance: d.distance,
          full: road.halfWidth + road.kerbWidth + road.sidewalkWidth,
        };
      }
    }
    return best;
  }

  /** Nudge a building along its road normal until it sits just behind the pavement. */
  private snapTowardRoad(x: number, z: number, halfW: number, halfD: number, maxShift = 12): { x: number; z: number } {
    const road = this.nearestRoad(x, z);
    if (!road || road.distance < 0.01) return { x, z };
    const vx = x - road.px;
    const vz = z - road.pz;
    const len = Math.hypot(vx, vz);
    if (len < 0.01) return { x, z };
    const dirX = vx / len;
    const dirZ = vz / len;
    const extent = Math.abs(dirX) * halfW + Math.abs(dirZ) * halfD;
    const desired = road.full + extent + 0.55;
    const delta = len - desired;
    if (Math.abs(delta) <= 0.05) return { x, z };
    const move = Math.min(maxShift, Math.abs(delta));
    // Positive delta pulls toward the road; negative delta pushes a too-close building back.
    const moveX = delta > 0 ? -dirX : dirX;
    const moveZ = delta > 0 ? -dirZ : dirZ;
    for (const amount of [move, move * 0.5, move * 0.25]) {
      const nx = x + moveX * amount;
      const nz = z + moveZ * amount;
      if (nx - halfW < CITY_BOUNDS.minX + 0.6 || nx + halfW > CITY_BOUNDS.maxX - 0.6) continue;
      if (nz - halfD < CITY_BOUNDS.minZ + 0.6 || nz + halfD > CITY_BOUNDS.maxZ - 0.6) continue;
      if (!this.footprintClear(nx, nz, halfW, halfD, 0.08)) continue;
      if (this.overlapsCollider(nx, nz, halfW, halfD, 0.2)) continue;
      return { x: nx, z: nz };
    }
    return { x, z };
  }

  /** True when a road centerline passes within `clearance` of an oriented box, including its rounded ends. */
  private segmentNearObb(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    halfW: number,
    halfD: number,
    cos: number,
    sin: number,
    clearance: number,
  ): boolean {
    const x0 = (ax - cx) * cos - (az - cz) * sin;
    const z0 = (ax - cx) * sin + (az - cz) * cos;
    const x1 = (bx - cx) * cos - (bz - cz) * sin;
    const z1 = (bx - cx) * sin + (bz - cz) * cos;
    const dx = x1 - x0;
    const dz = z1 - z0;
    // Liang-Barsky segment-vs-box clip: zero distance when the segment crosses the box.
    let t0 = 0;
    let t1 = 1;
    let hitsBox = true;
    const clip = (p: number, q: number): boolean => {
      if (Math.abs(p) < 1e-9) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    };
    hitsBox =
      clip(-dx, x0 + halfW) &&
      clip(dx, halfW - x0) &&
      clip(-dz, z0 + halfD) &&
      clip(dz, halfD - z0) &&
      t0 <= t1;
    if (hitsBox) return true;
    const pointRectDist = (px: number, pz: number): number => {
      const ox = Math.max(Math.abs(px) - halfW, 0);
      const oz = Math.max(Math.abs(pz) - halfD, 0);
      return Math.hypot(ox, oz);
    };
    const pointSegmentDist = (px: number, pz: number): number => {
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / len2)) : 0;
      return Math.hypot(px - (x0 + dx * t), pz - (z0 + dz * t));
    };
    let dist = Math.min(pointRectDist(x0, z0), pointRectDist(x1, z1));
    for (const sx of [-halfW, halfW]) {
      for (const sz of [-halfD, halfD]) {
        const d = pointSegmentDist(sx, sz);
        if (d < dist) dist = d;
      }
    }
    return dist <= clearance;
  }

  /** Footprint clearance test used to guarantee buildings never touch streets or parks. */
  private footprintClear(
    x: number,
    z: number,
    halfW: number,
    halfD: number,
    margin = 0.15,
    rotation = 0,
  ): boolean {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    for (const road of ROADS) {
      const corridor = road.halfWidth + road.kerbWidth + road.sidewalkWidth;
      if (
        this.segmentNearObb(
          road.ax,
          road.az,
          road.bx,
          road.bz,
          x,
          z,
          halfW,
          halfD,
          cos,
          sin,
          corridor + margin,
        )
      ) {
        return false;
      }
    }
    for (const rb of ROUNDABOUTS) {
      const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
      const dx = rb.x - x;
      const dz = rb.z - z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const qx = Math.max(Math.abs(lx) - halfW, 0);
      const qz = Math.max(Math.abs(lz) - halfD, 0);
      if (qx * qx + qz * qz < (outer + margin) * (outer + margin)) return false;
    }
    const worldHalfX = Math.abs(cos) * halfW + Math.abs(sin) * halfD;
    const worldHalfZ = Math.abs(sin) * halfW + Math.abs(cos) * halfD;
    for (const park of PARKS) {
      if (
        x + worldHalfX > park.minX - margin &&
        x - worldHalfX < park.maxX + margin &&
        z + worldHalfZ > park.minZ - margin &&
        z - worldHalfZ < park.maxZ + margin
      ) {
        return false;
      }
    }
    const lakeMargin = margin + 0.6;
    if (
      inLake(x - worldHalfX, z - worldHalfZ, lakeMargin) ||
      inLake(x + worldHalfX, z - worldHalfZ, lakeMargin) ||
      inLake(x - worldHalfX, z + worldHalfZ, lakeMargin) ||
      inLake(x + worldHalfX, z + worldHalfZ, lakeMargin)
    ) {
      return false;
    }
    return true;
  }

  // ---- Parks ---------------------------------------------------------------

  private parkSignWidth(park: ParkDef): number {
    return Math.min(7.2, Math.max(4.8, (park.maxX - park.minX) * 0.55));
  }

  private buildParks(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const lawnShaded = kit.material(0x7db064, 0.96);
    const lawnPlain = kit.material(0x6f9d58, 0.96);
    const pathMat = kit.material(0xcfc6b2, 0.94);
    const postMat = kit.material(0x5a4a36, 0.86);
    const trimMat = kit.material(0xd8b45c, 0.55, 0.2);

    for (const park of PARKS) {
      const width = park.maxX - park.minX;
      const depth = park.maxZ - park.minZ;
      const cx = (park.minX + park.maxX) / 2;
      const cz = (park.minZ + park.maxZ) / 2;
      // Lawn slab.
      kit.addPlane(
        this.group,
        park.shaded ? lawnShaded : lawnPlain,
        width,
        depth,
        cx,
        baseY + 0.035,
        cz,
        0,
        -Math.PI / 2,
        0,
        true,
      );
      // Cross paths through the lawn.
      kit.addBox(this.group, pathMat, 2.2, 0.03, Math.max(4, depth - 5), cx, baseY + 0.055, cz, 0, 0, 0, false);
      kit.addBox(this.group, pathMat, Math.max(4, width - 5), 0.03, 2.2, cx, baseY + 0.056, cz, 0, 0, 0, false);
      // Park boundary fence with gates aligned to the paths and sign.
      this.buildParkFence(park, baseY);
      // Park sign at the south edge facing the street.
      this.buildParkSign(park, postMat, trimMat, baseY);
    }
  }

  private buildParkFence(park: ParkDef, baseY: number): void {
    const kit = this.kit;
    const hedge = kit.material(0x3f6c3a, 0.96);
    const stone = kit.material(0xb9b0a0, 0.93);
    const stoneCap = kit.material(0xd2c9b7, 0.92);
    const thin = 0.62;
    const inset = 0.9;
    const gate = 2.75;
    const southGate = this.parkSignWidth(park) / 2 + 2.9;
    // Fence sits slightly inside the lawn edge so it never encroaches on sidewalks.
    const fx0 = park.minX + inset;
    const fx1 = park.maxX - inset;
    const fz0 = park.minZ + inset;
    const fz1 = park.maxZ - inset;
    let serial = 0;
    const hSeg = (z: number, xa: number, xb: number): void => {
      const len = xb - xa;
      if (len < 0.9) return;
      const midX = (xa + xb) / 2;
      kit.addBox(this.group, stone, len, 0.28, thin + 0.12, midX, baseY + 0.14, z);
      kit.addBox(this.group, hedge, len, 0.78, thin, midX, baseY + 0.67, z);
      kit.addBox(this.group, stoneCap, len, 0.07, thin + 0.16, midX, baseY + 1.09, z);
      serial += 1;
      this.addCollider(`park-fence-${park.id}-${serial}`, midX, z, len / 2, thin / 2 + 0.12, 0, baseY - 0.5, baseY + 1.35, true, false);
    };
    const vSeg = (x: number, za: number, zb: number): void => {
      const len = zb - za;
      if (len < 0.9) return;
      const midZ = (za + zb) / 2;
      kit.addBox(this.group, stone, thin + 0.12, 0.28, len, x, baseY + 0.14, midZ);
      kit.addBox(this.group, hedge, thin, 0.78, len, x, baseY + 0.67, midZ);
      kit.addBox(this.group, stoneCap, thin + 0.16, 0.07, len, x, baseY + 1.09, midZ);
      serial += 1;
      this.addCollider(`park-fence-${park.id}-${serial}`, x, midZ, thin / 2 + 0.12, len / 2, 0, baseY - 0.5, baseY + 1.35, true, false);
    };
    const post = (x: number, z: number): void => {
      kit.addBox(this.group, stone, 0.62, 1.28, 0.62, x, baseY + 0.64, z);
      kit.addBox(this.group, stoneCap, 0.74, 0.1, 0.74, x, baseY + 1.33, z);
    };
    // North and south sides (gates at the centre path / sign).
    hSeg(fz0, fx0, park.cx - gate);
    hSeg(fz0, park.cx + gate, fx1);
    hSeg(fz1, fx0, park.cx - southGate);
    hSeg(fz1, park.cx + southGate, fx1);
    // East and west sides (gates at the cross path).
    vSeg(fx0, fz0, park.cz - gate);
    vSeg(fx0, park.cz + gate, fz1);
    vSeg(fx1, fz0, park.cz - gate);
    vSeg(fx1, park.cz + gate, fz1);
    // Stone pillars at corners and gate jambs.
    for (const x of [fx0, fx1]) {
      for (const z of [fz0, fz1]) post(x, z);
    }
    for (const x of [park.cx - gate, park.cx + gate]) {
      post(x, fz0);
    }
    for (const x of [park.cx - southGate, park.cx + southGate]) {
      post(x, fz1);
    }
    for (const z of [park.cz - gate, park.cz + gate]) {
      post(fx0, z);
      post(fx1, z);
    }
  }

  private buildParkSign(park: ParkDef, postMat: Material, trimMat: Material, baseY: number): void {
    const kit = this.kit;
    const signGroup = new Group();
    const x = park.cx;
    const z = park.maxZ - 2.2;
    signGroup.position.set(x, baseY + 0.06, z);
    signGroup.name = `park-sign-${park.id}`;
    this.group.add(signGroup);

    const width = this.parkSignWidth(park);
    const boardH = width * 0.21;
    kit.addBox(signGroup, postMat, 0.22, 3.1, 0.22, -width * 0.42, 1.55, 0);
    kit.addBox(signGroup, postMat, 0.22, 3.1, 0.22, width * 0.42, 1.55, 0);
    kit.addBox(signGroup, postMat, width + 0.28, boardH + 0.24, 0.14, 0, 2.3, 0);
    kit.addBox(signGroup, trimMat, width + 0.32, 0.08, 0.18, 0, 2.3 + boardH / 2 + 0.14, 0);
    const signMat = kit.sign({
      text: park.name.toUpperCase(),
      sub: park.sub,
      background: '#1b4634',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addPlane(signGroup, signMat, width, boardH, 0, 2.3, 0.09);
    this.addCollider(
      `park-sign-${park.id}`,
      x,
      z,
      width / 2 + 0.3,
      0.3,
      0,
      baseY,
      baseY + 3.2,
      false,
      false,
    );
  }

  // ---- Clusters ------------------------------------------------------------

  /** Banner site at the cluster's external entrance junction, just outside the zone. */
  private findClusterBannerSite(cluster: (typeof CLUSTERS)[number]): {
    px: number;
    pz: number;
    dirX: number;
    dirZ: number;
    full: number;
  } | null {
    const traceOf = (id: string): string => id.replace(/-\d+$/, '');
    const insideTraces = new Set<string>();
    for (const road of ROADS) {
      const minX = Math.min(road.ax, road.bx);
      const maxX = Math.max(road.ax, road.bx);
      const minZ = Math.min(road.az, road.bz);
      const maxZ = Math.max(road.az, road.bz);
      if (
        maxX >= cluster.minX - 2 &&
        minX <= cluster.maxX + 2 &&
        maxZ >= cluster.minZ - 2 &&
        minZ <= cluster.maxZ + 2
      ) {
        insideTraces.add(traceOf(road.id));
      }
    }
    const segments: Array<{
      x: number;
      z: number;
      dist: number;
      a: (typeof ROADS)[number];
      b: (typeof ROADS)[number];
      dirAX: number;
      dirAZ: number;
      dirBX: number;
      dirBZ: number;
    }> = [];
    const tolerance = 12;
    for (const a of ROADS) {
      if (!insideTraces.has(traceOf(a.id))) continue;
      const arx = a.bx - a.ax;
      const arz = a.bz - a.az;
      const alen = Math.hypot(arx, arz) || 1;
      for (const b of ROADS) {
        if (traceOf(b.id) === traceOf(a.id)) continue;
        const brx = b.bx - b.ax;
        const brz = b.bz - b.az;
        const blen = Math.hypot(brx, brz) || 1;
        const den = arx * brz - arz * brx;
        if (Math.abs(den) < 1e-7) continue;
        const t = ((b.ax - a.ax) * brz - (b.az - a.az) * brx) / den;
        const u = ((b.ax - a.ax) * arz - (b.az - a.az) * arx) / den;
        const da = Math.max(0, -t, t - 1) * alen;
        const db = Math.max(0, -u, u - 1) * blen;
        if (da > tolerance || db > tolerance) continue;
        const x = a.ax + arx * t;
        const z = a.az + arz * t;
        const dx = Math.max(cluster.minX - x, 0, x - cluster.maxX);
        const dz = Math.max(cluster.minZ - z, 0, z - cluster.maxZ);
        const outside = Math.hypot(dx, dz);
        if (outside < 0.05 || outside > 100) continue;
        if (segments.some((q) => Math.hypot(q.x - x, q.z - z) < 2.5)) continue;
        segments.push({
          x,
          z,
          dist: Math.hypot(x - cluster.bannerX, z - cluster.bannerZ),
          a,
          b,
          dirAX: arx / alen,
          dirAZ: arz / alen,
          dirBX: brx / blen,
          dirBZ: brz / blen,
        });
      }
    }
    segments.sort((p, q) => p.dist - q.dist);
    const site = segments[0];
    if (!site) {
      // Fallback to the nearest road point just outside the zone along its road.
      const road = this.nearestRoad(cluster.bannerX, cluster.bannerZ);
      if (!road) return null;
      const len = Math.hypot(road.bx - road.ax, road.bz - road.az) || 1;
      return {
        px: road.px,
        pz: road.pz,
        dirX: (road.bx - road.ax) / len,
        dirZ: (road.bz - road.az) / len,
        full: road.full,
      };
    }
    const towardCenter =
      (cluster.cx - site.x) * site.dirAX + (cluster.cz - site.z) * site.dirAZ >= 0 ? 1 : -1;
    const dirX = site.dirAX * towardCenter;
    const dirZ = site.dirAZ * towardCenter;
    const crossAngle = Math.max(0.35, Math.abs(dirX * site.dirBZ - dirZ * site.dirBX));
    const crossFull = site.b.halfWidth + site.b.kerbWidth + site.b.sidewalkWidth;
    const move = Math.min(crossFull / crossAngle, 16) + 0.8;
    return {
      px: site.x + dirX * move,
      pz: site.z + dirZ * move,
      dirX,
      dirZ,
      full: site.a.halfWidth + site.a.kerbWidth + site.a.sidewalkWidth,
    };
  }

  private buildClusterBanners(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const post = kit.material(0x1f3b2d, 0.86);
    const trim = kit.material(0xd8b45c, 0.55, 0.2);
    const dark = kit.material(0x14251d, 0.8);
    for (const cluster of CLUSTERS) {
      const site = this.findClusterBannerSite(cluster);
      if (!site) continue;
      const length = Math.hypot(site.dirX, site.dirZ);
      if (length < 1e-4) continue;
      const dirX = site.dirX / length;
      const dirZ = site.dirZ / length;
      let halfSpan = site.full + 0.55;
      const postClear = (px: number, pz: number): boolean => {
        for (const road of ROADS) {
          const full = road.halfWidth + road.kerbWidth + road.sidewalkWidth;
          if (distanceToSegment(px, pz, road.ax, road.az, road.bx, road.bz).distance - full < 0.32) {
            return false;
          }
        }
        return true;
      };
      for (let attempt = 0; attempt < 12; attempt++) {
        if (
          postClear(site.px + dirZ * halfSpan, site.pz - dirX * halfSpan) &&
          postClear(site.px - dirZ * halfSpan, site.pz + dirX * halfSpan)
        ) {
          break;
        }
        halfSpan += 0.4;
      }
      const signWidth = Math.max(5, halfSpan * 2 - 0.5);
      const boardH = signWidth * 0.16;
      const yaw = Math.atan2(dirX, dirZ);
      const g = new Group();
      g.name = `cluster-banner-${cluster.id}`;
      g.position.set(site.px, baseY, site.pz);
      g.rotation.y = yaw;
      this.group.add(g);
      for (const side of [-1, 1]) {
        kit.addBox(g, post, 0.28, 6.2, 0.28, side * halfSpan, 3.1, 0);
        kit.addBox(g, trim, 0.46, 0.14, 0.46, side * halfSpan, 6.2, 0);
        kit.addBox(g, dark, 0.5, 0.28, 0.5, side * halfSpan, 0.14, 0);
      }
      kit.addBox(g, dark, signWidth + 0.5, boardH + 0.35, 0.24, 0, 5.6, 0);
      kit.addBox(g, trim, signWidth + 0.66, 0.12, 0.3, 0, 5.6 + boardH / 2 + 0.16, 0);
      kit.addBox(g, trim, signWidth + 0.66, 0.12, 0.3, 0, 5.6 - boardH / 2 - 0.16, 0);
      const signMat = kit.sign({
        text: cluster.name.toUpperCase(),
        background: '#1b4634',
        foreground: '#fff3d8',
        border: '#d8b45c',
      });
      kit.addPlane(g, signMat, signWidth, boardH, 0, 5.6, 0.13);
      kit.addPlane(g, signMat, signWidth, boardH, 0, 5.6, -0.13, Math.PI);
      this.addCollider(
        `cluster-banner-${cluster.id}`,
        site.px + Math.cos(yaw) * halfSpan,
        site.pz - Math.sin(yaw) * halfSpan,
        0.3,
        0.3,
        yaw,
        baseY,
        baseY + 6.4,
        true,
        false,
      );
      this.reservedCircles.push({ x: site.px, z: site.pz, r: 7 });
      this.reservedBoxes.push({
        x: site.px,
        z: site.pz,
        halfWidth: halfSpan + 0.4,
        halfDepth: 0.5,
        rotation: yaw,
      });
    }
  }

  /** Rows of identical one-storey cluster houses on private walled lawn plots facing every road. */
  private buildClusterInfill(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const wall = kit.material(0xe7dcc4, 0.93);
    const trim = kit.material(0x7a4a32, 0.86);
    const roof = kit.material(0xb8b3a8, 0.9);
    const glass = kit.material(0x253c4b, 0.16, 0.25);
    const iron = kit.material(0x2a2f33, 0.6, 0.3);
    const door = kit.material(0x4a3628, 0.85);
    const paving = kit.material(0xa87f5f, 0.9);
    const lawn = kit.material(0x6fa45c, 0.96);
    const boundary = kit.material(0xcfc5b0, 0.92);
    const width = 5.2;
    const depth = 13.5;
    const halfW = width / 2;
    const halfD = depth / 2;
    const sideLawn = 1.0;
    const frontLawn = 1.25;
    const rearLawn = 0.9;
    const plotW = width + sideLawn * 2;
    const plotGap = 0.45;
    const pitch = plotW + plotGap;
    const frontSetback = 0.28;
    const plotFrontZ = halfD + frontLawn;
    // Adjacent clusters meet back-to-back: outward plots extend to a shared seam line.
    const seams = new Map<string, { axis: 'x' | 'z'; value: number }>();
    const addSeam = (ids: string[], axis: 'x' | 'z', value: number): void => {
      for (const id of ids) seams.set(id, { axis, value });
    };
    addSeam(['atharav-south', 'lalji-top'], 'z', (-52.8 + 19.9) / 2);
    addSeam(['janta-bottom', 'durga-top'], 'z', (-57.7 + 6.4) / 2);
    addSeam(['singh-bottom', 'bahubali-top'], 'z', (-51.2 + 7.1) / 2);
    addSeam(['cluster4-bottom', 'cluster5-top'], 'z', (-47.8 + 15.5) / 2);
    addSeam(['west-spine-upper', 'janta-left'], 'x', (-250.0 - 177.1) / 2);
    addSeam(['janta-right', 'singh-left'], 'x', (-120.8 - 61.3) / 2);
    addSeam(['singh-right', 'cluster4-left'], 'x', (-2.5 + 53.3) / 2);
    addSeam(['west-spine-lower', 'sw-colony-v1128', 'durga-left'], 'x', (-239.3 - 179.7) / 2);
    addSeam(['durga-right', 'bahubali-left'], 'x', (-122.5 - 66.6) / 2);
    addSeam(['bahubali-right', 'cluster5-left'], 'x', (-6.5 + 48.0) / 2);
    const wallH = 0.68;
    const wallT = 0.16;
    const gateHalf = 0.62;
    const postSize = 0.22;
    const bodyH = 3.35;
    const traces = new Map<
      string,
      {
        key: string;
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
        length: number;
        segs: Array<{
          ax: number;
          az: number;
          dirX: number;
          dirZ: number;
          len: number;
          start: number;
          full: number;
        }>;
      }
    >();
    for (const road of ROADS) {
      const key = road.id.replace(/-\d+$/, '');
      let trace = traces.get(key);
      if (!trace) {
        trace = { key, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, length: 0, segs: [] };
        traces.set(key, trace);
      }
      const len = Math.hypot(road.bx - road.ax, road.bz - road.az);
      if (len < 1e-4) continue;
      trace.segs.push({
        ax: road.ax,
        az: road.az,
        dirX: (road.bx - road.ax) / len,
        dirZ: (road.bz - road.az) / len,
        len,
        start: trace.length,
        full: road.halfWidth + road.kerbWidth + road.sidewalkWidth,
      });
      trace.length += len;
      trace.minX = Math.min(trace.minX, road.ax, road.bx);
      trace.maxX = Math.max(trace.maxX, road.ax, road.bx);
      trace.minZ = Math.min(trace.minZ, road.az, road.bz);
      trace.maxZ = Math.max(trace.maxZ, road.az, road.bz);
    }
    const placedPlots: Array<{ x: number; z: number; c: number; s: number; hw: number; hd: number }> = [];
    const plotHw = plotW / 2;
    const plotOverlaps = (x: number, z: number, c: number, s: number, hd: number): boolean => {
      const axes1: ReadonlyArray<readonly [number, number]> = [
        [c, -s],
        [s, c],
      ];
      for (const plot of placedPlots) {
        const dx = plot.x - x;
        const dz = plot.z - z;
        const axes2: ReadonlyArray<readonly [number, number]> = [
          [plot.c, -plot.s],
          [plot.s, plot.c],
        ];
        let separated = false;
        for (const [ax, az] of [axes1[0]!, axes1[1]!, axes2[0]!, axes2[1]!]) {
          const dist = Math.abs(dx * ax + dz * az);
          const r1 =
            plotHw * Math.abs(ax * axes1[0]![0] + az * axes1[0]![1]) +
            hd * Math.abs(ax * axes1[1]![0] + az * axes1[1]![1]);
          const r2 =
            plot.hw * Math.abs(ax * axes2[0]![0] + az * axes2[0]![1]) +
            plot.hd * Math.abs(ax * axes2[1]![0] + az * axes2[1]![1]);
          if (dist >= r1 + r2 - 0.06) {
            separated = true;
            break;
          }
        }
        if (!separated) return true;
      }
      return false;
    };
    let serial = 0;
    for (const cluster of CLUSTERS) {
      let placed = 0;
      for (const trace of traces.values()) {
        if (placed >= 150) break;
        if (
          trace.maxX < cluster.minX - 24 ||
          trace.minX > cluster.maxX + 24 ||
          trace.maxZ < cluster.minZ - 24 ||
          trace.minZ > cluster.maxZ + 24
        ) {
          continue;
        }
        const seamDef = seams.get(trace.key);
        const segs = trace.segs;
        const segAngle = (q: (typeof segs)[number]): number => Math.atan2(q.dirZ, q.dirX);
        const turnBetween = (a: (typeof segs)[number], b: (typeof segs)[number]): number => {
          const d = segAngle(b) - segAngle(a);
          return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
        };
        // Straight runs keep houses square to their frontage and skip tiny bend connectors.
        const runs: Array<{ i0: number; i1: number; start: number; length: number }> = [];
        for (let i = 0; i < segs.length; ) {
          let j = i;
          while (j + 1 < segs.length && turnBetween(segs[j]!, segs[j + 1]!) <= 0.21) j += 1;
          const start = segs[i]!.start;
          const length = segs[j]!.start + segs[j]!.len - start;
          const prevTurn = i > 0 ? turnBetween(segs[i - 1]!, segs[i]!) : 0;
          const nextTurn = j + 1 < segs.length ? turnBetween(segs[j]!, segs[j + 1]!) : 0;
          const cornerConnector = Math.max(prevTurn, nextTurn) > 0.35 && length < plotW * 2;
          if (length >= plotW + 0.9 && !cornerConnector) runs.push({ i0: i, i1: j, start, length });
          i = j + 1;
        }
        for (const run of runs) {
          if (placed >= 150) break;
          const usable = run.length - (plotW + 0.7);
          const count = Math.floor(usable / pitch) + 1;
          const first = run.start + (run.length - (count - 1) * pitch) / 2;
          for (let i = 0; i < count && placed < 150; i++) {
            const s = first + i * pitch;
            let seg = segs[run.i0]!;
            for (let k = run.i0; k <= run.i1; k++) {
              const q = segs[k]!;
              if (s >= q.start && s <= q.start + q.len) {
                seg = q;
                break;
              }
            }
            const along = s - seg.start;
            const px = seg.ax + seg.dirX * along;
            const pz = seg.az + seg.dirZ * along;
            for (const side of [-1, 1] as const) {
              if (placed >= 150) break;
              // House sits perpendicular to the road, front (+Z) and gate facing the street.
              const outX = -seg.dirZ * side;
              const outZ = seg.dirX * side;
              const frontDirX = -outX;
              const frontDirZ = -outZ;
              const yaw = Math.atan2(frontDirX, frontDirZ);
              const c = Math.cos(yaw);
              const sn = Math.sin(yaw);
              const targetDist = seg.full + halfD + frontSetback + frontLawn;
              const cx = px + outX * targetDist;
              const cz = pz + outZ * targetDist;
              let houseRearLawn = rearLawn;
              let seamPlot = false;
              if (seamDef) {
                if (seamDef.axis === 'z' && Math.abs(outZ) > 0.5) {
                  const d = (seamDef.value - cz) / outZ - 0.09;
                  if (d > halfD + 0.25 && d < 90) {
                    houseRearLawn = d - halfD;
                    seamPlot = true;
                  }
                } else if (seamDef.axis === 'x' && Math.abs(outX) > 0.5) {
                  const d = (seamDef.value - cx) / outX - 0.09;
                  if (d > halfD + 0.25 && d < 90) {
                    houseRearLawn = d - halfD;
                    seamPlot = true;
                  }
                }
              }
              const plotD = depth + frontLawn + houseRearLawn;
              const plotHd = plotD / 2;
              const plotRearZ = -halfD - houseRearLawn;
              const plotCz = (plotFrontZ + plotRearZ) / 2;
              const plotX = cx + frontDirX * plotCz;
              const plotZ = cz + frontDirZ * plotCz;
              const inCluster = seamPlot
                ? clusterAt(cx, cz) === cluster
                : clusterAt(plotX + c * plotHw + sn * plotHd, plotZ - sn * plotHw + c * plotHd) === cluster &&
                  clusterAt(plotX - c * plotHw + sn * plotHd, plotZ + sn * plotHw + c * plotHd) === cluster &&
                  clusterAt(plotX + c * plotHw - sn * plotHd, plotZ - sn * plotHw - c * plotHd) === cluster &&
                  clusterAt(plotX - c * plotHw - sn * plotHd, plotZ + sn * plotHw - c * plotHd) === cluster;
              if (!inCluster) continue;
              const ex = Math.abs(c) * plotHw + Math.abs(sn) * plotHd;
              const ez = Math.abs(sn) * plotHw + Math.abs(c) * plotHd;
              if (
                plotX - ex < CITY_BOUNDS.minX + 0.5 ||
                plotX + ex > CITY_BOUNDS.maxX - 0.5 ||
                plotZ - ez < CITY_BOUNDS.minZ + 0.5 ||
                plotZ + ez > CITY_BOUNDS.maxZ - 0.5
              ) {
                continue;
              }
              if (plotOverlaps(plotX, plotZ, c, sn, plotHd)) continue;
              if (!this.footprintClear(plotX, plotZ, plotHw, plotHd, 0.05, yaw)) continue;
              if (this.overlapsCollider(plotX, plotZ, plotHw, plotHd, 0.16, yaw)) continue;
            const g = new Group();
            g.name = `cluster-house-${cluster.id}-${serial}`;
            g.position.set(cx, baseY, cz);
            g.rotation.y = yaw;
            this.group.add(g);
            // Private plot: lawn on all sides, low boundary wall, corner pillars and front gate.
            kit.addBox(g, lawn, plotW, 0.08, plotD, 0, 0.02, plotCz);
            for (const sx of [-1, 1]) {
              kit.addBox(g, boundary, wallT, wallH, plotD, sx * plotHw, 0.4, plotCz);
            }
            kit.addBox(g, boundary, plotW, wallH, wallT, 0, 0.4, plotRearZ);
            const frontWallLen = plotHw - gateHalf - postSize;
            if (frontWallLen > 0.05) {
              for (const sx of [-1, 1]) {
                kit.addBox(
                  g,
                  boundary,
                  frontWallLen,
                  wallH,
                  wallT,
                  sx * (gateHalf + postSize + frontWallLen / 2),
                  0.4,
                  plotFrontZ,
                );
              }
            }
            for (const sx of [-1, 1]) {
              for (const sz of [-1, 1]) {
                kit.addBox(
                  g,
                  boundary,
                  0.24,
                  1.0,
                  0.24,
                  sx * plotHw,
                  0.56,
                  plotCz + sz * plotHd,
                );
              }
            }
            for (const sx of [-1, 1]) {
              kit.addBox(
                g,
                trim,
                postSize,
                1.26,
                postSize,
                sx * (gateHalf + postSize / 2),
                0.69,
                plotFrontZ,
              );
            }
            for (const gy of [0.32, 0.96]) {
              kit.addBox(g, iron, gateHalf * 2, 0.065, 0.05, 0, gy, plotFrontZ);
            }
            for (const bx of [-0.48, -0.24, 0, 0.24, 0.48]) {
              kit.addBox(g, iron, 0.05, 0.78, 0.05, bx, 0.58, plotFrontZ);
            }
            // Identical front-facing house: plaster body, flat parapet roof, porch, grille windows.
            kit.addBox(g, wall, width, bodyH, depth, 0, bodyH / 2, 0);
            kit.addBox(g, trim, width + 0.14, 0.32, depth + 0.14, 0, 0.16, 0);
            kit.addBox(g, trim, width + 0.1, 0.14, depth + 0.1, 0, bodyH - 0.02, 0);
            kit.addBox(g, roof, width + 0.24, 0.18, depth + 0.24, 0, bodyH + 0.09, 0);
            for (const sideY of [-1, 1]) {
              kit.addBox(g, wall, width + 0.2, 0.32, 0.18, 0, bodyH + 0.34, sideY * (depth / 2 - 0.01));
              kit.addBox(g, wall, 0.18, 0.32, depth + 0.2, sideY * (width / 2 - 0.01), bodyH + 0.34, 0);
            }
            kit.addBox(g, door, 1.0, 2.05, 0.09, 0, 1.025, depth / 2 + 0.03);
            kit.addBox(g, trim, 2.5, 0.16, 0.9, 0, 2.82, depth / 2 + 0.3);
            for (const sideZ of [-1, 1]) {
              kit.addBox(g, trim, 0.2, 2.7, 0.2, sideZ * 0.98, 1.35, depth / 2 + 0.5);
            }
            kit.addBox(g, paving, 1.05, 0.04, frontLawn + 0.08, 0, 0.08, halfD + frontLawn / 2);
            for (const bx of [-width * 0.31, width * 0.31]) {
              kit.addBox(g, glass, 0.92, 1.25, 0.08, bx, 1.75, depth / 2 + 0.02);
              kit.addBox(g, trim, 1.18, 0.1, 0.14, bx, 1.06, depth / 2 + 0.04);
              kit.addBox(g, trim, 1.18, 0.1, 0.14, bx, 2.42, depth / 2 + 0.04);
              for (const sx of [-0.2, 0.2]) {
                kit.addBox(g, iron, 0.05, 1.24, 0.05, bx + sx, 1.75, depth / 2 + 0.1);
              }
            }
            for (const bx of [-width * 0.22, width * 0.22]) {
              kit.addBox(g, glass, 0.85, 1.1, 0.08, bx, 1.8, -depth / 2 - 0.02);
            }
            for (const bz of [-depth * 0.32, 0, depth * 0.32]) {
              kit.addBox(g, glass, 0.08, 1.1, 1.05, width / 2 + 0.02, 1.8, bz);
              kit.addBox(g, glass, 0.08, 1.1, 1.05, -width / 2 - 0.02, 1.8, bz);
            }
            this.addCollider(
              `cluster-house-${cluster.id}`,
              cx,
              cz,
              halfW + 0.08,
              halfD + 0.08,
              yaw,
              baseY - 0.8,
              baseY + bodyH + 0.9,
              true,
              true,
            );
            this.reservedBoxes.push({ x: plotX, z: plotZ, halfWidth: plotHw, halfDepth: plotHd, rotation: yaw });
            placedPlots.push({ x: plotX, z: plotZ, c, s: sn, hw: plotHw, hd: plotHd });
            serial += 1;
            placed += 1;
            }
          }
        }
      }
    }
  }

  private overlapsCollider(
    x: number,
    z: number,
    halfW: number,
    halfD: number,
    margin: number,
    rotation = 0,
  ): boolean {
    const c1 = Math.cos(rotation);
    const s1 = Math.sin(rotation);
    const hw1 = halfW + margin;
    const hd1 = halfD + margin;
    const axes: ReadonlyArray<readonly [number, number]> = [
      [c1, -s1],
      [s1, c1],
    ];
    for (const box of this.colliders) {
      const c2 = box.cosRotation;
      const s2 = box.sinRotation;
      const dx = box.centerX - x;
      const dz = box.centerZ - z;
      const testAxes: ReadonlyArray<readonly [number, number]> = [
        axes[0]!,
        axes[1]!,
        [c2, -s2],
        [s2, c2],
      ];
      let separated = false;
      for (const [ax, az] of testAxes) {
        const dist = Math.abs(dx * ax + dz * az);
        const r1 =
          hw1 * Math.abs(ax * axes[0]![0] + az * axes[0]![1]) +
          hd1 * Math.abs(ax * axes[1]![0] + az * axes[1]![1]);
        const r2 =
          box.halfWidth * Math.abs(ax * c2 + az * -s2) +
          box.halfDepth * Math.abs(ax * s2 + az * c2);
        if (dist >= r1 + r2) {
          separated = true;
          break;
        }
      }
      if (!separated) return true;
    }
    return false;
  }

  // ---- Landmarks -----------------------------------------------------------

  private buildLandmarks(): void {
    for (const lm of LANDMARKS) this.buildLandmark(lm);
  }

  private buildViewpoint(lm: LandmarkDef): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const g = new Group();
    g.name = lm.id;
    g.position.set(lm.x, baseY, lm.z);
    g.rotation.y = lm.facing < 0 ? Math.PI : 0;
    this.group.add(g);
    const stone = kit.material(0xcfc6b2, 0.93);
    const stoneDark = kit.material(0xb5ab99, 0.94);
    const postMat = kit.material(0x5a4a36, 0.86);
    const wood = kit.material(0x8a5d3b, 0.86);
    const w = lm.width;
    const d = lm.depth;
    kit.addBox(g, stone, w, 0.14, d, 0, 0.07, 0);
    kit.addBox(g, stoneDark, w + 0.4, 0.3, 0.3, 0, 0.15, -d / 2);
    for (const side of [-1, 1]) {
      kit.addBox(g, stoneDark, 0.3, 0.38, d, side * w / 2, 0.19, 0);
      kit.addBox(g, stoneDark, 0.24, 0.24, 0.24, side * (w / 2 - 1), 0.55, -d / 2 + 0.4);
    }
    kit.addBox(g, wood, w * 0.55, 0.09, 0.5, 0, 0.55, -d / 2 + 1.1);
    kit.addBox(g, wood, w * 0.55, 0.42, 0.08, 0, 0.82, -d / 2 + 0.88, 0, 0, 0.15);
    // Sign on two posts at the south edge facing the approach.
    const signW = lm.signWidth;
    const signH = Math.min(2.2, (signW * 160) / 768);
    kit.addBox(g, postMat, 0.2, 3.0, 0.2, -signW * 0.42, 1.5, d / 2 + 0.2);
    kit.addBox(g, postMat, 0.2, 3.0, 0.2, signW * 0.42, 1.5, d / 2 + 0.2);
    kit.addBox(g, postMat, signW + 0.28, signH + 0.24, 0.16, 0, 2.45, d / 2 + 0.2);
    const signMat = kit.sign({
      text: lm.name.toUpperCase(),
      sub: lm.sub?.toUpperCase(),
      background: '#1b3a2d',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addPlane(g, signMat, signW, signH, 0, 2.45, d / 2 + 0.29);
    const rotation = lm.facing < 0 ? Math.PI : 0;
    const signZ = lm.z + (lm.facing < 0 ? -(d / 2 + 0.2) : d / 2 + 0.2);
    this.addCollider(`landmark-sahara-sunset-sign`, lm.x, signZ, signW / 2 + 0.3, 0.35, rotation, baseY, baseY + 3.2, false, false);
  }

  private buildSignBoard(lm: LandmarkDef, parent: Group, width: number, height: number, y: number, z: number, postMat: Material): void {
    const kit = this.kit;
    const signH = Math.min(2.6, (width * 160) / 768);
    kit.addBox(parent, postMat, 0.2, y + 0.6, 0.2, -width * 0.42, (y + 0.6) / 2, z);
    kit.addBox(parent, postMat, 0.2, y + 0.6, 0.2, width * 0.42, (y + 0.6) / 2, z);
    kit.addBox(parent, postMat, width + 0.28, signH + 0.24, 0.16, 0, y, z);
    const signStyle =
      lm.kind === 'ground'
        ? { bg: '#1b4a2f', fg: '#fff3d8', border: '#d8b45c' }
        : lm.kind === 'pool'
          ? { bg: '#eaf6ff', fg: '#1c5d8c', border: '#3f8fc4' }
          : { bg: '#1b3a2d', fg: '#fff3d8', border: '#d8b45c' };
    const signMat = kit.sign({
      text: lm.name.toUpperCase(),
      sub: lm.sub?.toUpperCase(),
      background: signStyle.bg,
      foreground: signStyle.fg,
      border: signStyle.border,
    });
    kit.addPlane(parent, signMat, width, signH, 0, y, z + 0.09);
    void height;
  }

  private buildCricketGround(lm: LandmarkDef): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const g = new Group();
    g.name = lm.id;
    g.position.set(lm.x, baseY, lm.z);
    this.group.add(g);
    const grass = kit.material(0x74a95c, 0.95);
    const pitchMat = kit.material(0xd9cda8, 0.93);
    const white = kit.material(0xf3f0e6, 0.85);
    const wood = kit.material(0x8a6a45, 0.86);
    const stone = kit.material(0xcfc6b2, 0.93);
    const w = lm.width + 12;
    const d = lm.depth + 6;
    kit.addPlane(g, grass, w, d, 0, 0.04, 0, 0, -Math.PI / 2, 0, true);
    // Circular-ish outfield ring and central pitch strip.
    kit.addCylinder(g, grass, w * 0.48, 0.035, 0, 0.055, 0);
    kit.addBox(g, pitchMat, 3.4, 0.035, d * 0.55, 0, 0.075, 0, 0, 0, 0, false);
    kit.addBox(g, white, 3.6, 0.02, 0.18, 0, 0.085, -d * 0.2, 0, 0, 0, false);
    kit.addBox(g, white, 3.6, 0.02, 0.18, 0, 0.085, d * 0.2, 0, 0, 0, false);
    for (const side of [-1, 1]) {
      for (const sx of [-1.2, 0, 1.2]) {
        kit.addBox(g, wood, 0.08, 0.72, 0.08, sx, 0.36, side * d * 0.2, 0, 0, 0, false);
      }
    }
    // Low boundary rope posts around the field.
    const postCount = 18;
    for (let i = 0; i < postCount; i++) {
      const a = (i / postCount) * Math.PI * 2;
      kit.addCylinder(g, white, 0.09, 0.75, Math.cos(a) * w * 0.49, 0.38, Math.sin(a) * d * 0.48, 0);
    }
    const signW = lm.signWidth;
    const signZ = lm.depth / 2 + 4.5;
    this.buildSignBoard(lm, g, signW, 2.2, 2.45, signZ, stone);
    this.reservedBoxes.push({ x: lm.x, z: lm.z, halfWidth: w / 2, halfDepth: d / 2, rotation: 0 });
    this.addCollider(
      `${lm.id}-sign`,
      lm.x,
      lm.z + signZ,
      signW / 2 + 0.3,
      0.35,
      0,
      baseY,
      baseY + 3.2,
      false,
      false,
    );
  }

  private buildSwimmingPool(lm: LandmarkDef): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const g = new Group();
    g.name = lm.id;
    g.position.set(lm.x, baseY, lm.z);
    this.group.add(g);
    const deck = kit.material(0xd8d2c2, 0.92);
    const tile = kit.material(0x6aa7bd, 0.7);
    const water = new MeshStandardMaterial({ color: 0x3b9bc4, roughness: 0.18, metalness: 0.1 });
    kit.disposables.push(water);
    const white = kit.material(0xf3f0e6, 0.85);
    const stone = kit.material(0xcfc6b2, 0.93);
    const w = lm.width;
    const d = lm.depth;
    kit.addBox(g, deck, w + 7, 0.12, d + 7, 0, 0.06, 0);
    kit.addBox(g, tile, w + 0.8, 0.16, d + 0.8, 0, 0.05, 0);
    const waterMesh = kit.addBox(g, water, w, 0.06, d, 0, 0.135, 0, 0, 0, 0, false);
    waterMesh.receiveShadow = true;
    for (let i = -1; i <= 1; i++) {
      kit.addBox(g, white, w - 1.2, 0.02, 0.22, 0, 0.175, i * (d * 0.28), 0, 0, 0, false);
    }
    // Pool steps / ladder rails on the north edge.
    for (const sx of [-0.55, 0.55]) {
      kit.addCylinder(g, white, 0.045, 0.85, sx, 0.5, -d / 2 - 0.25, 0);
    }
    const signW = lm.signWidth;
    const signZ = d / 2 + 5.6;
    this.buildSignBoard(lm, g, signW, 2.2, 2.45, signZ, stone);
    this.reservedBoxes.push({ x: lm.x, z: lm.z, halfWidth: (w + 8) / 2, halfDepth: (d + 8) / 2, rotation: 0 });
    this.addCollider(
      `${lm.id}-basin`,
      lm.x,
      lm.z,
      (w + 7) / 2,
      (d + 7) / 2,
      0,
      baseY - 0.4,
      baseY + 1.1,
      true,
      false,
    );
    this.addCollider(
      `${lm.id}-sign`,
      lm.x,
      lm.z + signZ,
      signW / 2 + 0.3,
      0.35,
      0,
      baseY,
      baseY + 3.2,
      false,
      false,
    );
  }

  /** Lawn, front path, hedges and flower beds between Bharat Mata Mandir and its road. */
  private buildMandirGarden(g: Group, lm: LandmarkDef, w: number, d: number): void {
    const kit = this.kit;
    const road = this.nearestRoad(lm.x, lm.z + d / 2 + 6);
    if (!road) return;
    const frontZ = d / 2 + 0.15;
    const roadEdgeZ = road.pz - road.full - 0.35;
    const depth = Math.min(18, Math.max(4, roadEdgeZ - (lm.z + frontZ)));
    if (depth < 3) return;
    const width = w + 4;
    const centerZ = frontZ + depth / 2;
    this.reservedBoxes.push({ x: lm.x, z: lm.z + centerZ, halfWidth: width / 2, halfDepth: depth / 2, rotation: 0 });
    const lawn = kit.material(0x7fb35f, 0.95);
    const path = kit.material(0xcfc6b2, 0.94);
    const hedge = kit.material(0x3f6c3a, 0.95);
    const flowerRed = kit.material(0xd65d5d, 0.85);
    const flowerYellow = kit.material(0xf0c95a, 0.85);
    const stone = kit.material(0xcfc6b2, 0.93);
    // Lawn and central paved approach walkway from the road to the temple steps.
    kit.addBox(g, lawn, width, 0.07, depth, 0, 0.035, centerZ, 0, 0, 0, false);
    kit.addBox(g, path, 2.4, 0.055, depth + 0.12, 0, 0.082, centerZ, 0, 0, 0, false);
    // Side hedges and low front hedges either side of the entrance gap.
    for (const side of [-1, 1] as const) {
      kit.addBox(g, hedge, 0.55, 0.4, Math.max(2, depth - 2.2), side * (width / 2 - 0.5), 0.22, centerZ - 0.4);
      kit.addBox(g, hedge, (width - 3.6) / 2, 0.38, 0.5, side * (1.8 + (width - 3.6) / 4), 0.21, frontZ + depth - 0.3);
      kit.addBox(g, stone, 0.6, 0.5, 0.6, side * 1.45, 0.25, frontZ + depth - 0.3);
      // Flower beds along both sides of the path.
      for (let i = 0; i < 3; i++) {
        const fz = frontZ + depth * (0.22 + i * 0.26);
        for (const offset of [-2.1, 2.1]) {
          kit.addCylinder(g, i % 2 === 0 ? flowerRed : flowerYellow, 0.32, 0.26, offset, 0.19, fz);
        }
      }
    }
  }

  private buildLandmark(lm: LandmarkDef): void {
    if (lm.id !== 'landmark-bharat-mata') {
      const collisionDepth = lm.depth / 2 + (lm.kind === 'school' ? 2.6 : 0.55);
      const snapped = this.snapTowardRoad(lm.x, lm.z, lm.width / 2 + 0.3, collisionDepth, 14);
      lm = { ...lm, x: snapped.x, z: snapped.z };
    }
    if (lm.kind === 'viewpoint') {
      this.buildViewpoint(lm);
      return;
    }
    if (lm.kind === 'ground') {
      this.buildCricketGround(lm);
      return;
    }
    if (lm.kind === 'pool') {
      this.buildSwimmingPool(lm);
      return;
    }
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const g = new Group();
    g.name = lm.id;
    g.position.set(lm.x, baseY, lm.z);
    g.rotation.y = lm.facing < 0 ? Math.PI : 0;
    this.group.add(g);

    const palette: Record<LandmarkDef['kind'], { wall: number; trim: number; roof: number; floors: number }> = {
      office: { wall: 0xe9e2d2, trim: 0x3d6b58, roof: 0x4a5056, floors: 2 },
      school: { wall: 0xe6d6b4, trim: 0x8f4a32, roof: 0x8f4a32, floors: 2 },
      shop: { wall: 0xdde3df, trim: 0x2e6c62, roof: 0x4b5057, floors: 1 },
      bakery: { wall: 0xf2d7ad, trim: 0xd8582f, roof: 0x8a5a45, floors: 1 },
      temple: { wall: 0xf0dfc4, trim: 0xd9772b, roof: 0xc0562a, floors: 1 },
      taxi: { wall: 0xb6382e, trim: 0xf3f0e6, roof: 0xf3f0e6, floors: 6 },
      viewpoint: { wall: 0xcfc6b2, trim: 0x5a4a36, roof: 0x8a5a45, floors: 1 },
      ground: { wall: 0x74a95c, trim: 0xd9cda8, roof: 0x74a95c, floors: 1 },
      hotel: { wall: 0xf0dfc0, trim: 0x8f4a32, roof: 0x8f4a32, floors: 2 },
      pool: { wall: 0xd8d2c2, trim: 0x6aa7bd, roof: 0xd8d2c2, floors: 1 },
    };
    const spec = palette[lm.kind];
    const wall = kit.material(spec.wall, 0.88);
    const trim = kit.material(spec.trim, 0.78);
    const roof = kit.material(spec.roof, 0.84);
    const glass = kit.material(0x2d4a5d, 0.16, 0.32);
    const glassWarm = kit.material(0x5c7a83, 0.18, 0.22);
    const floorH = 3.2;
    const h = spec.floors * floorH + 0.5;
    const w = lm.width;
    const d = lm.depth;
    if (lm.kind === 'temple') this.buildMandirGarden(g, lm, w, d);

    kit.addBox(g, wall, w, h, d, 0, h / 2, 0);
    kit.addBox(g, trim, w + 0.3, 0.35, d + 0.3, 0, 0.17, 0);
    kit.addBox(g, trim, w + 0.24, 0.28, d + 0.24, 0, h, 0);
    kit.addBox(g, roof, w - 0.6, 0.2, d - 0.6, 0, h + 0.2, 0);
    if (lm.kind === 'school') {
      // Gable roof wings + entrance portico.
      for (const side of [-1, 1]) {
        const wingW = w * 0.32;
        kit.addBox(g, wall, wingW, h + 0.6, d + 0.4, side * (w * 0.42), (h + 0.6) / 2, 0);
        kit.addBox(g, roof, wingW + 0.7, 0.4, d + 1.0, side * (w * 0.42), h + 0.85, 0);
      }
      kit.addBox(g, trim, 12, 3.6, 2.4, 0, 1.8, d / 2 + 1.2);
      kit.addBox(g, roof, 12.6, 0.3, 3.0, 0, 3.75, d / 2 + 1.2);
      kit.addBox(g, glass, 3.2, 2.4, 0.16, 0, 1.7, d / 2 + 2.44);
    }
    if (lm.kind === 'temple') {
      // Stepped shikhara tower + gold finial.
      kit.addBox(g, trim, w * 0.42, 2.2, d * 0.42, 0, h + 1.1, -d * 0.15);
      kit.addCylinder(g, wall, 3.2, 2.4, 0, h + 3.3, -d * 0.15);
      kit.addCylinder(g, trim, 2.2, 2.1, 0, h + 5.4, -d * 0.15);
      kit.addCone(g, roof, 1.25, 2.2, 0, h + 7.4, -d * 0.15);
      kit.addCylinder(g, kit.material(0xd8b45c, 0.4, 0.4), 0.22, 1.2, 0, h + 8.9, -d * 0.15);
      kit.addBox(g, trim, 4.6, 3.4, 1.3, 0, 1.7, d / 2 + 0.6);
      kit.addBox(g, roof, 5.2, 0.35, 1.7, 0, 3.55, d / 2 + 0.6);
    }
    if (lm.kind === 'taxi') {
      // Six-storey red-and-white Complex: white storey bands and entrance surround.
      for (let floor = 1; floor < spec.floors; floor++) {
        kit.addBox(g, trim, w + 0.16, 0.26, d + 0.16, 0, floor * floorH + 0.04, 0);
      }
      kit.addBox(g, trim, 2.8, 3.1, 0.2, 0, 1.55, d / 2 + 0.08);
      kit.addBox(g, wall, 1.5, 2.5, 0.12, 0, 1.45, d / 2 + 0.2);
    }
    // Windows along the front and rear facades.
    const bays = Math.max(2, Math.floor(w / 4.2));
    const bayW = w / bays;
    for (let floor = 0; floor < spec.floors; floor++) {
      const wy = floor * floorH + 1.95;
      for (let b = 0; b < bays; b++) {
        const bx = -w / 2 + bayW * (b + 0.5);
        const winW = Math.min(1.7, bayW * 0.48);
        const mat = floor === 0 && lm.kind !== 'office' && b % 2 === 0 ? glassWarm : glass;
        kit.addBox(g, mat, winW, 1.55, 0.12, bx, wy, d / 2 + 0.04);
        kit.addBox(g, mat, winW, 1.55, 0.12, bx, wy, -d / 2 - 0.04);
      }
    }
    // Signboard mounted on the front facade.
    const signH = Math.min(2.6, (lm.signWidth * 160) / 768);
    const signY =
      lm.kind === 'bakery'
        ? h + 0.75
        : lm.kind === 'temple'
          ? 4.6
          : lm.kind === 'taxi'
            ? floorH + 0.35
            : h - signH / 2 - 0.25;
    const signStyle =
      lm.kind === 'bakery'
        ? { bg: '#fff3e0', fg: '#b3411c', border: '#d8582f' }
        : lm.kind === 'temple'
          ? { bg: '#fff3e0', fg: '#a63d16', border: '#d9772b' }
          : lm.kind === 'taxi'
            ? { bg: '#f7f2e8', fg: '#b3362c', border: '#b3362c' }
            : lm.kind === 'hotel'
              ? { bg: '#fff3e0', fg: '#8f2f1f', border: '#8f4a32' }
              : { bg: '#1b3a2d', fg: '#fff3d8', border: '#d8b45c' };
    const signMat = kit.sign({
      text: lm.name.toUpperCase(),
      sub: lm.sub?.toUpperCase(),
      background: signStyle.bg,
      foreground: signStyle.fg,
      border: signStyle.border,
    });
    kit.addBox(g, trim, lm.signWidth + 0.3, signH + 0.26, 0.16, 0, signY, d / 2 + 0.12);
    kit.addPlane(g, signMat, lm.signWidth, signH, 0, signY, d / 2 + 0.215);
    if (lm.kind === 'bakery') {
      for (const side of [-1, 1]) {
        kit.addBox(g, trim, lm.signWidth * 0.42, 0.1, 1.2, side * w * 0.28, 2.6, d / 2 + 0.55, 0, 0, 0.32);
      }
    }

    const rotation = lm.facing < 0 ? Math.PI : 0;
    this.addCollider(
      lm.id,
      lm.x,
      lm.z,
      w / 2 + 0.25,
      d / 2 + (lm.kind === 'school' ? 1.6 : 0.5),
      rotation,
      baseY - 0.8,
      baseY + h + 2.0,
    );
  }

  // ---- Traced residential / commercial buildings ---------------------------

  /** True when an oriented footprint would touch any cluster zone. */
  private overlapsCluster(x: number, z: number, halfW: number, halfD: number, yaw: number): boolean {
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const ex = Math.abs(c) * halfW + Math.abs(sn) * halfD;
    const ez = Math.abs(sn) * halfW + Math.abs(c) * halfD;
    for (const cluster of CLUSTERS) {
      if (
        x + ex > cluster.minX - 0.65 &&
        x - ex < cluster.maxX + 0.65 &&
        z + ez > cluster.minZ - 0.65 &&
        z - ez < cluster.maxZ + 0.65
      ) {
        return true;
      }
    }
    return false;
  }

  private findHousePlacement(
    origX: number,
    origZ: number,
    halfW: number,
    halfD: number,
    isRightZone: boolean,
    rightZoneX: number,
  ): { x: number; z: number; yaw: number; road: { px: number; pz: number; full: number } } | null {
    const road = this.nearestRoad(origX, origZ);
    if (!road) return null;
    const dx = origX - road.px;
    const dz = origZ - road.pz;
    const len = Math.hypot(dx, dz);
    const outwardX = len > 0.01 ? dx / len : 0;
    const outwardZ = len > 0.01 ? dz / len : 1;
    const frontX = -outwardX;
    const frontZ = -outwardZ;
    const yaw = Math.atan2(frontX, frontZ);
    const targetDist = road.full + halfD + 1.0;
    const segDx = road.bx - road.ax;
    const segDz = road.bz - road.az;
    const segLen = Math.hypot(segDx, segDz) || 1;
    const tangentX = segDx / segLen;
    const tangentZ = segDz / segLen;
    const baseX = road.px + outwardX * targetDist;
    const baseZ = road.pz + outwardZ * targetDist;
    const spacing = halfW * 2 + 0.45;
    const offsets = [0, spacing, -spacing, spacing * 2, -spacing * 2, spacing * 3, -spacing * 3, spacing * 4, -spacing * 4, spacing * 5, -spacing * 5, spacing * 6, -spacing * 6, spacing * 7, -spacing * 7];
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const ex = Math.abs(c) * halfW + Math.abs(sn) * halfD;
    const ez = Math.abs(sn) * halfW + Math.abs(c) * halfD;
    for (const offset of offsets) {
      const x = baseX + tangentX * offset;
      const z = baseZ + tangentZ * offset;
      if (isRightZone && x <= rightZoneX) continue;
      if (!isRightZone && x > rightZoneX) continue;
      if (this.overlapsCluster(x, z, halfW, halfD, yaw)) continue;
      if (
        x - ex < CITY_BOUNDS.minX + 0.6 ||
        x + ex > CITY_BOUNDS.maxX - 0.6 ||
        z - ez < CITY_BOUNDS.minZ + 0.6 ||
        z + ez > CITY_BOUNDS.maxZ - 0.6
      ) {
        continue;
      }
      // The house must face directly onto a road with a short front walkway gap.
      const nearest = this.nearestRoad(x, z);
      if (!nearest) continue;
      const toRoadX = nearest.px - x;
      const toRoadZ = nearest.pz - z;
      const toRoadLen = Math.hypot(toRoadX, toRoadZ);
      if (toRoadLen < 0.1) continue;
      const facing = (frontX * toRoadX + frontZ * toRoadZ) / toRoadLen;
      const gap = toRoadLen - halfD - nearest.full;
      if (facing < 0.85 || gap < 0.4 || gap > 4) continue;
      if (!this.footprintClear(x, z, halfW, halfD, 0.05, yaw)) continue;
      if (this.overlapsCollider(x, z, halfW, halfD, 0.2, yaw)) continue;
      return { x, z, yaw, road: nearest };
    }
    return null;
  }

  /** Paved path from a house's front door to the nearest footpath edge. */
  private addHouseWalkway(
    cx: number,
    cz: number,
    yaw: number,
    halfD: number,
    road: { px: number; pz: number; full: number },
    mat: Material,
    baseY: number,
  ): void {
    const frontX = Math.sin(yaw);
    const frontZ = Math.cos(yaw);
    const doorX = cx + frontX * halfD;
    const doorZ = cz + frontZ * halfD;
    const dx = road.px - cx;
    const dz = road.pz - cz;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    if ((frontX * dx + frontZ * dz) / len < 0.2) return;
    const edgeX = road.px + ((cx - road.px) / len) * road.full;
    const edgeZ = road.pz + ((cz - road.pz) / len) * road.full;
    const px = edgeX - doorX;
    const pz = edgeZ - doorZ;
    const pathLen = Math.hypot(px, pz);
    if (pathLen < 0.05 || pathLen > 8) return;
    this.kit.addBox(
      this.group,
      mat,
      1.5,
      0.06,
      pathLen + 0.12,
      (doorX + edgeX) / 2,
      baseY + 0.1,
      (doorZ + edgeZ) / 2,
      Math.atan2(px, pz),
      0,
      0,
      false,
    );
  }

  private buildMapBuildings(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const roofs = HOUSE_ROOFS.map((c) => kit.material(c, 0.9));
    const walls = HOUSE_WALLS.map((c) => kit.material(c, 0.93));
    const trims = HOUSE_TRIMS.map((c) => kit.material(c, 0.86));
    const creamWall = kit.material(0xe9dfc5, 0.93);
    const glass = kit.material(0x253c4b, 0.16, 0.25);
    const glassWarm = kit.material(0x516b70, 0.18, 0.2);
    const iron = kit.material(0x2a2f33, 0.6, 0.3);
    const doorMat = kit.material(0x4a3628, 0.85);
    const tankMat = kit.material(0x2c3135, 0.7, 0.1);
    const walkwayMat = kit.material(0xa87f5f, 0.9);
    const rightZoneX = mapX(1846);

    const sets: ReadonlyArray<{
      rects: typeof MAP_BUILDINGS | typeof SW_BUILDINGS;
      fx: (v: number) => number;
      fz: (v: number) => number;
      prefix: string;
      seedBase: number;
    }> = [
      { rects: MAP_BUILDINGS, fx: mapX, fz: mapZ, prefix: 'grid-b', seedBase: 0 },
      { rects: SW_BUILDINGS, fx: swX, fz: swZ, prefix: 'grid-sw', seedBase: 10000 },
    ];
    for (const set of sets) set.rects.forEach((rect, index) => {
      const [rx, ry, rw, rh, cream] = rect;
      const origCx = set.fx(rx + rw / 2);
      const origCz = set.fz(ry + rh / 2);
      const width = Math.max(2.6, rw * MAP_SCALE - 0.12);
      const depth = Math.max(2.6, rh * MAP_SCALE - 0.12);
      const buildIndex = set.seedBase + index;
      const halfW = width / 2;
      const halfD = depth / 2;
      // Clusters are rebuilt as uniform road-facing houses with walkways.
      if (clusterAt(origCx, origCz)) return;
      const isRightZone = origCx > rightZoneX;
      const placement = this.findHousePlacement(origCx, origCz, halfW, halfD, isRightZone, rightZoneX);
      if (!placement) return;
      const cx = placement.x;
      const cz = placement.z;
      const yaw = placement.yaw;
      const houseRoad = placement.road;
      const seed = hashSeed(buildIndex + 1, rx * 0.013 + ry * 0.007);
      const seed2 = hashSeed(buildIndex + 7, ry * 0.011 + rx * 0.004);
      const areaPx = rw * rh;
      const floors = isRightZone ? 5 : areaPx < 380 ? 1 : 2;
      const groundH = 3.15;
      const floorH = 3.0;
      const h = groundH + (floors - 1) * floorH;
      const bodyH = h + 0.32;
      const wall = cream ? creamWall : walls[Math.floor(seed * walls.length) % walls.length]!;
      const trim = trims[Math.floor(seed2 * trims.length) % trims.length]!;
      const roof = roofs[Math.floor(hashSeed(buildIndex + 13, rx * 0.006 + ry * 0.009) * roofs.length) % roofs.length]!;

      const g = new Group();
      g.name = `${set.prefix}-building-${index}`;
      g.position.set(cx, baseY, cz);
      g.rotation.y = yaw;
      this.group.add(g);
      this.addHouseWalkway(cx, cz, yaw, halfD, houseRoad, walkwayMat, baseY);

      // Plastered walls, plinth and storey bands.
      kit.addBox(g, wall, width, bodyH, depth, 0, bodyH / 2, 0);
      kit.addBox(g, trim, width + 0.16, 0.38, depth + 0.16, 0, 0.19, 0);
      kit.addBox(g, trim, width + 0.1, 0.16, depth + 0.1, 0, bodyH - 0.02, 0);
      for (let f = 1; f < floors; f++) {
        kit.addBox(g, trim, width + 0.12, 0.16, depth + 0.12, 0, f * floorH + 0.04, 0);
      }

      // Flat concrete roof with parapet, front terrace railing, stair bulkhead and water tank.
      const roofBase = bodyH;
      kit.addBox(g, roof, width + 0.24, 0.2, depth + 0.24, 0, roofBase + 0.1, 0);
      const parH = 0.55;
      const parT = 0.2;
      for (const side of [-1, 1]) {
        kit.addBox(g, wall, width + 0.2, parH, parT, 0, roofBase + 0.2 + parH / 2, side * (halfD - 0.02));
        kit.addBox(g, trim, width + 0.28, 0.1, parT + 0.12, 0, roofBase + 0.2 + parH + 0.05, side * (halfD - 0.02));
        kit.addBox(g, wall, parT, parH, depth + 0.2, side * (halfW - 0.02), roofBase + 0.2 + parH / 2, 0);
        kit.addBox(g, trim, parT + 0.12, 0.1, depth + 0.28, side * (halfW - 0.02), roofBase + 0.2 + parH + 0.05, 0);
      }
      const railY = roofBase + 0.2 + parH + 0.1;
      const railW = Math.max(1.4, width * 0.86);
      kit.addBox(g, iron, railW, 0.07, 0.07, 0, railY + 0.55, halfD - 0.02);
      kit.addBox(g, iron, railW, 0.06, 0.06, 0, railY + 0.28, halfD - 0.02);
      for (let k = 0; k <= 4; k++) {
        const px = -railW / 2 + (k * railW) / 4;
        kit.addBox(g, iron, 0.06, 0.6, 0.06, px, railY + 0.3, halfD - 0.02);
      }
      const bulkW = Math.min(2.8, width * 0.3);
      const bulkD = Math.min(2.4, depth * 0.35);
      if (width > 4.2 && depth > 4.2) {
        kit.addBox(g, wall, bulkW, 1.9, bulkD, -width * 0.18, roofBase + 0.2 + 0.95, -depth * 0.18);
        kit.addBox(g, roof, bulkW + 0.22, 0.14, bulkD + 0.22, -width * 0.18, roofBase + 0.2 + 1.95, -depth * 0.18);
        kit.addCylinder(g, tankMat, 0.55, 1.25, width * 0.22, roofBase + 0.2 + 0.63, -depth * 0.15);
      }

      // Windows on all four sides with plaster sills/lintels and iron grilles on the front.
      const bays = Math.max(1, Math.floor(width / 3.8));
      const bayW = width / bays;
      const sideBays = Math.max(1, Math.floor(depth / 3.8));
      const sideBayD = depth / sideBays;
      for (let floor = 0; floor < floors; floor++) {
        const wy = floor * floorH + 1.78;
        for (let b = 0; b < bays; b++) {
          if (floor === 0 && b === Math.floor(bays / 2)) continue;
          const bx = -width / 2 + bayW * (b + 0.5);
          const winW = Math.min(1.25, bayW * 0.52);
          if (width > 3.4) {
            const winMat = floor === 0 && b % 2 === 0 ? glassWarm : glass;
            kit.addBox(g, winMat, winW, 1.3, 0.08, bx, wy, halfD + 0.02, 0, 0, 0, false);
            kit.addBox(g, winMat, winW, 1.3, 0.08, bx, wy, -halfD - 0.02, 0, 0, 0, false);
            // Front plaster frame, decorative grille bars; back simple frame.
            kit.addBox(g, trim, winW + 0.34, 0.12, 0.16, bx, wy - 0.8, halfD + 0.04, 0, 0, 0, false);
            kit.addBox(g, trim, winW + 0.34, 0.1, 0.16, bx, wy + 0.8, halfD + 0.04, 0, 0, 0, false);
            for (const sx of [-0.24, 0.24]) {
              kit.addBox(g, iron, 0.055, 1.28, 0.055, bx + sx * winW, wy, halfD + 0.1, 0, 0, 0, false);
            }
            kit.addBox(g, trim, winW + 0.3, 0.1, 0.14, bx, wy - 0.78, -halfD - 0.04, 0, 0, 0, false);
          }
        }
        if (depth > 3.4) {
          for (let b = 0; b < sideBays; b++) {
            const bz = -depth / 2 + sideBayD * (b + 0.5);
            const winD = Math.min(1.25, sideBayD * 0.5);
            kit.addBox(g, glass, 0.08, 1.3, winD, halfW + 0.02, wy, bz, 0, 0, 0, false);
            kit.addBox(g, glass, 0.08, 1.3, winD, -halfW - 0.02, wy, bz, 0, 0, 0, false);
            kit.addBox(g, trim, 0.14, 0.1, winD + 0.28, halfW + 0.02, wy - 0.78, bz, 0, 0, 0, false);
          }
        }
      }
      // Front door and side lights.
      kit.addBox(g, doorMat, Math.min(1.05, width * 0.3), 2.05, 0.1, 0, 1.03, halfD + 0.03, 0, 0, 0, false);
      kit.addBox(g, trim, Math.min(1.4, width * 0.36), 0.14, 0.18, 0, 2.15, halfD + 0.05, 0, 0, 0, false);
      if (width > 6) {
        kit.addBox(g, glass, 1.0, 1.2, 0.08, -width * 0.25, 1.75, halfD + 0.02, 0, 0, 0, false);
        kit.addBox(g, glass, 1.0, 1.2, 0.08, width * 0.25, 1.75, halfD + 0.02, 0, 0, 0, false);
      }

      // Indian house facade: projecting porch with pillars and a triangular pediment.
      const canProject =
        this.footprintClear(cx, cz, halfW + 0.1, halfD + 0.62, 0.12, yaw) &&
        !this.overlapsCollider(cx, cz, halfW + 0.1, halfD + 0.62, 0.08, yaw);
      const proj = canProject ? 0.55 : 0.16;
      const porchW = Math.min(Math.max(2.7, width * 0.42), 5.0);
      const canopyY = floors === 1 ? 2.95 : groundH + 0.03;
      const porchZ = halfD + proj * 0.62;
      for (const sx of [-1, 1]) {
        kit.addBox(g, trim, 0.3, canopyY, 0.26, sx * porchW * 0.5, canopyY / 2, porchZ);
      }
      kit.addBox(g, trim, porchW + 0.52, 0.2, proj + 0.34, 0, canopyY + 0.02, halfD + (proj + 0.12) / 2);
      const pedBase = canopyY + 0.14;
      const pedZ = halfD + (proj + 0.12) / 2;
      kit.addPrism(g, trim, porchW + 0.64, 0.88, proj + 0.24, 0, pedBase, pedZ);
      kit.addBox(g, trim, porchW + 0.66, 0.1, proj + 0.3, 0, pedBase + 0.84, pedZ);
      if (floors >= 2 && canopyY < bodyH - 1) {
        kit.addBox(g, iron, porchW, 0.06, 0.06, 0, canopyY + 0.98, halfD + proj + 0.14);
        for (let k = 0; k <= 3; k++) {
          const px = -porchW * 0.45 + (k * porchW * 0.9) / 3;
          kit.addBox(g, iron, 0.055, 0.8, 0.055, px, canopyY + 0.58, halfD + proj + 0.14);
        }
      }

      this.addCollider(
        `${set.prefix}-${index}`,
        cx,
        cz,
        halfW + 0.08,
        halfD + (canProject ? proj + 0.16 : 0.05),
        yaw,
        baseY - 0.8,
        baseY + bodyH + 2.4,
        true,
        true,
      );
    });
  }

  // ---- West boundary lake ---------------------------------------------------

  private buildLake(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const shore = LAKE_SHORE;
    const waterMat = new MeshStandardMaterial({
      color: 0x53a4c4,
      roughness: 0.2,
      metalness: 0.12,
    });
    kit.disposables.push(waterMat);
    const positions: number[] = [];
    const uvs: number[] = [];
    const waterY = baseY + 0.05;
    const left = CITY_BOUNDS.minX;
    for (let i = 0; i < shore.length - 1; i++) {
      const a = shore[i]!;
      const b = shore[i + 1]!;
      const ax = left, az = a[1];
      const bx = a[0], bz = a[1];
      const cx = left, cz = b[1];
      const dx = b[0], dz = b[1];
      positions.push(
        ax, waterY + westElevationAt(ax, az), az,
        cx, waterY + westElevationAt(cx, cz), cz,
        bx, waterY + westElevationAt(bx, bz), bz,
        bx, waterY + westElevationAt(bx, bz), bz,
        cx, waterY + westElevationAt(cx, cz), cz,
        dx, waterY + westElevationAt(dx, dz), dz,
      );
      for (const [px, pz] of [[ax, az], [cx, cz], [bx, bz], [bx, bz], [cx, cz], [dx, dz]]) {
        uvs.push(px / 16, pz / 16);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    geometry.computeVertexNormals();
    const water = new Mesh(geometry, waterMat);
    water.name = 'LakeWater';
    water.receiveShadow = true;
    this.group.add(water);

    // Stone embankment + barrier colliders following the shoreline.
    const stone = kit.material(0xb9b0a0, 0.93);
    const stoneCap = kit.material(0xd2c9b7, 0.92);
    for (let i = 0; i < shore.length - 1; i++) {
      const a = shore[i]!;
      const b = shore[i + 1]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const dirX = dx / len;
      const dirZ = dz / len;
      const rot = Math.atan2(-dirZ, dirX);
      const off = 0.28;
      const mx = (a[0] + b[0]) / 2 + dirZ * off;
      const mz = (a[1] + b[1]) / 2 - dirX * off;
      const segY = baseY + westElevationAt(mx, mz);
      kit.addBox(this.group, stone, len + 0.3, 0.46, 0.56, mx, segY + 0.23, mz, rot);
      kit.addBox(this.group, stoneCap, len + 0.34, 0.1, 0.7, mx, segY + 0.5, mz, rot);
      this.addCollider(
        `lake-bank-${i}`,
        mx,
        mz,
        len / 2 + 0.25,
        0.42,
        rot,
        segY - 0.6,
        segY + 1.0,
        true,
        false,
      );
    }
  }

  // ---- Roundabout planters -------------------------------------------------

  private buildRoundaboutPlanters(): void {
    const kit = this.kit;
    const baseY = this.track.roadY;
    const stone = kit.material(0xcfc6b2, 0.92);
    const soil = kit.material(0x5d7a4a, 0.96);
    const flowerRed = kit.material(0xd65d5d, 0.85);
    const flowerYellow = kit.material(0xf0c95a, 0.85);
    for (const rb of ROUNDABOUTS) {
      const islandR = rb.radius - rb.halfWidth;
      const planterR = Math.max(2.2, islandR - 4.2);
      kit.addCylinder(this.group, stone, planterR, 0.28, rb.x, baseY + 0.14, rb.z);
      kit.addCylinder(this.group, soil, planterR - 0.45, 0.34, rb.x, baseY + 0.24, rb.z);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rr = planterR * 0.55;
        kit.addCylinder(
          this.group,
          i % 2 === 0 ? flowerRed : flowerYellow,
          0.35,
          0.35,
          rb.x + Math.cos(a) * rr,
          baseY + 0.55,
          rb.z + Math.sin(a) * rr,
        );
      }
      this.addCollider(
        `roundabout-planter-${rb.id}`,
        rb.x,
        rb.z,
        planterR,
        planterR,
        0,
        baseY - 0.8,
        baseY + 1.2,
        false,
        false,
      );
      // Big central pole landmark in the middle of the roundabout.
      const poleMat = kit.material(0x34403d, 0.52, 0.35);
      const gold = kit.material(0xd8b45c, 0.45, 0.35);
      kit.addCylinder(this.group, stone, planterR * 0.42, 0.6, rb.x, baseY + 0.3, rb.z);
      kit.addCylinder(this.group, poleMat, 0.34, 20, rb.x, baseY + 10.3, rb.z);
      for (const height of [10.8, 15.4]) {
        kit.addCylinder(this.group, gold, 0.5, 0.22, rb.x, baseY + height, rb.z);
      }
      kit.addCylinder(this.group, gold, 0.62, 0.9, rb.x, baseY + 20.6, rb.z);
      kit.addCylinder(this.group, gold, 0.16, 1.2, rb.x, baseY + 21.6, rb.z);
      this.addCollider(
        `roundabout-pole-${rb.id}`,
        rb.x,
        rb.z,
        0.55,
        0.55,
        0,
        baseY,
        baseY + 22.2,
        false,
        false,
      );
    }
  }
}
