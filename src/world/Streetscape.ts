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
import { CITY_BOUNDS, EXTRA_STRAIGHTS, OUTER_RING, PONDS, RINY_PARK, insideCity, riverZAt } from './Layout';
import type { Terrain } from './Terrain';
import { createSurfaceInfo, createTrackFrame, type StreetEdge, type Track } from './Track';
import { TOWNHOUSE_DEPTH, TOWNHOUSE_WIDTH, type TerraceRow } from './Townhouse';

type TreeSpecies = 'plane' | 'oak' | 'conifer' | 'blossom' | 'birch';

interface TreeCandidate {
  x: number;
  z: number;
  scale: number;
  tone: number;
  species: TreeSpecies;
}

export interface ReservedBox {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  rotation: number;
}

export interface StreetscapeOptions {
  reservedBoxes?: readonly ReservedBox[];
  reservedCircles?: ReadonlyArray<{ x: number; z: number; r: number }>;
}

const LEAF_COLORS = [0x5d8d45, 0x6d9c4c, 0x4e7f42, 0x7ba758, 0x47713d, 0x88ad54] as const;
const CONIFER_COLORS = [0x2f5b3f, 0x3c6a49, 0x28503a] as const;
const BLOSSOM_COLORS = [0xe8a3b8, 0xf3c7d4, 0xf0d7a8] as const;
const BIRCH_LEAF_COLORS = [0x9fb84a, 0xb6c85b, 0x8ca84b] as const;
const BUSH_FLOWER_COLORS = [0xd65d5d, 0xf0c95a, 0xe8a3c8, 0xeee9f5] as const;
const TREE_TARGET = 900;
const TREE_MIN_SPACING = 4.5;
const BUSH_TARGET = 420;
const FLOWER_TARGET = 320;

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
 * Riny Land street dressing: 270 detailed plane/conifer trees, benches, bins,
 * pillar boxes, bollards, a bus shelter, parked cars, the RINY LAND gateway
 * arch + welcome board, and the circular stone map boundary wall. Lamp posts
 * live in BreakableLamps so they can be knocked over. Every prop registers a
 * box collider for the free-roam car. All static visuals are baked into a
 * handful of merged meshes at the end of construction.
 */
export class Streetscape {
  readonly group = new Group();
  readonly vehicleColliders: BoxCollider[] = [];
  treeCount = 0;
  bushCount = 0;
  flowerCount = 0;
  parkedCarCount = 0;
  readonly speciesCounts: Record<TreeSpecies, number> = { plane: 0, oak: 0, conifer: 0, blossom: 0, birch: 0 };

  private readonly reservedBoxes: readonly ReservedBox[];
  private readonly reservedCircles: ReadonlyArray<{ x: number; z: number; r: number }>;

  private readonly boxGeometry = new BoxGeometry(1, 1, 1);
  private readonly cylinderGeometry = new CylinderGeometry(1, 1, 1, 8);
  private readonly thinCylinderGeometry = new CylinderGeometry(1, 1, 1, 6);
  private readonly coneGeometry = new ConeGeometry(1, 1, 4);
  private readonly leafGeometry = new IcosahedronGeometry(1, 1);
  private readonly flowerGeometry = new IcosahedronGeometry(1, 0);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly mergedGeometries: BufferGeometry[] = [];
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private colliderSerial = 0;

  private readonly track: Track;
  private readonly terrain: Terrain;
  private readonly rows: readonly TerraceRow[];

