/**
 * Shared Riny Land city layout data. Pure numbers and small helpers so Track,
 * World, Streetscape and the landmark builders all agree on where roads,
 * plazas, gaps and reserved plots are.
 */

/** The curved southern boulevard: a semicircle hanging off the south street. */
export const CRESCENT = {
  cx: 0,
  cz: 55,
  radius: 42,
  halfWidth: 4.9,
  kerbWidth: 0.22,
  sidewalkWidth: 2.6,
  startAngle: 0,
  endAngle: Math.PI,
} as const;

export const CRESCENT_CORRIDOR_HALF =
  CRESCENT.halfWidth + CRESCENT.kerbWidth + CRESCENT.sidewalkWidth;

/** Angular trim where the crescent's pavements/markings meet the south street. */
export const CRESCENT_PAVE_TRIM = Math.asin(6.35 / (CRESCENT.radius - CRESCENT.halfWidth));

/** Openings in the south terrace row where the crescent meets the main street. */
export const CRESCENT_MOUTHS: ReadonlyArray<{ x: number; half: number }> = [
  { x: 41, half: 10.8 },
  { x: -41, half: 10.8 },
];

/** Buildings ringing the outside of the crescent face the road from this radius. */
export const CRESCENT_BLOCK_RADIUS = 54.4;
export const CRESCENT_BLOCK_START = 0.5;
export const CRESCENT_BLOCK_END = Math.PI - 0.5;

/** Paved town square in the central courtyard, open to the south street. */
export const TOWN_SQUARE = {
  minX: -19,
  maxX: 19,
  minZ: 8,
  maxZ: 39.4,
  entranceHalfWidth: 9,
  /** Promenade from the square through the terrace gap to the road edge. */
  entranceMaxZ: 49.2,
} as const;

/** Park strip north of the Town Hall, up to the north terrace backs. */
export const CENTRAL_PARK = {
  minX: -19,
  maxX: 19,
  minZ: -53,
  maxZ: -4,
} as const;

/** Row gaps along street edges, measured in metres along the edge. */
export interface RowGap {
  edgeIndex: number;
  side: -1 | 1;
  from: number;
  to: number;
}

/** South street (edge 11) runs west -> east at z = 55, starting at x = -70. */
const SOUTH_X_OFFSET = 70;

function southGap(side: -1 | 1, xCenter: number, half: number): RowGap {
  return {
    edgeIndex: 11,
    side,
    from: xCenter + SOUTH_X_OFFSET - half,
    to: xCenter + SOUTH_X_OFFSET + half,
  };
}

export const ROW_GAPS: readonly RowGap[] = [
  // Crescent mouths on the south side of the south street.
  ...CRESCENT_MOUTHS.map((mouth) => southGap(1, mouth.x, mouth.half)),
  // Town square entrance on the north side of the south street.
  southGap(-1, 0, TOWN_SQUARE.entranceHalfWidth),
  // North Avenue passes through the north street terraces (edge 5 runs 80 -> -80).
  { edgeIndex: 5, side: 1, from: 69.2, to: 90.8 },
  { edgeIndex: 5, side: -1, from: 69.2, to: 90.8 },
];

/** Sidewalk/kerb cuts on the north side of the north street at North Avenue. */
export const NORTH_PAVEMENT_CUTS: ReadonlyArray<{ x: number; half: number }> = [
  { x: 0, half: 10.2 },
];

/** Sidewalk/kerb cuts on the south side of the south street at the crescent mouths. */
export const SOUTH_PAVEMENT_CUTS: ReadonlyArray<{ x: number; half: number }> = CRESCENT_MOUTHS.map(
  (mouth) => ({ x: mouth.x, half: 10.2 }),
);

/** True when (x, z) lies on the town square or its entrance promenade. */
export function inTownSquare(x: number, z: number): boolean {
  if (x >= TOWN_SQUARE.minX && x <= TOWN_SQUARE.maxX && z >= TOWN_SQUARE.minZ && z <= TOWN_SQUARE.maxZ) {
    return true;
  }
  return (
    Math.abs(x) <= TOWN_SQUARE.entranceHalfWidth &&
    z > TOWN_SQUARE.maxZ &&
    z <= TOWN_SQUARE.entranceMaxZ
  );
}

