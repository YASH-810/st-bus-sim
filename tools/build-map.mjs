// Builds public/map/<route>.{json,dat} and <route>-cover.dat from OpenStreetMap, Copernicus GLO-30 and ESA WorldCover.
// node tools/build-map.mjs [wai-panchgani | khopoli-lonavala | missing-link | tamhini-ghat | malshej-ghat]
// Raw downloads are kept in tools/cache; delete that folder to refresh them.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fromUrl } from 'geotiff';
import { CatmullRomCurve3, Vector3 } from 'three';

const LINK = { 847213091: 232, 847213094: 262, 847213096: 322, 847213097: 345, 847213100: 630 }, TITLES = { 847213091: ['Khopoli Viaduct', 'खोपोली पूल'], 847213094: ['Tunnel 1', 'बोगदा १'], 847213096: ['Tiger Valley Bridge', 'टायगर व्हॅली पूल'], 847213097: ['Tunnel 2', 'बोगदा २'] };
const ROUTES = {
  'wai-panchgani': { start: [73.8835861, 17.9496746], end: [73.798238, 17.9233991], names: [['Wai', 'वाई'], ['Panchgani', 'पाचगणी']], tile: 'N17', worldcover: 'N15E072', grade: .09 }, // ST stand to bus stand
  // Stand to stand on public roads. OSRM picks the road; the OpenStreetMap ways under it say where it is motorway, bridge or tunnel.
  'khopoli-lonavala': { start: [73.34332, 18.78562], via: [[73.3470, 18.7595]], end: [73.40646, 18.75381], names: [['Khopoli', 'खोपोली'], ['Lonavala', 'लोणावळा']], tile: 'N18', worldcover: 'N18E072', grade: .06, tags: true, levels: LINK, titles: TITLES,
    extra: { stands: true, kmh: [46, 50], stops: [[0, 'Khopoli ST Stand', 'खोपोली'], [[73.32505, 18.80086], 'Khopoli Phata', 'खोपोली फाटा'], [1, 'Lonavala ST Stand', 'लोणावळा']] } },
  // Foot of the ghat to the plateau. Adharwadi and the clock tower are where OpenStreetMap has them; the ghat-top stop is where the long climb ends, so it is approximate.
  'tamhini-ghat': { start: [73.3651015, 18.3976159], end: [73.409013, 18.464889], names: [['Vile', 'विळे'], ['Dongarwadi', 'डोंगरवाडी']], tile: 'N18', worldcover: 'N18E072', grade: .09, tags: true, levels: {}, titles: {},
    extra: { stands: true, kmh: [28, 32], stops: [[0, 'Vile ST Stand', 'विळे'], [[73.375146, 18.397711], 'Clock Tower', 'घड्याळ मनोरा'], [[73.398936, 18.399773], 'Ghat Top', 'ताम्हिणी घाट'], [[73.402268, 18.43418], 'Adharwadi', 'आधारवाडी'], [1, 'Dongarwadi ST Stand', 'डोंगरवाडी']] } },
  // NH61 from the Konkan side through the real tunnel to the plateau. Thitbi and Davkharwadi stops are where the road passes nearest to those villages. 'mist' is the cliff stretch where the cloud sits.
  'malshej-ghat': { start: [73.690544, 19.336934], end: [73.820577, 19.300338], names: [['Moroshi', 'मोरोशी'], ['Madh', 'मढ']], tile: 'N19', worldcover: 'N18E072', grade: .08, tags: true, twoWay: true, bend: 17, levels: {}, titles: { 671496110: ['Malshej Tunnel', 'माळशेज बोगदा'] }, mist: [[73.770539, 19.348752], [73.803296, 19.333967]],
    extra: { stands: true, kmh: [31, 35], stops: [[0, 'Moroshi ST Stand', 'मोरोशी'], [[73.770539, 19.348752], 'Thitbi Phata', 'थितबी फाटा'], [[73.791566, 19.337583], 'Malshej Ghat', 'माळशेज घाट'], [[73.803296, 19.333967], 'Davkharwadi', 'दवखरवाडी'], [1, 'Madh ST Stand', 'मढ']] } },
  // The Pune-bound carriageway, traced way by way. 'levels' are road heights at the tunnel mouths, read from the ground there: satellites cannot see a road inside a hill.
  'missing-link': { start: [73.3104, 18.79], ways: [1558215834, 847213091, 847213094, 847213096, 847213097, 847213100], before: 1790, after: 700, names: [['Khopoli', 'खोपोली'], ['Lonavala', 'लोणावळा']], tile: 'N18', worldcover: 'N18E072', grade: .05,
    levels: LINK, titles: TITLES,
    extra: { express: true, half: 8.2, lanes: 4, cruise: 20.5, kmh: [50, 66], stops: true } },
};
const NAME = process.argv[2] ?? 'wai-panchgani', ROUTE = ROUTES[NAME], START = ROUTE.start, END = ROUTE.end;
const STEP = 4, MARGIN = 2500, CELL = 15, MAX_GRADE = ROUTE.grade;

