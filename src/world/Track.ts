import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Side,
} from 'three';
import { CONFIG } from '../config';
import { clamp } from '../utils/MathUtils';
import type { Terrain } from './Terrain';

/**
 * Closed London-style street circuit, clockwise from the start/finish line.
 * The first point is the start line; the long south straight runs east (+X).
 */
export const TRACK_POINTS: readonly (readonly [number, number])[] = [
  [0, 58],
  [26, 58],
  [50, 58],
  [68, 52],
  [80, 38],
  [82, 18],
  [82, -12],
  [82, -36],
  [74, -53],
  [57, -64],
  [34, -66],
  [6, -66],
  [-26, -66],
  [-54, -65],
  [-72, -55],
  [-82, -36],
  [-82, -12],
  [-82, 14],
  [-82, 32],
  [-74, 48],
  [-62, 56],
];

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

const CORNER_SIGNS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const COLOR_ASPHALT_EDGE = new Color(0x3f4246);
const COLOR_ASPHALT_MID = new Color(0x4b4e52);
const COLOR_ASPHALT_CENTER = new Color(0x53565a);
const COLOR_KERB = new Color(0xc7c1b4);
const COLOR_SIDEWALK = new Color(0xaaa498);
const COLOR_YELLOW = new Color(0xd8b23e);
const COLOR_CHECK_WHITE = new Color(0xece8dd);
const COLOR_CHECK_DARK = new Color(0x1e2225);

const ASPHALT_OFFSETS = [-1, -0.94, -0.45, 0, 0.45, 0.94, 1] as const;
const ASPHALT_BANDS = [
  COLOR_ASPHALT_EDGE,
  COLOR_ASPHALT_MID,
  COLOR_ASPHALT_CENTER,
  COLOR_ASPHALT_CENTER,
  COLOR_ASPHALT_MID,
  COLOR_ASPHALT_EDGE,
] as const;

