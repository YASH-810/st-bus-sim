// Friends' rooms in the game: the menu panel, the other buses and their name boards.
import * as THREE from 'three';
import { ABC, CODE } from '../server/rules.js';
import { FLAG, Link, Peer, clock, pack } from './room.js';
import { MID, NOSE } from './traffic.js';
import { SPEC } from './bus.js';
import { texture } from './world.js';

const $ = id => document.getElementById(id), WHY = { none: 'There is no room with this code. Check it with your friend.', full: 'This room is full. 8 players is the most.', removed: 'The room leader removed you from this room.', lost: 'The connection was lost. Join again to come back.', moved: 'You opened this room in another tab.', bad: 'The room did not accept this player. Reload the page and try again.' };
const store = (box, k, v) => { try { return v === undefined ? box().getItem(k) : box().setItem(k, v); } catch { return null; } }; // storage may be blocked

export class Party {
  // on: { start(route, sky, fresh), sky(sky), tell(text) }
  constructor(scene, on) {
    Object.assign(this, { scene, on, link: null, room: null, peers: new Map(), rigs: [], run: -1, sent: 0, list: [] });
    this.key = store(() => sessionStorage, 'room-key') ?? crypto.randomUUID(); store(() => sessionStorage, 'room-key', this.key);
    $('nick').value = store(() => localStorage, 'nick') ?? ''; const code = new URLSearchParams(location.search).get('room')?.toUpperCase(); if (CODE.test(code)) { $('code').value = code; this.note(`You are invited to room ${code}. Write your name and press Join.`); }
    $('make').onclick = () => this.join([...crypto.getRandomValues(new Uint8Array(6))].map(n => ABC[n % ABC.length]).join(''), true);
    $('enter').onsubmit = e => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (CODE.test(c)) this.join(c, false); else this.note('A room code has 6 letters.'); };
    $('leave').onclick = () => this.link.end('left'); $('share').onclick = () => this.share();
  }
  get live() { return !!this.room; }
  get lead() { return this.room?.leader === this.room?.you; }
  get slot() { return Math.max(0, this.room.players.findIndex(p => p.id === this.room.you)); }
  note(t) { $('roomnote').textContent = t; }
  join(code, make) {
    const name = $('nick').value.trim(); if (!name) { this.note('Write your name first, so friends know your bus.'); return $('nick').focus(); } store(() => localStorage, 'nick', name);
    this.note('Connecting…'); $('make').disabled = $('join').disabled = true; this.run = -1;
    this.link = new Link(location.origin.replace(/^http/, 'ws'), code, { name, key: this.key, make }, { room: m => this.update(m), at: m => this.hear(m), lost: () => { this.note('Connection lost. Trying again…'); this.on.tell('Connection lost. Trying again…'); }, end: why => this.end(why) });
  }
  update(m) {
    const before = this.room, names = new Map(before?.players.map(p => [p.id, p.name])); this.room = m; if (before) for (const p of m.players) if (!names.has(p.id)) this.on.tell(`${p.name} joined`); for (const [id, name] of names) if (!m.players.some(p => p.id === id)) { this.on.tell(`${name} left`); this.forget(id); }
    if (before && before.leader !== m.leader && this.lead) this.on.tell('You are the room leader now');
    if (!before) history.replaceState(null, '', `?room=${this.link.code}`); this.panel(); this.on.sky(m.sky);
    if (m.route && m.run !== this.run) { this.run = m.run; for (const id of [...this.peers.keys()]) this.forget(id); this.on.start(m.route); }
  }
  hear({ id, p }) { if (p[13] !== this.run || !this.map) { (this.early ??= new Map()).set(id, p); return; } let q = this.peers.get(id); if (!q) this.peers.set(id, q = Object.assign(new Peer(this.map), { apart: false, still: 0 })); q.push(p); }
  // A new drive begins: friends are placed on this road
  begin(map) { this.map = map; for (const id of [...this.peers.keys()]) this.forget(id); const early = this.early; this.early = null; for (const [id, p] of early ?? []) this.hear({ id, p }); }
  // Where the others are, to start near them when they are already on the way
  ahead() { const at = [...this.peers.entries()].sort((a, b) => (b[0] === this.room.leader) - (a[0] === this.room.leader))[0]; return at ? at[1].buf.at(-1).s : 0; }
  forget(id) { const q = this.peers.get(id); this.peers.delete(id); if (q?.tag) { this.scene.remove(q.tag); q.tag.material.map.dispose(); q.tag.material.dispose(); } }
  end(why) {
    for (const id of [...this.peers.keys()]) this.forget(id); for (const r of this.rigs) r.root.visible = false; if (why !== 'left' && this.room) this.on.tell(WHY[why] ?? 'You left the room'); this.room = null; this.list = []; this.early = null; this.run = -1; history.replaceState(null, '', location.pathname);
    $('make').disabled = $('join').disabled = false; this.note(why === 'left' ? '' : WHY[why] ?? 'The room could not be opened. Try again.'); this.panel(); this.on.end();
  }
  async share() {
    const url = `${location.origin}/?room=${this.link.code}`, text = `घाट ड्युटी: माझ्यासोबत बस चालव! Room ${this.link.code}`;
    try { if (navigator.share && matchMedia('(pointer:coarse)').matches) return await navigator.share({ text, url }); await navigator.clipboard.writeText(`${text} ${url}`); this.note('Link copied. Paste it in WhatsApp.'); } catch (e) { if (e.name !== 'AbortError') this.note(url); }
  }
  panel() {
    const r = this.room; $('lobby').hidden = !!r; $('room').hidden = !r; if (!r) return; $('roomcode').textContent = this.link.code;
    $('players').replaceChildren(...r.players.map(p => { const li = document.createElement('li'), b = document.createElement('b'), tag = [p.id === r.you && 'you', p.id === r.leader && 'leader', p.lost && 'connection lost'].filter(Boolean).join(', '); b.textContent = p.name; li.append(b, tag && ` ${tag}`); if (this.lead && p.id !== r.you) { const k = document.createElement('button'); k.type = 'button'; k.textContent = 'Remove'; k.setAttribute('aria-label', `Remove ${p.name}`); k.onclick = () => this.link.send({ t: 'kick', id: p.id }); li.append(k); } return li; }));
    this.note(this.lead ? r.route ? 'Choose another road below to start everyone again.' : 'Share the link, then choose a road below. It starts for everyone.' : r.route ? '' : 'Waiting for the room leader to choose a road.');
  }
  // Ten times a second while moving, once a second while standing
  tell(bus, ctl, { brake, horn, aboard, away }, force = false) {
    if (!this.room || this.room.run !== this.run || !this.map) return; const now = clock(), flags = (ctl.door && FLAG.door) | (ctl.lights === 1 && FLAG.low) | (ctl.lights === 2 && FLAG.high) | (ctl.signal > 0 && FLAG.left) | (ctl.signal < 0 && FLAG.right) | (brake > .03 && FLAG.brake) | (horn && FLAG.horn) | (away && FLAG.away) | (bus.gear < 0 && FLAG.back), moved = Math.abs(bus.v) > .02 || flags !== this.flags;
    if (!force && now - this.sent < (moved ? 98 : 1000)) return; this.sent = now; this.flags = flags; this.link.send({ t: 'at', p: pack({ t: now, x: bus.x, y: bus.y, z: bus.z, heading: bus.heading, v: bus.v, steer: bus.steer, pitch: bus.pitch, roll: bus.roll, s: bus.s, side: bus.side, flags, aboard, run: this.run }) });
  }
  // Friends as vehicles for traffic.js: { s, side, x, z ... } with the middle of the bus as the origin
  sync(dt, bus, model, camera, max, clockNow) {
    const now = clock(); this.list = []; if (!this.room) return;
    for (const [id, q] of this.peers) {
      const o = q.at(now, dt); if (!o) continue; const sn = Math.sin(o.heading), cs = Math.cos(o.heading), far = Math.hypot(o.x - bus.x, o.z - bus.z), away = !!(o.flags & FLAG.away) || q.silent(now) > 5000; q.still = Math.abs(o.v) < .1 ? q.still + dt : 0;
      // Nobody can block the road: away, parked for long, or standing in each other at the start, buses pass through
      if (away || q.still > 30) q.apart = false; else if (far > NOSE + SPEC.rear + 1.5) q.apart = true;
      this.list.push({ id, q, o, far, away, kind: 'bus', len: NOSE + SPEC.rear, wide: SPEC.width, dir: 1, color: 0, pull: 1, v: o.v, s: o.s + MID, side: o.side, x: o.x + sn * MID, y: o.y + Math.sin(o.pitch) * MID, z: o.z + cs * MID, heading: o.heading, pitch: o.pitch, solid: q.apart, toot: !!(o.flags & FLAG.horn) && !q.horn }); q.horn = !!(o.flags & FLAG.horn);
      const name = (this.room.players.find(p => p.id === id)?.name ?? '') + (away ? ' (away)' : ''); if (q.name !== name) { q.name = name; this.tag(q, name); }
      q.tag.visible = far < 700 && far > 4; q.tag.position.set(o.x + sn * MID, o.y + 4.1, o.z + cs * MID);
    }
    this.list.sort((a, b) => a.far - b.far); let n = 0; for (const c of this.list) if (n < max && c.far < 160) { const r = this.rigs[n] ??= model.friend(); if (!r.root.parent) this.scene.add(r.root); r.root.visible = c.near = true; r.sync(c.o, c.o.flags, dt, clockNow); n++; } for (; n < this.rigs.length; n++) this.rigs[n].root.visible = false;
  }
  tag(q, text) {
    if (q.tag) { this.scene.remove(q.tag); q.tag.material.map.dispose(); q.tag.material.dispose(); }
    const map = texture(512, 96, (c, w, h) => { c.font = '700 52px system-ui,"Nirmala UI",sans-serif'; const L = Math.min(w, c.measureText(text).width + 48); c.fillStyle = '#14201fd0'; c.fillRect((w - L) / 2, 6, L, h - 12); c.fillStyle = '#ffc93c'; c.fillRect((w - L) / 2, h - 12, L, 6); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2, w - 40); }, false);
    q.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, fog: false, toneMapped: false, depthWrite: false })); q.tag.scale.set(.24, .045, 1); this.scene.add(q.tag);
  }
}