const cache = new URL('./cache/', import.meta.url), out = new URL('../public/map/', import.meta.url);
mkdirSync(cache, { recursive: true }); mkdirSync(out, { recursive: true });
async function cached(name, url, init) {
  const f = new URL((NAME === 'wai-panchgani' ? '' : NAME + '-') + name, cache);
  if (!existsSync(f)) {
    const r = await fetch(url, { signal: AbortSignal.timeout(60000), ...init });
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    const text = await r.text();
    JSON.parse(text); // never cache an error page
    writeFileSync(f, text);
  }
  return JSON.parse(readFileSync(f, 'utf8'));
}

// Local metres: x east, z south, origin at the start.
const KY = 110574 + 1119 * Math.sin(START[1] * Math.PI / 180) ** 2, KX = 111320 * Math.cos(START[1] * Math.PI / 180);
const toLocal = (lon, lat) => [(lon - START[0]) * KX, -(lat - START[1]) * KY];
const toLonLat = (x, z) => [START[0] + x / KX, START[1] - z / KY];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), spans = [];
async function trace() { // follow one-way motorway pieces end to end, and note the bridges and tunnels
  const all = (await cached('ways.json', 'https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'route-data-check' }, body: new URLSearchParams({ data: '[out:json][timeout:60];way["highway"="motorway"](18.70,73.24,18.84,73.47);out tags geom;' }) })).elements
    .map(e => ({ id: e.id, t: e.tags, g: e.geometry.map(q => [q.lon, q.lat]) })), at = p => toLocal(...p), chain = ROUTE.ways.map(id => all.find(e => e.id === id)), len = g => g.slice(1).reduce((a, p, i) => a + dist(at(p), at(g[i])), 0);
  const cut = (g, L) => { const o = [g[0]]; for (let i = 1, a = 0; i < g.length && a < L; i++) { a += dist(at(g[i]), at(g[i - 1])); o.push(g[i]); } return o; };
  for (let L = 0; L < ROUTE.before;) { const e = all.find(e => !chain.includes(e) && dist(at(e.g.at(-1)), at(chain[0].g[0])) < 1), l = len(e.g); chain.unshift(l + L > ROUTE.before + 300 ? { ...e, g: cut([...e.g].reverse(), ROUTE.before - L).reverse() } : e); L += l; }
  for (let L = 0; L < ROUTE.after;) { const e = all.find(e => !chain.includes(e) && dist(at(e.g[0]), at(chain.at(-1).g.at(-1))) < 1), l = len(e.g); chain.push({ ...e, g: cut(e.g, ROUTE.after - L) }); L += l; }
  for (const e of chain) spans.push({ k: e.t.tunnel ? 2 : e.t.bridge ? 1 : 0, id: e.id, from: at(e.g[0]), to: at(e.g.at(-1)), cable: e.t['bridge:structure'] === 'cable-stayed' || undefined });
  return chain.flatMap((e, i) => i ? e.g.slice(1) : e.g);
}
const raw0 = (ROUTE.ways ? await trace() : (await cached('route.json', `https://router.project-osrm.org/route/v1/driving/${[START, ...ROUTE.via ?? [], END].join(';')}?overview=full&geometries=geojson`)).routes[0].geometry.coordinates);
const lonlat = raw0; let raw = raw0.map(([lon, lat]) => toLocal(lon, lat))
  .filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 2);
const curve = new CatmullRomCurve3(raw.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
curve.arcLengthDivisions = raw.length * 30;
const n = Math.round(curve.getLength() / STEP);
let pts = curve.getSpacedPoints(n).map(p => [p.x, p.z]);
for (let k = 0; k < 4; k++) pts = pts.map((p, i) => i && i < n ? [0, 1].map(a => (pts[i - 1][a] + 2 * p[a] + pts[i + 1][a]) / 4) : p);

// Junctions too sharp for a bus become a smooth curve: the shortest one on which it can still turn.
const radius = (q, i) => { const a = q[i - 2], b = q[i], c = q[i + 2], t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]); return (dist(a, b) + dist(b, c)) / 2 / Math.max(1e-6, Math.abs(Math.atan2(Math.sin(t), Math.cos(t)))); };
if (ROUTE.tags) for (let k = 0; k < 600; k++) { // soften first, then refit what is still too tight
  const sharp = new Set(); for (let i = 2; i < n - 1; i++) if (radius(pts, i) < 15) for (let q = -14; q <= 14; q++) if (i + q > 0 && i + q < n) sharp.add(i + q);
  if (!sharp.size) break; pts = pts.map((p, i) => sharp.has(i) ? [0, 1].map(a => (pts[i - 1][a] + 2 * p[a] + pts[i + 1][a]) / 4) : p);
}
const fixed = []; if (ROUTE.tags) for (let k = 0; k < 12; k++) {
  let c0 = 0, worst = ROUTE.bend ?? 12.5; for (let i = 4; i < n - 4; i++) { const r = radius(pts, i); if (r < worst && !fixed.some(f => Math.abs(f - i) < 60)) { worst = r; c0 = i; } } if (!c0) break; fixed.push(c0); let best = null;
  for (let t = 5; t < 70 && !best; t++) for (const c of [c0, c0 + 1, c0 - 1, c0 + 2, c0 - 2]) { if (best) break; const A = pts[c - t], B = pts[c + t]; if (!pts[c - t - 3] || !pts[c + t + 3]) break; const dir = (p, q) => { const l = dist(p, q); return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }, u = dir(pts[c - t - 2], A), v = dir(B, pts[c + t + 2]);
    for (const [m, m2] of [.8, 1.1, 1.5, 2, 2.5, 3].flatMap((a, _, all) => all.map(b => [a, b]))) { const L = dist(A, B) * m, M = dist(A, B) * m2, q = pts.map(p => p); for (let i = 1; i < 2 * t; i++) { const x = i / (2 * t), h1 = 2 * x ** 3 - 3 * x * x + 1, h2 = x ** 3 - 2 * x * x + x, h3 = 3 * x * x - 2 * x ** 3, h4 = x ** 3 - x * x; q[c - t + i] = [0, 1].map(a => h1 * A[a] + h2 * L * u[a] + h3 * B[a] + h4 * M * v[a]); } let low = 1e9; for (let i = c - t - 1; i <= c + t + 1; i++) low = Math.min(low, radius(q, i)); if (low > (ROUTE.bend ?? 12.5)) { best = q; break; } } }
  if (!best) { console.log('corner left as it is at', c0 * STEP, worst); continue; } console.log('corner eased at', c0 * STEP, worst.toFixed(1)); pts = best;
}
const zones = []; if (ROUTE.tags) {
  const q = { s: Math.min(...lonlat.map(p => p[1])) - .01, n: Math.max(...lonlat.map(p => p[1])) + .01, w: Math.min(...lonlat.map(p => p[0])) - .01, e: Math.max(...lonlat.map(p => p[0])) + .01 };
  const ways = (await cached('ways.json', 'https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'route-data-check' }, body: new URLSearchParams({ data: `[out:json][timeout:60];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified)(_link)?$"](${q.s},${q.w},${q.n},${q.e});out tags geom;` }) })).elements;
  // The way under each stretch of route: every test point must lie on it. The previous way wins ties, so parallel roads do not flicker.
  const lines = ways.map(e => { const g = e.geometry.map(q => toLocal(q.lon, q.lat)), xs = g.map(q => q[0]), zs = g.map(q => q[1]); return { e, g, box: [Math.min(...xs) - 5, Math.max(...xs) + 5, Math.min(...zs) - 5, Math.max(...zs) + 5] }; });
  const off = (p, { g, box }) => { if (p[0] < box[0] || p[0] > box[1] || p[1] < box[2] || p[1] > box[3]) return 1e9; let m = 1e9; for (let i = 1; i < g.length; i++) { const a = g[i - 1], b = g[i], l = dist(a, b) || 1, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)); m = Math.min(m, Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t)); } return m; };
  const full = lonlat.map(p => toLocal(...p)), tag = []; for (let i = 1; i < full.length; i++) { const at = t => [0, 1].map(k => full[i - 1][k] + (full[i][k] - full[i - 1][k]) * t), test = [.1, .5, .9].map(at), fit = lines.map(l => [Math.max(...test.map(p => off(p, l))) - (l.e === tag.at(-1) ? .5 : 0), l.e]).sort((a, b) => a[0] - b[0])[0]; tag.push(fit[0] < 3 ? fit[1] : undefined); }
  let j = 0; const mine = pts.map(p => { let best = [1e9, j]; for (let k = j, far = 0; k < tag.length && far < 320; k++) { const a = full[k], b = full[k + 1], l = dist(a, b) || 1, t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l / l)), d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[1] - a[1] - (b[1] - a[1]) * t); if (d < best[0]) best = [d, k]; if (k > j) far += l; } j = best[1]; return tag[j]; });
  const run = (of, put) => { let a = 0; for (let i = 1; i <= mine.length; i++) if (i === mine.length || of(mine[i]) !== of(mine[a])) { put(mine[a], a, Math.min(n, i)); a = i; } };
  run(e => e?.tags.tunnel ? 't' + e.id : e?.tags.bridge ? 'b' + e.id : e?.id === 847213100 ? 'x' : '', (e, a, b) => spans.push({ k: e?.tags.tunnel ? 2 : e?.tags.bridge ? 1 : 0, id: e?.id, a, b, cable: e?.tags['bridge:structure'] === 'cable-stayed' || undefined }));
  const wide = e => e?.tags.highway === 'motorway' ? 2 : /^trunk$/.test(e?.tags.highway ?? '') ? 1 : 0; if (!ROUTE.twoWay) run(wide, (e, a, b) => zones.push({ a, b, k: wide(e) }));
}
const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
const x0 = Math.min(...xs) - MARGIN, z0 = Math.min(...zs) - MARGIN;
const nx = Math.ceil((Math.max(...xs) + MARGIN - x0) / CELL) + 1, nz = Math.ceil((Math.max(...zs) + MARGIN - z0) / CELL) + 1;

