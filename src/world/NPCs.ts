import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import {
  CENTRAL_PARK,
  CRESCENT,
  EXTRA_ARCS,
  EXTRA_STRAIGHTS,
  PONDS,
  RINY_PARK,
  TOWN_SQUARE,
  crescentPoint,
} from './Layout';
import { createSurfaceInfo, type SurfaceInfo, type Track } from './Track';

export type NpcType =
  | 'commuter'
  | 'shopper'
  | 'jogger'
  | 'student'
  | 'tourist'
  | 'worker'
  | 'elder'
  | 'gardener';

export const NPC_TYPES: readonly NpcType[] = [
  'commuter',
  'shopper',
  'jogger',
  'student',
  'tourist',
  'worker',
  'elder',
  'gardener',
];

interface Route {
  points: Array<{ x: number; z: number }>;
  closed: boolean;
  y: number;
  cumulative: number[];
  length: number;
}

interface NpcState {
  typeIndex: number;
  instanceIndex: number;
  route: Route;
  s: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  scale: number;
  x: number;
  z: number;
  y: number;
  yaw: number;
}

interface PartSpec {
  geometry: BufferGeometry;
  color?: number;
}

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

function transformGeometry(
  geometry: BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): BufferGeometry {
  const matrix = new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz));
  matrix.setPosition(x, y, z);
  geometry.applyMatrix4(matrix);
  return geometry;
}

function mergeParts(parts: PartSpec[]): BufferGeometry {
  const converted: BufferGeometry[] = [];
  for (const part of parts) {
    const nonIndexed = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    part.geometry.dispose();
    nonIndexed.deleteAttribute('uv');
    const count = nonIndexed.getAttribute('position').count;
    const color = new Color(part.color ?? 0xffffff);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    nonIndexed.setAttribute('color', new BufferAttribute(colors, 3));
    converted.push(nonIndexed);
  }
  const merged = mergeGeometries(converted, false);
  for (const item of converted) item.dispose();
  if (!merged) throw new Error('Failed to merge NPC geometry');
  merged.computeBoundingSphere();
  return merged;
}

