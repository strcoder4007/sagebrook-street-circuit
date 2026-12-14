import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type BufferGeometry,
  type ColorRepresentation,
  type Material,
  type Object3D,
} from 'three';
import { CONFIG } from '../config';
import { makeBoxCollider } from '../physics/carCollision';
import type { BoxCollider } from '../physics/CollisionWorld';
import { mergeStaticGroup } from '../utils/StaticMerge';
import type { Terrain } from './Terrain';
import { createTrackFrame, type StreetEdge, type Track } from './Track';
import { TOWNHOUSE_DEPTH, TOWNHOUSE_WIDTH, type TerraceRow } from './Townhouse';

interface TreeCandidate {
  x: number;
  z: number;
  scale: number;
  tone: number;
}

const LEAF_COLORS = [0x5d8d45, 0x6d9c4c, 0x4e7f42] as const;
const TREE_TARGET = 104;
const TREE_MIN_SPACING = 4.8;
const TREE_MAX_RADIUS = 113;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Heritage-green gateway sign reading RINY LAND. */
function createBannerTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 224;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = '#143328';
  ctx.fillRect(0, 0, 1024, 224);
  ctx.strokeStyle = '#d8b45c';
  ctx.lineWidth = 5;
  ctx.strokeRect(13, 13, 998, 198);
  ctx.strokeStyle = 'rgba(216, 180, 92, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 976, 176);

  ctx.fillStyle = '#fff3d8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = 'RINY LAND';
  let fontSize = 150;
  do {
    ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
    fontSize -= 4;
  } while (ctx.measureText(title).width > 880 && fontSize > 60);
  ctx.fillText(title, 512, 98);
  ctx.fillStyle = '#e2c57e';
  ctx.font = '600 28px "Avenir Next", "Segoe UI", Arial, sans-serif';
  ctx.fillText('O P E N   C O U N T R Y   D R I V E', 512, 182);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createWelcomeTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  ctx.fillStyle = '#1b3a2d';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#d8b45c';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 176);
  ctx.fillStyle = '#fff3d8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 76px Georgia, "Times New Roman", serif';
  ctx.fillText('RINY LAND', 256, 78);
  ctx.fillStyle = '#e2c57e';
  ctx.font = '600 20px "Avenir Next", "Segoe UI", Arial, sans-serif';
  ctx.fillText('ROAM FREELY  ·  EXPLORE THE TOWN', 256, 142);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Riny Land street dressing: cast-iron lamps, 100+ plane trees, benches, bins,
 * pillar boxes, bollards, a bus shelter, parked cars, the RINY LAND gateway
 * arch + welcome board, and the circular stone map boundary wall. Every prop
 * registers a box collider for the free-roam car. All visuals are baked into a
 * handful of merged meshes at the end of construction.
 */
export class Streetscape {
  readonly group = new Group();
  readonly vehicleColliders: BoxCollider[] = [];
  readonly boundaryWallRadius = CONFIG.world.boundaryRadius + 0.35;
  treeCount = 0;
  parkedCarCount = 0;

  private readonly boxGeometry = new BoxGeometry(1, 1, 1);
  private readonly cylinderGeometry = new CylinderGeometry(1, 1, 1, 8);
  private readonly thinCylinderGeometry = new CylinderGeometry(1, 1, 1, 6);
  private readonly coneGeometry = new ConeGeometry(1, 1, 4);
  private readonly leafGeometry = new IcosahedronGeometry(1, 1);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly mergedGeometries: BufferGeometry[] = [];
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private colliderSerial = 0;

  private readonly track: Track;
  private readonly terrain: Terrain;
  private readonly rows: readonly TerraceRow[];

  constructor(track: Track, terrain: Terrain, rows: readonly TerraceRow[]) {
    this.group.name = 'Streetscape';
    this.track = track;
    this.terrain = terrain;
    this.rows = rows;
    this.disposables.push(
      this.boxGeometry,
      this.cylinderGeometry,
      this.thinCylinderGeometry,
      this.coneGeometry,
      this.leafGeometry,
      this.planeGeometry,
    );

    this.buildLampPosts();
    this.buildTrees();
    this.buildStreetFurniture();
    this.buildParkedCars();
    this.buildGantry();
    this.buildWelcomeBoard();
    this.buildBoundaryWall();

    this.mergedGeometries.push(...mergeStaticGroup(this.group));
  }

