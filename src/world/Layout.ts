/**
 * Shared Riny Land city layout data, traced from the reference street map
 * (2496 x 1450 px screenshot mapped onto the world rectangle).
 *
 * Pixel helpers keep the layout traceable: world X = (px - 1248) * MAP_SCALE,
 * world Z = (py - 725) * MAP_SCALE. X is east, Z is south.
 */

/** Global linear scale of the city layout (0.6 = 40% smaller, same aspect ratio). */
export const LAYOUT_SCALE = 0.6;
/** Roads, kerbs and footpaths are 50% wider than the base layout scale. */
export const ROAD_WIDTH_FACTOR = 1.5;
export const MAP_SCALE = 0.561 * LAYOUT_SCALE;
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

/** South-west extension transform: new reference screenshot px -> world (anchored at the roundabout). */
export const SW_ANCHOR_PX = { x: 713, y: 277 } as const;
export const SW_SCALE = MAP_SCALE;

export function swX(px: number): number {
  return mapX(122) + (px - SW_ANCHOR_PX.x) * SW_SCALE;
}

export function swZ(py: number): number {
  return mapZ(1302) + (py - SW_ANCHOR_PX.y) * SW_SCALE;
}

/** Rectangular city limits: old city plus the lake on the west and the south-west extension. */
export const CITY_BOUNDS = {
  minX: -1032 * LAYOUT_SCALE,
  maxX: 700 * LAYOUT_SCALE,
  minZ: -830 * LAYOUT_SCALE,
  maxZ: 1185 * LAYOUT_SCALE,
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

const scaledStyle = (halfWidth: number, kerbWidth: number, sidewalkWidth: number): RoadStyle => ({
  halfWidth: halfWidth * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
  kerbWidth: kerbWidth * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
  sidewalkWidth: sidewalkWidth * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
});
const LOCAL: RoadStyle = scaledStyle(4.9, 0.2, 1.4);
const ARTERIAL: RoadStyle = scaledStyle(5.2, 0.22, 2.0);
const SW_LOCAL: RoadStyle = scaledStyle(3.9, 0.2, 1.2);
const SW_ARTERIAL: RoadStyle = scaledStyle(4.6, 0.22, 1.6);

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
    points: [[134, 0], [131, 250], [128, 500], [123, 800], [122.3, 1021]],
  },
  {
    id: 'sw-north-coast',
    name: 'Ramgarh Taal Road',
    points: [[-38, 1025], [-47, 900], [-53, 725], [-60, 550], [-68, 350], [-73, 150], [-67, 0.5]],
    style: SW_LOCAL,
  },
  // ---- North-west extension (third reference map, converted to old-map pixel coords) ----
  {
    id: 'nw-lake-loop',
    name: 'Ramgarh Taal Road',
    points: [[-67, 0.5], [-70.5, -45], [-79.3, -150], [-84.5, -220], [-93.3, -325], [-100.3, -430], [-105.5, -570], [-102, -640], [-91.5, -654], [-56.5, -657.5], [-12.8, -654], [39.7, -629.5], [83.5, -599.7], [111.5, -570], [129, -538.5], [139.5, -500], [146.5, -447.5], [151.7, -325], [155.2, -220], [143, -150], [136, -80], [136, 0.5]],
    style: SW_LOCAL,
  },
  { id: 'nw-janta-ext', name: 'North Colony Lane', points: [[899, 33.8], [899, -45], [900.7, -115], [902.5, -185], [904.2, -255], [906, -339]] },
  { id: 'nw-top-lane', name: 'Lake View Lane', points: [[412.5, -745], [423, -710], [468.5, -671.5], [564.7, -643.5], [652.2, -613.7], [704.7, -594.5]] },
  { id: 'nw-curve-stub', name: 'Lake View Lane', points: [[864, -745], [858.7, -710], [850, -666.2], [839.5, -622.5], [827.2, -570], [813.2, -526.2], [797.5, -482.5], [787, -447.5]] },
  { id: 'nw-tr-stub1', name: 'Studio Lane', points: [[1179, -745], [1173.7, -683.7], [1165, -640], [1158, -605], [1151, -570], [1142.2, -535], [1138.7, -517.5]] },
  { id: 'nw-tr-stub2', name: 'Studio Lane', points: [[1350.5, -503.5], [1338.2, -465], [1326, -430], [1313.7, -395], [1301.5, -360], [1289.2, -325], [1277, -290], [1264.7, -255], [1256, -234]] },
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
  { id: 'north-stub-1', name: 'North Lane 1', points: [[274.2, 33.8], [274.2, -45], [274.2, -220], [274.2, -395], [274.2, -521]] },
  { id: 'north-stub-2', name: 'North Lane 2', points: [[463.2, 33.8], [463.2, -220], [463.2, -395], [463.2, -514]] },
  { id: 'north-stub-3', name: 'North Lane 3', points: [[669.7, 33.8], [669.7, 0.5], [676.7, -220], [678.5, -395], [680.2, -465], [687.2, -500], [694.2, -535], [703, -570], [701.2, -605], [720.5, -640], [729.2, -675], [741.5, -710], [746.7, -745]] },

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
    points: [[505, 724], [507, 900], [511, 990], [524, 1014], [537, 1024]],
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
  { id: 'lalji-left', name: 'Lalji Park Road', points: [[332, 784], [330, 900], [327, 1000], [330, 1002]] },
  { id: 'lalji-top', name: 'Lalji Park Road', points: [[332, 784], [420, 784], [505, 784]] },
  { id: 'lalji-bottom', name: 'Lalji Park Road', points: [[330, 1002], [420, 1002], [508, 1002]] },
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
    points: [[587, 1300], [700, 1294], [1000, 1297], [1200, 1300], [1450, 1303], [1600, 1308], [1725, 1314], [1900, 1320], [2050, 1325], [2147, 1328], [2225, 1326]],
    style: ARTERIAL,
  },
  {
    id: 'main-lower',
    name: 'Main Boulevard Westbound',
    points: [[587, 1327], [700, 1331], [1000, 1336], [1200, 1340], [1450, 1344], [1600, 1347], [1725, 1352], [1900, 1368], [2050, 1373], [2150, 1376], [2207, 1376]],
    style: ARTERIAL,
  },
  { id: 'south-spine', name: 'School Road', points: [[2207, 1326], [2206, 1380], [2207, 1450]] },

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
  for (const trace of SW_ROAD_TRACES) {
    const style = trace.style ?? SW_LOCAL;
    for (let i = 0; i < trace.points.length - 1; i++) {
      const [ax, az] = trace.points[i]!;
      const [bx, bz] = trace.points[i + 1]!;
      roads.push({
        id: `${trace.id}-${i}`,
        name: trace.name,
        ax: swX(ax),
        az: swZ(az),
        bx: swX(bx),
        bz: swZ(bz),
        halfWidth: style.halfWidth,
        kerbWidth: style.kerbWidth,
        sidewalkWidth: style.sidewalkWidth,
      });
    }
  }
  return roads;
}

