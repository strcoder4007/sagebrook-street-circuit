import assert from 'node:assert/strict';
import test from 'node:test';
import { LapTracker } from '../../src/race/LapTracker.ts';

const STEP = 0.02;

function advance(
  tracker: LapTracker,
  from: number,
  to: number,
  speed: number,
  dt = 0.1,
): number {
  let delta = to - from;
  if (delta > 0.5) delta -= 1;
  else if (delta < -0.5) delta += 1;
  const direction = Math.sign(delta);
  let remaining = Math.abs(delta);
  let progress = from;
  while (remaining > 1e-9) {
    const step = Math.min(STEP, remaining);
    progress = (((progress + direction * step) % 1) + 1) % 1;
    remaining -= step;
    tracker.fixedUpdate(dt, progress, speed);
  }
  return progress;
}

test('the first forward start-line crossing arms lap 1 and starts the clock', () => {
  const tracker = new LapTracker();
  tracker.reset(0.97);
  assert.equal(tracker.started, false);
  assert.equal(tracker.lap, 1);

  advance(tracker, 0.97, 0.04, 12);
  assert.equal(tracker.started, true);
  assert.equal(tracker.lap, 1);
  assert.ok(tracker.currentLapTime > 0);
  assert.equal(tracker.bestLapTime, null);
});

test('a full forward loop completes the lap and records best time', () => {
  const tracker = new LapTracker();
  tracker.reset(0.97);
  let progress = advance(tracker, 0.97, 0.04, 12);
  progress = advance(tracker, progress, 0.5, 12);
  progress = advance(tracker, progress, 0.96, 12);
  advance(tracker, progress, 0.04, 12);

  assert.equal(tracker.started, true);
  assert.equal(tracker.lap, 2);
  assert.ok(tracker.lastLapTime !== null && tracker.lastLapTime > 0);
  assert.equal(tracker.bestLapTime, tracker.lastLapTime);
  assert.ok(tracker.currentLapTime < 0.35, 'clock resets for the new lap');

  // A faster second lap (same progress steps, less simulated time) lowers the best.
  const firstLap = tracker.lastLapTime!;
  progress = advance(tracker, 0.04, 0.5, 12, 0.09);
  progress = advance(tracker, progress, 0.96, 12, 0.09);
  advance(tracker, progress, 0.04, 12, 0.09);
  assert.equal(tracker.lap, 3);
  assert.ok(tracker.lastLapTime! < firstLap);
  assert.equal(tracker.bestLapTime, tracker.lastLapTime);
});

test('beginRace starts the clock at lights-out and ignores the initial line crossing', () => {
  const tracker = new LapTracker({ totalLaps: 3 });
  tracker.reset(0.9908);
  tracker.beginRace(0.9908);
  advance(tracker, 0.9908, 0.02, 12);
  assert.equal(tracker.started, true);
  assert.equal(tracker.lap, 1);
  assert.equal(tracker.lastLapTime, null);
  assert.ok(tracker.currentLapTime > 0);
});

test('three laps finish the race, sectors split at thirds, and best survives reset', () => {
  const tracker = new LapTracker({ totalLaps: 3, bestLapTime: 70 });
  tracker.beginRace(0.01);
  for (let lap = 1; lap <= 3; lap++) {
    let progress = advance(tracker, 0.01, 0.5, 10, 0.1);
    assert.ok(tracker.sectorTimes[0] !== null, 'S1 recorded by mid lap');
    assert.equal(tracker.sectorTimes[1], null);
    progress = advance(tracker, progress, 0.98, 10, 0.1);
    assert.ok(tracker.sectorTimes[1] !== null, 'S2 recorded before the line');
    advance(tracker, progress, 0.01, 10, 0.1);
    if (lap < 3) {
      assert.equal(tracker.lap, lap + 1);
      assert.ok(tracker.lastLapTime !== null);
      assert.equal(tracker.finished, false);
      assert.equal(tracker.sectorTimes[0], null, 'sectors reset for the new lap');
    }
  }
  assert.equal(tracker.lap, 4);
  assert.equal(tracker.finished, true);
  assert.ok(tracker.lastLapTime !== null && tracker.bestLapTime !== null);
  assert.ok(tracker.bestLapTime < 70, 'new best lap replaces stored best');

  const best = tracker.bestLapTime;
  tracker.reset(0.01);
  assert.equal(tracker.finished, false);
  assert.equal(tracker.lap, 1);
  assert.equal(tracker.currentLapTime, 0);
  assert.equal(tracker.bestLapTime, best, 'restart keeps the best lap');
  tracker.setBestLap(null);
  assert.equal(tracker.bestLapTime, null);
});

test('reversing over the line cannot start or complete a lap', () => {
  const tracker = new LapTracker();
  tracker.reset(0.99);
  advance(tracker, 0.99, 0.90, -8);
  assert.equal(tracker.started, false);

  // Arm lap 1, reverse over the line, then creep forward again: still lap 1.
  advance(tracker, 0.90, 0.03, 10);
  advance(tracker, 0.03, 0.95, -8);
  advance(tracker, 0.95, 0.03, 10);
  assert.equal(tracker.lap, 1);
  assert.equal(tracker.lastLapTime, null);
});
