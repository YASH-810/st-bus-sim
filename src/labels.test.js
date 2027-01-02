import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES, OUTLINE } from './atlas.js';
import { STYLE, labelItems, place, shields, drawLabels, drawShields, clusters, hit, prefer, decode } from './labels.js';

const measure = (text, font) => text.length * parseFloat(font.match(/([\d.]+)px/)[1]) * .6;
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, at = () => [Math.round(rnd() * 56000), Math.round(rnd() * 45000)], many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const state = {
  cities: [['लोणावळा', 'Lonavla', 6006, 23450], ...many(43, i => [`शहर${i}`, `City ${i}`, ...at()])], districts: many(36, i => [`जिल्हा${i}`, `District ${i}`, ...at()]),
  towns: [['वाई', 'Wai', 9174, 29050], ['खोपोली', '', 5544, 23170], ['मढ', 'Madh', 2000, 20000], ...many(2500, i => [i % 9 ? `गाव${i}` : '', i % 7 ? `Town ${i}` : i % 9 ? '' : 'Only', ...at()])],
  rivers: many(60, i => [`नदी${i}`, `River ${i}`, 1 + i % 3, [...at(), 900, 300, 800, -200]]), water: many(150, i => [`तलाव${i}`, `Lake ${i}`, 3 + i, [[...at(), 300, 0, 0, 300, -300, 0]]]),
  airports: many(19, i => ['', `Airport ${i}`, ...at(), 'XXX']), dams: many(100, i => [`धरण${i}`, `Dam ${i}`, ...at()]),
};
const items = labelItems(state, ROUTES), W = 900, H = 750;
// The view as the map has it: k 1 shows the whole of HOME; (cx, cy) is the middle of the view.
const view = (k, cx, cy, w = W, h = H) => { const s = Math.min(w / 590, h / 490) * k; return { k, w, h, sx: (x, y) => [(x - cx) * s + w / 2, (y - cy) * s + h / 2] }; };
const cross = (a, b, gap = 0) => a[0] - gap < b[2] && a[2] + gap > b[0] && a[1] - gap < b[3] && a[3] + gap > b[1];

