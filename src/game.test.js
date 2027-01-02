import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { RouteMap } from './map.js';
import { Bus, autopilot } from './bus.js';
import { Duty } from './duty.js';
import { Walker, toBus } from './walk.js';

const json = JSON.parse(readFileSync('public/map/wai-panchgani.json', 'utf8')), bin = readFileSync('public/map/wai-panchgani.dat');
const load = rev => new RouteMap(json, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)), rev);

test('road is drivable: grade and bend radius', () => {
  const m = load(); let g = 0, c = 0, ci = 0;
  for (let i = 1; i < m.n; i++) { g = Math.max(g, Math.abs(m.y[i] - m.y[i - 1]) / (m.s[i] - m.s[i - 1])); if (Math.abs(m.curv[i]) > c) { c = Math.abs(m.curv[i]); ci = i; } }
  console.log({ km: m.length / 1000, maxGrade: g, minRadius: 1 / c, at: m.s[ci] });
  assert.ok(g < .12); assert.ok(1 / c > 8);
});

test('terrain mesh never pokes through the road', () => {
  const m = load(), C = 5, bad = [];
  const h = new Map(), v = (i, j) => { const k = i + ',' + j; if (!h.has(k)) h.set(k, m.terrain(i * C, j * C, C)); return h.get(k); };
  for (let s = 0; s < m.length; s += 3) for (const f of [-1, -.5, 0, .5, 1]) {
    const c = m.at(s), p = m.at(s, f * c.half), i = Math.floor(p.x / C), j = Math.floor(p.z / C), u = p.x / C - i, w = p.z / C - j;
    // Same triangle split as the game mesh
    const y = u + w < 1 ? v(i, j) + (v(i + 1, j) - v(i, j)) * u + (v(i, j + 1) - v(i, j)) * w
      : v(i + 1, j + 1) + (v(i, j + 1) - v(i + 1, j + 1)) * (1 - u) + (v(i + 1, j) - v(i + 1, j + 1)) * (1 - w);
    if (y > p.y - .03) bad.push([s, f, +(y - p.y).toFixed(2)]);
  }
  assert.equal(bad.length, 0, `${bad.length} bad points: ${JSON.stringify(bad.slice(0, 12))}`);
});

for (const rev of [false, true]) test(`driver completes the route ${rev ? 'down' : 'up'} the ghat`, () => {
  const m = load(rev), b = new Bus(m); b.parked = false;
  let t = 0, scrape = 0, hot = 0, where = new Set();
  while (b.s < m.length - 32 && t < 3600) { b.step(1 / 60, autopilot(b)); t += 1 / 60; if (b.scrape) { scrape += 1 / 60; where.add(Math.round(b.s / 20) * 20); } hot = Math.max(hot, b.temp); }
  console.log({ rev, minutes: t / 60, avgKmh: b.s / t * 3.6, scrape, where: [...where], hot });
  assert.ok(b.s >= m.length - 32, `stuck at ${b.s}`); assert.ok(scrape < 1);
});

test('brakes: stop from 60 km/h, fade when hot, lock when out of air', () => {
  const m = load(), b = new Bus(m, 3000); b.parked = false;
  // Straightest flat 200 m, steered, so wall contact and slope do not change the result.
  let at = 0, low = Infinity;
  for (let s = 100; s < m.length - 300; s += 20) { let c = 0; for (let k = 0; k < 200; k += 10) { const q = m.at(s + k); c += Math.abs(q.curv) * 100 + Math.abs(m.at(s + k + 10).y - q.y); } if (c < low) { low = c; at = s; } }
  const stop = temp => {
    b.place(at); b.parked = false; b.temp = temp; b.v = 60 / 3.6; let d = 0, hit = 0;
    while (b.v > 0 && d < 500) { b.step(1 / 60, { brake: 1, steer: autopilot(b).steer }); d += b.v / 60; hit = Math.max(hit, b.scrape); }
    assert.equal(hit, 0); return d;
  };
  const cold = stop(40), hot = stop(650); console.log({ cold, hot });
  assert.ok(cold > 20 && cold < 45); assert.ok(hot > cold * 1.5);
  b.place(3000); b.parked = false; for (let i = 0; i < 60; i++) { b.step(1 / 60, { brake: i % 2 }); } assert.ok(b.air < 3.5 && b.spring);
});

