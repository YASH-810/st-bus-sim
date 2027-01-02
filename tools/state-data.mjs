// Builds public/state/state.json from OpenStreetMap (Overpass). Format: whole numbers, 100 to a map unit, lines as first point then differences.
// Raw answers are kept in tools/cache/state-<layer>.json; delete one to fetch it again.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const cache = new URL('./cache/', import.meta.url), out = new URL('../public/state/', import.meta.url);
const wait = s => new Promise(r => setTimeout(r, s * 1000));

// Commit A reads the first group. Commit B (the cells) needs the second as well.
const QUERY = {
  districts: 'rel["boundary"="administrative"]["admin_level"="5"](area.a);out geom;',
  trunk: 'way["highway"~"^(motorway|trunk)$"](area.a);out tags geom;',
  sea: 'way["highway"~"^(motorway|trunk)$"](18.9,72.78,19.06,72.84);out tags geom;', // the Bandra-Worli Sea Link: its middle lies outside the state's area
  rail: 'way["railway"="rail"]["service"!~"."](area.a);out tags geom;',
  river: 'way["waterway"="river"](area.a);out tags geom;',
  water: 'way["natural"="water"](area.a);out tags geom;rel["natural"="water"](area.a);out geom;',
  towns: 'node["place"~"^(city|town)$"](area.a);out;',
  dams: 'nwr["waterway"="dam"]["name"](area.a);out tags center;',
  airports: 'nwr["aeroway"="aerodrome"]["iata"](area.a);out tags center;',

  primary: 'way["highway"="primary"](area.a);out tags geom;',
  secondary: 'way["highway"="secondary"](area.a);out tags geom;',
  villages: 'node["place"="village"](area.a);out;',
  passes: 'node["mountain_pass"="yes"](area.a);out;',
  peaks: 'node["natural"="peak"]["name"](area.a);out;',
  forts: 'nwr["historic"~"^(fort|castle)$"]["name"](area.a);out tags center;',
};
export const LATER = ['primary', 'secondary', 'villages', 'passes', 'peaks', 'forts'];

let last = 0;
// One layer from the cache, or from Overpass: 12 s between requests, a minute or more after a refusal, three tries.
export async function layer(name) {
  const file = new URL(`state-${name}.json`, cache);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).elements;
  for (let tries = 1; ; tries++) {
    await wait(Math.max(0, last + 12 - Date.now() / 1000));
    let problem;
    try {
      const r = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST', headers: { 'User-Agent': 'route-data-check' }, signal: AbortSignal.timeout(400000),
        body: new URLSearchParams({ data: `[out:json][timeout:180];area["ISO3166-2"="IN-MH"]->.a;${QUERY[name]}` }),
      });
      if (r.ok) {
        const text = await r.text(), json = JSON.parse(text); // never cache an error page
        if (!json.remark && json.elements.length) {
          mkdirSync(cache, { recursive: true }); writeFileSync(file, text);
          console.log(`fetched ${name}: ${json.elements.length} pieces, ${(text.length / 1e6).toFixed(1)} MB`);
          return json.elements;
        }
        problem = json.remark ?? 'empty answer';
      } else problem = 'HTTP ' + r.status;
    } catch (e) { problem = e.message; } finally { last = Date.now() / 1000; }
    console.log(`${name}, try ${tries}: ${problem}`);
    if (tries === 3) throw new Error(`${name}: ${problem}`);
    await wait(75 * tries);
  }
}

// ---- Geometry, in map units (one unit is about 1.6 km)
const unit = (lon, lat) => [(lon - 72.5) * 66, (22.1 - lat) * 70], line = way => way.geometry.filter(Boolean).map(p => unit(p.lon, p.lat));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), length = l => l.reduce((s, p, i) => i ? s + dist(p, l[i - 1]) : 0, 0);
const KM = 110.7 / 70; // km in one unit, north-south; east-west it is within 2% of the same here

