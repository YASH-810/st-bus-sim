import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { YARD } from './map.js';
import { Scenery, surfaces } from './look.js';

const COVER = ['#a39a58', '#4c6631', '#84884a', '#a09a56', '#98a04c', '#a08d6e', '#a98c66', '#ddd', '#7d7a5c', '#6f8450'].map(c => new THREE.Color(c)), CROP = ['#7f9a3e', '#a8a24e', '#8a6f4a', '#b5a35a', '#6c8f3a', '#99804f', '#8fa348'].map(c => new THREE.Color(c));
const CHUNK = 200, NEAR = 5, FAR = 25, VIEW = 1900;
export function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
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
    this.solids = []; this.mats = {}; this.taken = new Set(); this.parked = []; this.road(); this.barriers(); this.parapets(); this.reserve(); this.surroundings(); this.buildings(); this.trees(); this.stones(); this.structures(); this.boards();
  }
  // Ground already used by a house, side road or water, in 8 m squares
  take(x, z, r = 0) { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) this.taken.add((Math.floor(x / 8) + a) * 100003 + Math.floor(z / 8) + b); }
  free(x, z) { return !this.taken.has(Math.floor(x / 8) * 100003 + Math.floor(z / 8)); }
  addSegment(obj, s) { const p = this.map.at(s); obj.userData.at = [p.x, p.z]; this.segments.push(obj); this.root.add(obj); }

  road() {
    const m = this.map;
    const tarFor = lanes => new THREE.MeshLambertMaterial({ map: texture(256, 512, (g, w, h) => {
      g.fillStyle = '#55565a'; g.fillRect(0, 0, w, h); speckle(g, w, h, 14000, ['#494a4e', '#626368', '#505155', '#6b6b6e']);
      g.fillStyle = '#00000018'; if (lanes === 2) for (const x of [.16, .36, .6, .8]) g.fillRect(w * x, 0, w * .07, h);
      g.fillStyle = '#e6e2d4'; g.fillRect(8, 0, 5, h); g.fillRect(w - 13, 0, 5, h); for (let k = 1; k < lanes; k++) g.fillRect(w * k / lanes - 5 / lanes, 0, 10 / lanes, h * .4);
    }) }), edge = color => new THREE.MeshLambertMaterial({ color, map: this.ground.map, side: THREE.DoubleSide });
    const tars = { tar: tarFor(2), tar4: tarFor(4), dirt: edge('#95724f'), verge: edge('#8f8d86') }; Object.assign(this.mats, tars, { ground: this.ground });
    for (let a = 0, b; a < m.n - 1; a = b) {
      const wide = m.zone[a] === 2, tar = wide ? tars.tar4 : tars.tar, dirt = m.zone[a] ? tars.verge : tars.dirt; for (b = a + 1; b < m.n - 1 && b < a + 100 && m.zone[b] === m.zone[a];) b++;
      const rp = [], ru = [], ri = [], sp = [], su = [], si = [];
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
        const p = m.at(s); if (m.zone[p.i] === 2 || p.i && m.kind[p.i] === 2 || sd > 0 && m.yard(s) > 0) continue; const q = m.at(s, sd * (p.half + 14));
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
    // Houses on ground the satellite sees as built-up; the map itself has few of them drawn.
    const g = m.grid, near = new Set(); for (let i = 0; i < m.n; i += 8) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (!m.depth(m.s[i])) near.add((Math.floor(m.x[i] / 200) + a) * 100003 + Math.floor(m.z[i] / 200) + b);
    for (let j = 1; j < g.nz - 1; j++) for (let i = 1; i < g.nx - 1; i++) {
      if (m.json.cover?.[j * g.nx + i] !== 5) continue; const x = g.x0 + i * g.cell + (r() - .5) * 6, z = g.z0 + j * g.cell + (r() - .5) * 6; if (r() > .55 || !near.has(Math.floor(x / 200) * 100003 + Math.floor(z / 200))) continue;
      const w = 3.4 + r() * 2.2, d = 3.2 + r() * 2, a = Math.sin(x * .004) + Math.cos(z * .005) + (r() < .2 ? 1.57 : 0), cs = Math.cos(a), sn = Math.sin(a), v = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([p, q]) => [x + cs * p * w + sn * q * d, z - sn * p * w + cs * q * d]);
      if (v.every(p => this.free(...p)) && !m.buildings.some(b => Math.hypot(b.p[0] - x, b.p[1] - z) < 16)) { solids.push({ v, h: 3.3 * (1 + (r() * r() * 3.4 | 0)) }); this.take(x, z, 1); }
    }
    for (const b of m.buildings) {
      const v = []; for (let i = 0; i < b.p.length; i += 2) v.push([b.p[i], b.p[i + 1]]);
      solids.push({ v, h: Math.min(b.h, 42) });
    }
    const centres = solids.map(({ v }) => [v.reduce((a, p) => a + p[0], 0) / v.length, v.reduce((a, p) => a + p[1], 0) / v.length]);
    // OpenStreetMap has few buildings here, so invented shops fill the two town streets.
    if (!m.json.express) for (const t of m.places) for (let s = Math.max(6, t.s - 1000); s < Math.min(m.length - 6, t.s + 1000); s += 11) for (const sd of [1, -1]) { if (m.wide(s)) continue;
      if (r() < .3 + Math.abs(s - t.s) / 1600) continue;
      const dp = 6 + r() * 4, p = m.at(s), c = m.at(s, sd * (p.half + 4 + dp / 2)); if (centres.some(q => Math.hypot(q[0] - c.x, q[1] - c.z) < 13)) continue;
      const w = 4 + r() * 1.2, cs = Math.cos(p.heading), sn = Math.sin(p.heading); centres.push([c.x, c.z]);
      solids.push({ h: 3.3 * (1 + (r() * 2.6 | 0)), v: [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [c.x + cs * a * dp / 2 + sn * b * w, c.z - sn * a * dp / 2 + cs * b * w]) });
    }
    const tones = ['#e9d8b4', '#d9b48f', '#c9d6cf', '#e5c0ae', '#efe9dc', '#b9c7d6', '#dcca8a'], P = [], U = [], C = [], I = [], RP = [], RC = [], RI = [], col = new THREE.Color();
    for (const { v, h } of solids) {
      const edge = v.flatMap((p, i) => { const q = v[(i + 1) % v.length]; return [0, .25, .5, .75].map(t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); });
      const e0 = m.legs(...v[0])[0]; if (e0 && m.kind[e0.i] && e0.d < 30) continue; // nothing on top of a tunnel mouth or under a bridge
      if (v.some(([x, z]) => m.legs(x, z).some(l => l.side > 0 && m.yard(l.s) > 0 && l.d < l.half + YARD + 17))) continue; // the bus stand needs this ground
      if (edge.some(([x, z]) => m.legs(x, z).some(l => l.d < l.half + 2))) continue;
      if (THREE.ShapeUtils.area(v.map(p => new THREE.Vector2(...p))) < 0) v.reverse();
      const ys = v.map(p => m.terrain(...p)), lo = Math.min(...ys) - 1, top = Math.max(...ys) + h; col.set(tones[r() * tones.length | 0]); this.solids.push({ v, h, top, base: lo });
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
    this.mats.wall = wall;
    const a = mesh(P, I, { uv: [U, 2], color: [C, 3] }), b = mesh(RP, RI, { color: [RC, 3] });
    for (const [g, mat] of [[a, wall], [b, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })]]) { g.computeVertexNormals(); const o = new THREE.Mesh(g, mat); o.castShadow = o.receiveShadow = true; this.root.add(o); }
    for (const c of this.centres = centres) this.take(...c);
  }

  trees() {
    const m = this.map, r = rng(23), d = new THREE.Object3D(), mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mats.tree = mat;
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
      const lists = [[], [], []]; if (m.depth(a + 200) > 700) continue;
      for (let i = 0; i < 620; i++) {
        const s = a + r() * 400, off = 7 + r() ** 1.8 * 190, p = m.at(s, (r() < .5 ? 1 : -1) * off), k = r() * 3 | 0;
        const cv = m.cover(p.x, p.z), dense = [0, .95, .5, .32, .1, .16, .1, 0, 0, .1, .1][cv]; if (cv ? r() > dense : Math.sin(p.x * .021) + Math.cos(p.z * .017) + r() * 1.6 < .35) continue;
        if (m.legs(p.x, p.z).some(l => l.d < l.half + 4.5) || !this.free(p.x, p.z)) continue;
        d.position.set(p.x, m.terrain(p.x, p.z) - .3, p.z); d.rotation.y = r() * 6.3; const z = .7 + r() * .8; d.scale.set(z, z * (.85 + r() * .4), z); d.updateMatrix(); lists[k].push(d.matrix.clone());
      }
      lists.forEach((l, k) => this.instanced(kinds[k], mat, l, a + 200));
    }
  }

  // Side roads, rivers, canals and lakes from OpenStreetMap, laid over the ground in 400 m pieces
  surroundings() {
    const m = this.map, parts = new Map(), mats = { road: new THREE.MeshLambertMaterial({ color: '#77756f', map: this.ground.map }), track: new THREE.MeshLambertMaterial({ color: '#a5845c', map: this.ground.map }), water: this.water = new THREE.MeshStandardMaterial({ color: '#4d6a66', roughness: .12, metalness: .1 }) };
    for (const q of Object.values(mats)) Object.assign(q, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); this.mats.lane = mats.road;
    const part = (k, x, z) => { const id = k + Math.floor(x / 400) + ',' + Math.floor(z / 400); return parts.get(id) ?? parts.set(id, { k, P: [], U: [], I: [], x, z }).get(id); };
    for (const { k, w, p } of m.json.lines ?? []) {
      const pts = []; for (let i = 2; i < p.length; i += 2) { const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), n = Math.max(1, Math.ceil(L / 5)); for (let t = i === 2 ? 0 : 1; t <= n; t++) pts.push([p[i - 2] + (p[i] - p[i - 2]) * t / n, p[i - 1] + (p[i + 1] - p[i - 1]) * t / n]); }
      const wide = k === 'water' && w > 20, N = wide ? 1 : Math.max(2, Math.ceil(w / 4)), ys = pts.map(([x, z]) => m.terrain(x, z)), lev = ys.map((_, i) => { let a = 0, c = 0; for (let q = -4; q <= 4; q++) if (ys[i + q] !== undefined) { a += ys[i + q]; c++; } return a / c; });
      let run = 0, prev = null; pts.forEach(([x, z], i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, row = []; if (i) run += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
        for (let j = 0; j <= N; j++) { const o = (j / N - .5) * w, X = x + nx * o, Z = z + nz * o; row.push([X, k === 'water' ? lev[i] + (wide ? .7 : .25) : m.terrain(X, Z) + .16, Z, j / N * w / 6, run / 6]); }
        for (let o = -w / 2; o <= w / 2; o += 4) this.take(x + nx * o, z + nz * o);
        if (prev) { const g = part(k, x, z), v = g.P.length / 3; for (const q of [...prev, ...row]) { g.P.push(q[0], q[1], q[2]); g.U.push(q[3], q[4]); } for (let j = 0; j < N; j++) g.I.push(v + j, v + j + 1, v + N + 1 + j, v + j + 1, v + N + 2 + j, v + N + 1 + j); } prev = row;
      });
    }
    for (const { p } of m.json.lakes ?? []) {
      const v = []; for (let i = 0; i < p.length - 2; i += 2) v.push(new THREE.Vector2(p[i], p[i + 1])); if (v.length < 3) continue;
      const hs = v.map(q => m.terrain(q.x, q.y)).sort((a, b) => a - b), y = hs[hs.length >> 1] + .3, g = part('water', v[0].x, v[0].y), k = g.P.length / 3; for (const q of v) { g.P.push(q.x, y, q.y); g.U.push(0, 0); } for (const t of THREE.ShapeUtils.triangulateShape(v, [])) g.I.push(k + t[0], k + t[1], k + t[2]);
    }
    for (const q of parts.values()) { const g = mesh(q.P, q.I, { uv: [q.U, 2] }); g.computeVertexNormals(); const a = g.attributes.normal; for (let i = 0; i < a.count; i++) if (a.getY(i) < 0) a.setXYZ(i, -a.getX(i), -a.getY(i), -a.getZ(i)); const o = new THREE.Mesh(g, mats[q.k]); o.receiveShadow = true; o.userData.at = [q.x, q.z]; o.userData.reach = 1900; this.segments.push(o); this.root.add(o); }
  }

  // A cross-section [side, height, colour] swept along the road between two samples, in 400 m pieces
  sweep(shape, a, b, mat, { shadow = false, cap } = {}) {
    const m = this.map, c = new THREE.Color();
    for (let i0 = a; i0 < b; i0 += 100) { const i1 = Math.min(b, i0 + 100), P = [], C = [], I = [], N = shape(a).length; for (let i = i0; i <= i1; i++) { const h = m.headingAt(i); for (const [o, y, col] of shape(i)) { P.push(m.x[i] + Math.cos(h) * o, m.y[i] + y, m.z[i] - Math.sin(h) * o); c.set(col).toArray(C, C.length); } if (i < i1) for (let j = 0; j < N - 1; j++) { const k = (i - i0) * N + j; I.push(k, k + 1, k + N, k + 1, k + N + 1, k + N); } }
      const g = mesh(P, I, { color: [C, 3] }); g.computeVertexNormals(); const o = new THREE.Mesh(g, mat); o.castShadow = shadow; o.receiveShadow = true; this.addSegment(o, m.s[i0 + i1 >> 1]); }
  }
  barriers() { // concrete crash barriers on both edges, with a gap where the bus picks people up
    const m = this.map, mat = this.concrete = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), g = 12;
    for (let a = 0, b; a < m.n - 1; a = b) { for (b = a + 1; b < m.n - 1 && m.zone[b] === m.zone[a];) b++; if (m.zone[a] === 2) for (const sd of [1, -1]) this.sweep(i => { const h = m.half[i] + 1.35; return [[sd * (h - .05), -.2, '#9c9a93'], [sd * h, .25, '#b9b6ac'], [sd * (h + .16), .95, '#e0c23c'], [sd * (h + .36), .95, '#b9b6ac'], [sd * (h + .6), -.3, '#a09d95']]; }, sd > 0 && !a ? g : a, sd > 0 && b === m.n - 1 ? b - g : b, mat, { shadow: true }); }
  }
  reserve() { const m = this.map; for (const e of [0, m.length]) for (let d = 0; d < 66; d += 5) { const s = Math.abs(e - d), h = m.at(s).half; if (m.yard(s) > 0) for (let o = h; o < h + YARD + 15; o += 6) { const p = m.at(s, o); this.take(p.x, p.z); } } }
  structures() {
    const m = this.map, mat = this.concrete ?? new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), d = new THREE.Object3D(), L = { pier: [], lamp: [], fan: [], leg: [], cable: [], sos: [] };
    const put = (k, x, y, z, ry, sx, sy, sz) => { d.position.set(x, y, z); d.rotation.set(0, ry, 0); d.scale.set(sx, sy, sz); d.updateMatrix(); L[k].push(d.matrix.clone()); };
    for (const q of m.spans) {
      const A = m.s[q.a], B = m.s[q.b];
      if (q.k === 2) {
        // Tunnel: light tiled walls, dark arch, two rows of lamps, jet fans and emergency boxes
        const arch = i => { const w = m.half[i] + 2.1, o = [[w, -.4, '#d8d4c6'], [w, 3.2, '#d8d4c6'], [w, 3.25, '#77736a']]; for (let t = 1; t < 12; t++) { const a = t / 12 * Math.PI; o.push([Math.cos(a) * w, 3.25 + Math.sin(a) * 6.1, '#6c685f']); } return [...o, [-w, 3.25, '#77736a'], [-w, 3.2, '#d8d4c6'], [-w, -.4, '#d8d4c6']]; };
        this.sweep(arch, q.a, q.b, mat, { shadow: true });
        for (let s = A + 4; s < B; s += 11) for (const sd of [1, -1]) { const p = m.at(s, sd * 5.2); put('lamp', p.x, p.y + 8.05, p.z, p.heading, .5, .12, 3.4); }
        for (let s = A + 120; s < B - 60; s += 240) for (const sd of [1.6, -1.6]) { const p = m.at(s, sd); put('fan', p.x, p.y + 8.1, p.z, p.heading, 1, 1, 1); }
        for (let s = A + 60; s < B; s += 250) { const p = m.at(s, m.at(s).half + 1.98); put('sos', p.x, p.y + 1.6, p.z, p.heading, .2, 1.1, .8); }
        for (const [s, back] of [[A, 0], [B, Math.PI]]) {
          const p = m.at(s + (back ? -.3 : .3)), w = p.half + 2.1, f = new THREE.Shape([[-20, -9], [20, -9], [20, 13], [14, 15.5], [-14, 15.5], [-20, 13]].map(v => new THREE.Vector2(...v))), hole = new THREE.Path(); hole.moveTo(w, -.4); hole.lineTo(w, 3.25); hole.absellipse(0, 3.25, w, 6.1, 0, Math.PI, false); hole.lineTo(-w, -.4); hole.closePath(); f.holes.push(hole);
          const face = new THREE.Mesh(paint(new THREE.ExtrudeGeometry(f, { depth: 1.4, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -1.4), '#a59d8d'), mat), g = new THREE.Group(); face.castShadow = face.receiveShadow = true;
          const name = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.3), this.face(1024, 156, '#1b4f8f', [[q.mr, .24, 86], [`${q.name} · ${((B - A) / 1000).toFixed(1)} km`, .7, 66]])); name.position.set(0, 12, -1.45); name.rotation.y = Math.PI;
          g.add(face, name); g.position.set(p.x, p.y, p.z); g.rotation.y = p.heading + back; this.addSegment(g, s);
        }
      } else {
        const deep = q.name ? -3.4 : -1.9; this.sweep(i => { const w = m.half[i] + 2; return [[w, -.1, '#a9a69d'], [w, -.9, '#a9a69d'], [w * .55, -1.3, '#8d8a82'], [w * .45, deep, '#8d8a82'], [-w * .45, deep, '#8d8a82'], [-w * .55, -1.3, '#8d8a82'], [-w, -.9, '#a9a69d'], [-w, -.1, '#a9a69d']]; }, q.a, q.b, mat, { shadow: true });
        const pylons = q.cable ? [A + (B - A) * .32, B - (B - A) * .32] : [];
        for (let s = A + 20; s < B - 10; s += 48) { const p = m.at(s), y = m.ground(p.x, p.z), h = p.y - 3.3 - y; if (h < 2 || q.cable && s > pylons[0] - 130 && s < pylons[1] + 130) continue; if (m.legs(p.x, p.z).some(l => Math.abs(l.s - s) > 150 && l.d < l.half + 3)) continue; put('pier', p.x, y + h / 2 - 1, p.z, p.heading, 6.5, h + 2, 2.6); }
        for (const s of pylons) {
          const c = m.at(s), y = m.ground(c.x, c.z) - 2, w = c.half + 3.2, top = c.y + 52;
          for (const sd of [1, -1]) {
            const p = m.at(s, sd * w); put('leg', p.x, (y + top) / 2, p.z, c.heading, 2.6, top - y, 4);
            for (const dir of [1, -1]) for (let k = 1; k <= 13; k++) { // cables fan out from the pylon to the deck edge
              const e = m.at(s + dir * k * 10.5, sd * (c.half + 1.9)), a = new THREE.Vector3(p.x, top - 3 - (13 - k) * 1.7, p.z), b = new THREE.Vector3(e.x, e.y + .2, e.z); d.position.copy(a).lerp(b, .5); d.scale.set(1, 1, 1); d.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); d.scale.set(.2, a.distanceTo(b), .2); d.updateMatrix(); L.cable.push(d.matrix.clone());
            }
          }
          for (const yy of [top - 6, top - 24, c.y - 5]) put('leg', c.x, yy, c.z, c.heading, w * 2, 2.6, 3);
        }
      }
    }
    const cube = paint(new THREE.BoxGeometry(1, 1, 1), '#b4b0a6'), white = paint(new THREE.BoxGeometry(1, 1, 1), '#f2efe6'), red = paint(new THREE.BoxGeometry(1, 1, 1), '#d0392b'), fan = paint(new THREE.CylinderGeometry(.62, .62, 3.4, 12).rotateX(Math.PI / 2), '#8e9496'), glow = new THREE.MeshBasicMaterial({ color: '#ffe9c0' });
    for (const [k, g, mt] of [['pier', cube, mat], ['leg', cube, mat], ['cable', white, mat], ['fan', fan, mat], ['sos', red, mat], ['lamp', new THREE.BoxGeometry(1, 1, 1), glow]]) for (const [key, list] of Object.entries(Object.groupBy(L[k], x => Math.floor(x.elements[12] / 400)))) { const o = new THREE.InstancedMesh(g, mt, list.length); list.forEach((x, i) => o.setMatrixAt(i, x)); o.castShadow = k !== 'lamp' && k !== 'fan'; o.receiveShadow = true; o.computeBoundingSphere(); o.userData.at = [list[0].elements[12], list[0].elements[14]]; o.userData.reach = 1800; this.segments.push(o); this.root.add(o); }
  }
  // Painted sign: lines of [text, centre across 0..1, size]
  face(w, h, back, lines, ink = '#fff') {
    return new THREE.MeshLambertMaterial({ map: texture(w, h, g => { g.fillStyle = back; g.fillRect(0, 0, w, h); g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(9, 9, w - 18, h - 18); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const [t, x, size, y = .53] of lines) { g.font = `700 ${size}px "Nirmala UI","Noto Sans Devanagari",system-ui,sans-serif`; g.fillText(t, w * x, h * y, w * (x === .5 ? .9 : .46)); } }, false) });
  }
  // Name boards: real places beside the road, or what is coming up on the expressway
  boards() {
    const m = this.map, open = { viewpoint: 1, museum: 1, theme_park: 1, place_of_worship: 1, post_office: 1, police: 1, marketplace: 1, garden: 1, place: 1 }, used = [], post = new THREE.MeshLambertMaterial({ color: '#70757a' }), km = v => v >= 1000 ? (v / 1000).toFixed(1) + ' km' : Math.round(v / 50) * 50 + ' m';
    const first = m.zone.indexOf(2), list = m.spans.filter(q => q.name).map(q => ({ s: Math.max(70, m.s[q.a] - 170), side: 1, big: 1, lines: [[q.mr, .5, 92, .3], [`${q.name}  ${km(m.s[q.b] - m.s[q.a])}`, .5, 62, .7]] })).concat(first < 0 ? [] : { s: m.s[first] + 130, side: 1, big: 1, lines: [['मुंबई–पुणे द्रुतगती मार्ग', .5, 74, .3], [`${m.places.at(-1).name}  ${km(m.length - m.s[first])}`, .5, 62, .7]] },
      m.signs.filter(q => open[q.kind] && !/Sherbaug|Harrison|Stand/.test(q.name)).map(q => ({ s: q.s, side: q.side, lines: [[q.mr ?? q.name.replace('MInarals', 'Minerals museum').replace('Table Land Panchgani', 'Table Land'), .5, 66, q.d > 90 ? .36 : .5], ...(q.d > 90 ? [[`${q.side > 0 ? '←  ' : ''}${q.d} m${q.side < 0 ? '  →' : ''}`, .5, 48, .72]] : [])] })));
    for (const q of list) {
      const s = Math.min(m.length - 60, Math.max(60, q.s)); if (used.some(u => Math.abs(u - s) < 35) || m.kindAt(s) === 2 || m.yard(s) > 0) continue; used.push(s);
      const W = q.big ? 5.4 : 2.9, H = q.big ? 2.1 : 1, p = m.at(s), c = m.at(s, q.side * (p.half + (q.big ? 1.8 : 1.9) + W / 2)), g = new THREE.Group(), up = q.big ? 3.9 : 2.3, b = new THREE.Mesh(new THREE.BoxGeometry(W, H, .08), this.face(q.big ? 1024 : 512, q.big ? 400 : 176, q.big ? '#12603a' : '#7a4a22', q.big ? q.lines : q.lines));
      b.position.y = up; for (const x of [-.38, .38]) { const o = new THREE.Mesh(new THREE.BoxGeometry(.12, up + 2, .12), post); o.position.set(x * W, up / 2 - 1, .1); g.add(o); } g.add(b); g.position.set(c.x, p.y, c.z); g.rotation.y = p.heading; g.traverse(o => { o.castShadow = true; }); this.addSegment(g, s);
    }
  }

  // State highway kilometre stones, counting down to the destination.
  stones() {
    const m = this.map, end = m.places.at(-1), geo = new THREE.BoxGeometry(.7, 1.1, .22);
    for (let km = 1; end.s - km * 1000 > 0; km++) {
      const s = end.s - km * 1000, p = m.at(s, m.at(s).half + 1); if (m.json.express) break; if (m.wide(s) || m.kindAt(s)) continue; const face = new THREE.MeshLambertMaterial({ map: texture(128, 200, (g, w, h) => {
        g.fillStyle = '#f2efe4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1d7a46'; g.fillRect(0, 0, w, 62); g.textAlign = 'center'; g.fillStyle = '#111'; g.font = '600 34px "Nirmala UI",sans-serif'; g.fillText(end.mr, w / 2, 112); g.font = '700 58px sans-serif'; g.fillText(km, w / 2, 175);
      }, false) });
      const o = new THREE.Mesh(geo, face); o.position.set(p.x, p.y + .4, p.z); o.rotation.y = p.heading; o.castShadow = true; this.addSegment(o, s);
    }
  }

  // Graphics level: 1 adds scenery, 2 swaps in realistic surfaces. Both are built the first time they are needed.
  setLevel(n) {
    if (n >= 1 && !this.scenery) { this.scenery = new Scenery(this); this.scenery.eager = true; } if (this.scenery) this.scenery.root.visible = n >= 1;
    if (n >= 2 && !this.real) this.real = surfaces(this); const on = n >= 2 && this.real; if (!this.real || this.isReal === on) return; this.isReal = on;
    const swap = new Map(Object.keys(this.real).map(k => on ? [this.mats[k], this.real[k]] : [this.real[k], this.mats[k]])); this.root.traverse(o => { if (swap.has(o.material)) o.material = swap.get(o.material); }); this.ground = on ? this.real.ground : this.mats.ground;
  }

  // Shelters, yellow bays and people. Each stop is a group with x = left of the road and z = forward from the stop line.
  addStops(stops) {
    const m = this.map, mat = new THREE.MeshLambertMaterial({ vertexColors: true }), box = (w, h, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
    const flat = new THREE.MeshLambertMaterial({ transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, map: texture(128, 512, (g, w, h) => {
      g.strokeStyle = '#f2b61c'; g.lineWidth = 9; g.strokeRect(7, 7, w - 14, h - 14); g.fillStyle = '#f2b61c'; g.textAlign = 'center'; g.font = '700 62px "Nirmala UI","Noto Sans Devanagari",sans-serif'; g.fillText('बस', w / 2, 200); g.fillText('थांबा', w / 2, 300, w - 30);
    }, false) });
    // People: four outfits built from simple round shapes. ponytail: no walking legs; add limbs if they are ever seen close up.
    const folk = [['#f3f1ea', '#f7f5ee', '#7a4a30', 1], ['#c2347a', '#1d1714', '#8a5638', 0], ['#3f6fb0', '#1d1714', '#7a4a30', 0], ['#e08a1e', '#1d1714', '#93603f', 0]].map(([cloth, hair, skin, cap]) => mergeGeometries([
      paint(new THREE.LatheGeometry([[.02, 0], [.2, .02], [.17, .5], [.2, .95], [.23, 1.28], [.15, 1.42], [.05, 1.46]].map(p => new THREE.Vector2(...p)), 10), cloth), paint(new THREE.CylinderGeometry(.05, .055, .12, 8).translate(0, 1.47, 0), skin),
      paint(new THREE.SphereGeometry(.115, 10, 8).scale(1, 1.15, 1).translate(0, 1.61, 0), skin), paint(cap ? new THREE.CylinderGeometry(.1, .118, .1, 10).translate(0, 1.73, 0) : new THREE.SphereGeometry(.124, 10, 8).translate(0, 1.645, -.025), hair),
      ...[1, -1].map(s => paint(new THREE.CylinderGeometry(.045, .04, .62, 6).rotateZ(s * .12).translate(s * .25, 1.02, .02), cloth)), box(.22, .26, .1, .3, .6, .05, '#4b3a2c')]));
    this.walkers = []; this.stops = stops.map((st, n) => {
      const p = m.at(st.s), a = m.at(st.s - 5), b = m.at(st.s + 1), g = new THREE.Group(), end = m.yard(st.s) > .9 ? n ? -1 : 1 : 0, h = p.half + (end ? YARD : 0), X = h + 2.5; g.position.set(p.x, p.y, p.z); g.rotation.order = 'YXZ'; g.rotation.set(-Math.atan((b.y - a.y) / 6), p.heading, 0);
      if (end) this.standAt(st, g, h, p.half, end, mat); const parts = end ? [] : [box(3.1, .7, 13, h + 2.35, -.37, -3.5, '#a7a29a'), box(2.1, .12, 5.6, X, 2.75, -5, '#b9452f'), box(.14, 2.7, 5.2, X + .85, 1.33, -5, '#e6d9b8'), box(1.7, 2.7, .14, X + .1, 1.33, -7.55, '#e6d9b8'), box(.45, .1, 4, X + .5, .48, -5, '#6d6a66'), box(.35, .45, .12, X + .5, .22, -6.5, '#6d6a66'), box(.35, .45, .12, X + .5, .22, -3.5, '#6d6a66'), box(.1, 2.7, .1, X - .85, 1.33, -2.5, '#54585a'), box(.1, 2.7, .1, X - .85, 1.33, -7.5, '#54585a'), box(.08, 2.56, .08, h + 1.15, 1.27, 2.4, '#54585a')];
      const face = new THREE.MeshLambertMaterial({ map: texture(512, 112, (c, w, k) => { c.fillStyle = '#a81f1a'; c.fillRect(0, 0, w, k); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 54px "Nirmala UI","Noto Sans Devanagari",sans-serif'; c.fillText(st.mr, w * .27, k / 2 + 4, w * .46); c.font = '600 38px system-ui,sans-serif'; c.fillText(st.name, w * .74, k / 2 + 2, w * .46); }, false) });
      if (!end) for (const o of [new THREE.Mesh(mergeGeometries(parts), mat), new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(.08, .75, 3.4).translate(X - 1.06, 2.95, -5), new THREE.BoxGeometry(2, .44, .06).translate(h + 1.75, 2.75, 2.4)]), face)]) { o.castShadow = o.receiveShadow = true; g.add(o); }
      const P = [], U = [], I = []; for (let k = 0; k <= 7; k++) { const s = st.s - 11 + k * 13.5 / 7, q = m.at(s); const H = q.half + (end ? YARD * m.yard(s) : 0); for (const x of [H - .35, Math.max(.25, H - 3.9)]) { const e = m.at(s, x); P.push(e.x, e.y + .02, e.z); U.push(x > H - 1 ? 0 : 1, k / 7); } if (k < 7) { const i = k * 2; I.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
      const bay = mesh(P, I, { uv: [U, 2] }); bay.computeVertexNormals(); const bm = new THREE.Mesh(bay, flat); bm.receiveShadow = true; this.addSegment(bm, st.s);
      const person = k => { const o = new THREE.Mesh(folk[(k * 7 + n * 3) % 4], mat); o.castShadow = true; o.scale.setScalar(.94 + (k * 5 % 4) * .03); g.add(o); return o; };
      const queue = Array.from({ length: st.wait }, (_, k) => { const o = person(k); o.position.set(h + 1.3 + (k % 2) * .7, -.02, -1.9 - (k >> 1) * .8 - (k % 3) * .1); o.rotation.y = -1.57 + Math.sin(k * 9) * .5; return o; });
      this.addSegment(g, st.s); return { g, queue, person, out: 0, h, s: st.s };
    });
  }
  // ST bus stand in the stop's own axes: platform with a tin roof, office block, name board, platform numbers, benches, and two buses waiting.
  // `end` is 1 where the duty starts and -1 where it finishes; the parked buses stand on the side the bus does not use.
  standAt(st, g, h, half, end, mat) {
    const m = this.map, box = (w, hh, d, x, y, z, c) => paint(new THREE.BoxGeometry(w, hh, d).translate(x, y, z), c), P = [], U = [], I = [], rows = 16;
    // Concrete yard from the road edge to the platform
    for (let i = 0; i <= rows; i++) { const s = end > 0 ? i * 67 / rows : m.length - 67 + i * 67 / rows, r = m.at(s), out = r.half + Math.max(.02, m.room(s)) * (YARD + .9) + (m.yard(s) > .5 ? 8 : 0); for (const [x, u] of [[r.half - .15, 0], [out, 1]]) { const e = m.at(s, x); P.push(e.x, e.y + .012, e.z); U.push(u * 3, s / 5); } if (i) { const k = i * 2 - 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
    const slab = mesh(P, I, { uv: [U, 2] }); slab.computeVertexNormals(); const so = new THREE.Mesh(slab, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, map: texture(256, 256, (c, w, k) => { c.fillStyle = '#a5a198'; c.fillRect(0, 0, w, k); speckle(c, w, k, 5000, ['#9b978e', '#aeaaa1', '#938f86']); c.fillStyle = '#7f7b73'; c.fillRect(0, 0, w, 3); c.fillRect(0, 0, 3, k); c.fillStyle = '#3a372f30'; c.beginPath(); c.arc(150, 120, 34, 0, 7); c.fill(); }) })); so.receiveShadow = true; this.addSegment(so, st.s);
    const parts = [box(9, .5, 26, h + 5.2, -.24, -2, '#b7aa94'), box(.2, .16, 26, h + .75, .0, -2, '#e0b62c'), box(7.6, .12, 25, h + 3.6, 4.35, -2, '#8a9aa0'), box(.1, .3, 25, h - .2, 4.25, -2, '#b3261e'), box(4.6, 4.6, 24, h + 9.7, 2.3, -2, '#e8d9ae'), box(5, .25, 24.6, h + 9.7, 4.7, -2, '#a8432f'), box(.06, .9, 24, h + 7.38, .45, -2, '#a8432f')];
    for (const z of [-13, -7.5, -2, 3.5, 9]) parts.push(box(.2, 4.3, .2, h + 1.4, 2.15, z, '#3f6f7a'), box(5.8, .14, .14, h + 3.9, 4.15, z, '#3f6f7a'));
    for (const z of [-11, -5, 1, 7]) parts.push(box(.08, 2.2, 1.2, h + 7.36, 1.1, z - 1.6, '#4b3b2b'), box(.08, 1, 1.7, h + 7.36, 1.75, z + 1, '#2f4650'), box(.5, .09, 3.4, h + 5.2, .47, z, '#2f6f86'), box(.06, .5, 3.4, h + 5.45, .75, z, '#2f6f86'), box(.4, .4, .1, h + 5.2, .2, z - 1.3, '#666'), box(.4, .4, .1, h + 5.2, .2, z + 1.3, '#666'));
    const o = new THREE.Mesh(mergeGeometries(parts), mat); o.castShadow = o.receiveShadow = true; g.add(o); const plane = (w, k, x, y, z, face, ry = -Math.PI / 2) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, k), face); q.position.set(x, y, z); q.rotation.y = ry; g.add(q); };
    const town = m.places[end > 0 ? 0 : m.places.length - 1]; plane(13, 1.7, h - .32, 5.45, -2, this.face(1024, 134, '#a81f1a', [[`${town.mr} बस स्थानक`, .27, 74], [`${town.name} Bus Stand`, .74, 56]])); g.add(new THREE.Mesh(box(.1, 1.8, 13.2, h - .22, 5.45, -2, '#7c1713'), mat));
    plane(3.4, 1.9, h + 7.3, 2.9, 3.9, this.face(512, 286, '#12355b', [['वेळापत्रक  Timetable', .5, 42, .17], [`${m.places.at(end > 0 ? -1 : 0).name}  07:15`, .5, 38, .42], ['पुणे  Pune  07:40', .5, 38, .62], ['मुंबई  Mumbai  08:05', .5, 38, .82]])); plane(2.6, .7, h + 7.3, 3.2, -7.4, this.face(384, 104, '#f2efe4', [['चौकशी  Enquiry', .5, 46]], '#7c1713'));
    for (const [k, z] of [[1, 4], [2, -2], [3, -8]]) for (const ry of [0, Math.PI]) plane(1.5, .55, h + 1.2, 3.5, z + (ry ? -.03 : .03), this.face(256, 94, '#f0b323', [[`फलाट ${'०१२३'[k]}`, .5, 56]], '#1b1b1b'), ry);
    const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y), at = (x, z) => [g.position.x + c * x + s * z, g.position.z - s * x + c * z]; this.solids.push({ v: [[h + 7.4, -14], [h + 12, -14], [h + 12, 10], [h + 7.4, 10]].map(q => at(...q)), plain: true });
    for (const z of [0, 4.2]) { const [x, w] = at(h + 8.3, end > 0 ? 15 + z : -21 - z); this.parked.push({ x, y: g.position.y, z: w, heading: g.rotation.y - Math.PI / 2, s: st.s }); const box = [[-1.5, -3.8], [1.5, -3.8], [1.5, 7.8], [-1.5, 7.8]].map(([a, b]) => { const q = g.rotation.y - Math.PI / 2; return [x + Math.cos(q) * a + Math.sin(q) * b, w - Math.sin(q) * a + Math.cos(q) * b]; }); this.solids.push({ v: box, plain: true }); }
  }
  board(i) { const o = this.stops[i].queue.shift(); if (o) this.walkers.push({ o, from: o.position.clone(), t: 0 }); }
  alight(i) { const p = this.stops[i], k = p.out++, o = p.person(k + 5); this.walkers.push({ o, t: 0, to: new THREE.Vector3(p.h + 1.5 + (k % 3) * .7, -.02, 1 + (k / 3 | 0) * .8 % 3.2) }); o.visible = false; }
  // `door` is the bus entrance in world space.
  walk(dt, door) {
    for (const w of this.walkers) {
      w.t = Math.min(1, w.t + dt / 1.1); const at = w.o.parent.worldToLocal(door.clone()); at.y = .05; w.o.position.lerpVectors(w.from ?? at, w.to ?? at, w.t); w.o.position.y += Math.abs(Math.sin(w.t * 12)) * .04; w.o.visible = true;
      const a = w.from ?? at, b = w.to ?? at; w.o.rotation.y = Math.atan2(b.x - a.x, b.z - a.z); if (w.t === 1 && w.from) w.o.removeFromParent();
    }
    this.walkers = this.walkers.filter(w => w.t < 1);
  }

  chunk(cx, cz, cell) {
    const m = this.map, N = CHUNK / cell, W = N + 3, X = cx * CHUNK, Z = cz * CHUNK, drop = cell === FAR ? 1 : 0, H = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = m.terrain(X + (i - 1) * cell, Z + (j - 1) * cell, cell) - drop;
    const P = [], NR = [], U = [], C = [], I = [], v = new THREE.Vector3(), t = new THREE.Color(), c = new THREE.Color(), cover = COVER, crop = CROP, holes = cell === NEAR && m.mouths.some(s => { const p = m.at(s); return Math.hypot(p.x - X - 100, p.z - Z - 100) < 190; }), dry = new THREE.Color('#a39a58'), green = new THREE.Color('#6f8442'), rock = new THREE.Color('#77604c');
    const put = (i, j, sink) => {
      const k = (j + 1) * W + i + 1, x = X + i * cell, z = Z + j * cell, y = H[k]; v.set(H[k - 1] - H[k + 1], 2 * cell, H[k - W] - H[k + W]).normalize();
      P.push(x, y - sink, z); NR.push(v.x, v.y, v.z); U.push(i * cell / 7, j * cell / 7);
      const n = .5 + .25 * (Math.sin(x * .013 + Math.sin(z * .009) * 2) + Math.cos(z * .017 + Math.sin(x * .011) * 2));
      const kind = m.cover(x, z); c.copy(dry).lerp(green, n); if (kind) { // satellite land cover, with the nearest four cells blended; fields get their own crop colour
        const e = 7.5; t.setRGB(0, 0, 0); for (const [a, b] of [[e, e], [e, -e], [-e, e], [-e, -e]]) { const q = m.cover(x + a, z + b); t.add(q === 4 ? crop[Math.abs(Math.floor((x + a) / 47) * 31 + Math.floor((z + b) / 62) * 17) % crop.length] : cover[q] ?? dry); } c.lerp(t.multiplyScalar(.25), .78); }
      c.lerp(rock, THREE.MathUtils.smoothstep(1 - v.y, .1, .32)); C.push(c.r, c.g, c.b);
    };
    // Leave out the ground that would hang across a tunnel mouth.
    const hole = (i, j) => { const x = X + (i + .5) * cell, z = Z + (j + .5) * cell, q = m.legs(x, z)[0]; if (!q || q.d > q.half + 4.5 || !m.mouths.some(s => Math.abs(s - q.s) < 11)) return false; const y = [0, 1, W, W + 1].map(k => H[(j + 1) * W + i + 1 + k] - q.y); return Math.max(...y) > -.2 && Math.min(...y) < 10; };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(i, j, 0);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; if (holes && hole(i, j)) continue; I.push(a, b, a + 1, a + 1, b, b + 1); }
    // Skirts hide the cracks between detail levels.
    for (const f of [t => [t, 0], t => [N, t], t => [N - t, N], t => [0, N - t]]) for (let t = 0; t < N; t++) {
      const k = P.length / 3; put(...f(t), 0); put(...f(t + 1), 0); put(...f(t), cell * .8); put(...f(t + 1), cell * .8); I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    const o = new THREE.Mesh(mesh(P, I, { normal: [NR, 3], uv: [U, 2], color: [C, 3] }), this.ground); o.receiveShadow = true; return o;
  }
  // Builds missing chunks, nearest first. `budget` is milliseconds per call.
  // `deep`: far inside a tunnel, where nothing outside can be seen
  update(x, z, budget = 5, deep = false) {
    for (const c of this.chunks.values()) c.o.visible = !deep;
    const t0 = performance.now(), R = Math.ceil(VIEW / CHUNK), cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), todo = [];
    for (const o of this.segments) o.visible = Math.hypot(o.userData.at[0] - x, o.userData.at[1] - z) < (o.userData.reach ?? 1100);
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
  dispose() { this.scene.remove(this.root); this.root.traverse(o => { if (!o.geometry?.userData.shared) o.geometry?.dispose(); }); }
}
