import test from 'node:test';
import assert from 'node:assert/strict';
import { join, names, pack, roadRef, simplify, thin } from './state-data.mjs'; // must not fetch anything

test('join makes one line from pieces in any order and direction', () => {
  assert.deepEqual(join([[[2, 0], [1, 0]], [[0, 0], [1, 0]], [[2, 0], [3, 0]]]).map(l => l.map(p => p[0]).sort()), [[0, 1, 2, 3]]);
});
test('join goes straight on at a crossing and does not turn back on itself', () => {
  const lines = join([[[0, 0], [1, 0]], [[1, 0], [1, 1]], [[1, 0], [2, 0]], [[1, -1], [1, 0]]]);
  assert.equal(lines.length, 2);
  for (const l of lines) assert.ok(l[0][0] === l.at(-1)[0] || l[0][1] === l.at(-1)[1]);
  assert.equal(join([[[0, 0], [1, 0]], [[0, .1], [1, 0]]]).length, 2);
});
test('join closes rings, whatever the direction of the member ways', () => {
  const rings = join([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 1], [0, 0]], [[5, 5], [6, 5], [6, 6], [5, 5]]], true);
  assert.equal(rings.length, 2);
  for (const r of rings) assert.deepEqual(r[0], r.at(-1));
  assert.deepEqual(rings.map(r => r.length).sort(), [4, 5]);
});
test('simplify keeps ends and real corners, and the shape of a ring', () => {
  assert.deepEqual(simplify([[0, 0], [1, .01], [2, 0], [2, 2]], .12), [[0, 0], [2, 0], [2, 2]]);
  assert.equal(simplify([[0, 0], [2, .01], [4, 0], [4, 4], [0, 4], [0, 0]], .12).length, 5);
});
test('thin drops the second carriageway and keeps a crossing road', () => {
  const kept = thin([[[0, 0], [10, 0]], [[0, .02], [9, .02]], [[5, -3], [5, 3]]], .15);
  assert.equal(kept.length, 2);
});
test('names, numbers and packing', () => {
  assert.deepEqual(names({ name: 'वाई' }), ['वाई', '']); assert.deepEqual(names({ name: 'Wai', 'name:mr': 'वाई' }), ['वाई', 'Wai']);
  assert.equal(roadRef('NH48;NH4'), 'NH 48'); assert.equal(roadRef('NH753BE'), 'NH 753BE'); assert.equal(roadRef('Shivaji Road'), '');
  assert.deepEqual(pack([[1, 1], [2, 1], [2, 3], [1, 1]], true), [100, 100, 100, 0, 0, 200]);
});
test('thin leaves no gap where a short link was dropped', () => {
  const [a, b] = thin([[[0, 0], [5, 0]], [[5, 0], [5.1, 0]], [[5.1, 0], [9, 0]]], .15).sort((a, b) => a[0][0] - b[0][0]);
  assert.ok(a.at(-1)[0] >= b[0][0] - 1e-9); // the two ends meet or overlap
});
