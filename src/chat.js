// Room chat and one-tap phrases. While the bus moves the driver can only tap, not type.
import { PHRASES } from '../server/rules.js';

const $ = id => document.getElementById(id);
export class Chat {
  constructor(party, mayType) {
    this.party = party; this.mayType = mayType; this.bus = false; const form = $('write'), box = $('words');
    $('phrases').replaceChildren(...PHRASES.map(([mr, en], n) => { const b = document.createElement('button'), s = document.createElement('small'); b.type = 'button'; s.textContent = en; b.append(mr, s); b.onclick = () => { this.send({ n }); this.show(false); }; return b; }));
    $('whom').onclick = () => { this.bus = !this.bus; $('whom').textContent = this.bus ? 'To: my bus' : 'To: everyone'; };
    addEventListener('pointerdown', e => { if (this.open && e.target.tagName === 'CANVAS') this.show(false); }); // on a phone the box covers its own button
    form.onsubmit = e => { e.preventDefault(); const text = box.value.trim(); if (text) this.send({ text }); box.value = ''; this.show(false); }; box.onkeydown = e => { if (e.key === 'Escape') this.show(false); e.stopPropagation(); };
  }
  send(m) { this.party.link?.send({ t: 'chat', bus: this.bus, ...m }); }
  get open() { return !$('talkbox').hidden; }
  show(yes, type = false) { if (yes && !this.party.live) return; $('talkbox').hidden = !yes; if (!yes) return document.activeElement?.blur(); const may = this.mayType() && !this.party.room.open; $('write').hidden = !may; if (type && may) setTimeout(() => $('words').focus()); }
  add(m) {
    if (this.party.muted.has(m.id)) return; const li = document.createElement('li'), b = document.createElement('b'); b.textContent = this.party.name(m.id) + (m.bus ? ' (bus)' : ''); li.append(b, ' ' + (m.n !== undefined ? PHRASES[m.n]?.[0] ?? '' : m.text)); $('lines').append(li); while ($('lines').children.length > 5) $('lines').firstChild.remove(); setTimeout(() => li.remove(), 14e3);
  }
  clear() { $('lines').replaceChildren(); this.show(false); }
}
