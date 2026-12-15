/**
 * Shared Riny Land city layout data, traced from the reference street map
 * (2496 x 1450 px screenshot mapped onto the world rectangle).
 *
 * Pixel helpers keep the layout traceable: world X = (px - 1248) * MAP_SCALE,
 * world Z = (py - 725) * MAP_SCALE. X is east, Z is south.
 */

export const MAP_SCALE = 0.561;
export const MAP_CENTER_X = 1248;
export const MAP_CENTER_Y = 725;
export const MAP_WIDTH_PX = 2496;
export const MAP_HEIGHT_PX = 1450;

export function mapX(px: number): number {
  return (px - MAP_CENTER_X) * MAP_SCALE;
}

export function mapZ(py: number): number {
  return (py - MAP_CENTER_Y) * MAP_SCALE;
}

/** Rectangular city limits: real-city map rectangle, not a circle. */
export const CITY_BOUNDS = {
  minX: -700,
  maxX: 700,
  minZ: -407,
  maxZ: 407,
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

export interface StraightRoadDef {
  id: string;
  /** Road name for display/tests. */
  name: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
}

interface RoadStyle {
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
}

const LOCAL: RoadStyle = { halfWidth: 4.9, kerbWidth: 0.2, sidewalkWidth: 1.4 };
const ARTERIAL: RoadStyle = { halfWidth: 5.2, kerbWidth: 0.22, sidewalkWidth: 2.0 };

type Pixel = readonly [number, number];

interface RoadTrace {
  id: string;
  name: string;
  points: readonly Pixel[];
  style?: RoadStyle;
}

const ROAD_TRACES: readonly RoadTrace[] = [
  // ---- West edge, north arterial and east spine ---------------------------
  {
    id: 'west-spine-north',
    name: 'West Edge Road',
    points: [[134, 0], [131, 250], [128, 500], [123, 800], [119, 1100], [118, 1240], [122, 1275]],
  },
  { id: 'west-spine-south', name: 'West Edge Road', points: [[122, 1329], [121, 1450]] },
  {
    id: 'top-arterial',
    name: 'NHAI Arterial Road',
    points: [[134, 22], [300, 25], [450, 33], [516, 35], [700, 43], [900, 49], [1100, 53], [1300, 60], [1500, 66], [1620, 67], [1690, 72], [1713, 88], [1724, 120]],
    style: ARTERIAL,
  },
  {
    id: 'east-spine',
    name: 'East Cross Road',
    points: [[1724, 120], [1725, 300], [1725, 450], [1723, 604], [1720, 707], [1714, 835], [1713, 1000], [1710, 1183], [1716, 1313], [1727, 1450]],
    style: ARTERIAL,
  },
  { id: 'north-stub-1', name: 'North Lane 1', points: [[275, 0], [275, 25]] },
  { id: 'north-stub-2', name: 'North Lane 2', points: [[465, 0], [465, 33]] },
  { id: 'north-stub-3', name: 'North Lane 3', points: [[671, 0], [671, 41]] },

  // ---- Atharav Park loop and West Spine -----------------------------------
  { id: 'atharav-lane-top', name: 'Atharav Lane', points: [[220, 232], [272, 256], [345, 270]] },
  { id: 'atharav-west', name: 'Atharav Lane', points: [[345, 270], [340, 450], [335, 568]] },
  { id: 'atharav-south', name: 'Atharav Lane', points: [[335, 568], [420, 568], [507, 565]] },
  {
    id: 'west-spine-upper',
    name: 'West Spine Road',
    points: [[516, 35], [512, 240], [507, 400], [505, 565], [505, 651]],
  },
  {
    id: 'west-spine-lower',
    name: 'West Spine Road',
    points: [[505, 724], [507, 980], [512, 1180], [514, 1290]],
  },

  // ---- Janta, Singh and Cluster 4 blocks ----------------------------------
  { id: 'janta-top', name: 'Janta Park Road', points: [[722, 228], [810, 228], [897, 228]] },
  { id: 'janta-left', name: 'Janta Park Road', points: [[722, 228], [722, 350], [722, 550]] },
  {
    id: 'janta-right',
    name: 'Janta Park Road',
    points: [[897, 46], [897, 228], [895, 300], [892, 400], [888, 520], [887, 557]],
  },
  {
    id: 'singh-left',
    name: 'Singh Park Road',
    points: [[1058, 52], [1063, 150], [1068, 240], [1069, 330], [1066, 450], [1066, 573]],
  },
  { id: 'singh-top', name: 'Singh Park Road', points: [[1068, 236], [1152, 236], [1236, 236]] },
  {
    id: 'singh-right',
    name: 'Singh Park Road',
    points: [[1236, 236], [1239, 400], [1240, 520], [1240, 573], [1243, 590]],
  },
  { id: 'singh-bottom', name: 'Singh Park Road', points: [[1066, 573], [1150, 573], [1240, 573]] },
  { id: 'cluster4-top', name: 'Cluster 4 Road', points: [[1409, 243], [1477, 243], [1546, 243]] },
  {
    id: 'cluster4-left',
    name: 'Cluster 4 Road',
    points: [[1409, 243], [1406, 360], [1404, 500], [1401, 597], [1400, 611]],
  },
  {
    id: 'cluster4-right',
    name: 'Cluster 4 Road',
    points: [[1542, 67], [1545, 160], [1546, 300], [1546, 450], [1546, 611]],
  },
  { id: 'cluster4-bottom', name: 'Cluster 4 Road', points: [[1406, 583], [1476, 583], [1546, 583]] },

  // ---- Lalji, Durga, Bahubali and Cluster 5 loops -------------------------
  { id: 'lalji-left', name: 'Lalji Park Road', points: [[332, 784], [330, 900], [327, 1000], [330, 1090]] },
  { id: 'lalji-top', name: 'Lalji Park Road', points: [[332, 784], [420, 784], [505, 784]] },
  { id: 'lalji-bottom', name: 'Lalji Park Road', points: [[330, 1090], [420, 1090], [508, 1090]] },
  { id: 'durga-left', name: 'Durga Park Road', points: [[714, 744], [714, 900], [714, 1112]] },
  { id: 'durga-top', name: 'Durga Park Road', points: [[707, 744], [800, 744], [886, 744]] },
  {
    id: 'durga-right',
    name: 'Durga Park Road',
    points: [[886, 744], [886, 900], [883, 1000], [881, 1112], [876, 1295]],
  },
  { id: 'durga-bottom', name: 'Durga Park Road', points: [[714, 1112], [800, 1112], [886, 1112]] },
  {
    id: 'bahubali-left',
    name: 'Bahubali Park Road',
    points: [[1050, 746], [1050, 900], [1046, 1000], [1046, 1117], [1047, 1200], [1048, 1295]],
  },
  { id: 'bahubali-top', name: 'Bahubali Park Road', points: [[1050, 746], [1140, 746], [1228, 746]] },
  { id: 'bahubali-right', name: 'Bahubali Park Road', points: [[1228, 746], [1228, 900], [1230, 1000], [1228, 1117]] },
  { id: 'cluster5-left', name: 'Cluster 5 Road', points: [[1398, 771], [1392, 900], [1386, 1000], [1383, 1117]] },
  { id: 'cluster5-top', name: 'Cluster 5 Road', points: [[1398, 771], [1460, 771], [1540, 771]] },
  {
    id: 'cluster5-right',
    name: 'Cluster 5 Road',
    points: [[1540, 725], [1538, 850], [1535, 950], [1532, 1030], [1530, 1117], [1528, 1200], [1526, 1295]],
  },
  { id: 'mid-lower', name: 'Bahubali South Road', points: [[1040, 1110], [1150, 1114], [1300, 1117], [1420, 1118], [1530, 1119]] },

  // ---- Southern main boulevard (two carriageways) --------------------------
  {
    id: 'main-upper',
    name: 'Main Boulevard Eastbound',
    points: [[0, 1277], [100, 1279], [200, 1283], [300, 1286], [450, 1289], [700, 1294], [1000, 1297], [1200, 1300], [1450, 1303], [1600, 1308], [1725, 1314], [1900, 1320], [2050, 1325], [2147, 1328], [2225, 1326]],
    style: ARTERIAL,
  },
  {
    id: 'main-lower',
    name: 'Main Boulevard Westbound',
    points: [[0, 1326], [250, 1325], [450, 1326], [700, 1331], [1000, 1336], [1200, 1340], [1450, 1344], [1600, 1347], [1725, 1352], [1900, 1368], [2050, 1373], [2150, 1376], [2207, 1376]],
    style: ARTERIAL,
  },
  { id: 'south-spine', name: 'School Road', points: [[2207, 1326], [2206, 1380], [2207, 1450]] },
  { id: 'south-west-loop', name: 'South West Lane', points: [[217, 1328], [217, 1380], [230, 1396], [330, 1398], [345, 1415], [348, 1450]] },

  // ---- East residential colony --------------------------------------------
  {
    id: 'colony-north-loop',
    name: 'Colony North Road',
    points: [[1725, 371], [1900, 372], [2147, 375], [2300, 381], [2440, 384], [2452, 398], [2452, 500], [2451, 615], [2440, 617]],
  },
  { id: 'colony-middle', name: 'Colony Middle Road', points: [[1725, 604], [1958, 603], [2200, 605], [2440, 612]] },
  { id: 'colony-east-stub', name: 'East Exit Lane', points: [[2445, 622], [2496, 632]] },
  { id: 'colony-south-loop', name: 'Colony South Road', points: [[1724, 486], [1950, 487], [2250, 490], [2440, 496], [2452, 500]] },
  { id: 'colony-v1958', name: 'Henry Harvin Lane', points: [[1958, 487], [1958, 545], [1958, 603]] },
  { id: 'colony-v2250', name: 'Colony Lane', points: [[2250, 490], [2250, 545], [2250, 604]] },
  { id: 'vrinda-left', name: 'Vrindavani Park Road', points: [[1883, 22], [1883, 121], [1883, 371]] },
  { id: 'vrinda-top', name: 'Vrindavani Park Road', points: [[1883, 121], [1950, 121], [2015, 122], [2029, 136]] },
  { id: 'vrinda-right', name: 'Vrindavani Park Road', points: [[2029, 130], [2029, 250], [2029, 371]] },
  { id: 'vrinda-cross', name: 'Vrindavani Park Road', points: [[2029, 246], [2090, 246], [2147, 246]] },
  { id: 'vrinda-east', name: 'Vrindavani Park Road', points: [[2147, 160], [2147, 250], [2147, 375]] },
  {
    id: 'colony-h707',
    name: 'Bakery Colony Road',
    points: [[1720, 707], [1950, 707], [2180, 707], [2240, 710], [2265, 700], [2280, 680], [2283, 650], [2283, 604]],
  },
  { id: 'colony-h835', name: 'Colony Road 3', points: [[1714, 835], [1950, 835], [2180, 835]] },
  { id: 'colony-h954', name: 'Colony Road 4', points: [[1846, 954], [1950, 954], [2181, 954]] },
  { id: 'colony-h1070', name: 'Colony Road 5', points: [[1713, 1070], [1950, 1070], [2184, 1070]] },
  { id: 'colony-v16', name: 'Colony East Road', points: [[2180, 707], [2180, 835], [2181, 954], [2184, 1070], [2190, 1130], [2193, 1183]] },
  { id: 'colony-v17', name: 'Malhar Park Road', points: [[1846, 835], [1846, 950], [1841, 1070]] },
  {
    id: 'colony-h1183',
    name: 'Colony South Road',
    points: [[1713, 1183], [1950, 1183], [2200, 1183], [2250, 1183], [2265, 1195], [2270, 1220], [2272, 1260], [2268, 1290], [2250, 1310], [2225, 1326]],
  },
];

function buildRoads(): StraightRoadDef[] {
  const roads: StraightRoadDef[] = [];
  for (const trace of ROAD_TRACES) {
    const style = trace.style ?? LOCAL;
    for (let i = 0; i < trace.points.length - 1; i++) {
      const [ax, az] = trace.points[i]!;
      const [bx, bz] = trace.points[i + 1]!;
      roads.push({
        id: `${trace.id}-${i}`,
        name: trace.name,
        ax: mapX(ax),
        az: mapZ(az),
        bx: mapX(bx),
        bz: mapZ(bz),
        halfWidth: style.halfWidth,
        kerbWidth: style.kerbWidth,
        sidewalkWidth: style.sidewalkWidth,
      });
    }
  }
  return roads;
}

/** Every straight road segment in the city (world coordinates). */
export const ROADS: readonly StraightRoadDef[] = buildRoads();

export interface RoundaboutDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Centerline radius of the circulating ring road. */
  radius: number;
  halfWidth: number;
  kerbWidth: number;
  sidewalkWidth: number;
}

