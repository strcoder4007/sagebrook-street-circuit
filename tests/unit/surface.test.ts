import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import { baseTerrainHeight, Terrain } from '../../src/world/Terrain.ts';
import {
  CITY_BOUNDS,
  LAKE_SHORE,
  LANDMARKS,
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
  assert.ok(ROADS.length > 350, `expected a dense road network, got ${ROADS.length}`);
  for (const road of ROADS) assert.ok(road.name.trim().length > 0, `unnamed road ${road.id}`);
  assert.equal(track.edges.length, ROADS.length);
  let total = 0;
  for (const edge of track.edges) {
    assert.ok(edge.length > 0.5, `short degenerate edge ${edge.id}`);
    total += edge.length;
  }
  assert.ok(total > 8000, `expected a large city road network, got ${total.toFixed(0)} m`);
  // South-west lakeside duplicates are consolidated into single junctions.
  const trace = (prefix: string) => ROADS.filter((road) => road.id.startsWith(prefix));
  const touches = (x: number, z: number, prefix: string): boolean =>
    trace(prefix).some((road) => distanceToSegment(x, z, road.ax, road.az, road.bx, road.bz).distance < 0.05);
  assert.equal(trace('sw-sahara-main').length, 0);
  const saharaWest = trace('sw-sahara-west');
  assert.ok(touches(saharaWest.at(-1)!.bx, saharaWest.at(-1)!.bz, 'sw-ramgarh'));
  const clubParallel = trace('sw-sahara-west-parallel');
  const rbForClub = ROUNDABOUTS[0]!;
  const clubStart = clubParallel[0]!;
  assert.ok(
    Math.hypot(clubStart.ax - rbForClub.x, clubStart.az - rbForClub.z) <=
      rbForClub.radius + rbForClub.halfWidth + clubStart.halfWidth,
  );
  assert.ok(touches(clubParallel.at(-1)!.bx, clubParallel.at(-1)!.bz, 'sw-ramgarh'));
  const hotelRoad = trace('sw-sahara-hotel');
  assert.ok(touches(hotelRoad[0]!.ax, hotelRoad[0]!.az, 'sw-sahara-west-parallel'));
  assert.ok(touches(hotelRoad.at(-1)!.bx, hotelRoad.at(-1)!.bz, 'sw-v713-south'));
  assert.equal(trace('sw-h720').length, 0);
  assert.ok(trace('sw-v648').length > 0);
  assert.ok(touches(trace('sw-v648').at(-1)!.bx, trace('sw-v648').at(-1)!.bz, 'sw-v713-south'));
  assert.equal(trace('sw-south-branch').length, 0);
  // Cluster 8 roads connect continuously through Lalji Park and down to the boulevard.
  assert.equal(touches(trace('west-spine-upper').at(-1)!.bx, trace('west-spine-upper').at(-1)!.bz, 'west-spine-lower'), true);
  assert.equal(trace('sw-north-colony').length, 0);
  assert.equal(ROADS.some((road) => /^sw-north-\d/.test(road.id)), false);
  assert.ok(touches(trace('sw-colony-v988')[0]!.ax, trace('sw-colony-v988')[0]!.az, 'lalji-bottom'));
  assert.ok(touches(trace('sw-colony-v988').at(-1)!.bx, trace('sw-colony-v988').at(-1)!.bz, 'sw-east-upper'));
  assert.equal(trace('sw-colony-v1128').length, 0);
  assert.equal(touches(trace('west-spine-lower').at(-1)!.bx, trace('west-spine-lower').at(-1)!.bz, 'lalji-bottom'), true);
  // Cluster 1 Atharav Lane is a closed loop around the park.
  const athTop = trace('atharav-lane-top');
  assert.ok(touches(athTop[0]!.ax, athTop[0]!.az, 'west-spine-upper'));
  assert.ok(touches(athTop.at(-1)!.bx, athTop.at(-1)!.bz, 'atharav-west'));
  // Removed Lake View / Studio lanes and landmark.
  for (const id of ['nw-top-lane', 'nw-curve-stub', 'nw-tr-stub1', 'nw-tr-stub2']) {
    assert.equal(trace(id).length, 0, `removed road ${id}`);
  }
  assert.equal(LANDMARKS.some((landmark) => landmark.id === 'landmark-lake-view-studio'), false);
  // West Spine is trimmed at the top arterial and Janta loop is closed at the bottom.
  const westStart = trace('west-spine-north')[0]!;
  const topStart = trace('top-arterial')[0]!;
  assert.ok(Math.hypot(westStart.ax - topStart.ax, westStart.az - topStart.az) < 0.05);
  const jantaBottom = trace('janta-bottom');
  assert.ok(touches(jantaBottom[0]!.ax, jantaBottom[0]!.az, 'janta-left'));
  assert.ok(touches(jantaBottom.at(-1)!.bx, jantaBottom.at(-1)!.bz, 'janta-right'));
  // West Edge Road meets the west roundabout directly; Lalji Park Link is removed.
  assert.equal(trace('west-spine-link').length, 0);
  const westEdge = trace('west-spine-north').at(-1)!;
  const rb = ROUNDABOUTS[0]!;
  assert.ok(Math.abs(Math.hypot(westEdge.bx - rb.x, westEdge.bz - rb.z) - rb.radius) < 0.05);
  // Streets inside cluster zones are single-lane: half-width asphalt, normal footpaths.
  const clusterLane = ROADS.find((road) => road.id === 'janta-right-2')!;
  assert.ok(Math.abs(clusterLane.halfWidth - 4.41 * 0.8 * 0.5) < 1e-6, 'cluster road half-width');
  const outerStreet = ROADS.find((road) => road.id === 'colony-h835-1')!;
  assert.ok(outerStreet.halfWidth > 3, 'non-cluster street keeps full width');
  assert.ok(Math.abs(CITY_BOUNDS.minX - -495.36) < 1e-6);
  assert.ok(Math.abs(CITY_BOUNDS.maxX - 336) < 1e-6);
  assert.ok(Math.abs(CITY_BOUNDS.minZ - -398.4) < 1e-6);
  assert.ok(Math.abs(CITY_BOUNDS.maxZ - 568.8) < 1e-6);
  // 52% linear reduction with the original 1732:2015 aspect ratio preserved.
  assert.ok(Math.abs((CITY_BOUNDS.maxX - CITY_BOUNDS.minX) / 1732 - 0.48) < 1e-6);
  assert.ok(Math.abs((CITY_BOUNDS.maxZ - CITY_BOUNDS.minZ) / 2015 - 0.48) < 1e-6);
  assert.equal(insideCity(CITY_BOUNDS.maxX - 1, CITY_BOUNDS.maxZ - 1), true);
  assert.equal(insideCity(CITY_BOUNDS.minX + 1, CITY_BOUNDS.minZ + 1), true);
  assert.equal(insideCity(CITY_BOUNDS.maxX + 1, 0), false);
  assert.equal(insideCity(0, CITY_BOUNDS.maxZ + 1), false);
  // Lake covers the west boundary from north to south.
  assert.ok(PARKS.length === 10);
  assert.equal(PARKS.some((park) => park.id === 'sahara'), false);
  assert.equal(LANDMARKS.find((landmark) => landmark.id === 'landmark-7taxi')?.name, 'Complex');
  const first = LAKE_SHORE[0]!;
  const last = LAKE_SHORE[LAKE_SHORE.length - 1]!;
  assert.equal(first[1], CITY_BOUNDS.minZ);
  assert.equal(last[1], CITY_BOUNDS.maxZ);
  assert.equal(inLake(lakeShoreXAt(0) - 10, 0), true);
  assert.equal(inLake(lakeShoreXAt(0) + 10, 0), false);
  assert.equal(inLake(lakeShoreXAt(240) - 10, 240), true);
  assert.equal(inLake(lakeShoreXAt(240) + 10, 240), false);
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
  track.surfaceInfoAt(CITY_BOUNDS.maxX - 12, CITY_BOUNDS.maxZ - 12, info);
  assert.equal(info.surface, 'grass');
  assert.ok(Math.abs(info.height - track.groundY) < 1e-6);

  // Whole western 10% plateau is elevated, including grass/lake terrain and its lake road.
  track.surfaceInfoAt(CITY_BOUNDS.minX + 20, 0, info);
  assert.equal(info.surface, 'grass');
  assert.ok(Math.abs(info.height - (track.groundY + CONFIG.track.westElevationHeight)) < 1e-6, 'west plateau grass');
  const southLakeRoad = ROADS.find((r) => r.id === 'sw-ramgarh-38')!;
  track.surfaceInfoAt((southLakeRoad.ax + southLakeRoad.bx) / 2, (southLakeRoad.az + southLakeRoad.bz) / 2, info);
  assert.equal(info.surface, 'road');
  assert.ok(info.height >= track.roadY + CONFIG.track.westElevationHeight - 1e-6, 'west plateau road');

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
