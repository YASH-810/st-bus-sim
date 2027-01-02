// What can be seen of the uneven road: speed breakers, holes, patches and bridge joints, as thin sheets on the tar.
import * as THREE from 'three';
const KIND = { breaker: [0, 8, 6], hole: [1, 2, 2], patch: [2, 6, 2], joint: [3, 2, 2] }; // quarter of the picture, rows along, columns across
function picture() {
  const c = document.createElement('canvas'), g = c.getContext('2d'), Q = 256; c.width = c.height = Q * 2; let n = 5; const r = () => (n = n * 16807 % 2147483647) / 2147483647;
  const dots = (x, y, w, h, k, colours) => { for (let i = 0; i < k; i++) { g.fillStyle = colours[i % colours.length]; g.fillRect(x + r() * w, y + r() * h, 1 + r() * 2, 1 + r() * 2); } };
  g.fillStyle = '#4b4c50'; g.fillRect(0, 0, Q, Q); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#d9d5c6' : '#e3b52c'; g.fillRect(i * 32 + 4, 30, 24, Q - 60); } dots(0, 0, Q, Q, 2600, ['#4b4c50aa', '#3b3c40', '#5b5c60aa']);
  // A broken rim round a dark bottom with loose stones
  g.save(); g.translate(Q * 1.5, Q / 2); for (const [far, colour] of [[120, '#6f6c66'], [108, '#3a3835'], [84, '#2a2826']]) { g.fillStyle = colour; g.beginPath(); const [p, q] = [r() * 6, r() * 6]; for (let a = 0; a < 40; a++) { const t = a * Math.PI / 20, d = far * (.76 + .1 * Math.sin(2 * t + 1) + .07 * Math.sin(3 * t + p) + .04 * Math.sin(7 * t + q)); g.lineTo(Math.cos(a * Math.PI / 20) * d, Math.sin(a * Math.PI / 20) * d); } g.fill(); } g.restore(); dots(Q + 60, 60, 136, 136, 220, ['#77726a', '#5b564f', '#8b867c']);
  g.save(); g.beginPath(); for (let a = 0; a < 48; a++) { const t = a * Math.PI / 24, k = 120 / Math.max(Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4, .1) ** .25 * (.9 + .1 * r()); g.lineTo(Q / 2 + Math.cos(t) * k, Q * 1.5 + Math.sin(t) * k); } g.closePath(); g.clip(); g.fillStyle = '#3c3d41c8'; g.fillRect(0, Q, Q, Q); dots(0, Q, Q, Q, 3500, ['#333438', '#4b4c51', '#2e2f33']); g.restore();
  g.fillStyle = '#77756f'; g.fillRect(Q, Q, Q, Q); g.fillStyle = '#1f1f20'; g.fillRect(Q, Q + 88, Q, 80); g.fillStyle = '#8f8d88'; g.fillRect(Q, Q + 70, Q, 18); g.fillRect(Q, Q + 168, Q, 18);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let skin = null; // one for all drives
export function addBumps(world, road) {
  const m = road.map, parts = new Map(); skin ??= new THREE.MeshLambertMaterial({ map: picture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  for (const f of road.list) {
    const key = Math.floor(f.s / 400), { P, U, I } = parts.get(key) ?? parts.set(key, { P: [], U: [], I: [] }).get(key), [quarter, rows, cols] = KIND[f.kind], first = P.length / 3, whole = f.w === 99;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const u = j / cols, v = i / rows, s = f.s + (v - .5) * f.l * .999, half = m.at(s).half, side = whole ? half * (1 - 2 * u) : f.side + f.w * (.5 - u), p = m.at(s, side);
      P.push(p.x, p.y + (f.kind === 'hole' || f.kind === 'joint' ? .012 : .012 + Math.max(0, road.feature(s, side * .999))), p.z); U.push((quarter % 2 + .01 + u * .98) / 2, (1 - (quarter >> 1) + .01 + v * .98) / 2);
      if (i < rows && j < cols) { const a = first + i * (cols + 1) + j, b = a + cols + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  }
  for (const [key, { P, U, I }] of parts) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); const o = new THREE.Mesh(g, skin); o.receiveShadow = true; world.addSegment(o, Math.min(m.length - 1, key * 400 + 200)); }
}
