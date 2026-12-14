import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Side,
} from 'three';
import { CONFIG } from '../config.ts';
import { clamp } from '../utils/MathUtils.ts';
import type { Terrain } from './Terrain.ts';

/**
 * Riny Land's grid streets in clockwise order. Every street is horizontal or
 * vertical (London-style grid), with the main avenue starting at START_LINE.
 */
export const STREET_CORNERS: readonly (readonly [number, number])[] = [
  [70, 55],
  [70, 25],
  [35, 25],
  [35, -25],
  [80, -25],
  [80, -70],
  [-80, -70],
  [-80, -25],
  [-35, -25],
  [-35, 25],
  [-70, 25],
  [-70, 55],
];

export const START_LINE = { x: 0, z: 55 } as const;

export type SurfaceKind = 'road' | 'pavement' | 'grass';

export interface SurfaceInfo {
  surface: SurfaceKind;
  /** Height of the driving surface at this point. */
  height: number;
}

export function createSurfaceInfo(): SurfaceInfo {
  return { surface: 'road', height: 0 };
}

export interface TrackPoint {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  rightX: number;
  rightZ: number;
  /** Signed metres from the nearest street centerline along the right vector. */
  lateral: number;
  /** Normalised [0, 1) position around the street grid. */
  progress: number;
  distance: number;
}

export function createTrackPoint(): TrackPoint {
  return {
    x: 0,
    z: 0,
    tangentX: 0,
    tangentZ: 1,
    rightX: -1,
    rightZ: 0,
    lateral: 0,
    progress: 0,
    distance: 0,
  };
}

export interface TrackFrame {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  yaw: number;
}

export function createTrackFrame(): TrackFrame {
  return { x: 0, z: 0, tangentX: 0, tangentZ: 1, yaw: 0 };
}

/** One physical street between two grid corners (rows, lamps and parked cars use these). */
export interface StreetEdge {
  index: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  length: number;
  yaw: number;
}

interface TrackSegment {
  ax: number;
  az: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  length: number;
  cumulative: number;
}

const COLOR_ASPHALT_EDGE = new Color(0x44474b);
const COLOR_ASPHALT_MID = new Color(0x4c4f53);
const COLOR_ASPHALT_CENTER = new Color(0x525559);
const COLOR_KERB = new Color(0xd0cabe);
const COLOR_SIDEWALK = new Color(0xb9b3a7);
const COLOR_YELLOW = new Color(0xd8b23e);
const COLOR_ROAD_WHITE = new Color(0xe9e6dc);
const COLOR_MANHOLE = new Color(0x2f3236);

