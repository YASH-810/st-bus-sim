// Spurs, gullies and lava steps on the steep slopes. The height data has one point every 30 m, so its cliffs come out as smooth ramps.
// Ridged noise: smooth noise folded so that its zero lines become sharp ridges. Each finer layer is strongest on the ridges of the one before.
// Whole-number maths, so every player in a room walks on the same ground.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (i, j, k) => { let t = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647); t = Math.imul(t ^ t >>> 13, 1274126177); return ((t ^ t >>> 16) >>> 0) / 2147483648 - 1; };
function noise(x, z, k) { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), p = hash(i, j, k), q = hash(i + 1, j, k), r = hash(i, j + 1, k), s = hash(i + 1, j + 1, k); return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b; }
const LAYERS = [[240, 16], [110, 8], [52, 3.5], [24, 1.5]], STEP = 55; // size and height in metres; one step is several lava sheets together
// `cell` = size of the mesh: a layer too small for it is left out. `y` = height of the ground there
export function crags(x, z, y, cell) {
  let s = 0, w = 1; for (const [k, [L, A]] of LAYERS.entries()) { if (L < cell * 4) break; const r = (1 - Math.abs(noise(x / L + k * 17.3, z / L - k * 9.1, k + 1))) ** 2; s += A * (r - .36) * w; w = clamp(r * 1.6, 0, 1); }
  const p = sm(-.35, .35, noise(x / 420, z / 420, 8)); if (p > 0) { const q = y / STEP + .7 * noise(x / 700, z / 700, 9) + .12 * noise(x / 60, z / 60, 10), g = q - Math.floor(q); s += p * (sm(.5, .9, g) - g) * STEP * .45; }
  return s;
}
export const steep = s => sm(.2, .6, s); // rise over run: flat tops and fields stay as they are

// Where the detail may be, one byte a grid cell: not by the road, not at side roads, rivers, lakes and houses
function where(m) {
  const { x0, z0, cell, nx, nz } = m.grid, D = new Float32Array(nx * nz).fill(1e4), W = new Uint8Array(nx * nz), e = cell * 1.414, H = m.heights;
  const put = (x, z, d) => { const a = Math.round((x - x0) / cell), b = Math.round((z - z0) / cell); if (a >= 0 && b >= 0 && a < nx && b < nz) D[b * nx + a] = Math.min(D[b * nx + a], d); };
  const along = (p, close) => { for (let i = close ? 0 : 2; i < p.length; i += 2) { const a = i ? i - 2 : p.length - 2, n = Math.max(1, Math.ceil(Math.hypot(p[i] - p[a], p[i + 1] - p[a + 1]) / cell)); for (let t = 0; t <= n; t++) put(p[a] + (p[i] - p[a]) * t / n, p[a + 1] + (p[i + 1] - p[a + 1]) * t / n, 45); } };
  for (const l of m.json.lines ?? []) along(l.p); for (const l of m.json.lakes ?? []) along(l.p ?? l, true); for (const b of m.buildings ?? []) { const p = b.p ?? b; if (p.length > 3) along(p, true); } for (let i = 0; i < m.n; i++) put(m.x[i], m.z[i], 0);
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; D[k] = Math.min(D[k], D[k - 1] + cell, D[k - nx] + cell, D[k - nx - 1] + e, D[k - nx + 1] + e); }
  for (let j = nz - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) { const k = j * nx + i; D[k] = Math.min(D[k], D[k + 1] + cell, D[k + nx] + cell, D[k + nx + 1] + e, D[k + nx - 1] + e); }
  for (let j = 2; j < nz - 2; j++) for (let i = 2; i < nx - 2; i++) { const k = j * nx + i; if (D[k] > 75 && m.cover(x0 + i * cell, z0 + j * cell) !== 8) W[k] = 255 * sm(75, 165, D[k]) * steep(Math.hypot(H[k + 2] - H[k - 2], H[k + 2 * nx] - H[k - 2 * nx]) / 40 / cell); }
  return W;
}
// Adds the detail to map.terrain, so land, trees, houses, waterfalls and people all agree. Returns `where`, to use again on the next drive.
export function rugged(m, W = where(m)) {
  const { x0, z0, cell, nx, nz } = m.grid, plain = m.terrain.bind(m);
  m.detail = (x, z, c = 5) => {
    const fx = (x - x0) / cell, fz = (z - z0) / cell, i = Math.floor(fx), j = Math.floor(fz); if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return 0;
    const k = j * nx + i, a = W[k], b = W[k + 1], d = W[k + nx], f = W[k + nx + 1]; if (!(a | b | d | f)) return 0; const u = fx - i, v = fz - j;
    return ((a + (b - a) * u) * (1 - v) + (d + (f - d) * u) * v) / 255 * crags(x, z, m.ground(x, z), c);
  };
  m.terrain = (x, z, c = 5) => plain(x, z, c) + m.detail(x, z, c); return W;
}
