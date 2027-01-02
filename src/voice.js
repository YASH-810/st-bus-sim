// Nearby voice: push to talk, heard from where the speaker is. Sound goes through the room server, so players never see each other's internet address. Nothing is recorded.
// ponytail: a simple 4-bit codec (64 kbit/s) because it works in every browser. Move to Opus or Cloudflare Realtime if the data use matters.
import * as THREE from 'three';
import { FLAG } from './room.js';

export const RATE = 16000, FRAME = 960, BYTES = 4 + FRAME / 2, REACH = 60, MOST = 6; // samples a second, samples in a packet (60 ms), packet size, metres, voices at once
const STEP = Array.from({ length: 89 }, (_, i) => Math.min(32767, Math.round(7 * 1.1 ** i))), MOVE = [-1, -1, -1, -1, 2, 4, 6, 8], clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// One 4-bit step of IMA-style ADPCM, used the same way on both sides
function tick(s, n) { const q = STEP[s.i]; let d = q >> 3; if (n & 4) d += q; if (n & 2) d += q >> 1; if (n & 1) d += q >> 2; s.p = clamp(s.p + (n & 8 ? -d : d), -32768, 32767); s.i = clamp(s.i + MOVE[n & 7], 0, 88); return s.p; }
export function encode(samples, s, seq) { // s: { p, i } is kept between packets; each packet starts with it, so a lost one does no harm
  const out = new Uint8Array(BYTES), v = new DataView(out.buffer); v.setInt16(0, s.p); out[2] = s.i; out[3] = seq;
  for (let k = 0; k < FRAME; k++) { let d = clamp(samples[k], -1, 1) * 32767 - s.p, n = 0, q = STEP[s.i]; if (d < 0) { n = 8; d = -d; } if (d >= q) { n |= 4; d -= q; } if (d >= q >> 1) { n |= 2; d -= q >> 1; } if (d >= q >> 2) n |= 1; tick(s, n); out[4 + (k >> 1)] |= n << (k & 1 ? 4 : 0); }
  return out;
}
export function decode(bytes) { const v = new DataView(bytes.buffer, bytes.byteOffset), s = { p: v.getInt16(0), i: Math.min(88, bytes[2]) }, out = new Float32Array(FRAME); for (let k = 0; k < FRAME; k++) out[k] = tick(s, bytes[4 + (k >> 1)] >> (k & 1 ? 4 : 0) & 15) / 32768; return out; }
// How loud, and how muffled: clear in the same bus, fading to nothing at 60 m, dull through a closed body, weaker in rain
export const loud = (far, same, walls, rain) => same ? { gain: 1, cut: 7000 } : { gain: clamp(1 - far / REACH, 0, 1) ** 1.5 * (walls ? .7 : 1) * (rain ? .75 : 1), cut: walls ? 1300 : 5000 };