// Satellite pixels for one window, kept in tools/cache
async function pixels(name, url, window) {
  const f = new URL(NAME + '-' + name, cache), head = f.href + '.json', im = async () => (await fromUrl(url)).getImage(); let info = existsSync(new URL(head)) ? JSON.parse(readFileSync(new URL(head))) : null, im0;
  if (!info) { im0 = await im(); info = { o: im0.getOrigin(), r: im0.getResolution() }; } const w = window(info.o, info.r), key = w.join();
  if (info.key !== key) { const [d] = await (im0 ?? await im()).readRasters({ window: w }); writeFileSync(f, new Float32Array(d)); info.key = key; writeFileSync(new URL(head), JSON.stringify(info)); }
  const b = readFileSync(f); return { o: info.o, r: info.r, w, data: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) };
}
let ox, oy, rx, ry; const px = (lon, lat) => [(lon - ox) / rx - .5, (lat - oy) / ry - .5];
const { data: dem, w: [l, t, r, b] } = await pixels('dem', 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N17_00_E073_00_DEM/Copernicus_DSM_COG_10_N17_00_E073_00_DEM.tif'.replaceAll('N17', ROUTE.tile), (o, q) => { [ox, oy] = o; [rx, ry] = q; return [...px(...toLonLat(x0, z0)).map(v => Math.floor(v) - 3), ...px(...toLonLat(x0 + nx * CELL, z0 + nz * CELL)).map(v => Math.ceil(v) + 4)]; });
const dw = r - l, cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
function demAt(x, z) {
  const [fx, fy] = px(...toLonLat(x, z)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  const row = k => cr(...[-1, 0, 1, 2].map(m => dem[(j + k - t) * dw + i + m - l]), u);
  return cr(row(-1), row(0), row(1), row(2), v);
}

// Road height: smooth out 30 m DSM noise, then limit the grade from both ends and average.
const g = pts.map(p => demAt(...p)), R = 40, S = 15, index = p => { const d = pts.map(q => dist(p, q)); return d.indexOf(Math.min(...d)); };
// On bridges and in tunnels the road runs straight between known heights instead of following the ground.
const kind = new Uint8Array(n + 1), level = [];
for (const q of spans) { q.a ??= index(q.from); q.b ??= index(q.to); q.y0 = ROUTE.levels[q.id]; } spans.forEach((q, i) => { q.y1 = ROUTE.levels[spans[i + 1]?.id]; if (q.k && q.y0 === undefined) { q.y0 = g[Math.max(0, q.a - 3)]; q.y1 ??= g[Math.min(n, q.b + 3)]; } });
for (const q of spans) { if (q.y0 !== undefined && q.k) for (let i = q.a; i <= q.b; i++) g[i] = q.y0 + (q.y1 - q.y0) * (i - q.a) / (q.b - q.a); for (let i = q.a; i < q.b; i++) kind[i] = q.k; }
const hidden = i => { if (kind[i] !== 2) return false; for (let k = -90; k <= 90; k += 10) if (kind[Math.min(n, Math.max(0, i + k))] !== 2) return false; return true; }; // deep inside a hill
let y = g.map((_, i) => {
  let a = 0, w = 0;
  for (let k = -R; k <= R; k++) { const q = Math.exp(-k * k / (2 * S * S)); a += q * g[Math.min(n, Math.max(0, i + k))]; w += q; }
  return a / w;
});
const limit = (h, p) => { const o = [...h]; for (let i = 1; i <= n; i++) { const m = Math.min(STEP, dist(p[i], p[i - 1])) * MAX_GRADE; o[i] = Math.min(o[i - 1] + m, Math.max(o[i - 1] - m, o[i])); } return o; }; // eased corners have shorter steps
const f = limit(y, pts), rv = limit([...y].reverse(), [...pts].reverse()).reverse();
y = f.map((v, i) => (v + rv[i]) / 2);

// Where the route passes over itself, lift the bridge until a bus fits below.
for (let i = 0; i <= n; i++) if (kind[i] === 1) for (let k = 0; k <= n; k += 1) if (Math.abs(k - i) > 40 && !kind[k] && dist(pts[i], pts[k]) < 4 && y[i] > y[k] - 2 && y[i] - y[k] < 7.5) { const up = 7.6 - (y[i] - y[k]); for (let q = -110; q <= 110; q++) if (y[i + q] !== undefined) y[i + q] += up * (.5 + .5 * Math.cos(q / 110 * Math.PI)); }

const bbox = [...toLonLat(x0 + 1500, z0 + nz * CELL - 1500).reverse(), ...toLonLat(x0 + nx * CELL - 1500, z0 + 1500).reverse()];
const osm = await cached('buildings.json', 'https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: { 'User-Agent': 'route-data-check' },
  body: new URLSearchParams({ data: `[out:json][timeout:50];way["building"](${bbox});out geom tags;` }),
});
const seen = osm.elements.filter(e => e.geometry?.length > 3).map(e => ({
  h: +(parseFloat(e.tags.height) || 3.2 * (parseInt(e.tags['building:levels']) || 1 + e.id % 3)).toFixed(1),
  p: e.geometry.slice(0, -1).flatMap(q => toLocal(q.lon, q.lat).map(v => +v.toFixed(1))),
}));

// Real surroundings: side roads, rivers, canals, lakes and named places
const detail = (await cached('detail.json', 'https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: { 'User-Agent': 'route-data-check' },
  body: new URLSearchParams({ data: `[out:json][timeout:60];(way["highway"](${bbox});way["natural"="water"](${bbox});relation["natural"="water"](${bbox});way["waterway"](${bbox});node["name"](${bbox}););out geom tags;` }),
})).elements;
const nearest = (x, z) => { let d = 1e9, i = 0; pts.forEach((p, k) => { const q = Math.hypot(p[0] - x, p[1] - z); if (q < d) { d = q; i = k; } }); return { d, i }; };
const flat = g => g.filter(Boolean).flatMap(q => toLocal(q.lon, q.lat).map(v => +v.toFixed(1))), within = (p, r) => { for (let i = 0; i < p.length; i += 2) if (nearest(p[i], p[i + 1]).d < r) return true; return false; };
const WIDTH = { motorway: 13, motorway_link: 7, trunk: 9, primary: 7, secondary: 7, tertiary: 5.5, unclassified: 4.5, residential: 4.2, service: 3.5, track: 3 };
const lines = [], lakes = [], signs = [];
for (const e of detail) {
  const t = e.tags ?? {}; if (e.type === 'node') {
    const [x, z] = toLocal(e.lon, e.lat), { d, i } = nearest(x, z); if (!t.name || d > 420 || !(t.amenity || t.tourism || t.place || t.leisure || t.historic) || (d > 90 && t.tourism !== 'viewpoint')) continue;
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n, i + 1)]; signs.push({ name: t.name.trim(), mr: t['name:mr'], s: i * STEP, d: Math.round(d), side: Math.sign((x - a[0]) * (b[1] - a[1]) - (z - a[1]) * (b[0] - a[0])) || 1, kind: t.tourism ?? t.amenity ?? 'place' }); continue;
  }
  if (WIDTH[t.highway] && e.geometry && !t.tunnel && !(t.bridge && NAME !== 'wai-panchgani')) {
    const p = flat(e.geometry); // drop ways that only retrace the route itself
    let on = 0; for (let i = 0; i < p.length; i += 2) if (nearest(p[i], p[i + 1]).d < 9) on++; if (on / (p.length / 2) < .7 && within(p, 700) && !hidden(nearest(p[p.length >> 2 << 1], p[(p.length >> 2 << 1) + 1]).i)) lines.push({ k: t.highway === 'track' ? 'track' : 'road', w: WIDTH[t.highway], p });
  } else if (/^(river|canal|stream)$/.test(t.waterway) && e.geometry) { const p = flat(e.geometry); if (within(p, 1900)) lines.push({ k: 'water', w: { river: 34, canal: 7, stream: 3 }[t.waterway], p }); }
  else if (t.natural === 'water') for (const g of e.geometry ? [e.geometry] : (e.members ?? []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry)) { const p = flat(g); if (p.length > 7 && within(p, 2600)) lakes.push({ name: t.name, p }); }
}

