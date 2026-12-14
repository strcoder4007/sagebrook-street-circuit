import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
  type BufferGeometry,
  type ColorRepresentation,
  type Object3D,
} from 'three';
import type { BoxCollider } from '../physics/CollisionWorld';

export const TOWNHOUSE_WIDTH = 5.2;
export const TOWNHOUSE_DEPTH = 6.8;
export const TOWNHOUSE_BODY_HEIGHT = 8.55;
export const TOWNHOUSE_ROOF_RISE = 2.25;

const ROOF_OVERHANG = 0.22;
const PLINTH_HEIGHT = 0.85;
const FLOOR_BAND_ONE = 3.25;
const FLOOR_BAND_TWO = 6.28;
const CORNICE_Y = 8.46;
const FACADE_Z = TOWNHOUSE_DEPTH / 2;

export type TownhouseStyleName = 'redbrick' | 'stock' | 'cream' | 'umber';

export interface TownhousePalette {
  wall: number;
  wallAlt: number;
  trim: number;
  roof: number;
  base: number;
  doors: readonly number[];
}

export const TOWNHOUSE_PALETTES: Readonly<Record<TownhouseStyleName, TownhousePalette>> = {
  redbrick: {
    wall: 0xa85b40,
    wallAlt: 0xb36649,
    trim: 0xede5d6,
    roof: 0x3b3f46,
    base: 0x938a7c,
    doors: [0x20374b, 0x223c2f, 0x4d1f1f, 0x26282b],
  },
  stock: {
    wall: 0xc3a473,
    wallAlt: 0xb89664,
    trim: 0xf1e9d9,
    roof: 0x3f4349,
    base: 0x8e8679,
    doors: [0x1f3a4d, 0x24382a, 0x562121, 0x2b2b2e],
  },
  cream: {
    wall: 0xdcd1bb,
    wallAlt: 0xd3c6ad,
    trim: 0xf7f2e7,
    roof: 0x44474d,
    base: 0x9b9488,
    doors: [0x203a4f, 0x1f3a31, 0x5a2020, 0x2a2b2f],
  },
  umber: {
    wall: 0x8d5f4b,
    wallAlt: 0x996b55,
    trim: 0xeae1d0,
    roof: 0x373b41,
    base: 0x827a6e,
    doors: [0x22384a, 0x273a2c, 0x511f1f, 0x29292c],
  },
};

export interface TerraceRowOptions {
  id: string;
  /** World-space centre of the row at ground level (pavement height). */
  x: number;
  y: number;
  z: number;
  /** Y rotation; local +Z is the pavement-facing facade. */
  rotation: number;
  units: number;
  style: TownhouseStyleName;
  /** Small integer that shifts door/chimney rhythm between rows. */
  variation?: number;
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas context unavailable');
  return { canvas, context };
}

function toTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Georgian-style sash window painted once and shared by every façade. */
function createSashWindowTexture(): CanvasTexture {
  const { canvas, context } = createCanvas(128, 192);

  const glass = context.createLinearGradient(0, 0, 0, 180);
  glass.addColorStop(0, '#86a6ba');
  glass.addColorStop(0.55, '#4e6d80');
  glass.addColorStop(1, '#2c404d');
  context.fillStyle = glass;
  context.fillRect(0, 0, 128, 180);

  // Soft diagonal reflection.
  context.fillStyle = 'rgba(205, 228, 238, 0.20)';
  context.beginPath();
  context.moveTo(16, 12);
  context.lineTo(62, 12);
  context.lineTo(24, 168);
  context.lineTo(12, 168);
  context.closePath();
  context.fill();

  // Sash frame, meeting rail and glazing bars.
  context.strokeStyle = '#f0eadf';
  context.lineWidth = 12;
  context.strokeRect(6, 6, 116, 168);
  context.fillStyle = '#f0eadf';
  context.fillRect(8, 93, 112, 10);
  context.fillRect(60, 8, 7, 164);
  context.fillRect(8, 48, 112, 6);
  context.fillRect(8, 142, 112, 6);

  // Stone sill.
  context.fillStyle = '#d8d1c3';
  context.fillRect(0, 180, 128, 12);
  context.fillStyle = 'rgba(0, 0, 0, 0.18)';
  context.fillRect(0, 177, 128, 3);

  return toTexture(canvas);
}

