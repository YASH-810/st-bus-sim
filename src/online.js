// Table of the day, depots and public rooms in the menu. All of it is optional: the game works without the server.
import { ABC, CODE } from '../server/rules.js';
import { ROUTES } from './atlas.js';

const $ = id => document.getElementById(id), el = (tag, props = {}, ...kids) => { const o = Object.assign(document.createElement(tag), props); o.append(...kids); return o; };
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map(n => ABC[n % ABC.length]).join('');
const mins = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export class Online {
  constructor(party) {
    this.party = party; this.club = store('depot'); this.key = store('driver-key'); // the key is made when it is first needed
    const box = $('online'), want = new URLSearchParams(location.search).get('depot')?.toUpperCase(); box.ontoggle = () => { if (box.open) this.show(); }; if (CODE.test(want)) { this.want = want; box.open = true; }
  }
  async ask(what, m = {}) { const r = await fetch('/api/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m), signal: AbortSignal.timeout(8000) }).catch(() => null), a = await r?.json().catch(() => null); return a ?? { error: 'The server does not answer. Try again later.' }; }
  me(what, m) { if (!this.key) store('driver-key', this.key = crypto.randomUUID()); return this.ask(what, { key: this.key, ...m }); }
  get name() { return $('nick').value.trim(); }
  // Only drives that can count are told to the server
  begin(map, dir, day) { this.run = day || this.club ? this.me('begin', { map, dir, day }) : null; }
  async finish(score, time) { if (!this.run || (await this.run).error) return null; this.run = null; const a = await this.me('finish', { score, time }); return a.error ? null : a; }
  async publish() { if (!this.name) return 'Write your name in the friends box first'; store('nick', this.name); const a = await this.me('publish', { name: this.name }); return a.error ?? `You are number ${a.place} today`; }
  keep(a) { this.club = a.code ?? ''; store('depot', this.club); return a; }
  async show() {
    const [table, rooms, club] = await Promise.all([this.ask('table'), this.ask('rooms'), this.key || this.club ? this.me('join') : this.ask('join', { key: 'only-looking-at-it' })]), note = t => { $('onlinenote').textContent = t; }; note(table.error ?? ''); if (table.error) return; this.draw(table, rooms, club, note); if (!club.error && this.club && !club.code) this.keep(club);
  }
  draw(table, rooms, club, note) {
    const say = f => async () => { note('…'); const a = await f(); note(a.error ?? ''); if (!a.error) this.draw(table, rooms, this.keep(a), note); }, button = (t, f) => el('button', { type: 'button', textContent: t, onclick: f }), list = (items, none) => items.length ? el('ol', {}, ...items.map(t => el('li', { textContent: t }))) : el('p', { textContent: none });
    const need = f => () => this.name ? say(f)() : (note('Write your name in the friends box first.'), $('nick').focus());
    const mine = club.code ? [el('p', {}, el('b', { textContent: club.name }), `: ${club.km} safe km this week. Code ${club.code}`), list(club.members.map(q => q.name + (q.driving ? ', driving now' : '')), ''), button('Copy invitation', async () => { const u = `${location.origin}/?depot=${club.code}`; try { await navigator.clipboard.writeText(`${club.name}: ${u}`); note('Link copied'); } catch { note(u); } }), button('Leave depot', say(() => this.me('quit')))]
      : (() => { const title = el('input', { maxLength: 24, placeholder: 'Depot name' }), code = el('input', { maxLength: 6, placeholder: 'Depot code', value: this.want ?? '' }); title.setAttribute('aria-label', 'Depot name'); code.setAttribute('aria-label', 'Depot code'); return [el('p', { textContent: 'A depot is a club of up to 30 drivers. Your safe kilometres count for it each week.' }), el('div', { className: 'row' }, code, button('Join depot', need(() => this.me('join', { code: code.value.trim().toUpperCase(), name: this.name })))), el('div', { className: 'row' }, title, button('Start a depot', need(() => this.me('found', { club: title.value, name: this.name, code: newCode() }))))]; })();
    const open = rooms.on ? [el('p', { textContent: 'In a public room you can only send ready phrases. There is no voice.' }), ...rooms.list.map(q => button(`${q.name}’s room: ${q.n} of 8${q.map ? `, ${ROUTES.find(r => r.id === q.map)?.name}` : ''}`, () => this.party.join(q.code, false))), button('Open a public room', () => this.party.join(newCode(), true, true))] : [el('p', { textContent: 'Public rooms are not open yet. Use a friends’ room above.' })];
    $('boards').replaceChildren(el('section', {}, el('h3', { textContent: 'Today’s table' }), list(table.list.map(q => `${q.name}: ${q.score} / 100, ${mins(q.time)}`), 'Nobody yet. Finish today’s duty to be the first.')), el('section', {}, el('h3', { textContent: 'Your depot' }), ...mine), el('section', {}, el('h3', { textContent: 'Depots this week' }), list((club.top ?? []).map(q => `${q.name}: ${q.km} km`), 'No depot has driven this week.')), el('section', {}, el('h3', { textContent: 'Public rooms' }), ...open),
      el('p', {}, 'Your nickname and results are kept on the server only for the table and the depot. ', button('Delete my online record', async k => { const b = k.target; if (b.textContent === 'Delete my online record') return void (b.textContent = 'Delete it now?'); const a = await this.me('forget'); if (a.error) return note(a.error); this.keep({}); store('driver-key', ''); this.key = ''; await this.show(); note('Your online record is deleted.'); })));
  }
}