// Land cover from satellite pictures, one class per terrain cell: 1 trees, 2 shrubs, 3 grass, 4 crops, 5 built-up, 6 bare, 8 water
let wo, wr0; const wpx = (x, z) => { const [lo, la] = toLonLat(x, z); return [Math.floor((lo - wo[0]) / wr0[0]), Math.floor((la - wo[1]) / wr0[1])]; };
const { data: cov, w: [wl, wt, wr] } = await pixels('landcover', `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${ROUTE.worldcover}_Map.tif`, (o, q) => { wo = o; wr0 = q; return [...wpx(x0, z0), ...wpx(x0 + nx * CELL, z0 + nz * CELL).map(v => v + 2)]; });
const cover = new Uint8Array(nx * nz), tally = {}; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const [a, b] = wpx(x0 + i * CELL, z0 + j * CELL), v = Math.round(cov[(b - wt) * (wr - wl) + a - wl] / 10); cover[j * nx + i] = v; tally[v] = (tally[v] ?? 0) + 1; }
const buildings = seen.filter(b => { if (NAME === 'wai-panchgani') return true; const q = nearest(b.p[0], b.p[1]); return q.d < (ROUTE.tags ? 450 : 1500) && !hidden(q.i); });
writeFileSync(new URL(NAME + '-cover.dat', out), gzipSync(cover, { level: 9 })); console.log({ cover: tally, lines: lines.length, lakes: lakes.map(l => l.name), signs: signs.map(s => `${s.s} ${s.name} ${s.d}m ${s.side}`) });

