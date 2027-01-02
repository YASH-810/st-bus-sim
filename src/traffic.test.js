import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RouteMap } from './map.js';
import { Bus } from './bus.js';
import { Duty } from './duty.js';
import { Traffic } from './traffic.js';

const load = (name, rev) => { const b = readFileSync(`public/map/${name}.dat`); return new RouteMap(JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), rev); };
const seeded = s => () => (s = s * 16807 % 2147483647) / 2147483647;
const only = process.env.ROUTE;
for (const [name, limit] of [['wai-panchgani', 3600], ['missing-link', 2700], ['khopoli-lonavala', 6000], ['malshej-ghat', 5400]]) for (const rev of [false, true]) if (!only || only === name + rev) test(`auto driver shares ${name} ${rev ? 'down' : 'up'} with traffic`, { concurrency: true }, () => {
  const m = load(name, rev), b = new Bus(m), d = new Duty(m, () => .5), t = new Traffic(m, d.stops, seeded(+process.env.SEED || 7)), ctl = { door: false }, hits = [], met = new Set(), passed = new Set(), dt = 1 / 30; b.parked = false; let still = 0, worst = 0, where = 0, jam = 0;
  while (!d.done && d.time < limit && still < 60) {
    const road = t.help(b, dt, d.gap(b)), input = d.auto(b, ctl, road); b.step(dt / 2, input); b.step(dt / 2, input); t.update(dt, b, { horn: road.horn, merging: m.yard(b.s) > 0 && b.v > .5 }); d.update(dt, b, ctl.door);
    if (b.hit) hits.push([Math.round(b.s), t.near.c.kind, t.near.c.dir]); still = d.phase === 'drive' && b.v < .2 ? still + dt : 0; if (still > worst) { worst = still; where = b.s; }
    for (const c of t.all) { const g = c.s - b.s; if (Math.abs(g) < 12) (c.dir < 0 ? met : passed).add(c); }
    for (let i = 1; i < t.all.length; i++) for (let j = 0, c = t.all[i]; j < i; j++) { const o = t.all[j]; if (Math.abs(o.s - c.s) < (o.len + c.len) / 2 - .3 && Math.abs(o.side - c.side) < (o.wide + c.wide) / 2 - .2) jam += 2 * dt; }
  }
  console.log({ name, rev, done: d.done, minutes: d.time / 60, late: d.late, faults: d.faults, score: d.score, met: met.size, passed: passed.size, hits: hits.length, at: [...new Set(hits.map(String))].slice(0, 8), worst, where, overlap: jam });
  assert.ok(d.done, `stuck at ${b.s}`); assert.equal(hits.length, 0); assert.ok(worst < 40); assert.ok(met.size + passed.size > 15); assert.ok(d.score >= 90);
});
