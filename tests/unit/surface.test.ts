import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import { baseTerrainHeight, Terrain } from '../../src/world/Terrain.ts';
import { BRIDGES, CITY_BOUNDS, riverZAt } from '../../src/world/Layout.ts';
import { createSurfaceInfo, START_LINE, STREET_CORNERS, Track } from '../../src/world/Track.ts';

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

test('Riny Land grid keeps 12 axis-aligned streets and 12 corners', () => {
  const track = makeTrack();
  assert.equal(STREET_CORNERS.length, 12);
  assert.equal(track.edges.length, 12);
  let total = 0;
  for (const edge of track.edges) {
    const horizontal = edge.dirZ === 0 && Math.abs(edge.dirX) === 1;
    const vertical = edge.dirX === 0 && Math.abs(edge.dirZ) === 1;
    assert.ok(horizontal || vertical, `edge ${edge.index} is not axis aligned`);
    total += edge.length;
  }
  assert.equal(total, 710);
});

test('surfaceInfoAt classifies road, pavement and grass with matching heights', () => {
  const track = makeTrack();
  const info = createSurfaceInfo();

  // South street centerline (z = 55) and its north pavement.
  track.surfaceInfoAt(0, START_LINE.z, info);
  assert.equal(info.surface, 'road');
  assert.equal(info.height, track.roadY);

  track.surfaceInfoAt(0, START_LINE.z - (CONFIG.track.halfWidth + 1.2), info);
  assert.equal(info.surface, 'pavement');
  assert.equal(info.height, track.sidewalkY);

  track.surfaceInfoAt(0, -10, info);
  assert.equal(info.surface, 'grass');
  assert.equal(info.height, track.groundY);

  // The curved Crescent boulevard is asphalt with pavements on both sides.
  track.surfaceInfoAt(0, 55 + 42, info);
  assert.equal(info.surface, 'road');
  assert.equal(info.height, track.roadY);
  const paveX = Math.cos(0.5) * (42 + 6.0);
  const paveZ = 55 + Math.sin(0.5) * (42 + 6.0);
  track.surfaceInfoAt(paveX, paveZ, info);
  assert.equal(info.surface, 'pavement');
  assert.equal(info.height, track.sidewalkY);
  track.surfaceInfoAt(0, 55 + 15, info);
  assert.equal(info.surface, 'grass');

  // The town square and its entrance promenade are paved.
  track.surfaceInfoAt(-10, 25, info);
  assert.equal(info.surface, 'pavement');
  track.surfaceInfoAt(0, 44, info);
  assert.equal(info.surface, 'pavement');

  // Inner ring boulevard, radial avenues, outer grid roads and warehouse roads.
  track.surfaceInfoAt(170, 0, info);
  assert.equal(info.surface, 'road');
  assert.equal(info.height, track.roadY);
  track.surfaceInfoAt(170 + 6.2 + 0.22 + 1.3, 0, info);
  assert.equal(info.surface, 'pavement');
  track.surfaceInfoAt(130, 55, info);
  assert.equal(info.surface, 'road');
  track.surfaceInfoAt(130, 55 - 5.0, info);
  assert.equal(info.surface, 'road');
  track.surfaceInfoAt(130, 55 - 8.0, info);
  assert.equal(info.surface, 'pavement');
  track.surfaceInfoAt(0, -130, info);
  assert.equal(info.surface, 'road');
  track.surfaceInfoAt(0, 150, info);
  assert.equal(info.surface, 'road');
  track.surfaceInfoAt(150, 300, info);
  assert.equal(info.surface, 'road');
  track.surfaceInfoAt(260, 340, info);
  assert.equal(info.surface, 'road');
  for (const [x, z] of [
    [-300, -230],
    [230, -300],
    [-230, -300],
    [300, -70],
  ] as const) {
    track.surfaceInfoAt(x, z, info);
    assert.equal(info.surface, 'road', `outer grid road at ${x},${z}`);
  }
  // City limits are rectangular, not circular.
  assert.equal(CITY_BOUNDS.minX, -480);
  assert.equal(CITY_BOUNDS.maxZ, 470);
  track.surfaceInfoAt(460, 460, info);
  assert.equal(info.surface, 'grass');

  // Stone-arch bridges over the Riny River: road deck at mid-span is raised by
  // the arch height, sidewalks stay pavement, and approaches return to road level.
  assert.equal(BRIDGES.length, 3);
  for (const bridge of BRIDGES) {
    const z = riverZAt(bridge.x);
    track.surfaceInfoAt(bridge.x, z, info);
    assert.equal(info.surface, 'road');
    assert.ok(info.height > track.roadY + 1.8, `bridge ${bridge.id} mid height ${info.height}`);
    track.surfaceInfoAt(bridge.x + bridge.roadHalfWidth + 1.0, z, info);
    assert.equal(info.surface, 'pavement');
    assert.ok(info.height > track.roadY + 1.8);
    track.surfaceInfoAt(bridge.x, z - bridge.halfLength - 6, info);
    assert.ok(Math.abs(info.height - track.roadY) < 0.24, `approach near flat ${info.height}`);
  }
  // Old canal coordinates are now ordinary avenue asphalt.
  track.surfaceInfoAt(244, 55, info);
  assert.equal(info.surface, 'road');
  assert.equal(info.height, track.roadY);

  // A corner junction pad counts as road in both directions.
  const [cx, cz] = STREET_CORNERS[0]!;
  track.surfaceInfoAt(cx, cz, info);
  assert.equal(info.surface, 'road');
});
