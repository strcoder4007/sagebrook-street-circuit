import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../../src/config.ts';
import { baseTerrainHeight, Terrain } from '../../src/world/Terrain.ts';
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

  track.surfaceInfoAt(0, START_LINE.z - 16, info);
  assert.equal(info.surface, 'grass');
  assert.equal(info.height, track.groundY);

  // A corner junction pad counts as road in both directions.
  const [cx, cz] = STREET_CORNERS[0]!;
  track.surfaceInfoAt(cx, cz, info);
  assert.equal(info.surface, 'road');
});
