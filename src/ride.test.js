// The uneven road and the springs. node --test src/ride.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RouteMap } from './map.js';
import { Bus } from './bus.js';
import { Duty } from './duty.js';
import { Traffic } from './traffic.js';
import { Ride, Road } from './ride.js';
const load = (name, rev = false) => { const b = readFileSync(`public/map/${name}.dat`); return new RouteMap(JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), rev); };
const seeded = n => () => (n = n * 16807 % 2147483647) / 2147483647;

test('everybody gets the same bumps, and the stands are smooth', () => {
  const m = load('wai-panchgani'), a = new Road(m, new Duty(m, () => .2).stops), d = new Duty(m, () => .9); d.stops[0].s += 39; const b = new Road(m, d.stops);
  for (let i = 0; i < 500; i++) { const s = m.length * i / 500, side = i % 7 - 3; assert.equal(a.height(s, side), b.height(s, side)); }
  assert.ok(a.breaks.length >= 4); for (const q of d.stops.slice(1)) for (let s = q.s - 15; s < Math.min(q.s + 6, m.length); s += .2) assert.ok(Math.abs(a.height(s, 2)) < .06 && a.on === null);
  const calm = new Road(load('missing-link'), new Duty(load('missing-link')).stops); assert.equal(calm.breaks.length, 0); assert.ok(!calm.list.some(f => f.kind === 'hole'));
});

test('over a speed breaker the wheels rise at once and the body a little later, then it rests', () => {
  const run = dt => { // a flat straight road with one breaker at 150 m
    const road = Object.assign(Object.create(Road.prototype), { map: { find: () => 0, project: (x, z) => ({ s: z, side: x }) }, cells: new Map([[6, [{ kind: 'breaker', s: 150, side: 0, l: 3.7, w: 99, h: .1 }]], [5, [{ kind: 'breaker', s: 150, side: 0, l: 3.7, w: 99, h: .1 }]]]), on: null }); road.height = road.feature;
    const ride = new Ride(road), b = { x: 0, z: 120, s: 120, side: 0, heading: 0, v: 10, accel: 0 }; let wheel = 0, wheelAt = 0, nose = 0, noseAt = 0, top = 0, t = 0;
    for (; t < 10; t += dt) { ride.step(dt, b); if (ride.h[0] > wheel) { wheel = ride.h[0]; wheelAt = t; } if (ride.q[1] > nose) { nose = ride.q[1]; noseAt = t; } top = Math.max(top, ride.q[0]); assert.ok(ride.q.every(Number.isFinite)); b.s = b.z += b.v * dt; }
    const rest = ride.pose(1.6); assert.ok(Math.abs(rest.y) < .002 && Math.abs(rest.tilt) < .001, 'rests'); b.s = b.z = 20; ride.step(dt, b); assert.ok(ride.q.every(q => q === 0), 'put back on the road: no jump'); return { wheel, late: noseAt - wheelAt, top, nose };
  };
  const a = run(1 / 120), b = run(.05); assert.ok(a.wheel > .098 && a.late > .06 && a.late < .25, JSON.stringify(a)); assert.ok(Math.abs(a.top - b.top) < a.top * .05 && Math.abs(a.nose - b.nose) < a.nose * .05, JSON.stringify([a, b]));
});

test('the auto driver slows for every breaker, traffic too, and is still on time', () => {
  for (const [name, rev] of [['wai-panchgani', false], ['malshej-ghat', true]]) {
    const m = load(name, rev), b = new Bus(m), d = new Duty(m, () => .5), road = new Road(m, d.stops), t = new Traffic(m, d.stops, seeded(7)), ride = new Ride(road), ctl = { door: false }, dt = 1 / 30; t.bumps = road; b.parked = false; let over = 0, hits = 0, far = 0;
    while (!d.done && d.time < 5400) {
      const help = t.help(b, dt, d.gap(b)); help.cap = Math.min(help.cap, road.cap(b.s)); const act = d.auto(b, ctl, help); for (let i = 0; i < 3; i++) b.step(dt / 3, act); t.update(dt, b, { horn: help.horn }); d.update(dt, b, ctl.door); hits += b.hit; ride.step(dt, b);
      if (road.breaks.some(s => b.s < s && b.s + 6.2 > s)) over = Math.max(over, b.v); const p = ride.pose(1.6); for (const [z, i] of [[6.2, 0], [0, 2]]) far = Math.max(far, Math.abs(p.y + z * p.tilt + 1.08 * p.roll - ride.h[i]));
    }
    assert.ok(d.done && !hits, `${name}: ${hits} touches at ${Math.round(b.s)}`); assert.ok(over < 7.5, `${name} ${over}`); assert.ok(d.score >= 90, `${name} ${d.score}`); assert.ok(far < .16, `tyres stay clear of the arches: ${far}`);
    console.log(name, road.breaks.length, 'breakers, fastest', over.toFixed(1), 'score', d.score, 'minutes', (d.time / 60).toFixed(1), 'body to wheel', far.toFixed(3));
  }
});
