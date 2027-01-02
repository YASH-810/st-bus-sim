// Friends' rooms in the game: the menu panel, the other buses and people, and their name boards.
import * as THREE from 'three';
import { ABC, CODE } from '../server/rules.js';
import { FLAG, Link, POSE, Peer, clock, pack } from './room.js';
import { Figure, lookFor } from './person.js';
import { SIT } from './model.js';
import { SEATS, WHEEL } from './seats.js';
import { floorAt } from './walk.js';
import { MID, NOSE } from './traffic.js';
import { Convoy, Shared, blocking, passable } from './shared.js';
import { SPEC } from './bus.js';
import { Ride } from './ride.js';
import { texture } from './world.js';

const $ = id => document.getElementById(id), WHY = { none: 'There is no room with this code. Check it with your friend.', full: 'This room is full. 8 players is the most.', removed: 'The room leader removed you from this room.', lost: 'The connection was lost. Join again to come back.', moved: 'You opened this room in another tab.', bad: 'The room did not accept this player. Reload the page and try again.' };
const store = (box, k, v) => { try { return v === undefined ? box().getItem(k) : box().setItem(k, v); } catch { return null; } }; // storage may be blocked

export class Party {
  // on: { start(route), sky(sky), tell(text), ride(mine, before), give() the duty as numbers, wheel() it is my bus now, say(from, what, numbers), end() }
  constructor(scene, on) {
    Object.assign(this, { scene, on, link: null, room: null, peers: new Map(), rigs: [], run: -1, sent: 0, list: [], drawn: [], souls: new Map(), figures: new Map(), aboard: 0, host: null, hosts: new Map(), shared: new Shared(clock()), blocked: 0, convoy: null, pair: null, wish: false, muted: new Set(), walking: false, look: null });
    this.key = store(() => sessionStorage, 'room-key') ?? crypto.randomUUID(); store(() => sessionStorage, 'room-key', this.key);
    $('nick').value = store(() => localStorage, 'nick') ?? ''; const code = new URLSearchParams(location.search).get('room')?.toUpperCase(); if (CODE.test(code)) { $('code').value = code; this.note(`You are invited to room ${code}. Write your name and press Join.`); }
    $('make').onclick = () => this.join([...crypto.getRandomValues(new Uint8Array(6))].map(n => ABC[n % ABC.length]).join(''), true);
    $('enter').onsubmit = e => { e.preventDefault(); const c = $('code').value.trim().toUpperCase(); if (CODE.test(c)) this.join(c, false); else this.note('A room code has 6 letters.'); };
    $('riders').onclick = () => this.link.send({ t: 'open', yes: this.me.shut }); $('convoy').onclick = () => { this.wish = !this.wish; this.panel(); }; $('leave').onclick = () => this.link.end('left'); $('share').onclick = () => this.share();
  }
  get live() { return !!this.room; }
  get lead() { return this.room?.leader === this.room?.you; }
  get me() { return this.room?.players.find(p => p.id === this.room.you); }
  get ride() { return this.me?.ride ?? null; }
  get crew() { return this.room?.players.find(p => p.ride?.bus === this.room.you && p.ride.seat === 0 && !p.lost); } // my conductor
  riders(bus) { return this.room?.players.filter(p => p.ride?.bus === bus) ?? []; }
  taken(bus) { return this.riders(bus).map(p => p.ride.seat).filter(i => i >= 0).sort((a, b) => a - b); }
  // Everyone driving now, me first
  drivers(bus) { return [...this.aboard ? [] : [{ id: this.room.you, s: bus.s + MID, v: bus.v }], ...this.list.filter(c => !c.rides && (!c.away || c.s > this.map.length - 60)).map(c => ({ id: c.id, s: c.s, v: c.v }))]; }
  name(id) { return this.room?.players.find(p => p.id === id)?.name ?? 'your friend'; }
  // Convoy: who is still loading or boarding at the first stand
  waiting() { return this.room.players.find(p => { if (p.id === this.room.you || p.lost || p.ride) return false; const o = this.peers.get(p.id)?.buf.at(-1); return !o || !(o.flags & (FLAG.away | FLAG.out)) && o.s < 200 && (o.flags & FLAG.door || !o.aboard); })?.name ?? ''; }
  // The same traffic for everyone: moves it here, or follows the player whose game moves it
  road(dt, traffic, bus, door, how) {
    const now = clock(), you = this.room.you, solid = this.list.filter(c => c.solid); this.blocked = blocking(this.blocked, dt, { s: bus.s + MID, v: bus.v, door }, solid);
    const feet = this.room.players.flatMap(p => { const q = p.id !== you && this.souls.get(p.id)?.buf.at(-1); return q && !q.s && this.peers.get(p.id)?.buf.at(-1)?.flags & FLAG.out ? [q] : []; });
    const mates = solid.map(({ s, side, len, wide, v, o }) => ({ s, side, len, wide, v, dir: 1, bus: true, horn: !!(o.flags & FLAG.horn), merging: !!(o.flags & FLAG.right) || this.map.yard(o.s) > 0 && v > .5 }));
    const alive = this.room.players.filter(p => { const q = this.peers.get(p.id); return p.id === you || !p.lost && q && !(q.buf.at(-1).flags & FLAG.away) && q.silent(now) < 2500; }).map(p => p.id);
    const c = this.shared.step(traffic, bus, { ...how, mates, walkers: feet, gone: !!this.aboard || passable(this.blocked), eye: this.host ?? bus }, you, alive, now); if (c && this.peers.size) this.link.send({ t: 'cars', run: this.run, c });
    if (this.convoy) this.pair = this.convoy.step(dt, this.drivers(bus), this.aboard || you, this.map.length - 60);
  }
  dress(look) { this.look = look; if (this.link) { this.link.hello.look = look; this.link.send({ t: 'look', look }); } }
  ask(bus, seat) { this.link.send({ t: 'ride', bus, seat }); }
  say(k, ...v) { this.link?.send({ t: 'say', k, v }); }
  out() { if (this.aboard) { this.aboard = 0; this.host = null; if (this.ride) this.ask(0, -1); } }
  get slot() { return Math.max(0, this.room.players.findIndex(p => p.id === this.room.you)); }
  note(t) { $('roomnote').textContent = t; }
  join(code, make, open = false) {
    const name = $('nick').value.trim(); if (!name) { this.note('Write your name first, so friends know your bus.'); return $('nick').focus(); } store(() => localStorage, 'nick', name);
    this.note('Connecting…'); $('make').disabled = $('join').disabled = true; this.run = -1;
    this.link = new Link(location.origin.replace(/^http/, 'ws'), code, { name, key: this.key, make, open, look: this.look }, { room: m => this.update(m), at: m => this.hear(m), me: m => this.meet(m), say: m => this.on.say(m.from, m.k, m.v), chat: m => this.on.chat(m), voice: b => this.on.voice(b), noted: m => this.on.tell(`Thank you. ${this.name(m.id)} is reported and muted`), cars: m => { if (this.room && m.run === this.run) this.shared.hear(m.id, m.c, this.room.players.map(p => p.id), clock()); }, deny: m => this.on.tell({ shut: 'This driver is not taking riders', seat: 'Someone has that seat', crew: 'This bus already has a conductor' }[m.why] ?? 'You cannot get in this bus now'), lost: () => { this.note('Connection lost. Trying again…'); this.on.tell('Connection lost. Trying again…'); }, end: why => this.end(why) });
  }
  update(m) {
    const before = this.room, names = new Map(before?.players.map(p => [p.id, p.name])); this.room = m; if (before) for (const p of m.players) if (!names.has(p.id)) this.on.tell(`${p.name} joined`); for (const [id, name] of names) if (!m.players.some(p => p.id === id)) { this.on.tell(`${name} left`); this.forget(id); }
    const fresh = m.route && m.run !== this.run, mine = this.ride, was = before?.players.find(p => p.id === m.you)?.ride ?? null; if (fresh && mine) this.ask(0, -1); // a new drive begins in one's own bus
    if (!fresh && was && !mine && m.players.find(p => p.id === was.bus)?.ride?.bus === m.you) this.on.wheel(); // the driver gave me the bus
    else if (!fresh && mine && mine.bus !== this.aboard) this.aboard = mine.bus; if (!fresh && (mine || this.aboard) && JSON.stringify(mine) !== JSON.stringify(was)) this.on.ride(mine, was);
    if (before && before.leader !== m.leader && this.lead) this.on.tell('You are the room leader now');
    if (!before) outer.history.replaceState(null, '', `?room=${this.link.code}`); this.panel(); this.on.sky(m.sky);
    if (fresh) { this.run = m.run; this.aboard = 0; this.host = null; for (const id of [...this.peers.keys()]) this.forget(id); this.on.start(m.route); }
  }
  hear({ id, p }) { if (p[13] !== this.run || !this.map) { (this.early ??= new Map()).set(id, p); return; } let q = this.peers.get(id); if (!q) this.peers.set(id, q = Object.assign(new Peer(this.map), { apart: false, still: 0 })); q.push(p); }
  meet({ id, p }) { if (p[13] !== this.run) return; let q = this.souls.get(id); if (!q) this.souls.set(id, q = new Peer(null)); q.push(p); }
  // A new drive begins: friends are placed on this road
  begin(map) { this.map = map; this.shared = new Shared(clock()); this.blocked = 0; this.pair = null; this.convoy = this.room.route.convoy ? new Convoy() : null; for (const id of [...this.peers.keys()]) this.forget(id); const early = this.early; this.early = null; for (const [id, p] of early ?? []) this.hear({ id, p }); }
  // Where the others are, to start near them when they are already on the way
  ahead() { const at = [...this.peers.entries()].sort((a, b) => (b[0] === this.room.leader) - (a[0] === this.room.leader))[0]; return at ? at[1].buf.at(-1).s : 0; }
  mute(id, yes = !this.muted.has(id)) { this.muted[yes ? 'add' : 'delete'](id); this.panel(); }
  forget(id) { const q = this.peers.get(id); this.peers.delete(id); this.souls.delete(id); this.figures.get(id)?.dispose(); this.figures.delete(id); if (q?.tag) { this.scene.remove(q.tag); q.tag.material.map.dispose(); q.tag.material.dispose(); } }
  end(why) {
    for (const id of [...this.peers.keys()]) this.forget(id); for (const r of this.rigs) r.root.visible = false; if (why !== 'left' && this.room) this.on.tell(WHY[why] ?? 'You left the room'); this.room = null; this.convoy = this.pair = null; this.list = []; this.drawn = []; this.aboard = 0; this.host = null; this.early = null; this.muted.clear(); this.run = -1; outer.history.replaceState(null, '', location.pathname);
    $('make').disabled = $('join').disabled = false; this.note(why === 'left' ? '' : WHY[why] ?? 'The room could not be opened. Try again.'); this.panel(); this.on.end();
  }
  async share() {
    const url = `${location.origin}/?room=${this.link.code}`, text = `घाट ड्युटी: माझ्यासोबत बस चालव! Room ${this.link.code}`;
    try { if (navigator.share && matchMedia('(pointer:coarse)').matches) return await navigator.share({ text, url }); await navigator.clipboard.writeText(`${text} ${url}`); this.note('Link copied. Paste it in WhatsApp.'); } catch (e) { if (e.name !== 'AbortError') this.note(url); }
  }
  panel() {
    const r = this.room; $('lobby').hidden = !!r; $('room').hidden = !r; if (!r) return; $('voice').hidden = r.open; $('roomcode').textContent = this.link.code;
    $('players').replaceChildren(...r.players.map(p => { const li = document.createElement('li'), b = document.createElement('b'), tag = [p.id === r.you && 'you', p.id === r.leader && 'leader', p.ride && `${p.ride.seat ? 'riding with' : 'conductor for'} ${r.players.find(q => q.id === p.ride.bus)?.name}`, p.lost && 'connection lost'].filter(Boolean).join(', '); b.textContent = p.name; li.append(b, tag && ` ${tag}`); const key = (text, t) => { const k = document.createElement('button'); k.type = 'button'; k.textContent = text; k.setAttribute('aria-label', `${text}: ${p.name}`); k.onclick = () => { if (t === 'swap') this.say('wheel', ...this.on.give()); this.link.send({ t, id: p.id }); }; li.append(k); }; if (p.ride?.bus === r.you) { key('Give the wheel', 'swap'); key('Put down', 'off'); } if (p.id !== r.you) { const act = (text, f) => { const k = document.createElement('button'); k.type = 'button'; k.textContent = text; k.setAttribute('aria-label', `${text}: ${p.name}`); k.onclick = () => f(k); li.append(k); }; act(this.muted.has(p.id) ? 'Unmute' : 'Mute', () => this.mute(p.id)); act('Report', k => { if (k.textContent === 'Report') return void (k.textContent = 'Report for bad behaviour?'); this.link.send({ t: 'report', id: p.id }); this.mute(p.id, true); }); } if (this.lead && p.id !== r.you) key('Remove', 'kick'); return li; })); $('riders').textContent = this.me.shut ? 'Riders: nobody' : 'Riders: anyone'; $('riders').setAttribute('aria-pressed', !this.me.shut); $('convoy').hidden = !this.lead; $('convoy').textContent = `Convoy: ${this.wish ? 'on' : 'off'}`; $('convoy').setAttribute('aria-pressed', this.wish);
    this.note(this.lead ? r.route ? 'Choose another road below to start everyone again.' : 'Share the link, then choose a road below. It starts for everyone.' : r.route ? r.route.convoy ? 'Convoy: leave together, keep a safe distance, arrive together.' : '' : 'Waiting for the room leader to choose a road.');
  }
  // Ten times a second while moving, once a second while standing
  tell(bus, ctl, { brake, horn, aboard, away, out }, force = false) {
    if (!this.room || this.room.run !== this.run || !this.map) return; const now = clock(), flags = (ctl.door && FLAG.door) | (ctl.lights === 1 && FLAG.low) | (ctl.lights === 2 && FLAG.high) | (ctl.signal > 0 && FLAG.left) | (ctl.signal < 0 && FLAG.right) | (brake > .03 && FLAG.brake) | (horn && FLAG.horn) | (away && FLAG.away) | (bus.gear < 0 && FLAG.back) | (out && FLAG.out), moved = Math.abs(bus.v) > .02 || flags !== this.flags;
    if (!force && now - this.sent < (moved ? 98 : 1000)) return; this.sent = now; this.flags = flags; this.link.send({ t: 'at', p: pack({ t: now, x: bus.x, y: bus.y, z: bus.z, heading: bus.heading, v: bus.v, steer: bus.steer, pitch: bus.pitch, roll: bus.roll, s: bus.s, side: bus.side, flags, aboard, run: this.run }) });
  }
  // The player on foot: inside a bus the place is measured from the bus, so nobody shakes or slides in a bend
  tellMe(foot, pose) {
    if (!this.room || this.room.run !== this.run || !foot) { this.wasOn = null; return; } const now = clock(), where = foot.inside ? this.aboard || this.room.you : 0, key = [where, foot.seat, pose].join(), moved = Math.abs(foot.v) > .05 || key !== this.wasOn || Math.abs(foot.heading - this.turned) > .05;
    if (now - (this.sentMe ?? 0) < (moved ? 98 : 1000)) return; this.sentMe = now; this.wasOn = key; this.turned = foot.heading; this.link.send({ t: 'me', p: pack({ t: now, x: foot.x, y: foot.inside ? 0 : foot.y, z: foot.z, heading: foot.heading, v: foot.v, steer: 0, pitch: 0, roll: 0, s: where, side: foot.seat, flags: POSE.indexOf(pose), aboard: 0, run: this.run }) });
  }
  // Friends as vehicles for traffic.js: { s, side, x, z ... } with the middle of the bus as the origin.
  // `eye` is the bus being looked at; when riding, the big model is the friend's bus and my own is put away.
  sync(dt, bus, model, max, clockNow, road) {
    const now = clock(), was = this.list.filter(c => c.solid).map(c => ({ id: c.id, s: c.s })); this.list = []; this.drawn = []; this.hosts.clear(); if (!this.room) return; const you = this.room.you, eye = this.host ?? bus;
    for (const [id, q] of this.peers) {
      const o = q.at(now, dt); if (!o) continue; const sn = Math.sin(o.heading), cs = Math.cos(o.heading), far = Math.hypot(o.x - eye.x, o.z - eye.z), gap = Math.hypot(o.x - bus.x, o.z - bus.z), away = !!(o.flags & FLAG.away) || q.silent(now) > 5000; q.still = blocking(q.still, dt, { s: o.s + MID, v: o.v, door: o.flags & FLAG.door }, [...was, ...this.aboard || passable(this.blocked) ? [] : [{ s: bus.s + MID }]]); o.taken = this.taken(id);
      // Nobody can block the road: away, parked for long, or put away while the driver rides with a friend, or standing in each other at the start, buses pass through
      const rides = this.room.players.find(p => p.id === id)?.ride; if (away || rides || passable(q.still)) q.apart = false; else if (gap > NOSE + SPEC.rear + 1.5) q.apart = true;
      const c = { id, q, o, far, gap, away, rides: !!rides, kind: 'bus', len: NOSE + SPEC.rear, wide: SPEC.width, dir: 1, color: 0, pull: 1, v: o.v, s: o.s + MID, side: o.side, x: o.x + sn * MID, y: o.y + Math.sin(o.pitch) * MID, z: o.z + cs * MID, heading: o.heading, pitch: o.pitch, solid: q.apart, toot: !!(o.flags & FLAG.horn) && !q.horn }; this.list.push(c); q.horn = !!(o.flags & FLAG.horn);
      const name = (this.room.players.find(p => p.id === id)?.name ?? '') + (away ? ' (away)' : ''); if (q.name !== name) { q.name = name; this.tag(q, name); } q.tag.visible = far < 700 && far > 4 && id !== this.aboard && !rides; q.tag.position.set(c.x, o.y + 4.1, c.z);
      if (id === this.aboard) { // what the big model and the screen need to know about this bus
        const h = this.host ??= { accel: 0, v: o.v, air: 8, temp: 60, shift: 0, fade: 1, auto: true, hit: false, scrape: 0 }, kmh = Math.abs(o.v) * 3.6, gear = o.flags & FLAG.back ? -1 : 1 + [9, 17, 28, 43, 58].filter(k => kmh > k).length; h.accel += ((o.v - h.v) / dt - h.accel) * Math.min(1, dt * 5); h.shift = h.gear === gear ? Math.max(0, h.shift - dt) : .4;
        Object.assign(h, o, { id, name, away, gear, rpm: Math.max(600, kmh / [0, 13, 22, 36, 56, 74, 90][Math.abs(gear)] * 2300), parked: Math.abs(o.v) < .02, exhaust: false, grade: Math.tan(o.pitch), idx: this.map.find(o.s), steer: o.steer });
      } else if (!rides) this.drawn.push(c); // the empty bus of someone who rides with a friend is put away until they get down
    }
    if (this.aboard && !this.peers.has(this.aboard)) this.host = null;
    this.hosts.set(this.host ? this.aboard : you, model.body); this.list.sort((a, b) => a.far - b.far); this.drawn.sort((a, b) => a.far - b.far); let n = 0;
    for (const c of this.drawn) if (n < max && c.far < 160) { const r = this.rigs[n] ??= model.friend(); if (!r.root.parent) this.scene.add(r.root); r.root.visible = c.near = true; r.dress(this.room.players.find(p => p.id === c.id)?.look); if (c.q.ride?.road !== road) c.q.ride = new Ride(road); c.q.ride.step(dt, c.o); r.sync(c.o, c.o.flags ?? 0, dt, clockNow, c.q.ride); this.hosts.set(c.id, r.body); n++; } for (; n < this.rigs.length; n++) this.rigs[n].root.visible = false;
    for (const p of this.room.players) if (p.id !== you) this.person(p.id, now, dt, eye);
  }
  // One friend: at the wheel, somewhere in a bus, or on the road
  person(id, now, dt, eye) {
    const drive = this.peers.get(id), last = drive?.buf.at(-1), q = this.souls.get(id); let f = this.figures.get(id); if (!last || q && !q.buf.length) return; if (!f) this.figures.set(id, f = new Figure(lookFor(id)));
    const out = last.flags & FLAG.out, o = out ? q?.at(now, dt) : null, where = o ? o.s : id, home = where ? this.hosts.get(where) : this.scene; f.root.visible = !!home && (!out || !!o) && !(o && !where && Math.hypot(o.x - eye.x, o.z - eye.z) > 220); if (!f.root.visible) return; if (f.root.parent !== home) home.add(f.root);
    if (!o) return place(f, WHEEL[0], SIT + .1, WHEEL[1] - .1, 0, dt, 'drive', { steer: last.steer }); const pose = POSE[o.flags] ?? 'stand', seat = SEATS[o.side];
    if (where && pose === 'sit' && seat) place(f, seat[0], SIT, seat[1] - .04, 0, dt, 'sit'); else place(f, o.x, where ? floorAt(o.x) : o.y, o.z, o.heading, dt, pose, { v: o.v });
  }
  tag(q, text) {
    if (q.tag) { this.scene.remove(q.tag); q.tag.material.map.dispose(); q.tag.material.dispose(); }
    const map = texture(512, 96, (c, w, h) => { c.font = '700 52px system-ui,"Nirmala UI",sans-serif'; const L = Math.min(w, c.measureText(text).width + 48); c.fillStyle = '#14201fd0'; c.fillRect((w - L) / 2, 6, L, h - 12); c.fillStyle = '#ffc93c'; c.fillRect((w - L) / 2, h - 12, L, 6); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2, w - 40); }, false);
    q.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, fog: false, toneMapped: false, depthWrite: false })); q.tag.scale.set(.24, .045, 1); this.scene.add(q.tag);
  }
}
export function place(f, x, y, z, heading, dt, pose, how) { f.root.position.set(x, y, z); f.root.rotation.y = heading; f.step(dt, pose, how); }
