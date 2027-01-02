// What a room's players work out together: who moves the traffic, and how well the convoy keeps together. No drawing and no network here, so the tests can run it.
import { MID, NOSE } from './traffic.js';
import { SPEC } from './bus.js';

const SEND = 200, LOST = 1500, LONG = NOSE + SPEC.rear, PATIENCE = 60; // ms between messages, ms without one before someone else takes over, bus length, s before a bus that blocks the road is passed through
// One player's game moves the vehicles for everyone. If it stops, the next player's game carries on from the last message.
export class Shared {
  constructor(now) { Object.assign(this, { from: 0, heard: now, stepped: now, sent: 0, pack: null }); }
  // `order`: ids of the players, longest here first. If two think it is theirs, the earlier one keeps it.
  hear(id, list, order, now) { const rank = i => order.indexOf(i); if (this.from && this.from !== id && now - this.heard < LOST && rank(id) > rank(this.from)) return; this.from = id; this.heard = now; this.pack = list; }
  // `alive`: ids of players whose game is running now, in the same order. Returns what to send, or null.
  // Uses real time: a slow phone must not slow the traffic down for everyone.
  step(traffic, bus, how, you, alive, now) {
    const real = Math.min(.6, (now - this.stepped) / 1000); if (now - this.stepped > LOST * .8) { this.from = 0; this.heard = now; } this.stepped = now; // I was away: someone else has it by now
    if (this.from !== you && now - this.heard > LOST && alive[0] === you) { this.from = you; if (this.pack) traffic.take(this.pack); this.pack = null; if (!traffic.all.length) traffic.fill(how.eye?.s ?? bus.s, true); }
    if (this.from !== you) { if (this.pack) traffic.take(this.pack); this.pack = null; traffic.follow(real, bus, how); return null; }
    this.heard = now; const n = Math.ceil(real / .05); let hit = false; for (let i = 0; i < n; i++) { traffic.update(real / n, bus, how); hit ||= bus.hit; } bus.hit = hit; if (now - this.sent < SEND) return null; this.sent = now; return traffic.wire();
  }
}
// Seconds a bus has blocked the road. One that waits behind another bus, or has its door open at a stop, is not to blame.
export const blocking = (was, dt, b, others) => Math.abs(b.v) > .1 || others.some(o => o !== b && o.s > b.s && o.s - b.s < LONG + 12) ? 0 : was + dt * (b.door ? .5 : 1);
export const passable = blocked => blocked > PATIENCE;

// Convoy: each bus keeps a safe distance from the one in front, and nobody is left behind. Every screen works out the same score.
export const FAR = 250, safe = v => Math.max(7, v);
export class Convoy {
  constructor() { Object.assign(this, { good: 0, all: 0 }); }
  get keeping() { return this.all ? Math.round(100 * this.good / this.all) : 100; }
  // `buses`: { id, s, v } of everyone driving; `end`: metres where the last stand begins. Returns how `you` are doing: { gap, word }
  step(dt, buses, you, end) {
    const row = buses.filter(b => b.s < end).sort((a, b) => b.s - a.s); let mine = null;
    row.forEach((b, i) => {
      if (!i) return; const gap = row[i - 1].s - b.s - LONG, word = gap > FAR ? 'far' : b.v > 3 && gap < safe(b.v) ? 'close' : 'good';
      if (b.v > 3 || gap > FAR) { this.all += dt; if (word === 'good') this.good += dt; }
      if (b.id === you) mine = { gap, word, ahead: row[i - 1].id }; else if (i === 1 && row[0].id === you) mine = { gap, word: word === 'far' ? 'wait' : 'good', behind: b.id };
    }); return mine;
  }
  // At the end: 80 for the distances, 20 for arriving together
  score(buses, end) { const n = buses.length; return n < 2 ? null : Math.round(this.keeping * .8 + 20 * (buses.filter(b => b.s > end - 400).length - 1) / (n - 1)); }
}
export const middle = s => s + MID;