interface SwRoadTrace {
  id: string;
  name: string;
  points: readonly Pixel[];
  style?: RoadStyle;
}

/** Roads traced from the south-west screenshot (pixels in that image's 1178 x 938 frame). */
const SW_ROAD_TRACES: readonly SwRoadTrace[] = [
  { id: 'sw-north', name: 'Sahara North Road', points: [[713, -4], [714, 0], [714, 60], [713, 160], [712, 230], [713, 257]] },
  { id: 'sw-east-upper', name: 'Main Boulevard Eastbound', points: [[730, 267], [760, 268], [850, 268], [950, 270], [1050, 272], [1178, 275]], style: SW_ARTERIAL },
  { id: 'sw-east-lower', name: 'Main Boulevard Westbound', points: [[730, 292], [770, 294], [850, 294], [950, 295], [1050, 297], [1178, 302]], style: SW_ARTERIAL },
  { id: 'sw-north-colony', name: 'Sahara Colony Lane', points: [[860, 0], [860, 110], [868, 124], [882, 130], [980, 130]] },
  { id: 'sw-colony-v988', name: 'Sahara Colony Road', points: [[988, 0], [988, 140], [988, 269]] },
  { id: 'sw-colony-v1128', name: 'Sahara Garden Road', points: [[1128, 0], [1128, 132], [1140, 146], [1178, 150]] },
  {
    id: 'sw-sahara-west',
    name: 'Sahara Estate Club Road',
    points: [[698, 272], [675, 264], [645, 263], [620, 264], [600, 273], [582, 288], [568, 305], [552, 327], [538, 342], [531, 358], [525, 378], [520, 400], [517, 420], [514, 440], [508, 460], [502, 480], [493, 500], [500, 513], [520, 520]],
  },
  {
    id: 'sw-sahara-main',
    name: 'Sahara Estate Club Road',
    points: [[700, 292], [675, 294], [655, 295], [635, 299], [615, 309], [598, 324], [585, 342], [574, 358], [566, 375], [559, 395], [552, 415], [547, 430], [541, 445], [536, 462], [531, 480], [525, 500], [520, 520], [515, 540], [510, 560], [504, 580], [499, 600], [493, 620], [488, 640], [483, 660], [477, 680], [471, 700], [465, 720], [462, 740], [458, 760], [455, 780], [450, 800], [446, 820], [440, 840], [435, 860], [429, 880], [424, 900], [418, 920], [414, 938], [396, 998], [379, 1048], [348, 1138], [313, 1238], [276, 1338], [244, 1438], [217, 1538], [184, 1638], [153, 1738], [131, 1808]],
  },
  {
    id: 'sw-ramgarh',
    name: 'Ramgarh Taal Road',
    points: [[553, 0], [550, 20], [546, 40], [543, 60], [539, 80], [536, 100], [528, 120], [524, 150], [520, 180], [518, 220], [515, 240], [511, 260], [508, 280], [504, 300], [502, 320], [498, 340], [495, 360], [491, 380], [489, 400], [486, 420], [480, 460], [472, 500], [463, 550], [454, 600], [444, 650], [434, 700], [423, 750], [409, 780], [404, 800], [398, 820], [393, 840], [387, 860], [381, 880], [376, 900], [370, 920], [365, 938], [338, 1028], [318, 1088], [303, 1138], [264, 1238], [229, 1338], [201, 1438], [175, 1538], [149, 1638], [124, 1738], [99, 1808]],
  },
  {
    id: 'sw-taxi-loop',
    name: '7Taxi Lane',
    points: [[764, 543], [764, 360], [770, 351], [782, 350], [852, 350], [862, 350], [873, 360], [873, 543], [764, 543]],
  },
  { id: 'sw-taxi-stub-left', name: '7Taxi Lane', points: [[779, 295], [779, 340], [782, 350]] },
  { id: 'sw-taxi-stub-right', name: '7Taxi Lane', points: [[860, 295], [860, 335], [855, 346], [852, 350]] },
  { id: 'sw-taxi-bottom', name: '7Taxi Lane', points: [[713, 543], [764, 543]] },
  { id: 'sw-taxi-link', name: '7Taxi Lane', points: [[712, 443], [764, 443]] },
  {
    id: 'sw-v713-south',
    name: 'Sahara South Road',
    points: [[713, 300], [712, 420], [711, 520], [712, 545], [718, 560], [728, 578], [738, 600], [748, 635], [749, 680], [742, 712], [730, 728], [710, 740], [690, 753], [682, 766], [682, 850], [682, 938], [677, 1000], [676, 1100], [675, 1200], [674, 1300], [672, 1400], [670, 1500], [667, 1600], [665, 1700], [664, 1770]],
  },
  { id: 'sw-h720', name: 'Sahara South Lane', points: [[487, 720], [648, 720]] },
  { id: 'sw-v648', name: 'Sahara South Lane', points: [[648, 488], [648, 600], [648, 720], [643, 740], [650, 752], [670, 759], [682, 766]] },
  { id: 'sw-south-cross', name: 'Sahara South Cross Road', points: [[461, 1320], [560, 1319], [700, 1317], [850, 1315], [959, 1314]] },
  { id: 'sw-south-stub1', name: 'Lake View Club Lane', points: [[474, 1320], [470, 1370], [466, 1420], [462, 1463]] },
  { id: 'sw-south-stub2', name: 'Lake View Club Lane', points: [[484, 1320], [489, 1348], [499, 1376], [519, 1383], [559, 1383], [594, 1383]] },
  {
    id: 'sw-south-branch',
    name: 'Sahara South Loop',
    points: [[497, 720], [490, 730], [486, 745], [482, 762], [476, 780], [470, 798], [463, 815], [458, 835], [453, 855], [449, 875], [443, 888], [430, 898], [428, 904], [440, 907], [520, 907], [600, 907], [618, 905]],
  },
];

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
    x: swX(713),
    z: swZ(277),
    radius: 20 * SW_SCALE,
    halfWidth: 3.5 * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
    kerbWidth: 0.22 * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
    sidewalkWidth: 1.4 * LAYOUT_SCALE * ROAD_WIDTH_FACTOR,
  },
];