for (const rev of [false, true]) test(`duty: every stop served on time ${rev ? 'down' : 'up'} the ghat`, () => {
  const m = load(rev), b = new Bus(m), d = new Duty(m, () => .5), ctl = { door: false }, lates = []; b.parked = false; let bells = 0, i = 0, waiting = d.stops.reduce((a, s) => a + s.wait, 0);
  for (const [k, s] of d.stops.entries()) assert.ok(!k || s.s - d.stops[k - 1].s > 800, `${s.name} too close`);
  while (!d.done && d.time < 3600) { b.step(1 / 60, d.auto(b, ctl)); for (const e of d.update(1 / 60, b, ctl.door)) if (e.bell === 2) bells++; if (d.phase === 'serve' && lates.length <= d.i) lates.push(Math.round(d.late)); }
  console.log({ rev, lates, score: d.score, faults: d.faults, carried: d.carried, fares: d.fares, minutes: d.time / 60, at: d.stops.map(s => Math.round(s.s)) });
  assert.ok(d.done); assert.equal(d.aboard, 0); assert.equal(d.carried, waiting); assert.equal(bells, d.stops.length - 1); assert.deepEqual(d.faults, {}); assert.equal(d.score, 100);
});

test('duty: faults for leaving early, skipping a stop and an open door', () => {
  const m = load(), b = new Bus(m), d = new Duty(m, () => .5), run = (n, door) => { for (let i = 0; i < n; i++) d.update(.1, b, door); };
  run(150, true); assert.equal(d.phase, 'ready'); b.v = 3; run(1, true); assert.deepEqual(d.faults, { bell: 1, door: 1 }); assert.equal(d.i, 1);
  const off = d.stops[1].off; b.s = d.stops[1].s + 30; run(1, false); assert.equal(d.faults.missed, 1); assert.equal(d.i, 2); assert.ok(d.stops[2].off >= off); assert.equal(d.score, 78);
});

for (const rev of [false, true]) test(`missing link: real tunnels and bridges, and a clean non-stop duty ${rev ? 'down' : 'up'}`, () => {
  const j = JSON.parse(readFileSync('public/map/missing-link.json', 'utf8')), b0 = readFileSync('public/map/missing-link.dat'), m = new RouteMap(j, new Int16Array(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.length)), rev);
  const long = m.spans.find(q => q.name === 'Tunnel 2'), bridge = m.spans.find(q => q.cable), km = (m.s[long.b] - m.s[long.a]) / 1000, c = m.at((m.s[bridge.a] + m.s[bridge.b]) / 2); let high = 0, steep = 0;
  for (let i = bridge.a; i < bridge.b; i++) high = Math.max(high, m.y[i] - m.ground(m.x[i], m.z[i])); for (let i = 1; i < m.n; i++) steep = Math.max(steep, Math.abs(m.y[i] - m.y[i - 1]) / (m.s[i] - m.s[i - 1]));
  for (let s = 2; s < m.length - 2; s += 7) { const p = m.at(s), t = m.terrain(p.x, p.z); assert.ok(p.i && m.kind[p.i] === 2 ? t > p.y + 11 : t < p.y, `ground at ${s}`); }
  const b = new Bus(m), d = new Duty(m, () => .5), ctl = { door: false }; b.parked = false; let scrape = 0, top = 0, hot = 0; while (!d.done && d.time < 2400) { b.step(1 / 60, d.auto(b, ctl)); d.update(1 / 60, b, ctl.door); scrape += b.scrape > 0; top = Math.max(top, b.v); hot = Math.max(hot, b.temp); }
  console.log({ km, high, steep, minutes: d.time / 60, late: d.late, top: top * 3.6, hot, scrape, faults: d.faults, score: d.score });
  assert.ok(km > 8.7 && km < 9); assert.ok(high > 110 && high < 145); assert.ok(steep < .06); assert.ok(d.done); assert.equal(scrape, 0); assert.ok(top * 3.6 <= 81); assert.equal(d.score, 100);
});