/** The roundabout at the south-west junction of the main boulevard. */
export const ROUNDABOUTS: readonly RoundaboutDef[] = [
  {
    id: 'west-roundabout',
    name: 'West Roundabout',
    x: mapX(122),
    z: mapZ(1302),
    radius: 27 * MAP_SCALE,
    halfWidth: 5.0,
    kerbWidth: 0.22,
    sidewalkWidth: 1.8,
  },
];

export interface ParkDef {
  id: string;
  name: string;
  /** Devanagari subtitle shown on the park sign and minimap. */
  sub: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  /** Strong green fill on the reference map (Atharav, Singh, Durga). */
  shaded: boolean;
}

interface ParkTrace {
  id: string;
  name: string;
  sub: string;
  rect: readonly [number, number, number, number];
  cx: number;
  cz: number;
  shaded?: boolean;
}

const PARK_TRACES: readonly ParkTrace[] = [
  { id: 'atharav', name: 'Atharav Park', sub: 'अथर्व पार्क', rect: [351, 492, 277, 541], cx: 424, cz: 400, shaded: true },
  { id: 'janta', name: 'Janta Park', sub: 'जनता पार्क', rect: [736, 883, 242, 545], cx: 810, cz: 400 },
  { id: 'singh', name: 'Singh Park', sub: 'सिंह पार्क', rect: [1078, 1224, 248, 561], cx: 1150, cz: 405, shaded: true },
  { id: 'cluster4', name: 'Cluster 4 Park', sub: 'क्लस्टर 4 पार्क', rect: [1421, 1534, 256, 570], cx: 1476, cz: 415 },
  { id: 'vrindavani', name: 'Vrindavani Park', sub: 'वृंदावनी पार्क', rect: [1895, 2017, 135, 358], cx: 1956, cz: 246 },
  { id: 'lalji', name: 'Lalji Park', sub: 'लालजी पार्क', rect: [342, 493, 796, 1078], cx: 418, cz: 938 },
  { id: 'durga', name: 'Durga Park', sub: 'दुर्गा पार्क', rect: [727, 847, 756, 1100], cx: 782, cz: 925, shaded: true },
  { id: 'bahubali', name: 'Bahubali Park', sub: 'बाहुबली पार्क', rect: [1062, 1216, 758, 1105], cx: 1140, cz: 930 },
  { id: 'cluster5', name: 'Cluster 5 Park', sub: 'क्लस्टर 5 पार्क', rect: [1410, 1523, 783, 1107], cx: 1466, cz: 944 },
  { id: 'malhar', name: 'Malhar Park', sub: 'मल्हार पार्क', rect: [1739, 1834, 847, 1058], cx: 1787, cz: 952 },
];

