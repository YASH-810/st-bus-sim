// A room without a network: every player has their own copy of the road and hears the others late.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RouteMap } from './map.js';
import { Bus, SPEC } from './bus.js';
import { Duty } from './duty.js';
import { MID, NOSE, Traffic } from './traffic.js';
import { Convoy, Shared, blocking, passable } from './shared.js';
import { cleanCars } from '../server/rules.js';

const load = (name, rev) => { const b = readFileSync(`public/map/${name}.dat`); return new RouteMap(JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), rev); };
const seeded = s => () => (s = s * 16807 % 2147483647) / 2147483647;

test('8 automatic buses share one traffic for a whole duty, and it goes on when the leader leaves', () => {
  const N = +process.env.BUSES || 8, m = load(process.env.ROUTE || 'wai-panchgani', !!process.env.DOWN), dt = 1 / 20, LATE = 150, order = Array.from({ length: N }, (_, i) => i + 1), post = []; let now = 1e6, most = 0, apart = 0, seen = 0, waited = 0, where = 0, hits = 0, talk = 0; const movers = new Set();
  const all = order.map((id, k) => { const duty = new Duty(m, seeded(id * 31)); duty.stops[0].s += k * 13; const bus = new Bus(m, 15 + k * 13), traffic = new Traffic(m, duty.stops, seeded(id * 77 + (+process.env.SEED || 0))); bus.parked = false; traffic.all = []; traffic.keep = 4; return { id, bus, duty, traffic, ctl: { door: false }, shared: new Shared(now), peers: new Map(), on: true, still: 0, wait: 0, convoy: new Convoy(), flow: new Map() }; });
  while (all.some(p => p.on && !p.duty.done) && now < 1e6 + 3600e3) {
    now += dt * 1000; if (now - 1e6 > 400e3) all[0].on = false; // the leader's phone rings
    while (post[0]?.at <= now) { const { from, cars, state } = post.shift(); for (const p of all) if (p.id !== from && p.on) { if (cars) p.shared.hear(from, cars, order, now); else p.peers.set(from, { ...state, still: p.peers.get(from)?.still ?? 0, heard: now }); } }
    for (const p of all) {
      if (!p.on) continue; const { bus, duty, traffic, ctl } = p, list = [...p.peers].map(([id, o]) => ({ id, ...o, s: o.s + o.v * LATE / 1000 })), old = p.solid ?? [];
      for (const o of list) { const q = p.peers.get(o.id); o.still = q.still = blocking(q.still, dt, o, [...old, { s: bus.s + MID }]); } const solid = p.solid = list.filter(o => !o.away && now - o.heard < 5000 && !passable(o.still)).map(o => ({ ...o, len: NOSE + SPEC.rear, wide: SPEC.width, dir: 1, bus: true, pull: 1, horn: false, merging: m.yard(o.s - MID) > 0 && o.v > .5 }));
      traffic.friends = []; for (const o of solid) traffic.friends.push({ ...o, far: Math.abs(o.s - bus.s) });
      if (!duty.done) { const road = traffic.help(bus, dt, duty.gap(bus)), input = duty.auto(bus, ctl, road); bus.step(dt / 2, input); bus.step(dt / 2, input); duty.update(dt, bus, ctl.door); p.horn = road.horn; if (duty.done) { bus.v = 0; p.at = (now - 1e6) / 1000; } }
      p.still = blocking(p.still, dt, { s: bus.s + MID, v: bus.v, door: ctl.door }, solid);
      const out = p.shared.step(traffic, bus, { horn: p.horn, mates: solid, gone: duty.done || passable(p.still), merging: m.yard(bus.s) > 0 && bus.v > .5 }, p.id, order.filter(i => i === p.id || p.peers.has(i) && now - p.peers.get(i).heard < 2500 && !p.peers.get(i).away), now);
      if (out) { assert.ok(cleanCars(out), 'the server would refuse this'); talk = Math.max(talk, JSON.stringify(out).length); post.push({ at: now + LATE, from: p.id, cars: out }); movers.add(p.id); } hits += bus.hit && !p.hit; if (bus.hit && !p.hit && process.env.SHOW) console.log('hit', p.id, Math.round(bus.s), traffic.near?.c.kind, traffic.near?.c.dir); p.hit = bus.hit;
      p.convoy.step(dt, [{ id: p.id, s: bus.s + MID, v: bus.v }, ...list.filter(o => !o.away || o.s > m.length - 60)], p.id, m.length - 60);
      p.wait = !duty.done && duty.phase === 'drive' && bus.v < .2 ? p.wait + dt : 0; if (p.wait > waited) { waited = p.wait; where = bus.s; }
    }
    if (Math.round(now / 50) % 2 === 0) for (const p of all) if (p.on) post.push({ at: now + LATE, from: p.id, state: { s: p.bus.s + MID, side: p.bus.side, v: p.bus.v, door: p.ctl.door, away: p.duty.done } });
    // Do two players see the same truck in the same place?
    const [a, b] = [all[1], all[N - 1]]; if (now > 1e6 + 5000) { const A = new Map(a.traffic.all.map(c => [c.id, c])); let same = 0; for (const c of b.traffic.all) { const o = A.get(c.id); if (o) { same++; seen++; const d = Math.hypot(o.s - c.s, o.side - c.side); if (o.kind !== c.kind) assert.fail('a different vehicle'); if (d > 6) apart++; most = Math.max(most, d); } } }
  }
  const on = all.filter(p => p.on); console.log({ minutes: +((now - 1e6) / 60e3).toFixed(1), finished: on.filter(p => p.duty.done).length, of: on.length, movers: [...movers], hits, longestWait: Math.round(waited), where: Math.round(where), compared: seen, over6m: +(100 * apart / seen).toFixed(3) + '%', furthest: +most.toFixed(1), messageBytes: talk, keeping: on.map(p => p.convoy.keeping), arrived: on.map(p => Math.round(p.at)), scores: on.map(p => p.duty.score) });
  assert.ok(on.every(p => p.duty.done), 'all finish'); assert.ok(waited < 120, `a jam of ${waited} s at ${where}`); assert.ok(hits < 12, `${hits} touches`); assert.deepEqual([...movers], [1, 2], 'one after the other'); assert.ok(seen > 1e4 && apart / seen < .005, 'the same truck in the same place'); assert.ok(Math.max(...on.map(p => p.convoy.keeping)) - Math.min(...on.map(p => p.convoy.keeping)) <= 6, 'everyone gets the same convoy score');
});

