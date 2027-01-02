// Rock detail and the far hills. node --test src/relief.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { RouteMap } from './map.js';
import { rugged } from './relief.js';
for (const name of ['wai-panchgani', 'tamhini-ghat', 'malshej-ghat', 'khopoli-lonavala', 'missing-link']) test(name + ': gullies and ledges on the slopes, none by the road or on flat land', () => {
  const b = readFileSync(`public/map/${name}.dat`), json = JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')), m = new RouteMap({ ...json, cover: new Uint8Array(gunzipSync(readFileSync(`public/map/${name}-cover.dat`))) }, new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  const t = performance.now(), W = rugged(m), ms = performance.now() - t, { x0, z0, nx, nz, cell } = m.grid; let low = 0, high = 0, much = 0, n = 0;
  for (let s = 0; s < m.length; s += 4) for (const side of [-40, -15, 0, 15, 40]) { const p = m.at(s, side); assert.equal(m.detail(p.x, p.z), 0); }
  for (let j = 3; j < nz - 3; j += 3) for (let i = 3; i < nx - 3; i += 3) { const x = x0 + i * cell, z = z0 + j * cell, d = m.detail(x, z); low = Math.min(low, d); high = Math.max(high, d); n++; much += Math.abs(d) > 3; if (Math.hypot(m.ground(x + 30, z) - m.ground(x - 30, z), m.ground(x, z + 30) - m.ground(x, z - 30)) / 60 < .19) assert.ok(Math.abs(d) < .5, `flat land stays flat: ${d}`); }
  assert.ok(low > -25 && high < 25, `${low} ${high}`); assert.ok(much > n * .03); const again = new RouteMap(m.json, m.heights, true); rugged(again, W); assert.equal(again.detail(x0 + 3000, z0 + 1500), m.detail(x0 + 3000, z0 + 1500));
  // The far file lies exactly over the near land
  const f = gunzipSync(readFileSync(`public/map/${name}-far.dat`)), [fx, fz, fc, fn, fm] = new Int32Array(f.buffer.slice(f.byteOffset, f.byteOffset + 20)), H = new Int16Array(f.buffer.slice(f.byteOffset + 20, f.byteOffset + f.length)); assert.equal(H.length, fn * fm); let off = 0, k = 0;
  for (let j = 0; j < fm; j++) for (let i = 0, y = 0; i < fn; i++) { y += H[j * fn + i]; const x = fx + i * fc, z = fz + j * fc; if (x > x0 && z > z0 && x < x0 + (nx - 2) * cell && z < z0 + (nz - 2) * cell) { off += Math.abs(m.ground(x, z) - y); k++; } } assert.ok(off / k < 2.5, `${off / k}`);
  console.log(name, 'setup', Math.round(ms), 'ms, detail', low.toFixed(1), 'to', high.toFixed(1), 'm, on', (much / n * 100).toFixed(0) + '% of the land');
});
