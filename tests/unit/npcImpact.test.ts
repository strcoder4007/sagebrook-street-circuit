import assert from 'node:assert/strict';
import test from 'node:test';
import { npcThrowForSpeed } from '../../src/world/npcImpact.ts';

test('pedestrians are thrown farther and higher by faster cars', () => {
  assert.deepEqual(npcThrowForSpeed(0), { horizontal: 0, vertical: 0, spin: 0 });
  const slow = npcThrowForSpeed(8);
  const fast = npcThrowForSpeed(30);
  const fastest = npcThrowForSpeed(60);
  assert.ok(slow.horizontal > 0 && slow.vertical > 0);
  assert.ok(fast.horizontal > slow.horizontal);
  assert.ok(fast.vertical > slow.vertical);
  assert.ok(fast.spin > slow.spin);
  assert.ok(fastest.horizontal > fast.horizontal);
  assert.ok(fastest.vertical > fast.vertical);
  assert.ok(fastest.horizontal <= 38, 'throw is capped');
  assert.ok(fastest.vertical <= 8, 'lift is capped');
});
