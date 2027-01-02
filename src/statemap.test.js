import test from 'node:test';
import assert from 'node:assert/strict';
import { clampView, fitView, scaleOf, zoomAt } from './statemap.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
test('zoom keeps the place under the pointer, and the view stays on the map', () => {
  for (const [w, h] of [[730, 446], [358, 297], [430, 304]]) {
    const v = { x: 200, y: 230, k: 6 }, px = w * .3, py = h * .7, under = o => { const s = scaleOf(o.k, w, h); return [o.x + (px - w / 2) / s, o.y + (py - h / 2) / s]; };
    const [x, y] = under(v), [x2, y2] = under(zoomAt(v, 1.7, px, py, w, h)); near(x, x2); near(y, y2);
    assert.equal(zoomAt(v, 1000, px, py, w, h).k, 80); assert.equal(zoomAt(v, .001, px, py, w, h).k, 1);
    const far = clampView({ x: -9999, y: 9999, k: 4 }, w, h), s = scaleOf(4, w, h); near(far.x - w / s / 2, -14 - w / s / 4); near(far.y + h / s / 2, 476 + h / s / 4);
    const whole = fitView([-14, -14, 576, 476], w, h, 1); near(whole.k, 1); near(whole.x, 281); near(whole.y, 231);
  }
});