const MIC = `registerProcessor('mic',class extends AudioWorkletProcessor{a=0;n=0;s=0;i=0;b=new Float32Array(${FRAME});process(q){const x=q[0][0];if(x)for(const v of x){this.s+=v;this.n++;this.a+=${RATE}/sampleRate;if(this.a>=1){this.a--;this.b[this.i++]=this.s/this.n;this.s=this.n=0;if(this.i===${FRAME}){this.port.postMessage(this.b.slice());this.i=0}}}return true}})`;
const at = new THREE.Vector3(), side = new THREE.Vector3();
export class Voice {
  constructor(party, tell) { Object.assign(this, { party, tell, on: false, mic: null, held: false, seq: 0, state: { p: 0, i: 0 }, from: new Map(), quiet: false }); }
  async toggle() {
    if (this.on) { this.stop(); return; } this.on = true; this.ctx ??= new AudioContext(); this.ctx.resume(); this.party.link.hello.ear = true; this.party.link.send({ t: 'ear', yes: true });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); if (!this.on) return stream.getTracks().forEach(t => t.stop());
      const url = URL.createObjectURL(new Blob([MIC], { type: 'text/javascript' })); await this.ctx.audioWorklet.addModule(url).catch(e => { if (!this.loaded) throw e; }); this.loaded = true; URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(this.ctx, 'mic', { numberOfOutputs: 1 }), mute = this.ctx.createGain(); mute.gain.value = 0; this.ctx.createMediaStreamSource(stream).connect(node).connect(mute).connect(this.ctx.destination);
      this.mic = { stream, node }; stream.getTracks().forEach(t => { t.enabled = false; }); node.port.onmessage = e => { if (this.held) this.party.link.raw(encode(e.data, this.state, this.seq = this.seq + 1 & 255)); };
    } catch { if (this.on) this.tell('No microphone: you can listen, but not talk'); }
  }
  stop() { if (!this.on) return; this.on = this.held = false; this.mic?.stream.getTracks().forEach(t => t.stop()); this.mic?.node.disconnect(); this.mic = null; this.from.clear(); if (this.party.link) { this.party.link.hello.ear = false; this.party.link.send({ t: 'ear', yes: false }); } }
  talk(yes) { yes = !!yes && !!this.mic; if (yes === this.held) return; this.held = yes; this.mic?.stream.getTracks().forEach(t => { t.enabled = yes; }); }
  // A packet: one byte with the speaker's number, then the sound
  hear(data) {
    const b = new Uint8Array(data), id = b[0]; if (!this.on || this.quiet || b.length !== BYTES + 1 || this.party.muted.has(id)) return; let q = this.from.get(id); const t = this.ctx.currentTime;
    if (!q) { const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner?.() ?? this.ctx.createGain(); f.type = 'lowpass'; g.gain.value = 0; f.connect(g).connect(p).connect(this.ctx.destination); this.from.set(id, q = { f, g, p, next: 0, heard: 0, gain: 0 }); }
    q.heard = performance.now(); if (q.off || q.next > t + .7) return; // too far down the list, or falling behind
    const buf = this.ctx.createBuffer(1, FRAME, RATE), s = this.ctx.createBufferSource(); buf.copyToChannel(decode(b.subarray(1)), 0); s.buffer = buf; s.connect(q.f); q.next = Math.max(q.next, t + (q.next < t ? .15 : 0)); s.start(q.next); q.next += FRAME / RATE;
  }
  // Every picture: where each speaker is, seen from the camera
  update(camera, rain) {
    if (!this.on || !this.party.room) return; const P = this.party, you = P.room.you, t = this.ctx.currentTime, home = id => { const p = P.room.players.find(q => q.id === id); return p?.ride?.bus ?? (P.peers.get(id)?.buf.at(-1)?.flags & FLAG.out ? 0 : id); }, mine = P.aboard || (P.walking ? 0 : you);
    const all = [...this.from].map(([id, q]) => { const bus = home(id), f = P.figures.get(id)?.root, c = P.list.find(c => c.id === (bus || id)); if (f?.parent) f.getWorldPosition(at); else if (c) at.set(c.x, c.y + 1.5, c.z); else return { q, gain: 0 }; const far = at.distanceTo(camera.position), same = !!bus && bus === mine, o = loud(far, same, !!bus || !!mine, rain); side.setFromMatrixColumn(camera.matrixWorld, 0); return { q, ...o, pan: far > .3 ? clamp(at.sub(camera.position).dot(side) / far, -1, 1) * (same ? .5 : .8) : 0 }; }).sort((a, b) => b.gain - a.gain);
    all.forEach(({ q, gain, cut, pan }, i) => { q.off = i >= MOST; q.gain = q.off ? 0 : gain; q.g.gain.setTargetAtTime(q.gain, t, .08); if (cut) q.f.frequency.setTargetAtTime(cut, t, .1); q.p.pan?.setTargetAtTime(pan ?? 0, t, .08); });
  }
  get talking() { const now = performance.now(); return [...this.from].filter(([, q]) => now - q.heard < 300 && q.gain > .02).map(([id]) => id); }
}
