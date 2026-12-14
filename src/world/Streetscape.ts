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
const TREE_TARGET = 92;
const TREE_MIN_SPACING = 5.0;
const TREE_MAX_RADIUS = 104;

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

function createBannerTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = '#102a3a';
  ctx.fillRect(0, 0, 1024, 160);

  const square = 20;
  for (let x = 0; x < 1024; x += square) {
    ctx.fillStyle = (x / square) % 2 === 0 ? '#f2ecdd' : '#13222c';
    ctx.fillRect(x, 0, square, 14);
    ctx.fillStyle = (x / square) % 2 === 0 ? '#13222c' : '#f2ecdd';
    ctx.fillRect(x, 146, square, 14);
  }

  ctx.strokeStyle = '#d7b25a';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 20, 1004, 120);

  ctx.fillStyle = '#f6eedc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = 'SAGEBROOK STREET CIRCUIT';
  let fontSize = 74;
  do {
    ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
    fontSize -= 2;
  } while (ctx.measureText(title).width > 900 && fontSize > 36);
  ctx.fillText(title, 512, 82);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * London street dressing on the grid: cast-iron lamps along both pavements,
 * dense plane-tree scatter in gardens and corner plots, benches, bins, post
 * boxes, a bus shelter and the start/finish gantry. Everything is baked into
 * a few merged meshes at the end of construction.
 */
export class Streetscape {
  readonly group = new Group();
  treeCount = 0;

