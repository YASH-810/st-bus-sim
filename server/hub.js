// One small office for the whole game: the table of the day, depots (clubs), the list of public rooms, and reports.
// It keeps nicknames, scores and a random number per device. No email, no address, no password.
import { DurableObject } from 'cloudflare:workers';
import { CODE, KM, MAPS, cleanClub, cleanName, daily, today } from './rules.js';

const DAY = 86400e3, CLUB = 30, KEY = /^[\w-]{16,64}$/, IDS = ['begin', 'finish', 'publish', 'found', 'join', 'quit', 'forget'];
const week = (t = Date.now()) => { const d = new Date(today(t)); return new Date(+d - (d.getUTCDay() + 6) % 7 * DAY).toISOString().slice(0, 10); }; // its Monday

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.rate = new Map();
    for (const q of ['run(key TEXT PRIMARY KEY, at INT, map TEXT, dir TEXT, day TEXT, score INT, time INT)', 'daily(day TEXT, key TEXT, name TEXT, score INT, time INT, PRIMARY KEY(day, key))', 'club(code TEXT PRIMARY KEY, name TEXT)', 'member(key TEXT PRIMARY KEY, code TEXT, name TEXT, at INT)', 'km(week TEXT, code TEXT, km REAL, PRIMARY KEY(week, code))', 'room(code TEXT PRIMARY KEY, at INT, n INT, map TEXT, name TEXT)', 'report(id INTEGER PRIMARY KEY, at INT, room TEXT, data TEXT)']) this.sql.exec(`CREATE TABLE IF NOT EXISTS ${q}`);
  }
  all(q, ...v) { return this.sql.exec(q, ...v).toArray(); }
  one(q, ...v) { return this.all(q, ...v)[0]; }
  // From the game. Returns an answer, or an error as text
  async ask(what, m, ip) {
    const now = Date.now(), min = Math.floor(now / 60e3), r = this.rate.get(ip); if (r?.min === min) { if (++r.n > 40) return { error: 'Too many requests. Wait a minute.' }; } else { if (this.rate.size > 2000) this.rate.clear(); this.rate.set(ip, { min, n: 1 }); }
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(now + DAY);
    if (what === 'table') return { day: today(), list: this.all('SELECT name, score, time FROM daily WHERE day = ? ORDER BY score DESC, time LIMIT 20', today()) };
    if (what === 'rooms') return { on: !!this.env.ADMIN_KEY, list: this.all('SELECT code, n, map, name FROM room WHERE at > ? AND n > 0 AND n < 8 ORDER BY n DESC LIMIT 20', now - 150e3) };
    if (!IDS.includes(what) || typeof m.key !== 'string' || !KEY.test(m.key)) return { error: 'Not found' }; return this[what](m, now);
  }
  club(key) {
    const me = this.one('SELECT code FROM member WHERE key = ?', key), top = this.all('SELECT name, km FROM km JOIN club USING(code) WHERE week = ? ORDER BY km DESC LIMIT 10', week()).map(q => ({ ...q, km: Math.round(q.km) })); if (!me) return { top };
    return { top, code: me.code, name: this.one('SELECT name FROM club WHERE code = ?', me.code)?.name, km: Math.round(this.one('SELECT km FROM km WHERE week = ? AND code = ?', week(), me.code)?.km ?? 0), members: this.all('SELECT name, at FROM member WHERE code = ? ORDER BY at DESC', me.code).map(q => ({ name: q.name, driving: q.at > Date.now() - 3600e3 })) };
  }
  // A duty starts: the clock here is the one that counts
  begin({ key, map, dir, day }, now) {
    if (day) { const d = daily(); if (day !== d.day || map !== d.map || dir !== d.dir) return { error: 'This is not the duty of today' }; } else if (!MAPS.includes(map)) return { error: 'No such road' };
    this.sql.exec('INSERT OR REPLACE INTO run VALUES(?, ?, ?, ?, ?, NULL, NULL)', key, now, map, dir === 'down' ? 'down' : 'up', day ? d0(day) : null); this.sql.exec('UPDATE member SET at = ? WHERE key = ?', now, key); return { ok: true };
  }
  // ponytail: checks that the time really passed and that the bus did not fly. A patient cheat can still lie about the score; only replaying the drive here would stop that.
  finish({ key, score, time }, now) {
    const r = this.one('SELECT * FROM run WHERE key = ?', key); if (!r || r.score !== null) return { error: 'No duty is running' }; if (!Number.isInteger(score) || score < 0 || score > 100 || !(time >= KM[r.map] * 48) || now - r.at < time * 1000 - 8000) return { error: 'This result cannot be right' };
    this.sql.exec('UPDATE run SET score = ?, time = ? WHERE key = ?', score, Math.round(time), key); const me = this.one('SELECT code FROM member WHERE key = ?', key), km = KM[r.map] * score / 100; if (me) this.sql.exec('INSERT INTO km VALUES(?, ?, ?) ON CONFLICT DO UPDATE SET km = km + excluded.km', week(), me.code, km);
    return { km: me ? Math.round(km) : 0 };
  }
  // Only when the player asks for it: the nickname goes in the table of the day
  publish({ key, name }) {
    const r = this.one('SELECT * FROM run WHERE key = ? AND score IS NOT NULL AND day IS NOT NULL', key); if (!r) return { error: 'This result cannot be added' };
    this.sql.exec('INSERT INTO daily VALUES(?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name, time = CASE WHEN excluded.score > score OR excluded.score = score AND excluded.time < time THEN excluded.time ELSE time END, score = MAX(score, excluded.score)', r.day, key, cleanName(name), r.score, r.time);
    const mine = this.one('SELECT score, time FROM daily WHERE day = ? AND key = ?', r.day, key); return { place: this.one('SELECT COUNT(*) AS n FROM daily WHERE day = ? AND (score > ? OR score = ? AND time < ?)', r.day, mine.score, mine.score, mine.time).n + 1 };
  }
  found({ key, club, name, code }) { // the game proposes the code, as for rooms
    const title = cleanClub(club); if (!title) return { error: 'Write a name for the depot' }; if (!CODE.test(code) || this.one('SELECT 1 FROM club WHERE code = ?', code)) return { error: 'Try again' }; this.quit({ key }); this.sql.exec('INSERT INTO club VALUES(?, ?)', code, title); this.sql.exec('INSERT INTO member VALUES(?, ?, ?, 0)', key, code, cleanName(name)); return this.club(key);
  }
  join({ key, code, name }) {
    if (code === undefined) return this.club(key); // only looking
    if (!CODE.test(code) || !this.one('SELECT 1 FROM club WHERE code = ?', code)) return { error: 'There is no depot with this code' }; if (this.one('SELECT COUNT(*) AS n FROM member WHERE code = ?', code).n >= CLUB) return { error: 'This depot is full: 30 drivers is the most' }; this.quit({ key }); this.sql.exec('INSERT INTO member VALUES(?, ?, ?, 0)', key, code, cleanName(name)); return this.club(key);
  }
  quit({ key }) { const me = this.one('SELECT code FROM member WHERE key = ?', key); if (me) { this.sql.exec('DELETE FROM member WHERE key = ?', key); if (!this.one('SELECT 1 FROM member WHERE code = ?', me.code)) { this.sql.exec('DELETE FROM club WHERE code = ?', me.code); this.sql.exec('DELETE FROM km WHERE code = ?', me.code); } } return this.club(key); }
  forget({ key }) { this.quit({ key }); this.sql.exec('DELETE FROM daily WHERE key = ?', key); this.sql.exec('DELETE FROM run WHERE key = ?', key); return { ok: true }; }
  // From the rooms
  room(code, n, map, name) { if (n) this.sql.exec('INSERT OR REPLACE INTO room VALUES(?, ?, ?, ?, ?)', code, Date.now(), n, map, name); else this.sql.exec('DELETE FROM room WHERE code = ?', code); }
  report(room, data) { this.sql.exec('INSERT INTO report(at, room, data) VALUES(?, ?, ?)', Date.now(), room, JSON.stringify(data)); }
  reports() { return this.all('SELECT at, room, data FROM report ORDER BY at DESC LIMIT 200').map(q => ({ at: new Date(q.at).toISOString(), room: q.room, ...JSON.parse(q.data) })); }
  // Once a day: old tables after a week, reports after 30 days, rooms and runs after a day
  async alarm() { const now = Date.now(); this.sql.exec('DELETE FROM daily WHERE day < ?', today(now - 7 * DAY)); this.sql.exec('DELETE FROM km WHERE week < ?', week(now - 28 * DAY)); this.sql.exec('DELETE FROM report WHERE at < ?', now - 30 * DAY); this.sql.exec('DELETE FROM room WHERE at < ?', now - DAY); this.sql.exec('DELETE FROM run WHERE at < ?', now - DAY); await this.ctx.storage.setAlarm(now + DAY); }
}
const d0 = d => String(d).slice(0, 10);

const same = async (a, b) => { const h = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), [x, y] = await Promise.all([h(a), h(b)]); return x.every((v, i) => v === y[i]); };
const json = (o, status = 200) => Response.json(o, { status, headers: { 'Cache-Control': 'no-store' } });
// /api/<what>. Reports are only for the owner: Authorization: Bearer <ADMIN_KEY>
export async function api(req, env, url) {
  const what = url.pathname.slice(5), hub = env.HUB.get(env.HUB.idFromName('hub')), from = req.headers.get('Origin');
  if (what === 'reports') return env.ADMIN_KEY && await same(req.headers.get('Authorization') ?? '', 'Bearer ' + env.ADMIN_KEY) ? json(await hub.reports()) : json({ error: 'Not found' }, 404);
  if (req.method !== 'POST' || from && new URL(from).host !== req.headers.get('Host')) return json({ error: 'Not found' }, 404);
  const text = await req.text(); let m; try { m = text.length < 600 && JSON.parse(text); } catch { /* below */ } if (!m || typeof m !== 'object') return json({ error: 'Not understood' }, 400);
  const a = await hub.ask(what, m, req.headers.get('CF-Connecting-IP') ?? ''); return json(a, a.error ? 400 : 200);
}