for (const rev of [false, true]) test(`khopoli to lonavala, stand to stand: town, highway, expressway ${rev ? 'down' : 'up'}`, () => {
  const j = JSON.parse(readFileSync('public/map/khopoli-lonavala.json', 'utf8')), b0 = readFileSync('public/map/khopoli-lonavala.dat'), m = new RouteMap(j, new Int16Array(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.length)), rev); let steep = 0, tight = 0, where = 0;
  for (let i = 1; i < m.n; i++) { steep = Math.max(steep, Math.abs(m.y[i] - m.y[i - 1]) / (m.s[i] - m.s[i - 1])); if (Math.abs(m.curv[i]) > tight) { tight = Math.abs(m.curv[i]); where = m.s[i]; } } assert.deepEqual([...new Set(m.zone)].sort(), [0, 1, 2]);
  for (let s = 2; s < m.length - 2; s += 9) { const p = m.at(s), t = m.terrain(p.x, p.z); assert.ok(m.kind[p.i] === 2 ? t > p.y + 11 : t < p.y, `ground at ${s}: ${t - p.y}`); }
  const b = new Bus(m), d = new Duty(m, () => .5), ctl = { door: false }, lates = [], hit = []; b.parked = false; let hot = 0; while (!d.done && d.time < 5400) { b.step(1 / 60, d.auto(b, ctl)); if (m.yard(b.s) > .9) assert.ok(b.side < m.at(b.s).half + 9 - 1.2, 'keeps clear of the platform and the parked buses'); d.update(1 / 60, b, ctl.door); if (b.scrape > .29) hit.push(Math.round(b.s)); hot = Math.max(hot, b.temp); if (d.phase === 'serve' && lates.length <= d.i) lates.push(Math.round(d.late)); }
  console.log({ rev, steep, radius: 1 / tight, where, minutes: d.time / 60, lates, hot, hit: [...new Set(hit)].slice(0, 9), faults: d.faults, score: d.score, stops: d.stops.map(q => Math.round(q.s)), at: b.s });
  assert.ok(steep < .1); assert.ok(1 / tight > 11); assert.ok(d.done); assert.equal(hit.length, 0); assert.equal(d.score, 100);
});
test('land beside the road has no straight cliffs where the search for the road ends', () => {
  for (const name of ['wai-panchgani', 'tamhini-ghat', 'malshej-ghat']) {
    const b0 = readFileSync(`public/map/${name}.dat`), m = new RouteMap(JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), new Int16Array(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.length)));
    for (let s = 150; s < m.length - 150; s += 40) { const p = m.at(s), c = Math.round(p.x / 40) * 40, r = Math.round(p.z / 40) * 40; for (let k = -2; k <= 2; k++) for (let o = -90; o <= 90; o += 15) for (const [x, z, dx, dz] of [[c + k * 40, p.z + o, .01, 0], [p.x + o, r + k * 40, 0, .01]]) { const step = Math.abs(m.terrain(x - dx, z - dz) - m.terrain(x + dx, z + dz)); assert.ok(step < 1, `${name} at ${s}: a ${step.toFixed(1)} m step`); } }
  }
});
for (const name of ['tamhini-ghat', 'malshej-ghat']) for (const rev of [false, true]) test(`${name}: a clean duty from the foot to the plateau ${rev ? 'down' : 'up'}`, () => {
  const j = JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), b0 = readFileSync(`public/map/${name}.dat`), m = new RouteMap(j, new Int16Array(b0.buffer.slice(b0.byteOffset, b0.byteOffset + b0.length)), rev); let steep = 0, tight = 0, where = 0;
  for (let i = 1; i < m.n; i++) { steep = Math.max(steep, Math.abs(m.y[i] - m.y[i - 1]) / (m.s[i] - m.s[i - 1])); if (Math.abs(m.curv[i]) > tight) { tight = Math.abs(m.curv[i]); where = m.s[i]; } }
  for (let s = 2; s < m.length - 2; s += 9) { const p = m.at(s), t = m.terrain(p.x, p.z); assert.ok(m.kind[p.i] === 2 ? t > p.y + 11 : t < p.y, `ground at ${s}: ${t - p.y}`); }
  const b = new Bus(m), d = new Duty(m, () => .5), ctl = { door: false }, lates = [], hit = []; b.parked = false; let hot = 0; while (!d.done && d.time < 5400) { b.step(1 / 60, d.auto(b, ctl)); if (m.yard(b.s) > .9) assert.ok(b.side < m.at(b.s).half + 9 - 1.2, 'keeps clear of the platform and the parked buses'); d.update(1 / 60, b, ctl.door); if (b.scrape > .29) hit.push(Math.round(b.s)); hot = Math.max(hot, b.temp); if (d.phase === 'serve' && lates.length <= d.i) lates.push(Math.round(d.late)); }
  console.log({ rev, steep, radius: 1 / tight, where, minutes: d.time / 60, lates, hot, hit: [...new Set(hit)].slice(0, 9), faults: d.faults, score: d.score, stops: d.stops.map(q => Math.round(q.s)), at: b.s });
  assert.ok(steep < .1); assert.ok(1 / tight > 11); assert.ok(hot < 450); assert.ok(d.done); assert.equal(hit.length, 0); assert.equal(d.score, 100);
});

