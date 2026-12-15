import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
  type ColorRepresentation,
  type Material,
  type Object3D,
} from 'three';
import { makeBoxCollider } from '../physics/carCollision';
import type { BoxCollider } from '../physics/CollisionWorld';
import { mergeStaticGroup } from '../utils/StaticMerge';
import {
  ACADEMY,
  CRESCENT,
  CRESCENT_BLOCK_END,
  CRESCENT_BLOCK_RADIUS,
  CRESCENT_BLOCK_START,
  HOSPITAL,
  OUTER_RING,
  RINY_PARK,
  SCHOOL,
  TOWN_SQUARE,
} from './Layout';
import type { Track } from './Track';

interface SignSpec {
  text: string;
  sub?: string;
  background: string;
  foreground: string;
  border?: string;
}

interface BlockOptions {
  id: string;
  x: number;
  z: number;
  baseY: number;
  width: number;
  depth: number;
  floors: number;
  rotation: number;
  wallColor: number;
  trimColor?: number;
  accentColor?: number;
  shop?: SignSpec | null;
  balconies?: boolean;
  roofColor?: number;
}

function createPrismGeometry(): BufferGeometry {
  // Triangular prism: width along X, height along Y, depth along Z (base at y=0, ridge at y=1).
  const positions = new Float32Array([
    // front triangle (+Z)
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5,
    // back triangle (-Z)
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
    // left slope
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5,
    -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
    // right slope
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5,
    // bottom
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5,
    -0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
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

/** Shared geometry/material kit for all new city buildings and landmarks. */
class CityKit {
  readonly box = new BoxGeometry(1, 1, 1);
  readonly plane = new PlaneGeometry(1, 1);
  readonly cylinder = new CylinderGeometry(1, 1, 1, 10);
  readonly cone4 = new ConeGeometry(1, 1, 4);
  readonly prism = createPrismGeometry();
  readonly sphere = new SphereGeometry(1, 10, 6);

  readonly disposables: Array<{ dispose(): void }> = [];
  private readonly geometries: BufferGeometry[] = [this.box, this.plane, this.cylinder, this.cone4, this.prism, this.sphere];
  private readonly materials = new Map<string, MeshStandardMaterial>();

  sign(spec: SignSpec): MeshBasicMaterial {
    const texture = makeCanvasTexture(768, 128, (ctx, w, h) => {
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
      } while (ctx.measureText(spec.text).width > w - 76 && titleSize > 26);
      ctx.fillText(spec.text, w / 2, spec.sub ? 50 : 66);
      if (spec.sub) {
        let subSize = 21;
        do {
          ctx.font = `600 ${subSize}px "Avenir Next", "Segoe UI", Arial, sans-serif`;
          subSize -= 1;
        } while (ctx.measureText(spec.sub).width > w - 96 && subSize > 12);
        ctx.fillText(spec.sub, w / 2, 99);
      }
    });
    const material = new MeshBasicMaterial({ map: texture, toneMapped: true });
    this.disposables.push(texture, material);
    return material;
  }

  canvasMaterial(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    options: { roughness?: number; transparent?: boolean } = {},
  ): MeshStandardMaterial {
    const texture = makeCanvasTexture(width, height, draw);
    const material = new MeshStandardMaterial({
      map: texture,
      roughness: options.roughness ?? 0.86,
      metalness: 0,
      transparent: options.transparent ?? false,
    });
    this.disposables.push(texture, material);
    return material;
  }

  material(
    color: ColorRepresentation,
    roughness = 0.88,
    metalness = 0,
    emissive?: ColorRepresentation,
    emissiveIntensity = 1,
  ): MeshStandardMaterial {
    const key = `${String(color)}:${roughness}:${metalness}:${String(emissive ?? '')}:${emissiveIntensity}`;
    let mat = this.materials.get(key);
    if (!mat) {
      mat = new MeshStandardMaterial({ color, roughness, metalness, flatShading: true });
      if (emissive !== undefined) {
        mat.emissive = new Color(emissive);
        mat.emissiveIntensity = emissiveIntensity;
      }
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
    const mesh = new Mesh(this.cone4, mat);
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

  addSphere(parent: Object3D, mat: Material, radius: number, x: number, y: number, z: number): Mesh {
    const mesh = new Mesh(this.sphere, mat);
    mesh.scale.set(radius, radius * 0.8, radius);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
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

/**
 * Riny Land's city landmarks and new building types:
 * - paved Town Square with a large RINY LAND mosaic, fountain, planters and
 *   the classical Town Hall + clock tower,
 * - Riny Tower (skyscraper with rooftop RINY LAND sign) in the central park,
 * - four mid-rise apartment blocks with shopfronts around the square,
 * - seven curved-boulevard blocks following the Crescent, including a chapel
 *   with a tall spire,
 * - the Crescent garden bandstand.
 * All static meshes are baked into a handful of merged material buckets.
 */
export class CityDistrict {
  readonly group = new Group();
  readonly colliders: BoxCollider[] = [];
  readonly reservedBoxes: ReservedBox[] = [];
  readonly reservedCircles: Array<{ x: number; z: number; r: number }> = [];
  readonly geometries: BufferGeometry[] = [];
  readonly bandstand = { x: 0, z: 72 };

  private readonly kit = new CityKit();
  private readonly track: Track;
  private colliderSerial = 0;

  constructor(track: Track) {
    this.group.name = 'CityDistrict';
    this.track = track;

    this.buildTownSquare();
    this.buildTownHall();
    this.buildRinyTower();
    this.buildSquareApartments();
    this.buildCrescentBlocks();
    this.buildCrescentGarden();
    this.buildHospital();
    this.buildSchool();
    this.buildAcademy();
    this.buildRinyPark();
    this.buildOuterCityBlocks();

    this.geometries.push(...mergeStaticGroup(this.group));
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.length = 0;
    this.kit.dispose();
    this.colliders.length = 0;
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
    if (reserve) this.reservedBoxes.push({ x, z, halfWidth, halfDepth, rotation });
  }

  // ---- Town Square ---------------------------------------------------------

  private buildTownSquare(): void {
    const kit = this.kit;
    const y = this.track.sidewalkY;

    // Large paving canvas with a RINY LAND stone mosaic and decorative borders.
    const plazaMat = kit.canvasMaterial(
      1024,
      848,
      (ctx, w, h) => {
        ctx.fillStyle = '#c9c2b3';
        ctx.fillRect(0, 0, w, h);
        // Slab grid.
        ctx.strokeStyle = 'rgba(132, 124, 110, 0.55)';
        ctx.lineWidth = 2;
        const step = 64;
        for (let x = 0; x <= w; x += step) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let row = 0; row * (step / 2) <= h; row++) {
          const z = row * (step / 2);
          ctx.beginPath();
          ctx.moveTo(0, z);
          ctx.lineTo(w, z);
          ctx.stroke();
        }
        // Subtle slab tone variation.
        let seed = 9127;
        const rnd = (): number => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        for (let i = 0; i < 90; i++) {
          ctx.fillStyle = `rgba(${rnd() < 0.5 ? '255,250,235' : '110,104,94'}, ${0.05 + rnd() * 0.06})`;
          ctx.fillRect(Math.floor(rnd() * 16) * 64, Math.floor(rnd() * 26) * 32, 64, 32);
        }
        // Outer decorative border.
        ctx.strokeStyle = '#27463a';
        ctx.lineWidth = 16;
        ctx.strokeRect(26, 26, w - 52, h - 52);
        ctx.strokeStyle = '#d8b45c';
        ctx.lineWidth = 5;
        ctx.strokeRect(46, 46, w - 92, h - 92);
        // Compass / sunburst medallion in the upper half (under the fountain).
        const medallion = { x: w * 0.5, y: h * 0.32, r: 178 };
        ctx.save();
        ctx.translate(medallion.x, medallion.y);
        ctx.fillStyle = '#b9b09f';
        ctx.beginPath();
        ctx.arc(0, 0, medallion.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#27463a';
        ctx.lineWidth = 12;
        ctx.stroke();
        ctx.strokeStyle = '#d8b45c';
        ctx.lineWidth = 4;
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * 78, Math.sin(angle) * 78);
          ctx.lineTo(Math.cos(angle) * 160, Math.sin(angle) * 160);
          ctx.stroke();
        }
        ctx.fillStyle = '#efe6d4';
        ctx.beginPath();
        ctx.arc(0, 0, 66, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // Big RINY LAND mosaic lettering near the south entrance (bottom of canvas).
        ctx.fillStyle = '#1b3a2d';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 138px Georgia, "Times New Roman", serif';
        ctx.fillText('RINY LAND', w / 2, h * 0.73);
        ctx.fillStyle = '#8f5a2a';
        ctx.font = '700 44px "Avenir Next", "Segoe UI", Arial, sans-serif';
        ctx.fillText('T O W N   S Q U A R E', w / 2, h * 0.855);
        ctx.fillStyle = '#d8b45c';
        ctx.fillRect(w * 0.29, h * 0.785, w * 0.42, 5);
      },
      { roughness: 0.88 },
    );
    // The plane lies on the plaza; canvas bottom (mosaic text) faces south (+Z).
    const plazaWidth = TOWN_SQUARE.maxX - TOWN_SQUARE.minX;
    const plazaDepth = TOWN_SQUARE.maxZ - TOWN_SQUARE.minZ;
    kit.addPlane(
      this.group,
      plazaMat,
      plazaWidth,
      plazaDepth,
      (TOWN_SQUARE.minX + TOWN_SQUARE.maxX) / 2,
      y + 0.012,
      (TOWN_SQUARE.minZ + TOWN_SQUARE.maxZ) / 2,
      0,
      -Math.PI / 2,
      0,
      true,
    );

    // Entrance promenade paving from the terrace gap to the road edge.
    const promenadeMat = kit.canvasMaterial(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#ded8cb';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(130, 122, 108, 0.6)';
        ctx.lineWidth = 3;
        for (let row = 0; row < 4; row++) {
          const off = row % 2 === 0 ? 0 : 32;
          ctx.beginPath();
          ctx.moveTo(0, row * 64);
          ctx.lineTo(w, row * 64);
          ctx.stroke();
          for (let col = -1; col < 5; col++) {
            ctx.beginPath();
            ctx.moveTo(off + col * 64, row * 64);
            ctx.lineTo(off + col * 64, (row + 1) * 64);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = '#27463a';
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, w - 10, h - 10);
      },
      { roughness: 0.92 },
    );
    const promDepth = TOWN_SQUARE.entranceMaxZ - TOWN_SQUARE.maxZ;
    kit.addPlane(
      this.group,
      promenadeMat,
      TOWN_SQUARE.entranceHalfWidth * 2,
      promDepth,
      0,
      y + 0.009,
      (TOWN_SQUARE.maxZ + TOWN_SQUARE.entranceMaxZ) / 2,
      0,
      -Math.PI / 2,
      0,
      true,
    );

    this.buildFountain(0, 20.5, y);
    // Planter trees on the plaza corners.
    for (const [px, pz] of [
      [-15.4, 12.6],
      [15.4, 12.6],
      [-15.4, 34.2],
      [15.4, 34.2],
    ] as const) {
      this.buildPlanterTree(px, pz, y);
    }
  }

  private buildFountain(cx: number, cz: number, baseY: number): void {
    const kit = this.kit;
    const g = new Group();
    g.position.set(cx, baseY, cz);
    g.name = 'Fountain';
    this.group.add(g);
    const stone = kit.material(0xc9bfa9, 0.9);
    const stoneDark = kit.material(0x9f9584, 0.92);
    const water = kit.material(0x4fa3bd, 0.12, 0.25, 0x1d5f77, 0.25);
    const jet = kit.material(0xc9ecf5, 0.08, 0.1, 0x8fd8ef, 0.4);
    const gold = kit.material(0xd8b45c, 0.4, 0.45);

    kit.addCylinder(g, stoneDark, 3.85, 0.28, 0, 0.14, 0);
    kit.addCylinder(g, stone, 3.65, 0.62, 0, 0.48, 0);
    kit.addCylinder(g, water, 3.35, 0.1, 0, 0.79, 0);
    kit.addCylinder(g, stone, 0.85, 1.55, 0, 1.2, 0);
    kit.addCylinder(g, stoneDark, 2.05, 0.2, 0, 1.92, 0);
    kit.addCylinder(g, water, 1.85, 0.08, 0, 2.04, 0);
    kit.addCylinder(g, stone, 0.38, 1.2, 0, 2.55, 0);
    kit.addCylinder(g, stone, 0.95, 0.18, 0, 3.15, 0);
    kit.addCylinder(g, gold, 0.22, 0.5, 0, 3.55, 0);
    kit.addSphere(g, gold, 0.3, 0, 3.95, 0);
    for (const [jx, jz] of [
      [0.8, 0.4],
      [-0.8, 0.4],
      [0.4, -0.8],
      [-0.4, -0.8],
    ] as const) {
      kit.addCylinder(g, jet, 0.05, 1.1, jx, 2.55, jz);
    }
    this.addCollider('fountain', cx, cz, 3.7, 3.7, 0, baseY, baseY + 2.2);
    this.reservedCircles.push({ x: cx, z: cz, r: 5.5 });
  }

  private buildPlanterTree(px: number, pz: number, baseY: number): void {
    const kit = this.kit;
    const g = new Group();
    g.position.set(px, baseY, pz);
    this.group.add(g);
    const stone = kit.material(0x9f9584, 0.92);
    const soil = kit.material(0x5a4534, 0.96);
    const trunk = kit.material(0x5d4632, 0.95);
    const leafA = kit.material(0x5d8d45, 0.95);
    const leafB = kit.material(0x74a554, 0.95);
    kit.addBox(g, stone, 2.6, 0.55, 2.6, 0, 0.275, 0);
    kit.addBox(g, soil, 2.2, 0.12, 2.2, 0, 0.58, 0);
    kit.addCylinder(g, trunk, 0.16, 2.6, 0, 1.85, 0);
    kit.addSphere(g, leafA, 1.15, 0, 3.75, 0);
    kit.addSphere(g, leafB, 0.85, 0.65, 3.35, 0.25);
    kit.addSphere(g, leafB, 0.8, -0.55, 3.45, -0.3);
    kit.addSphere(g, leafA, 0.72, 0.15, 4.35, -0.2);
    this.addCollider('planter', px, pz, 1.4, 1.4, 0, baseY, baseY + 2.2);
  }

  // ---- Town Hall + clock tower --------------------------------------------

  private buildTownHall(): void {
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const g = new Group();
    g.position.set(0, baseY, 1.3);
    g.name = 'TownHall';
    this.group.add(g);

    const stone = kit.material(0xd7cbb4, 0.9);
    const stoneLight = kit.material(0xece3d1, 0.86);
    const stoneDark = kit.material(0xa99e8b, 0.92);
    const roof = kit.material(0x454a52, 0.82);
    const glass = kit.material(0x2c4a5c, 0.15, 0.35);
    const gold = kit.material(0xd8b45c, 0.42, 0.45);
    const door = kit.material(0x2d241e, 0.6, 0.1);

    // Stylobate + broad front steps.
    kit.addBox(g, stoneDark, 29.4, 0.9, 13.0, 0, 0.45, 0);
    for (let i = 0; i < 4; i++) {
      kit.addBox(g, stoneDark, 20 - i * 0.6, 0.2, 1.0, 0, 0.1 + i * 0.17, 6.9 + i * 0.55);
    }

    // Main hall body, plinth, cornice and roof.
    kit.addBox(g, stone, 27, 10.2, 11.2, 0, 1.1 + 5.1, 0);
    kit.addBox(g, stoneDark, 27.6, 1.1, 11.8, 0, 0.55, 0);
    kit.addBox(g, stoneLight, 28.0, 0.42, 12.0, 0, 11.45, 0);
    kit.addBox(g, stoneLight, 27.4, 0.28, 11.6, 0, 6.55, 0);
    kit.addBox(g, roof, 25.6, 0.5, 10.0, 0, 11.85, 0);
    // Roof balustrade.
    for (const sideX of [-13.4, 13.4]) {
      kit.addBox(g, stoneLight, 0.4, 0.75, 11.2, sideX, 12.25, 0);
    }
    kit.addBox(g, stoneLight, 27.2, 0.75, 0.4, 0, 12.25, 5.45);

    // Central portico: columns, entablature and pediment.
    const columnZ = 6.1;
    for (let i = 0; i < 8; i++) {
      const colX = -6.3 + i * 1.8;
      kit.addBox(g, stoneLight, 0.95, 0.35, 0.95, colX, 1.35, columnZ);
      kit.addCylinder(g, stoneLight, 0.35, 8.3, colX, 5.65, columnZ);
      kit.addBox(g, stoneLight, 0.9, 0.3, 0.9, colX, 9.95, columnZ);
    }
    kit.addBox(g, stoneLight, 14.6, 1.05, 1.5, 0, 10.55, columnZ);
    kit.addBox(g, stoneLight, 15.2, 0.32, 1.8, 0, 11.2, columnZ);
    kit.addPrism(g, stoneLight, 14.8, 2.6, 1.7, 0, 11.36, columnZ);
    // Recessed main entrance doors behind the columns.
    kit.addBox(g, door, 3.2, 4.1, 0.25, 0, 3.35, 5.68);
    kit.addBox(g, glass, 1.25, 2.9, 0.1, -2.65, 3.45, 5.69);
    kit.addBox(g, glass, 1.25, 2.9, 0.1, 2.65, 3.45, 5.69);
    // Wing windows.
    for (const side of [-1, 1]) {
      for (const rowY of [4.1, 8.3]) {
        for (const wx of [8.3, 10.5, 12.4]) {
          kit.addBox(g, glass, 1.0, 2.15, 0.12, side * wx, rowY, 5.63);
          kit.addBox(g, stoneLight, 1.3, 0.16, 0.22, side * wx, rowY - 1.2, 5.66);
        }
      }
    }

    // Frieze inscription: RINY LAND TOWN HALL.
    const sign = kit.sign({
      text: 'RINY LAND TOWN HALL',
      background: '#1b3a2d',
      foreground: '#f6e8c4',
      border: '#d8b45c',
    });
    kit.addPlane(g, sign, 4.9, 0.82, 0, 10.55, 6.87);

    // Clock tower rising through the roof.
    const towerZ = 0.3;
    kit.addBox(g, stone, 5.4, 13.2, 5.4, 0, 5.1 + 6.6, towerZ);
    kit.addBox(g, stoneLight, 5.9, 0.45, 5.9, 0, 12.2, towerZ);
    kit.addBox(g, stoneLight, 5.8, 0.35, 5.8, 0, 18.55, towerZ);
    kit.addBox(g, stone, 4.7, 4.6, 4.7, 0, 21.0, towerZ);
    kit.addBox(g, stoneLight, 5.2, 0.4, 5.2, 0, 23.45, towerZ);
    // Open belfry arches.
    for (const [bx, bz, w, d] of [
      [0, 2.38, 2.4, 0.14],
      [0, -2.38, 2.4, 0.14],
      [2.38, 0, 0.14, 2.4],
      [-2.38, 0, 0.14, 2.4],
    ] as const) {
      kit.addBox(g, door, w, 2.6, d, bx, 21.0, towerZ + bz);
    }
    // Pyramidal tower roof and gold finial.
    kit.addBox(g, roof, 5.0, 0.3, 5.0, 0, 23.7, towerZ);
    kit.addCone(g, roof, 3.9, 4.6, 0, 26.15, towerZ);
    kit.addCylinder(g, gold, 0.09, 1.4, 0, 28.9, towerZ);
    kit.addSphere(g, gold, 0.28, 0, 29.6, towerZ);

    // Four clock faces, all sharing one drawn canvas material.
    const clockMat = kit.canvasMaterial(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#17211d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f6ecd2';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 105, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#b98f3c';
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = '#1a2622';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.lineWidth = i % 3 === 0 ? 9 : 5;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(a) * 84, h / 2 + Math.sin(a) * 84);
        ctx.lineTo(w / 2 + Math.cos(a) * 98, h / 2 + Math.sin(a) * 98);
        ctx.stroke();
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2 + 42, h / 2 - 34);
      ctx.stroke();
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.lineTo(w / 2 - 18, h / 2 - 72);
      ctx.stroke();
      ctx.fillStyle = '#b98f3c';
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 12, 0, Math.PI * 2);
      ctx.fill();
    });
    const clockY = 20.4;
    const clockOut = 2.73;
    kit.addPlane(g, clockMat, 2.9, 2.9, 0, clockY, towerZ + clockOut, 0, 0, 0, true);
    kit.addPlane(g, clockMat, 2.9, 2.9, 0, clockY, towerZ - clockOut, Math.PI, 0, 0, true);
    kit.addPlane(g, clockMat, 2.9, 2.9, clockOut, clockY, towerZ, Math.PI / 2, 0, 0, true);
    kit.addPlane(g, clockMat, 2.9, 2.9, -clockOut, clockY, towerZ, -Math.PI / 2, 0, 0, true);

    // The main hall collider includes the front steps; tower has a taller box.
    this.addCollider('town-hall', 0, 2.0, 15.0, 7.6, 0, baseY - 0.8, baseY + 14.5);
    this.addCollider('town-hall-tower', 0, 1.3 + towerZ, 2.95, 2.95, 0, baseY + 12, baseY + 31, false);
  }

  // ---- Riny Tower skyscraper + park ---------------------------------------

  private buildRinyTower(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const cx = 0;
    const cz = -42.5;
    const g = new Group();
    g.position.set(cx, baseY, cz);
    g.name = 'RinyTower';
    this.group.add(g);

    const glass = kit.material(0x2f556c, 0.12, 0.5);
    const glassLight = kit.material(0x4a7c93, 0.15, 0.4);
    const steel = kit.material(0x2a3438, 0.5, 0.45);
    const stone = kit.material(0xb7ad9c, 0.88);
    const stoneDark = kit.material(0x8f8778, 0.92);
    const roof = kit.material(0x3c434a, 0.8);
    const gold = kit.material(0xd8b45c, 0.4, 0.45);

    // Podium lobby + entrance canopy.
    kit.addBox(g, stone, 16.0, 5.2, 13.0, 0, 2.6, 0);
    kit.addBox(g, stoneDark, 16.5, 0.8, 13.5, 0, 0.4, 0);
    kit.addBox(g, glass, 12.0, 3.2, 0.2, 0, 2.7, 6.56);
    kit.addBox(g, steel, 6.0, 0.3, 2.6, 0, 5.15, 7.4);
    kit.addBox(g, steel, 0.22, 5.0, 0.22, 2.6, 2.5, 8.5);
    kit.addBox(g, steel, 0.22, 5.0, 0.22, -2.6, 2.5, 8.5);

    // Tower shaft: glass core with stone floor bands and steel mullions.
    const shaftH = 48.0;
    const shaftBase = 5.2;
    kit.addBox(g, glass, 11.4, shaftH, 11.4, 0, shaftBase + shaftH / 2, 0);
    kit.addBox(g, glassLight, 11.42, 2.2, 11.42, 0, shaftBase + 3.0, 0);
    // Horizontal spandrel bands every 3.2 m.
    for (let y = shaftBase + 3.2; y < shaftBase + shaftH; y += 3.2) {
      kit.addBox(g, stone, 11.9, 0.34, 11.9, 0, y, 0);
    }
    // Vertical steel mullions on all four faces.
    for (let i = -2; i <= 2; i++) {
      const offset = i * 2.1;
      for (const side of [-1, 1]) {
        kit.addBox(g, steel, 0.28, shaftH, 0.3, offset, shaftBase + shaftH / 2, side * 5.75);
        kit.addBox(g, steel, 0.3, shaftH, 0.28, side * 5.75, shaftBase + shaftH / 2, offset);
      }
    }
    // Upper setback shaft and crown.
    const upperBase = shaftBase + shaftH;
    const upperH = 12.0;
    kit.addBox(g, stone, 12.2, 0.55, 12.2, 0, upperBase + 0.25, 0);
    kit.addBox(g, glassLight, 8.8, upperH, 8.8, 0, upperBase + upperH / 2, 0);
    for (let i = -1; i <= 1; i++) {
      const offset = i * 2.2;
      for (const side of [-1, 1]) {
        kit.addBox(g, steel, 0.26, upperH, 0.28, offset, upperBase + upperH / 2, side * 4.48);
        kit.addBox(g, steel, 0.28, upperH, 0.26, side * 4.48, upperBase + upperH / 2, offset);
      }
    }
    kit.addBox(g, roof, 9.6, 0.5, 9.6, 0, upperBase + upperH + 0.25, 0);
    kit.addBox(g, steel, 5.4, 1.1, 5.4, 0, upperBase + upperH + 1.05, 0);
    kit.addBox(g, roof, 6.2, 0.3, 6.2, 0, upperBase + upperH + 1.75, 0);
    kit.addCylinder(g, steel, 0.14, 9.0, 0, upperBase + upperH + 6.7, 0);
    kit.addSphere(g, gold, 0.28, 0, upperBase + upperH + 11.5, 0);

    // Rooftop RINY LAND sign boards on the south, east and west faces.
    const signMat = kit.sign({
      text: 'RINY LAND',
      sub: 'RINY TOWER',
      background: '#143328',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    const signY = upperBase + 6.4;
    kit.addBox(g, steel, 9.2, 1.9, 0.25, 0, signY, 4.55);
    kit.addPlane(g, signMat, 8.7, 1.45, 0, signY, 4.70, 0, 0, 0, true);
    kit.addBox(g, steel, 0.25, 1.9, 9.2, 4.55, signY, 0);
    kit.addPlane(g, signMat, 8.7, 1.45, 4.70, signY, 0, Math.PI / 2, 0, 0, true);
    kit.addBox(g, steel, 0.25, 1.9, 9.2, -4.55, signY, 0);
    kit.addPlane(g, signMat, 8.7, 1.45, -4.70, signY, 0, -Math.PI / 2, 0, 0, true);

    this.addCollider('riny-tower', cx, cz, 8.2, 6.7, 0, baseY - 0.8, baseY + 82.0);
    // Paved forecourt between the tower and the park.
    const forecourtMat = kit.canvasMaterial(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = '#c7c0b2';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(120, 112, 100, 0.6)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= 4; i++) {
          ctx.beginPath();
          ctx.moveTo(i * 32, 0);
          ctx.lineTo(i * 32, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, i * 32);
          ctx.lineTo(w, i * 32);
          ctx.stroke();
        }
      },
      { roughness: 0.92 },
    );
    kit.addPlane(this.group, forecourtMat, 18, 9, 0, baseY + 0.02, -26.5, 0, -Math.PI / 2, 0, true);
    this.reservedBoxes.push({ x: 0, z: -26.5, halfWidth: 9.4, halfDepth: 4.9, rotation: 0 });
  }

  // ---- Apartments around the square ---------------------------------------

  private buildSquareApartments(): void {
    const baseY = this.track.sidewalkY;
    const palette = [
      { wall: 0xa85b40, trim: 0xefe5d3, accent: 0x27463a },
      { wall: 0xd5c7ad, trim: 0xf7f2e7, accent: 0x8c2f2a },
      { wall: 0x8d6a55, trim: 0xe9decb, accent: 0x1f4d63 },
      { wall: 0xc3b18f, trim: 0xf3ecdd, accent: 0x7a3a2c },
    ];
    const westBlocks = [
      {
        z: 15.0,
        width: 11.5,
        floors: 5,
        depth: 9.0,
        style: palette[0]!,
        shop: {
          text: 'RINY LAND CAFE',
          sub: 'COFFEE · CAKES · OPEN DAILY',
          background: '#27463a',
          foreground: '#f6ecd2',
          border: '#d8b45c',
        } as SignSpec,
        balconies: true,
      },
      {
        z: 29.8,
        width: 13.4,
        floors: 6,
        depth: 9.0,
        style: palette[1]!,
        shop: {
          text: 'RINY LAND BOOKS',
          sub: 'MAPS · FICTION · POSTCARDS',
          background: '#5c1f1a',
          foreground: '#f7e7c2',
          border: '#e0bd6c',
        } as SignSpec,
        balconies: false,
      },
    ];
    const eastBlocks = [
      {
        z: 15.0,
        width: 11.5,
        floors: 6,
        depth: 9.0,
        style: palette[2]!,
        shop: {
          text: 'RINY LAND HOTEL',
          sub: 'ROOMS · GARDEN TERRACE',
          background: '#1d2f3d',
          foreground: '#f4e6c5',
          border: '#d8b45c',
        } as SignSpec,
        balconies: true,
      },
      {
        z: 29.8,
        width: 13.4,
        floors: 5,
        depth: 9.0,
        style: palette[3]!,
        shop: {
          text: 'RINY LAND BAKERY',
          sub: 'FRESH BREAD EVERY MORNING',
          background: '#7a3a2c',
          foreground: '#fff3d8',
          border: '#f0d18a',
        } as SignSpec,
        balconies: true,
      },
    ];
    const facadeEdge = TOWN_SQUARE.maxX + 0.8;
    for (const block of westBlocks) {
      this.addCityBlock({
        id: 'square-west',
        x: -(facadeEdge + block.depth / 2),
        z: block.z,
        baseY,
        width: block.width,
        depth: block.depth,
        floors: block.floors,
        rotation: Math.PI / 2,
        wallColor: block.style.wall,
        trimColor: block.style.trim,
        accentColor: block.style.accent,
        shop: block.shop,
        balconies: block.balconies,
      });
    }
    for (const block of eastBlocks) {
      this.addCityBlock({
        id: 'square-east',
        x: facadeEdge + block.depth / 2,
        z: block.z,
        baseY,
        width: block.width,
        depth: block.depth,
        floors: block.floors,
        rotation: -Math.PI / 2,
        wallColor: block.style.wall,
        trimColor: block.style.trim,
        accentColor: block.style.accent,
        shop: block.shop,
        balconies: block.balconies,
      });
    }
  }

  // ---- Curved crescent blocks ---------------------------------------------

  private buildCrescentBlocks(): void {
    const baseY = this.track.sidewalkY;
    const slots = 7;
    const span = CRESCENT_BLOCK_END - CRESCENT_BLOCK_START;
    const palette = [
      { wall: 0x9e5a43, trim: 0xefe4d0, accent: 0x27463a },
      { wall: 0xd8c9ae, trim: 0xfaf4e8, accent: 0x8c2f2a },
      { wall: 0x7f6a5c, trim: 0xe8dfd0, accent: 0x1f4d63 },
      { wall: 0xc09b6d, trim: 0xf5eddc, accent: 0x5a2d22 },
      { wall: 0xaab0a3, trim: 0xf2f0e6, accent: 0x2d5548 },
      { wall: 0xb86f55, trim: 0xf4e7d3, accent: 0x2b3a4a },
      { wall: 0xd3c3a5, trim: 0xfbf6ea, accent: 0x6f3327 },
    ];
    const signs: Array<SignSpec | null> = [
      { text: 'RINY LAND GALLERY', sub: 'ART · PRINTS · FRAMES', background: '#213a33', foreground: '#f7ecd1', border: '#d8b45c' },
      null,
      { text: 'RINY LAND FLORIST', sub: 'GARDEN SHOP · BOUQUETS', background: '#5b2420', foreground: '#fff1d6', border: '#e6c37a' },
      null,
      { text: 'RINY LAND TEA ROOM', sub: 'CRESCENT GARDENS', background: '#294451', foreground: '#f8edd3', border: '#d8b45c' },
      null,
      { text: 'RINY LAND MUSIC', sub: 'RECORDS · REPAIRS', background: '#3a2b24', foreground: '#f7e5bd', border: '#d2a85a' },
    ];

    for (let i = 0; i < slots; i++) {
      const angle = CRESCENT_BLOCK_START + (span * (i + 0.5)) / slots;
      const cx = CRESCENT.cx + Math.cos(angle) * CRESCENT_BLOCK_RADIUS;
      const cz = CRESCENT.cz + Math.sin(angle) * CRESCENT_BLOCK_RADIUS;
      // Local +Z (facade) points inward toward the crescent centre.
      const rotation = Math.atan2(-Math.cos(angle), -Math.sin(angle));
      if (i === 2) {
        this.buildChapel(cx, cz, baseY, rotation);
        continue;
      }
      if (i === 3) {
        // Left open as the gateway from the crescent onto South Avenue.
        continue;
      }
      const pal = palette[i]!;
      const floors = 4 + ((i * 2 + 1) % 4);
      this.addCityBlock({
        id: `crescent-${i}`,
        x: cx,
        z: cz,
        baseY,
        width: 13.2,
        depth: 8.0,
        floors,
        rotation,
        wallColor: pal.wall,
        trimColor: pal.trim,
        accentColor: pal.accent,
        shop: signs[i] ?? null,
        balconies: i % 2 === 0,
      });
    }
  }

  private buildChapel(
    x: number,
    z: number,
    baseY: number,
    rotation: number,
  ): void {
    const kit = this.kit;
    const g = new Group();
    g.position.set(x, baseY, z);
    g.rotation.y = rotation;
    g.name = 'CrescentChapel';
    this.group.add(g);

    const brick = kit.material(0x9b5b46, 0.9);
    const stone = kit.material(0xe2d6c0, 0.86);
    const stoneDark = kit.material(0xa79b88, 0.92);
    const roof = kit.material(0x3d434b, 0.8);
    const glass = kit.material(0x334f6b, 0.14, 0.3, 0x2a4e7a, 0.2);
    const wood = kit.material(0x4a2c1d, 0.75);
    const gold = kit.material(0xd8b45c, 0.4, 0.45);

    // Nave and front gable.
    const naveW = 8.4;
    const naveH = 7.6;
    const naveD = 8.0;
    kit.addBox(g, stoneDark, naveW + 0.5, 0.7, naveD + 0.4, 0, 0.35, 0);
    kit.addBox(g, brick, naveW, naveH, naveD, 0, 0.6 + naveH / 2, 0);
    kit.addBox(g, stone, naveW + 0.3, 0.28, naveD + 0.3, 0, 0.6 + naveH, 0);
    kit.addPrism(g, roof, naveW + 0.6, 3.6, naveD + 0.5, 0, 0.6 + naveH + 0.1, 0);
    // Tall stained-glass lancet windows on the sides and front.
    for (const side of [-1, 1]) {
      for (const wz of [-1.9, 1.9]) {
        kit.addBox(g, glass, 0.1, 3.4, 1.15, side * (naveW / 2 + 0.04), 4.4, wz);
        kit.addBox(g, stone, 0.16, 0.2, 1.5, side * (naveW / 2 + 0.06), 2.6, wz);
        kit.addBox(g, stone, 0.16, 0.2, 0.5, side * (naveW / 2 + 0.06), 6.2, wz);
      }
    }
    kit.addBox(g, wood, 2.0, 3.6, 0.18, 0, 2.55, naveD / 2 + 0.06);
    kit.addBox(g, stone, 5.4, 0.3, 0.3, 0, 5.25, naveD / 2 + 0.1);
    // Tall stained-glass lancets flanking the tower on the front gable.
    for (const side of [-1, 1]) {
      kit.addBox(g, glass, 0.78, 3.0, 0.12, side * 2.65, 4.35, naveD / 2 + 0.07);
      kit.addBox(g, stone, 1.08, 0.2, 0.22, side * 2.65, 2.75, naveD / 2 + 0.08);
      kit.addBox(g, stone, 0.25, 3.3, 0.22, side * 3.14, 4.35, naveD / 2 + 0.08);
      kit.addBox(g, stone, 0.25, 3.3, 0.22, side * 2.16, 4.35, naveD / 2 + 0.08);
    }

    // Bell tower at the front.
    const towerW = 3.6;
    const towerH = 16.5;
    const towerZ = naveD / 2 - 0.4;
    kit.addBox(g, stoneDark, towerW + 0.5, 0.8, towerW + 0.5, 0, 0.4, towerZ);
    kit.addBox(g, brick, towerW, towerH, towerW, 0, 0.7 + towerH / 2, towerZ);
    kit.addBox(g, stone, towerW + 0.35, 0.32, towerW + 0.35, 0, 0.7 + towerH * 0.45, towerZ);
    kit.addBox(g, stone, towerW + 0.5, 0.4, towerW + 0.5, 0, 0.7 + towerH, towerZ);
    kit.addBox(g, wood, 1.5, 2.9, 0.16, 0, 2.25, towerZ + towerW / 2 + 0.05);
    kit.addBox(g, stone, 1.95, 0.26, 0.24, 0, 3.78, towerZ + towerW / 2 + 0.06);
    // Tower gothic window between door and plaque.
    kit.addBox(g, glass, 1.05, 2.4, 0.12, 0, 6.15, towerZ + towerW / 2 + 0.06);
    kit.addBox(g, stone, 1.4, 0.22, 0.24, 0, 4.88, towerZ + towerW / 2 + 0.06);
    kit.addBox(g, stone, 0.24, 2.7, 0.24, -0.64, 6.15, towerZ + towerW / 2 + 0.06);
    kit.addBox(g, stone, 0.24, 2.7, 0.24, 0.64, 6.15, towerZ + towerW / 2 + 0.06);
    // Stone corner buttresses and quoins on the tower.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        kit.addBox(g, stone, 0.42, towerH, 0.42, sx * (towerW / 2), 0.7 + towerH / 2, towerZ + sz * (towerW / 2));
      }
    }
    for (const [bx, bz, w, d] of [
      [0, towerW / 2 + 0.02, 1.4, 0.1],
      [0, -towerW / 2 - 0.02, 1.4, 0.1],
      [towerW / 2 + 0.02, 0, 0.1, 1.4],
      [-towerW / 2 - 0.02, 0, 0.1, 1.4],
    ] as const) {
      kit.addBox(g, wood, w, 2.1, d, bx, 13.6, towerZ + bz);
    }
    kit.addBox(g, stone, towerW + 0.4, 0.34, towerW + 0.4, 0, 0.7 + towerH + 0.18, towerZ);
    kit.addCone(g, roof, 2.65, 8.6, 0, 0.7 + towerH + 0.35 + 4.3, towerZ);
    kit.addCylinder(g, gold, 0.07, 1.8, 0, 0.7 + towerH + 0.35 + 8.6 + 0.7, towerZ);
    kit.addBox(g, gold, 0.8, 0.12, 0.12, 0, 0.7 + towerH + 0.35 + 8.6 + 1.1, towerZ);

    // RINY LAND CHAPEL plaque over the door.
    const plaque = kit.sign({
      text: 'RINY LAND CHAPEL',
      background: '#233b32',
      foreground: '#f7e8c4',
      border: '#d8b45c',
    });
    kit.addPlane(g, plaque, 3.5, 0.6, 0, 8.45, towerZ + towerW / 2 + 0.12);

    const halfWidth = naveW / 2 + 0.3;
    const halfDepth = naveD / 2 + 1.0;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const centerZLocal = 0.6;
    const colX = x + sin * centerZLocal;
    const colZ = z + cos * centerZLocal;
    void cos;
    void sin;
    this.addCollider('chapel', colX, colZ, halfWidth, halfDepth, rotation, baseY - 0.8, baseY + 24);
  }

  // ---- Crescent garden bandstand + sign -----------------------------------

  private buildCrescentGarden(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const { x, z } = this.bandstand;
    const g = new Group();
    g.position.set(x, baseY, z);
    g.name = 'GardenBandstand';
    this.group.add(g);

    const stone = kit.material(0xbdb4a3, 0.9);
    const stoneDark = kit.material(0x8e8677, 0.92);
    const wood = kit.material(0x2d5a45, 0.68);
    const trim = kit.material(0xe8dec8, 0.78);
    const roof = kit.material(0x315a4a, 0.72);
    const gold = kit.material(0xd8b45c, 0.42, 0.45);

    kit.addCylinder(g, stoneDark, 4.1, 0.28, 0, 0.14, 0);
    kit.addCylinder(g, stone, 3.75, 0.5, 0, 0.5, 0);
    kit.addCylinder(g, wood, 3.35, 0.1, 0, 0.83, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = Math.cos(a) * 3.05;
      const pz = Math.sin(a) * 3.05;
      kit.addCylinder(g, trim, 0.11, 3.1, px, 2.35, pz);
      kit.addBox(g, trim, 0.42, 0.12, 0.16, px * 1.04, 3.95, pz * 1.04, -a + Math.PI / 2);
    }
    kit.addCylinder(g, trim, 3.45, 0.28, 0, 3.85, 0);
    kit.addCylinder(g, roof, 3.95, 0.35, 0, 4.05, 0);
    // Octagonal roof: cone with 8 sides would be nicer; reuse 4-sided cone with rot.
    kit.addCone(g, roof, 4.15, 2.0, 0, 5.2, 0, 0);
    kit.addCylinder(g, gold, 0.1, 1.0, 0, 6.5, 0);
    kit.addSphere(g, gold, 0.25, 0, 7.05, 0);

    const signMat = kit.sign({
      text: 'RINY LAND GARDENS',
      sub: 'CRESCENT PARK · BANDSTAND',
      background: '#143328',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    // Facing north (toward the main street / south gate of the garden).
    kit.addPlane(g, signMat, 5.4, 0.9, 0, 3.78, -3.42, Math.PI, 0, 0, true);
    kit.addBox(g, trim, 5.8, 0.12, 0.12, 0, 3.78, -3.36);

    // Curved flower beds ringing the bandstand.
    const soil = kit.material(0x5b4433, 0.96);
    const flowerA = kit.material(0xd65d5d, 0.85);
    const flowerB = kit.material(0xf0c95a, 0.85);
    const flowerC = kit.material(0xe7e2f0, 0.85);
    for (let i = 0; i < 12; i++) {
      if (i >= 4 && i <= 7) continue; // open approach from the north
      const a = (i / 12) * Math.PI * 2;
      const px = Math.cos(a) * 8.5;
      const pz = Math.sin(a) * 8.5;
      kit.addBox(g, soil, 2.6, 0.22, 1.3, px, 0.11, pz, -a + Math.PI / 2);
      kit.addBox(g, i % 3 === 0 ? flowerA : i % 3 === 1 ? flowerB : flowerC, 2.2, 0.18, 0.95, px, 0.3, pz, -a + Math.PI / 2, 0, 0, false);
    }

    this.addCollider('bandstand', x, z, 3.7, 3.7, 0, baseY, baseY + 6);
    this.reservedCircles.push({ x, z, r: 10.5 });
  }

  // ---- Generic city block --------------------------------------------------

  private addCityBlock(options: BlockOptions): void {
    const kit = this.kit;
    const g = new Group();
    g.position.set(options.x, options.baseY, options.z);
    g.rotation.y = options.rotation;
    g.name = options.id;
    this.group.add(g);

    const wall = kit.material(options.wallColor, 0.9);
    const trim = kit.material(options.trimColor ?? 0xefe6d4, 0.84);
    const accent = kit.material(options.accentColor ?? 0x27463a, 0.75);
    const base = kit.material(0x948b7c, 0.94);
    const roof = kit.material(options.roofColor ?? 0x3e434b, 0.82);
    const glass = kit.material(0x2d4a5d, 0.14, 0.35);
    const glassWarm = kit.material(0x5c7a83, 0.18, 0.25, 0x6b7f72, 0.12);
    const iron = kit.material(0x262b30, 0.62, 0.3);

    const groundH = 3.5;
    const floorH = 3.05;
    const upperFloors = options.floors - 1;
    const bodyH = groundH + upperFloors * floorH;
    const parapetH = 0.65;
    const width = options.width;
    const depth = options.depth;
    const facadeZ = depth / 2;
    const front = facadeZ + 0.04;

    // Main mass + plinth + ground-floor shop band + floor cornices.
    kit.addBox(g, wall, width, bodyH, depth, 0, bodyH / 2, 0);
    kit.addBox(g, base, width + 0.08, 0.85, depth + 0.08, 0, 0.425, 0);
    kit.addBox(g, base, width + 0.12, groundH, 0.24, 0, groundH / 2, facadeZ + 0.02);
    kit.addBox(g, trim, width + 0.14, 0.26, depth + 0.14, 0, groundH + 0.05, 0);
    kit.addBox(g, trim, width + 0.22, 0.3, depth + 0.3, 0, bodyH + 0.05, 0);
    for (let f = 1; f < upperFloors; f++) {
      kit.addBox(g, trim, width + 0.06, 0.12, depth + 0.06, 0, groundH + f * floorH, 0);
    }
    // Parapet + flat roof + roof units.
    for (const s of [-1, 1]) {
      kit.addBox(g, wall, width + 0.1, parapetH, 0.35, 0, bodyH + parapetH / 2 + 0.2, s * (depth / 2 - 0.1));
      kit.addBox(g, wall, 0.35, parapetH, depth, s * (width / 2 - 0.1), bodyH + parapetH / 2 + 0.2, 0);
    }
    kit.addBox(g, roof, width - 0.5, 0.22, depth - 0.5, 0, bodyH + 0.22, 0);
    kit.addBox(g, iron, 1.4, 0.9, 1.2, -width * 0.24, bodyH + 0.8, -depth * 0.12);
    kit.addBox(g, trim, 1.9, 0.75, 1.7, width * 0.25, bodyH + 0.72, depth * 0.1);
    kit.addCylinder(g, iron, 0.55, 1.6, width * 0.12, bodyH + 1.15, -depth * 0.2);

    // Ground floor: glazed shopfront bays or an entrance door.
    const bays = Math.max(2, Math.round((width - 1.2) / 2.6));
    const bayWidth = (width - 1.2) / bays;
    for (let b = 0; b < bays; b++) {
      const bx = -width / 2 + 0.6 + bayWidth * (b + 0.5);
      if (options.shop) {
        kit.addBox(g, glassWarm, Math.min(1.85, bayWidth - 0.35), 2.15, 0.12, bx, 1.95, front);
        kit.addBox(g, iron, Math.min(2.0, bayWidth - 0.2), 0.12, 0.18, bx, 3.12, front);
        kit.addBox(g, iron, 0.1, 2.25, 0.16, bx - Math.min(0.95, bayWidth / 2 - 0.1), 1.95, front);
        kit.addBox(g, iron, 0.1, 2.25, 0.16, bx + Math.min(0.95, bayWidth / 2 - 0.1), 1.95, front);
      } else {
        kit.addBox(g, glass, Math.min(1.5, bayWidth - 0.5), 2.0, 0.12, bx, 1.9, front);
        kit.addBox(g, trim, Math.min(1.75, bayWidth - 0.25), 0.16, 0.22, bx, 0.85, front + 0.04);
      }
    }
    if (options.shop) {
      // Door + striped awning + sign.
      kit.addBox(g, accent, 1.15, 2.35, 0.16, 0, 1.75, front + 0.03);
      kit.addBox(g, glass, 0.78, 1.7, 0.06, 0, 1.95, front + 0.13);
      kit.addBox(g, accent, width * 0.46, 0.12, 1.35, -width * 0.14, 3.02, facadeZ + 0.68, 0, 0, 0.36);
      const signMat = kit.sign(options.shop);
      const signW = Math.min(4.4, width * 0.4);
      kit.addBox(g, iron, signW + 0.18, 0.86, 0.12, width * 0.16, 3.62, front + 0.02);
      kit.addPlane(g, signMat, signW, signW / 6, width * 0.16, 3.62, front + 0.09);
    } else {
      kit.addBox(g, accent, 1.25, 2.4, 0.16, 0, 1.78, front + 0.03);
    }

    // Upper floor windows front + back + narrow end columns.
    for (let f = 0; f < upperFloors; f++) {
      const windowY = groundH + f * floorH + 1.72;
      for (let b = 0; b < bays; b++) {
        const bx = -width / 2 + 0.6 + bayWidth * (b + 0.5);
        const windowW = Math.min(1.25, bayWidth - 0.75);
        for (const side of [-1, 1]) {
          const wz = side > 0 ? front : -front;
          kit.addBox(g, glass, windowW, 1.7, 0.1, bx, windowY, wz);
          kit.addBox(g, trim, windowW + 0.26, 0.16, 0.22, bx, windowY - 0.96, wz + side * 0.04);
          kit.addBox(g, trim, windowW + 0.26, 0.14, 0.18, bx, windowY + 0.94, wz + side * 0.02);
        }
      }
      // End elevation windows.
      const sideBays = Math.max(1, Math.round((depth - 2.0) / 3.0));
      for (let b = 0; b < sideBays; b++) {
        const bz = -depth / 2 + 1.2 + ((depth - 2.4) * (b + 0.5)) / sideBays;
        for (const side of [-1, 1]) {
          const wx = side * (width / 2 + 0.04);
          kit.addBox(g, glass, 0.1, 1.65, 1.05, wx, windowY, bz);
          kit.addBox(g, trim, 0.2, 0.14, 1.28, wx + side * 0.02, windowY - 0.93, bz);
        }
      }
    }

    // Balconies on alternating upper bays facing the street/plaza.
    if (options.balconies) {
      for (let f = 1; f < upperFloors; f += 2) {
        const balconyY = groundH + f * floorH + 0.56;
        for (const b of [Math.floor(bays * 0.25), Math.floor(bays * 0.7)]) {
          const bx = -width / 2 + 0.6 + bayWidth * (b + 0.5);
          kit.addBox(g, trim, Math.min(2.1, bayWidth + 0.25), 0.16, 1.05, bx, balconyY, facadeZ + 0.52);
          kit.addBox(g, iron, Math.min(2.1, bayWidth + 0.25), 0.82, 0.07, bx, balconyY + 0.48, facadeZ + 1.02);
          kit.addBox(g, iron, 0.07, 0.82, 1.0, bx - Math.min(1.0, bayWidth / 2), balconyY + 0.48, facadeZ + 0.53);
          kit.addBox(g, iron, 0.07, 0.82, 1.0, bx + Math.min(1.0, bayWidth / 2), balconyY + 0.48, facadeZ + 0.53);
        }
      }
    }

    // Collider aligned with the group's yaw (halfWidth along local X).
    this.addCollider(
      options.id,
      options.x,
      options.z,
      width / 2 + 0.1,
      depth / 2 + 0.35,
      options.rotation,
      options.baseY - 0.8,
      options.baseY + bodyH + parapetH + 1.4,
    );
  }

  // ---- Expanded-district landmarks ----------------------------------------

  private buildHospital(): void {
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const { x, z, width, depth } = HOSPITAL;
    const g = new Group();
    g.position.set(x, baseY, z);
    g.name = 'RinyLandHospital';
    this.group.add(g);

    const white = kit.material(0xe8e6df, 0.86);
    const whiteAlt = kit.material(0xd4d8db, 0.82);
    const stone = kit.material(0x9aa3a8, 0.9);
    const teal = kit.material(0x3d7f95, 0.14, 0.35);
    const glassDark = kit.material(0x27495b, 0.15, 0.4);
    const red = kit.material(0xc0392b, 0.55, 0.1);
    const roof = kit.material(0x4a5057, 0.82);
    const steel = kit.material(0x333a3f, 0.55, 0.35);

    // Main inpatient block (6 storeys).
    const mainW = width - 2;
    const mainD = 16;
    const mainH = 17.5;
    const mainZ = -2.5;
    kit.addBox(g, white, mainW, mainH, mainD, 0, mainH / 2, mainZ);
    kit.addBox(g, stone, mainW + 0.8, 1.0, mainD + 0.8, 0, 0.5, mainZ);
    kit.addBox(g, whiteAlt, mainW + 0.3, 0.45, mainD + 0.3, 0, mainH + 0.22, mainZ);
    kit.addBox(g, roof, mainW - 1.2, 0.3, mainD - 1.2, 0, mainH + 0.55, mainZ);
    // Horizontal glazing ribbons + floor bands on the front and sides.
    for (let f = 0; f < 5; f++) {
      const y = 3.5 + f * 2.85;
      kit.addBox(g, teal, mainW - 4, 1.35, 0.12, 0, y, mainZ + mainD / 2 + 0.06);
      kit.addBox(g, whiteAlt, mainW - 3.4, 0.22, 0.2, 0, y + 1.0, mainZ + mainD / 2 + 0.08);
      for (const side of [-1, 1]) {
        kit.addBox(g, teal, 0.12, 1.35, mainD - 3.5, side * (mainW / 2 + 0.06), y, mainZ);
      }
    }
    // Red accent stripe (hospital identity).
    kit.addBox(g, red, mainW + 0.08, 0.5, 0.16, 0, 12.2, mainZ + mainD / 2 + 0.1);
    // Vertical white fins breaking up the glazing.
    for (let i = -4; i <= 4; i++) {
      kit.addBox(g, white, 0.55, mainH - 2.2, 0.28, i * ((mainW - 5) / 9), mainH / 2 + 0.4, mainZ + mainD / 2 + 0.09);
    }
    // Entrance block + canopy + columns.
    const frontZ = mainZ + mainD / 2;
    kit.addBox(g, white, 12.5, 15.5, 5.0, 0, 7.75, frontZ + 2.4);
    kit.addBox(g, teal, 10.0, 11.5, 0.15, 0, 8.9, frontZ + 4.96);
    kit.addBox(g, stone, 14.4, 0.55, 6.6, 0, 4.6, frontZ + 3.0);
    for (const sx of [-5.6, 5.6]) {
      kit.addBox(g, stone, 0.6, 4.4, 0.6, sx, 2.3, frontZ + 5.3);
    }
    kit.addBox(g, glassDark, 4.6, 3.6, 0.18, 0, 2.3, frontZ + 4.98);
    kit.addBox(g, red, 14.4, 0.28, 6.4, 0, 4.95, frontZ + 3.0);
    // Big red H emblem on the entrance block.
    const hMat = kit.canvasMaterial(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#f5f2ea';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(0, 0, w, 14);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.fillRect(0, 0, 14, h);
      ctx.fillRect(w - 14, 0, 14, h);
      ctx.fillRect(62, 46, 38, 164);
      ctx.fillRect(156, 46, 38, 164);
      ctx.fillRect(62, 108, 132, 40);
    });
    kit.addPlane(g, hMat, 2.7, 2.7, 0, 13.1, frontZ + 5.05, 0, 0, 0, true);
    const sign = kit.sign({
      text: 'RINY LAND HOSPITAL',
      sub: 'EMERGENCY · MATERNITY · OUTPATIENTS',
      background: '#1b3a2d',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addBox(g, steel, 11.6, 1.8, 0.2, 0, 10.7, frontZ + 5.0);
    kit.addPlane(g, sign, 11.2, 1.55, 0, 10.7, frontZ + 5.12, 0, 0, 0, true);

    // Side wing (emergency) + ambulance bay.
    kit.addBox(g, whiteAlt, 9.5, 9.5, 12.0, mainW / 2 + 3.8, 4.75, mainZ + 1.0);
    kit.addBox(g, red, 9.8, 0.5, 12.3, mainW / 2 + 3.8, 6.2, mainZ + 1.0);
    kit.addBox(g, teal, 7.0, 1.3, 0.12, mainW / 2 + 3.8, 3.6, mainZ + 7.06);
    kit.addBox(g, roof, 8.5, 0.25, 11.0, mainW / 2 + 3.8, 9.65, mainZ + 1.0);

    // Rooftop helipad.
    kit.addBox(g, stone, 8.4, 0.35, 8.4, -mainW / 2 + 6.5, mainH + 0.9, mainZ);
    kit.addCylinder(g, kit.material(0x2d6a4f, 0.86), 3.5, 0.12, -mainW / 2 + 6.5, mainH + 1.14, mainZ);
    kit.addBox(g, white, 0.4, 0.08, 3.0, -mainW / 2 + 6.5 - 0.9, mainH + 1.22, mainZ);
    kit.addBox(g, white, 0.4, 0.08, 3.0, -mainW / 2 + 6.5 + 0.9, mainH + 1.22, mainZ);
    kit.addBox(g, white, 2.2, 0.08, 0.4, -mainW / 2 + 6.5, mainH + 1.22, mainZ);

    // Forecourt slab linking to the hospital drive.
    const forecourtMat = kit.canvasMaterial(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = '#cbc6bb';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(122, 116, 108, 0.55)';
        ctx.lineWidth = 2;
        for (let i = 0; i <= 4; i++) {
          ctx.beginPath();
          ctx.moveTo(i * 32, 0);
          ctx.lineTo(i * 32, h);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, i * 32);
          ctx.lineTo(w, i * 32);
          ctx.stroke();
        }
      },
      { roughness: 0.92 },
    );
    kit.addPlane(g, forecourtMat, 13.5, 12.0, 0, 0.012, depth / 2 + 1.0, 0, -Math.PI / 2, 0, true);

    this.addCollider('hospital', x, z, width / 2 + 0.4, depth / 2 + 0.4, 0, baseY - 0.8, baseY + 21.5);
    this.reservedBoxes.push({ x, z: z + depth / 2 + 1.5, halfWidth: 8, halfDepth: 6, rotation: 0 });
  }

  private buildSchool(): void {
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const { x, z, width, depth } = SCHOOL;
    const g = new Group();
    g.position.set(x, baseY, z);
    g.name = 'RinyLandSchool';
    this.group.add(g);

    const brick = kit.material(0xb06145, 0.9);
    const brickAlt = kit.material(0x9a523b, 0.9);
    const cream = kit.material(0xefe4cf, 0.84);
    const stone = kit.material(0x9a9080, 0.92);
    const roof = kit.material(0x424850, 0.82);
    const glass = kit.material(0x2d4a5c, 0.14, 0.35);
    const glassWarm = kit.material(0x5c7a83, 0.18, 0.25, 0x6b7f72, 0.12);
    const steel = kit.material(0x2f353a, 0.55, 0.35);
    const door = kit.material(0x3e2a1e, 0.65, 0.1);

    // Main two-storey school block.
    const mainW = width - 2;
    const mainD = 12.5;
    const mainH = 8.8;
    const mainZ = -1.5;
    kit.addBox(g, brick, mainW, mainH, mainD, 0, mainH / 2, mainZ);
    kit.addBox(g, stone, mainW + 0.5, 0.9, mainD + 0.5, 0, 0.45, mainZ);
    kit.addBox(g, cream, mainW + 0.3, 0.32, mainD + 0.3, 0, 4.55, mainZ);
    kit.addBox(g, cream, mainW + 0.4, 0.35, mainD + 0.4, 0, mainH + 0.1, mainZ);
    kit.addBox(g, roof, mainW - 0.9, 0.35, mainD - 0.9, 0, mainH + 0.45, mainZ);
    // Pitched roof strips along the front slope.
    kit.addBox(g, roof, mainW - 0.6, 0.24, 5.4, 0, mainH + 1.5, mainZ + mainD / 2 - 3.2, 0, 0, -0.58);
    kit.addBox(g, roof, mainW - 0.6, 0.24, 5.4, 0, mainH + 1.5, mainZ - mainD / 2 + 3.2, 0, 0, 0.58);

    // Windows and doors along the front.
    const bays = 8;
    for (let b = 0; b < bays; b++) {
      const bx = -mainW / 2 + 2.2 + ((mainW - 4.4) * b) / (bays - 1);
      for (const wy of [2.1, 6.5]) {
        kit.addBox(g, glass, 1.35, wy > 4 ? 1.75 : 2.15, 0.12, bx, wy, mainZ + mainD / 2 + 0.05);
        kit.addBox(g, cream, 1.65, 0.16, 0.22, bx, wy - (wy > 4 ? 0.98 : 1.2), mainZ + mainD / 2 + 0.08);
      }
    }
    // Side elevations.
    for (const side of [-1, 1]) {
      for (const wz of [-2.8, 2.8]) {
        for (const wy of [2.1, 6.5]) {
          kit.addBox(g, glass, 0.12, 1.7, 1.25, side * (mainW / 2 + 0.05), wy, mainZ + wz);
        }
      }
    }
    // Central entrance gable / bellcote.
    const frontZ = mainZ + mainD / 2;
    kit.addBox(g, brickAlt, 6.6, mainH + 1.4, 2.2, 0, (mainH + 1.4) / 2, frontZ + 0.8);
    kit.addBox(g, cream, 7.2, 0.32, 2.6, 0, mainH + 1.55, frontZ + 0.8);
    kit.addPrism(g, roof, 8.0, 2.3, 2.6, 0, mainH + 1.72, frontZ + 0.8);
    kit.addBox(g, door, 2.0, 3.2, 0.18, 0, 1.9, frontZ + 1.96);
    kit.addBox(g, glassWarm, 1.4, 2.1, 0.12, 0, 2.1, frontZ + 1.995);
    kit.addBox(g, glass, 1.7, 1.3, 0.12, 0, 6.6, frontZ + 1.96);
    // Small bell/clock tower on the gable.
    kit.addBox(g, brickAlt, 1.8, 2.2, 1.8, 0, mainH + 3.2, frontZ + 0.4);
    kit.addBox(g, cream, 2.1, 0.25, 2.1, 0, mainH + 4.35, frontZ + 0.4);
    kit.addCone(g, roof, 1.55, 2.1, 0, mainH + 5.45, frontZ + 0.4);
    kit.addCylinder(g, kit.material(0xd8b45c, 0.42, 0.45), 0.06, 1.0, 0, mainH + 6.9, frontZ + 0.4);

    const sign = kit.sign({
      text: 'RINY LAND SCHOOL',
      sub: 'LEARN · PLAY · GROW',
      background: '#1b3a2d',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addBox(g, steel, 8.0, 1.25, 0.16, 0, mainH - 0.65, frontZ + 1.98);
    kit.addPlane(g, sign, 7.7, 1.08, 0, mainH - 0.65, frontZ + 2.08);

    // Playground / sports court on the east side (visual surface + low wall).
    const courtMat = kit.material(0x4f7c6a, 0.9);
    const lineMat = kit.material(0xf0e7d2, 0.85);
    const courtX = mainW / 2 + 4.2;
    const courtZ = 2.5;
    kit.addBox(g, courtMat, 8.2, 0.16, 10.5, courtX, 0.08, courtZ);
    kit.addBox(g, lineMat, 7.0, 0.03, 0.12, courtX, 0.175, courtZ - 5.0);
    kit.addBox(g, lineMat, 7.0, 0.03, 0.12, courtX, 0.175, courtZ + 5.0);
    kit.addBox(g, lineMat, 0.12, 0.03, 10.0, courtX - 3.5, 0.175, courtZ);
    kit.addBox(g, lineMat, 0.12, 0.03, 10.0, courtX + 3.5, 0.175, courtZ);
    kit.addBox(g, lineMat, 0.12, 0.03, 10.0, courtX, 0.175, courtZ);
    for (const sz of [-2.2, 2.2]) {
      kit.addBox(g, steel, 0.16, 3.2, 0.16, courtX + 3.6, 1.6, courtZ + sz);
      kit.addBox(g, cream, 0.12, 0.9, 1.3, courtX + 3.5, 2.9, courtZ + sz);
    }
    // Forecourt paving from the drive.
    kit.addPlane(
      g,
      kit.material(0xc8c2b6, 0.92),
      12.0,
      6.0,
      0,
      0.012,
      depth / 2 + 2.0,
      0,
      -Math.PI / 2,
      0,
      true,
    );

    this.addCollider('school', x, z - 0.5, width / 2 + 0.4, 8.0, 0, baseY - 0.8, baseY + 14.5);
    this.reservedBoxes.push(
      { x, z: z + depth / 2 + 1.5, halfWidth: 7, halfDepth: 4, rotation: 0 },
      { x: x + courtX, z: z + courtZ, halfWidth: 4.5, halfDepth: 5.6, rotation: 0 },
    );
  }

  private buildAcademy(): void {
    const kit = this.kit;
    const baseY = this.track.sidewalkY;
    const { x, z, width, depth } = ACADEMY;
    const g = new Group();
    g.position.set(x, baseY, z);
    g.rotation.y = Math.PI / 2; // facade faces east toward the academy drive
    g.name = 'RinyLandAcademy';
    this.group.add(g);

    const sand = kit.material(0xd6c7a9, 0.88);
    const sandDark = kit.material(0xb5a587, 0.92);
    const glass = kit.material(0x3d6d82, 0.14, 0.4);
    const glassWarm = kit.material(0x6a8b8f, 0.18, 0.2, 0x7d8a78, 0.1);
    const roof = kit.material(0x464c54, 0.82);
    const steel = kit.material(0x2f353a, 0.5, 0.35);
    const accent = kit.material(0x27463a, 0.75);

    const bodyH = 12.4;
    const bodyD = depth - 2;
    const bodyW = width - 2;
    kit.addBox(g, sand, bodyW, bodyH, bodyD, 0, bodyH / 2, 0);
    kit.addBox(g, sandDark, bodyW + 0.5, 0.8, bodyD + 0.5, 0, 0.4, 0);
    kit.addBox(g, sandDark, bodyW + 0.4, 0.36, bodyD + 0.4, 0, bodyH + 0.1, 0);
    kit.addBox(g, roof, bodyW - 0.8, 0.3, bodyD - 0.8, 0, bodyH + 0.45, 0);
    // Modern glazing bands on all faces.
    for (let f = 0; f < 3; f++) {
      const y = 2.4 + f * 3.4;
      kit.addBox(g, glass, bodyW - 2.2, 2.0, 0.14, 0, y, bodyD / 2 + 0.07);
      kit.addBox(g, glass, bodyW - 2.2, 2.0, 0.14, 0, y, -bodyD / 2 - 0.07);
      kit.addBox(g, glass, 0.14, 2.0, bodyD - 2.2, bodyW / 2 + 0.07, y, 0);
      kit.addBox(g, glass, 0.14, 2.0, bodyD - 2.2, -bodyW / 2 - 0.07, y, 0);
    }
    for (let i = -3; i <= 3; i++) {
      kit.addBox(g, sandDark, 0.4, bodyH - 1.4, 0.24, i * ((bodyW - 2.4) / 7), bodyH / 2 + 0.2, bodyD / 2 + 0.12);
    }
    // Entrance + canopy + sign.
    kit.addBox(g, accent, 4.4, 3.4, 0.3, 0, 1.8, bodyD / 2 + 0.2);
    kit.addBox(g, glassWarm, 2.4, 2.4, 0.15, 0, 1.8, bodyD / 2 + 0.37);
    kit.addBox(g, steel, 7.4, 0.35, 2.6, 0, 4.2, bodyD / 2 + 1.2);
    kit.addBox(g, sandDark, 0.3, 4.0, 0.3, -3.2, 2.0, bodyD / 2 + 2.2);
    kit.addBox(g, sandDark, 0.3, 4.0, 0.3, 3.2, 2.0, bodyD / 2 + 2.2);
    const sign = kit.sign({
      text: 'RINY LAND ACADEMY',
      sub: 'SIXTH FORM · SCIENCE · ARTS',
      background: '#1b3a2d',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addBox(g, steel, 8.4, 1.3, 0.16, 0, 10.0, bodyD / 2 + 0.12);
    kit.addPlane(g, sign, 8.1, 1.15, 0, 10.0, bodyD / 2 + 0.24);
    // Forecourt (world-space east of the building).
    const forecourt = kit.material(0xc6c0b3, 0.92);
    kit.addPlane(g, forecourt, 9.0, 20.0, 0, 0.012, bodyD / 2 + 6.2, 0, -Math.PI / 2, 0, true);

    this.addCollider('academy', x, z, depth / 2 + 0.4, width / 2 + 0.4, Math.PI / 2, baseY - 0.8, baseY + 16);
    this.reservedBoxes.push({ x: x + depth / 2 + 5, z, halfWidth: 5, halfDepth: 10.5, rotation: 0 });
  }

  private buildRinyPark(): void {
    const kit = this.kit;
    const baseY = this.track.groundY;
    const { minX, maxX, minZ, maxZ, pondX, pondZ, pondR } = RINY_PARK;
    const g = new Group();
    g.name = 'RinyPark';
    this.group.add(g);

    const water = kit.material(0x3f8aa3, 0.12, 0.3, 0x1f5a70, 0.2);
    const rim = kit.material(0xb8af9d, 0.9);
    const pathMat = kit.material(0xc7b995, 0.94);
    const wood = kit.material(0x7a5638, 0.85);
    const roof = kit.material(0x315a4a, 0.72);
    const trim = kit.material(0xe8dec8, 0.78);
    const steel = kit.material(0x242b30, 0.55, 0.35);
    const flowerA = kit.material(0xd65d5d, 0.85);
    const flowerB = kit.material(0xf0c95a, 0.85);
    const flowerC = kit.material(0xb787d6, 0.85);

    // Decorative pond with stone rim and water surface.
    kit.addCylinder(g, rim, pondR + 0.7, 0.22, pondX, baseY + 0.05, pondZ);
    kit.addCylinder(g, water, pondR, 0.12, pondX, baseY + 0.18, pondZ);
    kit.addCylinder(g, rim, 2.0, 0.5, pondX + 3.0, baseY + 0.3, pondZ - 2.0);
    kit.addCylinder(g, water, 1.55, 0.2, pondX + 3.0, baseY + 0.65, pondZ - 2.0);
    this.addCollider('park-pond', pondX, pondZ, pondR + 0.6, pondR + 0.6, 0, baseY, baseY + 1.2);
    this.reservedCircles.push({ x: pondX, z: pondZ, r: pondR + 2.0 });

    // Paved park paths (visual only, y just above grass).
    const addPath = (x: number, z: number, w: number, d: number): void => {
      kit.addBox(g, pathMat, w, 0.06, d, x, baseY + 0.03, z);
      this.reservedBoxes.push({ x, z, halfWidth: w / 2 + 0.8, halfDepth: d / 2 + 0.8, rotation: 0 });
    };
    addPath((minX + maxX) / 2 - 6, (minZ + maxZ) / 2, maxX - minX - 12, 2.6);
    addPath(34, (minZ + maxZ) / 2 - 4, 2.6, maxZ - minZ - 12);
    addPath((pondX + 24) / 2, pondZ, pondX - 24, 2.4);

    // Gazebo / bandstand in the north-east corner.
    const gx = 58;
    const gz = -121;
    kit.addCylinder(g, rim, 3.2, 0.3, gx, baseY + 0.15, gz);
    kit.addCylinder(g, wood, 2.8, 0.4, gx, baseY + 0.45, gz);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      kit.addCylinder(g, trim, 0.1, 2.7, gx + Math.cos(a) * 2.5, baseY + 1.95, gz + Math.sin(a) * 2.5);
    }
    kit.addCylinder(g, roof, 3.5, 0.3, gx, baseY + 3.45, gz);
    kit.addCone(g, roof, 3.6, 1.8, gx, baseY + 4.5, gz, 0);
    kit.addCylinder(g, kit.material(0xd8b45c, 0.42, 0.45), 0.09, 0.9, gx, baseY + 5.85, gz);
    this.addCollider('park-gazebo', gx, gz, 3.0, 3.0, 0, baseY, baseY + 5.2);
    this.reservedCircles.push({ x: gx, z: gz, r: 5.0 });

    // Entrance arch sign reading RINY LAND PARK beside the park drive.
    const archX = minX + 2.2;
    const archZ = -112;
    for (const side of [-1, 1]) {
      kit.addBox(g, steel, 0.34, 5.2, 0.34, archX, baseY + 2.6, archZ + side * 4.4);
      this.addCollider('park-arch-post', archX, archZ + side * 4.4, 0.35, 0.35, 0, baseY, baseY + 5.3);
    }
    kit.addBox(g, steel, 0.42, 0.34, 9.4, archX, baseY + 5.0, archZ);
    const signMat = kit.sign({
      text: 'RINY LAND PARK',
      sub: 'LAKESIDE WALKS · GARDENS · PLAY',
      background: '#143328',
      foreground: '#fff3d8',
      border: '#d8b45c',
    });
    kit.addBox(g, steel, 0.22, 1.55, 7.2, archX, baseY + 4.15, archZ);
    kit.addPlane(g, signMat, 6.9, 1.2, archX - 0.14, baseY + 4.15, archZ, -Math.PI / 2, 0, 0, true);
    kit.addPlane(g, signMat, 6.9, 1.2, archX + 0.14, baseY + 4.15, archZ, Math.PI / 2, 0, 0, true);

    // Flower beds scattered along the paths and around the gazebo.
    const beds: Array<[number, number, number, number]> = [
      [30, -140, 3.2, 1.4],
      [40, -138, 3.6, 1.4],
      [58, -138, 3.4, 1.4],
      [62, -112, 1.4, 3.4],
      [30, -108, 3.2, 1.4],
      [44, -110, 2.6, 1.3],
    ];
    beds.forEach(([bx, bz, bw, bd], i) => {
      kit.addBox(g, wood, bw + 0.25, 0.24, bd + 0.25, bx, baseY + 0.12, bz);
      kit.addBox(g, i % 3 === 0 ? flowerA : i % 3 === 1 ? flowerB : flowerC, bw, 0.18, bd, bx, baseY + 0.33, bz, 0, 0, 0, false);
    });
  }

  private buildOuterCityBlocks(): void {
    const baseY = this.track.sidewalkY;
    const palettes = [
      { wall: 0xa85b40, trim: 0xefe5d3, accent: 0x27463a },
      { wall: 0xd5c7ad, trim: 0xf7f2e7, accent: 0x8c2f2a },
      { wall: 0x8d6a55, trim: 0xe9decb, accent: 0x1f4d63 },
      { wall: 0xc3b18f, trim: 0xf3ecdd, accent: 0x7a3a2c },
      { wall: 0x9aa393, trim: 0xf4f1e4, accent: 0x2d5548 },
      { wall: 0xb9795c, trim: 0xf7ebd8, accent: 0x3b3a58 },
      { wall: 0x7f8c9c, trim: 0xf1f2ee, accent: 0x2b3f52 },
    ];
    const shopNames: SignSpec[] = [
      { text: 'RINY LAND MARKET', sub: 'FRESH FOOD · DAILY', background: '#27463a', foreground: '#f6ecd2', border: '#d8b45c' },
      { text: 'RINY LAND PHARMACY', sub: 'OPEN LATE · 7 DAYS', background: '#1f4d63', foreground: '#f4f7f2', border: '#bfe3ef' },
      { text: 'RINY LAND RECORDS', sub: 'VINYL · TAPES · LIVE', background: '#3a2b24', foreground: '#f7e5bd', border: '#d2a85a' },
      { text: 'RINY LAND TAILOR', sub: 'BESPOKE · REPAIRS', background: '#5c1f1a', foreground: '#f7e7c2', border: '#e0bd6c' },
      { text: 'RINY LAND TEA ROOM', sub: 'CAKES · POT OF TEA', background: '#213a33', foreground: '#fff3d8', border: '#d2a85a' },
      { text: 'RINY LAND CYCLES', sub: 'SALES · HIRE · REPAIRS', background: '#2d3a4a', foreground: '#f2edda', border: '#d8b45c' },
      { text: 'RINY LAND HARDWARE', sub: 'TOOLS · PAINT · GARDEN', background: '#4a3b24', foreground: '#fff1d1', border: '#e6c37a' },
    ];
    let serial = 0;
    let shopSerial = 0;
    const add = (
      x: number,
      z: number,
      width: number,
      depth: number,
      floors: number,
      rotation: number,
      shop: boolean,
      balconies: boolean,
      prefix = 'city-block',
    ): void => {
      serial += 1;
      const pal = palettes[serial % palettes.length]!;
      this.addCityBlock({
        id: `${prefix}-${serial}`,
        x,
        z,
        baseY,
        width,
        depth,
        floors,
        rotation,
        wallColor: pal.wall,
        trimColor: pal.trim,
        accentColor: pal.accent,
        shop: shop ? shopNames[shopSerial++ % shopNames.length]! : null,
        balconies,
      });
    };

    const avenueHalf = 5.6 + 0.22 + 2.6; // 8.42 m corridor
    const facadeOffset = avenueHalf + 0.5;
    // East and West avenues: blocks on both sides + outer district beyond the ring.
    const eastNorthX = [101, 115, 138, 188, 208];
    const eastSouthX = [100, 124, 138, 187, 208];
    const westNorthX = [-101, -115, -139, -188, -208];
    const westSouthX = [-100, -124, -138, -187, -208];
    for (let i = 0; i < eastNorthX.length; i++) {
      const x = eastNorthX[i]!;
      const w = i === 3 ? 14 : 12.5;
      add(x, 55 - facadeOffset - 4.25, w, 8.5, 4 + ((i * 2 + 1) % 4), 0, i < 3, i % 2 === 0, 'east-north');
    }
    for (let i = 0; i < eastSouthX.length; i++) {
      const x = eastSouthX[i]!;
      const w = i === 3 ? 14 : 12.5;
      add(x, 55 + facadeOffset + 4.25, w, 8.5, 4 + ((i * 3 + 2) % 4), Math.PI, i < 3, i % 2 === 1, 'east-south');
    }
    for (let i = 0; i < westNorthX.length; i++) {
      const x = westNorthX[i]!;
      const w = i === 3 ? 14 : 12.5;
      add(x, 55 - facadeOffset - 4.25, w, 8.5, 4 + ((i * 3 + 1) % 4), 0, i < 3, i % 2 === 1, 'west-north');
    }
    for (let i = 0; i < westSouthX.length; i++) {
      const x = westSouthX[i]!;
      const w = i === 3 ? 14 : 12.5;
      add(x, 55 + facadeOffset + 4.25, w, 8.5, 4 + ((i * 2 + 3) % 4), Math.PI, i < 3, i % 2 === 0, 'west-south');
    }

    // North and South avenue terraces (both sides, inside and outside the ring).
    const nsHalf = 5.6 + 0.22 + 2.6;
    const nsFacade = nsHalf + 0.5;
    const nsCenter = nsFacade + 4.25;
    const nsRotWest = Math.PI / 2; // facade faces +X (east) for blocks on the west side
    const nsRotEast = -Math.PI / 2; // facade faces -X (west) for blocks on the east side
    const northZ = [-96, -127, -191, -207];
    const southZ = [124, 141, 191, 207];
    for (let i = 0; i < northZ.length; i++) {
      const z = northZ[i]!;
      const w = i < 2 ? 12.5 : 13.5;
      const floorsN = 4 + ((i * 2) % 4);
      add(-nsCenter, z, w, 8.5, floorsN, nsRotWest, i === 0, i % 2 === 0, 'north-ave');
      add(nsCenter, z, w, 8.5, floorsN + (i % 2), nsRotEast, i === 0, i % 2 === 1, 'north-ave');
    }
    for (let i = 0; i < southZ.length; i++) {
      const z = southZ[i]!;
      const w = i < 2 ? 12.5 : 13.5;
      const floorsS = 4 + ((i * 2 + 1) % 4);
      add(-nsCenter, z, w, 8.5, floorsS, nsRotWest, i === 1, i % 2 === 0, 'south-ave');
      add(nsCenter, z, w, 8.5, floorsS + (i % 2), nsRotEast, i === 1, i % 2 === 1, 'south-ave');
    }

    // Outer ring facing blocks (facing inward across the ring boulevard).
    const ringAngles = [0.78, 1.15, 2.02, 2.45, 3.66, 4.1, 5.16, 5.56];
    for (let i = 0; i < ringAngles.length; i++) {
      const angle = ringAngles[i]!;
      const radius = OUTER_RING.radius + OUTER_RING.halfWidth + OUTER_RING.kerbWidth + OUTER_RING.sidewalkWidth + 0.5 + 4.25;
      const cx = OUTER_RING.cx + Math.cos(angle) * radius;
      const cz = OUTER_RING.cz + Math.sin(angle) * radius;
      const rotation = Math.atan2(-Math.cos(angle), -Math.sin(angle));
      add(cx, cz, 13.5, 8.5, 4 + ((i * 2 + 1) % 4), rotation, i % 2 === 0, i % 2 === 1, 'ring');
    }
  }
}
