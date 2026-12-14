import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { CONFIG } from '../../src/config.ts';
import {
  createRoadContact,
  createTrackPoint,
  STREET_CORNERS,
  Track,
} from '../../src/world/Track.ts';
import { Terrain, baseTerrainHeight, type TerrainPad } from '../../src/world/Terrain.ts';

function buildTrack(): Track {
  const pad: TerrainPad = {
    x: 0,
    z: 0,
    radius: CONFIG.world.townPadRadius,
    blend: CONFIG.world.townPadBlend,
    height: baseTerrainHeight(0, 0),
    dirt: false,
  };
  return new Track(new Terrain([pad]));
}

function cornerLateralMax(track: Track, position: Vector3, yaw: number): number {
  const point = createTrackPoint();
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  let max = 0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * CONFIG.car.halfWidth;
      const lz = sz * CONFIG.car.halfLength;
      const x = position.x + cos * lx + sin * lz;
      const z = position.z - sin * lx + cos * lz;
      track.closestPoint(x, z, point);
      max = Math.max(max, Math.abs(point.lateral));
    }
  }
  return max;
}

test('the circuit is a closed 12-edge orthogonal grid street loop', () => {
  const track = buildTrack();
  assert.equal(STREET_CORNERS.length, 12);
  assert.equal(track.edges.length, 12);
  assert.ok(track.totalLength > 690 && track.totalLength < 730, `length ${track.totalLength}`);
  for (const edge of track.edges) {
    assert.ok(edge.length > 0);
    const axisAligned = Math.abs(edge.dirX) < 1e-9 || Math.abs(edge.dirZ) < 1e-9;
    assert.ok(axisAligned, `edge ${edge.index} must be horizontal or vertical`);
    assert.ok(Math.abs(Math.hypot(edge.dirX, edge.dirZ) - 1) < 1e-9);
  }
  assert.equal(track.routeCorners.length, 12);
  for (const corner of track.routeCorners) {
    assert.ok(corner.progress > 0 && corner.progress < 1);
    assert.ok(corner.turnSign === 1 || corner.turnSign === -1);
  }
  const start = createFrame();
  track.frameAt(0, 0, start);
  assert.ok(Math.abs(start.x - 0) < 1e-6 && Math.abs(start.z - 55) < 1e-6);
  assert.ok(Math.abs(start.yaw - Math.PI / 2) < 1e-6, 'grid start heads east');
});

test('constrainVehicle keeps all four corners inside the asphalt near corners and edges', () => {
  const track = buildTrack();
  const limit = track.halfWidth - CONFIG.track.edgeMargin;
  const contact = createRoadContact();
  const point = createTrackPoint();

  // Candidate poses: kart-like positions along both sides, plus 45° poses at street corners.
  const cases: Array<{ x: number; z: number; yaw: number }> = [];
  const yaws = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -Math.PI / 2];
  for (const yaw of yaws) {
    cases.push({ x: 20, z: 55 + 6.4, yaw });
    cases.push({ x: 20, z: 55 - 6.4, yaw });
    cases.push({ x: 70 + 5.8, z: 40, yaw });
  }
  // Right on top of the first 90° corner (C0 = 70,55) with diagonal headings.
  for (const yaw of [0.3, Math.PI / 4, 1.2, 2.4, 3.4, 4.4]) {
    cases.push({ x: 68.8, z: 55.4, yaw });
    cases.push({ x: 70.4, z: 53.0, yaw });
    cases.push({ x: -78.6, z: -27.4, yaw });
  }

  for (const pose of cases) {
    const position = new Vector3(pose.x, track.roadY, pose.z);
    track.constrainVehicle(
      position,
      pose.yaw,
      CONFIG.car.halfWidth,
      CONFIG.car.halfLength,
      contact,
    );
    const max = cornerLateralMax(track, position, pose.yaw);
    assert.ok(
      max <= limit + 0.02,
      `pose (${pose.x}, ${pose.z}, yaw ${pose.yaw.toFixed(2)}) left a corner at ${max.toFixed(3)} m (limit ${limit})`,
    );
    assert.ok(contact.progress >= 0 && contact.progress < 1);
    assert.ok(Number.isFinite(position.x) && Number.isFinite(position.z));
    assert.ok(Math.hypot(position.x, position.z) < 200);
  }

  // A car parked in the middle of the road is untouched.
  const onCenter = new Vector3(0, track.roadY, 55);
  track.constrainVehicle(onCenter, Math.PI / 2, CONFIG.car.halfWidth, CONFIG.car.halfLength, contact);
  assert.ok(Math.abs(onCenter.x - 0) < 1e-6 && Math.abs(onCenter.z - 55) < 1e-6);
  assert.ok(contact.correctedAmount < 1e-6);
  track.closestPoint(0, 55, point);
  assert.equal(point.progress, 0);
});

test('progress advances consistently around all 12 corners and wraps at the line', () => {
  const track = buildTrack();
  const frame = createFrame();
  const point = createTrackPoint();
  for (let i = 0; i <= 40; i++) {
    const progress = (i / 40) % 1;
    track.frameAt(progress, 0, frame);
    track.closestPoint(frame.x, frame.z, point);
    let delta = Math.abs(point.progress - progress);
    if (delta > 0.5) delta = 1 - delta;
    assert.ok(delta < 0.002, `progress round-trip mismatch at ${progress}: ${point.progress}`);
    assert.ok(point.distance < 0.01);
  }
  // Driving 710 m from the start line returns to the start line.
  track.frameAt(1 - 1e-6, 0, frame);
  assert.ok(Math.hypot(frame.x, frame.z - 55) < 0.01);
});

function createFrame() {
  return { x: 0, z: 0, tangentX: 0, tangentZ: 1, yaw: 0 };
}
