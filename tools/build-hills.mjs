// Builds public/map/<road>-far.dat: the heights of the land up to 12 km round a road, for the hills on the horizon.
// node tools/build-hills.mjs [road ...]   Reads the 60 m copy inside the public Copernicus files. Run it again when a road's grid changes.
// The file, gzipped: 5 numbers (x0, z0, cell, nx, nz) as Int32, then whole metres as Int16, each the difference from the one to its left.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fromUrl } from 'geotiff';
// Where local metres start: `start` of each road in build-map.mjs
const START = { 'wai-panchgani': [73.8835861, 17.9496746], 'khopoli-lonavala': [73.34332, 18.78562], 'tamhini-ghat': [73.3651015, 18.3976159], 'malshej-ghat': [73.690544, 19.336934], 'missing-link': [73.3104, 18.79] };
const AROUND = 12000, CELL = 60, P = 1800, open = {}; // P = pixels across one degree in the 60 m copy
const tile = (la, lo) => open[`${la},${lo}`] ??= (async () => { const t = `Copernicus_DSM_COG_10_N${la}_00_E0${lo}_00_DEM`, f = await fromUrl(`https://copernicus-dem-30m.s3.amazonaws.com/${t}/${t}.tif`); for (let i = 0; i < await f.getImageCount(); i++) { const m = await f.getImage(i); if (m.getWidth() === P) return m; } throw new Error(t + ': no 60 m copy'); })();
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(START)) {
  const g = JSON.parse(readFileSync(`public/map/${name}.json`, 'utf8')).grid, [lon, lat] = START[name], KY = 110574 + 1119 * Math.sin(lat * Math.PI / 180) ** 2, KX = 111320 * Math.cos(lat * Math.PI / 180);
  const x0 = Math.round(g.x0 - AROUND), z0 = Math.round(g.z0 - AROUND), nx = Math.ceil((g.nx * g.cell + 2 * AROUND) / CELL), nz = Math.ceil((g.nz * g.cell + 2 * AROUND) / CELL);
  // Pixel numbers counted from 0 degrees east and 90 north; a pixel's height belongs to its middle, as in build-map.mjs
  const px = x => (lon + x / KX) * P, py = z => (90 - lat + z / KY) * P, L = Math.floor(px(x0)) - 1, T = Math.floor(py(z0)) - 1, W = Math.ceil(px(x0 + nx * CELL)) + 2 - L, H = Math.ceil(py(z0 + nz * CELL)) + 2 - T, all = new Float32Array(W * H).fill(NaN);
  for (let lo = Math.floor(L / P); lo * P < L + W; lo++) for (let n = Math.floor(T / P); n * P < T + H; n++) {
    const a = Math.max(L, lo * P), b = Math.min(L + W, lo * P + P), c = Math.max(T, n * P), d = Math.min(T + H, n * P + P), [v] = await (await tile(89 - n, lo)).readRasters({ window: [a - lo * P, c - n * P, b - lo * P, d - n * P] });
    for (let j = c; j < d; j++) for (let i = a; i < b; i++) all[(j - T) * W + i - L] = v[(j - c) * (b - a) + i - a];
  }
  if (all.some(Number.isNaN)) throw new Error(name + ': a piece is missing');
  const out = new Int16Array(nx * nz), at = new Int16Array(nx * nz); let off = 0, n = 0; const near = new Int16Array(readFileSync(`public/map/${name}.dat`).buffer.slice(0));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const X = x0 + i * CELL, Z = z0 + j * CELL, fx = px(X) - L - .5, fy = py(Z) - T - .5, a = Math.floor(fx), b = Math.floor(fy), u = fx - a, v = fy - b, k = b * W + a, h = Math.round((all[k] * (1 - u) + all[k + 1] * u) * (1 - v) + (all[k + W] * (1 - u) + all[k + W + 1] * u) * v);
    at[j * nx + i] = h; out[j * nx + i] = h - (i ? at[j * nx + i - 1] : 0);
    const p = Math.round((X - g.x0) / g.cell), q = Math.round((Z - g.z0) / g.cell); if (p >= 0 && q >= 0 && p < g.nx && q < g.nz) { off += Math.abs(near[q * g.nx + p] / 10 - h); n++; }
  }
  const file = gzipSync(Buffer.concat([Buffer.from(Int32Array.of(x0, z0, CELL, nx, nz).buffer), Buffer.from(out.buffer)]), { level: 9 }); writeFileSync(`public/map/${name}-far.dat`, file);
  console.log(name, nx, 'x', nz, Math.round(file.length / 1024), 'KB, highest', at.reduce((a, b) => Math.max(a, b)), 'm, from the near map on average', (off / n).toFixed(1), 'm');
}
