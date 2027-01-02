import { YARD } from './map.js';
// Lalpari-class 11 m diesel bus. SI units. The position is the rear axle centre on the road.
// The figures are plausible starting points, not manufacturer data. Tune them here.
export const SPEC = {
  mass: 13000, wheelbase: 6.2, front: 1.3, rear: 3.5, width: 2.5, tyre: .5,
  gears: [6.9, 4.1, 2.5, 1.6, 1, .78], reverse: 6.3, final: 5.6, eff: .88,
  idle: 600, redline: 2600, torque: 600, limiter: 80 / 3.6,
  maxSteer: 42 * Math.PI / 180, grip: .6, brake: 75000,
  drag: 3.6, roll: .009, brakeHeat: 110000, brakeCool: 1 / 420,
};
// The older green ST bus: five gears, less pull, and brakes that get hot sooner
export const OLD = { ...SPEC, old: true, mass: 12200, gears: [6.9, 4, 2.4, 1.5, 1], torque: 530, redline: 2450, limiter: 70 / 3.6, brakeHeat: 88000 };
const G = 9.81, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const torqueAt = (rpm, S) => S.torque * clamp(.55 + .45 * (rpm - 600) / 600, .55, 1) * clamp(1 - (rpm - 1900) / 1500, .5, 1) * (rpm > S.redline ? 0 : 1);

export class Bus {
  constructor(map, s = 15, spec = SPEC) { this.map = map; this.spec = spec; this.auto = true; this.place(s); }
  place(s) {
    const r = this.map.at(s), lane = this.map.lane(s), q = this.map.at(s, lane);
    Object.assign(this, { x: q.x, z: q.z, y: q.y, heading: q.heading, idx: q.i, s, v: 0, steer: 0, gear: 1, rpm: this.spec.idle, shift: 0, air: 8.5, lastBrake: 0,
      temp: this.temp ?? 40, pitch: 0, roll: 0, rollV: 0, grade: 0, parked: true, exhaust: false, scrape: 0, side: lane, accel: 0 });
  }
  ratio(g = this.gear) { return (g < 0 ? -this.spec.reverse : this.spec.gears[g - 1]) * this.spec.final; }
  setGear(g) { if (g !== this.gear && g >= -1 && g && g <= this.spec.gears.length && (g > 0 === this.gear > 0 || Math.abs(this.v) < .5)) { this.gear = g; this.shift = .6; } }
  step(dt, { throttle = 0, brake = 0, steer = 0 }) {
    const S = this.spec, sp = Math.abs(this.v), hold = S.grip * (this.wet ? .72 : 1); // a wet road holds less
    // Steering: less lock at speed, and the wheel takes time to turn.
    const lock = Math.min(S.maxSteer, Math.atan(S.wheelbase * 4.5 / Math.max(1, sp * sp)));
    const rate = (.75 - Math.min(.45, sp * .02)) * dt;
    this.steer += clamp(clamp(steer, -1, 1) * lock - this.steer, -rate, rate);

    // Engine and gearbox
    const wheelRpm = this.v * this.ratio() / S.tyre * 60 / (2 * Math.PI);
    this.rpm = Math.max(S.idle + throttle * 650 * (sp < 3 ? 1 : 0), wheelRpm);
    this.shift = Math.max(0, this.shift - dt);
    const load = S.mass * G * (this.grade + S.roll) + S.drag * sp * sp;
    if (this.auto && this.gear > 0 && !this.shift) {
      const up = this.gear < S.gears.length && this.rpm > 1500 + 600 * throttle && throttle > .05 && !this.exhaust
        && torqueAt(this.rpm * this.ratio(this.gear + 1) / this.ratio(), S) * this.ratio(this.gear + 1) * S.eff / S.tyre > load * 1.15;
      const slow = this.exhaust || brake > .1;
      const downRpm = this.gear > 1 ? this.rpm * this.ratio(this.gear - 1) / this.ratio() : Infinity;
      if (up) this.setGear(this.gear + 1);
      else if (this.gear > 1 && downRpm < 2350 && (this.rpm < 1100 || (slow && this.rpm < 1450))) this.setGear(this.gear - 1);
    }
    let drive = 0;
    if (!this.shift) {
      let t = throttle * torqueAt(this.rpm, S);
      if (sp > S.limiter) t = 0;
      if (throttle < .05 && sp > 1) t = -(this.exhaust ? 330 : 90) * Math.min(1, this.rpm / 1800) * Math.sign(this.v * this.ratio());
      drive = t * this.ratio() * (t > 0 ? S.eff : 1) / S.tyre;
    }

    // Air brakes: each press uses air, the compressor refills it, low air locks the spring brakes.
    this.air = clamp(this.air - Math.max(0, brake - this.lastBrake) * .35 + dt * .09 * this.rpm / 1000, 0, 9);
    this.lastBrake = brake;
    const fade = clamp(1 - (this.temp - 300) / 450, .3, 1);
    const spring = this.parked || this.air < 3.5;
    const force = Math.min(S.mass * G * hold, (Math.max(brake, spring ? .7 : 0)) * S.brake * fade);
    this.fade = fade; this.spring = spring;
    this.temp += (force * sp / S.brakeHeat - (this.temp - 35) * S.brakeCool * (1 + sp * .04)) * dt;

    const resist = force + S.mass * G * S.roll + S.drag * sp * sp, push = drive - S.mass * G * this.grade, v0 = this.v;
    // Auto hold: a stopped bus stays put until the driver accelerates.
    if (sp < .05 && (throttle < .05 || Math.abs(push) < resist || spring)) this.v = 0;
    else {
      this.v += push / S.mass * dt;
      const d = resist / S.mass * dt; this.v = Math.abs(this.v) <= d ? 0 : this.v - Math.sign(this.v) * d;
    }
    this.accel = (this.v - v0) / dt;

    // Bicycle model with understeer past the grip limit
    let yaw = this.v * Math.tan(this.steer) / S.wheelbase;
    const lim = hold * G / Math.max(1, Math.abs(this.v)); yaw = clamp(yaw, -lim, lim);
    this.heading += yaw * dt;
    this.x += Math.sin(this.heading) * this.v * dt; this.z += Math.cos(this.heading) * this.v * dt;
    this.contain(dt);

    const p = this.map.project(this.x, this.z, this.idx), fx = this.x + Math.sin(this.heading) * S.wheelbase, fz = this.z + Math.cos(this.heading) * S.wheelbase;
    const q = this.map.project(fx, fz, p.i);
    this.idx = p.i; this.s = p.s; this.side = p.side; this.y = p.y;
    this.grade = (q.y - p.y) / S.wheelbase; this.pitch = Math.atan(this.grade);
    const a = this.v * yaw; // body roll spring, leaning out of the turn
    this.rollV += ((a * .012 - this.roll) * 30 - this.rollV * 6) * dt; this.roll += this.rollV * dt;
  }
  // ponytail: parapet = a lateral limit on the four corners. Other vehicles are handled in traffic.js.
  contain(dt) {
    const S = SPEC, sn = Math.sin(this.heading), cs = Math.cos(this.heading); this.scrape = Math.max(0, this.scrape - dt);
    for (const [f, l] of [[S.wheelbase + S.front, 1], [S.wheelbase + S.front, -1], [-S.rear, 1], [-S.rear, -1]]) {
      const w = l * S.width / 2, cx = this.x + sn * f + cs * w, cz = this.z + cs * f - sn * w;
      const q = this.map.project(cx, cz, this.idx), over = Math.abs(q.side) - (q.half + 1.2 + (q.side > 0 ? this.map.room(q.s) * YARD : 0));
      if (over <= 0) continue;
      const h = this.map.headingAt(q.i), k = -Math.sign(q.side) * over;
      this.x += Math.cos(h) * k; this.z -= Math.sin(h) * k;
      // Turn the nose (or tail) away from the wall as well, so the bus slides along instead of sticking.
      this.heading += Math.sign(k) * Math.sign(f) * Math.min(.4 * dt, over * .2);
      if (Math.abs(this.v) > 1.5) this.v *= 1 - Math.min(.5, 1.2 * dt);
      this.scrape = .3;
    }
  }
}

