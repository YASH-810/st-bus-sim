import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { RouteMap } from './map.js';
import { Bus, autopilot } from './bus.js';

const json = JSON.parse(readFileSync('public/map/wai-panchgani.json', 'utf8')), bin = readFileSync('public/map/wai-panchgani.bin');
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

test('bus model has every moving part and lamp the game needs', () => {
  const b = gunzipSync(readFileSync('public/models/lalpari.bin')), g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  const nodes = g.nodes.map(n => n.name), mats = g.materials.map(m => m.name);
  for (const n of ['door', 'steering', 'lever', 'wiperL', 'wiperR', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) assert.ok(nodes.includes(n), n);
  for (const n of g.nodes.filter(n => n.name.startsWith('wiper'))) assert.ok(n.translation[1] > 2.6, n.name + ' must hang above the windscreen');
  for (const n of ['glass', 'lampHead', 'lampTail', 'lampBrake', 'lampLeft', 'lampRight', 'lampReverse']) assert.ok(mats.includes(n), n);
});
