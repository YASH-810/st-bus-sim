import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHUNK = 200, NEAR = 5, FAR = 25, VIEW = 1900;
function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function texture(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function speckle(g, w, h, n, tones, r = rng(7), size = 2) { for (let i = 0; i < n; i++) { g.fillStyle = tones[r() * tones.length | 0]; g.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size); } }
export function paint(geo, hex) {
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function mesh(pos, idx, extra = {}) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  for (const [k, [a, n]] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  return g;
}

export class World {
  constructor(scene, map) {
    this.map = map; this.chunks = new Map(); this.root = new THREE.Group(); scene.add(this.root); this.scene = scene; this.segments = [];
    const grain = texture(256, 256, (g, w, h) => { g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, w, h); speckle(g, w, h, 9000, ['#fff', '#c4c4c4', '#d8d8d8', '#b2b2b2']); });
    this.ground = new THREE.MeshLambertMaterial({ vertexColors: true, map: grain });
    this.road(); this.parapets(); this.buildings(); this.trees(); this.stones();
  }
  addSegment(obj, s) { const p = this.map.at(s); obj.userData.at = [p.x, p.z]; this.segments.push(obj); this.root.add(obj); }

  road() {
    const m = this.map;
    const tar = new THREE.MeshLambertMaterial({ map: texture(256, 512, (g, w, h) => {
      g.fillStyle = '#55565a'; g.fillRect(0, 0, w, h); speckle(g, w, h, 14000, ['#494a4e', '#626368', '#505155', '#6b6b6e']);
      g.fillStyle = '#00000018'; for (const x of [.16, .36, .6, .8]) g.fillRect(w * x, 0, w * .07, h);
      g.fillStyle = '#e6e2d4'; g.fillRect(8, 0, 5, h); g.fillRect(w - 13, 0, 5, h); g.fillRect(w / 2 - 2.5, 0, 5, h * .4);
    }) });
    const dirt = new THREE.MeshLambertMaterial({ color: '#95724f', map: this.ground.map, side: THREE.DoubleSide });
    for (let a = 0; a < m.n - 1; a += 100) {
      const b = Math.min(m.n - 1, a + 100), rp = [], ru = [], ri = [], sp = [], su = [], si = [];
      for (let i = a; i <= b; i++) {
        const h = m.headingAt(i), c = Math.cos(h), s = Math.sin(h), w = m.half[i], k = i - a;
        const put = (arr, o, dy) => arr.push(m.x[i] + c * o, m.y[i] + dy, m.z[i] - s * o);
        put(rp, w, 0); put(rp, -w, 0); ru.push(0, m.s[i] / 9, 1, m.s[i] / 9);
        for (const sd of [1, -1]) { put(sp, sd * w, 0); put(sp, sd * (w + 1.6), -.12); put(sp, sd * (w + 2.3), -1.9); su.push(0, m.s[i] / 3, .5, m.s[i] / 3, 1, m.s[i] / 3); }
        if (i < b) {
          const q = k * 2; ri.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
          for (const o of [0, 1, 3, 4]) { const q = k * 6 + o; si.push(...(o < 3 ? [q + 1, q, q + 6, q + 1, q + 6, q + 7] : [q, q + 1, q + 6, q + 1, q + 7, q + 6])); }
        }
      }
      for (const [g, mat] of [[mesh(rp, ri, { uv: [ru, 2] }), tar], [mesh(sp, si, { uv: [su, 2] }), dirt]]) { g.computeVertexNormals(); const o = new THREE.Mesh(g, mat); o.receiveShadow = true; this.root.add(o); }
    }
  }

  // White and black parapet stones wherever the ground falls away.
  parapets() {
    const m = this.map, d = new THREE.Object3D();
    const geo = new THREE.BoxGeometry(.35, 1.25, 1.5), mat = new THREE.MeshLambertMaterial({ map: texture(64, 32, (g, w, h) => { g.fillStyle = '#eceae0'; g.fillRect(0, 0, w, h); g.fillStyle = '#26282a'; g.fillRect(w / 3, 0, w / 3, h); }) });
    for (let a = 0; a < m.length; a += 400) {
      const list = [];
      for (let s = a; s < Math.min(a + 400, m.length); s += 2.6) for (const sd of [1, -1]) {
        const p = m.at(s), q = m.at(s, sd * (p.half + 14));
        if (m.terrain(q.x, q.z) > p.y - 2.5) continue;
        const r = m.at(s, sd * (p.half + 1.35)); if (m.legs(r.x, r.z).some(l => l.d < l.half + 1)) continue;
        d.position.set(r.x, r.y + .15, r.z); d.rotation.y = p.heading; d.updateMatrix(); list.push(d.matrix.clone());
      }
      this.instanced(geo, mat, list, a + 200);
    }
  }
  instanced(geo, mat, list, s, shadow = true) {
    if (!list.length) return;
    const o = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((x, i) => o.setMatrixAt(i, x)); o.castShadow = shadow; o.receiveShadow = true; o.computeBoundingSphere(); this.addSegment(o, s);
  }

  buildings() {
    const m = this.map, r = rng(11), solids = [];
    for (const b of m.buildings) {
      const v = []; for (let i = 0; i < b.p.length; i += 2) v.push([b.p[i], b.p[i + 1]]);
      solids.push({ v, h: b.h });
    }
    const centres = solids.map(({ v }) => [v.reduce((a, p) => a + p[0], 0) / v.length, v.reduce((a, p) => a + p[1], 0) / v.length]);
    // OpenStreetMap has few buildings here, so invented shops fill the two town streets.
    for (const t of m.places) for (let s = Math.max(6, t.s - 1000); s < Math.min(m.length - 6, t.s + 1000); s += 11) for (const sd of [1, -1]) {
      if (r() < .3 + Math.abs(s - t.s) / 1600) continue;
      const dp = 6 + r() * 4, p = m.at(s), c = m.at(s, sd * (p.half + 4 + dp / 2)); if (centres.some(q => Math.hypot(q[0] - c.x, q[1] - c.z) < 13)) continue;
      const w = 4 + r() * 1.2, cs = Math.cos(p.heading), sn = Math.sin(p.heading); centres.push([c.x, c.z]);
      solids.push({ h: 3.3 * (1 + (r() * 2.6 | 0)), v: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [c.x + cs * a * dp / 2 + sn * b * w, c.z - sn * a * dp / 2 + cs * b * w]) });
    }
    const tones = ['#e9d8b4', '#d9b48f', '#c9d6cf', '#e5c0ae', '#efe9dc', '#b9c7d6', '#dcca8a'], P = [], U = [], C = [], I = [], RP = [], RC = [], RI = [], col = new THREE.Color();
    for (const { v, h } of solids) {
      const edge = v.flatMap((p, i) => { const q = v[(i + 1) % v.length]; return [0, .25, .5, .75].map(t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); });
      if (edge.some(([x, z]) => m.legs(x, z).some(l => l.d < l.half + 2))) continue;
      if (THREE.ShapeUtils.area(v.map(p => new THREE.Vector2(...p))) < 0) v.reverse();
      const ys = v.map(p => m.terrain(...p)), lo = Math.min(...ys) - 1, top = Math.max(...ys) + h; col.set(tones[r() * tones.length | 0]);
      v.forEach((p, i) => {
        const q = v[(i + 1) % v.length], k = P.length / 3, n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3.2));
        P.push(p[0], lo, p[1], q[0], lo, q[1], q[0], top, q[1], p[0], top, p[1]); U.push(0, (lo - top) / 3.3, n, (lo - top) / 3.3, n, 0, 0, 0);
        for (let j = 0; j < 4; j++) C.push(col.r, col.g, col.b); I.push(k, k + 2, k + 1, k, k + 3, k + 2);
      });
      const k = RP.length / 3; for (const p of v) { RP.push(p[0], top, p[1]); RC.push(.55, .5, .46); }
      for (const t of THREE.ShapeUtils.triangulateShape(v.map(p => new THREE.Vector2(...p)), [])) RI.push(k + t[0], k + t[2], k + t[1]);
    }
    const wall = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: texture(128, 128, (g, w, h) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); speckle(g, w, h, 500, ['#f1efe9', '#e6e2d8']); g.fillStyle = '#8d8a84'; g.fillRect(0, 0, w, 5); g.fillRect(36, 30, 56, 52); g.fillStyle = '#39464c'; g.fillRect(40, 34, 48, 44); g.fillStyle = '#8d8a84'; g.fillRect(62, 34, 4, 44);
    }) });
    const a = mesh(P, I, { uv: [U, 2], color: [C, 3] }), b = mesh(RP, RI, { color: [RC, 3] });
    for (const [g, mat] of [[a, wall], [b, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })]]) { g.computeVertexNormals(); const o = new THREE.Mesh(g, mat); o.castShadow = o.receiveShadow = true; this.root.add(o); }
    this.centres = centres;
  }

  trees() {
    const m = this.map, r = rng(23), d = new THREE.Object3D(), mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const kinds = [0, 1, 2].map(k => {
      const parts = [paint(new THREE.CylinderGeometry(.13, .24, 3, 5, 1).translate(0, 1.2, 0), '#5d4632')];
      for (let i = 0; i < 4; i++) {
        const g = new THREE.IcosahedronGeometry(1.5 + r() * .7, 1).deleteAttribute('uv'), p = g.attributes.position;
        for (let j = 0; j < p.count; j++) { const f = 1 + .22 * Math.sin(p.getX(j) * 4.1 + i) * Math.cos(p.getZ(j) * 3.7 + k); p.setXYZ(j, p.getX(j) * f, p.getY(j) * f * .75, p.getZ(j) * f); }
        g.translate((r() - .5) * 2.6, 3.3 + r() * 1.5, (r() - .5) * 2.6); g.computeVertexNormals();
        const c = new THREE.Color(['#55702f', '#3f6130', '#75803a'][k]).multiplyScalar(.85 + i * .09); parts.push(paint(g, c));
      }
      return mergeGeometries(parts.map(g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
    });
    for (let a = 0; a < m.length; a += 400) {
      const lists = [[], [], []];
      for (let i = 0; i < 420; i++) {
        const s = a + r() * 400, off = 7 + r() ** 1.8 * 190, p = m.at(s, (r() < .5 ? 1 : -1) * off), k = r() * 3 | 0;
        if (Math.sin(p.x * .021) + Math.cos(p.z * .017) + r() * 1.6 < .35) continue;
        if (m.legs(p.x, p.z).some(l => l.d < l.half + 4.5) || this.centres.some(q => Math.hypot(q[0] - p.x, q[1] - p.z) < 8)) continue;
        d.position.set(p.x, m.terrain(p.x, p.z) - .3, p.z); d.rotation.y = r() * 6.3; const z = .7 + r() * .8; d.scale.set(z, z * (.85 + r() * .4), z); d.updateMatrix(); lists[k].push(d.matrix.clone());
      }
      lists.forEach((l, k) => this.instanced(kinds[k], mat, l, a + 200));
    }
  }

  // State highway kilometre stones, counting down to the destination.
  stones() {
    const m = this.map, end = m.places.at(-1), geo = new THREE.BoxGeometry(.7, 1.1, .22);
    for (let km = 1; end.s - km * 1000 > 0; km++) {
      const s = end.s - km * 1000, p = m.at(s, m.at(s).half + 1), face = new THREE.MeshLambertMaterial({ map: texture(128, 200, (g, w, h) => {
        g.fillStyle = '#f2efe4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d7a46'; g.fillRect(0, 0, w, 62); g.textAlign = 'center'; g.fillStyle = '#111'; g.font = '600 34px "Nirmala UI",sans-serif'; g.fillText(end.mr, w / 2, 112); g.font = '700 58px sans-serif'; g.fillText(km, w / 2, 175);
      }, false) });
      const o = new THREE.Mesh(geo, face); o.position.set(p.x, p.y + .4, p.z); o.rotation.y = p.heading; o.castShadow = true; this.addSegment(o, s);
    }
  }

  chunk(cx, cz, cell) {
    const m = this.map, N = CHUNK / cell, W = N + 3, X = cx * CHUNK, Z = cz * CHUNK, drop = cell === FAR ? 1 : 0, H = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = m.terrain(X + (i - 1) * cell, Z + (j - 1) * cell, cell) - drop;
    const P = [], NR = [], U = [], C = [], I = [], v = new THREE.Vector3(), c = new THREE.Color(), dry = new THREE.Color('#a39a58'), green = new THREE.Color('#6f8442'), rock = new THREE.Color('#77604c');
    const put = (i, j, sink) => {
      const k = (j + 1) * W + i + 1, x = X + i * cell, z = Z + j * cell, y = H[k]; v.set(H[k - 1] - H[k + 1], 2 * cell, H[k - W] - H[k + W]).normalize();
      P.push(x, y - sink, z); NR.push(v.x, v.y, v.z); U.push(i * cell / 7, j * cell / 7);
      const n = .5 + .25 * (Math.sin(x * .013 + Math.sin(z * .009) * 2) + Math.cos(z * .017 + Math.sin(x * .011) * 2));
      c.copy(dry).lerp(green, n).lerp(rock, THREE.MathUtils.smoothstep(1 - v.y, .1, .32)); C.push(c.r, c.g, c.b);
    };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(i, j, 0);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
    // Skirts hide the cracks between detail levels.
    for (const f of [t => [t, 0], t => [N, t], t => [N - t, N], t => [0, N - t]]) for (let t = 0; t < N; t++) {
      const k = P.length / 3; put(...f(t), 0); put(...f(t + 1), 0); put(...f(t), cell * .8); put(...f(t + 1), cell * .8); I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const o = new THREE.Mesh(mesh(P, I, { normal: [NR, 3], uv: [U, 2], color: [C, 3] }), this.ground); o.receiveShadow = true; return o;
  }
  // Builds missing chunks, nearest first. `budget` is milliseconds per call.
  update(x, z, budget = 5) {
    const t0 = performance.now(), R = Math.ceil(VIEW / CHUNK), cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), todo = [];
    for (const o of this.segments) o.visible = Math.hypot(o.userData.at[0] - x, o.userData.at[1] - z) < 1100;
    for (const [k, c] of this.chunks) if (Math.hypot((c.x + .5) * CHUNK - x, (c.z + .5) * CHUNK - z) > VIEW + 400) { this.root.remove(c.o); c.o.geometry.dispose(); this.chunks.delete(k); }
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = cx + i, Z = cz + j, d = Math.hypot((X + .5) * CHUNK - x, (Z + .5) * CHUNK - z); if (d > VIEW) continue;
      const have = this.chunks.get(X + ',' + Z), cell = d < 480 || (have?.cell === NEAR && d < 560) ? NEAR : FAR;
      if (have?.cell !== cell) todo.push({ X, Z, d: d + (have ? 0 : -300), cell });
    }
    todo.sort((a, b) => a.d - b.d);
    for (const q of todo) {
      const k = q.X + ',' + q.Z, old = this.chunks.get(k), o = this.chunk(q.X, q.Z, q.cell);
      if (old) { this.root.remove(old.o); old.o.geometry.dispose(); }
      this.root.add(o); this.chunks.set(k, { o, cell: q.cell, x: q.X, z: q.Z });
      if (performance.now() - t0 > budget) break;
    }
    return todo.length;
  }
  dispose() { this.scene.remove(this.root); this.root.traverse(o => { o.geometry?.dispose(); }); }
}
