// Builds public/map/wai-panchgani.{json,bin} from OpenStreetMap + Copernicus GLO-30.
// Raw downloads are kept in tools/cache; delete that folder to refresh them.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fromUrl } from 'geotiff';
import { CatmullRomCurve3, Vector3 } from 'three';

const START = [73.8835861, 17.9496746]; // Wai ST Stand
const END = [73.798238, 17.9233991]; // Panchgani Bus Stand
const PLACES = [
  { name: 'Wai', mr: 'वाई', lon: START[0], lat: START[1] },
  { name: 'Panchgani', mr: 'पाचगणी', lon: END[0], lat: END[1] },
];
const STEP = 4, MARGIN = 2500, CELL = 15, MAX_GRADE = 0.09;

const cache = new URL('./cache/', import.meta.url), out = new URL('../public/map/', import.meta.url);
mkdirSync(cache, { recursive: true }); mkdirSync(out, { recursive: true });
async function cached(name, url, init) {
  const f = new URL(name, cache);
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

const route = await cached('route.json', `https://router.project-osrm.org/route/v1/driving/${START};${END}?overview=full&geometries=geojson`);
const raw = route.routes[0].geometry.coordinates.map(([lon, lat]) => toLocal(lon, lat))
  .filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 2);
const curve = new CatmullRomCurve3(raw.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal');
curve.arcLengthDivisions = raw.length * 30;
const n = Math.round(curve.getLength() / STEP);
let pts = curve.getSpacedPoints(n).map(p => [p.x, p.z]);
for (let k = 0; k < 4; k++) pts = pts.map((p, i) => i && i < n ? [0, 1].map(a => (pts[i - 1][a] + 2 * p[a] + pts[i + 1][a]) / 4) : p);

const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
const x0 = Math.min(...xs) - MARGIN, z0 = Math.min(...zs) - MARGIN;
const nx = Math.ceil((Math.max(...xs) + MARGIN - x0) / CELL) + 1, nz = Math.ceil((Math.max(...zs) + MARGIN - z0) / CELL) + 1;

const tif = await (await fromUrl('https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N17_00_E073_00_DEM/Copernicus_DSM_COG_10_N17_00_E073_00_DEM.tif')).getImage();
const [ox, oy] = tif.getOrigin(), [rx, ry] = tif.getResolution();
const px = (lon, lat) => [(lon - ox) / rx - .5, (lat - oy) / ry - .5];
const [l, t] = px(...toLonLat(x0, z0)).map(v => Math.floor(v) - 3), [r, b] = px(...toLonLat(x0 + nx * CELL, z0 + nz * CELL)).map(v => Math.ceil(v) + 4);
const [dem] = await tif.readRasters({ window: [l, t, r, b] });
const dw = r - l, cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
function demAt(x, z) {
  const [fx, fy] = px(...toLonLat(x, z)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  const row = k => cr(...[-1, 0, 1, 2].map(m => dem[(j + k - t) * dw + i + m - l]), u);
  return cr(row(-1), row(0), row(1), row(2), v);
}

// Road height: smooth out 30 m DSM noise, then limit the grade from both ends and average.
const g = pts.map(p => demAt(...p)), R = 40, S = 15;
let y = g.map((_, i) => {
  let a = 0, w = 0;
  for (let k = -R; k <= R; k++) { const q = Math.exp(-k * k / (2 * S * S)); a += q * g[Math.min(n, Math.max(0, i + k))]; w += q; }
  return a / w;
});
const limit = h => { const o = [...h], m = STEP * MAX_GRADE; for (let i = 1; i <= n; i++) o[i] = Math.min(o[i - 1] + m, Math.max(o[i - 1] - m, o[i])); return o; };
const f = limit(y), rv = limit([...y].reverse()).reverse();
y = f.map((v, i) => (v + rv[i]) / 2);

const bbox = [...toLonLat(x0 + 1500, z0 + nz * CELL - 1500).reverse(), ...toLonLat(x0 + nx * CELL - 1500, z0 + 1500).reverse()];
const osm = await cached('buildings.json', 'https://overpass-api.de/api/interpreter', {
  method: 'POST', headers: { 'User-Agent': 'route-data-check' },
  body: new URLSearchParams({ data: `[out:json][timeout:50];way["building"](${bbox});out geom tags;` }),
});
const buildings = osm.elements.filter(e => e.geometry?.length > 3).map(e => ({
  h: +(parseFloat(e.tags.height) || 3.2 * (parseInt(e.tags['building:levels']) || 1 + e.id % 3)).toFixed(1),
  p: e.geometry.slice(0, -1).flatMap(q => toLocal(q.lon, q.lat).map(v => +v.toFixed(1))),
}));

const heights = new Int16Array(nx * nz);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = Math.round(demAt(x0 + i * CELL, z0 + j * CELL) * 10);
const places = PLACES.map(({ lon, lat, ...p }) => {
  const [x, z] = toLocal(lon, lat), d = pts.map(q => Math.hypot(q[0] - x, q[1] - z));
  return { ...p, s: d.indexOf(Math.min(...d)) * STEP };
});
writeFileSync(new URL('wai-panchgani.bin', out), heights);
writeFileSync(new URL('wai-panchgani.json', out), JSON.stringify({
  attribution: 'Map data © OpenStreetMap contributors (ODbL). Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.',
  step: STEP, grid: { x0, z0, cell: CELL, nx, nz }, places,
  road: pts.flatMap((p, i) => [+p[0].toFixed(2), +y[i].toFixed(2), +p[1].toFixed(2)]), buildings,
}));
const err = y.map((v, i) => Math.abs(v - g[i])).sort((a, b) => a - b);
console.log({ km: n * STEP / 1000, from: y[0], to: y[n], grid: [nx, nz], buildings: buildings.length, roadVsGroundMedian: err[n >> 1], p95: err[Math.floor(n * .95)], max: err[n] });
