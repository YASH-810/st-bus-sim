// Names, pins and clicks of the state map. Pure: no page, no canvas made here. The agreed shapes are in the map's format note.
const FACE = '"Nirmala UI","Noto Sans Devanagari",system-ui', css = (pre, size) => `${pre}${size}px ${FACE}`;
const style = (pre, size, colour, from, to = 99, more = {}) => ({ font: css(pre, size), small: css(pre, +(size * .85).toFixed(2)), size, colour, halo: '#fff', edge: 3, from, to, ...more });
// One per rank. `kinds` gives the first zoom of a kind that starts at another zoom than its rank.
export const STYLE = [
  style('bold ', 14, '#a3160f', 1, 99, { kinds: { stop: 20 } }),
  style('bold ', 13, '#222', 1),
  style('', 12, '#7a6b8a', 1.5, 8, { space: 1 }),
  style('italic ', 12, '#7a8a94', 1, 6),
  style('', 12, '#333', 3),
  style('italic ', 11, '#2f6f9a', 3, 99, { kinds: { river: 4 } }),
  style('', 11, '#6a4a22', 3, 99, { kinds: { pass: 6, peak: 10, fort: 10 } }),
  style('', 11, '#555', 24),
];
const LEVEL = new Set(['district', 'sea', 'state', 'river', 'lake']); // the name lies on the place itself, without a dot
const GAP = 4, DOT = 3, NEAR = 8; // px, px, units (about 13 km)

// Marathi names of our towns and stops, from tools/build-map.mjs and the stops in src/duty.js.
const MR = {
  Wai: 'वाई', Panchgani: 'पाचगणी', Pasarni: 'पसरणी', 'Ghat Viewpoint': 'पसरणी घाट', "Harrison's Folly": 'हॅरिसन फॉली', Sherbaug: 'शेरबाग',
  Vile: 'विळे', Dongarwadi: 'डोंगरवाडी', 'Clock Tower': 'घड्याळ मनोरा', 'Ghat Top': 'ताम्हिणी घाट', Adharwadi: 'आधारवाडी',
  Moroshi: 'मोरोशी', Madh: 'मढ', 'Thitbi Phata': 'थितबी फाटा', Davkharwadi: 'दवखरवाडी', 'Malshej Tunnel': 'माळशेज बोगदा',
  Khopoli: 'खोपोली', Lonavala: 'लोणावळा', 'Khopoli Phata': 'खोपोली फाटा', 'Khopoli Viaduct': 'खोपोली पूल', 'Tunnel 1': 'बोगदा १', 'Tiger Valley Bridge': 'टायगर व्हॅली पूल', 'Tunnel 2': 'बोगदा २',
};
const AROUND = [
  ['sea', 'अरबी समुद्र', 'Arabian Sea', 22, 425], ['state', 'गुजरात', 'Gujarat', 35, 75], ['state', 'मध्य प्रदेश', 'Madhya Pradesh', 240, 15], ['state', 'छत्तीसगड', 'Chhattisgarh', 552, 130],
  ['state', 'तेलंगणा', 'Telangana', 400, 250], ['state', 'कर्नाटक', 'Karnataka', 200, 400], ['state', 'गोवा', 'Goa', 104, 463],
];

export function decode(line) {
  const out = new Array(line.length); let x = 0, y = 0;
  for (let i = 0; i < line.length; i += 2) { out[i] = (x += line[i]) / 100; out[i + 1] = (y += line[i + 1]) / 100; }
  return out;
}
export const prefer = (ids, routes) => ids.find(id => !routes.find(r => r.id === id)?.quick) ?? ids[0];

