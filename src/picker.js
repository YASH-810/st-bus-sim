// Route choice: a list, and beside it a map of Maharashtra with every route on it. Choosing one zooms in on its real road.
import { ROUTES } from './atlas.js';
import { stateMap } from './statemap.js';

const el = (tag, props = {}, ...kids) => { const o = Object.assign(document.createElement(tag), props); o.append(...kids); return o; };
export function picker(root) {
  const canvas = el('canvas', { id: 'atlas' }), list = el('div', { id: 'routes' }), all = el('button', { id: 'whole', type: 'button', textContent: 'Whole Maharashtra', hidden: true }); let chosen = null;
  canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Map of Maharashtra with the bus routes. The same routes are in the list.');
  const items = ROUTES.map(r => {
    const head = el('button', { type: 'button', className: 'choice' }, r.name, el('small', { textContent: `${r.ends[0][0]} – ${r.ends[1][0]} · ${r.km} km` })), go = el('div', { className: 'go', hidden: true });
    head.onclick = () => choose(chosen === r.id ? null : r.id);
    go.append(el('p', { textContent: r.note }), ...['up', 'down'].map((d, k) => { const b = el('button', { type: 'button' }, `${r.ends[k][0]} to ${r.ends[1 - k][0]}`, el('small', { textContent: r.go[k] })); b.dataset.map = r.id; b.dataset.dir = d; return b; }));
    list.append(el('section', {}, head, go)); return { r, head, go };
  });
  const map = stateMap(canvas, {
    routes: ROUTES,
    onRoute: id => { choose(id); items.find(i => i.r.id === id).go.parentElement.scrollIntoView({ block: 'nearest' }); },
    onView: v => { all.hidden = !chosen && v.k < 1.02; },
  });
  // The short drive between the same two towns is marked too, so a tap on the town shows both.
  const towns = r => r.ends.map(e => e[0]).sort().join();
  function choose(id) {
    chosen = id; const it = items.find(i => i.r.id === id);
    for (const i of items) { const on = i === it; i.head.setAttribute('aria-expanded', on); i.head.classList.toggle('also', !on && !!it && !!i.r.quick && towns(i.r) === towns(it.r)); i.go.hidden = !on; }
    map.choose(id);
  }
  const step = (text, name, f) => { const b = el('button', { type: 'button', textContent: text, onclick: () => map.zoom(f) }); b.setAttribute('aria-label', name); return b; };
  const chart = el('div', { id: 'chart' }, canvas, all, el('div', { id: 'zoom' }, step('+', 'Zoom in', 2), step('−', 'Zoom out', .5)), el('a', { id: 'osm', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener', textContent: '© OpenStreetMap contributors' }));
  all.onclick = () => choose(null); root.append(list, chart); choose(null);
  new IntersectionObserver(([e]) => e.isIntersecting && map.load()).observe(chart); // the home page asks for nothing
  return choose;
}
