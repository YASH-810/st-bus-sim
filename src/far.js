// The real hills beyond the near land, out to 14 km: heights from public/map/<road>-far.dat (tools/build-hills.mjs).
import * as THREE from 'three';
import { crags, steep } from './relief.js';
import { landColour } from './world.js';
const TILE = 3840, EDGE = 1700, AWAY = 14000, sm = THREE.MathUtils.smoothstep;
// Haze for everything in the game: on a clear day a far hill keeps a little of its own colour, so the skyline shows. In rain and cloud it is gone.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('smoothstep( fogNear, fogFar, vFogDepth )', 'min( smoothstep( fogNear, fogFar, vFogDepth ), mix( 1., .58 + .32 * smoothstep( 2000., 14000., vFogDepth ), smoothstep( 1050., 1350., fogFar ) ) )');

const [WOOD, ROCK] = ['#566a38', '#77604c'].map(c => new THREE.Color(c));
// Lava sheets: every second band of rock is darker
export const band = y => 1 - .16 * sm(Math.abs((y / 55 % 2 + 2) % 2 - 1), .35, .65);
function shade(m, x, z, c, slope, y) { landColour(m, x, z, c, true); if (!m.cover(x, z)) c.lerp(WOOD, sm(slope, .15, .4)); const r = sm(slope, .75, 1.2); return r ? c.lerp(ROCK, r).multiplyScalar(.9 * (1 - r * (1 - band(y)))) : c.multiplyScalar(.9); } // .9: the near land has a speckled texture over its colour

export async function loadFar(r) {
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), [x0, z0, cell, nx, nz] = new Int32Array(b, 0, 5), H = new Int16Array(b.slice(20));
  for (let j = 0; j < nz; j++) for (let i = 1; i < nx; i++) H[j * nx + i] += H[j * nx + i - 1]; return { x0, z0, cell, nx, nz, H };
}
export class Far {
  constructor(world, data) {
    Object.assign(this, data, { m: world.map, root: new THREE.Group(), tiles: new Map(), at: { value: new THREE.Vector2() } }); world.root.add(this.root);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true }); this.mat.onBeforeCompile = s => { s.uniforms.uAt = this.at; // near the bus it steps back for the near land, and lies a little lower where the two meet
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uAt; varying float vD;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvD=distance(position.xz,uAt); transformed.y-=20.*(1.-smoothstep(1900.,2500.,vD));');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vD;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif(vD<${EDGE}.) discard;`); };
  }
  ground(x, z) { const { x0, z0, cell, nx, nz, H } = this, fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * nx + i; return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + nx] * (1 - u) + H[k + nx + 1] * u) * v; }
  height(x, z, c) {
    const g = this.m.grid; if (x > g.x0 + 60 && z > g.z0 + 60 && x < g.x0 + (g.nx - 5) * g.cell && z < g.z0 + (g.nz - 5) * g.cell) return this.m.ground(x, z) + this.m.detail(x, z, c); // the same as the near land
    const y = this.ground(x, z), s = steep(Math.hypot(this.ground(x + 60, z) - this.ground(x - 60, z), this.ground(x, z + 60) - this.ground(x, z - 60)) / 120); return s ? y + s * crags(x, z, y, c) : y;
  }
  tile(X, Z, c) {
    const N = TILE / c, W = N + 3, Y = new Float32Array(W * W), P = [], R = [], C = [], I = [], v = new THREE.Vector3(), t = new THREE.Color(); for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) Y[j * W + i] = this.height(X + (i - 1) * c, Z + (j - 1) * c, c);
    const put = (i, j, sink) => { const k = (j + 1) * W + i + 1; v.set(Y[k - 1] - Y[k + 1], 2 * c, Y[k - W] - Y[k + W]); const slope = Math.hypot(v.x, v.z) / v.y; v.normalize(); P.push(X + i * c, Y[k] - sink, Z + j * c); R.push(v.x, v.y, v.z); shade(this.m, X + i * c, Z + j * c, t, slope, Y[k]); C.push(t.r, t.g, t.b); };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(i, j, 0); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    for (const f of [t => [t, 0], t => [N, t], t => [N - t, N], t => [0, N - t]]) for (let t = 0; t < N; t++) { const k = P.length / 3; put(...f(t), 0); put(...f(t + 1), 0); put(...f(t), c); put(...f(t + 1), c); I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } // skirts hide the cracks
    const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', P], ['normal', R], ['color', C]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); g.setIndex(I); return new THREE.Mesh(g, this.mat);
  }
  // At most one tile a call, the nearest missing one first. `low`: coarser, for weak devices
  update(x, z, hide, low) {
    this.root.visible = !hide; if (hide) return 0; this.at.value.set(x, z); const a = Math.floor(x / TILE), b = Math.floor(z / TILE), todo = [], keep = new Set(), R = Math.ceil(AWAY / TILE);
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = (a + i) * TILE, Z = (b + j) * TILE, d = Math.hypot(X + TILE / 2 - x, Z + TILE / 2 - z), id = X + ',' + Z, have = this.tiles.get(id), of = d => (d < 5000 ? 60 : d < 9000 ? 120 : 240) * (low && d < 9000 ? 2 : 1);
      if (d > (low ? 10000 : AWAY) + (have ? 400 : 0) || X + TILE <= this.x0 || Z + TILE <= this.z0 || X >= this.x0 + this.nx * this.cell || Z >= this.z0 + this.nz * this.cell) continue;
      keep.add(id); const c = of(d); if (!have || have.c !== c && of(d - 400) !== have.c && of(d + 400) !== have.c) todo.push({ id, X, Z, c, d: d + (have ? 1e5 : 0) }); // the mesh changes only well past the limit, so it does not flicker
    }
    for (const [id, q] of this.tiles) if (!keep.has(id)) this.drop(id, q); todo.sort((p, q) => p.d - q.d); const q = todo[0]; if (!q) return 0;
    const o = this.tile(q.X, q.Z, q.c), old = this.tiles.get(q.id); if (old) this.drop(q.id, old); this.root.add(o); this.tiles.set(q.id, { o, c: q.c }); return todo.length - 1;
  }
  drop(id, q) { this.root.remove(q.o); q.o.geometry.dispose(); this.tiles.delete(id); }
}