/** West-boundary lake: covers the whole western edge from north to south. */
const SW_SHORE_PX: readonly Pixel[] = [
  [488, 0], [480, 40], [475, 100], [468, 150], [460, 200], [452, 250], [444, 300], [432, 360],
  [420, 420], [407, 460], [370, 480], [330, 500], [305, 540], [295, 580], [298, 620], [300, 660],
  [316, 690], [340, 720], [358, 742], [352, 770], [345, 800], [332, 840], [316, 880], [305, 920],
  [300, 938], [305, 940], [295, 970], [284, 1010], [270, 1060], [257, 1110], [245, 1160], [233, 1200],
  [220, 1240], [207, 1280], [194, 1320], [181, 1360], [168, 1400], [155, 1440], [142, 1480],
  [129, 1520], [116, 1560], [103, 1600], [90, 1640], [77, 1680], [69, 1705], [69, 1810],
];

/** Lake shoreline from north (top) to south (bottom); land lies east of this line. */
const NORTH_SHORE: readonly (readonly [number, number])[] = [
  [-832, -830],
  [-821.5, -727],
  [-811.5, -628],
  [-801.5, -530],
  [-792.5, -432],
  [-791, -407],
  [-789, -300],
  [-784, -150],
  [-776, 0],
  [-766, 100],
  [-758, 168],
];
export const LAKE_SHORE: readonly (readonly [number, number])[] = [
  ...NORTH_SHORE.map(([x, z]) => [x * LAYOUT_SCALE, z * LAYOUT_SCALE] as const),
  ...SW_SHORE_PX.map(([nx, ny]) => [swX(nx), swZ(ny)] as const),
  [swX(69), CITY_BOUNDS.maxZ],
];