function hash01(value: number): number {
  const s = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Closed street circuit: spline centerline, asphalt ribbon, kerbs, pavements,
 * double yellow lines, start/finish line, and the nearest-point queries that
 * keep the car strictly inside the asphalt.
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

  private readonly curve: CatmullRomCurve3;
  private readonly centerline: Vector3[] = [];
  private readonly tangentScratch = new Vector3();

  // Scratch objects for allocation-free physics queries.
  private readonly contactCenter = createTrackPoint();
  private readonly cornerPoint = createTrackPoint();
  private readonly framePoint = new Vector3();
  private readonly frameTangent = new Vector3();

  constructor(terrain: Terrain) {
    this.group.name = 'Track';
    this.groundY = terrain.getHeightAt(0, 0);
    this.roadY = this.groundY + CONFIG.track.roadLift;
    this.sidewalkY = this.groundY + CONFIG.track.sidewalkLift;

    const controlPoints = TRACK_POINTS.map(([x, z]) => new Vector3(x, 0, z));
    this.curve = new CatmullRomCurve3(controlPoints, true, 'centripetal');
    this.curve.arcLengthDivisions = 1600;
    this.curve.updateArcLengths();
    this.totalLength = this.curve.getLength();

    const spaced = this.curve.getSpacedPoints(this.sampleCount);
    for (let i = 0; i < this.sampleCount; i++) {
      this.centerline.push(spaced[i]!.clone());
    }

    this.buildSurfaceMeshes();
  }

  /** World-space frame on the centerline offset sideways by `lateral` metres. */
  frameAt(progress: number, lateral: number, out: TrackFrame): void {
    const u = ((progress % 1) + 1) % 1;
    const p = this.curve.getPointAt(u, this.framePoint);
    const tangent = this.curve.getTangentAt(u, this.frameTangent);
    const length = Math.hypot(tangent.x, tangent.z) || 1;
    const tx = tangent.x / length;
    const tz = tangent.z / length;
    const rx = -tz;
    const rz = tx;
    out.x = p.x + rx * lateral;
    out.z = p.z + rz * lateral;
    out.tangentX = tx;
    out.tangentZ = tz;
    out.yaw = Math.atan2(tx, tz);
  }

  /** Closest point on the closed centerline. Mutates `out`; allocates nothing. */
  closestPoint(x: number, z: number, out: TrackPoint): void {
    const points = this.centerline;
    const count = this.sampleCount;
    let bestDistanceSq = Infinity;
    let bestIndex = 0;
    let bestT = 0;
    let bestX = 0;
    let bestZ = 0;

    for (let i = 0; i < count; i++) {
      const a = points[i]!;
      const b = points[i + 1 === count ? 0 : i + 1]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz || 1;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / lengthSq, 0, 1);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const ox = x - px;
      const oz = z - pz;
      const distanceSq = ox * ox + oz * oz;
      if (distanceSq < bestDistanceSq) {
        bestDistanceSq = distanceSq;
        bestIndex = i;
        bestT = t;
        bestX = px;
        bestZ = pz;
      }
    }

    let progress = (bestIndex + bestT) / count;
    if (progress >= 1) progress -= 1;
    if (progress < 0) progress += 1;

    const tangent = this.curve.getTangentAt(progress, this.tangentScratch);
    const length = Math.hypot(tangent.x, tangent.z) || 1;
    const tx = tangent.x / length;
    const tz = tangent.z / length;
    const rx = -tz;
    const rz = tx;

    out.x = bestX;
    out.z = bestZ;
    out.tangentX = tx;
    out.tangentZ = tz;
    out.rightX = rx;
    out.rightZ = rz;
    out.lateral = (x - bestX) * rx + (z - bestZ) * rz;
    out.progress = progress;
    out.distance = Math.sqrt(bestDistanceSq);
  }

  /**
   * Keeps every corner of the car inside the asphalt. Works in two passes so
   * curved sections stay tight, and writes progress/lateral data to `out`.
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

    for (let pass = 0; pass < 2; pass++) {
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

      // Moving toward +right fixes a left-side overhang, and vice versa.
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
    out.tangentYaw = Math.atan2(this.contactCenter.tangentX, this.contactCenter.tangentZ);
    out.cornerLateralMax = cornerLateralMax;
    out.correctedAmount = corrected;
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        if (Array.isArray(object.material)) {
          for (const material of object.material) material.dispose();
        } else {
          object.material.dispose();
        }
      }
    });
    this.group.removeFromParent();
    this.group.clear();
  }

  private buildSurfaceMeshes(): void {
    const count = this.sampleCount;
    const frames = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const point = this.centerline[i]!;
      const tangent = this.curve.getTangentAt(i / count, this.tangentScratch);
      const length = Math.hypot(tangent.x, tangent.z) || 1;
      const tx = tangent.x / length;
      const tz = tangent.z / length;
      frames[i * 4] = point.x;
      frames[i * 4 + 1] = point.z;
      frames[i * 4 + 2] = tx;
      frames[i * 4 + 3] = tz;
    }

    const pushRibbon = (
      positions: number[],
      colors: number[],
      offsetA: number,
      offsetB: number,
      y: number,
      baseColor: Color,
      variance: number,
      seed: number,
    ): void => {
      for (let i = 0; i < count; i++) {
        const j = i + 1 === count ? 0 : i + 1;
        const ia = i * 4;
        const ib = j * 4;
        const ax = frames[ia]!;
        const az = frames[ia + 1]!;
        const atx = frames[ia + 2]!;
        const atz = frames[ia + 3]!;
        const bx = frames[ib]!;
        const bz = frames[ib + 1]!;
        const btx = frames[ib + 2]!;
        const btz = frames[ib + 3]!;

        const arx = -atz;
        const arz = atx;
        const brx = -btz;
        const brz = btx;

        const a0x = ax + arx * offsetA;
        const a0z = az + arz * offsetA;
        const a1x = ax + arx * offsetB;
        const a1z = az + arz * offsetB;
        const b0x = bx + brx * offsetA;
        const b0z = bz + brz * offsetA;
        const b1x = bx + brx * offsetB;
        const b1z = bz + brz * offsetB;

        const tint = variance === 0 ? 1 : 1 + variance * (hash01(seed * 137.3 + i * 7.31) * 2 - 1);
        const r = baseColor.r * tint;
        const g = baseColor.g * tint;
        const b = baseColor.b * tint;

        // Upward winding: (a0, a1, b0), (a1, b1, b0).
        positions.push(a0x, y, a0z, a1x, y, a1z, b0x, y, b0z);
        positions.push(a1x, y, a1z, b1x, y, b1z, b0x, y, b0z);
        colors.push(r, g, b, r, g, b, r, g, b, r, g, b, r, g, b, r, g, b);
      }
    };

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

    const hw = this.halfWidth;
    const kerb = CONFIG.track.kerbWidth;
    const sidewalk = CONFIG.track.sidewalkWidth;

    // Asphalt: six gradient bands with subtle per-segment tonal variation.
    const roadPositions: number[] = [];
    const roadColors: number[] = [];
    for (let band = 0; band < ASPHALT_OFFSETS.length - 1; band++) {
      pushRibbon(
        roadPositions,
        roadColors,
        ASPHALT_OFFSETS[band]! * hw,
        ASPHALT_OFFSETS[band + 1]! * hw,
        this.roadY,
        ASPHALT_BANDS[band]!,
        0.055,
        band + 1,
      );
    }
    makeMesh('RoadAsphalt', roadPositions, roadColors, { vertexColors: true, roughness: 0.95 });

    // Raised pavements and kerb tops on both sides of the circuit.
    const pavementPositions: number[] = [];
    const pavementColors: number[] = [];
    const edges: readonly (readonly [number, number, number])[] = [
      [1, 1, 2],
      [-1, 3, 4],
    ];
    for (const [sign, kerbSeed, walkSeed] of edges) {
      const kerbA = Math.min(sign * hw, sign * (hw + kerb));
      const kerbB = Math.max(sign * hw, sign * (hw + kerb));
      pushRibbon(pavementPositions, pavementColors, kerbA, kerbB, this.sidewalkY, COLOR_KERB, 0.025, kerbSeed);
      const walkA = Math.min(sign * (hw + kerb), sign * (hw + kerb + sidewalk));
      const walkB = Math.max(sign * (hw + kerb), sign * (hw + kerb + sidewalk));
      pushRibbon(
        pavementPositions,
        pavementColors,
        walkA,
        walkB,
        this.sidewalkY,
        COLOR_SIDEWALK,
        0.035,
        walkSeed,
      );
    }
    makeMesh('Pavements', pavementPositions, pavementColors, { vertexColors: true, roughness: 0.95 });

    // Vertical kerb risers hide the lift between asphalt and pavement.
    const riserPositions: number[] = [];
    for (const sign of [-1, 1]) {
      const offset = sign * hw;
      for (let i = 0; i < count; i++) {
        const j = i + 1 === count ? 0 : i + 1;
        const ia = i * 4;
        const ib = j * 4;
        const arx = -frames[ia + 3]!;
        const arz = frames[ia + 2]!;
        const brx = -frames[ib + 3]!;
        const brz = frames[ib + 2]!;
        const ax = frames[ia]! + arx * offset;
        const az = frames[ia + 1]! + arz * offset;
        const bx = frames[ib]! + brx * offset;
        const bz = frames[ib + 1]! + brz * offset;
        riserPositions.push(
          ax, this.roadY, az, bx, this.roadY, bz, ax, this.sidewalkY, az,
          bx, this.roadY, bz, bx, this.sidewalkY, bz, ax, this.sidewalkY, az,
        );
      }
    }
    const riser = makeMesh('KerbFaces', riserPositions, null, {
      vertexColors: false,
      side: DoubleSide,
      roughness: 0.95,
    });
    (riser.material as MeshStandardMaterial).color.set(COLOR_KERB);
    riser.castShadow = false;

    // London double yellow lines along both kerbs.
    const markingPositions: number[] = [];
    const markingColors: number[] = [];
    const lineWidth = 0.075;
    const lineCenters = [hw - 0.48, hw - 0.63];
    for (const center of lineCenters) {
      for (const sign of [-1, 1]) {
        const a = sign * center - lineWidth / 2;
        const b = sign * center + lineWidth / 2;
        pushRibbon(
          markingPositions,
          markingColors,
          Math.min(a, b),
          Math.max(a, b),
          this.roadY + CONFIG.track.markingLift,
          COLOR_YELLOW,
          0.05,
          sign > 0 ? 11 : 12,
        );
      }
    }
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
