// The uneven road, and the springs of a bus on it. Only for the eye and the ear: bus.js drives on the smooth road, so scores and times stay as they are.
import { SPEC } from './bus.js';
const TAU = 2 * Math.PI, CELL = 25, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hash = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35); h = Math.imul(h ^ h >>> 15, 0x27d4eb2f); h ^= h >>> 13; h = Math.imul(h, 0x85ebca6b); return ((h ^ h >>> 16) >>> 0) / 2 ** 32; };
// Small waves of 20 m to 1 m, sized as in ISO 8608. Left and right wheels get different ones.
const WAVES = [.05, .09, .16, .29, .52, .94].map((n, i) => ({ k: TAU * n, a: Math.sqrt(2 * n * .58 * .01) / n * 1e-3, p: hash(7, i) * TAU, q: hash(8, i) * 1.6 + (i > 1 ? .9 : .45) }));
const ROUGH = [28, 10, 4], CALM = 5; // hill road, highway, expressway; and bridges, tunnels, bus stands

// Height of the surface above the smooth road. The same for everybody who drives this way, so nothing is sent in a room.
export class Road {
  constructor(map, stops) {
    Object.assign(this, { map, cells: new Map(), list: [], breaks: [], on: null }); const mid = stops.slice(1, -1), L = map.length; // in a room the first stop is moved for each player
    const clear = (s, r) => Math.min(s, L - s) > 95 && !mid.some(q => Math.abs(q.s - 4 - s) < r), free = s => this.breaks.every(b => Math.abs(b - s) > 9);
    const put = f => { this.list.push(f); for (let c = Math.floor((f.s - f.l / 2) / CELL); c <= Math.floor((f.s + f.l / 2) / CELL); c++) (this.cells.get(c) ?? this.cells.set(c, []).get(c)).push(f); };
    const want = [130, L - 130, ...mid.flatMap(q => [q.s - 65, q.s + 55]), ...map.signs.filter(q => q.kind === 'place' && q.d < 250).map(q => q.s)].sort((a, b) => a - b);
    for (const w of want) for (const d of [0, 8, -8, 16, -16, 24, -24]) {
      const s = w + d, i = map.find(s); if (!clear(s, 40) || map.zone[i] || map.kind[i] || Math.abs(map.curv[i]) > .012 || this.breaks.some(b => Math.abs(b - s) < 90)) continue;
      this.breaks.push(s); put({ kind: 'breaker', s, side: 0, l: 3.7, w: 99, h: .1 }); break;
    }
    for (let c = 0; c < L / CELL; c++) {
      const s = (c + .2 + .6 * hash(1, c)) * CELL, i = map.find(s), z = map.zone[i], r = hash(3, c); if (map.kind[i] || !clear(s, 22) || !free(s)) continue;
      const side = (hash(2, c) * 2 - 1) * (map.half[i] - 1);
      if (r < [.16, .02, 0][z]) put({ kind: 'hole', s, side, l: .7 + .4 * hash(4, c), w: .6 + .4 * hash(5, c), h: -.03 - .03 * hash(6, c) });
      else if (r < [.45, .12, .04][z]) put({ kind: 'patch', s, side, l: 2 + 5 * hash(4, c), w: 1.6 + 1.2 * hash(5, c), h: .012 + .008 * hash(6, c) });
    }
    for (const q of map.spans) if (q.k === 1) { const A = map.s[q.a], B = map.s[q.b], h = map.zone[q.a] === 2 ? .008 : .014; for (let s = A; s < B - 10; s += s === A ? 20 : 48) put({ kind: 'joint', s, side: 0, l: .5, w: 99, h }); put({ kind: 'joint', s: B, side: 0, l: .5, w: 99, h }); }
  }
  feature(s, side) {
    let h = 0; this.on = null;
    for (const f of this.cells.get(Math.floor(s / CELL)) ?? []) {
      const x = Math.abs(2 * (s - f.s) / f.l), y = Math.abs(2 * (side - f.side) / f.w); if (x >= 1 || y >= 1) continue; const r = x * x + y * y; if (f.kind === 'hole' && r >= 1) continue;
      this.on = f; h += f.h * (f.kind === 'patch' ? Math.min(1, (1 - x) * f.l / .4, (1 - y) * f.w / .3) : f.kind === 'hole' ? (1 - r) ** 2 : 1 - x * x);
    }
    return h;
  }
  height(s, side) {
    const i = this.map.find(s), g = this.map.kind[i] || this.map.yard(s) > 0 ? CALM : ROUGH[this.map.zone[i]]; let h = 0;
    for (const w of WAVES) h += w.a * Math.sin(w.k * s + w.p + side * w.q); return h * g + this.feature(s, side);
  }
  // Auto driver and traffic: down to 22 km/h at a speed breaker. `gap` = metres to go, below zero while on it
  cap(at, dir = 1, long = SPEC.wheelbase) { let v = Infinity; for (const b of this.breaks) { const gap = (b - at) * dir; if (gap > -2 && gap < 130) v = Math.min(v, Math.sqrt(36 + 1.6 * Math.max(0, gap - long - 2))); } return v; }
}

