// Friends' rooms. Each room is one Durable Object: it knows who is in, who leads and which road, and passes positions on.
// Messages are JSON. In: hi, at (bus), me (person), cars (traffic), ride, swap (the wheel), open, off, say, chat, ear (voice on or off), report, go, sky, kick. Out: room, at, me, cars, say, chat, noted, deny, no.
// Binary messages are voice: 60 ms of sound, passed on to those within earshot and never stored.
import { DurableObject } from 'cloudflare:workers';
import { api } from './hub.js';
import { CODE, MAX, PACKET, PHRASES, SAY, cleanCars, cleanLook, cleanName, cleanRide, cleanRoute, cleanSky, cleanState, cleanText } from './rules.js';

export { Hub } from './hub.js';
const KEEP = 60e3, SILENT = 150e3, RATE = 40, EAR = 75, OUT = 512; // ms a lost player's place is kept, ms before a silent line is cut, messages a second, metres a voice is passed on, the flag for a driver out of the seat

export default {
  fetch(req, env) {
    const url = new URL(req.url), code = url.pathname.slice(6), from = req.headers.get('Origin');
    if (url.pathname.startsWith('/api/')) return api(req, env, url);
    if (!url.pathname.startsWith('/room/') || !CODE.test(code)) return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (from && new URL(from).host !== req.headers.get('Host')) return new Response('Wrong site', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.last = new Map(); this.rate = new Map(); this.lines = []; this.spoke = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get('room') ?? null; });
  }
  fetch(req) {
    this.code = new URL(req.url).pathname.slice(6);
    const [client, server] = Object.values(new WebSocketPair());
    if (this.ctx.getWebSockets().length >= MAX * 3) return new Response('Busy', { status: 503 });
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ id: 0, at: Date.now() }); this.wake(); return new Response(null, { status: 101, webSocket: client });
  }
  sock(id) { return this.ctx.getWebSockets().find(w => w.deserializeAttachment()?.id === id); }
  send(ws, m) { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch { /* closing */ } }
  refuse(ws, why) { this.send(ws, { t: 'no', why }); ws.serializeAttachment({ id: 0, at: 0 }); ws.close(4000, why); }
  // Where someone is heard: in a bus, or on foot
  spot(id) { const get = k => { const s = this.last.get(k); return s && JSON.parse(s).p; }, bus = this.room.players.find(p => p.id === id)?.ride?.bus, at = get('at' + (bus || id)); if (!bus && at && at[11] & OUT) { const me = get('me' + id); if (me && !me[9]) return me; } return at; }
  voice(ws, data) {
    const { id } = ws.deserializeAttachment(), sec = Math.floor(Date.now() / 1000), r = this.spoke.get(ws); if (!id || !this.room || this.room.open || data.byteLength !== PACKET) return; if (r?.sec === sec) { if (++r.n > 20) return; } else this.spoke.set(ws, { sec, n: 1 });
    const at = this.spot(id), out = new Uint8Array(PACKET + 1); out[0] = id & 255; out.set(new Uint8Array(data), 1); if (!at) return;
    for (const o of this.ctx.getWebSockets()) { const a = o.deserializeAttachment(); if (o === ws || !a.id || !a.ear) continue; const to = this.spot(a.id); if (to && to[13] === at[13] && Math.hypot(to[1] - at[1], to[3] - at[3]) < EAR) try { o.send(out); } catch { /* closing */ } }
  }
  // Public rooms are in the list of the hub while anyone is in
  get hub() { return this.env.HUB.get(this.env.HUB.idFromName('hub')); }
  async list() { const r = this.room; if (!r?.open) return; try { await this.hub.room(r.code, r.players.filter(p => !p.left).length, r.route?.map ?? '', r.players.find(p => p.id === this.leader)?.name ?? ''); } catch { /* next time */ } }
  async wake() { if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + KEEP); }
  get leader() { return this.room.players.find(p => !p.left)?.id ?? 0; } // the one who has been here longest
  async save() {
    await this.ctx.storage.put('room', this.room); this.ctx.waitUntil(this.list()); const { route, sky, run, players, open } = this.room, m = { t: 'room', route, sky, run, open: !!open, leader: this.leader, players: players.map(({ id, name, left, ride, shut, look }) => ({ id, name, look, lost: !!left, ride: ride ?? null, shut: !!shut })) };
    for (const ws of this.ctx.getWebSockets()) { const { id } = ws.deserializeAttachment(); if (id) this.send(ws, { ...m, you: id }); }
  }
  async webSocketMessage(ws, text) {
    if (text instanceof ArrayBuffer) return this.voice(ws, text); if (typeof text !== 'string' || text.length > 2600) return;
    const { id } = ws.deserializeAttachment(), sec = Math.floor(Date.now() / 1000), r = this.rate.get(ws); if (r?.sec === sec) { if (++r.n > RATE) return; } else this.rate.set(ws, { sec, n: 1 });
    let m; try { m = JSON.parse(text); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'hi' && !id) return this.hello(ws, m);
    if (!id || !this.room) return;
    if (m.t === 'at' || m.t === 'me') { const p = cleanState(m.p); if (!p) return; const out = JSON.stringify({ t: m.t, id, p }); this.last.set(m.t + id, out); for (const o of this.ctx.getWebSockets()) if (o !== ws && o.deserializeAttachment().id) this.send(o, out); return; }
    if (m.t === 'cars') { const c = cleanCars(m.c); if (!c) return; const out = JSON.stringify({ t: 'cars', id, run: +m.run || 0, c }); for (const o of this.ctx.getWebSockets()) if (o !== ws && o.deserializeAttachment().id) this.send(o, out); return; }
    const me = this.room.players.find(p => p.id === id); if (!me) return;
    if (m.t === 'swap') { // the driver gives the bus to someone riding in it, and takes that person's place
      const to = this.room.players.find(p => p.id === m.id); if (!to || to.left || me.ride || to.ride?.bus !== id) return; me.ride = { bus: to.id, seat: to.ride.seat }; to.ride = null; for (const p of this.room.players) if (p !== me && p.ride?.bus === id) p.ride.bus = to.id; return this.save();
    }
    if (m.t === 'ride' && cleanRide(m.bus, m.seat)) { // one person to a place; the driver may close the bus to riders
      const host = this.room.players.find(p => p.id === m.bus), all = this.room.players; if (m.bus && (!host || host === me || host.ride || host.shut && me.ride?.bus !== m.bus)) return this.send(ws, { t: 'deny', why: host?.shut ? 'shut' : 'gone' });
      if (m.bus && m.seat >= 0 && all.some(p => p !== me && p.ride?.bus === m.bus && p.ride.seat === m.seat)) return this.send(ws, { t: 'deny', why: m.seat ? 'seat' : 'crew' });
      if (m.bus) for (const p of all) if (p.ride?.bus === id) p.ride = null; me.ride = m.bus ? { bus: m.bus, seat: m.seat } : null; return this.save();
    }
    if (m.t === 'look') { me.look = cleanLook(m.look); return this.save(); }
    if (m.t === 'open') { me.shut = !m.yes; return this.save(); }
    if (m.t === 'off') { const p = this.room.players.find(q => q.id === m.id && q.ride?.bus === id); if (p) { p.ride = null; return this.save(); } return; }
    if (m.t === 'say' && SAY.includes(m.k)) { // between a driver and the people in that bus
      const out = JSON.stringify({ t: 'say', from: id, k: m.k, v: Array.isArray(m.v) ? m.v.slice(0, 40).map(x => +x || 0) : [] }); for (const o of this.ctx.getWebSockets()) { const to = o.deserializeAttachment().id, q = to && this.room.players.find(p => p.id === to); if (q && q !== me && (me.ride ? me.ride.bus === to : q.ride?.bus === id)) this.send(o, out); } return;
    }
    if (m.t === 'ear') return ws.serializeAttachment({ ...ws.deserializeAttachment(), ear: !!m.yes });
    if (m.t === 'chat') { // in a public room only phrases
      const now = Date.now(), n = Number.isInteger(m.n) && PHRASES[m.n] ? m.n : undefined, text = n === undefined && !this.room.open ? cleanText(m.text) : ''; if (n === undefined && !text || now - (me.said ?? 0) < 700) return; me.said = now;
      const home = p => p.ride?.bus ?? p.id, out = { t: 'chat', id, bus: !!m.bus, n, text: text || undefined }; this.lines.push([now, me.name, text || PHRASES[n][1]]); if (this.lines.length > 20) this.lines.shift();
      for (const o of this.ctx.getWebSockets()) { const p = this.room.players.find(p => p.id === o.deserializeAttachment().id); if (p && (!m.bus || home(p) === home(me))) this.send(o, out); } return;
    }
    if (m.t === 'report') { // kept with the last lines for review. When most of a room reports someone, they are out at once
      const p = this.room.players.find(p => p.id === m.id); if (!p || p === me) return; const by = (p.by ??= []); if (by.includes(me.key)) return; by.push(me.key);
      await this.hub.report(this.room.code ?? this.code ?? '', { who: p.name, by: me.name, lines: [...this.lines] }); this.send(ws, { t: 'noted', id: p.id }); if (by.length < 2 || by.length * 2 < this.room.players.length - 1) return this.ctx.storage.put('room', this.room); this.room.out.push(p.key); this.drop(p.id); const o = this.sock(p.id); if (o) this.refuse(o, 'removed'); return this.save();
    }
    if (id !== this.leader) return; // the rest is for the room leader
    if (m.t === 'go') { const route = cleanRoute(m.route); if (route) { Object.assign(this.room, { route, run: this.room.run + 1 }); for (const p of this.room.players) p.ride = null; this.last.clear(); await this.save(); } }
    if (m.t === 'sky') { const sky = cleanSky(m.sky); if (sky) { this.room.sky = sky; await this.save(); } }
    if (m.t === 'kick' && m.id !== id) { const p = this.room.players.find(q => q.id === m.id); if (!p) return; this.room.out.push(p.key); this.drop(p.id); const o = this.sock(p.id); if (o) this.refuse(o, 'removed'); await this.save(); }
  }
  async hello(ws, m) {
    const name = cleanName(m.name), key = typeof m.key === 'string' && /^[\w-]{16,64}$/.test(m.key) ? m.key : null; if (!key) return this.refuse(ws, 'bad');
    if (m.make && this.room) { if (!this.room.players.some(p => p.key === key)) return this.refuse(ws, 'taken'); } else if (m.make) this.room = { route: null, sky: { time: 0, rain: false }, run: 0, next: 1, players: [], out: [], code: this.code, open: !!m.open && !!this.env.ADMIN_KEY }; // strangers meet only where somebody reads the reports
    if (!this.room) return this.refuse(ws, 'none'); if (this.room.out.includes(key)) return this.refuse(ws, 'removed');
    let p = this.room.players.find(q => q.key === key);
    if (p) { const old = this.sock(p.id); if (old && old !== ws) { old.serializeAttachment({ id: 0, at: 0 }); old.close(4001, 'moved'); } delete p.left; p.name = name; p.look = cleanLook(m.look); }
    else {
      // A place kept for someone who lost their connection is given up first when the room is full
      if (this.room.players.length >= MAX) { const lost = this.room.players.find(q => q.left); if (!lost) return this.refuse(ws, 'full'); this.drop(lost.id); }
      p = { id: this.room.next++, key, name, look: cleanLook(m.look) }; this.room.players.push(p);
    }
    ws.serializeAttachment({ id: p.id, at: Date.now(), ear: !!m.ear }); await this.save(); for (const [k, at] of this.last) if (+k.slice(2) !== p.id) this.send(ws, at);
  }
  drop(id) { this.room.players = this.room.players.filter(p => p.id !== id); for (const p of this.room.players) if (p.ride?.bus === id) p.ride = null; this.last.delete('at' + id); this.last.delete('me' + id); }
  async webSocketClose(ws, code) {
    const { id } = ws.deserializeAttachment() ?? {}; this.rate.delete(ws); this.spoke.delete(ws); try { ws.close(); } catch { /* already closed */ } const p = id && this.room?.players.find(q => q.id === id); if (!p) return;
    ws.serializeAttachment({ id: 0, at: 0 }); if (code === 4002) this.drop(id); else p.left = Date.now(); // 4002: pressed Leave
    await this.save(); await this.wake();
  }
  webSocketError(ws) { return this.webSocketClose(ws, 1006); }
  // Once a minute while anyone is here: free the places of lost players, cut dead lines, and forget an empty room
  async alarm() {
    const now = Date.now(); for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(), heard = +(this.ctx.getWebSocketAutoResponseTimestamp(ws) ?? 0); if (Math.max(a.at, heard) < now - (a.id ? SILENT : KEEP)) { await this.webSocketClose(ws, 1006); } }
    if (this.room) { const n = this.room.players.length; for (const p of this.room.players) if (!p.left && !this.sock(p.id)) p.left = now; // the server restarted
      for (const p of this.room.players.filter(q => q.left && q.left <= now - KEEP + 1000)) this.drop(p.id); await this.list(); if (!this.room.players.length) { this.room = null; this.last.clear(); await this.ctx.storage.deleteAll(); } else if (this.room.players.length !== n) await this.save(); }
    if (this.room || this.ctx.getWebSockets().length) await this.ctx.storage.setAlarm(now + KEEP);
  }
}
