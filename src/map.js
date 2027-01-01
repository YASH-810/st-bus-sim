// Road + terrain geometry. Pure maths, shared by the game and the tests.
const HASH = 40;
export class RouteMap {
  constructor(json, heights, reverse = false) {
    this.grid = json.grid; this.heights = heights; this.buildings = json.buildings; this.step = json.step;
    const n = this.n = json.road.length / 3;
    const at = i => (reverse ? n - 1 - i : i) * 3;
    this.x = Float64Array.from({ length: n }, (_, i) => json.road[at(i)]);
    this.y = Float64Array.from({ length: n }, (_, i) => json.road[at(i) + 1]);
    this.z = Float64Array.from({ length: n }, (_, i) => json.road[at(i) + 2]);
    // Cumulative distance: smoothing shortens bends, so spacing is not exactly `step`.
    this.s = new Float64Array(n);
    for (let i = 1; i < n; i++) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    this.length = this.s[n - 1];
    this.places = json.places.map(p => ({ ...p, s: this.s[reverse ? n - 1 - Math.round(p.s / json.step) : Math.round(p.s / json.step)] })).sort((a, b) => a.s - b.s);
    const curv = i => {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      let d = this.headingAt(b) - this.headingAt(a); d = Math.atan2(Math.sin(d), Math.cos(d));
      return d / Math.max(1, this.s[b] - this.s[a]);
    };
    this.curv = Float64Array.from({ length: n }, (_, i) => curv(i));
    // Ghat bends are wider than straights so an 11 m bus can get round.
    const want = this.curv.map(c => 3.6 + Math.min(2.6, Math.abs(c) * 45));
    this.half = want.map((_, i) => { let a = 0, c = 0; for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < n) { a += want[i + k]; c++; } return a / c; });
    this.hash = new Map();
    for (let i = 0; i < n; i++) { const k = this.key(this.x[i], this.z[i]); (this.hash.get(k) ?? this.hash.set(k, []).get(k)).push(i); }
  }
  key(x, z) { return Math.floor(x / HASH) * 100003 + Math.floor(z / HASH); }
  headingAt(i) { const a = Math.max(0, i - 1), b = Math.min(this.n - 1, i + 1); return Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]); }
  // Point on the road at distance s. side > 0 is the driver's left.
  at(s, side = 0) {
    s = Math.min(this.length - .01, Math.max(0, s));
    let i = Math.min(this.n - 2, Math.floor(s / this.step));
    while (this.s[i + 1] <= s) i++;
    while (this.s[i] > s) i--;
    const t = (s - this.s[i]) / (this.s[i + 1] - this.s[i]), L = (a) => a[i] + (a[i + 1] - a[i]) * t;
    const h0 = this.headingAt(i), dh = this.headingAt(i + 1) - h0, h = h0 + Math.atan2(Math.sin(dh), Math.cos(dh)) * t;
    return { x: L(this.x) + Math.cos(h) * side, y: L(this.y), z: L(this.z) - Math.sin(h) * side, heading: h, half: L(this.half), curv: L(this.curv), i };
  }
  // Closest road position near index `hint`. The window stops it jumping to another hairpin leg.
  project(x, z, hint, win = 12) {
    let best = { d: Infinity };
    for (let i = Math.max(0, hint - win); i < Math.min(this.n - 1, hint + win); i++) {
      const q = this.seg(x, z, i); if (q.d < best.d) best = q;
    }
    return best;
  }
  seg(x, z, i) {
    const ax = this.x[i], az = this.z[i], dx = this.x[i + 1] - ax, dz = this.z[i + 1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.hypot(ex, ez);
    return { d, i, side: Math.sign(ex * dz - ez * dx) * d, s: this.s[i] + (this.s[i + 1] - this.s[i]) * t,
      y: this.y[i] + (this.y[i + 1] - this.y[i]) * t, half: this.half[i] + (this.half[i + 1] - this.half[i]) * t };
  }
  // Nearest point on every separate road leg within about one hash cell, nearest first.
  legs(x, z) {
    const cx = Math.floor(x / HASH), cz = Math.floor(z / HASH), ids = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const h = this.hash.get((cx + a) * 100003 + cz + b); if (h) ids.push(...h); }
    ids.sort((a, b) => a - b);
    const legs = []; let last = -99;
    for (const i of ids) {
      if (i >= this.n - 1) continue;
      const q = this.seg(x, z, i);
      if (i - last > 5) legs.push(q); else if (q.d < legs.at(-1).d) legs[legs.length - 1] = q;
      last = i;
    }
    return legs.sort((a, b) => a.d - b.d);
  }
  ground(x, z) {
    const { x0, z0, cell, nx, nz } = this.grid;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h = this.heights, k = j * nx + i;
    return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v) / 10;
  }
  // Ground cut and filled to fit the road. Farthest leg first, so the nearest one wins.
  terrain(x, z, cell = 5) {
    let h = this.ground(x, z);
    const legs = this.legs(x, z);
    for (let k = legs.length - 1; k >= 0; k--) {
      const q = legs[k], flat = q.half + 1.5 + cell * .75, e = Math.max(0, q.d - flat), base = q.y - .35;
      h = Math.min(base + e * 1.1, Math.max(base - e * .9, h));
    }
    return h;
  }
}