function boxPart(
  parts: PartSpec[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  const g = new BoxGeometry(w, h, d);
  transformGeometry(g, x, y, z, rx, ry, rz);
  parts.push({ geometry: g, color });
}

function cylPart(
  parts: PartSpec[],
  rTop: number,
  rBottom: number,
  h: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  rx = 0,
  ry = 0,
  rz = 0,
  segments = 8,
): void {
  const g = new CylinderGeometry(rTop, rBottom, h, segments);
  transformGeometry(g, x, y, z, rx, ry, rz);
  parts.push({ geometry: g, color });
}

function spherePart(
  parts: PartSpec[],
  radius: number,
  x: number,
  y: number,
  z: number,
  color?: number,
  sx = 1,
  sy = 1,
  sz = 1,
): void {
  const g = new SphereGeometry(radius, 8, 6);
  g.scale(sx, sy, sz);
  transformGeometry(g, x, y, z);
  parts.push({ geometry: g, color });
}

interface NpcGeometryPair {
  outfit: BufferGeometry;
  body: BufferGeometry;
}

const SKIN_TONES = [0xd9a37a, 0xc68e63, 0x8d5a3b, 0xf0c9a4, 0x6e4630] as const;
const HAIR_COLORS = [0x2a1f18, 0x4a3222, 0x6b4a2a, 0x1c1c1e, 0x8a7a66, 0xb8b3ab] as const;

function buildNpcGeometry(type: NpcType, skin: number, hair: number): NpcGeometryPair {
  const outfit: PartSpec[] = [];
  const body: PartSpec[] = [];
  const trousers = 0x2a3442;
  const shoes = 0x23201d;

  // Shared base silhouette in the outfit layer (white vertex colour = random clothes).
  // Legs + torso + arms; each type adjusts proportions and accessories.
  const addLegs = (color?: number, short = false): void => {
    if (short) {
      boxPart(outfit, 0.16, 0.26, 0.18, -0.11, 0.86, 0.055, color, -0.16, 0, 0);
      boxPart(outfit, 0.16, 0.26, 0.18, 0.11, 0.86, -0.055, color, 0.16, 0, 0);
      boxPart(body, 0.13, 0.5, 0.15, -0.11, 0.37, 0.06, skin, -0.16, 0, 0);
      boxPart(body, 0.13, 0.5, 0.15, 0.11, 0.37, -0.06, skin, 0.16, 0, 0);
    } else {
      boxPart(outfit, 0.16, 0.78, 0.19, -0.11, 0.42, 0.05, color, -0.16, 0, 0);
      boxPart(outfit, 0.16, 0.78, 0.19, 0.11, 0.42, -0.05, color, 0.16, 0, 0);
    }
    boxPart(body, 0.15, 0.1, 0.27, -0.11, 0.055, 0.11, shoes);
    boxPart(body, 0.15, 0.1, 0.27, 0.11, 0.055, -0.03, shoes);
  };
  const addArms = (sleeve: boolean, bent = false): void => {
    const swing = bent ? 0 : 0.2;
    if (sleeve) {
      boxPart(outfit, 0.12, 0.56, 0.14, -0.3, 1.1, bent ? 0.05 : 0, undefined, swing, 0, 0.08);
      boxPart(outfit, 0.12, 0.56, 0.14, 0.3, 1.1, bent ? 0.05 : 0, undefined, bent ? 0 : -swing, 0, -0.08);
    } else {
      boxPart(body, 0.1, 0.52, 0.12, -0.3, 1.12, 0, skin, bent ? -0.2 : swing, 0, 0.08);
      boxPart(body, 0.1, 0.52, 0.12, 0.3, 1.12, 0, skin, bent ? -0.2 : -swing, 0, -0.08);
    }
    spherePart(body, 0.06, -0.33, 0.8 + (bent ? 0.06 : 0.02), bent ? 0.18 : -0.03, skin);
    spherePart(body, 0.06, 0.33, 0.8 + (bent ? 0.06 : 0.02), bent ? 0.18 : 0.03, skin);
  };
  const addHead = (): void => {
    cylPart(body, 0.055, 0.06, 0.1, 0, 1.43, 0, skin);
    spherePart(body, 0.13, 0, 1.6, 0, skin, 1, 1.08, 0.96);
    // Simple facial shading.
    spherePart(body, 0.03, -0.05, 1.62, 0.115, 0x2a2520);
    spherePart(body, 0.03, 0.05, 1.62, 0.115, 0x2a2520);
  };
  const addHair = (variant: number): void => {
    if (variant === 0) {
      spherePart(body, 0.135, 0, 1.68, -0.02, hair, 1.04, 0.72, 1.02);
    } else if (variant === 1) {
      spherePart(body, 0.135, 0, 1.67, -0.025, hair, 1.03, 0.7, 1.0);
      spherePart(body, 0.08, 0, 1.6, -0.14, hair);
    } else if (variant === 2) {
      spherePart(body, 0.14, 0, 1.67, -0.01, hair, 1.05, 0.66, 1.02);
      spherePart(body, 0.1, 0, 1.52, -0.13, hair);
    } else {
      spherePart(body, 0.135, 0, 1.68, 0, hair, 1.02, 0.55, 1.04);
    }
  };

  switch (type) {
    case 'commuter': {
      addLegs(trousers);
      boxPart(outfit, 0.44, 0.66, 0.25, 0, 1.14, 0);
      // Suit lapels / shirt / tie fixed in body layer.
      boxPart(body, 0.14, 0.48, 0.04, 0, 1.2, 0.135, 0xf0ece0);
      boxPart(body, 0.055, 0.4, 0.045, 0, 1.18, 0.15, 0x7a1f24);
      boxPart(outfit, 0.1, 0.42, 0.26, -0.25, 1.12, 0);
      boxPart(outfit, 0.1, 0.42, 0.26, 0.25, 1.12, 0);
      addArms(true);
      addHead();
      addHair(0);
      // Briefcase.
      boxPart(body, 0.34, 0.28, 0.1, 0.42, 0.58, 0.03, 0x5a3a22);
      boxPart(body, 0.1, 0.04, 0.04, 0.42, 0.74, 0.03, 0x2f241b);
      break;
    }
    case 'shopper': {
      addLegs(0xffffff);
      boxPart(outfit, 0.46, 0.62, 0.27, 0, 1.12, 0);
      boxPart(outfit, 0.5, 0.34, 0.31, 0, 0.74, 0);
      addArms(true);
      addHead();
      addHair(1);
      // Two shopping bags.
      boxPart(body, 0.3, 0.36, 0.14, -0.42, 0.55, 0.04, 0xd9a441);
      boxPart(body, 0.3, 0.36, 0.14, 0.42, 0.55, 0.04, 0xb8443b);
      boxPart(body, 0.04, 0.16, 0.04, -0.42, 0.78, 0.04, 0x3c2b1d);
      boxPart(body, 0.04, 0.16, 0.04, 0.42, 0.78, 0.04, 0x3c2b1d);
      break;
    }
    case 'jogger': {
      addLegs(0xffffff, true);
      boxPart(outfit, 0.42, 0.56, 0.23, 0, 1.18, 0);
      addArms(true, true);
      addHead();
      addHair(3);
      // Headband + trainers accent.
      cylPart(body, 0.135, 0.135, 0.05, 0, 1.68, 0, 0xd94b3d);
      boxPart(body, 0.15, 0.06, 0.28, -0.11, 0.1, 0.04, 0xf2efe6);
      boxPart(body, 0.15, 0.06, 0.28, 0.11, 0.1, 0.04, 0xf2efe6);
      break;
    }
    case 'student': {
      addLegs(0xffffff);
      boxPart(outfit, 0.42, 0.6, 0.23, 0, 1.14, 0);
      addArms(true);
      addHead();
      addHair(2);
      // Backpack + cap.
      boxPart(body, 0.36, 0.44, 0.18, 0, 1.16, -0.22, 0x2c4f7c);
      boxPart(body, 0.28, 0.16, 0.06, 0, 1.28, -0.34, 0x223c5e);
      boxPart(outfit, 0.3, 0.09, 0.32, 0, 1.76, 0.04);
      boxPart(body, 0.24, 0.03, 0.16, 0, 1.74, 0.17, 0x223c5e);
      break;
    }
    case 'tourist': {
      addLegs(0xffffff, true);
      boxPart(outfit, 0.45, 0.58, 0.25, 0, 1.16, 0);
      addArms(false);
      addHead();
      // Wide sun hat, sunglasses and camera.
      cylPart(body, 0.26, 0.28, 0.035, 0, 1.72, 0, 0xe6d3a3, 0, 0, 0, 10);
      cylPart(body, 0.14, 0.16, 0.15, 0, 1.8, 0, 0xe6d3a3, 0, 0, 0, 10);
      cylPart(body, 0.14, 0.14, 0.035, 0, 1.69, 0, 0xe0b85c, 0, 0, 0, 10);
      boxPart(body, 0.09, 0.045, 0.03, -0.055, 1.63, 0.12, 0x15191c);
      boxPart(body, 0.09, 0.045, 0.03, 0.055, 1.63, 0.12, 0x15191c);
      boxPart(body, 0.36, 0.1, 0.07, 0, 1.02, 0.16, 0x17191c);
      cylPart(body, 0.05, 0.05, 0.08, 0.05, 1.02, 0.2, 0x2e3438, Math.PI / 2, 0, 0, 8);
      break;
    }
    case 'worker': {
      addLegs(0xffffff);
      boxPart(outfit, 0.47, 0.62, 0.25, 0, 1.14, 0);
      addArms(true);
      addHead();
      // Hi-vis stripes (body layer), hard hat, tool belt.
      boxPart(body, 0.48, 0.07, 0.27, 0, 1.13, 0, 0xe8e5da);
      boxPart(body, 0.48, 0.07, 0.27, 0, 0.93, 0, 0xe8e5da);
      cylPart(body, 0.15, 0.16, 0.13, 0, 1.77, 0, 0xf0c33c, 0, 0, 0, 10);
      cylPart(body, 0.21, 0.21, 0.035, 0, 1.71, 0, 0xe6b430, 0, 0, 0, 10);
      boxPart(body, 0.48, 0.1, 0.27, 0, 0.82, 0, 0x5f4630);
      boxPart(body, 0.09, 0.2, 0.1, 0.22, 0.76, 0.05, 0xd9a13c);
      break;
    }
    case 'elder': {
      addLegs(0xffffff);
      boxPart(outfit, 0.45, 0.7, 0.27, 0, 1.12, 0);
      boxPart(outfit, 0.48, 0.4, 0.3, 0, 0.66, 0);
      addArms(true);
      addHead();
      addHair(0);
      // Grey moustache/glasses, scarf and walking stick.
      boxPart(body, 0.25, 0.06, 0.04, 0, 1.53, 0.125, 0xcfc9bd);
      boxPart(body, 0.075, 0.04, 0.03, -0.055, 1.62, 0.125, 0x2a2c2f);
      boxPart(body, 0.075, 0.04, 0.03, 0.055, 1.62, 0.125, 0x2a2c2f);
      boxPart(body, 0.34, 0.12, 0.3, 0, 1.44, 0.02, 0xa6543c);
      cylPart(body, 0.022, 0.026, 1.0, 0.38, 0.52, 0.14, 0x6b4a2f, 0.16, 0, -0.04, 6);
      break;
    }
    case 'gardener': {
      addLegs(0xffffff);
      boxPart(outfit, 0.44, 0.62, 0.25, 0, 1.14, 0);
      addArms(true);
      addHead();
      // Straw hat, apron, gloves, watering can.
      cylPart(body, 0.25, 0.27, 0.035, 0, 1.73, 0, 0xd9c08a, 0, 0, 0, 10);
      cylPart(body, 0.13, 0.15, 0.14, 0, 1.81, 0, 0xd9c08a, 0, 0, 0, 10);
      boxPart(body, 0.36, 0.52, 0.05, 0, 0.88, 0.14, 0x35583f);
      boxPart(body, 0.12, 0.12, 0.14, -0.33, 0.78, 0.04, 0x6b4a2f);
      boxPart(body, 0.12, 0.12, 0.14, 0.33, 0.78, 0.04, 0x6b4a2f);
      boxPart(body, 0.24, 0.25, 0.2, 0.44, 0.5, 0.03, 0x4f7f86);
      cylPart(body, 0.035, 0.045, 0.34, 0.58, 0.56, 0.03, 0x4f7f86, 0, 0, -0.9, 6);
      break;
    }
  }
  return { outfit: mergeParts(outfit), body: mergeParts(body) };
}

/**
 * 8 distinct types of townsfolk strolling the pavements, plazas and parks.
 * Every NPC is drawn with two InstancedMeshes (outfit + body); outfit colours
 * are generated per person from a 360-hue HSL space (hundreds of colours).
 * All NPCs share one static material each, so the whole crowd costs 16 draw
 * calls no matter how many people are on screen.
 */
export class NPCManager {
  readonly group = new Group();
  npcCount = 0;
  readonly uniqueClothingColorCount: number;
  readonly clothingPaletteSize: number = 0;

  private readonly items: NpcState[] = [];
  private readonly outfitMeshes: Array<InstancedMesh | null> = [];
  private readonly bodyMeshes: Array<InstancedMesh | null> = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly outfitMaterial: MeshStandardMaterial;
  private readonly bodyMaterial: MeshStandardMaterial;
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly quaternion = new Quaternion();
  private readonly scaleVec = new Vector3();
  private readonly yAxis = new Vector3(0, 1, 0);
  private readonly routes: Route[] = [];
  private readonly track: Track;
  private readonly surfaceInfo: SurfaceInfo = createSurfaceInfo();

  constructor(track: Track) {
    this.group.name = 'NPCs';
    this.track = track;
    this.outfitMaterial = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0,
    });
    this.bodyMaterial = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0,
    });

    this.collectRoutes(track);
    const rng = createRng(90125);

    // Create 8 people per route (route count ~ 30-40 → around 100 NPCs).
    const counts = new Array<number>(NPC_TYPES.length).fill(0);
    const planned: Array<Omit<NpcState, 'x' | 'z' | 'y' | 'yaw'>> = [];
    for (let r = 0; r < this.routes.length; r++) {
      const peopleHere = 2 + (r % 2);
      for (let p = 0; p < peopleHere; p++) {
        const typeIndex = (r * 3 + p * 5) % NPC_TYPES.length;
        const instanceIndex = counts[typeIndex]!;
        counts[typeIndex]! += 1;
        const route = this.routes[r]!;
        planned.push({
          typeIndex,
          instanceIndex,
          route,
          s: rng() * route.length,
          dir: rng() < 0.5 ? 1 : -1,
          speed: 1.05 + rng() * 0.65,
          phase: rng() * Math.PI * 2,
          scale: 0.92 + rng() * 0.16,
        });
      }
    }

    // Geometry/instanced mesh per type (skin/hair chosen per type sample).
    for (let t = 0; t < NPC_TYPES.length; t++) {
      const type = NPC_TYPES[t]!;
      const pair = buildNpcGeometry(
        type,
        SKIN_TONES[(t * 2 + 1) % SKIN_TONES.length]!,
        HAIR_COLORS[(t * 3 + 2) % HAIR_COLORS.length]!,
      );
      this.geometries.push(pair.outfit, pair.body);
      const count = counts[t]!;
      if (count === 0) {
        this.outfitMeshes.push(null);
        this.bodyMeshes.push(null);
        continue;
      }
      const outfit = new InstancedMesh(pair.outfit, this.outfitMaterial, count);
      const bodyMesh = new InstancedMesh(pair.body, this.bodyMaterial, count);
      outfit.name = `NPC-${type}-outfit`;
      bodyMesh.name = `NPC-${type}-body`;
      outfit.castShadow = true;
      outfit.receiveShadow = true;
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      outfit.frustumCulled = false;
      bodyMesh.frustumCulled = false;
      this.outfitMeshes.push(outfit);
      this.bodyMeshes.push(bodyMesh);
      this.group.add(outfit, bodyMesh);
    }

    // 512-colour clothing palette (hue wheel × varied saturation/lightness).
    const palette: Color[] = [];
    for (let i = 0; i < 512; i++) {
      const hue = (i * 137.508) % 360;
      const sat = 0.36 + 0.5 * (((i * 7) % 11) / 11);
      const light = 0.28 + 0.36 * (((i * 13) % 10) / 10);
      palette.push(new Color().setHSL(hue / 360, sat, light));
    }
    this.clothingPaletteSize = palette.length;
    const paletteColors = new Set<string>();
    for (const plan of planned) {
      const idx = this.items.length;
      const color = palette[Math.floor(rng() * palette.length)]!;
      const mesh = this.outfitMeshes[plan.typeIndex]!;
      mesh.setColorAt(plan.instanceIndex, color);
      paletteColors.add(color.getHexString());
      const state: NpcState = {
        ...plan,
        instanceIndex: plan.instanceIndex,
        x: 0,
        z: 0,
        y: plan.route.y,
        yaw: 0,
      };
      this.items.push(state);
      const pos = this.sampleRoute(plan.route, plan.s, state, !plan.route.closed && plan.dir < 0);
      state.x = pos.x;
      state.z = pos.z;
      state.y = this.heightAt(pos.x, pos.z);
      void idx;
    }
    for (const mesh of this.outfitMeshes) {
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.npcCount = this.items.length;
    this.uniqueClothingColorCount = paletteColors.size;
    for (const item of this.items) this.writeMatrices(item);
    for (const mesh of this.outfitMeshes) if (mesh) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of this.bodyMeshes) if (mesh) mesh.instanceMatrix.needsUpdate = true;
  }

  fixedUpdate(dt: number): void {
    for (const npc of this.items) {
      const route = npc.route;
      if (route.closed) {
        npc.s = (npc.s + npc.speed * dt) % route.length;
        if (npc.s < 0) npc.s += route.length;
      } else {
        npc.s += npc.speed * npc.dir * dt;
        if (npc.s > route.length) {
          npc.s = route.length;
          npc.dir = -1;
        } else if (npc.s < 0) {
          npc.s = 0;
          npc.dir = 1;
        }
      }
      npc.phase += dt * (3.2 + npc.speed * 1.4);
      this.sampleRoute(route, npc.s, npc, !route.closed && npc.dir < 0);
      npc.y = this.heightAt(npc.x, npc.z);
      this.writeMatrices(npc);
    }
    for (const mesh of this.outfitMeshes) if (mesh) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of this.bodyMeshes) if (mesh) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.length = 0;
    this.outfitMaterial.dispose();
    this.bodyMaterial.dispose();
    for (const mesh of this.outfitMeshes) mesh?.dispose();
    for (const mesh of this.bodyMeshes) mesh?.dispose();
    this.outfitMeshes.length = 0;
    this.bodyMeshes.length = 0;
    this.items.length = 0;
    this.routes.length = 0;
    this.group.removeFromParent();
    this.group.clear();
  }

  private heightAt(x: number, z: number): number {
    this.track.surfaceInfoAt(x, z, this.surfaceInfo);
    if (this.surfaceInfo.surface === 'grass') {
      // Park paths sit a few centimetres above the lawn.
      return this.surfaceInfo.height + 0.04;
    }
    return this.surfaceInfo.height;
  }

  private writeMatrices(npc: NpcState): void {
    const outfit = this.outfitMeshes[npc.typeIndex];
    const body = this.bodyMeshes[npc.typeIndex];
    if (!outfit || !body) return;
    const bob = Math.abs(Math.sin(npc.phase)) * 0.035;
    const sway = Math.sin(npc.phase * 0.5) * 0.035;
    this.position.set(npc.x, npc.y + bob, npc.z);
    this.quaternion.setFromAxisAngle(this.yAxis, npc.yaw + sway);
    this.scaleVec.set(npc.scale, npc.scale, npc.scale);
    this.matrix.compose(this.position, this.quaternion, this.scaleVec);
    outfit.setMatrixAt(npc.instanceIndex, this.matrix);
    body.setMatrixAt(npc.instanceIndex, this.matrix);
  }

  private sampleRoute(
    route: Route,
    s: number,
    out?: { x: number; z: number; yaw: number },
    reverse = false,
  ): { x: number; z: number } {
    const clamped = Math.max(0, Math.min(route.length - 1e-4, s));
    let index = 0;
    while (index < route.cumulative.length - 2 && route.cumulative[index + 1]! <= clamped) {
      index += 1;
    }
    const a = route.points[index]!;
    const b = route.points[(index + 1) % route.points.length]!;
    const segStart = route.cumulative[index]!;
    const segEnd =
      index + 1 < route.cumulative.length ? route.cumulative[index + 1]! : route.length;
    const segLen = Math.max(1e-5, segEnd - segStart);
    const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (out) {
      const dirX = b.x - a.x;
      const dirZ = b.z - a.z;
      out.yaw = reverse ? Math.atan2(-dirX, -dirZ) : Math.atan2(dirX, dirZ);
    }
    return { x, z };
  }

  private collectRoutes(track: Track): void {
    const addRoute = (points: Array<{ x: number; z: number }>, closed: boolean, y: number): void => {
      if (points.length < 2) return;
      const cumulative: number[] = [0];
      let total = 0;
      const segments = closed ? points.length : points.length - 1;
      for (let i = 0; i < segments; i++) {
        const a = points[i]!;
        const b = points[(i + 1) % points.length]!;
        total += Math.hypot(b.x - a.x, b.z - a.z);
        cumulative.push(total);
      }
      if (total < 8) return;
      this.routes.push({ points, closed, y, cumulative, length: total });
    };
    const line = (ax: number, az: number, bx: number, bz: number): Array<{ x: number; z: number }> => [
      { x: ax, z: az },
      { x: bx, z: bz },
    ];
    const sw = track.sidewalkY;
    const { halfWidth, kerbWidth, sidewalkWidth } = CONFIG.track;

    // Grid streets: sidewalk centre both sides.
    const lateral = halfWidth + kerbWidth + sidewalkWidth * 0.5;
    for (const edge of track.edges) {
      for (const side of [-1, 1] as const) {
        const off = side * lateral;
        addRoute(
          line(
            edge.ax + edge.rightX * off + edge.dirX * 10,
            edge.az + edge.rightZ * off + edge.dirZ * 10,
            edge.bx + edge.rightX * off - edge.dirX * 10,
            edge.bz + edge.rightZ * off - edge.dirZ * 10,
          ),
          false,
          sw,
        );
      }
    }
    // Crescent pavements.
    for (const side of [-1, 1] as const) {
      const offset = side * (CRESCENT.halfWidth + CRESCENT.kerbWidth + CRESCENT.sidewalkWidth * 0.5);
      const pts: Array<{ x: number; z: number }> = [];
      for (let i = 0; i <= 14; i++) {
        const a = 0.3 + ((Math.PI - 0.6) * i) / 14;
        pts.push(crescentPoint(a, offset));
      }
      addRoute(pts, false, sw);
    }
    // Town square perimeter walks.
    addRoute(
      [
        { x: -15.2, z: 11.5 },
        { x: 15.2, z: 11.5 },
        { x: 15.2, z: 36.5 },
        { x: -15.2, z: 36.5 },
      ],
      true,
      sw,
    );
    addRoute(
      [
        { x: -5.5, z: 41 },
        { x: 5.5, z: 41 },
        { x: 5.5, z: 47.5 },
        { x: -5.5, z: 47.5 },
      ],
      true,
      sw,
    );
    // Inner plaza loop and cross walk around the fountain.
    addRoute(
      [
        { x: -10, z: 14.5 },
        { x: 10, z: 14.5 },
        { x: 10, z: 34 },
        { x: -10, z: 34 },
      ],
      true,
      sw,
    );
    addRoute(line(-12, 30.5, 12, 30.5), false, sw);
    addRoute(line(-12, 12.2, 12, 12.2), false, sw);
    // Central park promenade around the Town Hall.
    addRoute(
      [
        { x: -16.5, z: -5.5 },
        { x: -16.5, z: -36 },
        { x: 16.5, z: -36 },
        { x: 16.5, z: -5.5 },
      ],
      true,
      sw,
    );
    // Avenues & drives.
    for (const def of EXTRA_STRAIGHTS) {
      const dx = def.bx - def.ax;
      const dz = def.bz - def.az;
      const len = Math.hypot(dx, dz);
      const dirX = dx / len;
      const dirZ = dz / len;
      const rightX = -dirZ;
      const rightZ = dirX;
      const off = def.halfWidth + def.kerbWidth + def.sidewalkWidth * 0.5;
      for (const side of [-1, 1] as const) {
        addRoute(
          line(
            def.ax + dirX * 8 + rightX * side * off,
            def.az + dirZ * 8 + rightZ * side * off,
            def.ax + dirX * (len - 8) + rightX * side * off,
            def.az + dirZ * (len - 8) + rightZ * side * off,
          ),
          false,
          sw,
        );
      }
    }
    const parkY = track.groundY + 0.04;
    // Ring & parkway boulevard sidewalks (loops split into arcs for variety).
    for (const arcDef of EXTRA_ARCS) {
      const ringOff = arcDef.halfWidth + arcDef.kerbWidth + arcDef.sidewalkWidth * 0.5;
      const arcs = arcDef.radius > 300 ? 6 : 4;
      const stepCount = arcDef.radius > 300 ? 14 : 10;
      for (const side of [-1, 1] as const) {
        for (let q = 0; q < arcs; q++) {
          const pts: Array<{ x: number; z: number }> = [];
          const start = (q / arcs) * Math.PI * 2 + 0.12;
          const end = ((q + 1) / arcs) * Math.PI * 2 - 0.12;
          for (let i = 0; i <= stepCount; i++) {
            const a = start + ((end - start) * i) / stepCount;
            const r = arcDef.radius + side * ringOff;
            pts.push({ x: arcDef.cx + Math.cos(a) * r, z: arcDef.cz + Math.sin(a) * r });
          }
          addRoute(pts, false, sw);
        }
      }
    }
    // Walking loops around the outer ponds.
    for (const pond of PONDS) {
      const pts: Array<{ x: number; z: number }> = [];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const r = pond.r + 5.2;
        pts.push({ x: pond.x + Math.cos(a) * r, z: pond.z + Math.sin(a) * r });
      }
      addRoute(pts, true, parkY);
      addRoute(line(pond.x - pond.r - 8, pond.z + pond.r + 8, pond.x + pond.r + 8, pond.z + pond.r + 8), false, sw);
    }
    // Riny Park paths & central green.
    addRoute(
      [
        { x: RINY_PARK.minX + 2, z: RINY_PARK.centroidZ },
        { x: RINY_PARK.maxX - 4, z: RINY_PARK.centroidZ },
      ],
      false,
      parkY,
    );
    addRoute(
      [
        { x: 34, z: RINY_PARK.minZ + 4 },
        { x: 34, z: RINY_PARK.maxZ - 4 },
      ],
      false,
      parkY,
    );
    addRoute(
      [
        { x: RINY_PARK.minX + 4, z: RINY_PARK.pondZ - 12 },
        { x: RINY_PARK.pondX - 12, z: RINY_PARK.pondZ - 12 },
        { x: RINY_PARK.pondX - 12, z: RINY_PARK.pondZ + 12 },
        { x: RINY_PARK.minX + 4, z: RINY_PARK.pondZ + 12 },
      ],
      false,
      parkY,
    );
    // Landmark forecourts.
    addRoute(line(112, 21, 140, 21), false, sw);
    addRoute(line(-132, 21, -104, 21), false, sw);
    addRoute(line(-36, -136, -36, -152), false, sw);
    addRoute(line(26, -108, 26, -117), false, sw);
    void CENTRAL_PARK;
    void TOWN_SQUARE;
    void createSurfaceInfo;
  }
}