test('no two names touch, they stay on the canvas and off the pins', () => {
  for (const [w, h, max] of [[W, H, 120], [390, 370, 60]]) for (const k of [1, 3, 8, 24, 60]) for (const [cx, cy] of k === 1 ? [[281, 231]] : [[57, 233], [88, 291], [300, 150]]) {
    const v = view(k, cx, cy, w, h), groups = clusters(items.filter(i => i.kind === 'end').map(i => { const [x, y] = v.sx(i.x, i.y); return { x, y, id: i.routes[0], ids: i.routes, name: i.en }; }), 30), pins = groups.map(g => [g.x - 11, g.y - 11, g.x + 11, g.y + 11]);
    const got = place(items, { ...v, max, measure, pins }), where = `k ${k} at ${cx},${cy} on ${w}`; assert.ok(got.length > (k < 24 ? 15 : 0) && got.length <= max, `${where}: ${got.length}`);
    got.forEach((a, i) => { assert.ok(a.box[0] >= 0 && a.box[1] >= 0 && a.box[2] <= w && a.box[3] <= h, where); for (const b of got.slice(i + 1)) assert.ok(!cross(a.box, b.box, 3.99), `${where}: ${a.item.en} and ${b.item.en}`); for (const p of pins) assert.ok(!cross(a.box, p, 3.99), `${where}: ${a.item.en} on a pin`); });
    if (cx === 57 && k > 3) assert.ok(got.some(q => q.item.en === 'Khopoli'), `${where}: our town has its name`);
  }
});
test('a small drag away from the edges keeps the same names in the same places', () => {
  const two = [0, .1].map(d => place(items, { ...view(8, 300 + d, 200), max: 1000, measure }).filter(p => p.x > 250 && p.x < 650 && p.y > 250 && p.y < 500).map(p => [p.item.en, p.item.mr, ...p.lines.map(l => l.dx.toFixed(3) + l.dy.toFixed(3))].join()));
  const both = two[0].filter(q => two[1].includes(q)); assert.ok(two[0].length > 5); assert.ok(both.length >= two[0].length * .9, `${both.length} of ${two[0].length}`);
});
test('route towns are named once, in both languages, with every route', () => {
  const find = (en, mr) => items.filter(i => i.en === en || i.mr === mr);
  for (const [en, mr] of [['Khopoli', 'खोपोली'], ['Lonavala', 'लोणावळा']]) { const got = find(en, mr); assert.equal(got.length, 1, en); assert.deepEqual([got[0].rank, got[0].mr, got[0].en, got[0].routes], [0, mr, en, ['khopoli-lonavala', 'missing-link']]); }
  assert.equal(find('Wai', 'वाई').length, 1); assert.equal(find('Madh', 'मढ').length, 2, 'another Madh far away stays');
  for (const i of items.filter(q => q.rank === 0)) assert.ok(i.mr, `${i.en} has a Marathi name`);
  const bare = labelItems(null, ROUTES); assert.ok(bare.filter(i => i.kind === 'end').length === 8 && bare.every(i => i.rank === 0 || i.rank === 3));
});
test('sea and neighbours lie outside the state and inside the home view', () => {
  const rings = OUTLINE.split('Z').filter(Boolean).map(r => r.slice(1).split('L').map(p => p.split(' ').map(Number))), within = (x, y) => rings.some(r => r.reduce((on, [ax, ay], i) => { const [bx, by] = r.at(i - 1); return ay > y !== by > y && x < ax + (y - ay) * (bx - ax) / (by - ay) ? !on : on; }, false));
  const all = items.filter(i => i.rank === 3); assert.equal(all.length, 7); assert.ok(within(300, 150)); for (const i of all) assert.ok(!within(i.x, i.y) && i.x > -14 && i.x < 576 && i.y > -14 && i.y < 476, i.en);
});
test('lines of text: English from k 2, one name once, fonts, spaced districts', () => {
  const one = (item, k, more) => place([{ x: 0, y: 0, routes: [], ...item }], { k, w: 400, h: 400, sx: () => [200, 200], max: 9, measure, ...more })[0];
  const city = { rank: 1, kind: 'city', mr: 'पुणे', en: 'Pune' }, area = { rank: 2, kind: 'district', mr: 'पुणे', en: 'Pune' };
  assert.deepEqual(one(city, 1).lines.map(l => l.text), ['पुणे', 'Pune']); assert.deepEqual(one(city, 1, { pins: [[0, 0, 400, 171], [0, 208, 400, 400], [0, 0, 180, 400], [220, 0, 400, 400]] })?.lines.map(l => l.text), ['पुणे'], 'English only if it fits');
  assert.equal(one(area, 1.5).lines.length, 1); assert.equal(one(area, 2).lines.length, 2); assert.equal(one(area, 1.4), undefined); assert.equal(one(area, 8.1), undefined);
  assert.equal(one({ ...city, mr: '' }, 9).lines.length, 1); assert.equal(one({ ...city, en: '' }, 9).lines.length, 1); assert.match(one(city, 2).lines[1].font, /^bold 11\.05px/);
  const b = one({ ...area, mr: '' }, 2).box; assert.ok(Math.abs(b[2] - b[0] - (4 * 12 * .6 + 4)) < 1e-9); assert.ok(Math.abs(b[0] + b[2] - 400) < 1e-9);
  assert.equal(one({ rank: 0, kind: 'stop', mr: '', en: 'Ghat Top' }, 19), undefined); assert.ok(one({ rank: 0, kind: 'stop', mr: '', en: 'Ghat Top' }, 20)); assert.equal(one({ rank: 5, kind: 'river', mr: '', en: 'Nira' }, 3.9), undefined); assert.ok(one({ rank: 5, kind: 'dam', mr: '', en: 'Nira' }, 3));
  assert.equal(STYLE.length, 8);
});
test('rivers are named at the middle of their longest piece, lakes on their water', () => {
  const got = labelItems({ rivers: [['', 'Nira', 1, [0, 0, 100, 0]], ['नीरा', 'Nira', 2, [1000, 1000, 1000, 0, 0, 3000]]], water: [['', 'Ring', 9, [[0, 0, 1000, 0, 0, 1000, -1000, 0], [200, 200, 700, 0, 0, 600, -700, 0]]], ['', 'Ring', 4, [[500, 0, 100, 0, 0, 100]]]] }, []).filter(i => i.rank === 5);
  assert.equal(got.length, 2); assert.deepEqual([got[0].mr, got[0].x, got[0].y], ['नीरा', 20, 20]); assert.ok(got[1].x > 0 && got[1].x < 2, 'not in the hole');
});
test('clusters at 30 px', () => {
  const pin = (x, y, id, name = id) => ({ x, y, id, name }), size = l => clusters(l, 30).map(g => g.pins.length);
  assert.deepEqual(size([pin(0, 0, 'a'), pin(29, 0, 'b')]), [2]); assert.deepEqual(size([pin(0, 0, 'a'), pin(30, 0, 'b')]), [1, 1]); assert.deepEqual(size([pin(0, 0, 'a'), pin(50, 0, 'b'), pin(25, 0, 'c')]), [3], 'a chain'); assert.deepEqual(clusters([], 30), []);
  const [g] = clusters([pin(0, 0, 'a'), pin(10, 20, 'a'), { ...pin(20, 10, 'b'), ids: ['b', 'c'] }], 30); assert.deepEqual([g.x, g.y, g.ids], [10, 10, ['a', 'b', 'c']]);
});
test('hit: group, pin, name, line, and how far each reaches', () => {
  const pins = [{ x: 100, y: 100, id: 'a' }, { x: 120, y: 100, id: 'b' }, { x: 200, y: 100, id: 'c' }, { x: 235, y: 100, id: 'd' }], groups = clusters(pins, 30), box = [190, 110, 260, 140], placed = [{ item: { rank: 1, routes: [] }, box: [0, 200, 50, 220] }, { item: { rank: 0, routes: ['n', 'm'] }, box }], lines = [{ id: 'l', pts: [[0, 300], [400, 300]] }, { id: 'q', pts: [[0, 302], [200, 302], [200, 400]] }, { id: 'u', pts: [[200, 130], [300, 130]] }], all = { pins, groups, placed, lines }, go = (x, y) => hit(x, y, all);
  assert.equal(go(100, 100).group, groups[0]); assert.equal(go(141, 100).group, groups[0]); assert.equal(go(143, 100), null);
  assert.deepEqual(go(200, 122), { route: 'c' }, 'a pin before the name'); assert.deepEqual(go(219, 100), { route: 'd' }, 'the nearer pin'); assert.deepEqual(go(200, 123), { route: 'n' }, 'a name before the line');
  assert.equal(go(25, 210), null, 'a city does nothing'); assert.deepEqual(go(50, 286), { route: 'l' }); assert.equal(go(50, 285.9), null); assert.deepEqual(go(50, 303), { route: 'l' }, 'shared road: the first'); assert.deepEqual(go(200, 380), { route: 'q' }); assert.equal(hit(0, 0, {}), null);
});
test('prefer and decode', () => {
  assert.equal(prefer(['missing-link', 'khopoli-lonavala'], ROUTES), 'khopoli-lonavala'); assert.equal(prefer(['missing-link'], ROUTES), 'missing-link');
  assert.deepEqual(decode([100, 200, 50, -25, -150, 25]), [1, 2, 1.5, 1.75, 0, 2]); assert.deepEqual(decode([]), []);
});
test('road shields: from k 6, apart, off the names', () => {
  const road = [['NH 48;AH 47', [0, 50, 100, 50]], ['NH 48', [0, 50.2, 100, 50.2]], ['', [0, 20, 100, 20]]], v = { w: 1000, h: 800, sx: (x, y) => [x * 10, y * 10] }; assert.deepEqual(shields(road, { ...v, k: 5.9 }), []);
  const got = shields(road, { ...v, k: 6 }); assert.deepEqual(got.map(q => [q.ref, q.x]), [100, 300, 500, 700, 900].map(x => ['NH 48', x])); assert.equal(shields(road.slice(0, 1), { ...v, k: 6, taken: [[280, 480, 320, 520]] }).length, 4);
});
test('drawing writes every line once, moved by the offset', () => {
  const said = [], ctx = new Proxy({ letterSpacing: '0px' }, { get: (o, k) => k in o ? o[k] : (...a) => { if (k === 'fillText') said.push(a); } }), v = view(8, 88, 291), placed = place(items, { ...v, max: 50, measure });
  drawLabels(ctx, placed, 5, 6); assert.equal(said.length, placed.flatMap(p => p.lines).length); assert.deepEqual(said[0], [placed[0].lines[0].text, placed[0].x + placed[0].lines[0].dx + 5, placed[0].y + placed[0].lines[0].dy + 6]);
  drawShields(ctx, [{ ref: 'NH 48', x: 50, y: 50, box: [30, 42, 70, 58] }], 1, 0); assert.deepEqual(said.at(-1), ['NH 48', 51, 50.5]);
});
