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
  type ColorRepresentation,
  type Material,
  type Object3D,
} from 'three';
import { CONFIG } from '../config';
import type { Terrain } from './Terrain';
import { createTrackFrame, type Track } from './Track';

interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  tone: number;
}

/** Plane trees in the central park and at the four outer circuit corners. */
const OUTER_TREES: readonly TreePlacement[] = [
  { x: 66, z: 64, scale: 1.25, tone: 0 },
  { x: 88, z: 58, scale: 1.05, tone: 1 },
  { x: -67, z: 65, scale: 1.2, tone: 1 },
  { x: -89, z: 56, scale: 1.0, tone: 2 },
  { x: 88, z: -58, scale: 1.15, tone: 2 },
  { x: 70, z: -74, scale: 1.05, tone: 0 },
  { x: -88, z: -58, scale: 1.2, tone: 0 },
  { x: -68, z: -76, scale: 1.05, tone: 1 },
];

const PARK_TREES: readonly TreePlacement[] = [
  { x: -18, z: 12, scale: 1.3, tone: 0 },
  { x: -4, z: 22, scale: 1.15, tone: 1 },
  { x: 12, z: 9, scale: 1.25, tone: 2 },
  { x: 25, z: -12, scale: 1.1, tone: 0 },
  { x: 3, z: -18, scale: 1.2, tone: 1 },
  { x: -23, z: -14, scale: 1.05, tone: 2 },
  { x: -34, z: 15, scale: 1.25, tone: 0 },
  { x: 34, z: 20, scale: 1.1, tone: 1 },
];

const LEAF_COLORS = [0x5d8d45, 0x6d9c4c, 0x4e7f42] as const;

function createBannerTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.fillStyle = '#102a3a';
  ctx.fillRect(0, 0, 1024, 160);

  // Chequered edging.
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
 * London street dressing: cast-iron lamp posts along both pavements, low-poly
 * plane trees in the park and corners, and the start/finish gantry.
 */
export class Streetscape {
  readonly group = new Group();

  private readonly boxGeometry = new BoxGeometry(1, 1, 1);
  private readonly cylinderGeometry = new CylinderGeometry(1, 1, 1, 8);
  private readonly thinCylinderGeometry = new CylinderGeometry(1, 1, 1, 6);
  private readonly coneGeometry = new ConeGeometry(1, 1, 4);
  private readonly leafGeometry = new IcosahedronGeometry(1, 1);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly materials = new Map<string, MeshStandardMaterial>();

  constructor(track: Track, terrain: Terrain) {
    this.group.name = 'Streetscape';
    this.disposables.push(
      this.boxGeometry,
      this.cylinderGeometry,
      this.thinCylinderGeometry,
      this.coneGeometry,
      this.leafGeometry,
      this.planeGeometry,
    );

    this.buildLampPosts(track);
    this.buildTrees(terrain);
    this.buildGantry(track);
  }

  dispose(): void {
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
  ): Mesh {
    const mesh = new Mesh(this.boxGeometry, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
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

  private buildLampPosts(track: Track): void {
    const iron = this.material(0x1d2428, 0.58, 0.35);
    const brass = this.material(0x7d673d, 0.5, 0.35);
    const glass = this.material(0xffe3a8, 0.4, 0.05);
    glass.emissive.set(0xffc46d);
    glass.emissiveIntensity = 1.15;

    const frame = createTrackFrame();
    const hw = CONFIG.track.halfWidth;
    const lateral = hw + CONFIG.track.kerbWidth + 0.36;

    for (let u = 0.032; u < 1; u += 0.075) {
      for (const side of [-1, 1]) {
        track.frameAt(u, side * lateral, frame);
        const lamp = new Group();
        lamp.name = 'LampPost';
        lamp.position.set(frame.x, track.sidewalkY, frame.z);
        this.group.add(lamp);

        this.addCylinder(lamp, iron, 0.14, 0.55, 0, 0.275, 0);
        this.addCylinder(lamp, iron, 0.055, 3.95, 0, 2.5, 0);
        this.addCylinder(lamp, brass, 0.1, 0.1, 0, 4.39, 0);
        this.addBox(lamp, glass, 0.27, 0.38, 0.27, 0, 4.63, 0);
        this.addCone(lamp, iron, 0.3, 0.26, 0, 4.95, 0);
        this.addCylinder(lamp, brass, 0.035, 0.12, 0, 5.14, 0);
      }
    }
  }

  private buildTrees(terrain: Terrain): void {
    const trunk = this.material(0x5d4632, 0.95, 0);
    const leaves = LEAF_COLORS.map((color) => this.material(color, 0.95, 0));
    const placements = [...OUTER_TREES, ...PARK_TREES];

    for (const tree of placements) {
      const group = new Group();
      group.name = 'PlaneTree';
      group.position.set(tree.x, terrain.getHeightAt(tree.x, tree.z), tree.z);
      this.group.add(group);

      const trunkMesh = this.addCylinder(group, trunk, 0.2, 2.8, 0, 1.4, 0);
      trunkMesh.scale.set(0.2 * tree.scale, 2.8 * tree.scale, 0.2 * tree.scale);
      trunkMesh.position.y = 1.4 * tree.scale;

      const leafMaterial = leaves[tree.tone % leaves.length]!;
      const blobs: readonly (readonly [number, number, number, number])[] = [
        [0, 3.55, 0, 1.38],
        [0.58, 3.05, 0.22, 0.95],
        [-0.5, 3.1, -0.32, 0.9],
      ];
      for (const [x, y, z, scale] of blobs) {
        const mesh = new Mesh(this.leafGeometry, leafMaterial);
        mesh.position.set(x * tree.scale, y * tree.scale, z * tree.scale);
        mesh.scale.setScalar(scale * tree.scale);
        mesh.rotation.y = (x + z) * 1.3;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
  }

  private buildGantry(track: Track): void {
    const frame = createTrackFrame();
    track.frameAt(0, 0, frame);

    const gantry = new Group();
    gantry.name = 'StartGantry';
    gantry.position.set(frame.x, track.sidewalkY, frame.z);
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

    // Hanging banner box with the circuit name readable from both directions.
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
