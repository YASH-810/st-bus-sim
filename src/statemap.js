// The map of Maharashtra on one canvas: drawing, zoom, drag, pinch and taps. Labels, clusters and the hit test are in labels.js.
import { OUTLINE } from './atlas.js';
import { labelItems, place, shields, drawLabels, drawShields, clusters, hit, prefer, decode } from './labels.js';

// Map units: see tools/build-atlas.mjs. A view is its centre and k: 1 = the whole state fits, 80 = about 11 km across.
const X0 = -14, Y0 = -14, W = 590, H = 490, MAX = 80, limit = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
export const scaleOf = (k, w, h) => k * Math.min(w / W, h / H); // px a unit
// Never further than a quarter of the view past the edge of the map.
export function clampView(v, w, h) {
  const k = limit(v.k, 1, MAX), s = scaleOf(k, w, h), mx = w / s / 4, my = h / s / 4;
  return { k, x: limit(v.x, X0 + mx, X0 + W - mx), y: limit(v.y, Y0 + my, Y0 + H - my) };
}
// Zoom by f and keep the place under (px, py) where it is.
export function zoomAt(v, f, px, py, w, h) {
  const k = limit(v.k * f, 1, MAX), d = 1 / scaleOf(v.k, w, h) - 1 / scaleOf(k, w, h);
  return clampView({ k, x: v.x + (px - w / 2) * d, y: v.y + (py - h / 2) * d }, w, h);
}
// The view that shows a box [left, top, right, bottom] with room round it.
export const fitView = ([l, t, r, b], w, h, room = 1.6) => clampView({ x: (l + r) / 2, y: (t + b) / 2, k: Math.min(w / Math.max(r - l, .7), h / Math.max(b - t, .7)) / room / scaleOf(1, w, h) }, w, h);

// Ground outside the state while (or if) the shaded picture is not there, and past its edge. A rough coast is enough: the state covers the rest.
const SEA = 'M-900 90L-100 98L-26 65L-20 20L-5-14L6-14L3 28L10 70L22 118L20 165L30 200L40 212L40 232L40 290L52 345L57 385L66 413L78 440L82 462L105 511L152 644L200 900L-900 900ZM502 900L502 567L498 476L530 455L574 413L647 357L713 308L878 161L1500 -200L1500 900Z';

