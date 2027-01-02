// Road + terrain geometry. Pure maths, shared by the game and the tests.
const HASH = 40;
export const YARD = 9, KERB = .09; // the yard, and the step up to its platform
export class RouteMap {
  constructor(json, heights, reverse = false) {
    this.grid = json.grid; this.heights = heights; this.buildings = json.buildings; this.step = json.step;
    this.json = json; this.stand = json.stands ?? !json.express; // real bus stands at both ends
    const n = this.n = json.road.length / 3;
    const at = i => (reverse ? n - 1 - i : i) * 3;
    this.x = Float64Array.from({ length: n }, (_, i) => json.road[at(i)]);
    this.y = Float64Array.from({ length: n }, (_, i) => json.road[at(i) + 1]);
    this.z = Float64Array.from({ length: n }, (_, i) => json.road[at(i) + 2]);
    this.head = Float64Array.from({ length: n }, (_, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]); });
    // Cumulative distance: smoothing shortens bends, so spacing is not exactly `step`.
    this.s = new Float64Array(n);
    for (let i = 1; i < n; i++) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    this.length = this.s[n - 1];
    this.from = new Int32Array(Math.ceil(this.length) + 1); for (let k = 0, i = 0; k < this.from.length; k++) { while (i < n - 2 && this.s[i + 1] <= k) i++; this.from[k] = i; } // the sample before each whole metre, for find()
    this.places = json.places.map(p => ({ ...p, s: this.s[reverse ? n - 1 - Math.round(p.s / json.step) : Math.round(p.s / json.step)] })).sort((a, b) => a.s - b.s);
    const flip = i => reverse ? n - 1 - i : i, here = s => this.s[flip(Math.min(n - 1, Math.round(s / json.step)))];
    this.stops = json.stops; this.signs = (json.signs ?? []).map(q => ({ ...q, s: here(q.s), side: reverse ? -q.side : q.side }));
    // Bridges (1) and tunnels (2): there the ground is left as it is, below or above the road.
    this.kind = new Uint8Array(n); this.spans = (json.spans ?? []).map(q => { const a = Math.min(flip(q.a), flip(q.b)), b = Math.max(flip(q.a), flip(q.b)); this.kind.fill(q.k, a, b); return { ...q, a, b }; });
    this.mouths = this.spans.filter(q => q.k === 2).flatMap(q => [this.s[q.a], this.s[q.b]]);
    // Road type: 0 town or hill road, 1 highway carriageway, 2 expressway
    this.zone = new Uint8Array(n).fill(json.express ? 2 : 0); for (const q of json.zones ?? []) this.zone.fill(q.k, Math.min(flip(q.a), flip(q.b)), Math.max(flip(q.a), flip(q.b)) + 1);
    this.mixed = !!json.zones; const curv = i => {
      const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
      let d = this.headingAt(b) - this.headingAt(a); d = Math.atan2(Math.sin(d), Math.cos(d));
      return d / Math.max(1, this.s[b] - this.s[a]);
    };
    this.curv = Float64Array.from({ length: n }, (_, i) => curv(i));
    this.soft = this.mixed ? 20 : 6; // samples over which the width changes
    // Ghat bends are wider than straights so an 11 m bus can get round.
    const want = this.curv.map((c, i) => [3.6, 4.4, 8.2][this.zone[i]] + Math.min(2.6, Math.abs(c) * 45));
    this.half = want.map((_, i) => { let a = 0, c = 0; for (let k = -this.soft; k <= this.soft; k++) if (i + k >= 0 && i + k < n) { a += want[i + k]; c++; } return a / c; });
    this.hash = new Map();
    for (let i = 0; i < n; i++) { const k = this.key(this.x[i], this.z[i]); (this.hash.get(k) ?? this.hash.set(k, []).get(k)).push(i); }
  }
  key(x, z) { return Math.floor(x / HASH) * 100003 + Math.floor(z / HASH); }
  headingAt(i) { return this.head[i]; }
  // Index of the sample just before s, and the bend there
  find(s) { let i = s > 0 ? this.from[Math.min(this.from.length - 1, Math.floor(s))] : 0; while (i < this.n - 2 && this.s[i + 1] <= s) i++; return i; }
  bend(s) { return Math.abs(this.curv[this.find(s)]); }
  // Point on the road at distance s. side > 0 is the driver's left.
  at(s, side = 0) {
    s = Math.min(this.length - .01, Math.max(0, s));
    const i = this.find(s);
    const t = (s - this.s[i]) / (this.s[i + 1] - this.s[i]), L = a => a[i] + (a[i + 1] - a[i]) * t;
    const h0 = this.head[i]; let dh = this.head[i + 1] - h0; if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI; const h = h0 + dh * t;
    return { x: L(this.x) + Math.cos(h) * side, y: L(this.y), z: L(this.z) - Math.sin(h) * side, heading: h, half: L(this.half), curv: L(this.curv), i };
  }
  // Bus stand: a yard YARD metres wide on the left at both ends. 1 beside the platform, falling to 0 where it meets the road.
  yard(s) { if (!this.stand) return 0; const t = Math.min(1, Math.max(0, (66 - Math.min(s, this.length - s)) / 32)); return t * t * (3 - 2 * t); }
  room(s) { return Math.max(this.yard(s - 9), this.yard(s), this.yard(s + 9)); } // space to swing the tail
  // Where a bus drives: metres left of the centre line. On wide roads that is the slow lane.
  lane(s) { const h = this.at(s).half, a = this.mixed || this.json.express ? h * (.5 + .25 * Math.min(1, Math.max(0, (h - 4.6) / 3.4))) : h * .5, y = this.yard(s); return a + (h + YARD - 1.9 - a) * y; }
  cruise(s) { const i = this.find(s); if (this.yard(s) > 0) return 5; return this.mixed ? Math.min(s, this.length - s) < 1800 ? 10.5 : [13, 17, 20.5][this.zone[i]] : this.json.express ? 20.5 : 15; }
  wide(s) { return this.zone[this.find(s)] === 2; }
  kindAt(s) { return this.kind[this.find(s)]; }
  // How far inside a tunnel: 0 outside, otherwise metres to the nearest mouth.
  depth(s) { return this.mouths.length && this.kindAt(s) === 2 ? Math.min(...this.mouths.map(m => Math.abs(m - s))) : 0; }
  // Land cover from satellite: 1 trees, 2 shrubs, 3 grass, 4 crops, 5 built-up, 6 bare, 8 water, 0 unknown
  cover(x, z) { const { x0, z0, cell, nx, nz } = this.grid, i = Math.round((x - x0) / cell), j = Math.round((z - z0) / cell); return this.json.cover && i >= 0 && j >= 0 && i < nx && j < nz ? this.json.cover[j * nx + i] : 0; }
  // Closest road position near index `hint`. The window stops it jumping to another hairpin leg.
  project(x, z, hint, win = 12) {
    let best = -1, least = Infinity;
    for (let i = Math.max(0, hint - win), end = Math.min(this.n - 1, hint + win); i < end; i++) { const d = this.off2(x, z, i); if (d < least) { least = d; best = i; } }
    return best < 0 ? { d: Infinity } : this.seg(x, z, best);
  }
  // Distance to one piece of road, squared. Called millions of times, so it makes no object
  off2(x, z, i) {
    const ax = this.x[i], az = this.z[i], dx = this.x[i + 1] - ax, dz = this.z[i + 1] - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), ex = x - ax - dx * t, ez = z - az - dz * t;
    return ex * ex + ez * ez;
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
    const legs = []; let last = -99, best = -1, least = Infinity;
    for (const i of ids) {
      if (i >= this.n - 1) continue;
      const d = this.off2(x, z, i);
      if (i - last > 5) { if (best >= 0) legs.push(this.seg(x, z, best)); best = i; least = d; } else if (d < least) { best = i; least = d; }
      last = i;
    }
    if (best >= 0) legs.push(this.seg(x, z, best));
    return legs.sort((a, b) => a.d - b.d);
  }
  ground(x, z) {
    const { x0, z0, cell, nx, nz } = this.grid;
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, h = this.heights, k = j * nx + i;
    return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v) / 10;
  }
  // Ground cut and filled to fit the road. Farthest leg first, so the nearest one wins.
  // The bank fades into natural ground before HASH metres: legs() may not see the road from farther away, and the bank would end in a cliff.
  terrain(x, z, cell = 5) {
    let h = this.ground(x, z);
    const legs = this.legs(x, z);
    for (let k = legs.length - 1; k >= 0; k--) {
      const q = legs[k], kind = this.kind[q.i]; if (kind) { if (q.d < q.half + 4) h = kind === 2 ? Math.max(h, q.y + 12) : Math.min(h, q.y - 4); continue; }
      const flat = q.half + 1.5 + cell * .75 + (q.side > 0 ? this.yard(q.s) * (YARD + 17) : 0), e = Math.max(0, q.d - flat), base = q.y - .35;
      const from = Math.max(20, flat), t = Math.min(1, Math.max(0, (q.d - from) / Math.max(HASH - 1 - from, 8)));
      h += (Math.min(base + e * 1.1, Math.max(base - e * .9, h)) - h) * (1 - t * t * (3 - 2 * t));
    }
    return h;
  }
}