  dispose(): void {
    for (const geometry of this.mergedGeometries) geometry.dispose();
    this.mergedGeometries.length = 0;
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    for (const item of this.disposables) item.dispose();
    this.disposables.length = 0;
    this.group.removeFromParent();
    this.group.clear();
    this.vehicleColliders.length = 0;
  }

  private material(color: ColorRepresentation, roughness = 0.88, metalness = 0): MeshStandardMaterial {
    const key = `${String(color)}:${roughness}:${metalness}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
      this.materials.set(key, material);
    }
    return material;
  }

  private addCollider(
    name: string,
    centerX: number,
    centerZ: number,
    halfWidth: number,
    halfDepth: number,
    rotation: number,
    baseY: number,
    topY: number,
  ): void {
    this.colliderSerial += 1;
    this.vehicleColliders.push(
      makeBoxCollider(
        `${name}-${this.colliderSerial}`,
        centerX,
        centerZ,
        halfWidth,
        halfDepth,
        rotation,
        baseY,
        topY,
      ),
    );
  }

  private addBox(
    parent: Object3D,
    material: Material,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true,
  ): Mesh {
    const mesh = new Mesh(this.boxGeometry, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private addCylinder(
    parent: Object3D,
    material: Material,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    geometry: CylinderGeometry = this.cylinderGeometry,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private addCone(
    parent: Object3D,
    material: Material,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(this.coneGeometry, material);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
    mesh.rotation.y = Math.PI / 4;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Group placed on a pavement; local +Z runs along the street, +X is left. */
  private placeOnEdge(edge: StreetEdge, along: number, lateral: number, parent: Object3D = this.group): Group {
    const group = new Group();
    group.position.set(
      edge.ax + edge.dirX * along + edge.rightX * lateral,
      this.track.sidewalkYForEdge(edge.index),
      edge.az + edge.dirZ * along + edge.rightZ * lateral,
    );
    group.rotation.y = edge.yaw;
    parent.add(group);
    return group;
  }

  /** Group placed on the road surface along an edge (parked cars). */
  private placeOnRoad(edge: StreetEdge, along: number, lateral: number): Group {
    const group = new Group();
    group.position.set(
      edge.ax + edge.dirX * along + edge.rightX * lateral,
      this.track.roadY,
      edge.az + edge.dirZ * along + edge.rightZ * lateral,
    );
    group.rotation.y = edge.yaw;
    this.group.add(group);
    return group;
  }

  private buildLampPosts(): void {
    const iron = this.material(0x1d2428, 0.58, 0.35);
    const brass = this.material(0x7d673d, 0.5, 0.35);
    const glass = this.material(0xffe3a8, 0.4, 0.05);
    glass.emissive.set(0xffc46d);
    glass.emissiveIntensity = 1.15;

    const { halfWidth, kerbWidth } = CONFIG.track;
    const lateral = halfWidth + kerbWidth + 0.38;
    for (const edge of this.track.edges) {
      for (const side of [-1, 1]) {
        for (let along = 4.5; along <= edge.length - 4.5; along += 17.5) {
          const lamp = this.placeOnEdge(edge, along, side * lateral);
          lamp.name = 'LampPost';
          this.addCylinder(lamp, iron, 0.14, 0.55, 0, 0.275, 0);
          this.addCylinder(lamp, iron, 0.055, 3.95, 0, 2.5, 0);
          this.addCylinder(lamp, brass, 0.1, 0.1, 0, 4.39, 0);
          this.addBox(lamp, glass, 0.27, 0.38, 0.27, 0, 4.63, 0);
          this.addCone(lamp, iron, 0.3, 0.26, 0, 4.95, 0);
          this.addCylinder(lamp, brass, 0.035, 0.12, 0, 5.14, 0);
          this.addCollider('lamp', lamp.position.x, lamp.position.z, 0.17, 0.17, 0, lamp.position.y, lamp.position.y + 5.2);
        }
      }
    }
  }

  private buildTrees(): void {
    const trunk = this.material(0x5d4632, 0.95, 0);
    const leaves = LEAF_COLORS.map((color) => this.material(color, 0.95, 0));
    const rng = createRng(20261215);
    const accepted: TreeCandidate[] = [];

    const insideRow = (x: number, z: number): boolean => {
      for (const row of this.rows) {
        const dx = x - row.group.position.x;
        const dz = z - row.group.position.z;
        const cos = Math.cos(row.group.rotation.y);
        const sin = Math.sin(row.group.rotation.y);
        const localX = dx * cos - dz * sin;
        const localZ = dx * sin + dz * cos;
        const halfWidth = (row.units * TOWNHOUSE_WIDTH) / 2 + 1.1;
        const halfDepth = TOWNHOUSE_DEPTH / 2 + 1.4;
        if (Math.abs(localX) < halfWidth && Math.abs(localZ) < halfDepth) return true;
      }
      return false;
    };

    const roadClearance =
      CONFIG.track.halfWidth +
      CONFIG.track.kerbWidth +
      CONFIG.track.sidewalkWidth +
      1.15;

    for (let attempt = 0; attempt < 7000 && accepted.length < TREE_TARGET; attempt++) {
      const angle = rng() * Math.PI * 2;
      const radius = Math.sqrt(rng()) * TREE_MAX_RADIUS;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (this.track.distanceToCenterline(x, z) < roadClearance) continue;
      if (insideRow(x, z)) continue;
      if (Math.abs(x) < 10 && Math.abs(z - 55) < 12) continue;

      let tooClose = false;
      for (const tree of accepted) {
        const dx = tree.x - x;
        const dz = tree.z - z;
        if (dx * dx + dz * dz < TREE_MIN_SPACING * TREE_MIN_SPACING) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      accepted.push({
        x,
        z,
        scale: 0.82 + rng() * 0.55,
        tone: Math.floor(rng() * LEAF_COLORS.length),
      });
    }

    for (const tree of accepted) {
      const group = new Group();
      group.name = 'PlaneTree';
      group.position.set(tree.x, this.terrain.getHeightAt(tree.x, tree.z), tree.z);
      this.group.add(group);

      this.addCylinder(group, trunk, 0.2 * tree.scale, 2.8 * tree.scale, 0, 1.4 * tree.scale, 0);
      const leafMaterial = leaves[tree.tone % leaves.length]!;
      const blobs: readonly (readonly [number, number, number, number])[] = [
        [0, 3.55, 0, 1.38],
        [0.58, 3.05, 0.22, 0.95],
        [-0.5, 3.1, -0.32, 0.9],
      ];
      for (const [bx, by, bz, scale] of blobs) {
        const mesh = new Mesh(this.leafGeometry, leafMaterial);
        mesh.position.set(bx * tree.scale, by * tree.scale, bz * tree.scale);
        mesh.scale.setScalar(scale * tree.scale);
        mesh.rotation.y = (bx + bz) * 1.3;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      this.addCollider(
        'tree',
        tree.x,
        tree.z,
        0.3 * tree.scale,
        0.3 * tree.scale,
        0,
        group.position.y,
        group.position.y + 5,
      );
    }
    this.treeCount = accepted.length;
  }

  private buildStreetFurniture(): void {
    const wood = this.material(0x8a5d3b, 0.86);
    const iron = this.material(0x1e2428, 0.6, 0.3);
    const binGreen = this.material(0x243f32, 0.72, 0.1);
    const postRed = this.material(0xc1281f, 0.48, 0.12);
    const gold = this.material(0xc9a244, 0.45, 0.3);
    const glass = this.material(0x4d6f80, 0.15, 0.25);
    const white = this.material(0xece7dc, 0.72, 0.05);
    const { halfWidth, kerbWidth } = CONFIG.track;
    const kerbLine = halfWidth + kerbWidth;

    const benchSites: ReadonlyArray<readonly [edge: number, along: number, side: -1 | 1]> = [
      [11, 58, -1], [11, 86, -1], [11, 36, 1],
      [6, 34, -1], [6, 92, 1], [6, 128, -1],
      [0, 15, 1], [2, 25, 1],
      [4, 23, 1], [8, 23, -1], [10, 17, -1],
    ];
    for (const [edgeIndex, along, side] of benchSites) {
      const edge = this.track.edges[edgeIndex];
      if (!edge) continue;
      const lateral = side * (kerbLine + 0.62);
      const bench = this.placeOnEdge(edge, along, lateral);
      const backOffset = -side * 0.22;
      this.addBox(bench, wood, 0.48, 0.065, 1.7, 0, 0.46, 0);
      this.addBox(bench, wood, 0.06, 0.42, 1.7, backOffset, 0.7, 0, 0, 0, side * 0.15);
      for (const z of [-0.65, 0.65]) {
        this.addBox(bench, iron, 0.44, 0.43, 0.06, 0, 0.215, z);
        this.addBox(bench, iron, 0.06, 0.48, 0.06, backOffset, 0.72, z);
      }
      this.addCollider('bench', bench.position.x, bench.position.z, 0.32, 0.92, edge.yaw, bench.position.y, bench.position.y + 1);
      const bin = this.placeOnEdge(edge, along + 2.2, side * (kerbLine + 0.42));
      this.addCylinder(bin, binGreen, 0.24, 0.85, 0, 0.425, 0);
      this.addCylinder(bin, iron, 0.27, 0.07, 0, 0.88, 0);
      this.addCollider('bin', bin.position.x, bin.position.z, 0.27, 0.27, 0, bin.position.y, bin.position.y + 1);
    }

    const postSites: ReadonlyArray<readonly [edge: number, along: number, side: -1 | 1]> = [
      [11, 16, -1], [1, 18, 1], [4, 16, 1], [6, 18, -1],
      [6, 120, 1], [9, 20, -1], [10, 18, 1], [3, 24, -1],
    ];
    for (const [edgeIndex, along, side] of postSites) {
      const edge = this.track.edges[edgeIndex];
      if (!edge) continue;
      const box = this.placeOnEdge(edge, along, side * (kerbLine + 0.55));
      this.addCylinder(box, postRed, 0.29, 1.12, 0, 0.56, 0);
      this.addCylinder(box, postRed, 0.34, 0.09, 0, 1.14, 0);
      this.addCone(box, postRed, 0.3, 0.22, 0, 1.29, 0);
      this.addBox(box, iron, 0.24, 0.045, 0.04, 0, 0.98, 0.285);
      this.addBox(box, white, 0.26, 0.2, 0.03, 0, 0.74, 0.285);
      this.addCollider('postbox', box.position.x, box.position.z, 0.34, 0.34, 0, box.position.y, box.position.y + 1.5);
    }

    // Bus shelter on the south street's north pavement (glass back on the house side).
    const southEdge = this.track.edges[11]!;
    const stop = this.placeOnEdge(southEdge, 92, -(kerbLine + 0.85));
    this.addBox(stop, iron, 0.08, 2.45, 0.08, 0.5, 1.225, -1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, 0.5, 1.225, 1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, -0.5, 1.225, -1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, -0.5, 1.225, 1.75);
    this.addBox(stop, iron, 1.45, 0.1, 3.85, 0, 2.48, 0);
    this.addBox(stop, glass, 0.04, 1.85, 3.35, 0.5, 1.38, 0);
    this.addBox(stop, glass, 1.05, 1.85, 0.04, 0, 1.38, -1.72);
    this.addBox(stop, wood, 0.38, 0.07, 2.3, 0.22, 0.48, 0);
    this.addBox(stop, iron, 0.06, 0.46, 0.06, 0.22, 0.23, -0.9);
    this.addBox(stop, iron, 0.06, 0.46, 0.06, 0.22, 0.23, 0.9);
    this.addBox(stop, white, 1.25, 0.045, 0.3, 0, 2.6, -1.25);
    this.addCollider(
      'bus-shelter',
      stop.position.x,
      stop.position.z,
      0.78,
      1.95,
      southEdge.yaw,
      stop.position.y,
      stop.position.y + 2.6,
    );
    const busSign = this.placeOnEdge(southEdge, 95.3, -(kerbLine + 0.38));
    this.addCylinder(busSign, iron, 0.045, 2.9, 0, 1.45, 0);
    this.addCylinder(busSign, postRed, 0.3, 0.06, 0, 2.55, 0);
    this.addCone(busSign, postRed, 0.3, 0.06, 0, 2.72, 0);
    this.addCylinder(busSign, white, 0.19, 0.07, 0, 2.55, 0);
    this.addCylinder(busSign, gold, 0.03, 0.1, 0, 2.83, 0);
    this.addCollider('bus-sign', busSign.position.x, busSign.position.z, 0.12, 0.12, 0, busSign.position.y, busSign.position.y + 3);

    const bollardSites: ReadonlyArray<readonly [edge: number, along: number, side: -1 | 1]> = [
      [11, 9.4, 1], [11, 9.4, -1], [2, 9.4, 1], [2, 9.4, -1],
      [6, 9.4, 1], [6, 9.4, -1], [8, 9.4, 1], [8, 9.4, -1],
      [0, 9.4, -1], [4, 9.4, 1], [5, 9.4, 1], [7, 9.4, -1],
    ];
    for (const [edgeIndex, along, side] of bollardSites) {
      const edge = this.track.edges[edgeIndex];
      if (!edge) continue;
      const bollard = this.placeOnEdge(edge, along, side * (kerbLine + 0.3));
      this.addCylinder(bollard, iron, 0.075, 0.85, 0, 0.425, 0, 0, 0, 0, this.thinCylinderGeometry);
      this.addCylinder(bollard, gold, 0.085, 0.06, 0, 0.82, 0, 0, 0, 0, this.thinCylinderGeometry);
      this.addCollider('bollard', bollard.position.x, bollard.position.z, 0.1, 0.1, 0, bollard.position.y, bollard.position.y + 0.9);
    }
  }

  /** Low-poly parked hatchbacks along quiet kerbs; static, merged and collidable. */
  private buildParkedCars(): void {
    const paints = [
      this.material(0x35658f, 0.4, 0.25),
      this.material(0xd8d2c4, 0.42, 0.2),
      this.material(0x8e3f35, 0.42, 0.22),
      this.material(0x51664d, 0.42, 0.22),
      this.material(0xd29a36, 0.4, 0.22),
    ];
    const glass = this.material(0x243b48, 0.12, 0.25);
    const rubber = this.material(0x17191b, 0.95, 0);
    const steel = this.material(0xb9bdc2, 0.35, 0.3);
    const headLamp = this.material(0xf2f4e8, 0.3, 0.05);
    headLamp.emissive.set(0xbfc7b0);
    headLamp.emissiveIntensity = 0.35;
    const tailLamp = this.material(0x8c1818, 0.4, 0.05);

    const sites: ReadonlyArray<readonly [edge: number, along: number, lateral: number]> = [
      [6, 28, 4.35],
      [6, 64, 4.35],
      [6, 104, -4.35],
      [8, 21, 4.35],
      [4, 24, 4.35],
      [10, 17, 4.35],
      [7, 22, -4.35],
    ];

    sites.forEach(([edgeIndex, along, lateral], index) => {
      const edge = this.track.edges[edgeIndex];
      if (!edge) return;
      const car = this.placeOnRoad(edge, along, lateral);
      car.name = 'ParkedCar';
      const paint = paints[index % paints.length]!;

      this.addBox(car, paint, 1.78, 0.5, 4.05, 0, 0.64, 0);
      this.addBox(car, paint, 1.8, 0.22, 0.55, 0, 0.92, -1.68);
      this.addBox(car, paint, 1.8, 0.22, 0.5, 0, 0.92, 1.72);
      this.addBox(car, glass, 1.56, 0.46, 2.0, 0, 1.1, -0.12);
      this.addBox(car, paint, 1.64, 0.09, 1.92, 0, 1.36, -0.12);
      this.addBox(car, paint, 0.07, 0.42, 0.08, -0.77, 1.1, 0.0);
      this.addBox(car, paint, 0.07, 0.42, 0.08, 0.77, 1.1, 0.0);
      this.addBox(car, rubber, 1.82, 0.16, 0.18, 0, 0.42, 2.02);
      this.addBox(car, rubber, 1.82, 0.16, 0.18, 0, 0.42, -2.0);
      this.addBox(car, headLamp, 0.36, 0.14, 0.05, -0.6, 0.78, 2.03);
      this.addBox(car, headLamp, 0.36, 0.14, 0.05, 0.6, 0.78, 2.03);
      this.addBox(car, tailLamp, 0.34, 0.14, 0.05, -0.6, 0.8, -2.03);
      this.addBox(car, tailLamp, 0.34, 0.14, 0.05, 0.6, 0.8, -2.03);
      for (const sx of [-1, 1]) {
        for (const sz of [-1.28, 1.28]) {
          this.addCylinder(car, rubber, 0.31, 0.22, sx * 0.82, 0.31, sz, 0, 0, Math.PI / 2);
          this.addCylinder(car, steel, 0.15, 0.235, sx * 0.82, 0.31, sz, 0, 0, Math.PI / 2);
        }
      }
      this.addCollider(
        'parked-car',
        car.position.x,
        car.position.z,
        0.98,
        2.15,
        edge.yaw,
        car.position.y,
        car.position.y + 1.45,
      );
      this.parkedCarCount += 1;
    });
  }

  private buildGantry(): void {
    const frame = createTrackFrame();
    this.track.frameAt(0, 0, frame);

    const gantry = new Group();
    gantry.name = 'RinyLandGateway';
    gantry.position.set(frame.x, this.track.sidewalkY, frame.z);
    gantry.rotation.y = frame.yaw;
    this.group.add(gantry);

    const steel = this.material(0x24352d, 0.55, 0.35);
    const trim = this.material(0xd8b45c, 0.5, 0.25);
    const base = this.material(0x777267, 0.92, 0);
    const span = CONFIG.track.halfWidth + 0.78;

    for (const side of [-1, 1]) {
      this.addBox(gantry, base, 0.7, 0.34, 0.7, side * span, 0.17, 0);
      this.addBox(gantry, steel, 0.26, 6.25, 0.26, side * span, 3.125, 0);
      this.addBox(gantry, trim, 0.32, 0.08, 0.32, side * span, 1.5, 0);
      this.addBox(gantry, trim, 0.32, 0.08, 0.32, side * span, 5.0, 0);
      // World-space post collider for the free-roam car.
      const postX = frame.x + Math.cos(frame.yaw) * side * span;
      const postZ = frame.z - Math.sin(frame.yaw) * side * span;
      this.addCollider(
        'gateway-post',
        postX,
        postZ,
        0.36,
        0.36,
        frame.yaw,
        this.track.sidewalkY,
        this.track.sidewalkY + 6.3,
      );
    }
    this.addBox(gantry, steel, span * 2 + 0.3, 0.3, 0.32, 0, 6.16, 0);
    this.addBox(gantry, trim, span * 2 + 0.3, 0.06, 0.36, 0, 6.34, 0);
    this.addBox(gantry, steel, span * 2 + 0.3, 0.14, 0.22, 0, 6.72, 0);
    for (let x = -span + 0.8; x < span; x += 1.6) {
      this.addBox(gantry, steel, 0.09, 0.5, 0.14, x, 6.48, 0);
    }

    const bannerTexture = createBannerTexture();
    const bannerMaterial = new MeshBasicMaterial({ map: bannerTexture, toneMapped: true });
    this.disposables.push(bannerTexture, bannerMaterial);
    const bannerWidth = 9.4;
    const bannerHeight = (bannerWidth * 224) / 1024;
    this.addBox(gantry, steel, bannerWidth + 0.18, bannerHeight + 0.18, 0.1, 0, 4.98, 0);
    for (const side of [-1, 1]) {
      const plane = new Mesh(this.planeGeometry, bannerMaterial);
      plane.scale.set(bannerWidth, bannerHeight, 1);
      plane.position.set(0, 4.98, side * 0.056);
      if (side < 0) plane.rotation.y = Math.PI;
      gantry.add(plane);
    }
  }

  /** Wooden roadside board reading RINY LAND, facing the south street near spawn. */
  private buildWelcomeBoard(): void {
    const southEdge = this.track.edges[11]!;
    const along = 50; // x = -20 along the 140 m south street
    const x = southEdge.ax + southEdge.dirX * along;
    const z = southEdge.az - (CONFIG.track.halfWidth + CONFIG.track.kerbWidth + 1.8);
    const board = new Group();
    board.name = 'RinyLandWelcomeBoard';
    board.position.set(x, this.track.sidewalkYForEdge(11), z);
    this.group.add(board);
    const wood = this.material(0x6f4a2f, 0.86);
    const trim = this.material(0xd8b45c, 0.55, 0.2);
    this.addBox(board, wood, 0.16, 1.9, 0.16, -1.25, 0.95, 0);
    this.addBox(board, wood, 0.16, 1.9, 0.16, 1.25, 0.95, 0);
    this.addBox(board, trim, 3.15, 1.22, 0.14, 0, 1.75, 0.02);
    this.addBox(board, wood, 3.3, 1.36, 0.1, 0, 1.75, 0.0);
    const texture = createWelcomeTexture();
    const material = new MeshBasicMaterial({ map: texture, toneMapped: true });
    this.disposables.push(texture, material);
    for (const side of [-1, 1]) {
      const plane = new Mesh(this.planeGeometry, material);
      plane.scale.set(3.0, 1.14, 1);
      // The frame box front sits at z = ±0.09, so the sign face sits just proud of it.
      plane.position.set(0, 1.75, 0.1 * side);
      if (side < 0) plane.rotation.y = Math.PI;
      board.add(plane);
    }
    this.addCollider(
      'welcome-board',
      board.position.x,
      board.position.z,
      1.65,
      0.35,
      0,
      board.position.y,
      board.position.y + 2.5,
    );
  }

  /** Circular stone perimeter wall that marks the playable boundary of Riny Land. */
  private buildBoundaryWall(): void {
    const radius = this.boundaryWallRadius;
    const segments = 84;
    const stone = this.material(0x9c9588, 0.94, 0);
    const stoneCap = this.material(0xbab2a3, 0.92, 0);
    const stoneDark = this.material(0x837c70, 0.95, 0);
    const segmentLength = (Math.PI * 2 * radius) / segments + 0.08;
    const baseY = this.track.groundY;

    for (let i = 0; i < segments; i++) {
      const angle = ((i + 0.5) / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      this.addBox(this.group, stone, 0.6, 1.1, segmentLength, x, baseY + 0.55, z, 0, -angle, 0);
      this.addBox(this.group, stoneCap, 0.72, 0.12, segmentLength + 0.02, x, baseY + 1.16, z, 0, -angle, 0);
    }
    const pillars = 24;
    for (let i = 0; i < pillars; i++) {
      const angle = (i / pillars) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      this.addBox(this.group, stoneDark, 0.95, 1.7, 0.95, x, baseY + 0.85, z, 0, -angle, 0);
      this.addBox(this.group, stoneCap, 1.15, 0.16, 1.15, x, baseY + 1.78, z, 0, -angle, 0);
      this.addBox(this.group, stoneDark, 1.05, 0.12, 1.05, x, baseY + 0.06, z, 0, -angle, 0);
    }
  }
}
