// The driver's record: points, rank, stamps, the daily duty and best runs. Kept on this device only.
import { ROUTES } from './atlas.js';
import { rng } from './world.js';

const GHATS = ['wai-panchgani', 'khopoli-lonavala', 'tamhini-ghat'], FRESH = { points: 0, duties: 0, clean: 0, ghat: 0, sum: 0, rides: 0, stamps: [], own: [], look: { paint: 0, horn: 0, deco: 0, bus: 0 }, days: {}, streak: 0, best: {} };
// `has` gives how much is done and how much is needed
export const RANKS = [
  { name: 'Trainee', mr: 'शिकाऊ', has: () => [1, 1] },
  { name: 'Driver', mr: 'चालक', tell: 'clean duties (90 or more)', has: c => [c.clean, 5] },
  { name: 'Ghat Driver', mr: 'घाट चालक', tell: 'ghat duties without hot brakes', has: c => [c.ghat, 10] },
  { name: 'Senior Driver', mr: 'ज्येष्ठ चालक', tell: 'duties with an average above 85', has: c => [c.sum / Math.max(1, c.duties) > 85 ? c.duties : Math.min(c.duties, 29), 30] },
  { name: 'Depot Star', mr: 'आगाराचा तारा', tell: 'duties, with every stamp', has: c => [c.stamps.length >= BOOK.length ? c.duties : Math.min(c.duties, 99), 100] },
];
export const SHOP = [
  { id: 'h0', part: 'horn', v: 0, name: 'Twin-tone horn', cost: 0 }, { id: 'h1', part: 'horn', v: 1, name: 'Deep air horn', cost: 300 }, { id: 'h2', part: 'horn', v: 2, name: 'Musical horn', cost: 600, rank: 2 },
  { id: 'p0', part: 'paint', v: 0, name: 'Lalpari red', cost: 0 }, { id: 'p1', part: 'paint', v: 1, name: 'Monsoon blue', cost: 500 }, { id: 'p2', part: 'paint', v: 2, name: 'Festival orange', cost: 500 }, { id: 'p3', part: 'paint', v: 3, name: 'Depot Star', cost: 1000, rank: 4 },
  { id: 'b0', part: 'bus', v: 0, name: 'Lalpari', cost: 0 }, { id: 'b1', part: 'bus', v: 1, name: 'Old green ST bus', cost: 800, rank: 1 },
  { id: 'd0', part: 'deco', v: 0, name: 'No garland', cost: 0 }, { id: 'd1', part: 'deco', v: 1, name: 'Marigold garland', cost: 400, rank: 1 },
];
// The Maharashtra calendar. Festivals that follow the moon are listed by year; add a line each year.
const MOON = { ganpati: ['2027-08-28 2027-09-14', '2028-08-17 2028-09-03'], diwali: ['2027-10-25 2027-11-02', '2028-10-13 2028-10-21'] };
const FESTS = [
  { mr: 'गणपती', name: 'Ganpati: going home', text: 'Full buses, and a garland on every bus.', on: d => inside(d, MOON.ganpati), crowd: 1.7, bonus: 1.5, garland: 1 },
  { mr: 'दिवाळी', name: 'Diwali rush', text: 'Full buses, and a garland on every bus.', on: d => inside(d, MOON.diwali), crowd: 1.7, bonus: 1.5, garland: 1 },
  { mr: 'नाताळची सुट्टी', name: 'Year-end holidays', text: 'Crowds are going to the hill stations.', on: d => d.slice(5) >= '12-20' || d.slice(5) <= '01-05', crowd: 1.5, bonus: 1.5 },
  { mr: 'मकर संक्रांत', name: 'Makar Sankranti', text: 'Tilgul ghya, god god bola!', on: d => d.slice(5) >= '01-12' && d.slice(5) <= '01-16', crowd: 1.3, bonus: 1.5 },
  { mr: 'उन्हाळी सहल', name: 'School trips', text: 'Children are off to the hills: drive gently.', on: d => d.slice(5) >= '04-15' && d.slice(5) <= '06-10', crowd: 1.4, bonus: 1.25 },
  { mr: 'पावसाळी घाट', name: 'Monsoon ghats', text: 'Wet roads and waterfalls. Brake early.', on: d => d.slice(5) >= '06-15' && d.slice(5) <= '09-30', crowd: 1, bonus: 1.25, rain: true },
];
const inside = (d, list) => list.some(q => d >= q.slice(0, 10) && d <= q.slice(11));
export const fest = (d = today()) => FESTS.find(f => f.on(d)) ?? null;
export const BOOK = ROUTES.flatMap(r => [...r.ends, ...r.marks].map(([n]) => `${r.id}:${n}`)).filter((k, i, a) => a.indexOf(k) === i);
export const today = (t = Date.now()) => new Date(t + 19800e3).toISOString().slice(0, 10); // the day in India
// The same road, sky and traffic for everyone that day
export function daily(day = today()) {
  const seed = [...day].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261), r = rng(seed), wet = [6, 7, 8, 9].includes(+day.slice(5, 7)), maps = ROUTES.filter(q => q.id !== 'khopoli-lonavala'); // that one takes an hour
  return { day, seed, map: maps[r() * maps.length | 0].id, dir: r() < .5 ? 'up' : 'down', time: [0, 0, 1, 2][r() * 4 | 0], rain: r() < (wet ? .7 : .2) };
}