const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < NEAR;
// Spellings differ between sources (Lonavala, Lonavla): compare without vowels, unless little is left.
const bare = s => s.toLowerCase().replace(/\p{M}|[aeiou\s'.-]/gu, '');
const alike = (a, b) => !!a && !!b && (a === b || bare(a).length > 2 && bare(a) === bare(b));
const same = (a, b) => near(a, b) && (alike(a.mr, b.mr) || alike(a.en, b.en));
const length = p => { let n = 0; for (let i = 2; i < p.length; i += 2) n += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return n; };
function middle(p) {
  let left = length(p) / 2;
  for (let i = 2; i < p.length; i += 2) { const d = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (d && d >= left) { const t = left / d; return [p[i - 2] + (p[i] - p[i - 2]) * t, p[i - 1] + (p[i + 1] - p[i - 1]) * t]; } left -= d; }
  return [p[0], p[1]];
}
// A point that is surely on the water: the middle of the widest stretch half way down the lake.
function inside(rings) {
  const all = rings.map(decode), ys = all[0].filter((v, i) => i % 2), y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-4, xs = []; let best = [all[0][0], all[0][0]];
  for (const p of all) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y) xs.push(p[i] + (y - p[i + 1]) * (p[j] - p[i]) / (p[j + 1] - p[i + 1]));
  xs.sort((a, b) => a - b); for (let i = 1; i < xs.length; i += 2) if (xs[i] - xs[i - 1] > best[1] - best[0]) best = [xs[i - 1], xs[i]];
  return [(best[0] + best[1]) / 2, y];
}

export function labelItems(state, routes) {
  const ours = [], out = [], item = (rank, kind, mr, en, x, y) => ({ rank, kind, mr, en, x, y, routes: [] });
  const order = [...routes].sort((a, b) => !!a.quick - !!b.quick); // so routes[0] of a shared town is the one to open
  for (const key of ['ends', 'marks']) for (const r of order) for (const [name, [x, y]] of r[key]) {
    const o = item(0, key === 'ends' ? 'end' : 'stop', MR[name] ?? '', name, x, y), had = ours.find(q => q.en === name && near(q, o));
    if (!had) ours.push(o); if (!(had ?? o).routes.includes(r.id)) (had ?? o).routes.push(r.id);
  }
  out.push(...ours);
  const add = (rank, kind, list = []) => { for (const [mr, en, x, y] of list) { const o = item(rank, kind, mr, en, x / 100, y / 100); if (!ours.some(q => same(q, o))) out.push(o); } };
  add(1, 'city', state?.cities); add(2, 'district', state?.districts);
  for (const a of AROUND) out.push(item(3, ...a));
  add(4, 'town', state?.towns);
  const rivers = new Map(), lakes = [];
  for (const [mr, en, w, line] of state?.rivers ?? []) {
    if (!mr && !en) continue;
    const pts = decode(line), long = length(pts), key = en || mr, had = rivers.get(key);
    if (!had) rivers.set(key, { mr, en, w, pts, long }); else { had.mr ||= mr; had.w = Math.max(had.w, w); if (long > had.long) Object.assign(had, { pts, long }); }
  }
  for (const r of [...rivers.values()].sort((a, b) => b.w - a.w || b.long - a.long)) out.push(item(5, 'river', r.mr, r.en, ...middle(r.pts)));
  for (const [mr, en, , rings] of [...state?.water ?? []].filter(q => q[0] || q[1]).sort((a, b) => b[2] - a[2])) lakes.push(item(5, 'lake', mr, en, ...inside(rings)));
  for (const [mr, en, x, y] of state?.dams ?? []) lakes.push(item(5, 'dam', mr, en, x / 100, y / 100));
  out.push(...lakes.filter((o, i) => !lakes.slice(0, i).some(q => same(q, o)))); // a lake in pieces, or a lake and dam with one name: once
  add(6, 'airport', state?.airports);
  return out.sort((a, b) => a.rank - b.rank);
}

// Boxes already taken, sorted into squares of 64 px so that a question only looks at its neighbours.
function space(w, h, boxes) {
  const C = 64, nx = Math.ceil(w / C) + 1, ny = Math.ceil(h / C) + 1, cells = Array.from({ length: nx * ny }, () => []), clamp = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v / C)));
  const each = (l, t, r, b, f) => { const x1 = clamp(r, nx), y1 = clamp(b, ny); for (let j = clamp(t, ny); j <= y1; j++) for (let i = clamp(l, nx); i <= x1; i++) if (f(cells[j * nx + i])) return true; return false; };
  const add = q => { each(...q, c => { c.push(q); }); }, drop = q => { each(...q, c => { c.splice(c.indexOf(q), 1); }); };
  const meets = (l, t, r, b, gap) => each(l - gap, t - gap, r + gap, b + gap, c => { for (let i = 0; i < c.length; i++) { const q = c[i]; if (l - gap < q[2] && r + gap > q[0] && t - gap < q[3] && b + gap > q[1]) return true; } });
  boxes.forEach(add); return { add, drop, meets };
}
const letters = s => s.replace(/\p{M}/gu, '').length;
const widths = new WeakMap(); // measuring is the slow part: every text is measured once per `measure` function

