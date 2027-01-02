// One ST duty: stops, passengers, conductor's bell, timetable and score. No drawing here, so the tests can run it.
import { SPEC, autopilot } from './bus.js';

// `at` is metres from Wai along the mapped road. Positions are from OpenStreetMap, except Pasarni, which is approximate.
const STOPS = [
  { name: 'Wai ST Stand', mr: 'वाई', at: 0 }, { name: 'Pasarni', mr: 'पसरणी', at: 2900 }, { name: 'Ghat Viewpoint', mr: 'पसरणी घाट', at: 5268 },
  { name: "Harrison's Folly", mr: 'हॅरिसन फॉली', at: 8200 }, { name: 'Sherbaug', mr: 'शेरबाग', at: 10656 }, { name: 'Panchgani', mr: 'पाचगणी', at: 12864 },
];
const SEATS = 44, DWELL = 40, RATE = 1.8; // seconds allowed per stop; rupees per km (game figure, not the real fare table)
export const FAULTS = { missed: ['Missed stops', 12], left: ['Left passengers behind', 8], door: ['Moved with the door open', 5], bell: ['Left before the double bell', 5], hit: ['Hit another vehicle', 10], scrape: ['Touched the parapet', 4], brake: ['Harsh braking', 3], bend: ['Too fast in a bend', 3] };
// What the passengers call out
const CRY = { brake: ['अहो, ब्रेक हळू लावा!', 'पडलो असतो ना!'], bend: ['वळणावर हळू चालवा!', 'ड्रायव्हर साहेब, सावकाश!'], door: ['दार बंद करा!'], left: ['थांबा! आम्ही राहिलो!'], hit: ['अरे देवा!'], missed: ['माझा थांबा गेला!'] };
export const clockText = s => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;

// Nearest straight spot with level ground on the left and no building or other road leg in the way.
export function siteFor(map, s) {
  const ok = s => {
    for (const k of [-10, -4, 2]) { const p = map.at(s + k), q = map.at(s + k, p.half + 14), e = map.at(s + k, p.half + 2.5); if (Math.abs(p.curv) > .006 || map.terrain(q.x, q.z) < p.y - 2.5 || map.legs(e.x, e.z).slice(1).some(l => l.d < l.half + 4)) return false; }
    const c = map.at(s - 4, map.at(s).half + 2.5);
    return !map.buildings.some(({ p }) => { for (let i = 0; i < p.length; i += 2) if (Math.hypot(p[i] - c.x, p[i + 1] - c.z) < 8) return true; return false; });
  };
  for (let d = 0; d < 400; d += 4) for (const q of [s + d, s - d]) if (q > 90 && q < map.length - 90 && ok(q)) return q;
  return Math.min(map.length - 16, Math.max(21.2, s));
}

export class Duty {
  constructor(map, rand = Math.random, crowd = 1) { // crowd: more people at the stops in a holiday
    const up = map.y[map.n - 1] > map.y[0], all = map.stops ?? STOPS, list = up ? all : [...all].reverse(), last = list.length - 1, full = all.at(-1).at, mps = (map.json.kmh ?? [28, 35])[up ? 0 : 1] / 3.6;
    this.start = up ? 7.25 * 3600 : 16.5 * 3600;
    this.stops = list.map((p, i) => {
      const s = i === 0 ? 21.2 : i === last ? map.length - 16 : siteFor(map, (up ? p.at : full - p.at) / full * map.length);
      return { ...p, s, due: this.start + (s - 21.2) / mps + i * DWELL, wait: i === last ? 0 : Math.round((i ? 2 + (rand() * 5 | 0) : 9 + (rand() * 4 | 0)) * crowd), off: 0 };
    });
    Object.assign(this, { rand, i: 0, phase: 'drive', time: 0, t: 0, aboard: 0, carried: 0, fares: 0, faults: {}, late: 0, done: false, called: false, usedAuto: false, hint: '', crew: null, pull: false, hold: '', g: 0, calm: 0, was: {} });
  }
  get stop() { return this.stops[this.i]; }
  get now() { return this.start + this.time; }
  fault(k) { this.faults[k] = (this.faults[k] ?? 0) + 1; const c = CRY[k]; this.out.push({ say: FAULTS[k][0] + (c && this.aboard ? `: “${c[this.faults[k] % c.length]}”` : ''), speak: c && this.aboard ? c[this.faults[k] % c.length] : undefined }); }
  get score() { let n = 100 - Math.min(20, Math.floor(Math.max(0, this.late) / 60) * 4); for (const k in this.faults) n -= FAULTS[k][1] * this.faults[k]; return Math.max(0, n); }
  gap(bus) { return this.stop.s - bus.s - SPEC.wheelbase; } // the front axle stops at the line
  join(k) { this.i = k; this.time = this.stop.due - this.start; } // begin part of the way, on time
  next() { const o = this.stop; this.i++; this.stop.off += o.off; o.off = 0; this.phase = 'drive'; this.called = false; this.t = 0; }