export interface CrescentDistance {
  /** Distance from the crescent road centerline (clamped to the arc ends). */
  distance: number;
  /** Angle in the crescent's polar frame (radians). */
  angle: number;
  /** Radius from the crescent centre. */
  radius: number;
}

export function crescentDistanceAt(x: number, z: number, out: CrescentDistance): void {
  const dx = x - CRESCENT.cx;
  const dz = z - CRESCENT.cz;
  const radius = Math.hypot(dx, dz);
  let angle = Math.atan2(dz, dx);
  if (angle < CRESCENT.startAngle) {
    // Points north of the south street: nearest point is one of the two ends.
    angle = angle > -Math.PI / 2 ? CRESCENT.startAngle : CRESCENT.endAngle;
  }
  const onArc = dz >= 0;
  if (onArc) {
    out.distance = Math.abs(radius - CRESCENT.radius);
    out.angle = angle;
    out.radius = radius;
    return;
  }
  const ex = Math.cos(angle) * CRESCENT.radius + CRESCENT.cx;
  const ez = Math.sin(angle) * CRESCENT.radius + CRESCENT.cz;
  out.distance = Math.hypot(x - ex, z - ez);
  out.angle = angle;
  out.radius = radius;
}

export function createCrescentDistance(): CrescentDistance {
  return { distance: 0, angle: 0, radius: 0 };
}

/** Point on the crescent at polar angle `angle` and radial offset from centerline. */
export function crescentPoint(angle: number, radialOffset: number): { x: number; z: number } {
  const r = CRESCENT.radius + radialOffset;
  return { x: CRESCENT.cx + Math.cos(angle) * r, z: CRESCENT.cz + Math.sin(angle) * r };
}


// ---------------------------------------------------------------------------
// Expanded Riny Land (4x map area): outer ring boulevard, radial avenues,
// driveway links and new city districts.
// ---------------------------------------------------------------------------

export const OUTER_RING = {
  cx: 0,
  cz: 0,
  radius: 170,
  halfWidth: 6.2,
  kerbWidth: 0.22,
  sidewalkWidth: 3.0,
} as const;

/** Rectangular city limits: the playable map is a real city grid, not a circle. */
export const CITY_BOUNDS = {
  minX: -480,
  maxX: 480,
  minZ: -470,
  maxZ: 470,
} as const;

export interface CityBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** True when a point (with optional margin) lies inside the rectangular city limits. */
export function insideCity(x: number, z: number, margin = 0): boolean {
  return (
    x >= CITY_BOUNDS.minX + margin &&
    x <= CITY_BOUNDS.maxX - margin &&
    z >= CITY_BOUNDS.minZ + margin &&
    z <= CITY_BOUNDS.maxZ - margin
  );
}

/** Winding Riny River crossing the southern half of the city (east-west). */
export function riverZAt(x: number): number {
  return 202 + 24 * Math.sin((x + 60) / 95) + 8 * Math.sin(x / 38 + 0.8);
}

export const RIVER = {
  xMin: -476,
  xMax: 476,
  padRadius: 14,
  padBlend: 7,
  padStep: 14,
  padDepth: 1.8,
  waterOffset: -0.35,
  waterHalfWidth: 18.5,
  wallOffset: 16.5,
  wallThickness: 0.6,
  wallHeight: 1.25,
  wallSegmentLength: 9,
} as const;

export interface PondDef {
  id: string;
  name: string;
  x: number;
  z: number;
  r: number;
  /** Park label placed near the pond. */
  parkName: string;
}

/** Ponds across the expanded parks (plus the walled pond in Riny Park). */
export const PONDS: readonly PondDef[] = [
  { id: 'east-lake', name: 'East Lake', x: 300, z: -120, r: 18, parkName: 'EAST LAKE PARK' },
  { id: 'northwood-pond', name: 'Northwood Pond', x: -105, z: -315, r: 20, parkName: 'NORTHWOOD PARK' },
  { id: 'meadow-pond', name: 'Meadow Pond', x: -280, z: 250, r: 17, parkName: 'MEADOW PARK' },
];

export const POND_PAD_DEPTH = 1.8;
export const POND_WATER_OFFSET = -0.35;