export function place(items, { k, w, h, sx, max, measure, pins = [] }) {
  let known = widths.get(measure); if (!known) widths.set(measure, known = new Map());
  const wide = (text, font, gap) => { const key = font + text; let n = known.get(key); if (n === undefined) known.set(key, n = measure(text, font) + (gap ? gap * letters(text) : 0)); return n; };
  const taken = space(w, h, pins), out = [], seen = items.filter(i => { const s = STYLE[i.rank]; return k >= (s.kinds?.[i.kind] ?? s.from) && k <= s.to; }).sort((a, b) => a.rank - b.rank);
  const fit = (item, x, y, n) => { // the first free spot for the name in n lines
    const s = STYLE[item.rank], first = item.mr || item.en, level = LEVEL.has(item.kind), off = GAP + .5, room = [x - DOT, y - DOT, x + DOT, y + DOT]; // room: the dot, or the whole pin over it
    if (!item.rank) for (const p of pins) if (x >= p[0] && x <= p[2] && y >= p[1] && y <= p[3]) { room[0] = Math.min(room[0], p[0]); room[1] = Math.min(room[1], p[1]); room[2] = Math.max(room[2], p[2]); room[3] = Math.max(room[3], p[3]); }
    const rows = [[first, s.font, s.size]]; if (n === 2) rows.push([item.en, s.small, s.size * .85]);
    const ws = rows.map(q => wide(q[0], q[1], s.space)), W = Math.max(...ws), H = rows.reduce((a, q) => a + q[2] * 1.3, 0), cx = (room[0] + room[2]) / 2, cy = (room[1] + room[3]) / 2;
    const spots = level ? [[x - W / 2, y - H / 2, .5]] : [[cx - W / 2, room[1] - off - H, .5], [room[2] + off, cy - H / 2, 0], [room[0] - off - W, cy - H / 2, 1], [cx - W / 2, room[3] + off, .5]];
    for (const [l, t, side] of spots) {
      if (l < 0 || t < 0 || l + W > w || t + H > h || taken.meets(l, t, l + W, t + H, GAP)) continue;
      let top = t; const lines = rows.map(([text, font, size], i) => { const q = { text, font, dx: l + (W - ws[i]) * side - x, dy: top + size - y }; top += size * 1.3; return q; });
      return { item, x, y, box: [l, t, l + W, t + H], lines };
    }
  };
  const both = item => item.mr && item.en && item.en !== item.mr;
  // From far away the names of our towns and the cities come first, then the English lines that still fit.
  let grown = k >= 2; const grow = () => { grown = true; out.forEach((p, i) => { if (!both(p.item)) return; taken.drop(p.box); taken.add((out[i] = fit(p.item, p.x, p.y, 2) ?? p).box); }); };
  for (const item of seen) {
    if (!grown && item.rank > 1) grow();
    if (out.length >= max) break;
    const [x, y] = sx(item.x, item.y); if (!(x >= 0 && x <= w && y >= 0 && y <= h) || !item.mr && !item.en) continue;
    const dot = !LEVEL.has(item.kind) && [x - DOT, y - DOT, x + DOT, y + DOT]; if (dot && item.rank && taken.meets(...dot, 0)) continue; // its dot would lie under another name or pin
    const got = k >= 2 && both(item) ? fit(item, x, y, 2) ?? (item.rank < 2 ? fit(item, x, y, 1) : null) : fit(item, x, y, 1); // near by, our towns and the cities would rather lose the English line than the name
    if (got) { out.push(got); taken.add(got.box); if (dot) taken.add(dot); }
  }
  if (!grown) grow();
  return out;
}

const SIGN = 'bold 10px system-ui';
export function shields(roads, { k, w, h, sx, taken = [] }) {
  const out = []; if (k < 6) return out; const full = space(w, h, taken);
  for (const [refs, pts] of roads) {
    const ref = refs.split(';')[0].trim(); if (!ref) continue;
    const half = ref.length * 3.1 + 5; let [ax, ay] = sx(pts[0], pts[1]), gone = 0, next = 100;
    for (let i = 2; i < pts.length; i += 2) { // counted from the start of the road, so dragging the map does not move them along it
      const [bx, by] = sx(pts[i], pts[i + 1]), d = Math.hypot(bx - ax, by - ay);
      for (; next <= gone + d; next += 200) {
        const t = (next - gone) / d, x = ax + (bx - ax) * t, y = ay + (by - ay) * t; if (x < half || y < 8 || x > w - half || y > h - 8) continue;
        if (full.meets(x - half, y - 8, x + half, y + 8, GAP) || out.some(q => q.ref === ref && Math.hypot(q.x - x, q.y - y) < 120)) continue; // the other carriageway has its own line
        const box = [x - half, y - 8, x + half, y + 8]; full.add(box); out.push({ ref, x, y, box });
      }
      gone += d; ax = bx; ay = by;
    }
  }
  return out;
}