test('a stutter does not lose the vehicles, and a slow phone moves them at full speed', () => {
  const m = load('wai-panchgani'), bus = new Bus(m, 1500), t = new Traffic(m, new Duty(m).stops, seeded(5)), s = new Shared(0), far = { ...bus, x: 1e5, z: 1e5 }; let now = 0; const go = (ms, n) => { for (let i = 0; i < n; i++) s.step(t, bus, { gone: true, eye: far }, 1, [1], now += ms); };
  go(50, 40); assert.equal(s.from, 1); const n = t.all.length; assert.ok(n); now += 3000; go(50, 2); assert.equal(s.from, 0, 'away: someone else may have it'); assert.ok(t.all.length >= n - 1, 'still there'); go(50, 40); assert.equal(s.from, 1, 'nobody took it');
  const c = t.all.find(c => c.dir > 0), at = c.s, v = c.v; go(300, 10); assert.ok(c.s - at > v * 3 * .5, `${c.s - at} m in 3 s at ${v} m/s`);
});

test('convoy: too close and left behind cost points, a neat row does not', () => {
  const c = new Convoy(), run = (rows, secs = 10) => { let r; for (let i = 0; i < secs; i++) r = c.step(1, rows, 2, 9000); return r; }, bus = (id, s, v = 10) => ({ id, s, v });
  assert.equal(run([bus(1, 200), bus(2, 160)]).word, 'good'); assert.equal(c.keeping, 100); assert.equal(run([bus(1, 200), bus(2, 186)]).word, 'close'); assert.equal(c.keeping, 50); assert.equal(run([bus(3, 500), bus(2, 100)]).word, 'far');
  assert.equal(run([bus(1, 100), bus(2, 500)]).word, 'wait'); assert.equal(run([bus(1, 200, 0), bus(2, 188, 0)]).word, 'good', 'standing in a queue is fine'); assert.equal(c.score([bus(1, 1)], 9000), null);
  const d = new Convoy(); assert.equal(d.score([bus(1, 8990), bus(2, 8970)], 9000), 100); assert.equal(d.score([bus(1, 8990), bus(2, 4000)], 9000), 80);
});

test('the wheel changes hands with the whole duty', () => {
  const m = load('wai-panchgani'), a = new Duty(m, () => .3), b = new Duty(m, () => .9); Object.assign(a, { i: 2, time: 700, aboard: 9, carried: 12, fares: 140, late: -20, faults: { brake: 2 } }); a.stops[4].off = 5;
  assert.ok(b.take(JSON.parse(JSON.stringify(a.give())))); assert.equal(b.score, a.score); assert.equal(b.stop.name, a.stop.name); assert.equal(b.stops[4].off, 5); assert.equal(b.aboard, 9); for (const bad of [undefined, [], [1, 2], a.give().map(() => 1e9), a.give().map((v, i) => i ? v : .5)]) assert.equal(b.take(bad), false);
});