export interface BridgeDef {
  id: string;
  x: number;
  z: number;
  axis: 'x' | 'z';
  halfLength: number;
  roadHalfWidth: number;
  sidewalkWidth: number;
  archHeight: number;
}

/** Three stone-arch bridges carrying South, East End and West End roads over the Riny River. */
export const BRIDGE_HALF_LENGTH = 34;
export const BRIDGE_ARCH_HEIGHT = 2.3;
export const BRIDGES: readonly BridgeDef[] = [
  { id: 'bridge-south-avenue', x: 0, z: riverZAt(0), axis: 'z', halfLength: BRIDGE_HALF_LENGTH, roadHalfWidth: 5.6, sidewalkWidth: 3.3, archHeight: BRIDGE_ARCH_HEIGHT },
  { id: 'bridge-east-end', x: 230, z: riverZAt(230), axis: 'z', halfLength: BRIDGE_HALF_LENGTH, roadHalfWidth: 5.0, sidewalkWidth: 3.2, archHeight: BRIDGE_ARCH_HEIGHT },
  { id: 'bridge-west-end', x: -230, z: riverZAt(-230), axis: 'z', halfLength: BRIDGE_HALF_LENGTH, roadHalfWidth: 5.0, sidewalkWidth: 3.2, archHeight: BRIDGE_ARCH_HEIGHT },
];

export function bridgeDeckHalf(bridge: BridgeDef): number {
  return bridge.roadHalfWidth + bridge.sidewalkWidth;
}

/** Arch height in metres at a distance `along` from the bridge centre. */
export function bridgeElevation(bridge: BridgeDef, along: number): number {
  const t = Math.max(-1, Math.min(1, along / bridge.halfLength));
  return bridge.archHeight * Math.pow(Math.max(0, 1 - t * t), 1.35);
}

/** Warehouse district road definitions (also referenced by layout/minimap/tests). */
export const WAREHOUSE_WAY = { z: 300, xMin: 25, xMax: 310, halfWidth: 5.0 } as const;
export const FOUNDRY_ROAD = { x: 260, zMin: 300, zMax: 386, halfWidth: 5.0 } as const;

export interface StraightRoadDef {
  id: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
}

/** Straight extra roads: 4 radial avenues + hospital / school / academy / park drives. */
export const EXTRA_STRAIGHTS: readonly StraightRoadDef[] = [
  { id: 'avenue-east', ax: 75.8, az: 55, bx: 448, bz: 55, halfWidth: 5.6, kerbWidth: 0.22, sidewalkWidth: 2.6 },
  { id: 'avenue-west', ax: -75.8, az: 55, bx: -448, bz: 55, halfWidth: 5.6, kerbWidth: 0.22, sidewalkWidth: 2.6 },
  { id: 'avenue-north', ax: 0, az: -75.8, bx: 0, bz: -448, halfWidth: 5.6, kerbWidth: 0.22, sidewalkWidth: 2.6 },
  { id: 'avenue-south', ax: 0, az: 97, bx: 0, bz: 448, halfWidth: 5.6, kerbWidth: 0.22, sidewalkWidth: 2.6 },
  { id: 'drive-hospital', ax: 125, az: 55, bx: 125, bz: 23, halfWidth: 4.2, kerbWidth: 0.2, sidewalkWidth: 2.2 },
  { id: 'drive-school', ax: -118, az: 55, bx: -118, bz: 19, halfWidth: 4.2, kerbWidth: 0.2, sidewalkWidth: 2.2 },
  { id: 'drive-academy', ax: 0, az: -112, bx: -29, bz: -112, halfWidth: 3.8, kerbWidth: 0.2, sidewalkWidth: 2.0 },
  { id: 'drive-park', ax: 0, az: -112, bx: 22, bz: -112, halfWidth: 3.4, kerbWidth: 0.2, sidewalkWidth: 2.0 },
  { id: 'warehouse-way', ax: WAREHOUSE_WAY.xMin, az: WAREHOUSE_WAY.z, bx: WAREHOUSE_WAY.xMax, bz: WAREHOUSE_WAY.z, halfWidth: WAREHOUSE_WAY.halfWidth, kerbWidth: 0.22, sidewalkWidth: 2.0 },
  { id: 'foundry-road', ax: FOUNDRY_ROAD.x, az: FOUNDRY_ROAD.zMin, bx: FOUNDRY_ROAD.x, bz: FOUNDRY_ROAD.zMax, halfWidth: FOUNDRY_ROAD.halfWidth, kerbWidth: 0.22, sidewalkWidth: 2.0 },
  // Rectilinear outer city grid (real-city blocks, no circular parkway).
  { id: 'north-cross', ax: -448, az: -230, bx: 448, bz: -230, halfWidth: 5.0, kerbWidth: 0.22, sidewalkWidth: 2.2 },
  { id: 'east-end', ax: 230, az: -420, bx: 230, bz: 300, halfWidth: 5.0, kerbWidth: 0.22, sidewalkWidth: 2.2 },
  { id: 'west-end', ax: -230, az: -420, bx: -230, bz: 440, halfWidth: 5.0, kerbWidth: 0.22, sidewalkWidth: 2.2 },
  { id: 'lake-road', ax: 230, az: -70, bx: 448, bz: -70, halfWidth: 5.0, kerbWidth: 0.22, sidewalkWidth: 2.2 },
];

