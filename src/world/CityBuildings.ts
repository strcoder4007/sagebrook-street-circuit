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
  LANDMARKS,
  MAP_SCALE,
  PARKS,
  ROADS,
  ROUNDABOUTS,
  distanceToRoundabout,
  distanceToSegment,
  inPark,
  mapX,
  mapZ,
  type LandmarkDef,
  type ParkDef,
} from './Layout';
import { MAP_BUILDINGS } from './mapBuildings';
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

const WALL_COLORS = [0xd7c3a6, 0xc9a985, 0xbb876a, 0xe0d4bd, 0xb3bdb5, 0xd9b79a, 0xc7b299, 0xa9b7bf] as const;
const ROOF_COLORS = [0x4b5057, 0x5a5e64, 0x8a5a45, 0x9b6b52, 0x555a60] as const;

function hashSeed(a: number, b: number): number {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Riny Land city district traced from the reference map:
 * - ten named neighbourhood parks with lawns, signs and planted borders,
 * - signposted landmarks (NHAI office, Saumya's Sugarplum, Solarova Energy,
 *   Henry Harvin, The Indian Revolutionary School),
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
    this.buildMapBuildings();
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

  /** Footprint clearance test used to guarantee buildings never touch streets or parks. */
  private footprintClear(x: number, z: number, halfW: number, halfD: number, margin = 0.15): boolean {
    const corners: Array<[number, number]> = [
      [x - halfW, z - halfD],
      [x + halfW, z - halfD],
      [x - halfW, z + halfD],
      [x + halfW, z + halfD],
      [x, z],
    ];
    for (const [px, pz] of corners) {
      for (const road of ROADS) {
        const d = distanceToSegment(px, pz, road.ax, road.az, road.bx, road.bz).distance;
        if (d < road.halfWidth + road.kerbWidth + road.sidewalkWidth + margin) return false;
      }
      for (const rb of ROUNDABOUTS) {
        const radial = Math.hypot(px - rb.x, pz - rb.z);
        const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
        if (radial < outer + margin) return false;
        if (distanceToRoundabout(px, pz, rb) < rb.halfWidth + margin) return false;
      }
      if (inPark(px, pz, 0.15)) return false;
    }
    return true;
  }

  // ---- Parks ---------------------------------------------------------------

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
      kit.addBox(this.group, pathMat, 2.2, 0.03, depth - 5, cx, baseY + 0.055, cz, 0, 0, 0, false);
      kit.addBox(this.group, pathMat, width - 5, 0.03, 2.2, cx, baseY + 0.056, cz, 0, 0, 0, false);
      // Park sign at the south edge facing the street.
      this.buildParkSign(park, postMat, trimMat, baseY);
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

    const width = Math.min(7.2, Math.max(4.8, (park.maxX - park.minX) * 0.55));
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

  // ---- Landmarks -----------------------------------------------------------

  private buildLandmarks(): void {
    for (const lm of LANDMARKS) this.buildLandmark(lm);
  }

  private buildLandmark(lm: LandmarkDef): void {
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const g = new Group();
    g.name = lm.id;
    g.position.set(lm.x, baseY, lm.z);
    g.rotation.y = lm.facing < 0 ? Math.PI : 0;
    this.group.add(g);

    const palette: Record<LandmarkDef['kind'], { wall: number; trim: number; roof: number; floors: number }> = {
      office: { wall: 0xe9e2d2, trim: 0x3d6b58, roof: 0x4a5056, floors: lm.id === 'landmark-school' ? 2 : 2 },
      school: { wall: 0xe6d6b4, trim: 0x8f4a32, roof: 0x8f4a32, floors: 2 },
      shop: { wall: 0xdde3df, trim: 0x2e6c62, roof: 0x4b5057, floors: 1 },
      bakery: { wall: 0xf2d7ad, trim: 0xd8582f, roof: 0x8a5a45, floors: 1 },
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
    const signY = lm.kind === 'bakery' ? h + 0.75 : h - signH / 2 - 0.25;
    const signMat = kit.sign({
      text: lm.name.toUpperCase(),
      sub: lm.sub?.toUpperCase(),
      background: lm.kind === 'bakery' ? '#fff3e0' : '#1b3a2d',
      foreground: lm.kind === 'bakery' ? '#b3411c' : '#fff3d8',
      border: lm.kind === 'bakery' ? '#d8582f' : '#d8b45c',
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

  private buildMapBuildings(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const roofs = ROOF_COLORS.map((c) => kit.material(c, 0.84));
    const walls = WALL_COLORS.map((c) => kit.material(c, 0.9));
    const creamWall = kit.material(0xefe2c4, 0.88);
    const glass = kit.material(0x2d4a5d, 0.18, 0.28);
    const doorMat = kit.material(0x40352c, 0.85);
    const trim = kit.material(0xe3dac8, 0.86);
    const roofSlab = kit.material(0x474b50, 0.88);

    MAP_BUILDINGS.forEach((rect, index) => {
      const [rx, ry, rw, rh, cream] = rect;
      const cx = mapX(rx + rw / 2);
      const cz = mapZ(ry + rh / 2);
      const width = Math.max(2.6, rw * MAP_SCALE - 0.12);
      const depth = Math.max(2.6, rh * MAP_SCALE - 0.12);
      const halfW = width / 2;
      const halfD = depth / 2;
      if (!this.footprintClear(cx, cz, halfW, halfD, 0.05)) return;
      if (
        cx - halfW < CITY_BOUNDS.minX + 0.6 ||
        cx + halfW > CITY_BOUNDS.maxX - 0.6 ||
        cz - halfD < CITY_BOUNDS.minZ + 0.6 ||
        cz + halfD > CITY_BOUNDS.maxZ - 0.6
      ) {
        return;
      }

      const seed = hashSeed(index + 1, rx * 0.013 + ry * 0.007);
      const areaPx = rw * rh;
      const floors = areaPx < 320 ? 1 : areaPx < 1100 ? 2 : areaPx < 2600 ? 3 : 4;
      const groundH = 3.15;
      const floorH = 3.0;
      const h = groundH + (floors - 1) * floorH;
      const bodyH = h + 0.35;
      const wall = cream ? creamWall : walls[Math.floor(seed * walls.length) % walls.length]!;
      const roof = roofs[Math.floor(hashSeed(index + 7, ry * 0.011) * roofs.length) % roofs.length]!;

      const g = new Group();
      g.name = `grid-building-${index}`;
      g.position.set(cx, baseY, cz);
      this.group.add(g);

      kit.addBox(g, wall, width, bodyH, depth, 0, bodyH / 2, 0);
      kit.addBox(g, trim, width + 0.14, 0.32, depth + 0.14, 0, bodyH + 0.02, 0);
      if (seed > 0.45) {
        // Pitched roof.
        const roofH = Math.min(2.0, Math.max(1.1, Math.min(width, depth) * 0.16));
        kit.addPrism(g, roof, width + 0.35, roofH, depth + 0.35, 0, bodyH + 0.16, 0);
      } else {
        // Flat roof with parapet slab + rooftop tank box.
        kit.addBox(g, roofSlab, width + 0.2, 0.2, depth + 0.2, 0, bodyH + 0.2, 0);
        if (width > 5 && depth > 5) {
          kit.addBox(g, roof, Math.min(2.2, width * 0.25), 0.9, Math.min(1.8, depth * 0.25), -width * 0.2, bodyH + 0.75, -depth * 0.15);
        }
      }

      // Facade windows on all four sides.
      const bays = Math.max(1, Math.floor(width / 3.8));
      const bayW = width / bays;
      const sideBays = Math.max(1, Math.floor(depth / 3.8));
      const sideBayD = depth / sideBays;
      for (let floor = 0; floor < floors; floor++) {
        const wy = floor * floorH + 1.78;
        for (let b = 0; b < bays; b++) {
          if (floor === 0 && b === Math.floor(bays / 2)) continue;
          const bx = -width / 2 + bayW * (b + 0.5);
          const winW = Math.min(1.25, bayW * 0.5);
          if (width > 3.4) {
            kit.addBox(g, glass, winW, 1.3, 0.08, bx, wy, halfD + 0.02, 0, 0, 0, false);
            kit.addBox(g, glass, winW, 1.3, 0.08, bx, wy, -halfD - 0.02, 0, 0, 0, false);
          }
        }
        if (depth > 3.4) {
          for (let b = 0; b < sideBays; b++) {
            const bz = -depth / 2 + sideBayD * (b + 0.5);
            const winD = Math.min(1.25, sideBayD * 0.5);
            kit.addBox(g, glass, 0.08, 1.3, winD, halfW + 0.02, wy, bz, 0, 0, 0, false);
            kit.addBox(g, glass, 0.08, 1.3, winD, -halfW - 0.02, wy, bz, 0, 0, 0, false);
          }
        }
      }
      // Door on the south face (and north face for wider buildings).
      kit.addBox(g, doorMat, Math.min(1.05, width * 0.3), 2.05, 0.1, 0, 1.03, halfD + 0.03, 0, 0, 0, false);
      if (width > 6) {
        kit.addBox(g, glass, 1.0, 1.2, 0.08, -width * 0.25, 1.75, halfD + 0.02, 0, 0, 0, false);
        kit.addBox(g, glass, 1.0, 1.2, 0.08, width * 0.25, 1.75, halfD + 0.02, 0, 0, 0, false);
      }

      this.addCollider(
        `grid-b-${index}`,
        cx,
        cz,
        halfW + 0.05,
        halfD + 0.05,
        0,
        baseY - 0.8,
        baseY + bodyH + 2.2,
      );
    });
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
    }
  }
}