/** Ten named neighbourhood parks from the reference map. */
export const PARKS: readonly ParkDef[] = PARK_TRACES.map((p) => ({
  id: p.id,
  name: p.name,
  sub: p.sub,
  minX: mapX(p.rect[0]),
  maxX: mapX(p.rect[1]),
  minZ: mapZ(p.rect[2]),
  maxZ: mapZ(p.rect[3]),
  cx: mapX(p.cx),
  cz: mapZ(p.cz),
  shaded: Boolean(p.shaded),
}));

export function inPark(x: number, z: number, margin = 0): ParkDef | null {
  for (const park of PARKS) {
    if (
      x >= park.minX - margin &&
      x <= park.maxX + margin &&
      z >= park.minZ - margin &&
      z <= park.maxZ + margin
    ) {
      return park;
    }
  }
  return null;
}

export interface LandmarkDef {
  id: string;
  name: string;
  sub?: string;
  /** Building footprint in world coordinates. */
  x: number;
  z: number;
  width: number;
  depth: number;
  /** Sign board size in metres. */
  signWidth: number;
  kind: 'office' | 'school' | 'shop' | 'bakery';
  /** Side the main sign faces: -1 = north (-Z), 1 = south (+Z). */
  facing: -1 | 1;
}

/** Named real places from the reference map, built as signposted landmarks. */
export const LANDMARKS: readonly LandmarkDef[] = [
  {
    id: 'landmark-nhai',
    name: 'NHAI PIU Gorakhpur',
    sub: 'National Highways Authority of India',
    x: mapX(1152),
    z: mapZ(146),
    width: 38,
    depth: 20,
    signWidth: 14,
    kind: 'office',
    facing: 1,
  },
  {
    id: 'landmark-saumya',
    name: "Saumya's Sugarplum",
    sub: 'Homebakery',
    x: mapX(672),
    z: mapZ(602),
    width: 12,
    depth: 9,
    signWidth: 9,
    kind: 'bakery',
    facing: -1,
  },
  {
    id: 'landmark-solarova',
    name: 'Solarova Energy',
    sub: 'Solar panel installation',
    x: mapX(196),
    z: mapZ(748),
    width: 14,
    depth: 10,
    signWidth: 11,
    kind: 'shop',
    facing: 1,
  },
  {
    id: 'landmark-henry',
    name: 'Henry Harvin',
    sub: 'Gorakhpur',
    x: mapX(2080),
    z: mapZ(655),
    width: 20,
    depth: 12,
    signWidth: 13,
    kind: 'office',
    facing: -1,
  },
  {
    id: 'landmark-school',
    name: 'The Indian Revolutionary School',
    x: mapX(1975),
    z: mapZ(1420),
    width: 86,
    depth: 16,
    signWidth: 18,
    kind: 'school',
    facing: -1,
  },
];

/** RINY LAND gateway arch across the north arterial road. */
export const GATEWAY = {
  x: mapX(760),
  z: mapZ(44),
  yaw: Math.atan2(mapX(900) - mapX(700), mapZ(49) - mapZ(43)),
  halfWidth: ARTERIAL.halfWidth,
  sidewalkWidth: ARTERIAL.sidewalkWidth,
} as const;

/** Signed distance from a point to a segment plus clamped arc parameter. */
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

/** Signed distance from a point to a roundabout ring centerline. */
export function distanceToRoundabout(x: number, z: number, roundabout: RoundaboutDef): number {
  return Math.abs(Math.hypot(x - roundabout.x, z - roundabout.z) - roundabout.radius);
}
