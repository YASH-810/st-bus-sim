// Other vehicles. Pure maths, so the tests can run it; fleet.js draws them.
import { SPEC } from './bus.js';

// len and wide in metres; v = usual speed in m/s on a hill road, highway and expressway; share = how common on each, and among the slow ones ahead
export const KINDS = {
  car: { len: 3.9, wide: 1.7, v: [12, 19, 25], share: [5, 5, 7], slow: 0 }, suv: { len: 4.4, wide: 1.8, v: [12, 18, 24], share: [3, 3, 4], slow: 0 },
  auto: { len: 2.7, wide: 1.35, v: [8, 10, 0], share: [2, 1, 0], slow: 3 }, bike: { len: 2, wide: .75, v: [11, 15, 0], share: [5, 3, 0], slow: 0 },
  tempo: { len: 4.6, wide: 1.7, v: [9, 15, 18], share: [2, 2, 2], slow: 3 }, truck: { len: 7.6, wide: 2.4, v: [7.5, 12, 14], share: [2, 3, 5], slow: 3 }, bus: { len: 10.6, wide: 2.45, v: [11, 16, 20], share: [1, 1, 2], slow: 0 },
};
const LANES = [[.5], [.5, -.5], [.75, .25, -.25, -.75]], AHEAD = 620, BEHIND = 230, TIGHT = .03;
export const NOSE = SPEC.wheelbase + SPEC.front, MID = (NOSE - SPEC.rear) / 2; // front and middle of the bus, ahead of the rear axle
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Traffic {
  constructor(map, stops, rand = Math.random, count = 12) { Object.assign(this, { map, stops, rand, count, all: [], shift: 0, near: null }); this.fill(this.stops[0].s, true); }
  // Places to drive, metres left of the centre line. Only hill and town roads carry both directions: the others are one-way carriageways.
  sideFor(c, s = c.s) { const p = this.map.at(s), z = this.map.zone[p.i]; if (c.dir < 0) return -p.half * .5; const l = LANES[z]; return p.half * l[c.lane = Math.min(c.lane, l.length - 1, this.open(s) - 1)]; }
  pick(zone, slow) { const list = Object.entries(KINDS).map(([k, q]) => [k, slow ? q.slow : q.share[zone]]); let n = this.rand() * list.reduce((a, q) => a + q[1], 0); return list.find(q => (n -= q[1]) < 0)?.[0] ?? 'car'; }
  // Keeps about `count` vehicles round the bus. New ones appear out of sight, except when the duty starts.
  fill(s, first = false) {
    const m = this.map;
    for (let i = this.all.length, tries = 0; i < this.count && tries < (first ? 90 : 3); tries++) {
      const zone = m.zone[m.find(s + 300)], two = zone === 0, same = this.all.filter(c => c.dir > 0).length, dir = two && (same > 2 || this.rand() < .8) ? -1 : 1, back = dir > 0 && !two && !first && this.rand() < .5;
      const at = first ? s + 45 + this.rand() * (AHEAD - 60) : back ? s - BEHIND + 25 : s + AHEAD - this.rand() * 160; if (at < 75 || at > m.length - 75) continue;
      const z = m.zone[m.find(at)], kind = this.pick(z, dir > 0 && (two || !back && this.rand() < .6)), q = KINDS[kind]; if (z && dir < 0 || !q.v[z]) continue;
      const c = { kind, ...q, dir, s: at, v: 0, want: .88 + this.rand() * .24, lane: LANES[z].length - 1 - Math.floor(this.rand() * LANES[z].length), pull: 0, held: 0, color: this.rand(), slip: 0 }; if (back && c.lane === 0 || q.v[z] < 16 && z) c.lane = back ? 1 : 0;
      c.side = this.sideFor(c); c.v = q.v[z] * c.want; if (this.all.some(o => Math.abs(o.s - at) < 24 + (c.len + o.len) / 2 && Math.abs(o.side - c.side) < 3)) continue; this.all.push(c); i++;
    }
  }
  add(kind, dir, s) { const c = { kind, ...KINDS[kind], dir, s, v: 5, want: 1, lane: 0, pull: 0, held: 0, color: this.rand(), slip: 0 }; c.side = this.sideFor(c); this.clear(s, 14); this.all.push(c); } // for pictures
  clear(s, r = 30) { this.all = this.all.filter(c => Math.abs(c.s - s) > r); }
  tight(a, b, limit = TIGHT) { const m = this.map; for (let s = Math.ceil(a / 5) * 5; s <= b; s += 5) if (m.bend(s) > limit) return s; return null; }
  // Lanes that stay open for the next 250 m, so everyone merges in time
  open(s) { let n = 4; for (let k = 0; k <= 250; k += 50) n = Math.min(n, LANES[this.map.zone[this.map.find(s + k)]].length); return n; }
  // horn: the vehicle in front moves over. foot: the driver walking, who must not be run over. merging: the bus is pulling out.
  update(dt, bus, { horn = false, foot = null, merging = false } = {}) {
    const m = this.map, B = { s: bus.s + MID, side: bus.side, len: NOSE + SPEC.rear, wide: SPEC.width, v: bus.v, dir: 1, bus: true }, others = [...this.all, B]; this.near = this.toot = null; bus.hit = false;
    if (merging) { B.side = Math.min(B.side, m.at(bus.s).half * .5); B.wide = 3; }
    if (foot) { const q = m.project(foot.x, foot.z, bus.idx, 30); if (q.d < q.half + .6) others.push({ s: q.s, side: q.side, len: 1, wide: 1.2, v: 0, dir: 1 }); }
    for (const c of this.all) {
      const p = m.at(c.s), zone = m.zone[p.i]; let v0 = (KINDS[c.kind].v[zone] || KINDS[c.kind].v[0]) * c.want;
      for (let k = 0; k < 45; k += 9) v0 = Math.min(v0, Math.sqrt(2 / Math.max(.002, m.bend(c.s + c.dir * k)) + 2.4 * k));
      // The nearest thing in the way
      let gap = 400, lead = 0, blocker = null; const see = (o, side = c.side) => Math.abs(o.side - side) < (o.wide + c.wide) / 2 + .25;
      for (const o of others) { const d = (o.s - c.s) * c.dir - (o.len + c.len) / 2; if (o === c || d < -2 || d > gap || (o.s - c.s) * c.dir < 0 || !see(o) && !(o === B && c.dir > 0 && zone === 0)) continue; // nobody squeezes past a bus that is swinging through a bend
        gap = d; lead = o.v * o.dir * c.dir; blocker = o; }
      // A heavy vehicle needs the whole of a hairpin, so oncoming drivers wait at the edge before it
      const d = c.s - B.s; let side = this.sideFor(c);
      if (c.dir < 0 && d > 0 && d < 120) {
        side = -(p.half - c.wide / 2 - .2); if (Math.abs(p.curv) <= TIGHT) { let t = null; for (let s = c.s - 5; s > B.s - 12 && s > c.s - 60; s -= 5) if (m.bend(s) > TIGHT) { t = s; break; } if (t !== null && c.s - t - c.len / 2 - 2 < gap) { gap = Math.max(.1, c.s - t - c.len / 2 - 2); lead = 0; } }
      }
      if (c.dir > 0 && zone === 0) { // slow vehicle in front of the bus: gives way to the horn, or after a while by itself
        const g = c.s - c.len / 2 - bus.s - NOSE; c.held = g > 0 && g < 30 ? c.held + dt : 0; const level = !this.stops.some(q => Math.abs(q.s - c.s) < 45) && this.tight(c.s - 15, c.s + 45) === null && c.s < m.length - 130;
        if (g > -4 && g < 45 && (horn || c.held > 7)) c.pull = 25; if (c.pull > 0) { c.pull = Math.max(c.pull - dt, g < 3 ? 1 : 0); /* stays aside while the bus is alongside */ if (c.s + c.len / 2 < bus.s - SPEC.rear - 2) c.pull = 0; if (level) { side = p.half + 1.25 - c.wide / 2; v0 = c.side > side - .35 ? 1.5 : Math.min(v0, 4); } } c.aside = c.pull > 0 && c.side > side - .35 && level;
      } else if (c.dir > 0 && LANES[zone].length > 1) { // change lane past slower traffic, or out of the way of the horn
        c.slip -= dt; if (c.slip < 0 && (gap < 12 + c.v * 2.2 && lead < v0 - 1.5 || horn && B.s < c.s && c.s - B.s < 50 && see(B))) for (const n of [c.lane + 1, c.lane - 1]) {
          const f = LANES[zone][n]; if (f === undefined) continue; const x = f * p.half; if (others.every(o => o === c || !see(o, x) || (o.s - c.s > 0 ? o.s - c.s > (o.len + c.len) / 2 + 14 : c.s - o.s > (o.len + c.len) / 2 + 6 + Math.max(0, o.v - c.v) * 4))) { c.lane = n; c.slip = 5; side = x; break; }
        }
      }
      // Never move across into something alongside: hold the lane, and the one behind eases off
      const shift = clamp(side - c.side, -dt * Math.min(1.3, c.v * .3 + .1), dt * Math.min(1.3, c.v * .3 + .1)), next = c.side + Math.sign(shift) * .6, beside = shift && others.find(o => o !== c && Math.abs(o.s - c.s) < (o.len + c.len) / 2 + 5 && Math.abs(o.side - next) < (o.wide + c.wide) / 2 + .9 && Math.abs(o.side - next) < Math.abs(o.side - c.side));
      if (beside && beside.s >= c.s) v0 = Math.min(v0, Math.max(1, beside.v * .7));
      const star = 2.5 + c.v * 1.1 + Math.max(0, c.v * (c.v - lead) / 5), a = 1.6 * (1 - (c.v / Math.max(.1, v0)) ** 4 - (star / Math.max(.3, gap)) ** 2);
      c.v = Math.max(0, c.v + clamp(a, -7.5, 1.6) * dt); c.stopping = a < -1; c.s += c.v * c.dir * dt; if (!beside) c.side += shift; c.wait = blocker === B && c.v < .5 ? (c.wait ?? 0) + dt : 0; if (c.wait > 6) { c.wait = -8 - this.rand() * 8; this.toot = c; } // drivers behind get impatient
      const q = m.at(c.s, c.side), ahead = m.at(c.s + 2, c.side); Object.assign(c, { x: q.x, y: q.y - Math.max(0, c.side - q.half) * .07, z: q.z, heading: q.heading + (c.dir < 0 ? Math.PI : 0), pitch: Math.atan2(ahead.y - q.y, 2) * c.dir }); c.roll = (c.roll ?? 0) + c.v * dt;
      const far = Math.hypot(c.x - bus.x, c.z - bus.z); if (!this.near || far < this.near.far) this.near = { far, c }; if (far < 14) this.touch(bus, c);
    }
    this.all = this.all.filter(c => c.s > 6 && c.s < m.length - 6 && c.s > bus.s - BEHIND && c.s < bus.s + AHEAD + 40); this.fill(bus.s);
  }
  // In a friends' room the other buses are the only traffic. A bump between friends is not a fault.
  share(bus, list) { this.all = list.filter(c => c.solid); this.toot = null; this.near = list[0] ? { far: list[0].far, c: list[0] } : null; for (const c of this.all) if (c.far < 14) this.touch(bus, c); const hit = bus.hit; bus.hit = false; return hit; }
  // Two turned rectangles: push the bus out along the shallowest overlap.
  touch(bus, c) {
    const A = [Math.sin(bus.heading), Math.cos(bus.heading)], C = [Math.sin(c.heading), Math.cos(c.heading)], dx = bus.x + A[0] * MID - c.x, dz = bus.z + A[1] * MID - c.z, a = [(NOSE + SPEC.rear) / 2, SPEC.width / 2], b = [c.len / 2, c.wide / 2]; let least = Infinity, push;
    for (const [x, z] of [A, [A[1], -A[0]], C, [C[1], -C[0]]]) { const r = (q, [l, w]) => Math.abs(q[0] * x + q[1] * z) * l + Math.abs(q[1] * x - q[0] * z) * w, d = dx * x + dz * z, over = r(A, a) + r(C, b) - Math.abs(d); if (over <= 0) return; if (over < least) { least = over; push = [x * Math.sign(d || 1), z * Math.sign(d || 1)]; } }
    bus.x += push[0] * least; bus.z += push[1] * least; const into = -(A[0] * push[0] + A[1] * push[1]) * Math.sign(bus.v), along = c.v * (A[0] * C[0] + A[1] * C[1]), fast = Math.hypot(A[0] * bus.v - C[0] * c.v, A[1] * bus.v - C[1] * c.v);
    if (into > .5) { const v = bus.v; bus.v = clamp(along, Math.min(0, v), Math.max(0, v)) * .9; } else if (fast > 1) bus.v *= .985; if (into > .5 && along <= 0 || push[0] * C[0] + push[1] * C[1] > .5) c.v = 0; if (fast > .6) { bus.hit = true; this.bang = fast; }
  }
  // For the auto driver: how fast it may go, how far to move over, and whether to sound the horn.
  help(bus, dt, gap = 1e9) {
    const m = this.map, front = bus.s + NOSE, lane = m.lane(front), half = m.at(front).half, zone = m.zone[m.find(front)], ways = LANES[zone].length > 1 ? [0, -half * (LANES[zone][0] - LANES[zone][1])] : [0]; let want = 0, cap = Infinity, horn = false;
    const room = side => { let g = 999, lead = null; for (const c of this.all) { const d = c.s - c.len / 2 - front; if (c.dir > 0 && Math.abs(c.side - side) < (c.wide + SPEC.width) / 2 + .35 && d > -c.len - NOSE - SPEC.rear - 1 && d < g) { g = d; lead = c; } } return [g, lead]; };
    const [, slow] = room(lane);
    if (zone === 0) { if (slow?.aside && !this.all.some(c => c.dir < 0 && c.s > bus.s - 8 && c.s - front < 45)) want = Math.min(0, slow.side - slow.wide / 2 - .55 - SPEC.width / 2 - lane); horn = !!slow && !slow.pull && slow.s - front < 32; }
    else if (gap > 300 && !m.yard(front) && this.open(front + 100) > 1 && this.tight(front, front + 180, .02) === null) { const free = side => this.all.every(c => Math.abs(c.side - side) > (c.wide + SPEC.width) / 2 + .35 || c.s - c.len / 2 - front > 30 || c.s + c.len / 2 < bus.s - SPEC.rear - 8 - Math.max(0, c.v - bus.v) * 5), out = this.shift < ways[1] / 2; if (out ? room(lane)[0] < 90 || !free(lane) : room(lane)[0] < 65 && free(lane + ways[1]) && room(lane + ways[1])[0] > room(lane)[0] + 20) want = ways[1]; }
    this.shift += clamp(want - this.shift, -dt * 1.1, dt * 1.1);
    const keep = zone ? 5 : 11; // on a hill road keep enough space to steer out and pass
    for (const side of [lane + this.shift, lane + want]) { const [g, c] = room(side); if (c && g < -6) continue; if (c) cap = Math.min(cap, Math.sqrt(c.v ** 2 + 1.8 * Math.max(0, g - keep)) * (g < keep ? .8 : 1)); if (c && g < 1.5) cap = 0; }
    // Wait for anyone coming through the next hairpin. If they have stopped, they are waiting for the bus
    for (const c of this.all) if (c.dir < 0 && c.v > .5 && c.s > front && c.s - front < 70 && m.bend(c.s) > TIGHT) { const t = this.tight(front, c.s); let end = t; while (t !== null && end < c.s && m.bend(end) > TIGHT * .8) end += 5; if (t !== null && t > front + 1 && end >= c.s - 3) cap = Math.min(cap, Math.sqrt(1.6 * Math.max(0, t - front - 3))); }
    return { cap, side: this.shift, horn };
  }
}
