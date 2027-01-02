// The line to a friends' room, and the smoothing of what arrives. No drawing here, so the tests can run it.
const DELAY = 160, BLEND = 5, COAST = 2; // ms a friend's bus is shown late, how fast a correction fades, s a silent bus rolls on
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), KEYS = ['t', 'x', 'y', 'z', 'heading', 'v', 'steer', 'pitch', 'roll', 's', 'side', 'flags', 'aboard', 'run'];
export const FLAG = { door: 1, low: 2, high: 4, left: 8, right: 16, brake: 32, horn: 64, away: 128, back: 256, out: 512 }; // out: the driver has left the seat
export const POSE = ['stand', 'sit', 'hold', 'wave', 'ticket'];
export const clock = () => performance.timeOrigin + performance.now();
export const pack = o => KEYS.map(k => k === 't' ? Math.round(o.t) : +o[k].toFixed(3));

// One friend's bus. Positions arrive about ten times a second and unevenly; at() gives a smooth one for any moment.
export class Peer {
  constructor(map) { Object.assign(this, { map, buf: [], off: Infinity, err: null, seen: 0 }); }
  push(p, now = clock()) {
    const q = Object.fromEntries(KEYS.map((k, i) => [k, p[i]])), last = this.buf.at(-1), d = now - q.t; if (last && q.t <= last.t) return; // late or doubled
    const was = last && this.raw(now); this.off = d - this.off > 2000 ? d : Math.min(this.off + 1, d); this.seen = now; // the quickest message shows the real clock difference
    if (last && q.t - last.t > 300 && Math.abs(last.v) < .1) this.buf.push({ ...last, t: q.t - 100 }); // it stood still in between
    this.buf.push(q); while (this.buf.length > 30) this.buf.shift();
    if (was && (this.map || last.s === q.s)) { const is = this.raw(now), e = this.err ?? { x: 0, y: 0, z: 0, heading: 0 }; for (const k of ['x', 'y', 'z']) e[k] += was[k] - is[k]; e.heading = wrap(e.heading + was.heading - is.heading); this.err = Math.hypot(e.x, e.z) < 15 ? e : null; }
  }
  // For people `map` is null: they stop where they are, and never slide between a bus and the road
  raw(now) {
    const t = now - this.off - DELAY, b = this.buf; let i = b.length - 1; while (i > 0 && b[i].t > t) i--; const a = b[i], n = b[i + 1];
    if (n && t > a.t) { if (Math.hypot(n.x - a.x, n.z - a.z) > 30 || !this.map && n.s !== a.s) return { ...n }; const k = (t - a.t) / (n.t - a.t), o = { ...a }; for (const key of ['x', 'y', 'z', 'v', 'steer', 'pitch', 'roll', 's', 'side']) o[key] += (n[key] - a[key]) * k; o.heading += wrap(n.heading - a.heading) * k; return o; }
    // Nothing newer: roll on along the road, slowing to a stop
    if (!this.map) return { ...a, v: t - a.t > 400 ? 0 : a.v }; const u = Math.min(COAST, Math.max(0, t - a.t) / 1000), d = a.v * (u - u * u / (2 * COAST)); if (!d) return { ...a, v: u >= COAST ? 0 : a.v };
    const p = this.map.at(a.s, a.side), q = this.map.at(a.s + d, a.side); return { ...a, x: a.x + q.x - p.x, y: a.y + q.y - p.y, z: a.z + q.z - p.z, heading: a.heading + wrap(q.heading - p.heading), s: a.s + d, v: a.v * (1 - u / COAST) };
  }
  at(now, dt) { if (!this.buf.length) return null; const o = this.raw(now), e = this.err; if (e) { const k = Math.exp(-dt * BLEND); for (const key in e) { e[key] *= k; o[key] += e[key]; } } return o; }
  silent(now = clock()) { return now - this.seen; }
}

// The WebSocket. After a break it tries again with the same key, so the player gets the same place back.
export class Link {
  constructor(base, code, hello, on) { Object.assign(this, { url: `${base}/room/${code}`, code, hello, on, tries: 0, done: false }); this.open(); this.beat = setInterval(() => this.check(), 10e3); }
  open() {
    clearTimeout(this.again); const ws = this.ws = new WebSocket(this.url); ws.binaryType = 'arraybuffer'; const mine = f => e => { if (this.ws === ws && !this.done) f(e); }; this.heard = clock();
    ws.onopen = mine(() => ws.send(JSON.stringify({ t: 'hi', ...this.hello })));
    ws.onmessage = mine(e => { this.heard = clock(); if (e.data === 'pong') return; if (e.data instanceof ArrayBuffer) return this.on.voice?.(e.data); const m = JSON.parse(e.data); if (m.t === 'room') { this.tries = 0; this.hello.make = false; } if (m.t === 'no') return this.end(m.why); this.on[m.t]?.(m); });
    ws.onclose = mine(e => { if (e.code === 4001) return this.end('moved'); if (this.tries > 7) return this.end('lost'); this.on.lost?.(); this.again = setTimeout(() => this.open(), Math.min(10e3, 500 * 2 ** this.tries++)); });
  }
  check() { if (clock() - this.heard > 30e3 && this.ws.readyState !== 0) { const old = this.ws; this.on.lost?.(); this.open(); old.close(); } else if (this.ws.readyState === 1) this.ws.send('ping'); }
  send(m) { if (this.ws.readyState === 1 && this.ws.bufferedAmount < 4000) { this.ws.send(JSON.stringify(m)); return true; } return false; }
  raw(bytes) { if (this.ws.readyState === 1 && this.ws.bufferedAmount < 4000) this.ws.send(bytes); }
  end(why) { this.done = true; clearInterval(this.beat); clearTimeout(this.again); this.ws.close(4002); this.on.end?.(why); }
}