const heights = new Int16Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = Math.round(demAt(x0 + i * CELL, z0 + j * CELL) * 10);
const places = ROUTE.names.map(([name, mr], i) => ({ name, mr, s: i * n * STEP }));
const real = spans.filter(q => q.k && ROUTE.titles[q.id]).map(q => ({ k: q.k, a: q.a, b: q.b, cable: q.cable, name: ROUTE.titles[q.id][0], mr: ROUTE.titles[q.id][1] }));
const extra = ROUTE.extra ? { ...ROUTE.extra, ...ROUTE.mist && { mist: ROUTE.mist.map(p => index(toLocal(...p)) * STEP) }, ...zones.length && { zones }, stops: Array.isArray(ROUTE.extra.stops) ? ROUTE.extra.stops.map(([w, name, mr]) => ({ name, mr, at: Array.isArray(w) ? index(toLocal(...w)) * STEP : w * n * STEP })) : places.map(p => ({ name: p.name, mr: p.mr, at: p.s })), spans: spans.filter(q => q.k).map(q => real.find(r => r.a === q.a) ?? { k: q.k, a: q.a, b: q.b }) } : {};
writeFileSync(new URL(NAME + '.dat', out), heights);
writeFileSync(new URL(NAME + '.json', out), JSON.stringify({
  attribution: 'Map data © OpenStreetMap contributors (ODbL). Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. Land cover: © ESA WorldCover project 2021, contains modified Copernicus Sentinel data.',
  step: STEP, grid: { x0, z0, cell: CELL, nx, nz }, places,
  road: pts.flatMap((p, i) => [+p[0].toFixed(2), +y[i].toFixed(2), +p[1].toFixed(2)]), buildings, lines, lakes, signs, ...extra,
}));
const err = y.map((v, i) => Math.abs(v - g[i])).sort((a, b) => a - b);
console.log({ km: n * STEP / 1000, from: y[0], to: y[n], grid: [nx, nz], buildings: buildings.length, roadVsGroundMedian: err[n >> 1], p95: err[Math.floor(n * .95)], max: err[n] });
