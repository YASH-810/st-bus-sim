// All sounds are synthesised here, so there are no recordings to license.
// ponytail: synthetic engine. Swap the two loops for real recordings once we have them.
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const LOW = 750, HIGH = 1700; // rpm at which each engine loop plays at normal pitch

// A seamless loop of a six-cylinder diesel: three firings per turn, each a thump plus a rattling knock.
function engineLoop(ctx, rpm, { thump, knock, decay, rattle }) {
  const sr = ctx.sampleRate, fire = Math.round(sr * 60 / rpm / 3), cycles = 10, n = fire * 6 * cycles, buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const cyl = [1, .86, .95, .8, 1.04, .9], len = Math.min(n, fire * 5 | 0); let peak = 0;
  for (let k = 0; k < 6 * cycles; k++) {
    const a = cyl[k % 6] * (.94 + Math.random() * .12), at = k * fire + (Math.random() * 2 - 1) * fire * .012 | 0; let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, e = Math.exp(-t * decay); if (e < .002) break;
      lp += ((Math.random() * 2 - 1) - lp) * .45;
      d[(at + i + n) % n] += a * (Math.sin(2 * Math.PI * thump * t * (1 - t * 3)) * e * .9 + Math.sin(2 * Math.PI * knock * t + k) * Math.exp(-t * decay * 5) * rattle + lp * Math.exp(-t * decay * 3.5) * rattle * 1.5);
    }
  }
  for (const v of d) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < n; i++) d[i] *= .8 / peak; return buf;
}
function noiseBuffer(ctx, s = 2) { const b = ctx.createBuffer(1, ctx.sampleRate * s, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }

export class Sound {
  constructor(ctx = new AudioContext()) {
    this.ctx = ctx; this.noise = noiseBuffer(ctx);
    const comp = ctx.createDynamicsCompressor(); this.master = ctx.createGain(); this.master.gain.value = .7; this.master.connect(comp).connect(ctx.destination);
    this.cabin = this.filter('lowpass', 15000); this.cabin.connect(this.master); // muffles outside sounds when seated in the cab
    const loop = (buffer, ...chain) => { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buffer; s.loop = true; g.gain.value = 0; let x = s; for (const c of [...chain, g]) x = x.connect(c); g.connect(this.cabin); s.start(); return { s, g }; };
    this.tone = this.filter('lowpass', 1200);
    this.low = loop(engineLoop(ctx, LOW, { thump: 62, knock: 1450, decay: 38, rattle: .5 }), this.tone); this.high = loop(engineLoop(ctx, HIGH, { thump: 105, knock: 1900, decay: 62, rattle: .38 }), this.tone);
    this.jake = loop(this.high.s.buffer, this.filter('bandpass', 260, 1.1));
    this.road = loop(this.noise, this.filter('lowpass', 320)); this.wind = loop(this.noise, this.filter('bandpass', 900, .5)); this.rain = loop(this.noise, this.filter('bandpass', 2400, .35)); this.pass = loop(this.noise, this.filter('bandpass', 420, .6)); this.scrape = loop(this.noise, this.filter('bandpass', 1900, 2.5));
    this.turbo = ctx.createOscillator(); this.turbo.type = 'sine'; this.turboGain = ctx.createGain(); this.turboGain.gain.value = 0; this.turbo.connect(this.turboGain).connect(this.cabin); this.turbo.start();
    // Twin-tone horn
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0; const body = this.filter('bandpass', 1100, .6); for (const [f, t] of [[349, 'sawtooth'], [440, 'sawtooth'], [351.5, 'square']]) { const o = ctx.createOscillator(); o.type = t; o.frequency.value = f; o.connect(body); o.start(); } body.connect(this.hornGain).connect(this.cabin);
    this.last = {};
  }
  filter(type, f, q = .7) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }
  burst(type, f, q, gain, secs, attack = .004, end = f) {
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(), n = this.filter(type, f, q), g = this.ctx.createGain(); s.buffer = this.noise; s.loop = true;
    n.frequency.setValueAtTime(f, t); n.frequency.exponentialRampToValueAtTime(end, t + secs); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(.0005, t + secs);
    s.connect(n).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + secs + .05);
  }
  thud(f, gain, secs) { const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * .5, t + secs); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + secs); o.connect(g).connect(this.master); o.start(t); o.stop(t + secs + .05); }
  // Conductor's bell: one stroke to stop, two to go.
  bell(n) {
    for (let k = 0; k < n; k++) for (const [f, v, d] of [[2150, .22, .7], [3470, .12, .45], [5230, .07, .25]]) {
      const t = this.ctx.currentTime + .02 + k * .32, o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .002); g.gain.exponentialRampToValueAtTime(.0005, t + d); o.connect(g).connect(this.master); o.start(t); o.stop(t + d + .05);
    }
  }
  // Another driver's horn. Small vehicles are higher and thinner.
  toot(kind, far) {
    const f = { bike: 620, auto: 540, car: 430, suv: 410, tempo: 380 }[kind] ?? 290, t = this.ctx.currentTime, v = .16 * clamp(1 - far / 70);
    for (const at of [0, .28]) for (const k of [1, 1.26]) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'square'; o.frequency.value = f * k; g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(v * .4, t + at + .02); g.gain.setValueAtTime(v * .4, t + at + .17); g.gain.linearRampToValueAtTime(0, t + at + .21); o.connect(g).connect(this.cabin); o.start(t + at); o.stop(t + at + .25); }
  }
  // The conductor speaks with the device's own Marathi voice, or a Hindi one. Without either, the text on screen is enough.
  speak(text) {
    const s = globalThis.speechSynthesis; if (!s) return; const all = s.getVoices(), voice = all.find(v => /^mr/i.test(v.lang)) ?? all.find(v => /^hi/i.test(v.lang)); if (!voice) return;
    const u = new SpeechSynthesisUtterance(text); u.voice = voice; u.lang = voice.lang; u.rate = 1.05; u.volume = .9; s.cancel(); s.speak(u);
  }
  update(b, c) { // c adds: throttle, horn, inside, blink, rain, near
    const t = this.ctx.currentTime, L = this.last, set = (p, v, k = .06) => p.setTargetAtTime(v, t, k), v = Math.abs(b.v), load = b.shift ? 0 : c.throttle, mix = clamp((b.rpm - 900) / 700);
    set(this.low.s.playbackRate, b.rpm / LOW); set(this.high.s.playbackRate, b.rpm / HIGH); set(this.jake.s.playbackRate, b.rpm / HIGH * .5);
    const vol = .34 + load * .42 + mix * .1; set(this.low.g.gain, vol * Math.cos(mix * Math.PI / 2)); set(this.high.g.gain, vol * Math.sin(mix * Math.PI / 2) * .9); set(this.tone.frequency, 650 + load * 1700 + b.rpm * .35);
    set(this.jake.g.gain, b.exhaust && v > 1 && c.throttle < .05 ? .75 * clamp(b.rpm / 1800) : 0); set(this.turbo.frequency, 900 + b.rpm * 1.9, .25); set(this.turboGain.gain, load * clamp((b.rpm - 1000) / 1400) * .022, .3);
    set(this.road.g.gain, clamp(v / 22) * .4); set(this.wind.g.gain, clamp(v / 22) ** 2 * .1); set(this.scrape.g.gain, b.scrape && v > .5 ? .35 : 0, .03);
    set(this.rain.g.gain, c.rain ? c.inside ? .3 : .16 : 0, .4); const q = c.near, by = q ? clamp(1 - (q.far - 3) / 24) ** 2 * clamp(Math.abs(q.c.v * q.c.dir - b.v) / 12) : 0; set(this.pass.g.gain, by * (q?.c.len > 7 ? .9 : .5), .08); set(this.pass.s.playbackRate, q?.c.len > 7 ? .6 : 1, .1);
    set(this.hornGain.gain, c.horn ? .5 : 0, .018); set(this.cabin.frequency, c.inside ? 2600 : 15000, .1);
    if (L.brake > .25 && c.brake < .05) this.burst('highpass', 2600, .5, .16, .45, .01); if (c.brake > .05) L.brake = Math.max(L.brake ?? 0, c.brake); else L.brake = 0;
    if (L.parked !== undefined) {
      if (L.parked !== b.parked) this.burst('highpass', b.parked ? 1800 : 2800, .5, .3, b.parked ? .9 : .5, .01);
      if (L.gear !== b.gear) { this.thud(95, .22, .09); this.burst('bandpass', 1300, 3, .09, .06); }
      if (L.door !== c.door) { this.burst('bandpass', c.door ? 700 : 520, 9, .22, .55, .12, c.door ? 1150 : 380); this.thud(c.door ? 150 : 80, .35, .16); }
      if (L.blink !== c.blink && c.signal) this.burst('bandpass', c.blink ? 3100 : 2300, 6, .2, .035, .001);
    }
    Object.assign(L, { parked: b.parked, gear: b.gear, door: c.door, blink: c.blink });
  }
}