  constructor(
    track: Track,
    terrain: Terrain,
    rows: readonly TerraceRow[],
    options: StreetscapeOptions = {},
  ) {
    this.group.name = 'Streetscape';
    this.track = track;
    this.terrain = terrain;
    this.rows = rows;
    this.reservedBoxes = options.reservedBoxes ?? [];
    this.reservedCircles = options.reservedCircles ?? [];
    this.disposables.push(
      this.boxGeometry,
      this.cylinderGeometry,
      this.thinCylinderGeometry,
      this.coneGeometry,
      this.leafGeometry,
      this.flowerGeometry,
      this.planeGeometry,
    );

    this.buildTrees();
    this.buildBushesAndFlowers();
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

  private insideRow(x: number, z: number): boolean {
    for (const row of this.rows) {
      const dx = x - row.group.position.x;
      const dz = z - row.group.position.z;
      const cos = Math.cos(row.group.rotation.y);
      const sin = Math.sin(row.group.rotation.y);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      const halfWidth = (row.units * TOWNHOUSE_WIDTH) / 2 + 1.2;
      const halfDepth = TOWNHOUSE_DEPTH / 2 + 1.6;
      if (Math.abs(localX) < halfWidth && Math.abs(localZ) < halfDepth) return true;
    }
    return false;
  }

  private insideReserved(x: number, z: number, margin = 1.7): boolean {
    for (const box of this.reservedBoxes) {
      const dx = x - box.x;
      const dz = z - box.z;
      const cos = Math.cos(box.rotation);
      const sin = Math.sin(box.rotation);
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      if (Math.abs(localX) < box.halfWidth + margin && Math.abs(localZ) < box.halfDepth + margin) {
        return true;
      }
    }
    for (const circle of this.reservedCircles) {
      const dx = x - circle.x;
      const dz = z - circle.z;
      if (dx * dx + dz * dz < (circle.r + margin) * (circle.r + margin)) return true;
    }
    if (Math.abs(x) < 10 && Math.abs(z - 55) < 12) return true;
    if (Math.abs(x + 20) < 5 && Math.abs(z - 47.2) < 3) return true;
    return false;
  }

  private buildTrees(): void {
    const trunk = this.material(0x5d4632, 0.95, 0);
    const birchTrunk = this.material(0xd8d3c4, 0.9, 0);
    const bark = this.material(0x3d3128, 0.95, 0);
    const leaves = LEAF_COLORS.map((color) => this.material(color, 0.95, 0));
    const conifers = CONIFER_COLORS.map((color) => this.material(color, 0.95, 0));
    const blossoms = BLOSSOM_COLORS.map((color) => this.material(color, 0.92, 0));
    const birchLeaves = BIRCH_LEAF_COLORS.map((color) => this.material(color, 0.95, 0));
    const rng = createRng(20261215);
    const accepted: TreeCandidate[] = [];
    const roadInfo = createSurfaceInfo();

    const speciesRoll = (): TreeSpecies => {
      const r = rng();
      if (r < 0.38) return 'plane';
      if (r < 0.58) return 'oak';
      if (r < 0.72) return 'conifer';
      if (r < 0.87) return 'blossom';
      return 'birch';
    };
    const addCandidate = (x: number, z: number, scale: number, species: TreeSpecies, tone: number): void => {
      accepted.push({ x, z, scale, species, tone });
      this.speciesCounts[species] += 1;
    };
    const spacingOk = (x: number, z: number, spacing: number): boolean => {
      for (const tree of accepted) {
        const dx = tree.x - x;
        const dz = tree.z - z;
        if (dx * dx + dz * dz < spacing * spacing) return false;
      }
      return true;
    };

    const tryPlaceGrass = (x: number, z: number, spacing = TREE_MIN_SPACING): boolean => {
      if (!insideCity(x, z, 40)) return false;
      if (this.terrain.getHeightAt(x, z) < this.track.groundY - 0.16) return false;
      if (this.track.pavedClearance(x, z) < 1.35) return false;
      if (this.insideRow(x, z) || this.insideReserved(x, z)) return false;
      if (!spacingOk(x, z, spacing)) return false;
      addCandidate(x, z, 0.82 + rng() * 0.62, speciesRoll(), Math.floor(rng() * 24));
      return true;
    };
    const tryPlacePavement = (x: number, z: number): boolean => {
      if (!insideCity(x, z, 14)) return false;
      this.track.surfaceInfoAt(x, z, roadInfo);
      if (roadInfo.surface !== 'pavement') return false;
      if (this.terrain.getHeightAt(x, z) < this.track.groundY - 0.16) return false;
      if (this.insideRow(x, z) || this.insideReserved(x, z, 1.2)) return false;
      if (!spacingOk(x, z, TREE_MIN_SPACING * 0.85)) return false;
      // Street trees are a tidy mix of plane and blossom species.
      const species: TreeSpecies = rng() < 0.7 ? 'plane' : 'blossom';
      addCandidate(x, z, 0.86 + rng() * 0.34, species, Math.floor(rng() * 24));
      return true;
    };

    // Square / central park trees.
    for (const [x, z] of [
      [-13, 11], [13, 11], [-8.5, -9], [8.5, -9],
      [-12, 15], [12, 15], [-12, 26], [12, 26],
      [-17, -32], [17, -32], [-22, -17], [22, -17],
      [-14, 68], [14, 68], [-24, 76], [24, 76],
    ] as const) {
      tryPlaceGrass(x, z, TREE_MIN_SPACING * 0.85);
    }

    // Lush Riny Park: trees around the pond and along the paths.
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const r = 13.5 + (i % 3) * 3.4;
      tryPlaceGrass(RINY_PARK.centroidX + Math.cos(a) * r, RINY_PARK.centroidZ + Math.sin(a) * r, 3.8);
    }
    for (let i = 0; i < 22; i++) {
      const x = RINY_PARK.minX + 4 + (i * 7.3) % (RINY_PARK.maxX - RINY_PARK.minX - 8);
      const z = RINY_PARK.minZ + 4 + ((i * 11.7) % (RINY_PARK.maxZ - RINY_PARK.minZ - 8));
      tryPlaceGrass(x, z, 3.8);
    }
    // Lush trees ringing each outer pond (East Lake, Northwood, Meadow).
    for (const pond of PONDS) {
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + pond.x * 0.007;
        const r = pond.r + 5.5 + (i % 4) * 3.6;
        tryPlaceGrass(pond.x + Math.cos(a) * r, pond.z + Math.sin(a) * r, 3.8);
      }
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + 0.4;
        const r = pond.r + 27 + (i % 3) * 5;
        tryPlaceGrass(pond.x + Math.cos(a) * r, pond.z + Math.sin(a) * r, 4.2);
      }
    }
    // Canal banks (inner and outer green verges) and the parkway belts.
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2 + 0.03;
      const r = 196 + ((i * 7) % 18);
      tryPlaceGrass(Math.cos(a) * r, Math.sin(a) * r, 4.6);
    }
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2 + 0.08;
      const r = 281 + ((i * 5) % 12);
      tryPlaceGrass(Math.cos(a) * r, Math.sin(a) * r, 4.6);
    }
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * Math.PI * 2 + 0.05;
      const r = 300 + ((i * 11) % 46);
      tryPlaceGrass(Math.cos(a) * r, Math.sin(a) * r, 4.8);
    }
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2 + 0.02;
      const r = 404 + ((i * 13) % 36);
      tryPlaceGrass(Math.cos(a) * r, Math.sin(a) * r, 4.8);
    }
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + 0.05;
      const r = 104 + ((i * 5) % 34);
      tryPlaceGrass(Math.cos(a) * r, Math.sin(a) * r, 4.6);
    }

    // Avenue and ring street trees set into the pavements.
    for (const def of EXTRA_STRAIGHTS) {
      if (!def.id.startsWith('avenue-')) continue;
      const dx = def.bx - def.ax;
      const dz = def.bz - def.az;
      const len = Math.hypot(dx, dz);
      const dirX = dx / len;
      const dirZ = dz / len;
      const rightX = -dirZ;
      const rightZ = dirX;
      const lateral = def.halfWidth + def.kerbWidth + def.sidewalkWidth * 0.5;
      for (const side of [-1, 1] as const) {
        for (let along = 14; along < len - 10; along += 21) {
          tryPlacePavement(
            def.ax + dirX * along + rightX * side * lateral,
            def.az + dirZ * along + rightZ * side * lateral,
          );
        }
      }
    }
    const ringR = OUTER_RING.radius + OUTER_RING.halfWidth + OUTER_RING.kerbWidth + OUTER_RING.sidewalkWidth * 0.5;
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      tryPlacePavement(Math.cos(a) * ringR, Math.sin(a) * ringR);
    }

    // Random grove fill across the rectangular city (parks, gardens, outer corners).
    const halfX = CITY_BOUNDS.maxX - 42;
    const halfZ = CITY_BOUNDS.maxZ - 42;
    for (let attempt = 0; attempt < 180000 && accepted.length < TREE_TARGET; attempt++) {
      tryPlaceGrass((rng() * 2 - 1) * halfX, (rng() * 2 - 1) * halfZ);
    }

    for (const tree of accepted) {
      const group = new Group();
      group.name = `${tree.species}-tree`;
      group.position.set(tree.x, this.terrain.getHeightAt(tree.x, tree.z), tree.z);
      this.group.add(group);
      const s = tree.scale;
      const tone = tree.tone;

      if (tree.species === 'conifer') {
        this.addCylinder(group, trunk, 0.17 * s, 2.2 * s, 0, 1.1 * s, 0);
        const mat = conifers[tone % conifers.length]!;
        this.addCone(group, mat, 1.38 * s, 2.0 * s, 0, 2.8 * s, 0);
        this.addCone(group, mat, 1.12 * s, 1.85 * s, 0, 4.0 * s, 0);
        this.addCone(group, mat, 0.86 * s, 1.65 * s, 0, 5.1 * s, 0);
        this.addCone(group, mat, 0.58 * s, 1.45 * s, 0, 6.05 * s, 0);
      } else if (tree.species === 'birch') {
        this.addCylinder(group, birchTrunk, 0.13 * s, 3.6 * s, 0, 1.8 * s, 0);
        for (const by of [0.8, 1.7, 2.6]) {
          this.addCylinder(group, bark, 0.145 * s, 0.1 * s, 0, by * s, 0, 0, 0, 0, this.thinCylinderGeometry);
        }
        const mat = birchLeaves[tone % birchLeaves.length]!;
        const blobs: ReadonlyArray<readonly [number, number, number, number]> = [
          [0, 4.3, 0, 1.0],
          [0.55, 3.8, 0.2, 0.78],
          [-0.5, 3.9, -0.25, 0.76],
          [0.1, 4.95, -0.1, 0.7],
        ];
        for (let i = 0; i < blobs.length; i++) {
          const [bx, by, bz, scale] = blobs[i]!;
          const mesh = new Mesh(this.leafGeometry, mat);
          mesh.position.set(bx * s, by * s, bz * s);
          mesh.scale.setScalar(scale * s);
          mesh.rotation.set((bx + i) * 0.8, (bz + i) * 1.1, 0.2);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      } else if (tree.species === 'blossom') {
        this.addCylinder(group, trunk, 0.27 * s, 0.4 * s, 0, 0.2 * s, 0);
        this.addCylinder(group, trunk, 0.16 * s, 2.3 * s, 0, 1.25 * s, 0);
        this.addCylinder(group, trunk, 0.06 * s, 1.3 * s, 0.36 * s, 2.25 * s, 0.1 * s, 0, 0, -0.65);
        this.addCylinder(group, trunk, 0.06 * s, 1.25 * s, -0.33 * s, 2.15 * s, -0.12 * s, 0.25, 0, 0.62);
        const mat = blossoms[tone % blossoms.length]!;
        const blobs: ReadonlyArray<readonly [number, number, number, number]> = [
          [0, 3.25, 0, 1.22],
          [0.72, 2.9, 0.2, 0.86],
          [-0.68, 2.95, -0.25, 0.84],
          [0.22, 2.8, -0.72, 0.76],
          [-0.25, 2.85, 0.7, 0.75],
          [0.08, 3.92, 0.05, 0.76],
        ];
        for (let i = 0; i < blobs.length; i++) {
          const [bx, by, bz, scale] = blobs[i]!;
          const mesh = new Mesh(this.leafGeometry, mat);
          mesh.position.set(bx * s, by * s, bz * s);
          mesh.scale.setScalar(scale * s);
          mesh.rotation.set((bx + i) * 0.9, (bz + i) * 1.2, 0.25);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      } else if (tree.species === 'oak') {
        this.addCylinder(group, trunk, 0.34 * s, 0.45 * s, 0, 0.225 * s, 0);
        this.addCylinder(group, trunk, 0.24 * s, 2.5 * s, 0, 1.35 * s, 0);
        this.addCylinder(group, trunk, 0.09 * s, 1.75 * s, 0.48 * s, 2.65 * s, 0.14 * s, 0, 0, -0.66);
        this.addCylinder(group, trunk, 0.085 * s, 1.65 * s, -0.45 * s, 2.55 * s, -0.16 * s, 0.3, 0, 0.62);
        const mat = leaves[tone % leaves.length]!;
        const blobs: ReadonlyArray<readonly [number, number, number, number]> = [
          [0, 4.0, 0, 1.55],
          [0.92, 3.5, 0.25, 1.15],
          [-0.9, 3.55, -0.3, 1.12],
          [0.28, 3.35, -0.95, 1.02],
          [-0.32, 3.4, 0.94, 1.0],
          [0.65, 4.35, -0.4, 0.98],
          [-0.6, 4.3, 0.45, 0.95],
        ];
        for (let i = 0; i < blobs.length; i++) {
          const [bx, by, bz, scale] = blobs[i]!;
          const mesh = new Mesh(this.leafGeometry, mat);
          mesh.position.set(bx * s, by * s, bz * s);
          mesh.scale.setScalar(scale * s);
          mesh.rotation.set((bx + i) * 0.8, (bz + i) * 1.25, 0.3);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      } else {
        this.addCylinder(group, trunk, 0.3 * s, 0.42 * s, 0, 0.21 * s, 0);
        this.addCylinder(group, trunk, 0.19 * s, 2.85 * s, 0, 1.45 * s, 0);
        this.addCylinder(group, trunk, 0.075 * s, 1.55 * s, 0.42 * s, 2.65 * s, 0.1 * s, 0, 0, -0.62);
        this.addCylinder(group, trunk, 0.07 * s, 1.4 * s, -0.36 * s, 2.55 * s, -0.16 * s, 0.3, 0, 0.58);
        const mat = leaves[tone % leaves.length]!;
        const blobs: ReadonlyArray<readonly [number, number, number, number]> = [
          [0, 3.85, 0, 1.42],
          [0.82, 3.35, 0.25, 1.02],
          [-0.78, 3.42, -0.3, 1.0],
          [0.28, 3.2, -0.86, 0.92],
          [-0.3, 3.25, 0.86, 0.9],
          [0.1, 4.72, 0.12, 0.92],
        ];
        for (let i = 0; i < blobs.length; i++) {
          const [bx, by, bz, scale] = blobs[i]!;
          const mesh = new Mesh(this.leafGeometry, mat);
          mesh.position.set(bx * s, by * s, bz * s);
          mesh.scale.setScalar(scale * s);
          mesh.rotation.set((bx + i) * 0.9, (bz + i) * 1.3, 0.3);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
        }
      }
      const height = tree.species === 'conifer' ? 7.0 : tree.species === 'birch' ? 5.6 : 5.8;
      this.addCollider(
        `${tree.species}-tree`,
        tree.x,
        tree.z,
        (tree.species === 'oak' ? 0.34 : 0.27) * s,
        (tree.species === 'oak' ? 0.34 : 0.27) * s,
        0,
        group.position.y,
        group.position.y + height * s,
      );
    }
    this.treeCount = accepted.length;
  }

  /** Bushes, flowering shrubs and grass flower patches across the green areas. */
  private buildBushesAndFlowers(): void {
    const rng = createRng(77123);
    const bushGreen = [0x47713d, 0x5d8d45, 0x6d9c4c, 0x3f663d].map((c) => this.material(c, 0.96, 0));
    const bushFlower = BUSH_FLOWER_COLORS.map((c) => this.material(c, 0.88, 0));
    const stemMat = this.material(0x3f5e33, 0.95, 0);

    const canPlace = (x: number, z: number, margin: number): boolean => {
      if (!insideCity(x, z, 30)) return false;
      if (this.terrain.getHeightAt(x, z) < this.track.groundY - 0.16) return false;
      if (this.track.pavedClearance(x, z) < margin) return false;
      if (this.insideRow(x, z) || this.insideReserved(x, z, 0.9)) return false;
      return true;
    };

    const halfX = CITY_BOUNDS.maxX - 42;
    const halfZ = CITY_BOUNDS.maxZ - 42;

    // Flowering bushes: two to three blobs plus small bright flowers.
    let placedBushes = 0;
    for (let attempt = 0; attempt < 30000 && placedBushes < BUSH_TARGET; attempt++) {
      const x = (rng() * 2 - 1) * halfX;
      const z = (rng() * 2 - 1) * halfZ;
      if (!canPlace(x, z, 1.1)) continue;
      const g = new Group();
      g.position.set(x, this.terrain.getHeightAt(x, z), z);
      this.group.add(g);
      const s = 0.55 + rng() * 0.55;
      const mat = bushGreen[Math.floor(rng() * bushGreen.length)]!;
      const blobCount = 2 + Math.floor(rng() * 2);
      for (let i = 0; i < blobCount; i++) {
        const mesh = new Mesh(this.leafGeometry, mat);
        const bx = (rng() - 0.5) * 1.2 * s;
        const bz = (rng() - 0.5) * 1.2 * s;
        mesh.position.set(bx, 0.42 * s + rng() * 0.15, bz);
        mesh.scale.set((0.62 + rng() * 0.3) * s, (0.48 + rng() * 0.22) * s, (0.62 + rng() * 0.3) * s);
        mesh.rotation.y = rng() * 3;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      }
      if (rng() < 0.55) {
        const fmat = bushFlower[Math.floor(rng() * bushFlower.length)]!;
        for (let i = 0; i < 4; i++) {
          const f = new Mesh(this.flowerGeometry, fmat);
          f.position.set((rng() - 0.5) * 1.1 * s, (0.72 + rng() * 0.18) * s, (rng() - 0.5) * 1.1 * s);
          f.scale.setScalar(0.11 + rng() * 0.07);
          g.add(f);
        }
      }
      placedBushes += 1;
    }
    this.bushCount = placedBushes;

    // Low flower clusters and grass tufts.
    let placedFlowers = 0;
    const flowerMats = [...bushFlower, this.material(0xf0c95a, 0.88, 0), this.material(0xe8a3c8, 0.88, 0)];
    for (let attempt = 0; attempt < 26000 && placedFlowers < FLOWER_TARGET; attempt++) {
      const x = (rng() * 2 - 1) * halfX;
      const z = (rng() * 2 - 1) * halfZ;
      if (!canPlace(x, z, 0.5)) continue;
      const g = new Group();
      g.position.set(x, this.terrain.getHeightAt(x, z), z);
      this.group.add(g);
      const mat = flowerMats[Math.floor(rng() * flowerMats.length)]!;
      const count = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < count; i++) {
        const fx = (rng() - 0.5) * 1.4;
        const fz = (rng() - 0.5) * 1.4;
        const stem = new Mesh(this.thinCylinderGeometry, stemMat);
        stem.scale.set(0.025, 0.26 + rng() * 0.14, 0.025);
        stem.position.set(fx, stem.scale.y / 2, fz);
        g.add(stem);
        const head = new Mesh(this.flowerGeometry, mat);
        head.scale.setScalar(0.065 + rng() * 0.04);
        head.position.set(fx, stem.scale.y + 0.03, fz);
        g.add(head);
      }
      placedFlowers += 1;
    }
    this.flowerCount = placedFlowers;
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

  /** Rectangular stone city-limit wall around the playable bounds of Riny Land. */
  private buildBoundaryWall(): void {
    const { minX, maxX, minZ, maxZ } = CITY_BOUNDS;
    const stone = this.material(0x9c9588, 0.94, 0);
    const stoneCap = this.material(0xbab2a3, 0.92, 0);
    const stoneDark = this.material(0x837c70, 0.95, 0);
    const baseY = this.track.groundY;
    const off = 0.36;
    const thickness = 0.62;

    const horizontal = (zFixed: number, count: number): void => {
      const len = (maxX - minX) / count;
      for (let i = 0; i < count; i++) {
        const x = minX + (i + 0.5) * len;
        this.addBox(this.group, stone, len + 0.08, 1.1, thickness, x, baseY + 0.55, zFixed, 0);
        this.addBox(this.group, stoneCap, len + 0.1, 0.12, thickness + 0.14, x, baseY + 1.16, zFixed, 0);
      }
    };
    const vertical = (xFixed: number, count: number): void => {
      const len = (maxZ - minZ) / count;
      const riverHere = riverZAt(xFixed);
      for (let i = 0; i < count; i++) {
        const z = minZ + (i + 0.5) * len;
        // Leave an open water gate where the Riny River leaves the city.
        if (Math.abs(z - riverHere) < 26) continue;
        this.addBox(this.group, stone, thickness, 1.1, len + 0.08, xFixed, baseY + 0.55, z, 0);
        this.addBox(this.group, stoneCap, thickness + 0.14, 0.12, len + 0.1, xFixed, baseY + 1.16, z, 0);
      }
    };
    const hCount = Math.ceil((maxX - minX) / 12);
    const vCount = Math.ceil((maxZ - minZ) / 12);
    horizontal(minZ - off, hCount);
    horizontal(maxZ + off, hCount);
    vertical(minX - off, vCount);
    vertical(maxX + off, vCount);

    // Pillars along all four sides (corners included twice, harmless).
    const pillarH = Math.round((maxX - minX) / 44);
    for (let i = 0; i <= pillarH; i++) {
      const x = minX + ((maxX - minX) * i) / pillarH;
      for (const z of [minZ - off, maxZ + off]) {
        this.addBox(this.group, stoneDark, 0.95, 1.7, 0.95, x, baseY + 0.85, z, 0);
        this.addBox(this.group, stoneCap, 1.15, 0.16, 1.15, x, baseY + 1.78, z, 0);
        this.addBox(this.group, stoneDark, 1.05, 0.12, 1.05, x, baseY + 0.06, z, 0);
      }
    }
    const pillarV = Math.round((maxZ - minZ) / 44);
    for (let i = 0; i <= pillarV; i++) {
      const z = minZ + ((maxZ - minZ) * i) / pillarV;
      for (const x of [minX - off, maxX + off]) {
        if (Math.abs(z - riverZAt(x)) < 28) continue;
        this.addBox(this.group, stoneDark, 0.95, 1.7, 0.95, x, baseY + 0.85, z, 0);
        this.addBox(this.group, stoneCap, 1.15, 0.16, 1.15, x, baseY + 1.78, z, 0);
        this.addBox(this.group, stoneDark, 1.05, 0.12, 1.05, x, baseY + 0.06, z, 0);
      }
    }
  }
}
