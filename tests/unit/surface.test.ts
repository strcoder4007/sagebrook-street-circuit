import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import { baseTerrainHeight, Terrain } from '../../src/world/Terrain.ts';
import {
  CITY_BOUNDS,
  LAKE_SHORE,
  PARKS,
  ROADS,
  ROUNDABOUTS,
  distanceToSegment,
  inLake,
  insideCity,
  lakeShoreXAt,
  mapX,
  mapZ,
} from '../../src/world/Layout.ts';
import { createPavedPoint, createSurfaceInfo, Track } from '../../src/world/Track.ts';

function makeTrack(): Track {
  const height = baseTerrainHeight(0, 0);
  const terrain = new Terrain([
    {
      x: 0,
      z: 0,
      radius: CONFIG.world.townPadRadius,
      blend: CONFIG.world.townPadBlend,
      height,
      dirt: false,
    },
  ]);
  return new Track(terrain);
}

test('traced city has a dense real-city street network and rectangular limits', () => {
  const track = makeTrack();
  assert.ok(ROADS.length > 400, `expected a dense road network, got ${ROADS.length}`);
  assert.equal(track.edges.length, ROADS.length);
  let total = 0;
  for (const edge of track.edges) {
    assert.ok(edge.length > 0.5, `short degenerate edge ${edge.id}`);
    total += edge.length;
  }
  assert.ok(total > 8000, `expected a large city road network, got ${total.toFixed(0)} m`);
  assert.deepEqual(CITY_BOUNDS, { minX: -1032, maxX: 700, minZ: -830, maxZ: 1185 });
  assert.equal(insideCity(699, 1184), true);
  assert.equal(insideCity(-1031, -829), true);
  assert.equal(insideCity(701, 0), false);
  assert.equal(insideCity(0, 1186), false);
  // Lake covers the west boundary from north to south.
  assert.ok(PARKS.length === 11);
  const first = LAKE_SHORE[0]!;
  const last = LAKE_SHORE[LAKE_SHORE.length - 1]!;
  assert.equal(first[1], CITY_BOUNDS.minZ);
  assert.equal(last[1], CITY_BOUNDS.maxZ);
  assert.equal(inLake(-1000, 0), true);
  assert.equal(inLake(-600, 0), false);
  assert.equal(inLake(lakeShoreXAt(400) - 10, 400), true);
  assert.equal(inLake(lakeShoreXAt(400) + 10, 400), false);
});

test('surfaceInfoAt classifies road, pavement and grass with matching heights', () => {
  const track = makeTrack();
  const info = createSurfaceInfo();

  // Every straight road segment midpoint is asphalt; the lakeside road is raised.
  for (const road of ROADS) {
    const mx = (road.ax + road.bx) / 2;
    const mz = (road.az + road.bz) / 2;
    track.surfaceInfoAt(mx, mz, info);
    assert.equal(info.surface, 'road', `road midpoint of ${road.id}`);
    if (road.name === 'Ramgarh Taal Road') {
      assert.ok(info.height >= track.roadY - 1e-6, `raised lake road ${road.id}`);
    } else {
      assert.equal(info.height, track.roadY, `flat road ${road.id}`);
    }
  }
  const lakeRoad = ROADS.find((r) => r.id === 'sw-north-coast-2')!;
  track.surfaceInfoAt((lakeRoad.ax + lakeRoad.bx) / 2, (lakeRoad.az + lakeRoad.bz) / 2, info);
  assert.ok(Math.abs(info.height - (track.roadY + CONFIG.track.lakeRoadHeight)) < 0.01, 'lake road on height');

  // Pavement alongside a local street, grass beyond it.
  const road = ROADS.find((r) => r.id.startsWith('colony-h835'))!;
  assert.ok(road);
  const mx = (road.ax + road.bx) / 2;
  const mz = (road.az + road.bz) / 2;
  const dx = road.bx - road.ax;
  const dz = road.bz - road.az;
  const len = Math.hypot(dx, dz);
  const rightX = -dz / len;
  const rightZ = dx / len;
  const paveOffset = road.halfWidth + road.kerbWidth + road.sidewalkWidth * 0.5;
  track.surfaceInfoAt(mx + rightX * paveOffset, mz + rightZ * paveOffset, info);
  assert.equal(info.surface, 'pavement');
  assert.equal(info.height, track.sidewalkY);
  track.surfaceInfoAt(mx + rightX * 30, mz + rightZ * 30, info);
  assert.ok(info.surface !== 'road');

  // Named park interiors are grass; the open corner inside the pad is grass at ground level.
  const park = PARKS.find((p) => p.id === 'atharav')!;
  track.surfaceInfoAt(park.cx, park.cz, info);
  assert.equal(info.surface, 'grass');
  assert.equal(info.height, track.groundY);
  track.surfaceInfoAt(CITY_BOUNDS.maxX - 20, CITY_BOUNDS.maxZ - 20, info);
  assert.equal(info.surface, 'grass');
  assert.ok(Math.abs(info.height - track.groundY) < 1e-6);

  // Roundabout: ring road, paved island and outer pavement.
  const rb = ROUNDABOUTS[0]!;
  track.surfaceInfoAt(rb.x + rb.radius, rb.z, info);
  assert.equal(info.surface, 'road');
  assert.equal(info.height, track.roadY);
  track.surfaceInfoAt(rb.x, rb.z, info);
  assert.equal(info.surface, 'pavement');
  const outer = rb.radius + rb.halfWidth + rb.kerbWidth + rb.sidewalkWidth * 0.5;
  track.surfaceInfoAt(rb.x + outer * Math.SQRT1_2, rb.z - outer * Math.SQRT1_2, info);
  assert.equal(info.surface, 'pavement');
  assert.equal(info.height, track.sidewalkY);

  // Representative map coordinates on traced streets are asphalt.
  for (const [px, py] of [
    [700, 43],
    [900, 49],
    [1725, 300],
    [122, 600],
    [1068, 400],
    [800, 744],
    [1600, 1306],
    [2100, 605],
    [2000, 707],
    [1900, 1183],
    [1140, 572],
    [1500, 583],
  ] as const) {
    track.surfaceInfoAt(mapX(px), mapZ(py), info);
    assert.equal(info.surface, 'road', `traced road at px ${px},${py}`);
  }

  // Paved clearance is negative on asphalt/pavement and positive in open grass.
  assert.ok(track.pavedClearance(mx, mz) < 0);
  assert.ok(track.pavedClearance(park.cx, park.cz) > 0);

  // Nearest paved point pulls an off-road corner back onto the pavement network.
  const paved = createPavedPoint();
  track.closestPavedPoint(park.cx, park.cz, paved);
  track.surfaceInfoAt(paved.x, paved.z, info);
  assert.notEqual(info.surface, 'grass', 'closest paved point is on road or pavement');
  assert.ok(Math.hypot(paved.nx, paved.nz) > 0.99, 'inward normal is unit length');
  track.closestPavedPoint((lakeRoad.ax + lakeRoad.bx) / 2, (lakeRoad.az + lakeRoad.bz) / 2, paved);
  assert.equal(paved.x, (lakeRoad.ax + lakeRoad.bx) / 2, 'paved point is unchanged on pavement');

  // Distance helper sanity.
  assert.equal(distanceToSegment(0, 5, 0, 0, 10, 0).distance, 5);
});