// Simple driver: used by the tests and by the demo key.
// `road` comes from the traffic: { cap: top speed, side: metres to move over }
export function autopilot(bus, stop = bus.map.length - 14, { cap = Infinity, side = 0 } = {}) {
  const m = bus.map, L = SPEC.wheelbase, fx = bus.x + Math.sin(bus.heading) * L, fz = bus.z + Math.cos(bus.heading) * L;
  const s = m.project(fx, fz, bus.idx).s, look = 3.5 + Math.abs(bus.v) * .6, c = m.at(s + look);
  // Keep left on straights, use the whole road in tight bends.
  const cut = Math.max(0, 1 - Math.abs(c.curv) * 18), t = m.at(s + look, side * cut + m.lane(s + look) * .92 * (m.yard(s + look) ? 1 / .92 : cut));
  const a = Math.atan2(t.x - bus.x, t.z - bus.z) - bus.heading, d = Math.hypot(t.x - bus.x, t.z - bus.z);
  const want = Math.atan(2 * L * Math.sin(a) / d), lock = Math.min(SPEC.maxSteer, Math.atan(L * 4.5 / Math.max(1, bus.v * bus.v)));
  let target = Math.min(cap, m.cruise(s));
  for (let k = 0; k < (m.mixed ? 190 : 90); k += 4) { const c = m.cruise(s + k); target = Math.min(target, Math.sqrt(c * c + 1.6 * k), Math.sqrt(1.5 / Math.max(.002, m.bend(s + k)) + 2 * .8 * k)); }
  const left = stop - s; target = Math.min(target, left < 1 ? 0 : Math.sqrt(1.2 * left));
  bus.exhaust = bus.grade < -.025 && bus.v > target - 2;
  const e = target - bus.v;
  return { steer: want / lock, throttle: Math.max(0, Math.min(1, e * .6)), brake: target === 0 ? .5 : e < -.6 ? Math.min(.8, -e * .2) : 0 };
}
