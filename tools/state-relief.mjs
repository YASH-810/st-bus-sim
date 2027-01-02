// Paints public/state/relief.webp, the shaded picture of Maharashtra, from Copernicus GLO-90 heights and ESA WorldCover.
// Imported by tools/build-state.mjs. Alone: node -e "import('./tools/state-relief.mjs').then(m => m.default())"
// Downloads are kept in tools/cache as state-relief-*; a second run needs no network.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fromUrl } from 'geotiff';
import sharp from 'sharp';

const cache = new URL('./cache/', import.meta.url), out = new URL('../public/state/', import.meta.url);
const LON = 72.5, LAT = 22.1, KX = 66, KY = 70; // map units, as in src/atlas.js
const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), mix = (a, b, t) => a + (b - a) * t;
const WATER = hex('#a9d3ea'), FADE = hex('#f3f1ea'), TREES = hex('#c3dbae'), GRASS = hex('#e4e9cb');
// WorldCover classes. Wetland is painted as grass and mangrove as trees: the document names no colour for them.
const COVER = { 10: TREES, 20: hex('#d9e3bd'), 30: GRASS, 40: hex('#f1efdc'), 50: hex('#dedad3'), 60: hex('#e9e2d0'), 90: GRASS, 95: TREES };
const TINT = [[0, '#e6f0d8'], [300, '#f2eed6'], [600, '#eadfbd'], [1000, '#dcc8a0'], [1600, '#c9ad85']].map(([h, c]) => [h, hex(c)]);
function tint(h) {
  const i = TINT.findIndex(t => h < t[0]); if (i === 0) return TINT[0][1]; if (i < 0) return TINT.at(-1)[1];
  const [a, c] = TINT[i - 1], [b, d] = TINT[i]; return c.map((v, k) => mix(v, d[k], (h - a) / (b - a)));
}

// Tiles are read whole, in the smallest copy that is fine enough, so neighbours share one grid and pictures meet.
const name = (lat, lon) => `N${String(lat).padStart(2, '0')}${lon < 0 ? 'W' : 'E'}${String(Math.abs(lon)).padStart(3, '0')}`;
const DEM = { id: 'dem', deg: 1, full: 1200, type: Int16Array, scale: 10, half: .5 / 1200, seaIfMissing: true, // decimetres. Its points sit on the corner of a cell, not the middle
  url: n => { const f = `Copernicus_DSM_COG_30_${n.slice(0, 3)}_00_${n.slice(3)}_00_DEM`; return `https://copernicus-dem-90m.s3.amazonaws.com/${f}/${f}.tif`; } };
const LAND = { id: 'cover', deg: 3, full: 36000, type: Uint8Array, scale: 1, half: 0,
  url: n => `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${n}_Map.tif` };