export function lakeShoreXAt(z: number): number {
  const shore = LAKE_SHORE;
  if (z <= shore[0]![1]) return shore[0]![0];
  for (let i = 0; i < shore.length - 1; i++) {
    const a = shore[i]!;
    const b = shore[i + 1]!;
    if (z <= b[1]) {
      const t = (z - a[1]) / Math.max(1e-6, b[1] - a[1]);
      return a[0] + (b[0] - a[0]) * t;
    }
  }
  return shore[shore.length - 1]![0];
}

/** True when a point lies in the lake (with optional land clearance margin). */
export function inLake(x: number, z: number, margin = 0): boolean {
  return z >= CITY_BOUNDS.minZ && z <= CITY_BOUNDS.maxZ && x <= lakeShoreXAt(z) + margin;
}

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
  space?: 'old' | 'sw';
}

const PARK_TRACES: readonly ParkTrace[] = [
  { id: 'atharav', name: 'Atharav Park', sub: 'अथर्व पार्क', rect: [357, 486, 283, 535], cx: 422, cz: 409, shaded: true },
  { id: 'janta', name: 'Janta Park', sub: 'जनता पार्क', rect: [744, 875, 250, 537], cx: 810, cz: 394 },
  { id: 'singh', name: 'Singh Park', sub: 'सिंह पार्क', rect: [1082, 1220, 252, 557], cx: 1151, cz: 405, shaded: true },
  { id: 'cluster4', name: 'Cluster 4 Park', sub: 'क्लस्टर 4 पार्क', rect: [1422, 1533, 257, 569], cx: 1478, cz: 413 },
  { id: 'vrindavani', name: 'Vrindavani Park', sub: 'वृंदावनी पार्क', rect: [1899, 2013, 139, 354], cx: 1956, cz: 247 },
  { id: 'lalji', name: 'Lalji Park', sub: 'लालजी पार्क', rect: [348, 487, 802, 990], cx: 418, cz: 896 },
  { id: 'sahara', name: 'Sahara Garden', sub: 'सहारा गार्डन', rect: [1142, 1178, 6, 84], cx: 1160, cz: 45, shaded: true, space: 'sw' },
  { id: 'durga', name: 'Durga Park', sub: 'दुर्गा पार्क', rect: [728, 846, 757, 1099], cx: 787, cz: 928, shaded: true },
  { id: 'bahubali', name: 'Bahubali Park', sub: 'बाहुबली पार्क', rect: [1068, 1210, 764, 1099], cx: 1139, cz: 932 },
  { id: 'cluster5', name: 'Cluster 5 Park', sub: 'क्लस्टर 5 पार्क', rect: [1415, 1518, 788, 1102], cx: 1467, cz: 945 },
  { id: 'malhar', name: 'Malhar Park', sub: 'मल्हार पार्क', rect: [1744, 1829, 852, 1053], cx: 1787, cz: 953 },
];

