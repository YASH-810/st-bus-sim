// Route choice: a map of Maharashtra with every route on it. Choosing one zooms in on its real road.
import { OUTLINE, CITIES, ROUTES } from './atlas.js';

const NS = 'http://www.w3.org/2000/svg', HOME = [-14, -14, 590, 490], svgEl = (tag, attrs = {}, text) => { const o = document.createElementNS(NS, tag); for (const k in attrs) o.setAttribute(k, attrs[k]); if (text) o.textContent = text; return o; };
const el = (tag, props = {}, ...kids) => { const o = Object.assign(document.createElement(tag), props); o.append(...kids); return o; };
export function picker(root) {
  const map = svgEl('svg', { id: 'atlas', role: 'img', 'aria-label': 'Map of Maharashtra with the bus routes' }), list = el('div', { id: 'routes' }), all = el('button', { id: 'whole', type: 'button', textContent: 'Whole Maharashtra', hidden: true }); let box = [...HOME], run = 0, chosen = null;
  map.append(svgEl('path', { d: OUTLINE, class: 'land' }));
  const label = (x, y, text, cls, dx = 0, dy = -7) => { const g = svgEl('g', { class: cls, transform: `translate(${x} ${y})` }), s = svgEl('g', { class: 'fix' }); s.append(svgEl('circle', { r: 3 }), svgEl('text', { x: dx, y: dy, 'text-anchor': dx > 0 ? 'start' : dx < 0 ? 'end' : 'middle' }, text)); g.append(s); return g; };
  for (const [name, mr, x, y] of CITIES) map.append(label(x, y, mr, 'city', x < 40 ? 7 : 0, x < 40 ? 4 : -7));
  const items = ROUTES.map(r => {
    const g = svgEl('g', { class: 'route' }), mid = r.line.slice(1).split('L').map(p => p.split(' ').map(Number)), c = mid[mid.length >> 1], pin = svgEl('g', { class: 'pin', transform: `translate(${c[0]} ${c[1]})` }), fix = svgEl('g', { class: 'fix' });
    fix.append(svgEl('circle', { r: 16, class: 'hit' }), svgEl('path', { d: 'M0 0C-3-7-8-10-8-16A8 8 0 0 1 8-16C8-10 3-7 0 0Z' }), svgEl('circle', { cy: -16, r: 3 }), svgEl('text', { x: 13, y: -12 }, r.name)); pin.append(fix); pin.onclick = () => choose(r.id);
    const near = svgEl('g', { class: 'near' }), xs = r.ends.map(e => e[1][0]), side = k => xs[k] > xs[1 - k] ? 9 : -9; near.append(svgEl('path', { d: r.line, class: 'case' }), svgEl('path', { d: r.line, class: 'line' }), ...r.marks.map(([t, [x, y]], i) => label(x, y, t, 'mark', 0, i % 2 ? 17 : -9)), ...r.ends.map(([t, [x, y]], k) => label(x, y, t, 'end', side(k), 4)));
    g.append(near); if (!r.quick) g.append(pin); map.append(g); // the quick route lies on the long one, so one pin serves both
    const head = el('button', { type: 'button', className: 'choice' }, r.name, el('small', { textContent: `${r.ends[0][0]} – ${r.ends[1][0]} · ${r.km} km` })), go = el('div', { className: 'go', hidden: true });
    head.onclick = () => choose(chosen === r.id ? null : r.id);
    go.append(el('p', { textContent: r.note }), ...['up', 'down'].map((d, k) => { const b = el('button', { type: 'button', disabled: true }, `${r.ends[k][0]} to ${r.ends[1 - k][0]}`, el('small', { textContent: r.go[k] })); b.dataset.map = r.id; b.dataset.dir = d; return b; }));
    list.append(el('section', {}, head, go)); const px = mid.map(p => p[0]), py = mid.map(p => p[1]), w = Math.max(Math.max(...px) - Math.min(...px), 1.2) * 1.75; return { r, g, head, go, view: [(Math.max(...px) + Math.min(...px)) / 2 - w / 2, (Math.max(...py) + Math.min(...py)) / 2 - w * .415, w, w * .83] };
  });
  // Labels and pins keep their size on screen while the map zooms under them.
  const show = () => { map.setAttribute('viewBox', box.map(v => v.toFixed(3)).join(' ')); map.style.setProperty('--k', box[2] / HOME[2]); };
  function choose(id) {
    chosen = id; const it = items.find(i => i.r.id === id), to = it?.view ?? HOME, from = [...box], t0 = performance.now(), me = ++run, ms = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 700; map.classList.toggle('zoomed', !!it); all.hidden = !it;
    for (const i of items) { const on = i === it; i.g.classList.toggle('on', on); i.head.setAttribute('aria-expanded', on); i.go.hidden = !on; }
    const tick = () => { if (me !== run) return; const t = Math.min(1, (performance.now() - t0) / ms), e = 1 - (1 - t) ** 3, w = from[2] * (to[2] / from[2]) ** e, f = Math.abs(to[2] - from[2]) < 1e-6 ? e : (w - from[2]) / (to[2] - from[2]); box = [0, 1, 2, 3].map(k => from[k] + (to[k] - from[k]) * f); show(); if (t < 1) requestAnimationFrame(tick); }; tick();
  }
  all.onclick = () => choose(null); root.append(list, el('div', { id: 'chart' }, map, all)); show(); choose(null); return choose;
}