  // A friend as conductor: gives the double bell and the tickets. Nobody's own conductor does both.
  hire(name) { if (!name) { if (this.crew) this.crew.gone = true; } else this.crew = { asked: 0, right: 0, wrong: 0, ...this.crew, name, gone: false }; }
  ticket(ok) { const c = this.crew; if (c && c.right + c.wrong < c.asked) c[ok ? 'right' : 'wrong']++; }
  // The whole duty as numbers, for a friend who takes the wheel (the same road, so the same stops)
  give() { return [this.i, this.time, this.aboard, this.carried, this.fares, this.late, ...Object.keys(FAULTS).map(k => this.faults[k] ?? 0), ...this.stops.flatMap(q => [q.wait, q.off])]; }
  take(v) {
    const n = Object.keys(FAULTS).length, ok = v?.length === 6 + n + this.stops.length * 2 && v.every(x => Number.isFinite(x) && x >= (x === v[5] ? -1e5 : 0)) && this.stops[v[0]]; if (!ok) return false;
    [this.i, this.time, this.aboard, this.carried, this.fares, this.late] = v; this.faults = {}; Object.keys(FAULTS).forEach((k, i) => { if (v[6 + i]) this.faults[k] = v[6 + i]; }); this.stops.forEach((q, i) => { q.wait = v[6 + n + i * 2]; q.off = v[7 + n + i * 2]; });
    Object.assign(this, { phase: 'drive', t: 0, done: false, called: true, pull: false, was: {} }); return true;
  }
  get crewScore() { const c = this.crew; return c?.asked ? Math.round((this.score + 100 * c.right / c.asked) / 2) : null; }
  // Returns what happened, for sound, people and messages: { bell }, { say }, { board }, { alight }, { done }
  update(dt, bus, door) {
    const out = this.out = []; this.hint = ''; if (this.done) return out;
    this.time += dt; this.t += dt; const sp = Math.abs(bus.v), gap = this.gap(bus), stop = this.stop, last = this.i === this.stops.length - 1, once = (k, on) => { if (on && !this.was[k]) this.fault(k); this.was[k] = on; };
    if (this.phase === 'drive') {
      if (this.i && !this.called && gap < 160) { this.called = true; out.push({ bell: 1 }, { say: `Next stop: ${stop.name}`, speak: `पुढचा थांबा, ${stop.mr}` }); }
      const there = Math.abs(gap) < 9 && bus.side > bus.map.lane(stop.s) - 1.5;
      if (there && sp < .15) { this.hint = 'Open the door for passengers'; if (door) { this.phase = 'serve'; this.t = 0; this.late = this.now - stop.due; } }
      else if (gap < 60) this.hint = gap < -9 ? 'Too far past the stop: reverse a little' : 'Stop in the yellow bay on the left';
      if (gap < -25 && !last) { this.fault('missed'); this.next(); }
    } else if (this.phase === 'serve') {
      const more = stop.off || stop.wait && this.aboard < SEATS; this.hint = door ? 'Passengers getting on and off' : 'Open the door: passengers are waiting';
      if (sp > .5) { this.fault('left'); this.next(); }
      else if (!more) { this.phase = 'ready'; this.t = 0; if (last) { this.done = true; out.push({ done: true }); } }
      else if (door && this.t > .9) {
        this.t = 0;
        if (stop.off) { stop.off--; this.aboard--; out.push({ alight: this.i }); }
        else {
          const to = this.i + 1 + (this.rand() ** .6 * (this.stops.length - 1 - this.i) | 0); this.stops[to].off++; stop.wait--; this.aboard++; this.carried++;
          if (this.crew && !this.crew.gone) this.crew.asked++; const fare = Math.max(10, Math.round((this.stops[to].s - stop.s) / 1000 * RATE / 5) * 5); this.fares += fare; out.push({ board: this.i, to, fare });
        }
      }
    } else if (sp > .5) { this.fault('bell'); this.next(); }
    else if (door) { this.hint = 'All aboard: close the door'; this.t = 0; this.pull = false; }
    else if (this.hold && this.t < 60) this.hint = `Convoy: wait for ${this.hold}, leave together`;
    else { const friend = this.crew && !this.crew.gone; this.hint = friend ? `Wait for ${this.crew.name}’s double bell` : 'Wait for the double bell'; if (friend ? this.pull || this.t > (this.hold ? 90 : 30) : this.t > 1.2) { this.pull = false; this.next(); out.push({ bell: 2 }, { say: 'Double bell: you can go', speak: 'चला, जाऊ द्या' }); } }

    once('door', door && sp > 1.4); once('hit', !!bus.hit); once('scrape', bus.scrape > 0 && sp > 1);
    // Comfort counts only with people aboard, and at most once every 4 seconds.
    this.g += (bus.accel - this.g) * Math.min(1, dt * 4); this.calm = Math.max(0, this.calm - dt);
    const side = Math.abs(bus.v * bus.v * Math.tan(bus.steer) / SPEC.wheelbase);
    if (this.aboard && !this.calm) { const k = this.g * Math.sign(bus.v) < -4.8 ? 'brake' : side > 3.4 ? 'bend' : ''; if (k) { this.fault(k); this.calm = 4; } }
    return out;
  }
  // Auto driver that serves the stops too.
  auto(bus, ctl, road) {
    this.usedAuto = true; const input = autopilot(bus, this.stop.s, road);
    ctl.door = this.phase === 'serve' || this.phase === 'drive' && Math.abs(this.gap(bus)) < 9 && Math.abs(bus.v) < .15;
    if (this.phase !== 'drive' || this.done) Object.assign(input, { throttle: 0, brake: .5 }); return input;
  }
}