export function stateMap(canvas, { routes, onRoute, onView }) {
  const ctx = canvas.getContext('2d'), land = new Path2D(OUTLINE), sea = new Path2D(SEA), still = matchMedia('(prefers-reduced-motion:reduce)');
  const mine = routes.map(r => { const pts = r.line.slice(1).split('L').map(p => p.split(' ').map(Number)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return { id: r.id, pts, path: new Path2D(r.line), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; });
  // The quick route runs between the towns of a longer one. Its own pins show only when it is chosen; the town's pin serves both.
  const ends = routes.flatMap(r => r.ends.map(([name, [x, y]]) => ({ id: r.id, ids: r.quick ? [r.id] : [r.id, ...routes.filter(q => q.quick && q.ends.some(e => e[0] === name)).map(q => q.id)], quick: r.quick, name, ux: x, uy: y })));
  let w = 0, h = 0, dpr = 1, v = { x: X0 + W / 2, y: Y0 + H / 2, k: 1 }, chosen = null, want = null, raf = 0, glideRaf = 0, timer = 0;
  let base = null, roads = [], relief = null, items = labelItems(null, routes), placed = [], signs = [];

  const sx = (x, y) => { const s = scaleOf(v.k, w, h); return [w / 2 + (x - v.x) * s, h / 2 + (y - v.y) * s]; };
  const pins = () => ends.filter(e => !e.quick || e.id === chosen).map(e => { const [x, y] = sx(e.ux, e.uy); return { ...e, x, y }; });
  const measure = (text, font) => { ctx.font = font; return ctx.measureText(text).width; };
  const many = g => g.pins.length > 1 && g.ids.length > 1; // drawn as a circle with the number of routes
  function label() {
    clearTimeout(timer); timer = 0; if (!w) return;
    // Towns under one numbered circle get their names when they part; until then Mumbai and Pune need the room. The buttons and the credit keep their corners.
    const groups = clusters(pins(), 30), under = new Set(groups.filter(many).flatMap(g => g.pins.map(p => p.name)));
    const over = [...canvas.parentElement.children].filter(o => o !== canvas && o.offsetWidth).map(o => [o.offsetLeft, o.offsetTop, o.offsetLeft + o.offsetWidth, o.offsetTop + o.offsetHeight]);
    const taken = groups.map(g => { const r = many(g) ? 15 : 9; return [g.x - r, g.y - r, g.x + r, g.y + r]; }).concat(over);
    placed = place(items.filter(i => i.kind !== 'end' || !under.has(i.en)), { k: v.k, w, h, sx, max: w < 600 ? 60 : 120, measure, pins: taken });
    const s = scaleOf(v.k, w, h);
    signs = shields(roads, { k: v.k, w, h, sx, taken: [...taken, ...placed.map(p => p.box)] }).map(o => ({ ...o, ux: v.x + (o.x - w / 2) / s, uy: v.y + (o.y - h / 2) / s }));
    draw();
  }
  // While the map moves the labels go with it; new ones are chosen when it has stopped.
  const carry = (o, ux, uy) => { const [x, y] = sx(ux, uy), dx = x - o.x, dy = y - o.y; o.x = x; o.y = y; o.box = [o.box[0] + dx, o.box[1] + dy, o.box[2] + dx, o.box[3] + dy]; };
  const draw = () => { raf ||= requestAnimationFrame(paint); };
  function look(next) {
    v = next; for (const p of placed) carry(p, p.item.x, p.item.y); for (const o of signs) carry(o, o.ux, o.uy);
    clearTimeout(timer); timer = setTimeout(label, 120); onView?.(v); draw();
  }

  // The ground is drawn once when the map stops, half a view wider than needed. While it moves that picture is moved, as far as it reaches.
  let snap = null; const PAD = .25;
  function paint() {
    raf = 0; if (!w) return;
    const s = scaleOf(v.k, w, h), pw = Math.round(w * PAD), ph = Math.round(h * PAD);
    if (!timer && !glideRaf) { snap ??= { c: document.createElement('canvas') }; const { c } = snap, W2 = Math.round((w + 2 * pw) * dpr), H2 = Math.round((h + 2 * ph) * dpr); if (c.width !== W2 || c.height !== H2) { c.width = W2; c.height = H2; } Object.assign(snap, { v, s, w: w + 2 * pw, h: h + 2 * ph }); ground(c.getContext('2d'), snap.w, snap.h, s); }
    const f = snap ? s / snap.s : 0, l = f && w / 2 + (snap.v.x - v.x) * s - snap.w * f / 2, t = f && h / 2 + (snap.v.y - v.y) * s - snap.h * f / 2;
    if (f > .4 && f < 2.5 && l <= .5 && t <= .5 && l + snap.w * f >= w - .5 && t + snap.h * f >= h - .5) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.drawImage(snap.c, l, t, snap.w * f, snap.h * f); } else ground(ctx, w, h, s);
    marks();
  }
  function ground(ctx, w, h, s) {
    const k = v.k, grow = (a, b) => a + (b - a) * Math.min(1, Math.log(k) / Math.log(24));
    const line = (path, colour, width, dash) => { ctx.strokeStyle = colour; ctx.lineWidth = width / s; ctx.setLineDash(dash ? dash.map(d => d / s) : []); ctx.stroke(path); };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#f3f1ea'; ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (w / 2 - v.x * s), dpr * (h / 2 - v.y * s)); ctx.lineJoin = ctx.lineCap = 'round';
    ctx.fillStyle = '#a9d3ea'; ctx.fill(sea);
    if (relief) ctx.drawImage(relief, X0, Y0, W, H); else { ctx.fillStyle = '#e6ebcb'; ctx.fill(land); }
    // Commit B: the detail cells go here, over the base.
    if (base) {
      ctx.fillStyle = '#a9d3ea'; ctx.fill(base.water, 'evenodd'); base.rivers.forEach((p, i) => line(p, '#7fb9dc', (i + 1) * grow(.6, 1)));
      ctx.lineCap = 'butt'; line(base.edges, '#9a8fa8', 1, [5, 3]);
      const t = grow(1.2, 4), e = grow(2, 5); ctx.lineCap = 'round';
      if (k >= 3) line(base.trunk, '#b9772a', t + 1.5); line(base.trunk, '#f5b04c', t);
      line(base.express, '#9c4420', e + 1.5); line(base.express, '#e0713c', e); ctx.lineCap = 'butt';
      if (k >= 2) line(base.rail, '#55504a', k >= 6 ? 3 : 1.5); if (k >= 6) line(base.rail, '#fff', 1.5, [6, 6]);
    }
    ctx.lineCap = 'round'; line(land, '#6b5a78', 2);
    for (const r of mine) if (r.id !== chosen) { line(r.path, '#fff', 8); line(r.path, '#c8281e', 5); }
    const on = mine.find(r => r.id === chosen); if (on) { line(on.path, '#14201f', 10); line(on.path, '#ffc93c', 6); }
    ctx.setLineDash([]);
  }
  function marks() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawShields(ctx, signs); drawLabels(ctx, placed);
    for (const g of clusters(pins(), 30)) {
      ctx.beginPath(); ctx.arc(g.x, g.y, many(g) ? 13 : 7, 0, 7); ctx.fillStyle = '#c8281e'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
      if (many(g)) { ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(g.ids.length, g.x, g.y + .5); ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic'; }
    }
  }

  const stop = () => { cancelAnimationFrame(glideRaf); glideRaf = 0; };
  function glide(to, ms = 700) {
    stop(); if (still.matches) return look(to);
    const from = v, t0 = performance.now(), a = 1 / from.k, b = 1 / to.k;
    const tick = () => { const t = Math.min(1, (performance.now() - t0) / ms), e = 1 - (1 - t) ** 3, z = a * (b / a) ** e, f = Math.abs(b - a) < 1e-6 ? e : (z - a) / (b - a); glideRaf = t < 1 ? requestAnimationFrame(tick) : 0; look(t < 1 ? { k: 1 / z, x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f } : to); }; tick();
  }
  // Before the page has opened the canvas has no size: remember the place and start there. On a low map a route keeps clear of the button at the top.
  const show = (box, room) => fitView(box, w, h, room > 1 ? Math.max(room, h / Math.max(h - 124, 60)) : room);
  const goTo = (box, room) => { if (w) glide(show(box, room)); else want = [box, room]; };
  const zoom = (f, px = w / 2, py = h / 2) => glide(zoomAt(v, f, px, py, w, h), 250);

  new ResizeObserver(() => {
    const { width, height } = canvas.getBoundingClientRect(); if (!width || !height) return;
    stop(); w = width; h = height; dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    v = want ? show(...want) : clampView(v, w, h); want = null; onView?.(v); label(); if (raf) cancelAnimationFrame(raf); paint(); // at once: a new size empties the canvas
  }).observe(canvas);

  // Input
  const at = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // A tap on another place's name or dot does nothing, even a finger's width from a pin: only the pin itself is stronger.
  const other = (px, py) => placed.some(({ item, x, y, box: [l, t, r, b] }) => ![0, 2, 3].includes(item.rank) && (px >= l && px <= r && py >= t && py <= b || Math.hypot(px - x, py - y) < 7));
  const find = (px, py) => { const p = pins(), groups = clusters(p, 30); if (other(px, py) && !groups.some(g => Math.hypot(px - g.x, py - g.y) < 14)) return null; return hit(px, py, { pins: p, groups, placed, lines: mine.map(r => ({ id: r.id, pts: r.pts.map(([x, y]) => sx(x, y)) })) }); };
  const down = new Map(); let moved = false, start = null, last = null; // last = the tap before, for the double tap
  const middle = () => { const p = [...down.values()], x = p.reduce((a, q) => a + q[0], 0) / p.length, y = p.reduce((a, q) => a + q[1], 0) / p.length; return { x, y, r: p.length > 1 ? Math.max(1, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])) : 0 }; };
  canvas.addEventListener('pointerdown', e => { if (e.button) return; stop(); down.set(e.pointerId, at(e)); canvas.setPointerCapture(e.pointerId); if (down.size === 1) { moved = false; start = at(e); } else moved = true; });
  canvas.addEventListener('pointermove', e => {
    const p = at(e);
    if (!down.has(e.pointerId)) { if (e.pointerType === 'mouse') canvas.style.cursor = find(...p) ? 'pointer' : ''; return; }
    if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < 8) return;
    moved = true; canvas.style.cursor = 'grabbing'; const a = middle(); down.set(e.pointerId, p); const b = middle(), s = scaleOf(v.k, w, h);
    look(zoomAt({ k: v.k, x: v.x - (b.x - a.x) / s, y: v.y - (b.y - a.y) / s }, a.r && b.r ? b.r / a.r : 1, b.x, b.y, w, h));
  });
  const up = e => {
    if (!down.delete(e.pointerId) || down.size) return; canvas.style.cursor = '';
    if (moved || e.type === 'pointercancel') return void (last = null);
    const [px, py] = at(e), got = find(px, py), double = !got && last && e.timeStamp - last.t < 320 && Math.hypot(px - last.x, py - last.y) < 30; last = got || double ? null : { t: e.timeStamp, x: px, y: py };
    if (double) return zoom(2, px, py); if (!got) return;
    if (got.route) return onRoute(got.route);
    const g = got.group; if (new Set(g.pins.map(p => p.name)).size === 1 || g.ids.length === 1) return onRoute(prefer(g.ids, routes));
    const xs = g.pins.map(p => p.ux), ys = g.pins.map(p => p.uy), to = show([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 1.6);
    while (to.k < MAX && clusters(g.pins.map(p => ({ ...p, x: p.ux * scaleOf(to.k, w, h), y: p.uy * scaleOf(to.k, w, h) })), 30).length < 2) to.k *= 1.15;
    glide(clampView(to, w, h));
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); stop(); look(zoomAt(v, Math.exp(-limit(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * .002), ...at(e), w, h)); }, { passive: false });

  // The two files. Each stands alone: what fails is asked for again when the page opens the next time.
  const busy = {}, once = async (name, have, get) => { if (have || busy[name]) return; busy[name] = true; try { await get(import.meta.env.BASE_URL + 'state/' + name); label(); } catch { /* the map works without it */ } busy[name] = false; };
  const readState = async url => {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status); const d = await r.json();
    const add = (path, flat, close) => { path.moveTo(flat[0], flat[1]); for (let i = 2; i < flat.length; i += 2) path.lineTo(flat[i], flat[i + 1]); if (close) path.closePath(); };
    const all = lines => { const p = new Path2D(); for (const l of lines) add(p, l); return p; }, water = new Path2D(); for (const o of d.water) for (const ring of o[3]) add(water, decode(ring), true);
    const express = d.express.map(([ref, l]) => [ref, decode(l)]), trunk = d.trunk.map(([ref, l]) => [ref, decode(l)]), names = labelItems(d, routes);
    base = { water, edges: all(d.edges.map(decode)), rail: all(d.rail.map(decode)), express: all(express.map(r => r[1])), trunk: all(trunk.map(r => r[1])), rivers: [1, 2, 3].map(n => all(d.rivers.filter(r => r[2] === n).map(r => decode(r[3])))) };
    roads = [...express, ...trunk].filter(r => r[0]); items = names;
  };
  const readRelief = async url => {
    const img = new Image(); img.src = url; await img.decode();
    // Soften the edges, so the picture runs into the plain ground round it.
    const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight }), g = c.getContext('2d'), n = c.width / W * 12; g.drawImage(img, 0, 0); g.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1] of [[0, 0, n, 0], [c.width, 0, c.width - n, 0], [0, 0, 0, n], [0, c.height, 0, c.height - n]]) { const fade = g.createLinearGradient(x0, y0, x1, y1); fade.addColorStop(0, '#000'); fade.addColorStop(1, '#0000'); g.fillStyle = fade; g.fillRect(0, 0, c.width, c.height); }
    relief = c;
  };
  return {
    load() { once('state.json', base, readState); once('relief.webp', relief, readRelief); },
    zoom,
    choose(id) { chosen = id; const r = mine.find(m => m.id === id); if (r) goTo(r.box, 1.75); else goTo([X0, Y0, X0 + W, Y0 + H], 1); },
  };
}