// Joins lines that share end points, straightest pair first. With `rings` any angle will do; without, a turn over 90 degrees is a new line.
export function join(lines, rings = false) {
  const nodes = new Map(), id = p => p[0].toFixed(6) + ' ' + p[1].toFixed(6), links = lines.map(() => [null, null]), done = new Set(), result = [];
  lines.forEach((l, i) => {
    if (id(l[0]) === id(l.at(-1))) return; // already closed
    for (const end of [0, 1]) {
      const p = end ? l.at(-1) : l[0], q = end ? l.at(-2) : l[1], d = dist(p, q) || 1, key = id(p);
      if (!nodes.has(key)) nodes.set(key, []);
      nodes.get(key).push({ i, end, dir: [(q[0] - p[0]) / d, (q[1] - p[1]) / d] });
    }
  });
  for (const ends of nodes.values()) {
    const pairs = ends.flatMap((a, n) => ends.slice(n + 1).map(b => [a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1], a, b])).sort((a, b) => a[0] - b[0]), used = new Set();
    for (const [dot, a, b] of pairs) if (!used.has(a) && !used.has(b) && (rings || dot < 0)) { used.add(a).add(b); links[a.i][a.end] = b; links[b.i][b.end] = a; }
  }
  for (let start = 0; start < lines.length; start++) {
    if (done.has(start)) continue;
    let at = { i: start, end: 0 }; // walk back to one end of the chain, or once round a ring
    for (let prev = links[start][0]; prev && prev.i !== start; prev = links[prev.i][1 - prev.end]) at = { i: prev.i, end: 1 - prev.end };
    const chain = [];
    for (let next = at; next && !done.has(next.i); next = links[next.i][1 - next.end]) {
      done.add(next.i);
      const l = next.end ? [...lines[next.i]].reverse() : lines[next.i];
      for (const p of chain.length ? l.slice(1) : l) chain.push(p);
    }
    result.push(chain);
  }
  return result;
}