function hash01(value: number): number {
  const s = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function makeTexture(draw: (ctx: CanvasRenderingContext2D) => void, repeat = true): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  }
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createTarmacTexture(): CanvasTexture | null {
  return makeTexture((ctx) => {
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(0, 0, 128, 128);
    let seed = 918273;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1400; i++) {
      const shade = Math.round(150 + random() * 100);
      ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${0.18 + random() * 0.22})`;
      const size = random() < 0.85 ? 1 : 2;
      ctx.fillRect(Math.floor(random() * 128), Math.floor(random() * 128), size, size);
    }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = `rgba(90, 90, 90, ${0.05 + random() * 0.06})`;
      ctx.fillRect(0, Math.floor(random() * 128), 128, 1 + Math.floor(random() * 2));
    }
  });
}

/** York-stone style paving slab pattern for pavements. */
function createPavingTexture(): CanvasTexture | null {
  return makeTexture((ctx) => {
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, 128, 128);
    let seed = 4451;
    const random = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 4294967296;
    };
    // Two rows of offset slabs with subtle per-slab tone variation.
    const slabH = 32;
    const slabW = 64;
    for (let row = 0; row < 4; row++) {
      const offset = row % 2 === 0 ? 0 : slabW / 2;
      for (let col = -1; col < 3; col++) {
        const shade = Math.round(226 + random() * 22);
        ctx.fillStyle = `rgb(${shade}, ${shade - 3}, ${shade - 8})`;
        ctx.fillRect(offset + col * slabW + 1, row * slabH + 1, slabW - 2, slabH - 2);
      }
    }
    ctx.strokeStyle = 'rgba(140, 134, 124, 0.55)';
    ctx.lineWidth = 2;
    for (let row = 0; row <= 4; row++) {
      ctx.beginPath();
      ctx.moveTo(0, row * slabH);
      ctx.lineTo(128, row * slabH);
      ctx.stroke();
    }
    for (let row = 0; row < 4; row++) {
      const offset = row % 2 === 0 ? 0 : slabW / 2;
      for (let col = -1; col < 3; col++) {
        const x = offset + col * slabW;
        ctx.beginPath();
        ctx.moveTo(x, row * slabH);
        ctx.lineTo(x, (row + 1) * slabH);
        ctx.stroke();
      }
    }
  });
}

/**
 * Orthogonal 12-street grid with detailed asphalt, slab-patterned pavements,
 * double yellow lines, zebra crossings, centre dashes and manhole covers.
 * The car is free to leave the asphalt: this class only supplies the street
 * surface queries used for ride height, off-road drag and the minimap-free HUD.
 */
export class Track {
  readonly group = new Group();
  readonly halfWidth = CONFIG.track.halfWidth;
  readonly totalLength: number;
  readonly groundY: number;
  readonly roadY: number;
  readonly sidewalkY: number;
  readonly edges: StreetEdge[] = [];

  private readonly segments: TrackSegment[] = [];
  private readonly surfacePoint = createTrackPoint();
  private tarmacTexture: CanvasTexture | null = null;
  private pavingTexture: CanvasTexture | null = null;

  constructor(terrain: Terrain) {
    this.group.name = 'Track';
    this.groundY = terrain.getHeightAt(0, 0);
    this.roadY = this.groundY + CONFIG.track.roadLift;
    this.sidewalkY = this.groundY + CONFIG.track.sidewalkLift;

    this.buildEdges();
    this.buildSegments();

    let total = 0;
    for (const segment of this.segments) {
      segment.cumulative = total;
      total += segment.length;
    }
    this.totalLength = total;

    this.buildSurfaceMeshes();
  }

  /** Sub-centimetre per-street pavement lift avoids z-fighting at shared corners. */
  sidewalkYForEdge(edgeIndex: number): number {
    return this.sidewalkY + (edgeIndex % 5) * 0.0016;
  }

  frameAt(progress: number, lateral: number, out: TrackFrame): void {
    const u = ((progress % 1) + 1) % 1;
    const distance = u * this.totalLength;
    let segment = this.segments[this.segments.length - 1]!;
    for (const candidate of this.segments) {
      if (distance < candidate.cumulative + candidate.length) {
        segment = candidate;
        break;
      }
    }
    const local = clamp(distance - segment.cumulative, 0, segment.length);
    out.x = segment.ax + segment.dirX * local + segment.rightX * lateral;
    out.z = segment.az + segment.dirZ * local + segment.rightZ * lateral;
    out.tangentX = segment.dirX;
    out.tangentZ = segment.dirZ;
    out.yaw = Math.atan2(segment.dirX, segment.dirZ);
  }

  closestPoint(x: number, z: number, out: TrackPoint): void {
    let bestDistanceSq = Infinity;
    let best: TrackSegment = this.segments[0]!;
    let bestT = 0;
    let bestX = 0;
    let bestZ = 0;

    for (const segment of this.segments) {
      const bx = segment.ax + segment.dirX * segment.length;
      const bz = segment.az + segment.dirZ * segment.length;
      const dx = bx - segment.ax;
      const dz = bz - segment.az;
      const t = clamp(
        ((x - segment.ax) * dx + (z - segment.az) * dz) / (segment.length * segment.length),
        0,
        1,
      );
      const px = segment.ax + dx * t;
      const pz = segment.az + dz * t;
      const ox = x - px;
      const oz = z - pz;
      const distanceSq = ox * ox + oz * oz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        best = segment;
        bestT = t;
        bestX = px;
        bestZ = pz;
      }
    }

    let progress = (best.cumulative + bestT * best.length) / this.totalLength;
    if (progress >= 1) progress -= 1;
    if (progress < 0) progress += 1;

    out.x = bestX;
    out.z = bestZ;
    out.tangentX = best.dirX;
    out.tangentZ = best.dirZ;
    out.rightX = best.rightX;
    out.rightZ = best.rightZ;
    out.lateral = (x - bestX) * best.rightX + (z - bestZ) * best.rightZ;
    out.progress = progress;
    out.distance = Math.sqrt(bestDistanceSq);
  }

  distanceToCenterline(x: number, z: number): number {
    this.closestPoint(x, z, this.surfacePoint);
    return this.surfacePoint.distance;
  }

  /** Road, pavement or grass at a world point plus the corresponding ride height. */
  surfaceInfoAt(x: number, z: number, out: SurfaceInfo): void {
    this.closestPoint(x, z, this.surfacePoint);
    const corridorHalf =
      CONFIG.track.halfWidth + CONFIG.track.kerbWidth + CONFIG.track.sidewalkWidth;
    if (this.surfacePoint.distance <= CONFIG.track.halfWidth) {
      out.surface = 'road';
      out.height = this.roadY;
    } else if (this.surfacePoint.distance <= corridorHalf) {
      out.surface = 'pavement';
      out.height = this.sidewalkY;
    } else {
      out.surface = 'grass';
      out.height = this.groundY;
    }
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) {
          for (const item of material) item.dispose();
        } else {
          const map = (material as MeshStandardMaterial).map;
          material.dispose();
          map?.dispose();
        }
      }
    });
    this.tarmacTexture?.dispose();
    this.pavingTexture?.dispose();
    this.tarmacTexture = null;
    this.pavingTexture = null;
    this.group.removeFromParent();
    this.group.clear();
  }

  private buildEdges(): void {
    const count = STREET_CORNERS.length;
    for (let i = 0; i < count; i++) {
      const [ax, az] = STREET_CORNERS[i]!;
      const [bx, bz] = STREET_CORNERS[(i + 1) % count]!;
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz);
      const dirX = dx / length;
      const dirZ = dz / length;
      this.edges.push({
        index: i,
        ax,
        az,
        bx,
        bz,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        length,
        yaw: Math.atan2(dirX, dirZ),
      });
    }
  }

  private buildSegments(): void {
    const vertices: Array<readonly [number, number]> = [
      [START_LINE.x, START_LINE.z],
      ...STREET_CORNERS,
    ];
    for (let i = 0; i < vertices.length; i++) {
      const [ax, az] = vertices[i]!;
      const [bx, bz] = vertices[(i + 1) % vertices.length]!;
      const dx = bx - ax;
      const dz = bz - az;
      const length = Math.hypot(dx, dz);
      const dirX = dx / length;
      const dirZ = dz / length;
      this.segments.push({
        ax,
        az,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        length,
        cumulative: 0,
      });
    }
  }

  private buildSurfaceMeshes(): void {
    const hw = this.halfWidth;
    const kerb = CONFIG.track.kerbWidth;
    const sidewalk = CONFIG.track.sidewalkWidth;
    const sidewalkWidth = kerb + sidewalk;
    const edgeLift = (edgeIndex: number): number => (edgeIndex % 5) * 0.0016;
    const lift = CONFIG.track.markingLift;

    this.tarmacTexture = createTarmacTexture();
    this.pavingTexture = createPavingTexture();

    const roadPositions: number[] = [];
    const roadColors: number[] = [];
    const roadUvs: number[] = [];
    const pavementPositions: number[] = [];
    const pavementColors: number[] = [];
    const pavementUvs: number[] = [];
    const riserPositions: number[] = [];
    const markingPositions: number[] = [];
    const markingColors: number[] = [];

    const pushQuad = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      ax: number, az: number,
      bx: number, bz: number,
      cx: number, cz: number,
      dx: number, dz: number,
      y: number,
      color: Color,
      uvScale: number,
    ): void => {
      // a/b are left/right at the start of the strip, c/d are left/right at the end.
      positions.push(
        ax, y, az, bx, y, bz, cx, y, cz,
        bx, y, bz, dx, y, dz, cx, y, cz,
      );
      if (colors) {
        colors.push(
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
        );
      }
      if (uvs) {
        for (const [x, z] of [
          [ax, az], [bx, bz], [cx, cz],
          [bx, bz], [dx, dz], [cx, cz],
        ]) {
          uvs.push(x / uvScale, z / uvScale);
        }
      }
    };

    const offsetPoint = (
      edge: StreetEdge,
      along: number,
      lateral: number,
    ): [number, number] => [
      edge.ax + edge.dirX * along + edge.rightX * lateral,
      edge.az + edge.dirZ * along + edge.rightZ * lateral,
    ];

    const addStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      uvScale: number,
      edge: StreetEdge,
      from: number,
      to: number,
      lateralA: number,
      lateralB: number,
      y: number,
      color: Color,
      seed: number,
      variance: number,
    ): void => {
      const [ax, az] = offsetPoint(edge, from, lateralA);
      const [bx, bz] = offsetPoint(edge, from, lateralB);
      const [cx, cz] = offsetPoint(edge, to, lateralA);
      const [dx, dz] = offsetPoint(edge, to, lateralB);
      const tint = 1 + variance * (hash01(seed * 37.7 + edge.index * 11.3) * 2 - 1);
      pushQuad(
        positions, colors, uvs,
        ax, az, bx, bz, cx, cz, dx, dz,
        y, color.clone().multiplyScalar(tint), uvScale,
      );
    };

    // ---- Asphalt strips + square junction pads -----------------------------
    const roadBands: readonly (readonly [number, Color])[] = [
      [-1, COLOR_ASPHALT_EDGE],
      [-0.45, COLOR_ASPHALT_MID],
      [0, COLOR_ASPHALT_CENTER],
      [0.45, COLOR_ASPHALT_MID],
      [1, COLOR_ASPHALT_EDGE],
    ];
    for (const edge of this.edges) {
      for (let band = 0; band < roadBands.length - 1; band++) {
        addStrip(
          roadPositions, roadColors, roadUvs, 3.2,
          edge, hw, edge.length - hw,
          roadBands[band]![0] * hw, roadBands[band + 1]![0] * hw,
          this.roadY, roadBands[band]![1], band + 1, 0.025,
        );
      }
    }
    // Junction pads at all 12 corners and at the mid-street start-line joint.
    // Vertex order: west-south, east-south, west-north, east-north → +Y normal.
    const joints: Array<readonly [number, number]> = [
      [START_LINE.x, START_LINE.z],
      ...STREET_CORNERS,
    ];
    for (let j = 0; j < joints.length; j++) {
      const [vx, vz] = joints[j]!;
      const tint = 1 + 0.018 * (hash01(j * 19.7) * 2 - 1);
      const color = COLOR_ASPHALT_CENTER.clone().multiplyScalar(tint);
      pushQuad(
        roadPositions, roadColors, roadUvs,
        vx - hw, vz + hw, vx + hw, vz + hw,
        vx - hw, vz - hw, vx + hw, vz - hw,
        this.roadY, color, 3.2,
      );
    }

    const roadGeometry = new BufferGeometry();
    roadGeometry.setAttribute('position', new BufferAttribute(new Float32Array(roadPositions), 3));
    roadGeometry.setAttribute('color', new BufferAttribute(new Float32Array(roadColors), 3));
    roadGeometry.setAttribute('uv', new BufferAttribute(new Float32Array(roadUvs), 2));
    roadGeometry.computeVertexNormals();
    const roadMaterial = new MeshStandardMaterial({
      vertexColors: true,
      map: this.tarmacTexture,
      roughness: 0.95,
      metalness: 0,
      flatShading: true,
    });
    const road = new Mesh(roadGeometry, roadMaterial);
    road.name = 'GridAsphalt';
    road.receiveShadow = true;
    road.matrixAutoUpdate = false;
    this.group.add(road);

    // ---- Kerbs and paving-slab pavements on both sides of every street ------
    for (const edge of this.edges) {
      const liftY = edgeLift(edge.index);
      for (const side of [-1, 1]) {
        const kerbA = Math.min(side * hw, side * (hw + kerb));
        const kerbB = Math.max(side * hw, side * (hw + kerb));
        addStrip(
          pavementPositions, pavementColors, pavementUvs, 2.2,
          edge, 0, edge.length, kerbA, kerbB,
          this.sidewalkY + liftY, COLOR_KERB, edge.index * 2 + (side > 0 ? 1 : 0), 0.016,
        );
        const walkA = Math.min(side * (hw + kerb), side * (hw + sidewalkWidth));
        const walkB = Math.max(side * (hw + kerb), side * (hw + sidewalkWidth));
        addStrip(
          pavementPositions, pavementColors, pavementUvs, 2.2,
          edge, 0, edge.length, walkA, walkB,
          this.sidewalkY + liftY, COLOR_SIDEWALK, edge.index * 2 + (side > 0 ? 2 : 3), 0.025,
        );
      }
    }

    // ---- Kerb risers -------------------------------------------------------
    const pushRiser = (x1: number, z1: number, x2: number, z2: number, top: number): void => {
      riserPositions.push(
        x1, this.roadY, z1, x2, this.roadY, z2, x1, top, z1,
        x2, this.roadY, z2, x2, top, z2, x1, top, z1,
      );
    };
    for (const edge of this.edges) {
      const top = this.sidewalkY + edgeLift(edge.index);
      for (const side of [-1, 1]) {
        const [x1, z1] = offsetPoint(edge, hw, side * hw);
        const [x2, z2] = offsetPoint(edge, edge.length - hw, side * hw);
        pushRiser(x1, z1, x2, z2, top);
      }
    }
    for (const [vx, vz] of joints) {
      pushRiser(vx - hw, vz - hw, vx + hw, vz - hw, this.sidewalkY);
      pushRiser(vx + hw, vz - hw, vx + hw, vz + hw, this.sidewalkY);
      pushRiser(vx + hw, vz + hw, vx - hw, vz + hw, this.sidewalkY);
      pushRiser(vx - hw, vz + hw, vx - hw, vz - hw, this.sidewalkY);
    }

    // ---- Road markings: double yellow lines, centre dashes, zebra crossings, manholes
    const lineWidth = 0.075;
    const lineCenters = [hw - 0.48, hw - 0.63];
    for (const edge of this.edges) {
      for (const center of lineCenters) {
        for (const side of [-1, 1]) {
          const a = side * center - lineWidth / 2;
          const b = side * center + lineWidth / 2;
          addStrip(
            markingPositions, markingColors, null, 1,
            edge, hw + 0.55, edge.length - hw - 0.55,
            Math.min(a, b), Math.max(a, b),
            this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.035,
          );
        }
      }
    }

    // Broken white centre line on the two long avenues and the central cross streets.
    for (const edge of this.edges) {
      if (edge.length < 50) continue;
      const from = hw + 6;
      const to = edge.length - hw - 6;
      for (let u = from; u + 3 <= to; u += 8) {
        addStrip(
          markingPositions, markingColors, null, 1,
          edge, u, u + 3, -0.065, 0.065,
          this.roadY + lift + 0.001, COLOR_ROAD_WHITE, edge.index + 31, 0.03,
        );
      }
    }

    // Zebra crossings just before each junction at the end of every street, plus a stop bar.
    const crossingLength = 2.6;
    const barWidth = 0.46;
    const barGap = 0.5;
    const crossingLatMax = hw - 0.5;
    for (const edge of this.edges) {
      const crossingEnd = edge.length - hw - 1.0;
      const crossingStart = crossingEnd - crossingLength;
      if (crossingStart < hw + 1.5) continue;
      const usable = crossingLatMax * 2;
      const bars = Math.floor(usable / (barWidth + barGap));
      const totalBars = bars * barWidth + (bars - 1) * barGap;
      let lat = -totalBars / 2;
      for (let i = 0; i < bars; i++) {
        addStrip(
          markingPositions, markingColors, null, 1,
          edge, crossingStart, crossingEnd, lat, lat + barWidth,
          this.roadY + lift + 0.003, COLOR_ROAD_WHITE, edge.index * 17 + i, 0.025,
        );
        lat += barWidth + barGap;
      }
      addStrip(
        markingPositions, markingColors, null, 1,
        edge, crossingStart - 0.75, crossingStart - 0.5, -hw + 0.45, 0.3,
        this.roadY + lift + 0.002, COLOR_ROAD_WHITE, edge.index + 71, 0.02,
      );
    }

    // Circular cast-iron manhole covers (triangle fans, counter-clockwise from above).
    const pushDisc = (
      cx: number, cz: number, radius: number, segments: number, y: number, color: Color,
    ): void => {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * radius;
        const z0 = cz + Math.sin(a0) * radius;
        const x1 = cx + Math.cos(a1) * radius;
        const z1 = cz + Math.sin(a1) * radius;
        // (next, centre, current) has +Y winding.
        markingPositions.push(x1, y, z1, cx, y, cz, x0, y, z0);
        for (let v = 0; v < 3; v++) markingColors.push(color.r, color.g, color.b);
      }
    };
    let manholeIndex = 0;
    for (const edge of this.edges) {
      const spots: ReadonlyArray<readonly [number, number]> =
        edge.length >= 60
          ? [[0.28, -1.9], [0.55, 1.75], [0.78, -1.4]]
          : edge.length >= 45
            ? [[0.34, 1.8], [0.66, -1.7]]
            : [[0.4, 1.4]];
      for (const [fraction, lateral] of spots) {
        const along = hw + 1.5 + fraction * (edge.length - 2 * hw - 3);
        if (along > edge.length - hw - 6.5) continue;
        const [x, z] = offsetPoint(edge, along, lateral);
        const tint = 1 + 0.08 * (hash01(manholeIndex * 13.3) * 2 - 1);
        pushDisc(x, z, 0.36, 8, this.roadY + lift + 0.0015, COLOR_MANHOLE.clone().multiplyScalar(tint));
        // Concentric inner ring detail.
        pushDisc(x, z, 0.17, 8, this.roadY + lift + 0.0025, COLOR_MANHOLE.clone().multiplyScalar(tint * 1.22));
        manholeIndex++;
      }
    }

    const makeMesh = (
      name: string,
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      map: CanvasTexture | null,
      options: {
        vertexColors: boolean;
        color?: number;
        side?: Side;
        receiveShadow?: boolean;
        roughness?: number;
      },
    ): Mesh => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
      if (colors) geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
      if (uvs) geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
      geometry.computeVertexNormals();
      const material = new MeshStandardMaterial({
        vertexColors: options.vertexColors,
        color: options.vertexColors ? 0xffffff : (options.color ?? 0xffffff),
        map,
        roughness: options.roughness ?? 0.92,
        metalness: 0,
        flatShading: true,
        side: options.side ?? FrontSide,
      });
      const mesh = new Mesh(geometry, material);
      mesh.name = name;
      mesh.receiveShadow = options.receiveShadow ?? true;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return mesh;
    };

    makeMesh('Pavements', pavementPositions, pavementColors, pavementUvs, this.pavingTexture, {
      vertexColors: true,
      roughness: 0.94,
    });

    const risers = makeMesh('KerbFaces', riserPositions, null, null, null, {
      vertexColors: false,
      color: COLOR_KERB.getHex(),
      side: DoubleSide,
      roughness: 0.95,
      receiveShadow: false,
    });
    risers.castShadow = false;

    const markings = makeMesh('RoadMarkings', markingPositions, markingColors, null, null, {
      vertexColors: true,
      roughness: 0.82,
      receiveShadow: false,
    });
    markings.castShadow = false;
    markings.renderOrder = 1;
  }
}