/**
 * Eleven named neighbourhood parks. Each rectangle is kept clear of all road
 * corridors (asphalt, kerbs and pavements) so lawns, fences and signs never
 * overlap streets.
 */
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
  /** Strong green fill on the reference map. */
  shaded: boolean;
}

/** Inset keeps lawns, fences and signs clear of the widened road pavements. */
const PARK_INSET = 2.2;

export const PARKS: readonly ParkDef[] = PARK_TRACES.map((p) => {
  const fx = p.space === 'sw' ? swX : mapX;
  const fz = p.space === 'sw' ? swZ : mapZ;
  return {
    id: p.id,
    name: p.name,
    sub: p.sub,
    minX: fx(p.rect[0]) + PARK_INSET,
    maxX: fx(p.rect[1]) - PARK_INSET,
    minZ: fz(p.rect[2]) + PARK_INSET,
    maxZ: fz(p.rect[3]) - PARK_INSET,
    cx: fx(p.cx),
    cz: fz(p.cz),
    shaded: Boolean(p.shaded),
  };
});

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

export interface ClusterDef {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  bannerX: number;
  bannerZ: number;
  bannerYaw: number;
}

interface ClusterTrace {
  id: string;
  name: string;
  rect: readonly [number, number, number, number];
  /** Roadside banner position in old-map pixels and the direction it faces. */
  banner: readonly [number, number, number];
}

