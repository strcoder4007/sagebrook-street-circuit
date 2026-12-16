import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { CONFIG } from '../config.ts';
import { clamp } from '../utils/MathUtils.ts';
import {
  CITY_BOUNDS,
  ROADS,
  ROUNDABOUTS,
  distanceToRoundabout,
  distanceToSegment,
  type RoundaboutDef,
  type StraightRoadDef,
} from './Layout.ts';
import type { Terrain } from './Terrain.ts';

export type SurfaceKind = 'road' | 'pavement' | 'grass';

export interface SurfaceInfo {
  surface: SurfaceKind;
  /** Height of the driving surface at this point. */
  height: number;
}

export function createSurfaceInfo(): SurfaceInfo {
  return { surface: 'road', height: 0 };
}

/** Closest point on the paved network boundary plus its inward normal. */
export interface PavedPoint {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

export function createPavedPoint(): PavedPoint {
  return { x: 0, z: 0, nx: 0, nz: 1 };
}

export interface TrackPoint {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  rightX: number;
  rightZ: number;
  lateral: number;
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

/** One straight street segment (detected by lamps, NPC routes and the minimap). */
export interface StreetEdge {
  index: number;
  id: string;
  name: string;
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
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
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

const LAKE_ROAD_NAME = 'Ramgarh Taal Road';
const NON_LAKE_ROADS = ROADS.filter((road) => road.name !== LAKE_ROAD_NAME);

const COLOR_ASPHALT_EDGE = new Color(0x44474b);
const COLOR_ASPHALT_MID = new Color(0x4c4f53);
const COLOR_ASPHALT_CENTER = new Color(0x525559);
const COLOR_KERB = new Color(0xd0cabe);
const COLOR_SIDEWALK = new Color(0xb9b3a7);
const COLOR_ROAD_WHITE = new Color(0xe9e6dc);
const COLOR_YELLOW = new Color(0xd8b23e);
const COLOR_BOUNDARY = new Color(0xc9c2b4);
const COLOR_RETAINING = new Color(0x8f897d);

function makeTexture(draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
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
  });
}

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
  });
}