/** Painted four-panel door with fanlight, frame and brass knob. */
function createDoorTexture(doorColor: number): CanvasTexture {
  const { canvas, context } = createCanvas(96, 208);
  const color = hexToCss(doorColor);

  // White painted surround.
  context.fillStyle = '#eee7d8';
  context.fillRect(0, 0, 96, 208);

  // Fanlight glass.
  context.fillStyle = '#314b5b';
  context.beginPath();
  context.moveTo(10, 58);
  context.arc(48, 58, 38, Math.PI, 0);
  context.lineTo(86, 58);
  context.closePath();
  context.fill();
  context.strokeStyle = '#eee7d8';
  context.lineWidth = 5;
  context.beginPath();
  context.arc(48, 58, 38, Math.PI, 0);
  context.stroke();
  context.beginPath();
  context.moveTo(48, 20);
  context.lineTo(48, 58);
  context.moveTo(20, 34);
  context.lineTo(48, 58);
  context.moveTo(76, 34);
  context.lineTo(48, 58);
  context.stroke();

  // Transom and door slab.
  context.fillStyle = '#eee7d8';
  context.fillRect(6, 58, 84, 8);
  context.fillStyle = color;
  context.fillRect(9, 66, 78, 136);

  // Four raised panels.
  context.strokeStyle = 'rgba(0, 0, 0, 0.34)';
  context.lineWidth = 3;
  const panels: readonly (readonly [number, number, number, number])[] = [
    [17, 76, 27, 46],
    [52, 76, 27, 46],
    [17, 132, 27, 58],
    [52, 132, 27, 58],
  ];
  for (const [x, y, w, h] of panels) {
    context.strokeRect(x, y, w, h);
  }
  context.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  context.lineWidth = 2;
  for (const [x, y, w, h] of panels) {
    context.strokeRect(x + 3, y + 3, w - 6, h - 6);
  }

  // Brass knob.
  context.fillStyle = '#d6a949';
  context.beginPath();
  context.arc(77, 135, 4.2, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#f4d98d';
  context.beginPath();
  context.arc(76, 134, 1.5, 0, Math.PI * 2);
  context.fill();

  // Threshold shadow.
  context.fillStyle = 'rgba(0, 0, 0, 0.25)';
  context.fillRect(6, 200, 84, 8);

  return toTexture(canvas);
}

function createContactShadowTexture(): CanvasTexture {
  const { canvas, context } = createCanvas(128, 64);
  const gradient = context.createRadialGradient(64, 32, 4, 64, 32, 60);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.5)');
  gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.save();
  context.translate(64, 32);
  context.scale(1, 0.5);
  context.translate(-64, -32);
  context.fillStyle = gradient;
  context.fillRect(0, -64, 128, 192);
  context.restore();
  return toTexture(canvas);
}

/**
 * Shared geometries, colour-keyed materials and canvas textures for all
 * terraced houses. One kit is owned by World so rows reuse GPU resources.
 */
export class TownhouseKit {
  readonly windowMaterial: MeshBasicMaterial;
  readonly shadowMaterial: MeshBasicMaterial;

  private readonly boxGeometry = new BoxGeometry(1, 1, 1);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly cylinderGeometry = new CylinderGeometry(1, 1, 1, 6);
  private readonly geometries: BufferGeometry[] = [this.boxGeometry, this.planeGeometry, this.cylinderGeometry];
  private readonly materials = new Map<string, MeshStandardMaterial>();
  private readonly windowTexture: CanvasTexture;
  private readonly shadowTexture: CanvasTexture;
  private readonly doorMaterials = new Map<number, MeshBasicMaterial>();
  private readonly roofGeometry: ExtrudeGeometry;