const CLUSTER_TRACES: readonly ClusterTrace[] = [
  { id: 'cluster-1', name: 'Cluster 1', rect: [140, 100, 650, 620], banner: [520, 604, -1.571] },
  { id: 'cluster-2', name: 'Cluster 2', rect: [660, 100, 980, 620], banner: [912, 116, -1.571] },
  { id: 'cluster-3', name: 'Cluster 3', rect: [990, 100, 1340, 620], banner: [1234, 604, 2.57] },
  { id: 'cluster-4', name: 'Cluster 4', rect: [1350, 100, 1680, 620], banner: [1530, 604, 1.571] },
  { id: 'cluster-5', name: 'Cluster 5', rect: [1350, 630, 1680, 1240], banner: [1514, 1226, 1.55] },
  { id: 'cluster-6', name: 'Cluster 6', rect: [990, 630, 1340, 1240], banner: [1326, 1134, 3.133] },
  { id: 'cluster-7', name: 'Cluster 7', rect: [660, 630, 980, 1240], banner: [864, 1226, 1.543] },
  { id: 'cluster-8', name: 'Cluster 8', rect: [140, 630, 650, 1240], banner: [384, 1226, 1.571] },
  { id: 'new-yaman-cluster-1', name: 'New Yaman Cluster 1', rect: [650, -240, 900, 0], banner: [686, -16, -1.603] },
  { id: 'new-yaman-cluster-2', name: 'New Yaman Cluster 2', rect: [250, -360, 480, -100], banner: [290, -116, -1.571] },
  { id: 'new-yaman-cluster-3', name: 'New Yaman Cluster 3', rect: [500, -560, 760, -260], banner: [692, -276, -1.581] },
];

/** Eight numbered clusters plus the three New Yaman clusters in the north-west extension. */
export const CLUSTERS: readonly ClusterDef[] = CLUSTER_TRACES.map((cluster) => {
  const [x0, y0, x1, y1] = cluster.rect;
  const [bannerX, bannerZ, bannerYaw] = cluster.banner;
  return {
    id: cluster.id,
    name: cluster.name,
    minX: mapX(x0),
    maxX: mapX(x1),
    minZ: mapZ(y0),
    maxZ: mapZ(y1),
    cx: mapX((x0 + x1) / 2),
    cz: mapZ((y0 + y1) / 2),
    bannerX: mapX(bannerX),
    bannerZ: mapZ(bannerZ),
    bannerYaw,
  };
});

