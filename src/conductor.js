// The friend who is conductor: each new passenger names a stop and gives a note. Pick the ticket with the right stop and change.
const $ = id => document.getElementById(id), NOTES = [10, 20, 50, 100, 200, 500];
export class Conductor {
  // on: { give(right), say(text), speak(text), stops(), next() }
  constructor(on) { this.on = on; this.list = []; this.shown = null; }
  get busy() { return this.list.length > 0; }
  clear() { this.list = []; }
  want(to, fare) {
    const stops = this.on.stops(), rand = n => Math.random() * n | 0, mark = (i, back) => ({ i, back }), notes = NOTES.filter(n => n >= fare), pay = Math.random() < .25 ? fare : notes[Math.min(notes.length - 1, rand(2))] ?? fare, back = pay - fare;
    const wrong = stops.map((_, i) => i).filter(i => i !== to && i >= this.on.next()), other = wrong.length ? wrong[rand(wrong.length)] : to, offers = [mark(to, back), mark(other, other === to ? back + 5 : back), mark(to, Math.max(0, back + (back >= 10 && rand(2) ? -5 : 10)))];
    for (let i = 2; i > 0; i--) { const j = rand(i + 1); [offers[i], offers[j]] = [offers[j], offers[i]]; } this.list.push({ to, back, pay, offers }); if (this.list.length === 1) this.on.speak(`एक ${stops[to].mr}`);
  }
  pick(k) { const q = this.list[0], o = q?.offers[k]; if (!o) return; const ok = o.i === q.to && o.back === q.back; this.list.shift(); this.on.give(ok); this.on.say(ok ? 'बरोबर! Right ticket' : 'चूक! Wrong ticket'); if (ok && this.list[0]) this.on.speak(`एक ${this.on.stops()[this.list[0].to].mr}`); }
  draw() {
    const q = this.list[0] ?? null, key = q && q.to + ':' + this.list.length; if (key === this.shown && q === this.was) return; this.shown = key; this.was = q; $('ticket').hidden = !q; if (!q) return; const stops = this.on.stops();
    $('asks').textContent = `“एक ${stops[q.to].mr}” gives ₹${q.pay}${this.list.length > 1 ? ` · ${this.list.length - 1} waiting` : ''}`;
    $('offers').replaceChildren(...q.offers.map((o, k) => Object.assign(document.createElement('button'), { type: 'button', textContent: `${k + 1}  ${stops[o.i].mr} ${stops[o.i].name} · ${o.back ? `₹${o.back} back` : 'no change'}`, onclick: e => { e.currentTarget.blur(); this.pick(k); } })));
  }
}