test('driver walks: aisle, closed door, out, round the bus without passing through it, and back in', () => {
  const m = load(), b = new Bus(m, 300), w = new Walker(m, []), go = (n, turn, go = 1, door = true) => { let r = ''; for (let i = 0; i < n * 60 && !r; i++) r = w.step(1 / 60, { turn, go }, b, door); return r; };
  w.heading = Math.PI; go(8, 0); assert.ok(w.inside && Math.abs(w.x) < .25 && w.z < -2.7, 'reaches the back seats'); w.heading = 0; go(8, 0); assert.ok(w.z > 5.2);
  w.z = 5; w.heading = Math.PI / 2; assert.equal(go(3, 0, 1, false), 'shut'); assert.ok(w.inside); assert.equal(go(3, 0), 'out'); assert.ok(!w.inside && w.nearDoor(b)); assert.ok(Math.abs(w.y - b.y) < .5);
  for (const a of [-Math.PI / 2, 0, Math.PI, 2, -2]) { w.heading = b.heading + a; for (let i = 0; i < 200; i++) { w.step(1 / 60, { go: 1, run: true }, b, true); const [x, z] = toBus(b, w.x, w.z); assert.ok(Math.abs(x) > 1.25 || z > 7.5 || z < -3.5, `inside the bus at ${x},${z}`); } }
  const h = { v: [[w.x - 6, w.z + 2], [w.x + 6, w.z + 2], [w.x + 6, w.z + 9], [w.x - 6, w.z + 9]] }, z = w.z; w.solids = [h]; w.heading = 0; go(3, 0); assert.ok(w.z < z + 2, 'a house is solid'); w.board(); assert.ok(w.inside);
});

test('bus model has every moving part and lamp the game needs', () => {
  const b = gunzipSync(readFileSync('public/models/lalpari.dat')), g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  const far = new Uint32Array(Uint8Array.from(gunzipSync(readFileSync('public/models/lalpari-far.dat'))).buffer), counts = []; for (let i = 0; i < far.length; i += 2 + far[i + 1]) { counts.push(far[i]); assert.ok(far.subarray(i + 2, i + 2 + far[i + 1]).every(v => v < far[i])); }
  const order = []; const visit = i => { for (const p of g.meshes[g.nodes[i].mesh]?.primitives ?? []) order.push(g.accessors[p.attributes.POSITION].count); for (const c of g.nodes[i].children ?? []) visit(c); }; g.scenes[0].nodes.forEach(visit); assert.deepEqual(counts, order, 'run tools/build-far.mjs again');
  const nodes = g.nodes.map(n => n.name), mats = g.materials.map(m => m.name);
  for (const n of ['door', 'steering', 'lever', 'wiperL', 'wiperR', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) assert.ok(nodes.includes(n), n);
  for (const n of g.nodes.filter(n => n.name.startsWith('wiper'))) assert.ok(n.translation[1] > 2.6, n.name + ' must hang above the windscreen');
  for (const n of ['glass', 'lampHead', 'lampTail', 'lampBrake', 'lampLeft', 'lampRight', 'lampReverse']) assert.ok(mats.includes(n), n);
});
