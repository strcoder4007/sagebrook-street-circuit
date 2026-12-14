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
  Vector3,
  type Side,
} from 'three';
import { CONFIG } from '../config.ts';
import { clamp } from '../utils/MathUtils.ts';
import type { Terrain } from './Terrain.ts';

/**
 * Grid circuit corners in clockwise driving order. Every street is horizontal
 * or vertical, so the route reads as a London street grid instead of an oval.
 * The start/finish line sits mid-way along the south street (C11 → C0).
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

export interface TrackPoint {
  x: number;
  z: number;
  tangentX: number;
  tangentZ: number;
  rightX: number;
  rightZ: number;
  /** Signed metres from the centerline along the right vector. */
  lateral: number;
  /** Normalised [0, 1) progress around the loop. */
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

export interface RoadContact {
  progress: number;
  lateral: number;
  tangentX: number;
  tangentZ: number;
  /** Road right vector in world XZ. */
  rightX: number;
  rightZ: number;
  tangentYaw: number;
  /** Largest absolute lateral offset of any of the car's four corners. */
  cornerLateralMax: number;
  /** Total metres the car centre had to be pushed back onto the road this step. */
  correctedAmount: number;
}

export function createRoadContact(): RoadContact {
  return {
    progress: 0,
    lateral: 0,
    tangentX: 0,
    tangentZ: 1,
    rightX: -1,
    rightZ: 0,
    tangentYaw: 0,
    cornerLateralMax: 0,
    correctedAmount: 0,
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

/** A physical street between two grid corners (used for rows, lamps and trees). */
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

/** A 90° turn on the route, used by rival AI to plan corner braking. */
export interface RouteCorner {
  progress: number;
  /** +1 = left turn, -1 = right turn. */
  turnSign: number;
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

const CORNER_SIGNS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const COLOR_ASPHALT_EDGE = new Color(0x44474b);
const COLOR_ASPHALT_MID = new Color(0x4c4f53);
const COLOR_ASPHALT_CENTER = new Color(0x525559);
const COLOR_KERB = new Color(0xc7c1b4);
const COLOR_SIDEWALK = new Color(0xaaa498);
const COLOR_YELLOW = new Color(0xd8b23e);
const COLOR_CHECK_WHITE = new Color(0xece8dd);
const COLOR_CHECK_DARK = new Color(0x1e2225);

function hash01(value: number): number {
  const s = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function createTarmacTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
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
  // Soft aggregate streaks for a low-key tarmac grain.
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(90, 90, 90, ${0.05 + random() * 0.06})`;
    ctx.fillRect(0, Math.floor(random() * 128), 128, 1 + Math.floor(random() * 2));
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Orthogonal grid street circuit. The physics centerline is 13 straight
 * segments starting at the start/finish line; the road mesh is built from the
 * 12 physical grid streets plus non-overlapping square corner junctions.
 */
export class Track {
  readonly group = new Group();
  readonly halfWidth = CONFIG.track.halfWidth;
  readonly totalLength: number;
  readonly sampleCount = CONFIG.track.sampleCount;
  /** Terrain height under the flat town pad. */
  readonly groundY: number;
  readonly roadY: number;
  readonly sidewalkY: number;
  /** 12 physical streets between grid corners (C_i → C_{i+1}). */
  readonly edges: StreetEdge[] = [];
  /** The 12 right-angle corners in driving order starting at C0. */
  readonly routeCorners: RouteCorner[] = [];

  private readonly segments: TrackSegment[] = [];
  private readonly contactCenter = createTrackPoint();
  private readonly cornerPoint = createTrackPoint();
  private tarmacTexture: CanvasTexture | null = null;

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

    const edgeCount = this.edges.length;
    for (let i = 0; i < edgeCount; i++) {
      const incoming = this.edges[(i - 1 + edgeCount) % edgeCount]!;
      const outgoing = this.edges[i]!;
      const turnsLeft = outgoing.dirX * incoming.rightX + outgoing.dirZ * incoming.rightZ < 0;
      this.routeCorners.push({
        progress: this.segments[i + 1]!.cumulative / this.totalLength,
        turnSign: turnsLeft ? 1 : -1,
      });
    }

    this.buildSurfaceMeshes();
  }

  /** Small per-street pavement lift avoids z-fighting where corner strips meet. */
  sidewalkYForEdge(edgeIndex: number): number {
    return this.sidewalkY + (edgeIndex % 5) * 0.0016;
  }

  /** World-space frame at a normalised progress and lateral offset. */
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

  /** Closest point on the grid centerline. Mutates `out`; allocates nothing. */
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

  /** Shortest distance from (x, z) to the street centerline. */
  distanceToCenterline(x: number, z: number): number {
    this.closestPoint(x, z, this.cornerPoint);
    return this.cornerPoint.distance;
  }

  /**
   * Keeps every corner of the car inside the asphalt. Works in two passes so
   * the four corners stay tight even through 90° grid junctions.
   */
  constrainVehicle(
    position: Vector3,
    yaw: number,
    halfWidth: number,
    halfLength: number,
    out: RoadContact,
  ): void {
    const limit = this.halfWidth - CONFIG.track.edgeMargin;
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    let corrected = 0;

    this.closestPoint(position.x, position.z, this.contactCenter);

    for (let pass = 0; pass < 3; pass++) {
      let excessRight = 0;
      let excessLeft = 0;
      for (let k = 0; k < 4; k++) {
        const sx = CORNER_SIGNS[k]![0] * halfWidth;
        const sz = CORNER_SIGNS[k]![1] * halfLength;
        const cx = position.x + cosYaw * sx + sinYaw * sz;
        const cz = position.z - sinYaw * sx + cosYaw * sz;
        this.closestPoint(cx, cz, this.cornerPoint);
        const lateral = this.cornerPoint.lateral;
        if (lateral > limit) excessRight = Math.max(excessRight, lateral - limit);
        else if (lateral < -limit) excessLeft = Math.max(excessLeft, -limit - lateral);
      }

      const shift = excessLeft - excessRight;
      if (Math.abs(shift) < 1e-5) break;
      position.x += this.contactCenter.rightX * shift;
      position.z += this.contactCenter.rightZ * shift;
      corrected += Math.abs(shift);
      this.closestPoint(position.x, position.z, this.contactCenter);
    }

    let cornerLateralMax = 0;
    for (let k = 0; k < 4; k++) {
      const sx = CORNER_SIGNS[k]![0] * halfWidth;
      const sz = CORNER_SIGNS[k]![1] * halfLength;
      const cx = position.x + cosYaw * sx + sinYaw * sz;
      const cz = position.z - sinYaw * sx + cosYaw * sz;
      this.closestPoint(cx, cz, this.cornerPoint);
      cornerLateralMax = Math.max(cornerLateralMax, Math.abs(this.cornerPoint.lateral));
    }

    out.progress = this.contactCenter.progress;
    out.lateral = this.contactCenter.lateral;
    out.tangentX = this.contactCenter.tangentX;
    out.tangentZ = this.contactCenter.tangentZ;
    out.rightX = this.contactCenter.rightX;
    out.rightZ = this.contactCenter.rightZ;
    out.tangentYaw = Math.atan2(this.contactCenter.tangentX, this.contactCenter.tangentZ);
    out.cornerLateralMax = cornerLateralMax;
    out.correctedAmount = corrected;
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
    this.tarmacTexture = null;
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
    // Progress 0 is the start/finish line, which sits inside the south street (edge 11).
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

    this.tarmacTexture = createTarmacTexture();
    const roadPositions: number[] = [];
    const roadColors: number[] = [];
    const roadUvs: number[] = [];
    const pavementPositions: number[] = [];
    const pavementColors: number[] = [];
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
      colorB?: Color,
    ): void => {
      // a/b are left/right at the start, c/d are left/right at the end.
      positions.push(
        ax, y, az, bx, y, bz, cx, y, cz,
        bx, y, bz, dx, y, dz, cx, y, cz,
      );
      if (colors) {
        const c0 = color;
        const c1 = colorB ?? color;
        // vertices: a, b, c, b, d, c
        colors.push(
          c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c0.r, c0.g, c0.b,
          c1.r, c1.g, c1.b, c1.r, c1.g, c1.b, c0.r, c0.g, c0.b,
        );
      }
      if (uvs) {
        for (const [x, z] of [
          [ax, az], [bx, bz], [cx, cz],
          [bx, bz], [dx, dz], [cx, cz],
        ]) {
          uvs.push(x / 3.2, z / 3.2);
        }
      }
    };

    const offsetPoint = (
      originX: number,
      originZ: number,
      dirX: number,
      dirZ: number,
      rightX: number,
      rightZ: number,
      along: number,
      lateral: number,
    ): [number, number] => [
      originX + dirX * along + rightX * lateral,
      originZ + dirZ * along + rightZ * lateral,
    ];

    const addStrip = (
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
      seed: number,
      variance: number,
    ): void => {
      const [ax, az] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, from, lateralA);
      const [bx, bz] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, from, lateralB);
      const [cx, cz] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, to, lateralA);
      const [dx, dz] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, to, lateralB);
      const tint = 1 + variance * (hash01(seed * 37.7 + edge.index * 11.3) * 2 - 1);
      const shaded = color.clone().multiplyScalar(tint);
      pushQuad(positions, colors, uvs, ax, az, bx, bz, cx, cz, dx, dz, y, shaded);
    };

    // ---- Asphalt: non-overlapping strips + square junction pads ------------
    const roadBands: readonly (readonly [number, Color])[] = [
      [-1, COLOR_ASPHALT_EDGE],
      [-0.45, COLOR_ASPHALT_MID],
      [0, COLOR_ASPHALT_CENTER],
      [0.45, COLOR_ASPHALT_MID],
      [1, COLOR_ASPHALT_EDGE],
    ];
    for (const edge of this.edges) {
      for (let band = 0; band < roadBands.length - 1; band++) {
        const color = roadBands[band]![1];
        addStrip(
          roadPositions,
          roadColors,
          roadUvs,
          edge,
          hw,
          edge.length - hw,
          roadBands[band]![0] * hw,
          roadBands[band + 1]![0] * hw,
          this.roadY,
          color,
          band + 1,
          0.025,
        );
      }
    }
    // Junction pads at all 12 corners and at the straight start-line joint.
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
        vx - hw, vz - hw, vx + hw, vz - hw, vx - hw, vz + hw, vx + hw, vz + hw,
        this.roadY, color,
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

    // ---- Pavements and kerb tops (both sides of every physical street) -----
    for (const edge of this.edges) {
      const lift = edgeLift(edge.index);
      for (const side of [-1, 1]) {
        const kerbA = Math.min(side * hw, side * (hw + kerb));
        const kerbB = Math.max(side * hw, side * (hw + kerb));
        addStrip(
          pavementPositions, pavementColors, null,
          edge, 0, edge.length, kerbA, kerbB,
          this.sidewalkY + lift, COLOR_KERB, edge.index * 2 + (side > 0 ? 1 : 0), 0.018,
        );
        const walkA = Math.min(side * (hw + kerb), side * (hw + sidewalkWidth));
        const walkB = Math.max(side * (hw + kerb), side * (hw + sidewalkWidth));
        addStrip(
          pavementPositions, pavementColors, null,
          edge, 0, edge.length, walkA, walkB,
          this.sidewalkY + lift, COLOR_SIDEWALK, edge.index * 2 + (side > 0 ? 2 : 3), 0.03,
        );
      }
    }

    // ---- Kerb risers: along road strips and around each junction pad -------
    const pushRiser = (x1: number, z1: number, x2: number, z2: number, top: number): void => {
      riserPositions.push(
        x1, this.roadY, z1, x2, this.roadY, z2, x1, top, z1,
        x2, this.roadY, z2, x2, top, z2, x1, top, z1,
      );
    };
    for (const edge of this.edges) {
      const top = this.sidewalkY + edgeLift(edge.index);
      for (const side of [-1, 1]) {
        const [x1, z1] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, hw, side * hw);
        const [x2, z2] = offsetPoint(edge.ax, edge.az, edge.dirX, edge.dirZ, edge.rightX, edge.rightZ, edge.length - hw, side * hw);
        pushRiser(x1, z1, x2, z2, top);
      }
    }
    for (const [vx, vz] of joints) {
      pushRiser(vx - hw, vz - hw, vx + hw, vz - hw, this.sidewalkY);
      pushRiser(vx + hw, vz - hw, vx + hw, vz + hw, this.sidewalkY);
      pushRiser(vx + hw, vz + hw, vx - hw, vz + hw, this.sidewalkY);
      pushRiser(vx - hw, vz + hw, vx - hw, vz - hw, this.sidewalkY);
    }

    // ---- London double yellow lines along every street ---------------------
    const lineWidth = 0.075;
    const lineCenters = [hw - 0.48, hw - 0.63];
    for (const edge of this.edges) {
      for (const center of lineCenters) {
        for (const side of [-1, 1]) {
          const a = side * center - lineWidth / 2;
          const b = side * center + lineWidth / 2;
          addStrip(
            markingPositions, markingColors, null,
            edge, hw + 0.55, edge.length - hw - 0.55,
            Math.min(a, b), Math.max(a, b),
            this.roadY + CONFIG.track.markingLift, COLOR_YELLOW,
            side > 0 ? 5 : 6, 0.04,
          );
        }
      }
    }

    const makeMesh = (
      name: string,
      positions: number[],
      colors: number[] | null,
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
      geometry.computeVertexNormals();
      const material = new MeshStandardMaterial({
        vertexColors: options.vertexColors,
        color: options.vertexColors ? 0xffffff : (options.color ?? 0xffffff),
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

    makeMesh('Pavements', pavementPositions, pavementColors, { vertexColors: true, roughness: 0.95 });

    const risers = makeMesh('KerbFaces', riserPositions, null, {
      vertexColors: false,
      color: COLOR_KERB.getHex(),
      side: DoubleSide,
      roughness: 0.95,
      receiveShadow: false,
    });
    risers.castShadow = false;

    const markings = makeMesh('YellowLines', markingPositions, markingColors, {
      vertexColors: true,
      roughness: 0.85,
      receiveShadow: false,
    });
    markings.castShadow = false;
    markings.renderOrder = 1;

    this.buildStartLine();
  }

  private buildStartLine(): void {
    const hw = this.halfWidth;
    const frame = createTrackFrame();
    this.frameAt(0, 0, frame);
    const rx = -frame.tangentZ;
    const rz = frame.tangentX;
    const columns = 14;
    const rows = 2;
    const lateralMargin = 0.28;
    const cellLateral = (hw * 2 - lateralMargin * 2) / columns;
    const cellLong = 0.46;
    const y = this.roadY + CONFIG.track.markingLift + 0.004;

    const positions: number[] = [];
    const colors: number[] = [];
    const point = (lateral: number, along: number): [number, number] => [
      frame.x + rx * lateral + frame.tangentX * along,
      frame.z + rz * lateral + frame.tangentZ * along,
    ];

    for (let row = 0; row < rows; row++) {
      const s0 = (row - 1) * cellLong;
      const s1 = row * cellLong;
      for (let col = 0; col < columns; col++) {
        const l0 = -hw + lateralMargin + col * cellLateral;
        const l1 = l0 + cellLateral;
        const [a0x, a0z] = point(l0, s0);
        const [a1x, a1z] = point(l1, s0);
        const [b0x, b0z] = point(l0, s1);
        const [b1x, b1z] = point(l1, s1);
        const color = (row + col) % 2 === 0 ? COLOR_CHECK_WHITE : COLOR_CHECK_DARK;
        positions.push(a0x, y, a0z, a1x, y, a1z, b0x, y, b0z);
        positions.push(a1x, y, a1z, b1x, y, b1z, b0x, y, b0z);
        for (let v = 0; v < 6; v++) colors.push(color.r, color.g, color.b);
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
    geometry.computeVertexNormals();
    const material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0,
      flatShading: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = 'StartFinishLine';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }
}