async function tile(...a) { // a dropped line is tried five times more, then stops the run
  for (let k = 0; ; k++) try { return await fetchTile(...a); } catch (e) { if (k === 5) throw e; console.log('again:', name(a[1], a[2]), e.message); await new Promise(r => setTimeout(r, 3000 * (k + 1))); }
}
async function fetchTile(src, lat, lon, n) {
  const file = new URL(`state-relief-${src.id}-${name(lat, lon)}-${n}.gz`, cache);
  if (!existsSync(file)) {
    const url = src.url(name(lat, lon)), head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(60000) });
    let data;
    if (head.status === 404 && src.seaIfMissing) data = new src.type(n * n);
    else {
      if (!head.ok) throw new Error(`${url}: HTTP ${head.status}`);
      const res = src.deg / (n - .5), [d] = await (await fromUrl(url)).readRasters({ bbox: [lon, lat, lon + src.deg, lat + src.deg], resX: res, resY: res }); // a hair coarser than the copy we want, or geotiff takes the next finer one
      if (d.length !== n * n) throw new Error(`${url}: ${d.length} values, expected ${n * n}`);
      data = src.type.from(d, v => { if (!Number.isFinite(v)) throw new Error(`${url}: bad value`); return Math.round(v * src.scale); });
    }
    mkdirSync(cache, { recursive: true });
    const part = new URL(file.href + '.part'); writeFileSync(part, gzipSync(Buffer.from(data.buffer))); renameSync(part, file);
    console.log('fetched', name(lat, lon), src.id, head.status === 404 ? '(sea)' : '');
  }
  const b = gunzipSync(readFileSync(file)); return new src.type(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
// A reader at(i, j) over all tiles that touch the box; i counts east from longitude 0, j south from latitude 90.
async function grid(src, [w, s, e, n], perDeg) {
  let size = src.full; while (size / 2 >= perDeg * src.deg && Number.isInteger(size / 2)) size /= 2;
  const d = src.deg, near = 2 * d / size, first = v => Math.floor(v / d), jobs = [], tiles = new Map();
  for (let la = first(s - near); la <= first(n + near); la++) for (let lo = first(w - near); lo <= first(e + near); lo++) jobs.push([la, lo]);
  await Promise.all([0, 1].map(async () => { for (let q; q = jobs.shift();) tiles.set(q.join(), await tile(src, q[0] * d, q[1] * d, size)); })); // two at a time
  const at = (i, j) => {
    const lo = Math.floor(i / size), jj = 90 / d * size - 1 - j, la = Math.floor(jj / size), t = tiles.get(la + ',' + lo); if (!t) throw new Error(`${src.id}: no tile for ${la * d}, ${lo * d}`); return t[(size - 1 - (jj - la * size)) * size + i - lo * size];
  };
  return { at, per: size / d };
}

// Light from the north-west, 45 degrees up, on heights x 4. dx and dy(row) are the true metres between points. 0.62 dark .. 1.08 bright.
export function shade(h, w, rows, dx, dy, up = 4) {
  const o = new Float32Array(w * rows).fill(.62 + .46 * Math.SQRT1_2);
  for (let j = 1; j < rows - 1; j++) for (let i = 1; i < w - 1; i++) {
    const q = j * w + i, H = (a, b) => h[q + b * w + a];
    const east = up * (H(1, -1) + 2 * H(1, 0) + H(1, 1) - H(-1, -1) - 2 * H(-1, 0) - H(-1, 1)) / 8 / dx(j), south = up * (H(-1, 1) + 2 * H(0, 1) + H(1, 1) - H(-1, -1) - 2 * H(0, -1) - H(1, -1)) / 8 / dy(j);
    o[q] = .62 + .46 * Math.max(0, (Math.SQRT1_2 + (east + south) / 2) / Math.hypot(1, east, south));
  }
  return o;
}

// 255 inside Maharashtra, 0 outside
async function mask([x0, y0, x1, y1], w, h) {
  const g = JSON.parse(readFileSync(new URL('maharashtra.json', cache)))[0].geojson, polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const d = polys.flat().map(r => 'M' + r.map(([lon, lat]) => `${(((lon - LON) * KX - x0) / (x1 - x0) * w).toFixed(2)} ${(((LAT - lat) * KY - y0) / (y1 - y0) * h).toFixed(2)}`).join('L') + 'Z').join('');
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%"/><path fill="#fff" fill-rule="evenodd" d="${d}"/></svg>`)).extractChannel(0).raw().toBuffer();
}

// Paints one box [x0, y0, x1, y1] in map units, w x h pixels. 'pad' extra pixels on every side are used for the shading and then cut off.
export async function paint(box, w, h, pad = 2) {
  const ux = (box[2] - box[0]) / w, uy = (box[3] - box[1]) / h, W = w + 2 * pad, Hh = h + 2 * pad, big = [box[0] - pad * ux, box[1] - pad * uy, box[2] + pad * ux, box[3] + pad * uy];
  const lon = x => LON + x / KX, lat = y => LAT - y / KY, deg = [lon(big[0]), lat(big[3]), lon(big[2]), lat(big[1])], per = Math.max(KX / ux, KY / uy);
  const dem = await grid(DEM, deg, per), land = await grid(LAND, deg, per * 2), inside = await mask(big, W, Hh); // finer land cover, averaged below
  const heights = new Float32Array(W * Hh), rgb = Buffer.alloc(w * h * 3);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const fx = (lon(big[0] + (i + .5) * ux) + DEM.half) * dem.per - .5, fy = (90 - lat(big[1] + (j + .5) * uy) + DEM.half) * dem.per - .5, a = Math.floor(fx), b = Math.floor(fy);
    heights[j * W + i] = mix(mix(dem.at(a, b), dem.at(a + 1, b), fx - a), mix(dem.at(a, b + 1), dem.at(a + 1, b + 1), fx - a), fy - b) / DEM.scale;
  }
  const rad = j => lat(big[1] + (j + .5) * uy) * Math.PI / 180;
  const light = shade(heights, W, Hh, j => ux / KX * 111320 * Math.cos(rad(j)), j => uy / KY * (110574 + 1119 * Math.sin(rad(j)) ** 2));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const q = (j + pad) * W + i + pad, c = [0, 0, 0]; let wet = 0;
    for (let m = 0; m < 9; m++) {
      const v = land.at(Math.floor(lon(box[0] + (i + (m % 3 + .5) / 3) * ux) * land.per), Math.floor((90 - lat(box[1] + (j + ((m / 3 | 0) + .5) / 3) * uy)) * land.per));
      if (v === 80 || v === 0) { wet++; continue; } // 0 = no data, only far out at sea
      const k = COVER[v]; if (!k) throw new Error('unknown land cover ' + v); for (let n = 0; n < 3; n++) c[n] += k[n];
    }
    const t = tint(heights[q]), out = .6 * (1 - inside[q] / 255), sea = heights[q] < 2;
    for (let n = 0; n < 3; n++) {
      const ground = wet < 9 ? mix(mix(c[n] / (9 - wet), t[n], .25) * light[q], FADE[n], out) : 0;
      rgb[(j * w + i) * 3 + n] = Math.max(0, Math.min(255, Math.round(mix(ground, sea ? WATER[n] : mix(WATER[n], FADE[n], out), wet / 9))));
    }
  }
  return { rgb, heights, w, h, pad };
}
export const STATE = { box: [-14, -14, 576, 476], w: 2360, h: 1960 };

export default async function relief() {
  const { rgb, w, h } = await paint(STATE.box, STATE.w, STATE.h), file = new URL('relief.webp', out);
  const webp = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 60, effort: 6 }).toBuffer();
  if (webp.length > 350 * 1024) throw new Error(`relief.webp is ${webp.length} bytes, over the 350 KB limit`);
  mkdirSync(out, { recursive: true }); writeFileSync(file, webp); console.log('relief.webp', webp.length, 'bytes'); return webp.length;
}