/**
 * Riny Land road network: every street from `Layout.ROADS` is rendered as an
 * asphalt strip with kerbs, pavements and lane markings, and the south-west
 * roundabout is rendered as a circulating ring with a paved island. The same
 * data drives `surfaceInfoAt` so physics and visuals agree.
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
  private readonly terrain: Terrain;
  private tarmacTexture: CanvasTexture | null = null;
  private pavingTexture: CanvasTexture | null = null;
  private readonly extraDisposables: Array<{ dispose(): void }> = [];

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
    this.totalLength = Math.max(1, total);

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

  /** Signed clearance from the nearest paved surface (road, kerb, pavement). */
  pavedClearance(x: number, z: number): number {
    let clearance = Infinity;
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      const clear = d - (road.halfWidth + road.kerbWidth + road.sidewalkWidth);
      if (clear < clearance) clearance = clear;
    }
    for (let i = 0; i < ROUNDABOUTS.length; i++) {
      const rb = ROUNDABOUTS[i]!;
      const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
      const dist = Math.hypot(x - rb.x, z - rb.z);
      const clear = dist - outer;
      if (clear < clearance) clearance = clear;
    }
    return clearance;
  }

  /** Road, pavement or grass at a world point plus the matching ride height. */
  surfaceInfoAt(x: number, z: number, out: SurfaceInfo): void {
    let hasRoad = false;
    let hasPavement = false;
    let roadElevation = 0;
    let pavementElevation = 0;
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      if (d <= road.halfWidth + 1e-7) {
        hasRoad = true;
        if (road.name === LAKE_ROAD_NAME) roadElevation = this.lakeElevationAt(x, z);
        break;
      }
      if (d <= road.halfWidth + road.kerbWidth + road.sidewalkWidth + 1e-7) {
        hasPavement = true;
        if (road.name === LAKE_ROAD_NAME) pavementElevation = Math.max(pavementElevation, this.lakeElevationAt(x, z));
      }
    }
    if (!hasRoad) {
      for (let i = 0; i < ROUNDABOUTS.length; i++) {
        const rb = ROUNDABOUTS[i]!;
        const d = distanceToRoundabout(x, z, rb);
        if (d <= rb.halfWidth) {
          hasRoad = true;
          break;
        }
        const radial = Math.hypot(x - rb.x, z - rb.z);
        if (d <= rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth || radial < rb.radius - rb.halfWidth) {
          hasPavement = true;
        }
      }
    }
    if (hasRoad) {
      out.surface = 'road';
      out.height = this.roadY + roadElevation;
    } else if (hasPavement) {
      out.surface = 'pavement';
      out.height = this.sidewalkY + pavementElevation;
    } else {
      out.surface = 'grass';
      out.height = this.terrain.getHeightAt(x, z);
    }
  }

  /** Nearest paved boundary point for an off-pavement corner, with inward normal. */
  closestPavedPoint(x: number, z: number, out: PavedPoint): void {
    let best = Infinity;
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      const full = road.halfWidth + road.kerbWidth + road.sidewalkWidth;
      const info = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz);
      if (info.distance <= full + 1e-7) {
        out.x = x;
        out.z = z;
        out.nx = 0;
        out.nz = 0;
        return;
      }
      const dx = road.bx - road.ax;
      const dz = road.bz - road.az;
      const px = road.ax + dx * info.t;
      const pz = road.az + dz * info.t;
      const ox = x - px;
      const oz = z - pz;
      const length = Math.hypot(ox, oz) || 1e-6;
      const nx = ox / length;
      const nz = oz / length;
      const bx = px + nx * full;
      const bz = pz + nz * full;
      const ddx = x - bx;
      const ddz = z - bz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < best) {
        best = d2;
        out.x = bx;
        out.z = bz;
        out.nx = -nx;
        out.nz = -nz;
      }
    }
    for (let i = 0; i < ROUNDABOUTS.length; i++) {
      const rb = ROUNDABOUTS[i]!;
      const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
      const dx = x - rb.x;
      const dz = z - rb.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= outer + 1e-7) {
        out.x = x;
        out.z = z;
        out.nx = 0;
        out.nz = 0;
        return;
      }
      const nx = dx / dist;
      const nz = dz / dist;
      const bx = rb.x + nx * outer;
      const bz = rb.z + nz * outer;
      const ddx = x - bx;
      const ddz = z - bz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < best) {
        best = d2;
        out.x = bx;
        out.z = bz;
        out.nx = -nx;
        out.nz = -nz;
      }
    }
  }

  /** Raised causeway height above roadY for Ramgarh Taal Road beside Riny Lake. */
  private lakeElevationAt(x: number, z: number): number {
    let clearance = Infinity;
    for (let i = 0; i < NON_LAKE_ROADS.length; i++) {
      const road = NON_LAKE_ROADS[i]!;
      const d =
        distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance -
        (road.halfWidth + road.kerbWidth + road.sidewalkWidth);
      if (d < clearance) clearance = d;
    }
    for (let i = 0; i < ROUNDABOUTS.length; i++) {
      const rb = ROUNDABOUTS[i]!;
      const d =
        Math.hypot(x - rb.x, z - rb.z) -
        (rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth);
      if (d < clearance) clearance = d;
    }
    const boundsClear = Math.min(
      x - CITY_BOUNDS.minX,
      CITY_BOUNDS.maxX - x,
      z - CITY_BOUNDS.minZ,
      CITY_BOUNDS.maxZ - z,
    );
    if (boundsClear < clearance) clearance = boundsClear;
    const ramp = clamp((clearance - 1.5) / CONFIG.track.lakeRoadRamp, 0, 1);
    const smooth = ramp * ramp * (3 - 2 * ramp);
    return CONFIG.track.lakeRoadHeight * smooth;
  }

  /** True where a low boundary kerb can stand without crossing another road or roundabout. */
  private boundaryAllowed(x: number, z: number, edge: StreetEdge): boolean {
    if (
      x < CITY_BOUNDS.minX + 0.4 ||
      x > CITY_BOUNDS.maxX - 0.4 ||
      z < CITY_BOUNDS.minZ + 0.4 ||
      z > CITY_BOUNDS.maxZ - 0.4
    ) {
      return false;
    }
    const ownTrace = edge.id.replace(/-\d+$/, '');
    for (let i = 0; i < ROADS.length; i++) {
      const road = ROADS[i]!;
      if (road.id.replace(/-\d+$/, '') === ownTrace) continue;
      const d = distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance;
      if (d < road.halfWidth + road.kerbWidth + road.sidewalkWidth + 0.4) return false;
    }
    for (let i = 0; i < ROUNDABOUTS.length; i++) {
      const rb = ROUNDABOUTS[i]!;
      const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth;
      if (Math.hypot(x - rb.x, z - rb.z) < outer + 0.4) return false;
    }
    return true;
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
    for (const item of this.extraDisposables) item.dispose();
    this.extraDisposables.length = 0;
    this.tarmacTexture?.dispose();
    this.pavingTexture?.dispose();
    this.tarmacTexture = null;
    this.pavingTexture = null;
    this.group.removeFromParent();
    this.group.clear();
  }

  private buildEdges(): void {
    ROADS.forEach((road: StraightRoadDef, index: number) => {
      const dx = road.bx - road.ax;
      const dz = road.bz - road.az;
      const length = Math.hypot(dx, dz);
      if (length < 1e-4) return;
      const dirX = dx / length;
      const dirZ = dz / length;
      this.edges.push({
        index: this.edges.length,
        id: road.id,
        name: road.name,
        ax: road.ax,
        az: road.az,
        bx: road.bx,
        bz: road.bz,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        length,
        yaw: Math.atan2(dirX, dirZ),
        halfWidth: road.halfWidth,
        kerbWidth: road.kerbWidth,
        sidewalkWidth: road.sidewalkWidth,
      });
      void index;
    });
  }

  private buildSegments(): void {
    for (const edge of this.edges) {
      this.segments.push({
        ax: edge.ax,
        az: edge.az,
        dirX: edge.dirX,
        dirZ: edge.dirZ,
        rightX: edge.rightX,
        rightZ: edge.rightZ,
        length: edge.length,
        cumulative: 0,
      });
    }
    if (this.segments.length === 0) {
      this.segments.push({
        ax: 0,
        az: 0,
        dirX: 1,
        dirZ: 0,
        rightX: 0,
        rightZ: 1,
        length: 1,
        cumulative: 0,
      });
    }
  }

  private buildSurfaceMeshes(): void {
    const markingLift = CONFIG.track.markingLift;
    const paveBaseY = this.roadY - 0.006;
    const boundaryH = CONFIG.track.boundaryHeight;
    const boundaryW = CONFIG.track.boundaryWidth;

    this.tarmacTexture = createTarmacTexture();
    this.pavingTexture = createPavingTexture();

    const roadPositions: number[] = [];
    const roadColors: number[] = [];
    const roadUvs: number[] = [];
    const pavementPositions: number[] = [];
    const pavementColors: number[] = [];
    const pavementUvs: number[] = [];
    const markingPositions: number[] = [];
    const markingColors: number[] = [];
    const boundaryPositions: number[] = [];
    const boundaryColors: number[] = [];

    const pushQuad = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      ax: number, az: number,
      bx: number, bz: number,
      cx: number, cz: number,
      dx: number, dz: number,
      yA: number, yB: number, yC: number, yD: number,
      color: Color,
      uvScale: number,
    ): void => {
      positions.push(
        ax, yA, az, bx, yB, bz, cx, yC, cz,
        bx, yB, bz, dx, yD, dz, cx, yC, cz,
      );
      if (colors) {
        colors.push(
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
          color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b,
        );
      }
      if (uvs) {
        for (const [x, z] of [[ax, az], [bx, bz], [cx, cz], [bx, bz], [dx, dz], [cx, cz]]) {
          uvs.push(x / uvScale, z / uvScale);
        }
      }
    };

    const pushVerticalQuad = (
      positions: number[],
      colors: number[],
      ax: number, az: number,
      bx: number, bz: number,
      ya0: number, yb0: number,
      ya1: number, yb1: number,
      color: Color,
    ): void => {
      positions.push(
        ax, ya0, az, bx, yb0, bz, ax, ya1, az,
        bx, yb0, bz, bx, yb1, bz, ax, ya1, az,
      );
      for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
    };

    const pointOnEdge = (edge: StreetEdge, along: number, lateral: number): [number, number] => [
      edge.ax + edge.dirX * along + edge.rightX * lateral,
      edge.az + edge.dirZ * along + edge.rightZ * lateral,
    ];

    const addEdgeStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      edge: StreetEdge,
      from: number,
      to: number,
      lateralA: number,
      lateralB: number,
      y: number,
      color: Color,
      elevation?: (x: number, z: number) => number,
    ): void => {
      const steps = elevation ? Math.max(1, Math.ceil((to - from) / 5)) : 1;
      for (let step = 0; step < steps; step++) {
        const s0 = from + ((to - from) * step) / steps;
        const s1 = from + ((to - from) * (step + 1)) / steps;
        const [ax, az] = pointOnEdge(edge, s0, lateralA);
        const [bx, bz] = pointOnEdge(edge, s0, lateralB);
        const [cx, cz] = pointOnEdge(edge, s1, lateralA);
        const [dx, dz] = pointOnEdge(edge, s1, lateralB);
        const yA = y + (elevation ? elevation(ax, az) : 0);
        const yB = y + (elevation ? elevation(bx, bz) : 0);
        const yC = y + (elevation ? elevation(cx, cz) : 0);
        const yD = y + (elevation ? elevation(dx, dz) : 0);
        pushQuad(positions, colors, uvs, ax, az, bx, bz, cx, cz, dx, dz, yA, yB, yC, yD, color, 5);
      }
    };

    const roadBands: readonly (readonly [number, Color])[] = [
      [-1, COLOR_ASPHALT_EDGE],
      [-0.45, COLOR_ASPHALT_MID],
      [0, COLOR_ASPHALT_CENTER],
      [0.45, COLOR_ASPHALT_MID],
      [1, COLOR_ASPHALT_EDGE],
    ];

    for (const edge of this.edges) {
      const yRoad = this.roadY + (edge.index % 5) * 0.00022;
      const yPave = paveBaseY + (edge.index % 7) * 0.00006;
      const full = edge.halfWidth + edge.kerbWidth + edge.sidewalkWidth;
      const elevation =
        edge.name === LAKE_ROAD_NAME ? (x: number, z: number): number => this.lakeElevationAt(x, z) : undefined;
      const elevAt = elevation ?? (() => 0);

      // Pavement slab under everything on this street.
      addEdgeStrip(pavementPositions, pavementColors, pavementUvs, edge, 0, edge.length, -full, full, yPave, COLOR_SIDEWALK, elevation);
      // Kerb strips.
      for (const side of [-1, 1] as const) {
        const a = side * edge.halfWidth;
        const b = side * full;
        addEdgeStrip(pavementPositions, pavementColors, pavementUvs, edge, 0, edge.length, Math.min(a, b), Math.max(a, b), yPave + 0.0003, COLOR_KERB, elevation);
      }
      // Asphalt bands.
      for (let band = 0; band < roadBands.length - 1; band++) {
        const a = roadBands[band]![0] * edge.halfWidth;
        const b = roadBands[band + 1]![0] * edge.halfWidth;
        const color = roadBands[band]![1];
        addEdgeStrip(roadPositions, roadColors, roadUvs, edge, 0, edge.length, Math.min(a, b), Math.max(a, b), yRoad, color, elevation);
      }
      // Centre dashes (skip very short connector segments and ends near junctions).
      if (edge.length > 14) {
        const dashColor = edge.name.includes('Boulevard') || edge.name.includes('Arterial') ? COLOR_YELLOW : COLOR_ROAD_WHITE;
        const width = 0.14;
        const y = yRoad + markingLift;
        for (let along = 3; along + 2.2 < edge.length - 2; along += 5.8) {
          addEdgeStrip(markingPositions, markingColors, null, edge, along, along + 2.4, -width, width, y, dashColor, elevation);
        }
      }

      // Lake causeway retaining walls and low pavement boundary kerbs.
      const chunks = Math.max(1, Math.ceil(edge.length / 4));
      for (let c = 0; c < chunks; c++) {
        const s0 = (edge.length * c) / chunks;
        const s1 = (edge.length * (c + 1)) / chunks;
        const sm = (s0 + s1) / 2;
        if (elevation) {
          for (const side of [-1, 1] as const) {
            const lat = side * (full + 0.015);
            const [p0x, p0z] = pointOnEdge(edge, s0, lat);
            const [pmx, pmz] = pointOnEdge(edge, sm, lat);
            const [p1x, p1z] = pointOnEdge(edge, s1, lat);
            if (
              !this.boundaryAllowed(p0x, p0z, edge) ||
              !this.boundaryAllowed(pmx, pmz, edge) ||
              !this.boundaryAllowed(p1x, p1z, edge)
            ) {
              continue;
            }
            const yaTop = this.sidewalkY + elevAt(p0x, p0z);
            const ybTop = this.sidewalkY + elevAt(p1x, p1z);
            const bottom = this.groundY - 0.06;
            if (Math.max(yaTop, ybTop) - bottom > 0.28) {
              pushVerticalQuad(boundaryPositions, boundaryColors, p0x, p0z, p1x, p1z, bottom, bottom, yaTop, ybTop, COLOR_RETAINING);
            }
          }
        }
        for (const side of [-1, 1] as const) {
          const [p0x, p0z] = pointOnEdge(edge, s0, side * (full + boundaryW + 0.02));
          const [pmx, pmz] = pointOnEdge(edge, sm, side * (full + boundaryW + 0.02));
          const [p1x, p1z] = pointOnEdge(edge, s1, side * (full + boundaryW + 0.02));
          if (
            !this.boundaryAllowed(pmx, pmz, edge) ||
            !this.boundaryAllowed(p0x, p0z, edge) ||
            !this.boundaryAllowed(p1x, p1z, edge)
          ) {
            continue;
          }
          const latInner = side * (full + 0.015);
          const latOuter = side * (full + boundaryW + 0.015);
          const [oax, oaz] = pointOnEdge(edge, s0, latOuter);
          const [obx, obz] = pointOnEdge(edge, s1, latOuter);
          const [iax, iaz] = pointOnEdge(edge, s0, latInner);
          const [ibx, ibz] = pointOnEdge(edge, s1, latInner);
          const baseO0 = this.sidewalkY + elevAt(oax, oaz);
          const baseO1 = this.sidewalkY + elevAt(obx, obz);
          const baseI0 = this.sidewalkY + elevAt(iax, iaz);
          const baseI1 = this.sidewalkY + elevAt(ibx, ibz);
          const topO0 = baseO0 + boundaryH;
          const topO1 = baseO1 + boundaryH;
          const topI0 = baseI0 + boundaryH;
          const topI1 = baseI1 + boundaryH;
          pushQuad(boundaryPositions, boundaryColors, null, oax, oaz, iax, iaz, obx, obz, ibx, ibz, topO0, topI0, topO1, topI1, COLOR_BOUNDARY, 5);
          pushVerticalQuad(boundaryPositions, boundaryColors, oax, oaz, obx, obz, baseO0, baseO1, topO0, topO1, COLOR_BOUNDARY);
          pushVerticalQuad(boundaryPositions, boundaryColors, iax, iaz, ibx, ibz, baseI0, baseI1, topI0, topI1, COLOR_BOUNDARY);
        }
      }
    }

    // Fill rounded joins at shared vertices of each traced road so widened
    // strips never expose wedge-shaped holes on bends.
    const pushFan = (
      positions: number[],
      colors: number[],
      uvs: number[],
      cx: number,
      cz: number,
      cy: number,
      radius: number,
      color: Color,
      elevation?: (x: number, z: number) => number,
    ): void => {
      const segments = 20;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * radius;
        const z0 = cz + Math.sin(a0) * radius;
        const x1 = cx + Math.cos(a1) * radius;
        const z1 = cz + Math.sin(a1) * radius;
        const y0 = cy + (elevation ? elevation(x0, z0) : 0);
        const y1 = cy + (elevation ? elevation(x1, z1) : 0);
        const e = elevation ? elevation(cx, cz) : 0;
        positions.push(cx, cy + e, cz, x1, y1, z1, x0, y0, z0);
        for (let k = 0; k < 3; k++) colors.push(color.r, color.g, color.b);
        uvs.push(cx / 5, cz / 5, x1 / 5, z1 / 5, x0 / 5, z0 / 5);
      }
    };
    const pushRing = (
      positions: number[],
      colors: number[],
      uvs: number[],
      cx: number,
      cz: number,
      cy: number,
      inner: number,
      outer: number,
      color: Color,
      elevation?: (x: number, z: number) => number,
    ): void => {
      const segments = 20;
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const ix0 = cx + Math.cos(a0) * inner;
        const iz0 = cz + Math.sin(a0) * inner;
        const ox0 = cx + Math.cos(a0) * outer;
        const oz0 = cz + Math.sin(a0) * outer;
        const ix1 = cx + Math.cos(a1) * inner;
        const iz1 = cz + Math.sin(a1) * inner;
        const ox1 = cx + Math.cos(a1) * outer;
        const oz1 = cz + Math.sin(a1) * outer;
        const e = (x: number, z: number): number => (elevation ? elevation(x, z) : 0);
        positions.push(
          ix0, cy + e(ix0, iz0), iz0,
          ix1, cy + e(ix1, iz1), iz1,
          ox1, cy + e(ox1, oz1), oz1,
          ix0, cy + e(ix0, iz0), iz0,
          ox1, cy + e(ox1, oz1), oz1,
          ox0, cy + e(ox0, oz0), oz0,
        );
        for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
        uvs.push(
          ix0 / 5, iz0 / 5, ix1 / 5, iz1 / 5, ox1 / 5, oz1 / 5,
          ix0 / 5, iz0 / 5, ox1 / 5, oz1 / 5, ox0 / 5, oz0 / 5,
        );
      }
    };
    for (let i = 0; i < this.edges.length - 1; i++) {
      const a = this.edges[i]!;
      const b = this.edges[i + 1]!;
      if (Math.hypot(a.bx - b.ax, a.bz - b.az) > 0.01) continue;
      if (a.id.replace(/-\d+$/, '') !== b.id.replace(/-\d+$/, '')) continue;
      const full = a.halfWidth + a.kerbWidth + a.sidewalkWidth;
      const lake = a.name === LAKE_ROAD_NAME;
      const elevation = lake ? (x: number, z: number): number => this.lakeElevationAt(x, z) : undefined;
      const yPave = paveBaseY + Math.min(a.index % 7, b.index % 7) * 0.00006 - 0.0004;
      const yRoad = this.roadY + Math.min(a.index % 5, b.index % 5) * 0.00022 - 0.0004;
      pushFan(pavementPositions, pavementColors, pavementUvs, a.bx, a.bz, yPave, full, COLOR_SIDEWALK, elevation);
      pushRing(pavementPositions, pavementColors, pavementUvs, a.bx, a.bz, yPave + 0.0003, a.halfWidth, full, COLOR_KERB, elevation);
      pushFan(roadPositions, roadColors, roadUvs, a.bx, a.bz, yRoad, a.halfWidth, COLOR_ASPHALT_MID, elevation);
    }

    // ---- Roundabout rings, islands and markings ----------------------------
    const ringPositions: number[] = [];
    const ringColors: number[] = [];
    const ringUvs: number[] = [];
    const ringPavePositions: number[] = [];
    const ringPaveColors: number[] = [];
    const ringPaveUvs: number[] = [];
    const segments = 56;
    for (const rb of ROUNDABOUTS) this.addRoundabout(rb, segments, ringPositions, ringColors, ringUvs, ringPavePositions, ringPaveColors, ringPaveUvs, markingPositions, markingColors, paveBaseY, markingLift);

    const roadMaterial = new MeshStandardMaterial({
      map: this.tarmacTexture ?? undefined,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0,
    });
    const roadGeo = new BufferGeometry();
    roadGeo.setAttribute('position', new BufferAttribute(new Float32Array(roadPositions), 3));
    roadGeo.setAttribute('color', new BufferAttribute(new Float32Array(roadColors), 3));
    roadGeo.setAttribute('uv', new BufferAttribute(new Float32Array(roadUvs), 2));
    roadGeo.computeVertexNormals();
    const roadMesh = new Mesh(roadGeo, roadMaterial);
    roadMesh.name = 'Asphalt';
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    const pavementMaterial = new MeshStandardMaterial({
      map: this.pavingTexture ?? undefined,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0,
    });
    const paveGeo = new BufferGeometry();
    const allPavePositions = [...pavementPositions, ...ringPavePositions];
    const allPaveColors = [...pavementColors, ...ringPaveColors];
    const allPaveUvs = [...pavementUvs, ...ringPaveUvs];
    paveGeo.setAttribute('position', new BufferAttribute(new Float32Array(allPavePositions), 3));
    paveGeo.setAttribute('color', new BufferAttribute(new Float32Array(allPaveColors), 3));
    paveGeo.setAttribute('uv', new BufferAttribute(new Float32Array(allPaveUvs), 2));
    paveGeo.computeVertexNormals();
    const pavementMesh = new Mesh(paveGeo, pavementMaterial);
    pavementMesh.name = 'Pavements';
    pavementMesh.receiveShadow = true;
    this.group.add(pavementMesh);

    // Roundabout asphalt ring + island paving use the same materials.
    const ringGeo = new BufferGeometry();
    ringGeo.setAttribute('position', new BufferAttribute(new Float32Array(ringPositions), 3));
    ringGeo.setAttribute('color', new BufferAttribute(new Float32Array(ringColors), 3));
    ringGeo.setAttribute('uv', new BufferAttribute(new Float32Array(ringUvs), 2));
    ringGeo.computeVertexNormals();
    const ringMesh = new Mesh(ringGeo, roadMaterial);
    ringMesh.name = 'RoundaboutRing';
    ringMesh.receiveShadow = true;
    this.group.add(ringMesh);

    const markingsMaterial = new MeshBasicMaterial({ vertexColors: true });
    const markingsGeo = new BufferGeometry();
    markingsGeo.setAttribute('position', new BufferAttribute(new Float32Array(markingPositions), 3));
    markingsGeo.setAttribute('color', new BufferAttribute(new Float32Array(markingColors), 3));
    const markingsMesh = new Mesh(markingsGeo, markingsMaterial);
    markingsMesh.name = 'RoadMarkings';
    this.group.add(markingsMesh);

    const boundaryGeo = new BufferGeometry();
    boundaryGeo.setAttribute('position', new BufferAttribute(new Float32Array(boundaryPositions), 3));
    boundaryGeo.setAttribute('color', new BufferAttribute(new Float32Array(boundaryColors), 3));
    boundaryGeo.computeVertexNormals();
    const boundaryMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0,
      side: DoubleSide,
    });
    const boundaryMesh = new Mesh(boundaryGeo, boundaryMat);
    boundaryMesh.name = 'BoundaryWalls';
    boundaryMesh.receiveShadow = true;
    this.group.add(boundaryMesh);

    // Roundabout central islands: paved island + green planter.
    for (const rb of ROUNDABOUTS) {
      const islandOuter = rb.radius - rb.halfWidth;
      const grassMat = new MeshStandardMaterial({ color: 0x6f9558, roughness: 1 });
      this.extraDisposables.push(grassMat);
      const islandGeo = new RingGeometry(Math.max(0.5, islandOuter - 3.2), islandOuter - 0.3, 40);
      islandGeo.rotateX(-Math.PI / 2);
      const islandMesh = new Mesh(islandGeo, grassMat);
      islandMesh.position.set(rb.x, this.roadY + 0.035, rb.z);
      islandMesh.receiveShadow = true;
      this.group.add(islandMesh);
      this.extraDisposables.push(islandGeo);
      const centreGeo = new CircleGeometry(Math.max(0.4, islandOuter - 3.2), 36);
      centreGeo.rotateX(-Math.PI / 2);
      const centreMat = new MeshStandardMaterial({ color: 0xd8c98f, roughness: 0.95 });
      this.extraDisposables.push(centreMat, centreGeo);
      const centreMesh = new Mesh(centreGeo, centreMat);
      centreMesh.position.set(rb.x, this.roadY + 0.04, rb.z);
      this.group.add(centreMesh);
    }
  }

  private addRoundabout(
    rb: RoundaboutDef,
    segments: number,
    ringPositions: number[],
    ringColors: number[],
    ringUvs: number[],
    ringPavePositions: number[],
    ringPaveColors: number[],
    ringPaveUvs: number[],
    markingPositions: number[],
    markingColors: number[],
    paveBaseY: number,
    markingLift: number,
  ): void {
    const pushRingStrip = (
      positions: number[],
      colors: number[] | null,
      uvs: number[] | null,
      rInner: number,
      rOuter: number,
      y: number,
      color: Color,
    ): void => {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        const c0 = Math.cos(a0);
        const s0 = Math.sin(a0);
        const c1 = Math.cos(a1);
        const s1 = Math.sin(a1);
        const ax = rb.x + c0 * rInner, az = rb.z + s0 * rInner;
        const bx = rb.x + c0 * rOuter, bz = rb.z + s0 * rOuter;
        const cx = rb.x + c1 * rInner, cz = rb.z + s1 * rInner;
        const dx = rb.x + c1 * rOuter, dz = rb.z + s1 * rOuter;
        positions.push(ax, y, az, cx, y, cz, bx, y, bz, bx, y, bz, cx, y, cz, dx, y, dz);
        if (colors) {
          for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
        }
        if (uvs) {
          for (const [px, pz] of [[ax, az], [cx, cz], [bx, bz], [bx, bz], [cx, cz], [dx, dz]]) {
            uvs.push(px / 5, pz / 5);
          }
        }
      }
    };
    const inner = rb.radius - rb.halfWidth;
    const outer = rb.radius + rb.halfWidth;
    const corridor = outer + rb.kerbWidth + rb.sidewalkWidth;
    const yPave = paveBaseY + 0.0004;
    const yRoad = this.roadY + 0.0014;
    pushRingStrip(ringPavePositions, ringPaveColors, ringPaveUvs, inner - rb.kerbWidth, corridor, yPave, COLOR_SIDEWALK);
    pushRingStrip(ringPavePositions, ringPaveColors, ringPaveUvs, inner - rb.kerbWidth, inner, yPave + 0.0003, COLOR_KERB);
    pushRingStrip(ringPositions, ringColors, ringUvs, inner, rb.radius, yRoad, COLOR_ASPHALT_MID);
    pushRingStrip(ringPositions, ringColors, ringUvs, rb.radius, outer, yRoad, COLOR_ASPHALT_CENTER);
    // Dashed centre circle.
    const yMark = yRoad + markingLift;
    const pulseCount = 28;
    for (let i = 0; i < pulseCount; i++) {
      const a0 = (i / pulseCount) * Math.PI * 2;
      const a1 = a0 + 0.11;
      const r0 = rb.radius - 0.09;
      const r1 = rb.radius + 0.09;
      const ax = rb.x + Math.cos(a0) * r0, az = rb.z + Math.sin(a0) * r0;
      const bx = rb.x + Math.cos(a0) * r1, bz = rb.z + Math.sin(a0) * r1;
      const cx = rb.x + Math.cos(a1) * r0, cz = rb.z + Math.sin(a1) * r0;
      const dx = rb.x + Math.cos(a1) * r1, dz = rb.z + Math.sin(a1) * r1;
      markingPositions.push(ax, yMark, az, cx, yMark, cz, bx, yMark, bz, bx, yMark, bz, cx, yMark, cz, dx, yMark, dz);
      for (let k = 0; k < 6; k++) markingColors.push(COLOR_ROAD_WHITE.r, COLOR_ROAD_WHITE.g, COLOR_ROAD_WHITE.b);
    }
  }
}