  private readonly boxGeometry = new BoxGeometry(1, 1, 1);
  private readonly cylinderGeometry = new CylinderGeometry(1, 1, 1, 8);
  private readonly thinCylinderGeometry = new CylinderGeometry(1, 1, 1, 6);
  private readonly coneGeometry = new ConeGeometry(1, 1, 4);
  private readonly leafGeometry = new IcosahedronGeometry(1, 1);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly mergedGeometries: BufferGeometry[] = [];
  private readonly materials = new Map<string, MeshStandardMaterial>();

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
    this.buildGantry();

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
  ): Mesh {
    const mesh = new Mesh(this.boxGeometry, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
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
    geometry: CylinderGeometry = this.cylinderGeometry,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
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

    for (let attempt = 0; attempt < 5000 && accepted.length < TREE_TARGET; attempt++) {
      const angle = rng() * Math.PI * 2;
      const radius = Math.sqrt(rng()) * TREE_MAX_RADIUS;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (this.track.distanceToCenterline(x, z) < roadClearance) continue;
      if (insideRow(x, z)) continue;
      // Keep the start gantry sightline clear behind the grid.
      if (Math.abs(x) < 10 && Math.abs(z - START_LINE_Z) < 12) continue;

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

    // Benches and bins on pavements, kept near the kerb and facing the road.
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
      const bin = this.placeOnEdge(edge, along + 2.2, side * (kerbLine + 0.42));
      this.addCylinder(bin, binGreen, 0.24, 0.85, 0, 0.425, 0);
      this.addCylinder(bin, iron, 0.27, 0.07, 0, 0.88, 0);
    }

    // Iconic red pillar boxes near street corners.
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
    }

    // Bus shelter on the south street's north pavement.
    const southEdge = this.track.edges[11]!;
    const stop = this.placeOnEdge(southEdge, 92, -(kerbLine + 0.85));
    this.addBox(stop, iron, 0.08, 2.45, 0.08, 0.5, 1.225, -1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, 0.5, 1.225, 1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, -0.5, 1.225, -1.75);
    this.addBox(stop, iron, 0.08, 2.45, 0.08, -0.5, 1.225, 1.75);
    this.addBox(stop, iron, 1.45, 0.1, 3.85, 0, 2.48, 0);
    this.addBox(stop, glass, 0.04, 1.85, 3.35, -0.5, 1.38, 0);
    this.addBox(stop, glass, 1.05, 1.85, 0.04, 0, 1.38, -1.72);
    this.addBox(stop, wood, 0.38, 0.07, 2.3, -0.22, 0.48, 0);
    this.addBox(stop, iron, 0.06, 0.46, 0.06, -0.22, 0.23, -0.9);
    this.addBox(stop, iron, 0.06, 0.46, 0.06, -0.22, 0.23, 0.9);
    this.addBox(stop, white, 1.25, 0.045, 0.3, 0, 2.6, -1.25);
    const busSign = this.placeOnEdge(southEdge, 95.3, -(kerbLine + 0.38));
    this.addCylinder(busSign, iron, 0.045, 2.9, 0, 1.45, 0);
    this.addCylinder(busSign, postRed, 0.3, 0.06, 0, 2.55, 0);
    this.addCone(busSign, postRed, 0.3, 0.06, 0, 2.72, 0);
    this.addCylinder(busSign, white, 0.19, 0.07, 0, 2.55, 0);
    this.addCylinder(busSign, gold, 0.03, 0.1, 0, 2.83, 0);

    // Short black bollards on the pavement corners around selected junctions.
    const bollardSites: ReadonlyArray<readonly [edge: number, along: number, side: -1 | 1]> = [
      [11, 9.4, 1], [11, 9.4, -1], [2, 9.4, 1], [2, 9.4, -1],
      [6, 9.4, 1], [6, 9.4, -1], [8, 9.4, 1], [8, 9.4, -1],
      [0, 9.4, -1], [4, 9.4, 1], [5, 9.4, 1], [7, 9.4, -1],
    ];
    for (const [edgeIndex, along, side] of bollardSites) {
      const edge = this.track.edges[edgeIndex];
      if (!edge) continue;
      const bollard = this.placeOnEdge(edge, along, side * (kerbLine + 0.3));
      this.addCylinder(bollard, iron, 0.075, 0.85, 0, 0.425, 0, this.thinCylinderGeometry);
      this.addCylinder(bollard, gold, 0.085, 0.06, 0, 0.82, 0, this.thinCylinderGeometry);
    }
  }

  private buildGantry(): void {
    const frame = createTrackFrame();
    this.track.frameAt(0, 0, frame);

    const gantry = new Group();
    gantry.name = 'StartGantry';
    gantry.position.set(frame.x, this.track.sidewalkY, frame.z);
    gantry.rotation.y = frame.yaw;
    this.group.add(gantry);

    const steel = this.material(0x243038, 0.55, 0.35);
    const trim = this.material(0xe3dccb, 0.7, 0.1);
    const base = this.material(0x777267, 0.92, 0);
    const span = CONFIG.track.halfWidth + 0.72;

    for (const side of [-1, 1]) {
      this.addBox(gantry, base, 0.62, 0.32, 0.62, side * span, 0.16, 0);
      this.addBox(gantry, steel, 0.24, 5.45, 0.24, side * span, 2.725, 0);
      this.addBox(gantry, trim, 0.3, 0.07, 0.3, side * span, 1.4, 0);
    }
    this.addBox(gantry, steel, span * 2 + 0.24, 0.26, 0.3, 0, 5.42, 0);
    this.addBox(gantry, steel, span * 2 + 0.24, 0.12, 0.2, 0, 6.02, 0);
    for (let x = -span + 1; x < span; x += 1.7) {
      this.addBox(gantry, steel, 0.08, 0.56, 0.12, x, 5.72, 0);
    }

    const bannerTexture = createBannerTexture();
    const bannerMaterial = new MeshBasicMaterial({ map: bannerTexture, toneMapped: true });
    this.disposables.push(bannerTexture, bannerMaterial);
    const bannerWidth = 9.2;
    const bannerHeight = (bannerWidth * 160) / 1024;
    this.addBox(gantry, steel, bannerWidth + 0.14, bannerHeight + 0.14, 0.1, 0, 4.78, 0);
    for (const side of [-1, 1]) {
      const plane = new Mesh(this.planeGeometry, bannerMaterial);
      plane.scale.set(bannerWidth, bannerHeight, 1);
      plane.position.set(0, 4.78, side * 0.056);
      if (side < 0) plane.rotation.y = Math.PI;
      gantry.add(plane);
    }
  }
}

const START_LINE_Z = 55;
