// Friends' rooms. Each room is one Durable Object: it knows who is in, who leads and which road, and passes positions on.
// Messages are JSON. In: hi, at (bus), me (person), cars (traffic), ride, swap (the wheel), open, off, say, go, sky, kick. Out: room, at, me, cars, say, deny, no.
import { DurableObject } from 'cloudflare:workers';
import { CODE, MAX, SAY, cleanCars, cleanName, cleanRide, cleanRoute, cleanSky, cleanState } from './rules.js';

const KEEP = 60e3, SILENT = 150e3, RATE = 40; // ms a lost player's place is kept, ms before a silent line is cut, messages a second

export default {
  fetch(req, env) {
    const url = new URL(req.url), code = url.pathname.slice(6), from = req.headers.get('Origin');
    if (!url.pathname.startsWith('/room/') || !CODE.test(code)) return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (from && new URL(from).host !== req.headers.get('Host')) return new Response('Wrong site', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.last = new Map(); this.rate = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get('room') ?? null; });
  }
  fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    if (this.ctx.getWebSockets().length >= MAX * 3) return new Response('Busy', { status: 503 });
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ id: 0, at: Date.now() }); this.wake(); return new Response(null, { status: 101, webSocket: client });
  }
  sock(id) { return this.ctx.getWebSockets().find(w => w.deserializeAttachment()?.id === id); }
  send(ws, m) { try { ws.send(typeof m === 'string' ? m : JSON.stringify(m)); } catch { /* closing */ } }
  refuse(ws, why) { this.send(ws, { t: 'no', why }); ws.serializeAttachment({ id: 0, at: 0 }); ws.close(4000, why); }
  async wake() { if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + KEEP); }
  get leader() { return this.room.players.find(p => !p.left)?.id ?? 0; } // the one who has been here longest
  async save() {
    await this.ctx.storage.put('room', this.room); const { route, sky, run, players } = this.room, m = { t: 'room', route, sky, run, leader: this.leader, players: players.map(({ id, name, left, ride, shut }) => ({ id, name, lost: !!left, ride: ride ?? null, shut: !!shut })) };
    for (const ws of this.ctx.getWebSockets()) { const { id } = ws.deserializeAttachment(); if (id) this.send(ws, { ...m, you: id }); }
  }
  async webSocketMessage(ws, text) {
    if (typeof text !== 'string' || text.length > 2600) return;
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
    if (m.t === 'open') { me.shut = !m.yes; return this.save(); }
    if (m.t === 'off') { const p = this.room.players.find(q => q.id === m.id && q.ride?.bus === id); if (p) { p.ride = null; return this.save(); } return; }
    if (m.t === 'say' && SAY.includes(m.k)) { // between a driver and the people in that bus
      const out = JSON.stringify({ t: 'say', from: id, k: m.k, v: Array.isArray(m.v) ? m.v.slice(0, 40).map(x => +x || 0) : [] }); for (const o of this.ctx.getWebSockets()) { const to = o.deserializeAttachment().id, q = to && this.room.players.find(p => p.id === to); if (q && q !== me && (me.ride ? me.ride.bus === to : q.ride?.bus === id)) this.send(o, out); } return;
    }
    if (id !== this.leader) return; // the rest is for the room leader
    if (m.t === 'go') { const route = cleanRoute(m.route); if (route) { Object.assign(this.room, { route, run: this.room.run + 1 }); for (const p of this.room.players) p.ride = null; this.last.clear(); await this.save(); } }
    if (m.t === 'sky') { const sky = cleanSky(m.sky); if (sky) { this.room.sky = sky; await this.save(); } }
    if (m.t === 'kick' && m.id !== id) { const p = this.room.players.find(q => q.id === m.id); if (!p) return; this.room.out.push(p.key); this.drop(p.id); const o = this.sock(p.id); if (o) this.refuse(o, 'removed'); await this.save(); }
  }
  async hello(ws, m) {
    const name = cleanName(m.name), key = typeof m.key === 'string' && /^[\w-]{16,64}$/.test(m.key) ? m.key : null; if (!key) return this.refuse(ws, 'bad');
    if (m.make && this.room) { if (!this.room.players.some(p => p.key === key)) return this.refuse(ws, 'taken'); } else if (m.make) this.room = { route: null, sky: { time: 0, rain: false }, run: 0, next: 1, players: [], out: [] };
    if (!this.room) return this.refuse(ws, 'none'); if (this.room.out.includes(key)) return this.refuse(ws, 'removed');
    let p = this.room.players.find(q => q.key === key);
    if (p) { const old = this.sock(p.id); if (old && old !== ws) { old.serializeAttachment({ id: 0, at: 0 }); old.close(4001, 'moved'); } delete p.left; p.name = name; }
    else {
      // A place kept for someone who lost their connection is given up first when the room is full
      if (this.room.players.length >= MAX) { const lost = this.room.players.find(q => q.left); if (!lost) return this.refuse(ws, 'full'); this.drop(lost.id); }
      p = { id: this.room.next++, key, name }; this.room.players.push(p);
    }
    ws.serializeAttachment({ id: p.id, at: Date.now() }); await this.save(); for (const [k, at] of this.last) if (+k.slice(2) !== p.id) this.send(ws, at);
  }
  drop(id) { this.room.players = this.room.players.filter(p => p.id !== id); for (const p of this.room.players) if (p.ride?.bus === id) p.ride = null; this.last.delete('at' + id); this.last.delete('me' + id); }
  async webSocketClose(ws, code) {
    const { id } = ws.deserializeAttachment() ?? {}; this.rate.delete(ws); try { ws.close(); } catch { /* already closed */ } const p = id && this.room?.players.find(q => q.id === id); if (!p) return;
    ws.serializeAttachment({ id: 0, at: 0 }); if (code === 4002) this.drop(id); else p.left = Date.now(); // 4002: pressed Leave
    await this.save(); await this.wake();
  }
  webSocketError(ws) { return this.webSocketClose(ws, 1006); }
  // Once a minute while anyone is here: free the places of lost players, cut dead lines, and forget an empty room
  async alarm() {
    const now = Date.now(); for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(), heard = +(this.ctx.getWebSocketAutoResponseTimestamp(ws) ?? 0); if (Math.max(a.at, heard) < now - (a.id ? SILENT : KEEP)) { await this.webSocketClose(ws, 1006); } }
    if (this.room) { const n = this.room.players.length; for (const p of this.room.players) if (!p.left && !this.sock(p.id)) p.left = now; // the server restarted
      for (const p of this.room.players.filter(q => q.left && q.left <= now - KEEP + 1000)) this.drop(p.id); if (!this.room.players.length) { this.room = null; this.last.clear(); await this.ctx.storage.deleteAll(); } else if (this.room.players.length !== n) await this.save(); }
    if (this.room || this.ctx.getWebSockets().length) await this.ctx.storage.setAlarm(now + KEEP);
  }
}