  constructor() {
    this.windowTexture = createSashWindowTexture();
    this.windowMaterial = new MeshBasicMaterial({ map: this.windowTexture, toneMapped: true });
    this.shadowTexture = createContactShadowTexture();
    this.shadowMaterial = new MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.9,
    });
    this.roofGeometry = this.createRoofGeometry();
    this.geometries.push(this.roofGeometry);
  }

  /** Soft ground blob under a terrace footprint, baked into the static merge. */
  footprintShadow(parent: Object3D, width: number, depth: number, x: number, y: number, z: number): void {
    const mesh = new Mesh(this.planeGeometry, this.shadowMaterial);
    mesh.scale.set(width + 2.6, depth + 2.6, 1);
    mesh.position.set(x, y, z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = -1;
    parent.add(mesh);
  }

  material(color: ColorRepresentation, roughness = 0.88, metalness = 0): MeshStandardMaterial {
    const key = `${String(color)}:${roughness}:${metalness}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new MeshStandardMaterial({
        color,
        roughness,
        metalness,
        flatShading: true,
      });
      this.materials.set(key, material);
    }
    return material;
  }

  doorMaterial(color: number): MeshBasicMaterial {
    let material = this.doorMaterials.get(color);
    if (!material) {
      const texture = createDoorTexture(color);
      material = new MeshBasicMaterial({ map: texture, toneMapped: true });
      this.doorMaterials.set(color, material);
    }
    return material;
  }

  roofMaterial(color: number): MeshStandardMaterial {
    return this.material(color, 0.8);
  }

  roofMesh(parent: Object3D, material: MeshStandardMaterial, x: number, y: number, z: number): Mesh {
    const mesh = new Mesh(this.roofGeometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  box(
    parent: Object3D,
    material: MeshStandardMaterial,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rotationY = 0,
  ): Mesh {
    const mesh = new Mesh(this.boxGeometry, material);
    mesh.scale.set(width, height, depth);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  cylinder(
    parent: Object3D,
    material: MeshStandardMaterial,
    radius: number,
    height: number,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(this.cylinderGeometry, material);
    mesh.scale.set(radius, height, radius);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Vertical quad facing local +Z; used for windows and doors. */
  facadePlane(
    parent: Object3D,
    material: MeshBasicMaterial,
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(this.planeGeometry, material);
    mesh.scale.set(width, height, 1);
    mesh.position.set(x, y, z);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return mesh;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    for (const material of this.doorMaterials.values()) {
      material.map?.dispose();
      material.dispose();
    }
    this.windowMaterial.map?.dispose();
    this.windowMaterial.dispose();
    this.shadowMaterial.map?.dispose();
    this.shadowMaterial.dispose();
    this.materials.clear();
    this.doorMaterials.clear();
  }

  private createRoofGeometry(): ExtrudeGeometry {
    const halfDepth = TOWNHOUSE_DEPTH / 2 + ROOF_OVERHANG;
    // Cross-section in (z, y), extruded across the full unit width along X.
    const shape = new Shape();
    shape.moveTo(-halfDepth, 0);
    shape.lineTo(halfDepth, 0);
    shape.lineTo(0, TOWNHOUSE_ROOF_RISE);
    shape.closePath();

    const geometry = new ExtrudeGeometry(shape, {
      depth: TOWNHOUSE_WIDTH,
      bevelEnabled: false,
      steps: 1,
      curveSegments: 1,
    });
    geometry.translate(0, 0, -TOWNHOUSE_WIDTH / 2);
    geometry.rotateY(-Math.PI / 2);
    return geometry;
  }
}

/**
 * A packed terrace row: narrow three-storey townhouses sharing party walls,
 * a continuous street wall, alternating door/window rhythm, slate roofs and
 * chimney stacks. One oriented collider covers the whole row for the camera.
 */
export class TerraceRow {
  readonly group = new Group();
  readonly collider: BoxCollider;
  readonly units: number;

  constructor(kit: TownhouseKit, options: TerraceRowOptions) {
    const palette = TOWNHOUSE_PALETTES[options.style];
    const variation = options.variation ?? 0;
    this.units = options.units;
    this.group.name = options.id;
    this.group.position.set(options.x, options.y, options.z);
    this.group.rotation.y = options.rotation;

    for (let i = 0; i < options.units; i++) {
      const unitX = (i - (options.units - 1) / 2) * TOWNHOUSE_WIDTH;
      this.buildUnit(kit, palette, unitX, i, variation, options.id.length);
    }
    // Soft contact shading around the terrace footprint (baked with the row merge).
    kit.footprintShadow(this.group, options.units * TOWNHOUSE_WIDTH, TOWNHOUSE_DEPTH, 0, 0.012, 0);

    const halfWidth = (options.units * TOWNHOUSE_WIDTH) / 2 + 0.02;
    const halfDepth = TOWNHOUSE_DEPTH / 2 + 0.66;
    this.collider = {
      id: options.id,
      centerX: options.x,
      centerZ: options.z,
      halfWidth,
      halfDepth,
      rotation: options.rotation,
      cosRotation: Math.cos(options.rotation),
      sinRotation: Math.sin(options.rotation),
      minY: options.y - 0.8,
      maxY: options.y + TOWNHOUSE_BODY_HEIGHT + TOWNHOUSE_ROOF_RISE + 1.85,
    };
  }

  /** Visual geometry is merged by World; this only detaches the empty row root. */
  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
  }

  private buildUnit(
    kit: TownhouseKit,
    palette: TownhousePalette,
    unitX: number,
    index: number,
    variation: number,
    rowSeed: number,
  ): void {
    const g = this.group;
    const width = TOWNHOUSE_WIDTH;
    const depth = TOWNHOUSE_DEPTH;
    const bodyHeight = TOWNHOUSE_BODY_HEIGHT;
    const facadeZ = FACADE_Z + 0.062;

    const wallColor = (index + variation) % 3 === 0 ? palette.wallAlt : palette.wall;
    const doorColor = palette.doors[(index + variation + rowSeed) % palette.doors.length]!;
    const wall = kit.material(wallColor, 0.9);
    const trim = kit.material(palette.trim, 0.82);
    const base = kit.material(palette.base, 0.95);
    const roof = kit.roofMaterial(palette.roof);
    const darkTrim = kit.material(0x2b2e33, 0.68, 0.1);
    const terracotta = kit.material(0xb35a3d, 0.9);

    // Main body, stone plinth, string courses and projecting cornice.
    kit.box(g, wall, width, bodyHeight, depth, unitX, bodyHeight / 2, 0);
    kit.box(g, base, width + 0.04, PLINTH_HEIGHT, depth + 0.08, unitX, PLINTH_HEIGHT / 2, 0);
    kit.box(g, trim, width + 0.02, 0.16, depth + 0.16, unitX, FLOOR_BAND_ONE, 0);
    kit.box(g, trim, width + 0.02, 0.1, depth + 0.1, unitX, FLOOR_BAND_TWO, 0);
    kit.box(g, trim, width + 0.05, 0.22, depth + 0.32, unitX, CORNICE_Y, 0);

    // Slate roof prism with ridge parallel to the street and a dark fascia.
    kit.roofMesh(g, roof, unitX, bodyHeight, 0);
    kit.box(g, darkTrim, width, 0.1, 0.07, unitX, bodyHeight - 0.04, depth / 2 + ROOF_OVERHANG - 0.01);

    // Chimney stack sharing a party-wall rhythm, cap and terracotta pots.
    const chimneySide = (index + variation) % 2 === 0 ? 1 : -1;
    const chimneyX = unitX + chimneySide * (width / 2 - 0.4);
    const ridgeY = bodyHeight + TOWNHOUSE_ROOF_RISE;
    kit.box(g, wall, 0.86, 1.25, 0.58, chimneyX, ridgeY + 0.36, 0);
    kit.box(g, base, 0.98, 0.12, 0.7, chimneyX, ridgeY + 1.045, 0);
    kit.cylinder(g, terracotta, 0.115, 0.48, chimneyX - 0.22, ridgeY + 1.345, 0);
    kit.cylinder(g, terracotta, 0.115, 0.48, chimneyX + 0.22, ridgeY + 1.345, 0);

    // Door plane, stone step, canopy hood and a cast-iron downpipe.
    const doorSide = (index + variation) % 2 === 0 ? -1 : 1;
    const doorX = unitX + doorSide * 1.27;
    const groundWindowX = unitX - doorSide * 1.0;
    kit.facadePlane(g, kit.doorMaterial(doorColor), 0.98, 2.32, doorX, 1.33, facadeZ + 0.004);
    kit.box(g, base, 1.2, 0.17, 0.55, doorX, 0.085, FACADE_Z + 0.335);
    kit.box(g, trim, 1.22, 0.1, 0.42, doorX, 2.62, FACADE_Z + 0.19);

    const pipeX = unitX - chimneySide * (width / 2 - 0.07);
    kit.box(g, darkTrim, 0.075, bodyHeight - 1.0, 0.075, pipeX, 0.85 + (bodyHeight - 1.0) / 2, FACADE_Z + 0.055);

    // Sash windows: one wide ground-floor window, two on each upper storey.
    kit.facadePlane(g, kit.windowMaterial, 1.42, 1.78, groundWindowX, 1.92, facadeZ);
    for (const side of [-1, 1]) {
      kit.facadePlane(g, kit.windowMaterial, 1.02, 1.78, unitX + side * 1.22, 4.74, facadeZ);
      kit.facadePlane(g, kit.windowMaterial, 0.98, 1.48, unitX + side * 1.22, 7.28, facadeZ);
    }
  }
}