// A run as whole numbers once a second: distance along the road and metres from its middle, both x 10
export class Ghost {
  constructor(track) { this.track = track ?? []; }
  note(time, s, side) { if (time * 2 >= this.track.length && this.track.length < 16000) this.track.push(Math.round(s * 10), Math.round(side * 10)); }
  at(time) { const t = this.track, i = Math.min(t.length / 2 - 1, Math.floor(time)), j = Math.min(t.length / 2 - 1, i + 1), k = Math.min(1, time - i); return { s: (t[i * 2] + (t[j * 2] - t[i * 2]) * k) / 10, side: (t[i * 2 + 1] + (t[j * 2 + 1] - t[i * 2 + 1]) * k) / 10, v: (t[j * 2] - t[i * 2]) / 10 }; }
  when(s) { let a = 0, b = this.track.length / 2 - 1; while (a < b) { const m = (a + b) >> 1; if (this.track[m * 2] < s * 10) a = m + 1; else b = m; } return a; } // the second it passed there
}

export class Career {
  constructor(box = () => localStorage) { this.box = box; let was = null; try { was = JSON.parse(box().getItem('career')); } catch { /* blocked or damaged: begin again */ } this.c = { ...structuredClone(FRESH), ...was }; this.c.look = { ...FRESH.look, ...this.c.look }; this.fresh = []; }
  save() { try { this.box().setItem('career', JSON.stringify(this.c)); } catch { /* not remembered */ } }
  get rank() { let n = 0; while (RANKS[n + 1]) { const [a, b] = RANKS[n + 1].has(this.c); if (a < b) break; n++; } return n; }
  stamp(route, name) { const k = `${route}:${name}`; if (!BOOK.includes(k) || this.c.stamps.includes(k)) return false; this.c.stamps.push(k); this.fresh.push(name); this.save(); return true; }
  // q: { map, dir, score, km, auto, hot, convoy, bonus, day, time, track }. Returns lines for the result
  finish(q) {
    const c = this.c, rows = [], rank = this.rank; if (q.auto) return [['Career', 'not counted, the auto driver helped']];
    let pts = Math.round((q.score + q.km * 3) * (q.score >= 90 ? 1.5 : 1) * (q.bonus ?? 1) + (q.convoy ?? 0) / 2); c.duties++; c.sum += q.score; if (q.score >= 90) c.clean++; if (GHATS.includes(q.map) && !q.hot) c.ghat++;
    if (q.day) { const first = !(q.day in c.days); if (first) { c.streak = today(Date.parse(q.day) - 86400e3) in c.days ? c.streak + 1 : 1; pts += 50; } const was = c.days[q.day] ?? -1; c.days[q.day] = Math.max(was, q.score); rows.push(['Today’s duty', `${c.days[q.day]} / 100${c.streak > 1 ? `, ${c.streak} days in a row` : ''}`]); for (const d of Object.keys(c.days).sort().slice(0, -60)) delete c.days[d]; }
    const key = `${q.map}-${q.dir}`, best = c.best[key]; if (q.track && q.score >= 70 && (!best || q.time < best.time)) { c.best[key] = { time: Math.round(q.time), track: q.track }; rows.push(['Best time', clock(q.time) + (best ? `, was ${clock(best.time)}` : '')]); } else if (best) rows.push(['Time', `${clock(q.time)}, best ${clock(best.time)}`]);
    c.points += pts; rows.unshift(['Points', `+${pts}, now ${c.points}`]); if (this.fresh.length) rows.push(['New stamps', this.fresh.join(', ')]); if (this.rank > rank) rows.push(['New rank', `${RANKS[this.rank].mr} ${RANKS[this.rank].name}`]); this.save(); return rows;
  }
  // A duty done as conductor or passenger
  ride(score) { const pts = 20 + Math.max(0, Math.round(score / 2)); this.c.rides++; this.c.points += pts; this.save(); return pts; }
  owns(i) { return !i.cost || this.c.own.includes(i.id); }
  // Buy it, or put it on when it is mine already
  take(i) { const c = this.c; if (!this.owns(i)) { if ((i.rank ?? 0) > this.rank || c.points < i.cost) return false; c.points -= i.cost; c.own.push(i.id); } c.look[i.part] = i.v; this.save(); return true; }
}
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const el = (tag, props = {}, ...kids) => { const o = Object.assign(document.createElement(tag), props); o.append(...kids); return o; };
// The driver card in the menu
export function card(root, career, change) {
  const c = career.c, n = career.rank, up = RANKS[n + 1], [a, b] = up?.has(c) ?? [1, 1], head = el('p', {}, el('b', { textContent: `${RANKS[n].mr} ${RANKS[n].name}` }), ` ${c.points} points, ${c.duties} duties, ${c.stamps.length} of ${BOOK.length} stamps`);
  const goal = up ? [el('label', {}, `Next rank, ${up.name}: ${a} of ${b} ${up.tell}`, el('progress', { value: a, max: b }))] : [], book = ROUTES.map(r => el('p', {}, el('b', { textContent: r.mr + ' ' }), ...BOOK.filter(k => k.startsWith(r.id + ':')).map(k => el('span', { className: c.stamps.includes(k) ? 'stamp' : 'stamp no', textContent: k.slice(r.id.length + 1) }))));
  const shop = SHOP.map(i => { const mine = career.owns(i), on = c.look[i.part] === i.v, shut = (i.rank ?? 0) > n && !mine, k = el('button', { type: 'button', disabled: shut || !mine && c.points < i.cost }, i.name, el('small', { textContent: on ? 'In use' : mine ? 'Yours' : shut ? `For a ${RANKS[i.rank].name}` : `${i.cost} points` })); k.setAttribute('aria-pressed', on); k.onclick = () => { if (career.take(i)) { card(root, career, change); change(); } }; return k; });
  root.replaceChildren(head, ...goal, el('h3', { textContent: 'Stamp book' }), ...book, el('h3', { textContent: 'Your bus' }), el('div', { className: 'shop' }, ...shop));
}
