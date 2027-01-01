// The driver on foot: inside the bus (first person, in bus coordinates) and outside (on the real ground).
import { SPEC } from './bus.js';
import { KERB, YARD } from './map.js';
import { SEATS } from './seats.js';

const AISLE = .24, BACK = -2.9, FRONT = 5.3, DOOR = [4.78, 5.36], SIDE = SPEC.width / 2 + .35, NOSE = SPEC.wheelbase + SPEC.front + .35, TAIL = -SPEC.rear - .35;
export const toBus = (b, x, z) => { const sn = Math.sin(b.heading), cs = Math.cos(b.heading), dx = x - b.x, dz = z - b.z; return [dx * cs - dz * sn, dx * sn + dz * cs]; };
const toWorld = (b, x, z) => { const sn = Math.sin(b.heading), cs = Math.cos(b.heading); return [b.x + sn * z + cs * x, b.z + cs * z - sn * x]; };
const inBus = (b, x, z) => { const [a, c] = toBus(b, x, z); return Math.abs(a) < SIDE && c > TAIL && c < NOSE; };
const inRoom = (x, z) => Math.abs(x) <= AISLE && z >= BACK && z <= FRONT || x >= -AISLE && x <= 1 && z >= DOOR[0] && z <= DOOR[1];
// Floor, then three steps down to the door
export const floorAt = x => x < .7 ? 1.08 : x < .85 ? .92 : x < .98 ? .76 : .6;
const inHouse = (solids, x, z) => solids.some(s => {
  s.box ??= s.v.reduce((o, [a, c]) => [Math.min(o[0], a), Math.max(o[1], a), Math.min(o[2], c), Math.max(o[3], c)], [1e9, -1e9, 1e9, -1e9]); const [a, c, d, e] = s.box; if (x < a || x > c || z < d || z > e) return false;
  let hit = false; for (let i = 0, j = s.v.length - 1; i < s.v.length; j = i++) { const [xi, zi] = s.v[i], [xj, zj] = s.v[j]; if (zi > z !== zj > z && x < (xj - xi) * (z - zi) / (zj - zi) + xi) hit = !hit; } return hit;
});

export class Walker {
  constructor(map, solids) { Object.assign(this, { map, solids, inside: true, seat: -1, buses: [], x: 0, z: 5.05, y: 0, heading: Math.PI / 2, v: 0, pace: 0 }); }
  // Height to stand on, or null where a person cannot go
  ground(x, z) {
    const q = this.map.legs(x, z)[0]; if (q && q.d < q.half + 1.7 + (q.side > 0 ? this.map.yard(q.s) * (YARD + 8) : 0)) return q.y + (q.side > 0 && q.d > q.half + YARD + .7 && this.map.yard(q.s) > .9 ? KERB : 0); if (q && this.map.kind[q.i] && q.d < q.half + 6) return null; // edge of a bridge or a tunnel wall
    return this.map.terrain(x, z);
  }
  nearDoor(bus) { const [x, z] = toBus(bus, this.x, this.z); return !this.inside && Math.hypot(x - 1.6, z - 5.05) < 2.6; }
  // The nearest place to sit that nobody has: number, or -1. 0 is the conductor's seat in front.
  free(taken) { let best = -1, near = .95; SEATS.forEach(([x, z], i) => { const d = Math.hypot((this.x - x) * (x * Math.sin(this.heading) > 0 ? .8 : 1), this.z - z); if (!taken.includes(i) && d < near) { near = d; best = i; } }); return best; }
  sit(i) { this.seat = i; [this.x, this.z] = SEATS[i]; this.heading = 0; this.v = 0; }
  stand() { const [x, z] = SEATS[this.seat]; this.seat = -1; this.x = z > 5.3 ? .2 : Math.sign(x) * .1; this.z = Math.min(FRONT, Math.max(BACK, z)); }

  // input: { turn -1..1 (left is +), go -1..1, run }. Returns 'out' on stepping down and 'shut' at a closed door.
  step(dt, { turn = 0, go = 0, run = false }, bus, door) {
    if (this.seat >= 0) return '';
    this.heading += turn * dt * 2.3; const want = go * (this.inside ? 1.3 : run ? 4.2 : 1.7) * (go < 0 ? .6 : 1); this.v += (want - this.v) * Math.min(1, dt * 9);
    const dx = Math.sin(this.heading) * this.v * dt, dz = Math.cos(this.heading) * this.v * dt; let moved = 0;
    if (this.inside) {
      if (this.x + dx > 1 && this.z >= DOOR[0] && this.z <= DOOR[1]) {
        if (!door) return 'shut';
        this.exit(bus); return 'out';
      }
      if (inRoom(this.x + dx, this.z)) { this.x += dx; moved += Math.abs(dx); } if (inRoom(this.x, this.z + dz)) { this.z += dz; moved += Math.abs(dz); }
    } else for (const [a, c] of [[dx, 0], [0, dz]]) { // one axis at a time, so a wall is slid along
      const x = this.x + a, z = this.z + c, k = .35 / (Math.abs(a + c) || 1); if (!a && !c || inBus(bus, x, z) || this.buses.some(b => inBus(b, x, z)) || inHouse(this.solids, x + a * k, z + c * k)) continue;
      const y = this.ground(x + a * k, z + c * k); if (y === null || Math.abs(y - this.y) > .75) continue; this.x = x; this.z = z; moved += Math.abs(a + c);
    }
    if (!this.inside) this.y += ((this.ground(this.x, this.z) ?? this.y) - this.y) * Math.min(1, dt * 12);
    this.pace += moved * 4.4; return '';
  }
  exit(bus) { [this.x, this.z] = toWorld(bus, 2.8, 5.05); this.y = this.ground(this.x, this.z) ?? bus.y; this.inside = false; this.seat = -1; this.heading = bus.heading; this.v = 0; }
  board() { Object.assign(this, { inside: true, seat: -1, x: .5, z: 5.05, heading: -Math.PI / 2, v: 0 }); }
  blocked(bus, x, z) { return inBus(bus, x, z) || this.buses.some(b => inBus(b, x, z)) || inHouse(this.solids, x, z); }
}
