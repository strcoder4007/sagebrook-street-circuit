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
import {
  BRIDGES,
  CRESCENT,
  CRESCENT_CORRIDOR_HALF,
  CRESCENT_MOUTHS,
  CRESCENT_PAVE_TRIM,
  EXTRA_ARCS,
  EXTRA_STRAIGHTS,
  NORTH_PAVEMENT_CUTS,
  PAVED_PLAZAS,
  SOUTH_PAVEMENT_CUTS,
  TOWN_SQUARE,
  bridgeDeckHalf,
  bridgeElevation,
  createCrescentDistance,
  crescentDistanceAt,
  distanceToArc,
  distanceToSegment,
  inTownSquare,
  type CrescentDistance,
} from './Layout.ts';
import type { Terrain } from './Terrain.ts';

/**
 * Riny Land's traditional town grid in clockwise order. Every street is
 * horizontal or vertical; the curved Crescent boulevard and the paved Town
 * Square are generated alongside it by the same surface system.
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

interface Interval {
  from: number;
  to: number;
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
 * Riny Land road network:
 * - an orthogonal 12-street town grid with correctly trimmed pavements and
 *   corner aprons at every junction (no pavement overflowing onto junctions),
 * - the curved southern Crescent boulevard (sweeping semicircle road with
 *   pavements, kerbs, double yellow lines and centre dashes),
 * - the Town Square and its entrance promenade (paved pedestrian surface).
 * The car is free to leave the asphalt: this class only supplies the surface
 * queries used for ride height, off-road drag and the HUD surface counter.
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
  private readonly crescentPointData: CrescentDistance = createCrescentDistance();
  private readonly terrain: Terrain;
  private tarmacTexture: CanvasTexture | null = null;
  private pavingTexture: CanvasTexture | null = null;

  constructor(terrain: Terrain) {
    this.group.name = 'Track';
    this.terrain = terrain;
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

  /** Distance from a point to the curved Crescent road centerline. */
  distanceToCrescent(x: number, z: number): number {
    crescentDistanceAt(x, z, this.crescentPointData);
    return this.crescentPointData.distance;
  }

  /**
   * Signed clearance from the nearest paved surface (road, pavement, plaza).
   * Positive = off paving, negative = inside paving. Trees/props use this.
   */
  pavedClearance(x: number, z: number): number {
    this.closestPoint(x, z, this.surfacePoint);
    const gridHalf =
      CONFIG.track.halfWidth + CONFIG.track.kerbWidth + CONFIG.track.sidewalkWidth;
    let clearance = this.surfacePoint.distance - gridHalf;
    const crescentClear = this.distanceToCrescent(x, z) - CRESCENT_CORRIDOR_HALF;
    if (crescentClear < clearance) clearance = crescentClear;
    // Town square rectangle (with the entrance strip) is paved too.
    const inMainSquare =
      x >= TOWN_SQUARE.minX &&
      x <= TOWN_SQUARE.maxX &&
      z >= TOWN_SQUARE.minZ &&
      z <= TOWN_SQUARE.maxZ;
    const inEntrance =
      Math.abs(x) <= TOWN_SQUARE.entranceHalfWidth &&
      z > TOWN_SQUARE.maxZ &&
      z <= TOWN_SQUARE.entranceMaxZ;
    if (inMainSquare || inEntrance) {
      const plazaClear = -1.5;
      if (plazaClear < clearance) clearance = plazaClear;
    }
    for (let i = 0; i < PAVED_PLAZAS.length; i++) {
      const plaza = PAVED_PLAZAS[i]!;
      if (x >= plaza.minX && x <= plaza.maxX && z >= plaza.minZ && z <= plaza.maxZ) {
        clearance = Math.min(clearance, -1.2);
      }
    }
    for (let i = 0; i < EXTRA_STRAIGHTS.length; i++) {
      const road = EXTRA_STRAIGHTS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      const clear = d - (road.halfWidth + road.kerbWidth + road.sidewalkWidth);
      if (clear < clearance) clearance = clear;
    }
    for (let i = 0; i < EXTRA_ARCS.length; i++) {
      const arc = EXTRA_ARCS[i]!;
      const clear =
        distanceToArc(x, z, arc) - (arc.halfWidth + arc.kerbWidth + arc.sidewalkWidth);
      if (clear < clearance) clearance = clear;
    }
    // Paved mouth aprons flanking the crescent entrances.
    const outerArcR = CRESCENT.radius + CRESCENT_CORRIDOR_HALF;
    const innerArcR = CRESCENT.radius - CRESCENT_CORRIDOR_HALF;
    for (const mouth of CRESCENT_MOUTHS) {
      if (Math.abs(x) <= Math.abs(mouth.x) + mouth.half + 0.4 && z >= 55 && z <= 71.2) {
        const dz = z - 55;
        const arcOuterX = Math.sqrt(Math.max(0, outerArcR * outerArcR - dz * dz));
        const arcInnerX = Math.sqrt(Math.max(0, innerArcR * innerArcR - dz * dz));
        const rowEdge = Math.abs(mouth.x) - mouth.half;
        const inOuter = Math.abs(x) >= arcOuterX - 0.2;
        const inInner = Math.abs(x) >= rowEdge - 0.2 && Math.abs(x) <= arcInnerX + 0.2;
        if (inOuter || inInner) {
          const apronClear = -1.2;
          if (apronClear < clearance) clearance = apronClear;
        }
      }
    }
    return clearance;
  }

  /** Road, pavement/plaza or grass at a world point plus the matching ride height. */
  surfaceInfoAt(x: number, z: number, out: SurfaceInfo): void {
    // Stone-arch bridges sit above everything; their deck height follows the arch.
    for (let i = 0; i < BRIDGES.length; i++) {
      const bridge = BRIDGES[i]!;
      const dx = x - bridge.x;
      const dz = z - bridge.z;
      const along = bridge.axis === 'x' ? dx : dz;
      const lateral = bridge.axis === 'x' ? dz : dx;
      if (
        Math.abs(along) <= bridge.halfLength &&
        Math.abs(lateral) <= bridgeDeckHalf(bridge)
      ) {
        out.surface = Math.abs(lateral) <= bridge.roadHalfWidth ? 'road' : 'pavement';
        out.height = this.roadY + bridgeElevation(bridge, along);
        return;
      }
    }

    let surface: SurfaceKind = 'grass';
    let height = this.groundY;

    this.closestPoint(x, z, this.surfacePoint);
    const corridorHalf =
      CONFIG.track.halfWidth + CONFIG.track.kerbWidth + CONFIG.track.sidewalkWidth;
    if (this.surfacePoint.distance <= CONFIG.track.halfWidth) {
      surface = 'road';
      height = this.roadY;
    } else if (this.surfacePoint.distance <= corridorHalf) {
      surface = 'pavement';
      height = this.sidewalkY;
    }

    if (surface === 'grass' && inTownSquare(x, z)) {
      surface = 'pavement';
      height = this.sidewalkY;
    }
    if (surface === 'grass') {
      for (let i = 0; i < PAVED_PLAZAS.length; i++) {
        const plaza = PAVED_PLAZAS[i]!;
        if (x >= plaza.minX && x <= plaza.maxX && z >= plaza.minZ && z <= plaza.maxZ) {
          surface = 'pavement';
          height = this.sidewalkY;
          break;
        }
      }
    }

    crescentDistanceAt(x, z, this.crescentPointData);
    if (this.crescentPointData.distance <= CRESCENT.halfWidth) {
      surface = 'road';
      height = this.roadY;
    } else if (
      this.crescentPointData.distance <= CRESCENT_CORRIDOR_HALF &&
      surface !== 'road'
    ) {
      surface = 'pavement';
      height = this.sidewalkY;
    }

    for (let i = 0; i < EXTRA_STRAIGHTS.length; i++) {
      const road = EXTRA_STRAIGHTS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      if (d <= road.halfWidth) {
        surface = 'road';
        height = this.roadY;
      } else if (
        d <= road.halfWidth + road.kerbWidth + road.sidewalkWidth &&
        surface !== 'road'
      ) {
        surface = 'pavement';
        height = this.sidewalkY;
      }
    }
    for (let i = 0; i < EXTRA_ARCS.length; i++) {
      const arc = EXTRA_ARCS[i]!;
      const d = distanceToArc(x, z, arc);
      if (d <= arc.halfWidth) {
        surface = 'road';
        height = this.roadY;
      } else if (
        d <= arc.halfWidth + arc.kerbWidth + arc.sidewalkWidth &&
        surface !== 'road'
      ) {
        surface = 'pavement';
        height = this.sidewalkY;
      }
    }

    if (surface === 'grass') height = this.terrain.getHeightAt(x, z);
    out.surface = surface;
    out.height = height;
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
    // Tiny lift stays below the road layer so pavements can never cover asphalt.
    const edgeLift = (edgeIndex: number): number => (edgeIndex % 5) * 0.00015;
    const paveBaseY = this.roadY - 0.004;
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

    // ---- Crescent boulevard asphalt (curved semicircle road) ---------------
    const crescentSegments = 96;
    const arcPoint = (angle: number, radial: number): [number, number] => [
      CRESCENT.cx + Math.cos(angle) * radial,
      CRESCENT.cz + Math.sin(angle) * radial,
    ];
    // Slightly raised so it wins depth where it meets the south street asphalt.
    const crescentY = this.roadY + 0.0007;
    const arcPointAt = (cx: number, cz: number, angle: number, radial: number): [number, number] => [
      cx + Math.cos(angle) * radial,
      cz + Math.sin(angle) * radial,
    ];
    const pushArcQuad = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      a0: number,
      a1: number,
      rA: number,
      rB: number,
      y: number,
      color: Color,
      uvScale: number,
      cx: number = CRESCENT.cx,
      cz: number = CRESCENT.cz,
    ): void => {
      const [x0, z0] = arcPointAt(cx, cz, a0, rA);
      const [x1, z1] = arcPointAt(cx, cz, a1, rA);
      const [x2, z2] = arcPointAt(cx, cz, a0, rB);
      const [x3, z3] = arcPointAt(cx, cz, a1, rB);
      // (inner-start, inner-end, outer-start) winds +Y for increasing angle.
      positions.push(
        x0, y, z0, x1, y, z1, x2, y, z2,
        x1, y, z1, x3, y, z3, x2, y, z2,
      );
      if (colors) {
        for (let v = 0; v < 6; v++) colors.push(color.r, color.g, color.b);
      }
      if (uvs) {
        for (const [x, z] of [
          [x0, z0], [x1, z1], [x2, z2],
          [x1, z1], [x3, z3], [x2, z2],
        ]) {
          uvs.push(x / uvScale, z / uvScale);
        }
      }
    };
    const addArcBand = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      uvScale: number,
      rA: number,
      rB: number,
      aStart: number,
      aEnd: number,
      segments: number,
      y: number,
      color: Color,
      seed: number,
      variance: number,
      cx: number = CRESCENT.cx,
      cz: number = CRESCENT.cz,
    ): void => {
      for (let i = 0; i < segments; i++) {
        const a0 = aStart + ((aEnd - aStart) * i) / segments;
        const a1 = aStart + ((aEnd - aStart) * (i + 1)) / segments;
        const tint = 1 + variance * (hash01(seed * 17.1 + i * 3.7) * 2 - 1);
        pushArcQuad(
          positions, colors, uvs,
          a0, a1, rA, rB, y,
          color.clone().multiplyScalar(tint), uvScale,
          cx, cz,
        );
      }
    };

    for (let band = 0; band < roadBands.length - 1; band++) {
      addArcBand(
        roadPositions, roadColors, roadUvs, 3.2,
        CRESCENT.radius + roadBands[band]![0] * CRESCENT.halfWidth,
        CRESCENT.radius + roadBands[band + 1]![0] * CRESCENT.halfWidth,
        CRESCENT.startAngle, CRESCENT.endAngle, crescentSegments,
        crescentY, roadBands[band]![1], band + 1, 0.024,
      );
    }

    // ---- Extra road network: radial avenues, drives and the outer ring ------
    const ringRoadY = this.roadY + 0.0013;
    const extraStraightY = this.roadY + 0.0019;
    const extraPaveY = paveBaseY + 0.0008;

    // NOTE: pushQuad's winding assumes (b-a) x (c-a) has +Y; compute orientation
    // per call below by checking the sign for each road direction.
    const addRoadStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      uvScale: number,
      def: (typeof EXTRA_STRAIGHTS)[number],
      from: number,
      to: number,
      latA: number,
      latB: number,
      y: number,
      color: Color,
      seed: number,
      variance: number,
    ): void => {
      const dx = def.bx - def.ax;
      const dz = def.bz - def.az;
      const len = Math.hypot(dx, dz);
      const dirX = dx / len;
      const dirZ = dz / len;
      const rightX = -dirZ;
      const rightZ = dirX;
      const pt = (along: number, lat: number): [number, number] => [
        def.ax + dirX * along + rightX * lat,
        def.az + dirZ * along + rightZ * lat,
      ];
      const [ax, az] = pt(from, latA);
      const [bx, bz] = pt(from, latB);
      const [cx, cz] = pt(to, latA);
      const [dx2, dz2] = pt(to, latB);
      const tint = 1 + variance * (hash01(seed * 23.7) * 2 - 1);
      // Ensure upward winding: (b-a) x (c-a) y-component must be positive.
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const tinted = color.clone().multiplyScalar(tint);
      if (crossY >= 0) {
        pushQuad(positions, colors, uvs, ax, az, bx, bz, cx, cz, dx2, dz2, y, tinted, uvScale);
      } else {
        pushQuad(positions, colors, uvs, bx, bz, ax, az, dx2, dz2, cx, cz, y, tinted, uvScale);
      }
    };

    for (const def of EXTRA_STRAIGHTS) {
      const len = Math.hypot(def.bx - def.ax, def.bz - def.az);
      const hwE = def.halfWidth;
      for (let band = 0; band < roadBands.length - 1; band++) {
        addRoadStrip(
          roadPositions, roadColors, roadUvs, 3.2, def, 0, len,
          roadBands[band]![0] * hwE, roadBands[band + 1]![0] * hwE,
          extraStraightY, roadBands[band]![1], band + 1, 0.022,
        );
      }
      for (const side of [-1, 1] as const) {
        const kerbA = Math.min(side * hwE, side * (hwE + def.kerbWidth));
        const kerbB = Math.max(side * hwE, side * (hwE + def.kerbWidth));
        const walkA = Math.min(side * (hwE + def.kerbWidth), side * (hwE + def.kerbWidth + def.sidewalkWidth));
        const walkB = Math.max(side * (hwE + def.kerbWidth), side * (hwE + def.kerbWidth + def.sidewalkWidth));
        addRoadStrip(
          pavementPositions, pavementColors, pavementUvs, 2.2, def, 0, len,
          kerbA, kerbB, extraPaveY, COLOR_KERB, side * 5 + 1, 0.015,
        );
        addRoadStrip(
          pavementPositions, pavementColors, pavementUvs, 2.2, def, 0, len,
          walkA, walkB, extraPaveY, COLOR_SIDEWALK, side * 5 + 2, 0.022,
        );
      }
    }

    // Outer ring boulevard.
    for (const arc of EXTRA_ARCS) {
      const segs = 180;
      const hwA = arc.halfWidth;
      for (let band = 0; band < roadBands.length - 1; band++) {
        addArcBand(
          roadPositions, roadColors, roadUvs, 3.2,
          arc.radius + roadBands[band]![0] * hwA,
          arc.radius + roadBands[band + 1]![0] * hwA,
          arc.startAngle, arc.endAngle, segs,
          ringRoadY, roadBands[band]![1], band + 11, 0.022,
          arc.cx, arc.cz,
        );
      }
      for (const side of [-1, 1] as const) {
        const kerbR0 = Math.min(arc.radius + side * hwA, arc.radius + side * (hwA + arc.kerbWidth));
        const kerbR1 = Math.max(arc.radius + side * hwA, arc.radius + side * (hwA + arc.kerbWidth));
        const walkR0 = Math.min(
          arc.radius + side * (hwA + arc.kerbWidth),
          arc.radius + side * (hwA + arc.kerbWidth + arc.sidewalkWidth),
        );
        const walkR1 = Math.max(
          arc.radius + side * (hwA + arc.kerbWidth),
          arc.radius + side * (hwA + arc.kerbWidth + arc.sidewalkWidth),
        );
        addArcBand(
          pavementPositions, pavementColors, pavementUvs, 2.2,
          kerbR0, kerbR1, arc.startAngle, arc.endAngle, 150,
          extraPaveY, COLOR_KERB, side * 7 + 1, 0.015, arc.cx, arc.cz,
        );
        addArcBand(
          pavementPositions, pavementColors, pavementUvs, 2.2,
          walkR0, walkR1, arc.startAngle, arc.endAngle, 150,
          extraPaveY, COLOR_SIDEWALK, side * 7 + 2, 0.022, arc.cx, arc.cz,
        );
      }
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
    road.name = 'Roads';
    road.receiveShadow = true;
    road.matrixAutoUpdate = false;
    this.group.add(road);

    // ---- Kerbs and paving-slab pavements ------------------------------------
    // Pavement strips stop one half-width short of every junction so they never
    // cross the perpendicular carriageway; the four outer corners get L-shaped
    // apron slabs that wrap around the junction pad.
    const intervalsFor = (edge: StreetEdge, side: -1 | 1): Interval[] => {
      let intervals: Interval[] = [{ from: hw, to: edge.length - hw }];
      if (edge.index === 11 && side === 1) {
        for (const cut of SOUTH_PAVEMENT_CUTS) {
          const cutFrom = cut.x + 70 - cut.half;
          const cutTo = cut.x + 70 + cut.half;
          const next: Interval[] = [];
          for (const interval of intervals) {
            if (cutTo <= interval.from || cutFrom >= interval.to) {
              next.push(interval);
              continue;
            }
            if (cutFrom > interval.from) next.push({ from: interval.from, to: cutFrom });
            if (cutTo < interval.to) next.push({ from: cutTo, to: interval.to });
          }
          intervals = next;
        }
      }
      return intervals;
    };

    for (const edge of this.edges) {
      const liftY = edgeLift(edge.index);
      for (const side of [-1, 1] as const) {
        const kerbA = Math.min(side * hw, side * (hw + kerb));
        const kerbB = Math.max(side * hw, side * (hw + kerb));
        const walkA = Math.min(side * (hw + kerb), side * (hw + sidewalkWidth));
        const walkB = Math.max(side * (hw + kerb), side * (hw + sidewalkWidth));
        for (const interval of intervalsFor(edge, side)) {
          if (interval.to - interval.from < 0.05) continue;
          addStrip(
            pavementPositions, pavementColors, pavementUvs, 2.2,
            edge, interval.from, interval.to, kerbA, kerbB,
            paveBaseY + liftY, COLOR_KERB, edge.index * 2 + (side > 0 ? 1 : 0), 0.016,
          );
          addStrip(
            pavementPositions, pavementColors, pavementUvs, 2.2,
            edge, interval.from, interval.to, walkA, walkB,
            paveBaseY + liftY, COLOR_SIDEWALK, edge.index * 2 + (side > 0 ? 2 : 3), 0.025,
          );
        }
      }
    }

    // Outer corner aprons at every 90° junction (axis-aligned world rects).
    const addGroundRect = (
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      y: number,
      color: Color,
      seed: number,
    ): void => {
      const tint = 1 + 0.02 * (hash01(seed * 12.3) * 2 - 1);
      pushQuad(
        pavementPositions, pavementColors, pavementUvs,
        minX, maxZ, maxX, maxZ, minX, minZ, maxX, minZ,
        y, color.clone().multiplyScalar(tint), 2.2,
      );
    };
    const pavedWidth = kerb + sidewalk;
    for (let i = 0; i < this.edges.length; i++) {
      const incoming = this.edges[i]!;
      const outgoing = this.edges[(i + 1) % this.edges.length]!;
      const cx = incoming.bx;
      const cz = incoming.bz;
      // Closed sides of the junction pad: +incoming direction, -outgoing direction.
      const aX = incoming.dirX;
      const aZ = incoming.dirZ;
      const bX = -outgoing.dirX;
      const bZ = -outgoing.dirZ;
      const cornerY = paveBaseY + edgeLift(incoming.index);
      // Apron band along the a side and along the b side (world-axis aligned).
      const corners: Array<[number, number]> = [];
      const addCornerQuad = (aMin: number, aMax: number, bMin: number, bMax: number, seed: number): void => {
        const pts: Array<[number, number]> = [];
        for (const a of [aMin, aMax]) {
          for (const b of [bMin, bMax]) {
            pts.push([cx + aX * a + bX * b, cz + aZ * a + bZ * b]);
          }
        }
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const [x, z] of pts) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z);
          maxZ = Math.max(maxZ, z);
        }
        corners.push(pts[0]!);
        addGroundRect(minX, maxX, minZ, maxZ, cornerY + 0.0008, COLOR_SIDEWALK, seed);
      };
      // South/outer strip of the pad corner, then the side strip next to it.
      addCornerQuad(-hw, hw + pavedWidth, hw, hw + pavedWidth, i * 2 + 1);
      addCornerQuad(hw, hw + pavedWidth, -hw, hw, i * 2 + 2);
      // Kerb line along the apron edge facing the pad is only needed on closed sides.
      const jointY = paveBaseY + 0.001 + edgeLift(incoming.index);
      const pA0x = cx + aX * hw - bX * hw;
      const pA0z = cz + aZ * hw - bZ * hw;
      const pA1x = cx + aX * hw + bX * hw;
      const pA1z = cz + aZ * hw + bZ * hw;
      const pB0x = cx - aX * hw + bX * hw;
      const pB0z = cz - aZ * hw + bZ * hw;
      const pB1x = cx + aX * hw + bX * hw;
      const pB1z = cz + aZ * hw + bZ * hw;
      riserPositions.push(
        pA0x, this.roadY, pA0z, pA1x, this.roadY, pA1z, pA0x, jointY, pA0z,
        pA1x, this.roadY, pA1z, pA1x, jointY, pA1z, pA0x, jointY, pA0z,
        pB0x, this.roadY, pB0z, pB1x, this.roadY, pB1z, pB0x, jointY, pB0z,
        pB1x, this.roadY, pB1z, pB1x, jointY, pB1z, pB0x, jointY, pB0z,
      );
    }

    // ---- Kerb risers along straight street edges (trimmed like pavements) ----
    const pushRiser = (x1: number, z1: number, x2: number, z2: number, top: number): void => {
      riserPositions.push(
        x1, this.roadY - 0.003, z1, x2, this.roadY - 0.003, z2, x1, top, z1,
        x2, this.roadY - 0.003, z2, x2, top, z2, x1, top, z1,
      );
    };
    for (const edge of this.edges) {
      const top = paveBaseY + 0.001 + edgeLift(edge.index);
      for (const side of [-1, 1] as const) {
        for (const interval of intervalsFor(edge, side)) {
          if (interval.to - interval.from < 0.05) continue;
          const [x1, z1] = offsetPoint(edge, interval.from, side * hw);
          const [x2, z2] = offsetPoint(edge, interval.to, side * hw);
          pushRiser(x1, z1, x2, z2, top);
        }
      }
    }

    // ---- Crescent pavements, kerbs and risers --------------------------------
    const paveStart = CRESCENT_PAVE_TRIM;
    const paveEnd = Math.PI - CRESCENT_PAVE_TRIM;
    const crescentPaveSegments = 84;
    const paveY = paveBaseY + 0.0012;
    const cHw = CRESCENT.halfWidth;
    const cKerb = CRESCENT.kerbWidth;
    const cWalk = CRESCENT.sidewalkWidth;
    for (const side of [-1, 1] as const) {
      const kerbR0 = Math.min(
        CRESCENT.radius + side * cHw,
        CRESCENT.radius + side * (cHw + cKerb),
      );
      const kerbR1 = Math.max(
        CRESCENT.radius + side * cHw,
        CRESCENT.radius + side * (cHw + cKerb),
      );
      const walkR0 = Math.min(
        CRESCENT.radius + side * (cHw + cKerb),
        CRESCENT.radius + side * (cHw + cKerb + cWalk),
      );
      const walkR1 = Math.max(
        CRESCENT.radius + side * (cHw + cKerb),
        CRESCENT.radius + side * (cHw + cKerb + cWalk),
      );
      addArcBand(
        pavementPositions, pavementColors, pavementUvs, 2.2,
        kerbR0, kerbR1, paveStart, paveEnd, crescentPaveSegments,
        paveY, COLOR_KERB, side * 3 + 1, 0.016,
      );
      addArcBand(
        pavementPositions, pavementColors, pavementUvs, 2.2,
        walkR0, walkR1, paveStart, paveEnd, crescentPaveSegments,
        paveY, COLOR_SIDEWALK, side * 3 + 2, 0.025,
      );
      // Kerb riser along the crescent road edge.
      const roadEdgeR = CRESCENT.radius + side * cHw;
      for (let i = 0; i < crescentPaveSegments; i++) {
        const a0 = paveStart + ((paveEnd - paveStart) * i) / crescentPaveSegments;
        const a1 = paveStart + ((paveEnd - paveStart) * (i + 1)) / crescentPaveSegments;
        const [x0, z0] = arcPoint(a0, roadEdgeR);
        const [x1, z1] = arcPoint(a1, roadEdgeR);
        riserPositions.push(
          x0, this.roadY, z0, x1, this.roadY, z1, x0, paveY, z0,
          x1, this.roadY, z1, x1, paveY, z1, x0, paveY, z0,
        );
      }
    }

    // Paved mouth aprons filling the curved wedges between the crescent's outer
    // pavement and the south street pavement / terrace gap on both sides.
    const outerArcR = CRESCENT.radius + cHw + cKerb + cWalk;
    for (const mouth of [
      { x: 41, half: 10.6 },
      { x: -41, half: 10.6 },
    ]) {
      const outerX = Math.abs(mouth.x) + mouth.half;
      const sign = Math.sign(mouth.x);
      const steps = 10;
      const z0 = 55 + hw;
      const z1 = 55 + 16.2;
      for (let i = 0; i < steps; i++) {
        const za = z0 + ((z1 - z0) * i) / steps;
        const zb = z0 + ((z1 - z0) * (i + 1)) / steps;
        const innerA = Math.sqrt(Math.max(0, outerArcR * outerArcR - (za - 55) * (za - 55)));
        const innerB = Math.sqrt(Math.max(0, outerArcR * outerArcR - (zb - 55) * (zb - 55)));
        // a/b are the start edge (east/west), c/d the end edge (toward south).
        const ax = sign > 0 ? outerX : -innerA;
        const bx = sign > 0 ? innerA : -outerX;
        const cx = sign > 0 ? outerX : -innerB;
        const dx = sign > 0 ? innerB : -outerX;
        pushQuad(
          pavementPositions, pavementColors, pavementUvs,
          ax, za, bx, za, cx, zb, dx, zb,
          paveY + 0.0004, COLOR_SIDEWALK.clone().multiplyScalar(1.02), 2.2,
        );
      }
      // Kerb riser along the south street edge beside the mouth apron.
      const edgeInner = Math.sqrt(Math.max(0, outerArcR * outerArcR - hw * hw));
      const rx0 = sign > 0 ? edgeInner : -outerX;
      const rx1 = sign > 0 ? outerX : -edgeInner;
      pushRiser(rx0, z0, rx1, z0, paveY + 0.0004);
    }

    // Inner mouth aprons: fill the garden-side wedge between the inner curved
    // pavement and the terrace plot edge on each side of both crescent mouths.
    const innerArcR = CRESCENT.radius - CRESCENT_CORRIDOR_HALF;
    for (const mouth of CRESCENT_MOUTHS) {
      const sign = Math.sign(mouth.x);
      const rowEdge = Math.abs(mouth.x) - mouth.half;
      const steps = 10;
      const z0 = 55 + hw;
      const z1 = 55 + 16.2;
      for (let i = 0; i < steps; i++) {
        const za = z0 + ((z1 - z0) * i) / steps;
        const zb = z0 + ((z1 - z0) * (i + 1)) / steps;
        const innerA = Math.max(rowEdge, Math.sqrt(Math.max(0, innerArcR * innerArcR - (za - 55) * (za - 55))));
        const innerB = Math.max(rowEdge, Math.sqrt(Math.max(0, innerArcR * innerArcR - (zb - 55) * (zb - 55))));
        if (innerA <= rowEdge + 0.02 && innerB <= rowEdge + 0.02) continue;
        // a/b at the start edge (east/west), c/d at the end edge (toward south).
        const ax = sign > 0 ? innerA : -rowEdge;
        const bx = sign > 0 ? rowEdge : -innerA;
        const cx = sign > 0 ? innerB : -rowEdge;
        const dx = sign > 0 ? rowEdge : -innerB;
        pushQuad(
          pavementPositions, pavementColors, pavementUvs,
          ax, za, bx, za, cx, zb, dx, zb,
          paveY + 0.0002, COLOR_SIDEWALK.clone().multiplyScalar(0.985), 2.2,
        );
      }
    }

    // ---- Road markings: double yellow lines, centre dashes, zebra crossings, manholes
    const lineWidth = 0.075;
    const lineCenters = [hw - 0.48, hw - 0.63];
    const subtractCut = (intervals: Interval[], cutFrom: number, cutTo: number): Interval[] => {
      const next: Interval[] = [];
      for (const interval of intervals) {
        if (cutTo <= interval.from || cutFrom >= interval.to) {
          next.push(interval);
          continue;
        }
        if (cutFrom > interval.from) next.push({ from: interval.from, to: cutFrom });
        if (cutTo < interval.to) next.push({ from: cutTo, to: interval.to });
      }
      return next;
    };
    const edgeMarkingCuts = (edge: StreetEdge): Array<[number, number]> => {
      const cuts: Array<[number, number]> = [];
      if (edge.index === 11) {
        for (const cut of SOUTH_PAVEMENT_CUTS) {
          cuts.push([cut.x + 70 - cut.half, cut.x + 70 + cut.half]);
        }
      } else if (edge.index === 5) {
        for (const cut of NORTH_PAVEMENT_CUTS) {
          cuts.push([80 - cut.x - cut.half, 80 - cut.x + cut.half]);
        }
      }
      return cuts;
    };
    const markingIntervals = (edge: StreetEdge): Interval[] => {
      let intervals: Interval[] = [{ from: hw + 0.55, to: edge.length - hw - 0.55 }];
      for (const [cutFrom, cutTo] of edgeMarkingCuts(edge)) {
        intervals = subtractCut(intervals, cutFrom, cutTo);
      }
      return intervals;
    };
    for (const edge of this.edges) {
      for (const center of lineCenters) {
        for (const side of [-1, 1]) {
          const a = side * center - lineWidth / 2;
          const b = side * center + lineWidth / 2;
          for (const interval of markingIntervals(edge)) {
            addStrip(
              markingPositions, markingColors, null, 1,
              edge, interval.from, interval.to,
              Math.min(a, b), Math.max(a, b),
              this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.035,
            );
          }
        }
      }
    }

    // Broken white centre line on the two long avenues and central cross streets.
    for (const edge of this.edges) {
      if (edge.length < 50) continue;
      const from = hw + 6;
      const to = edge.length - hw - 6;
      for (let u = from; u + 3 <= to; u += 8) {
        let blocked = false;
        for (const [cutFrom, cutTo] of edgeMarkingCuts(edge)) {
          if (u + 3 > cutFrom && u < cutTo) blocked = true;
        }
        if (blocked) continue;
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

    // Crescent markings: double yellow lines near both kerbs + white centre dashes.
    const yellowTrim = Math.asin((hw + 0.35) / (CRESCENT.radius - cHw + 0.7));
    const cLineCenters = [cHw - 0.48, cHw - 0.63];
    for (const center of cLineCenters) {
      for (const side of [-1, 1]) {
        const a = side * center - lineWidth / 2;
        const b = side * center + lineWidth / 2;
        const rA = CRESCENT.radius + Math.min(a, b);
        const rB = CRESCENT.radius + Math.max(a, b);
        const gap = 0.17;
        addArcBand(
          markingPositions, markingColors, null, 1,
          rA, rB, yellowTrim, Math.PI / 2 - gap, 38,
          this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.03,
        );
        addArcBand(
          markingPositions, markingColors, null, 1,
          rA, rB, Math.PI / 2 + gap, Math.PI - yellowTrim, 38,
          this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.03,
        );
      }
    }
    const cDashAngle = 3 / CRESCENT.radius;
    const cGapAngle = 5 / CRESCENT.radius;
    const cDashTrim = Math.asin((hw + 2.5) / CRESCENT.radius);
    for (let a = cDashTrim; a + cDashAngle < Math.PI - cDashTrim; a += cDashAngle + cGapAngle) {
      if (Math.abs(a + cDashAngle / 2 - Math.PI / 2) < 0.2) continue;
      pushArcQuad(
        markingPositions, markingColors, null,
        a, a + cDashAngle, CRESCENT.radius - 0.065, CRESCENT.radius + 0.065,
        this.roadY + lift + 0.001, COLOR_ROAD_WHITE, 1,
      );
    }

    // ---- Ring & arterial markings --------------------------------------------
    const isMarkedRoad = (def: (typeof EXTRA_STRAIGHTS)[number]): boolean =>
      def.id.startsWith('avenue-') ||
      def.id === 'warehouse-way' ||
      def.id === 'foundry-road' ||
      def.id === 'north-cross' ||
      def.id === 'east-end' ||
      def.id === 'west-end' ||
      def.id === 'lake-road';

    for (const arc of EXTRA_ARCS) {
      const blockedCenters: number[] = [];
      for (const def of EXTRA_STRAIGHTS) {
        if (!isMarkedRoad(def)) continue;
        const dx = def.bx - def.ax;
        const dz = def.bz - def.az;
        const len = Math.hypot(dx, dz);
        const ux = dx / len;
        const uz = dz / len;
        const fx = def.ax - arc.cx;
        const fz = def.az - arc.cz;
        const bCoef = 2 * (fx * ux + fz * uz);
        const cCoef = fx * fx + fz * fz - arc.radius * arc.radius;
        const disc = bCoef * bCoef - 4 * cCoef;
        if (disc <= 0) continue;
        const root = Math.sqrt(disc);
        for (const t of [(-bCoef - root) / 2, (-bCoef + root) / 2]) {
          if (t < 0 || t > len) continue;
          const px = def.ax + ux * t;
          const pz = def.az + uz * t;
          let ang = Math.atan2(pz - arc.cz, px - arc.cx);
          if (ang < 0) ang += Math.PI * 2;
          blockedCenters.push(ang);
        }
      }
      const margin = Math.max(0.045, 12 / arc.radius);
      let ringAllowed: Interval[] = [{ from: 0, to: Math.PI * 2 }];
      for (const center of blockedCenters) {
        for (const shift of [-Math.PI * 2, 0, Math.PI * 2]) {
          ringAllowed = subtractCut(ringAllowed, center + shift - margin, center + shift + margin);
        }
      }
      const rHw = arc.halfWidth;
      for (const center of [rHw - 0.48, rHw - 0.63]) {
        for (const side of [-1, 1]) {
          const rA = arc.radius + side * center - lineWidth / 2;
          const rB = arc.radius + side * center + lineWidth / 2;
          for (const interval of ringAllowed) {
            const segs = Math.max(1, Math.ceil(((interval.to - interval.from) * arc.radius) / 3));
            addArcBand(
              markingPositions, markingColors, null, 1,
              Math.min(rA, rB), Math.max(rA, rB), interval.from, interval.to, segs,
              this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.03,
              arc.cx, arc.cz,
            );
          }
        }
      }
      const rDashAngle = 3.5 / arc.radius;
      const rGapAngle = 5.5 / arc.radius;
      for (const interval of ringAllowed) {
        for (let a = interval.from; a + rDashAngle <= interval.to; a += rDashAngle + rGapAngle) {
          pushArcQuad(
            markingPositions, markingColors, null,
            a, a + rDashAngle,
            arc.radius - 0.075, arc.radius + 0.075,
            this.roadY + lift + 0.001, COLOR_ROAD_WHITE, 1,
            arc.cx, arc.cz,
          );
        }
      }
    }

    // Arterial avenues and warehouse roads: double yellow lines and centre dashes.
    for (const def of EXTRA_STRAIGHTS) {
      if (!isMarkedRoad(def)) continue;
      const dx = def.bx - def.ax;
      const dz = def.bz - def.az;
      const len = Math.hypot(dx, dz);
      const dirX = dx / len;
      const dirZ = dz / len;
      let allowed: Interval[] = [{ from: 9, to: len - 8 }];
      // Ring / parkway crossings.
      for (const arc of EXTRA_ARCS) {
        const fx = def.ax - arc.cx;
        const fz = def.az - arc.cz;
        const bCoef = 2 * (fx * dirX + fz * dirZ);
        const cCoef = fx * fx + fz * fz - arc.radius * arc.radius;
        const disc = bCoef * bCoef - 4 * cCoef;
        if (disc <= 0) continue;
        const root = Math.sqrt(disc);
        for (const t of [(-bCoef - root) / 2, (-bCoef + root) / 2]) {
          if (t > 0 && t < len) allowed = subtractCut(allowed, t - 10, t + 10);
        }
      }
      // Crossings with any other extra straight road.
      const defHorizontal = Math.abs(def.az - def.bz) < 1e-4;
      for (const other of EXTRA_STRAIGHTS) {
        if (other === def) continue;
        const otherHorizontal = Math.abs(other.az - other.bz) < 1e-4;
        if (otherHorizontal === defHorizontal) continue;
        let ix = 0;
        let iz = 0;
        if (defHorizontal) {
          ix = other.ax;
          iz = def.az;
        } else {
          ix = def.ax;
          iz = other.az;
        }
        const inDefX = ix >= Math.min(def.ax, def.bx) - 0.5 && ix <= Math.max(def.ax, def.bx) + 0.5;
        const inDefZ = iz >= Math.min(def.az, def.bz) - 0.5 && iz <= Math.max(def.az, def.bz) + 0.5;
        const inOtherX = ix >= Math.min(other.ax, other.bx) - 0.5 && ix <= Math.max(other.ax, other.bx) + 0.5;
        const inOtherZ = iz >= Math.min(other.az, other.bz) - 0.5 && iz <= Math.max(other.az, other.bz) + 0.5;
        if (!(inDefX && inDefZ && inOtherX && inOtherZ)) continue;
        const along = (ix - def.ax) * dirX + (iz - def.az) * dirZ;
        if (along > 0 && along < len) {
          allowed = subtractCut(allowed, along - 9, along + 9);
        }
      }
      const aHw = def.halfWidth;
      for (const center of [aHw - 0.48, aHw - 0.63]) {
        for (const side of [-1, 1]) {
          const a = side * center - lineWidth / 2;
          const b = side * center + lineWidth / 2;
          for (const interval of allowed) {
            addRoadStrip(
              markingPositions, markingColors, null, 1, def, interval.from, interval.to,
              Math.min(a, b), Math.max(a, b),
              this.roadY + lift, COLOR_YELLOW, side > 0 ? 5 : 6, 0.03,
            );
          }
        }
      }
      for (let u = 10; u + 3 <= len - 9; u += 8) {
        let inAllowed = false;
        for (const interval of allowed) {
          if (u >= interval.from && u + 3 <= interval.to) inAllowed = true;
        }
        if (!inAllowed) continue;
        addRoadStrip(
          markingPositions, markingColors, null, 1, def, u, u + 3, -0.065, 0.065,
          this.roadY + lift + 0.001, COLOR_ROAD_WHITE, 41, 0.03,
        );
      }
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
        pushDisc(x, z, 0.17, 8, this.roadY + lift + 0.0025, COLOR_MANHOLE.clone().multiplyScalar(tint * 1.22));
        manholeIndex++;
      }
    }
    for (const [angle, radial, scale] of [
      [0.75, 0, 1],
      [1.75, -1.5, 0.9],
      [2.45, 1.4, 1.05],
    ] as const) {
      const [x, z] = arcPoint(angle, CRESCENT.radius + radial);
      const tint = 1 + 0.07 * (hash01(manholeIndex * 9.1) * 2 - 1);
      pushDisc(x, z, 0.36 * scale, 8, crescentY + lift + 0.0015, COLOR_MANHOLE.clone().multiplyScalar(tint));
      pushDisc(x, z, 0.17 * scale, 8, crescentY + lift + 0.0025, COLOR_MANHOLE.clone().multiplyScalar(tint * 1.22));
      manholeIndex++;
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