export interface ArcRoadDef {
  id: string;
  cx: number;
  cz: number;
  radius: number;
  startAngle: number;
  endAngle: number;
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
  /** True for a closed ring (startAngle 0 -> 2π). */
  fullCircle: boolean;
}

export const EXTRA_ARCS: readonly ArcRoadDef[] = [
  {
    id: 'outer-ring',
    cx: OUTER_RING.cx,
    cz: OUTER_RING.cz,
    radius: OUTER_RING.radius,
    startAngle: 0,
    endAngle: Math.PI * 2,
    halfWidth: OUTER_RING.halfWidth,
    kerbWidth: OUTER_RING.kerbWidth,
    sidewalkWidth: OUTER_RING.sidewalkWidth,
    fullCircle: true,
  },
];


/** New landmark footprints in the expanded districts. */
export const HOSPITAL = { x: 126, z: 3, width: 42, depth: 22 } as const;
export const SCHOOL = { x: -120, z: 3, width: 34, depth: 20 } as const;
export const ACADEMY = { x: -43, z: -112, width: 26, depth: 16 } as const;
export const RINY_PARK = { minX: 21, maxX: 69, minZ: -153, maxZ: -103, centroidX: 45, centroidZ: -128, pondX: 48, pondZ: -129, pondR: 9.5 } as const;

/** Extra pedestrian forecourts at the hospital, school and academy (paved surface). */
export const PAVED_PLAZAS: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [
  { minX: 118, maxX: 134, minZ: 14, maxZ: 23 },
  { minX: -126, maxX: -114, minZ: 12, maxZ: 18 },
  { minX: -39.5, maxX: -20, minZ: -116.5, maxZ: -107.5 },
];

/** Signed straight-line distance from a point to a segment, plus arc-length parameter. */
export function distanceToSegment(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { distance: number; t: number; length: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return { distance: Math.hypot(x - ax, z - az), t: 0, length: 0 };
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (length * length)));
  const px = ax + dx * t;
  const pz = az + dz * t;
  return { distance: Math.hypot(x - px, z - pz), t, length };
}

/** Distance to a circular arc/ring centerline (clamped to the arc ends when not full). */
export function distanceToArc(
  x: number,
  z: number,
  arc: ArcRoadDef,
): number {
  const dx = x - arc.cx;
  const dz = z - arc.cz;
  const radius = Math.hypot(dx, dz);
  if (arc.fullCircle) return Math.abs(radius - arc.radius);
  let angle = Math.atan2(dz, dx);
  if (angle < 0) angle += Math.PI * 2;
  const start = ((arc.startAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const end = start + (arc.endAngle - arc.startAngle);
  let a = angle;
  if (a < start) a += Math.PI * 2;
  if (a <= end) return Math.abs(radius - arc.radius);
  const ea = Math.cos(start) * arc.radius + arc.cx;
  const ez = Math.sin(start) * arc.radius + arc.cz;
  const eb = Math.cos(end) * arc.radius + arc.cx;
  const ebz = Math.sin(end) * arc.radius + arc.cz;
  return Math.min(Math.hypot(x - ea, z - ez), Math.hypot(x - eb, z - ebz));
}