export function clusterAt(x: number, z: number): ClusterDef | null {
  for (const cluster of CLUSTERS) {
    if (x >= cluster.minX && x <= cluster.maxX && z >= cluster.minZ && z <= cluster.maxZ) {
      return cluster;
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
  kind: 'office' | 'school' | 'shop' | 'bakery' | 'temple' | 'taxi' | 'viewpoint' | 'ground' | 'hotel' | 'pool';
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
    width: 38 * LAYOUT_SCALE,
    depth: 20 * LAYOUT_SCALE,
    signWidth: 14 * LAYOUT_SCALE,
    kind: 'office',
    facing: 1,
  },
  {
    id: 'landmark-saumya',
    name: "Saumya's Sugarplum",
    sub: 'Homebakery',
    x: mapX(672),
    z: mapZ(602),
    width: 12 * LAYOUT_SCALE,
    depth: 9 * LAYOUT_SCALE,
    signWidth: 9 * LAYOUT_SCALE,
    kind: 'bakery',
    facing: -1,
  },
  {
    id: 'landmark-solarova',
    name: 'Solarova Energy',
    sub: 'Solar panel installation',
    x: mapX(196),
    z: mapZ(748),
    width: 14 * LAYOUT_SCALE,
    depth: 10 * LAYOUT_SCALE,
    signWidth: 11 * LAYOUT_SCALE,
    kind: 'shop',
    facing: 1,
  },
  {
    id: 'landmark-henry',
    name: 'Henry Harvin',
    sub: 'Gorakhpur',
    x: mapX(2080),
    z: mapZ(655),
    width: 20 * LAYOUT_SCALE,
    depth: 12 * LAYOUT_SCALE,
    signWidth: 13 * LAYOUT_SCALE,
    kind: 'office',
    facing: -1,
  },
  {
    id: 'landmark-hp-academy',
    name: "HP Children's Academy",
    sub: 'Gorakhpur',
    x: mapX(1975),
    z: mapZ(1420),
    width: 86 * LAYOUT_SCALE,
    depth: 16 * LAYOUT_SCALE,
    signWidth: 18 * LAYOUT_SCALE,
    kind: 'school',
    facing: -1,
  },
  {
    id: 'landmark-bharat-mata',
    name: 'Bharat Mata Mandir',
    sub: 'Sahara Estate, Gorakhpur',
    x: swX(660),
    z: swZ(194),
    width: 26 * LAYOUT_SCALE,
    depth: 22 * LAYOUT_SCALE,
    signWidth: 12 * LAYOUT_SCALE,
    kind: 'temple',
    facing: 1,
  },
  {
    id: 'landmark-7taxi',
    name: '7Taxi',
    sub: 'Taxi Stand, Gorakhpur',
    x: swX(813),
    z: swZ(447),
    width: 32 * LAYOUT_SCALE,
    depth: 70 * LAYOUT_SCALE,
    signWidth: 12 * LAYOUT_SCALE,
    kind: 'taxi',
    facing: 1,
  },
  {
    id: 'landmark-sahara-sunset',
    name: 'Sahara Sunset Point',
    sub: 'Lake View Point',
    x: swX(326),
    z: swZ(558),
    width: 16 * LAYOUT_SCALE,
    depth: 10 * LAYOUT_SCALE,
    signWidth: 10 * LAYOUT_SCALE,
    kind: 'viewpoint',
    facing: 1,
  },
  {
    id: 'landmark-ffp-school',
    name: 'F.F.P. Play School',
    sub: 'फ.फ.पी. प्ले स्कूल',
    x: mapX(372.2),
    z: mapZ(-220),
    width: 24 * LAYOUT_SCALE,
    depth: 22 * LAYOUT_SCALE,
    signWidth: 15 * LAYOUT_SCALE,
    kind: 'school',
    facing: 1,
  },
  {
    id: 'landmark-lake-view-studio',
    name: 'Lake View Studio',
    sub: 'लेक व्यू स्टूडियो',
    x: mapX(556),
    z: mapZ(-682),
    width: 22 * LAYOUT_SCALE,
    depth: 14 * LAYOUT_SCALE,
    signWidth: 11 * LAYOUT_SCALE,
    kind: 'shop',
    facing: 1,
  },
  {
    id: 'landmark-cricket-ground',
    name: 'Sahara Estate Cricket Ground',
    sub: 'सहारा राज्य क्रिकेट मैदान',
    x: swX(543),
    z: swZ(998),
    width: 48 * LAYOUT_SCALE,
    depth: 62 * LAYOUT_SCALE,
    signWidth: 18 * LAYOUT_SCALE,
    kind: 'ground',
    facing: 1,
  },
  {
    id: 'landmark-lake-view-club',
    name: 'Sahara Estate Lake View Club & Hotel',
    sub: 'सहारा एस्टेट लेक व्यू क्लब & होटल',
    x: swX(404),
    z: swZ(1360),
    width: 30 * LAYOUT_SCALE,
    depth: 22 * LAYOUT_SCALE,
    signWidth: 22 * LAYOUT_SCALE,
    kind: 'hotel',
    facing: 1,
  },
  {
    id: 'landmark-swimming-pool',
    name: 'Lake View Swimming Pool',
    sub: 'लेक व्यू स्विमिंग पूल',
    x: swX(547),
    z: swZ(1538),
    width: 26 * LAYOUT_SCALE,
    depth: 14 * LAYOUT_SCALE,
    signWidth: 16 * LAYOUT_SCALE,
    kind: 'pool',
    facing: 1,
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