// Draws the names, and the small grey dot, triangle, square or plane they belong to. Route ends have a pin, drawn by the map.
export function drawLabels(ctx, placed, ox = 0, oy = 0) {
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  for (const { item, x, y, lines } of placed) {
    const s = STYLE[item.rank], X = x + ox, Y = y + oy; ctx.strokeStyle = s.halo;
    if (!LEVEL.has(item.kind) && item.kind !== 'end') {
      ctx.fillStyle = item.rank === 0 || item.rank === 6 ? s.colour : '#77736c'; ctx.lineWidth = 1.5; ctx.beginPath();
      if (item.kind === 'pass' || item.kind === 'peak') { ctx.moveTo(X, Y - 4); ctx.lineTo(X + 4, Y + 3); ctx.lineTo(X - 4, Y + 3); ctx.closePath(); }
      else if (item.kind === 'fort') ctx.rect(X - 3, Y - 3, 6, 6);
      else if (item.kind === 'airport') { [[0, -5], [1, -1], [5, 1], [5, 2], [1, 1.5], [.7, 3.5], [2, 5], [-2, 5], [-.7, 3.5], [-1, 1.5], [-5, 2], [-5, 1], [-1, -1]].forEach(([a, b], i) => i ? ctx.lineTo(X + a, Y + b) : ctx.moveTo(X + a, Y + b)); ctx.closePath(); }
      else ctx.arc(X, Y, 2.5, 0, 7);
      ctx.stroke(); ctx.fill();
    }
    ctx.fillStyle = s.colour; ctx.lineWidth = s.edge; if ('letterSpacing' in ctx) ctx.letterSpacing = `${s.space ?? 0}px`;
    for (const q of lines) { ctx.font = q.font; ctx.strokeText(q.text, X + q.dx, Y + q.dy); ctx.fillText(q.text, X + q.dx, Y + q.dy); }
  }
  ctx.restore();
}
export function drawShields(ctx, list, ox = 0, oy = 0) {
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = SIGN; ctx.lineWidth = 1; ctx.strokeStyle = '#6b6b6b';
  for (const { ref, x, y, box: [l, t, r, b] } of list) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.rect(l + ox, t + oy, r - l, b - t); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#222'; ctx.fillText(ref, x + ox, y + oy + .5); }
  ctx.restore();
}

// Every pin comes back in exactly one group; a pin on its own is a group of one. A pin may carry `ids` when its town has more than one route.
export function clusters(pins, gap = 30) {
  const made = list => ({ x: list.reduce((a, p) => a + p.x, 0) / list.length, y: list.reduce((a, p) => a + p.y, 0) / list.length, pins: list, ids: [...new Set(list.flatMap(p => p.ids ?? [p.id]))] });
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) >= gap, out = pins.map(p => made([p]));
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) if (!far(out[i], out[j]) || out[i].pins.some(a => out[j].pins.some(b => !far(a, b)))) { out[i] = made([...out[i].pins, ...out[j].pins]); out.splice(j, 1); i = -1; break; }
  return out;
}

function away(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) { const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / n)) : 0; best = Math.min(best, Math.hypot(px - ax - dx * t, py - ay - dy * t)); }
  return best;
}
export function hit(px, py, { pins = [], groups = [], placed = [], lines = [] }) {
  const reach = (list, far) => { let best = null, d = 22; for (const q of list) { const n = far(q); if (n <= 22 && (!best || n < d)) { best = q; d = n; } } return best; }, to = q => Math.hypot(q.x - px, q.y - py);
  const many = groups.filter(g => g.pins.length > 1), group = reach(many, g => Math.min(to(g), ...g.pins.map(to))); if (group) return { group };
  const pin = reach(pins, to); if (pin) return { route: pin.id };
  const name = placed.find(({ item, box: [l, t, r, b] }) => item.rank === 0 && px >= l && px <= r && py >= t && py <= b); if (name) return { route: name.item.routes[0] };
  let line = null, d = Infinity; for (const q of lines) { const n = away(px, py, q.pts); if (n <= 14 && n < d - (line ? 4 : 0)) { line = q; d = n; } } // on a shared road the first one given wins
  return line && { route: line.id };
}