// Douglas-Peucker. A closed line is cut at the point farthest from its start, so it keeps its shape.
export function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Set([0, pts.length - 1]), stack = [];
  if (dist(pts[0], pts.at(-1)) < 1e-9) {
    let far = 0; pts.forEach((p, i) => { if (dist(p, pts[0]) > dist(pts[far], pts[0])) far = i; });
    keep.add(far); stack.push([0, far], [far, pts.length - 1]);
  } else stack.push([0, pts.length - 1]);
  while (stack.length) {
    const [a, b] = stack.pop(); let worst = tol, at = -1;
    for (let i = a + 1; i < b; i++) { const d = toSegment(pts[i], pts[a], pts[b]); if (d > worst) { worst = d; at = i; } }
    if (at > 0) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep.has(i));
}
function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// Keeps one line where several run side by side within `gap`: the second carriageway, the other tracks. The longest line wins; what remains of the others is tied to it.
export function thin(lines, gap, run = .5) {
  const taken = nearby(gap), near = taken.near, step = gap / 3, result = [];
  for (const [l] of lines.map(l => [l, length(l)]).sort((a, b) => b[1] - a[1])) {
    const pts = dense(l, step), hit = pts.map(p => near(p)), runs = [];
    hit.forEach((h, i) => { if (!i || !h !== !hit[i - 1]) runs.push({ free: !h, a: i, b: i }); else runs.at(-1).b = i; });
    const short = r => (r.b - r.a) * step < run;
    runs.forEach((r, i) => { if (r.free && i && i < runs.length - 1 && short(r)) r.free = false; }); // a wide median
    const merged = [];
    for (const r of runs) if (merged.at(-1)?.free === r.free) merged.at(-1).b = r.b; else merged.push({ ...r });
    for (const r of merged) if (!r.free && short(r) && merged.length > 1) r.free = true; // a crossing
    let part = null;
    const close = p => { if (part) { if (p) part.push(p); if (part.length > 1) result.push(part); part = null; } };
    for (const r of merged) {
      if (!r.free) { close(hit[r.a]); continue; }
      if (!part) part = r.a && hit[r.a - 1] ? [hit[r.a - 1]] : [];
      for (let i = r.a; i <= r.b; i++) part.push(pts[i]);
    }
    close();
    for (const p of pts) taken.add(p);
  }
  // A short link that was dropped leaves a gap: tie each loose end to the next line, if that is close
  const kept = nearby(gap * 2);
  result.forEach((l, i) => dense(l, step).forEach(p => kept.add(p, i)));
  return result.map((l, i) => { const a = kept.near(l[0], i), b = kept.near(l.at(-1), i); return [...a && dist(a, l[0]) > 1e-9 ? [a] : [], ...l, ...b && dist(b, l.at(-1)) > 1e-9 ? [b] : []]; });
}
// Points in square cells, to find the nearest one within `reach` that is not from line `not`
function nearby(reach) {
  const grid = new Map(), cell = v => Math.floor(v / reach);
  return {
    add(p, from) { const k = cell(p[0]) + ',' + cell(p[1]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([p, from]); },
    near(p, not = -1) {
      let best = null, d = reach;
      for (let x = cell(p[0]) - 1; x <= cell(p[0]) + 1; x++) for (let y = cell(p[1]) - 1; y <= cell(p[1]) + 1; y++) for (const [q, from] of grid.get(x + ',' + y) ?? []) if (from !== not && dist(p, q) < d) { d = dist(p, q); best = q; }
      return best;
    },
  };
}
const dense = (l, step) => l.flatMap((p, i) => { if (!i) return [p]; const q = l[i - 1], n = Math.ceil(dist(p, q) / step) || 1; return Array.from({ length: n }, (_, k) => [q[0] + (p[0] - q[0]) * (k + 1) / n, q[1] + (p[1] - q[1]) * (k + 1) / n]); });

export const inside = (p, rings) => rings.reduce((odd, r) => { for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; }, false);
const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2 * KM * KM;

// Whole numbers, 100 to a unit: first point, then differences
export function pack(l, ring = false) {
  const ints = l.map(p => p.map(v => Math.round(v * 100))).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
  if (ring) while (ints.length > 1 && ints[0][0] === ints.at(-1)[0] && ints[0][1] === ints.at(-1)[1]) ints.pop();
  return ints.flatMap((p, i) => i ? [p[0] - ints[i - 1][0], p[1] - ints[i - 1][1]] : p);
}

// ---- Names. Some Marathi names carry the short e and o of Kannada, which Marathi does not have: put right.
const DEVA = /[\u0900-\u097f]/, LATIN = /^[\x20-\u024f\u2010-\u201f]+$/;
export const names = (t = {}) => [([t['name:mr'], t.name].find(n => DEVA.test(n ?? '')) ?? '').replace(/\u0946/g, '\u0947').replace(/\u094a/g, '\u094b'), [t['name:en'], t.name].find(n => n && LATIN.test(n)) ?? ''];
// The first road number, as 'NH 48'. Two or three capitals (MPE) stay as they are; a street name is not a number.
export function roadRef(ref = '') {
  const m = /\b(NH|MSH|SH|ME)[\s-]*(\d+)\s*([A-Z]{0,2})\b/i.exec(ref);
  return m ? `${m[1]} ${m[2]}${m[3]}`.toUpperCase() : /^[A-Z]{2,4}\b/.exec(ref)?.[0] ?? '';
}
// The rivers that are always drawn, with the usual Marathi name (most have none in OpenStreetMap) and width. Keys: lower case, no 'river'.
const RIVERS = {
  godavari: ['गोदावरी', 'Godavari', 3], krishna: ['कृष्णा', 'Krishna', 3], bhima: ['भीमा', 'Bhima', 3], tapi: ['तापी', 'Tapi', 3], wainganga: ['वैनगंगा', 'Wainganga', 3], pranhita: ['प्राणहिता', 'Pranhita', 3],
  purna: ['पूर्णा', 'Purna', 2], wardha: ['वर्धा', 'Wardha', 2], penganga: ['पैनगंगा', 'Penganga', 2], indravati: ['इंद्रावती', 'Indravati', 2], koyna: ['कोयना', 'Koyna', 2], nira: ['नीरा', 'Nira', 2], mula: ['मुळा', 'Mula', 2], mutha: ['मुठा', 'Mutha', 2],
  'mula-mutha': ['मुळा-मुठा', 'Mula-Mutha', 2], pravara: ['प्रवरा', 'Pravara', 2], manjra: ['मांजरा', 'Manjra', 2], girna: ['गिरणा', 'Girna', 2], ulhas: ['उल्हास', 'Ulhas', 2], vaitarna: ['वैतरणा', 'Vaitarna', 2], savitri: ['सावित्री', 'Savitri', 2], vashishti: ['वाशिष्ठी', 'Vashishti', 2],
};
const SAME = { painganga: 'penganga', manjira: 'manjra', manjara: 'manjra', vashishthi: 'vashishti', vashisthi: 'vashishti', tapti: 'tapi', neera: 'nira' };
const riverKey = t => { const k = (names(t)[1] || names(t)[0]).toLowerCase().replace(/\b(river|nadi)\b|नदी/g, '').replace(/\s+/g, ' ').trim(); return SAME[k] ?? k; };
const AIRPORTS = { KLH: ['कोल्हापूर विमानतळ', 'Kolhapur Airport'] }; // no name in OpenStreetMap

const LIMIT = .12, group = (list, key) => list.reduce((m, e) => { const k = key(e); if (!m.has(k)) m.set(k, []); m.get(k).push(e); return m; }, new Map());
const point = e => unit(e.lon ?? e.center.lon, e.lat ?? e.center.lat), whole = p => p.map(v => Math.round(v * 100));

export default async function () {
  const raw = {};
  for (const name of Object.keys(QUERY)) if (!LATER.includes(name)) raw[name] = await layer(name);
  const state = { v: 1 };

  // Districts share the ways between them: a way with one district is the edge of the state
  const ways = new Map(), count = new Map();
  for (const d of raw.districts) for (const m of d.members) if (m.type === 'way' && m.geometry) { ways.set(m.ref, line(m)); count.set(m.ref, (count.get(m.ref) ?? 0) + 1); }
  state.districts = raw.districts.map(d => {
    const rings = join([...new Set(d.members.filter(m => m.type === 'way').map(m => m.ref))].map(r => ways.get(r)), true).map(r => simplify(r, .05)), [mr, en] = names(d.tags);
    return [mr, en.replace(/( District)?$/, ' District'), ...whole(middle(rings))];
  });
  state.edges = join([...ways].filter(([id]) => count.get(id) > 1).map(([, l]) => l)).map(l => pack(simplify(l, LIMIT))).filter(l => l.length > 2);
  const border = join([...ways].filter(([id]) => count.get(id) === 1).map(([, l]) => l), true).map(r => simplify(r, .02)), within = mask(border);
  // Cuts off what leaves the state. A short part outside (15 units, 24 km) that comes back stays: the sea bridges of Mumbai, rivers along the border.
  const clip = (lines, margin) => lines.flatMap(l => {
    const parts = []; let away = [];
    for (const p of l) {
      if (!within(p, margin)) { away.push(p); continue; }
      if (parts.length && length([parts.at(-1).at(-1), ...away, p]) < 15) parts.at(-1).push(...away, p); else parts.push([p]);
      away = [];
    }
    return parts.filter(p => p.length > 1);
  });

  const roads = type => {
    const list = [...new Map([...raw.trunk, ...raw.sea].map(w => [w.id, w])).values()].filter(w => w.tags.highway === type), all = [];
    for (const [ref, part] of group(list, w => roadRef(w.tags.ref))) for (const l of join(part.map(line))) all.push(Object.assign(l, { ref }));
    // thin() knows only lines, so the number comes back from the road the middle of each piece lay on
    const at = new Map(); for (const l of all) for (const p of dense(l, LIMIT / 2)) { const k = p.map(v => Math.round(v * 4)) + ''; if (!at.has(k)) at.set(k, []); at.get(k).push([p, l.ref]); }
    const refOf = l => { const m = l[l.length >> 1]; let best = '', d = 9; for (const [p, ref] of at.get(m.map(v => Math.round(v * 4)) + '') ?? []) if (dist(p, m) < d) { d = dist(p, m); best = ref; } return best; };
    return clip(thin(all, .15), type === 'motorway' ? 1.5 : .3).map(l => [refOf(l), pack(simplify(l, LIMIT))]).filter(r => r[1].length > 2);
  };
  state.express = roads('motorway'); state.trunk = roads('trunk');
  state.rail = clip(thin(join(raw.rail.map(line)), .15), .3).map(l => pack(simplify(l, LIMIT))).filter(l => l.length > 2);

  state.rivers = [];
  for (const [key, list] of group(raw.river.filter(w => riverKey(w.tags)), w => riverKey(w.tags))) {
    const main = RIVERS[key], known = list.map(w => names(w.tags)), name = main ?? [0, 1].map(i => (known.find(n => n[i])?.[i] ?? '').replace(/ (river|nadi|नदी)$/i, ''));
    for (const l of clip(join(list.map(line)), 1.5)) { const km = length(l) * KM; if (km > 60 || main && km > 3) state.rivers.push([name[0], name[1], main?.[2] ?? 1, pack(simplify(l, LIMIT))]); }
  }

  state.water = [];
  const lakes = [], members = new Set(raw.water.flatMap(w => w.members?.map(m => m.ref) ?? []));
  for (const w of raw.water) {
    if (w.type === 'way' && members.has(w.id)) continue; // drawn with its relation
    const parts = role => join(w.members.filter(m => m.type === 'way' && m.geometry && (m.role === 'inner') === role).map(line), true), closed = r => r.length > 3 && dist(r[0], r.at(-1)) < 1e-9;
    const outer = (w.type === 'way' ? [line(w)] : parts(false)).filter(closed), inner = w.type === 'way' ? [] : parts(true).filter(closed), km2 = outer.reduce((s, r) => s + area(r), 0) - inner.reduce((s, r) => s + area(r), 0);
    if (!(km2 > 3) || !outer.some(r => r.some(p => within(p, 0)))) continue;
    const rings = [...outer.filter(r => area(r) > .1), ...inner.filter(r => area(r) > .3)].map(r => simplify(r, LIMIT)).filter(r => r.length > 3);
    if (!rings.length) continue;
    const flows = /river|canal|stream/.test(w.tags.water ?? '');
    state.water.push([...(flows && RIVERS[riverKey(w.tags)]?.slice(0, 2) || names(w.tags)), Math.round(km2), rings.map(r => pack(r, true))]);
    if (!flows) lakes.push(...rings);
  }
  state.water.sort((a, b) => b[2] - a[2]);

  const people = e => +(e.tags.population ?? '').replace(/\D/g, '') || 0, named = e => names(e.tags).some(Boolean);
  for (const [key, kind] of [['cities', 'city'], ['towns', 'town']]) state[key] = raw.towns.filter(e => e.tags.place === kind && named(e)).sort((a, b) => people(b) - people(a)).map(e => [...names(e.tags), ...whole(point(e))]);
  const air = raw.airports.filter(e => within(point(e), 0)).sort((a, b) => !!a.tags.military - !!b.tags.military); // Nashik's code is also on the air force station
  state.airports = air.filter((e, i) => air.findIndex(o => o.tags.iata === e.tags.iata) === i).map(e => [...(AIRPORTS[e.tags.iata] ?? names(e.tags)), ...whole(point(e)), e.tags.iata]);
  state.dams = [];
  for (const e of raw.dams) {
    const p = point(e), [mr, raw] = names(e.tags), en = raw.replace(/\b[A-Z]{4,}\b/g, w => w[0] + w.slice(1).toLowerCase()).replace(/ dam$/, ' Dam');
    if (lakes.some(r => r.some((q, i) => i && toSegment(p, r[i - 1], q) < .35)) && !state.dams.some(d => d[1] === en && dist([d[2] / 100, d[3] / 100], p) < 4)) state.dams.push([mr, en, ...whole(p)]);
  }

  mkdirSync(out, { recursive: true }); writeFileSync(new URL('state.json', out), JSON.stringify(state));
  const kb = v => (gzipSync(JSON.stringify(v), { level: 9 }).length / 1024).toFixed(1);
  for (const [k, v] of Object.entries(state)) if (k !== 'v') console.log(k.padEnd(10), String(v.length).padStart(5), kb(v).padStart(7), 'KB gzipped');
  console.log(`state.json ${(JSON.stringify(state).length / 1024).toFixed(0)} KB, ${kb(state)} KB gzipped (limit 250)`);
}

// The point deepest inside, from a 40 x 40 grid: where a district's name goes
function middle(rings) {
  const all = rings.flat(), [x0, x1] = [0, 1].map(k => all.reduce((v, p) => Math[k ? 'max' : 'min'](v, p[0]), all[0][0])), [y0, y1] = [0, 1].map(k => all.reduce((v, p) => Math[k ? 'max' : 'min'](v, p[1]), all[0][1]));
  let best = all[0], deep = 0;
  for (let i = 1; i < 40; i++) for (let j = 1; j < 40; j++) {
    const p = [x0 + (x1 - x0) * i / 40, y0 + (y1 - y0) * j / 40]; if (!inside(p, rings)) continue;
    let d = Infinity; for (const r of rings) for (let n = 1; n < r.length && d > deep; n++) d = Math.min(d, toSegment(p, r[n - 1], r[n]));
    if (d > deep) { deep = d; best = p; }
  }
  return best;
}
// Is a point in the state, or within `margin` of it? Cells of a quarter unit.
function mask(rings) {
  const W = 2500, H = 2100, grid = new Uint8Array(W * H), at = (x, y) => { const i = Math.floor(x * 4) + 40, j = Math.floor(y * 4) + 40; return i >= 0 && j >= 0 && i < W && j < H && grid[j * W + i]; };
  for (let j = 0; j < H; j++) {
    const y = (j - 39.5) / 4, cross = [];
    for (const r of rings) for (let n = 0; n < r.length; n++) { const a = r[n], b = r[(n + 1) % r.length]; if (a[1] > y !== b[1] > y) cross.push((b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]); }
    cross.sort((a, b) => a - b);
    for (let n = 0; n + 1 < cross.length; n += 2) for (let i = Math.max(0, Math.round(cross[n] * 4 + 39.5)); i <= cross[n + 1] * 4 + 39.5 && i < W; i++) grid[j * W + i] = 1;
  }
  const round = Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
  return ([x, y], margin) => !!(at(x, y) || margin && round.some(([c, s]) => at(x + c * margin, y + s * margin)));
}
