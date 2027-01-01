// Lighter triangles for the bus seen from outside: node tools/build-far.mjs (run it again after tools/build-bus.py)
// Writes only index lists, which point into the vertices of lalpari.dat. Uses meshoptimizer, which comes with three.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { MeshoptSimplifier as S } from 'three/addons/libs/meshopt_simplifier.module.js';
const ERROR = .01; // metres. The outside camera is 13 m away, where one pixel is about 20 mm
await S.ready; const b = gunzipSync(readFileSync('public/models/lalpari.dat')), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n)), base = 28 + n;
const read = i => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType], at = base + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), k = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]; return new T(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + a.count * k * T.BYTES_PER_ELEMENT)); };
const list = []; let was = 0, now = 0;
const visit = i => { const q = g.nodes[i]; for (const p of g.meshes[q.mesh]?.primitives ?? []) {
  const idx = Uint32Array.from(read(p.indices)), pos = read(p.attributes.POSITION), nor = read(p.attributes.NORMAL), uv = p.attributes.TEXCOORD_0 === undefined ? null : read(p.attributes.TEXCOORD_0), count = pos.length / 3, attr = new Float32Array(count * 5);
  for (let k = 0; k < count; k++) { attr.set(nor.subarray(k * 3, k * 3 + 3), k * 5); if (uv) attr.set(uv.subarray(k * 2, k * 2 + 2), k * 5 + 3); }
  const [r] = S.simplifyWithAttributes(idx, pos, 3, attr, 5, [.01, .01, .01, .5, .5], null, 0, ERROR, ['ErrorAbsolute', 'Prune']); list.push(count, r.length, ...r); was += idx.length / 3; now += r.length / 3; }
  for (const c of q.children ?? []) visit(c); };
g.scenes[0].nodes.forEach(visit); const out = gzipSync(Buffer.from(Uint32Array.from(list).buffer), { level: 9 }); writeFileSync('public/models/lalpari-far.dat', out); console.log({ was, now, bytes: out.length });