// Springs: [times a second, how far the body may go from the wheels]. These are the knobs.
export const RIDE = { bounce: [1.2, .08], tilt: [1.35, .05], roll: [.95, .05], damp: .2, dive: .006, arch: .12 };
const SPRING = [RIDE.bounce, RIDE.tilt, RIDE.roll], MIDDLE = 2.6, TRACK = 1.08;
// One bus: the wheels (FL FR RL RR) follow the road at once, the body comes after them.
export class Ride {
  constructor(road) { Object.assign(this, { road, h: [0, 0, 0, 0], q: [0, 0, 0], v: [0, 0, 0], u: [0, 0, 0], on: [], hits: [], s: null }); }
  put([a, sa], [b, sb], v) {
    const h = this.h; [[b, sb + TRACK], [b, sb - TRACK], [a, sa + TRACK], [a, sa - TRACK]].forEach(([s, side], i) => { h[i] = this.road.height(s, side); const f = this.road.on; if (f && f !== this.on[i] && f.kind !== 'patch') this.hits.push({ kind: f.kind, hard: Math.min(1, Math.abs(v) / 12) }); this.on[i] = f; });
    const F = (h[0] + h[1]) / 2, B = (h[2] + h[3]) / 2, c = MIDDLE / SPEC.wheelbase; return [F * c + B * (1 - c), (F - B) / SPEC.wheelbase, (h[0] + h[2] - h[1] - h[3]) / 4 / TRACK];
  }
  step(dt, b) {
    const m = this.road.map, p = m.project(b.x + Math.sin(b.heading) * SPEC.wheelbase, b.z + Math.cos(b.heading) * SPEC.wheelbase, m.find(b.s) + 1), rear = [b.s, b.side], front = [p.s, p.side], mix = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]; this.hits.length = 0;
    if (this.s === null || Math.abs(b.s - this.s) > 5) { this.u = this.put(rear, front, 0); this.q = [...this.u]; this.v = [0, 0, 0]; this.hits.length = 0; } // put somewhere else: at rest
    else for (let n = Math.ceil(dt * 120), h = dt / n, k = 1; k <= n; k++) {
      const u = this.put(mix(this.rear, rear, k / n), mix(this.front, front, k / n), b.v);
      SPRING.forEach(([hz, far], i) => {
        const w = TAU * hz, goal = u[i] + (i === 1 ? RIDE.dive * clamp(b.accel ?? 0, -5, 5) : 0);
        this.v[i] += (w * w * (goal - this.q[i]) - 2 * RIDE.damp * w * (this.v[i] - (u[i] - this.u[i]) / h)) * h; this.q[i] += this.v[i] * h;
        const e = this.q[i] - u[i]; if (Math.abs(e) > far) { this.q[i] = u[i] + Math.sign(e) * far; this.v[i] *= .4; } // bump stop
      }); this.u = u;
    }
    Object.assign(this, { s: b.s, rear, front });
  }
  // The body in the bus's own axes, moved k times as much; never so far that the tyres cut the arches
  pose(k = 1) { const d = this.q.map((q, i) => q * k - this.u[i]), far = Math.abs(d[0]) + 3.6 * Math.abs(d[1]) + TRACK * Math.abs(d[2]), t = Math.min(1, RIDE.arch / (far || 1)), [y, tilt, roll] = d.map((e, i) => this.u[i] + e * t); return { y: y - MIDDLE * tilt, tilt, roll }; }
}
