// Builds src/atlas.js, the route-choice map: Maharashtra's outline from OpenStreetMap plus the real line of every route.
// Run after tools/build-map.mjs: node tools/build-atlas.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const at = p => new URL(p, import.meta.url), file = at('./cache/maharashtra.json');
if (!existsSync(file)) { const r = await fetch('https://nominatim.openstreetmap.org/search?state=Maharashtra&country=India&format=json&limit=1&polygon_geojson=1&polygon_threshold=0.012', { headers: { 'User-Agent': 'route-data-check' } }); if (!r.ok) throw new Error('outline: HTTP ' + r.status); const t = await r.text(); if (!JSON.parse(t)[0]?.geojson) throw new Error('no outline'); writeFileSync(file, t); }
const px = (lon, lat) => [(lon - 72.5) * 66, (22.1 - lat) * 70], f = (v, d) => +v.toFixed(d), g = JSON.parse(readFileSync(file))[0].geojson, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p[0]).filter(p => p.length > 12);
const outline = polys.map(p => 'M' + p.map(q => px(...q).map(v => f(v, 1)).join(' ')).join('L') + 'Z').join('');
const CITIES = [['Mumbai', 'मुंबई', 72.877, 19.076], ['Pune', 'पुणे', 73.857, 18.52], ['Nashik', 'नाशिक', 73.79, 19.997], ['Nagpur', 'नागपूर', 79.088, 21.146], ['Chh. Sambhajinagar', 'छत्रपती संभाजीनगर', 75.343, 19.876], ['Kolhapur', 'कोल्हापूर', 74.243, 16.705], ['Solapur', 'सोलापूर', 75.906, 17.66], ['Ratnagiri', 'रत्नागिरी', 73.312, 16.99], ['Amravati', 'अमरावती', 77.752, 20.937], ['Nanded', 'नांदेड', 77.3, 19.14]];
const ROUTES = [
  { id: 'wai-panchgani', start: [73.8835861, 17.9496746], name: 'Pasarni Ghat', mr: 'पसरणी घाट', note: 'Hill road with hairpin bends, six stops', marks: [['Pasarni', 2900], ['Ghat Viewpoint', 5268], ["Harrison's Folly", 8200], ['Sherbaug', 10656]], go: ['Uphill: gears and momentum', 'Downhill: save your brakes'] },
  { id: 'khopoli-lonavala', start: [73.34332, 18.78562], name: 'Khopoli to Lonavala', mr: 'खोपोली ते लोणावळा', note: 'Bus stand, town, NH48, Expressway and the Missing Link, then Lonavala stand. About an hour each way', marks: [['Khopoli Phata', 2656]], go: ['From the city stand to the highway', 'Back down through the tunnels'] },
  { id: 'missing-link', quick: true, start: [73.3104, 18.79], name: 'Missing Link only', mr: 'मिसिंग लिंक', note: 'Short drive: two tunnels and Tiger Valley Bridge, non-stop. About 20 minutes', marks: [], go: ['Long climb at speed', 'Long descent'] },
];
const routes = ROUTES.map(({ start: [lon, lat], marks, ...r }) => {
  const j = JSON.parse(readFileSync(at(`../public/map/${r.id}.json`))), KY = 110574 + 1119 * Math.sin(lat * Math.PI / 180) ** 2, KX = 111320 * Math.cos(lat * Math.PI / 180), n = j.road.length / 3, pt = i => px(lon + j.road[i * 3] / KX, lat - j.road[i * 3 + 2] / KY).map(v => f(v, 3)), line = []; for (let i = 0; i < n; i += 10) line.push(pt(i).join(' ')); line.push(pt(n - 1).join(' '));
  const named = (j.spans ?? []).filter(q => q.name).map(q => [q.name, pt((q.a + q.b) >> 1)]);
  return { ...r, km: f((n - 1) * j.step / 1000, 1), ends: [0, n - 1].map((i, k) => [j.places[k].name, pt(i)]), marks: [...marks.map(([t, s]) => [t, pt(Math.round(s / j.step))]), ...named], line: 'M' + line.join('L') };
});
writeFileSync(at('../src/atlas.js'), `// Made by tools/build-atlas.mjs. Outline and roads © OpenStreetMap contributors (ODbL).\nexport const OUTLINE = ${JSON.stringify(outline)};\nexport const CITIES = ${JSON.stringify(CITIES.map(([n, m, a, b]) => [n, m, ...px(a, b).map(v => f(v, 1))]))};\nexport const ROUTES = ${JSON.stringify(routes, null, 1)};\n`);
const all = polys.flat().map(q => px(...q)); console.log({ pieces: polys.length, points: all.length, box: [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))], routes: routes.map(r => [r.id, r.km, r.ends, r.marks]) });
