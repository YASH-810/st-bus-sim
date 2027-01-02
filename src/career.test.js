import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, Career, Ghost, RANKS, SHOP, daily, fest } from './career.js';

const box = (m = new Map()) => () => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) });
test('career: points, rank, stamps and best run are kept; the auto driver earns nothing', () => {
  const store = box(), c = new Career(store), run = { map: 'wai-panchgani', dir: 'up', score: 95, km: 12.9, time: 1500, track: [0, 0, 100, 5] };
  c.finish({ ...run, auto: true }); assert.equal(c.c.points, 0); for (let i = 0; i < 5; i++) c.finish(run); assert.equal(RANKS[c.rank].name, 'Driver'); assert.ok(c.stamp('wai-panchgani', 'Pasarni')); assert.ok(!c.stamp('wai-panchgani', 'Pasarni')); assert.ok(!c.stamp('wai-panchgani', 'Nowhere'));
  c.finish({ ...run, time: 1400 }); c.finish({ ...run, time: 1600 }); const d = new Career(store); assert.equal(d.c.best['wai-panchgani-up'].time, 1400); assert.equal(d.c.stamps.length, 1); assert.ok(BOOK.length > 10);
  const horn = SHOP.find(i => i.id === 'h1'), star = SHOP.find(i => i.id === 'p3'), had = d.c.points; assert.ok(d.take(horn)); assert.equal(d.c.points, had - horn.cost); assert.ok(d.take(horn)); assert.equal(d.c.points, had - horn.cost); d.c.points = 9999; assert.ok(!d.take(star), 'needs the rank');
  assert.deepEqual(new Career(() => { throw new Error('blocked'); }).c.stamps, []);
});
test('daily duty: the same for everyone, and different from day to day; days in a row count', () => {
  assert.deepEqual(daily('2027-01-02'), daily('2027-01-02')); assert.ok(new Set(Array.from({ length: 28 }, (_, i) => JSON.stringify({ ...daily(`2027-02-${String(i + 1).padStart(2, '0')}`), day: 0, seed: 0 }))).size > 5);
  const c = new Career(box()); for (const day of ['2027-01-30', '2027-01-31', '2027-02-01']) c.finish({ map: 'missing-link', dir: 'up', score: 80, km: 20, time: 900, day }); assert.equal(c.c.streak, 3); c.finish({ map: 'missing-link', dir: 'up', score: 80, km: 20, time: 900, day: '2027-02-05' }); assert.equal(c.c.streak, 1);
});
test('calendar: holidays and festivals fall on their days', () => { assert.equal(fest('2027-01-02').name, 'Year-end holidays'); assert.equal(fest('2027-09-04').garland, 1); assert.ok(fest('2027-07-20').rain); assert.equal(fest('2027-02-20'), null); });
test('ghost bus: glides between the recorded seconds and stops at the end', () => {
  const g = new Ghost(); for (let t = 0; t < 10; t += .02) g.note(t, 20 + t * 8, 1.5); const p = g.at(4.5); assert.ok(Math.abs(p.s - 56) < .5 && Math.abs(p.side - 1.5) < .1, JSON.stringify(p)); assert.ok(Math.abs(g.at(99).s - 92) < .5); assert.ok(Math.abs(g.when(60) - 5) <= 1);
});
