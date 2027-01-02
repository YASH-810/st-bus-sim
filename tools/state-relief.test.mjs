import test from 'node:test';
import assert from 'node:assert/strict';
import { shade } from './state-relief.mjs';

const W = 9, FLAT = .62 + .46 * Math.SQRT1_2, m = v => () => v, mid = 4 * W + 4;
const ground = f => Float32Array.from({ length: W * W }, (_, q) => f(q % W, q / W | 0)); // x east, y south
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} is not ${b}`);
test('hill shading: sun in the north-west, true metres, same result in a cut-out', () => {
  near(shade(ground(() => 500), W, W, m(100), m(100))[mid], FLAT);
  const facing = shade(ground((x, y) => (x + y) * 20), W, W, m(100), m(100))[mid], away = shade(ground((x, y) => -(x + y) * 20), W, W, m(100), m(100))[mid];
  assert.ok(facing > FLAT && facing <= 1.0801 && away < FLAT && away >= .6199, `${facing} ${away}`);
  near(shade(ground((x, y) => (x + y) * 100 / Math.SQRT2), W, W, m(400), m(400))[mid], 1.08); // rises 45 degrees to the south-east after x 4: full sun
  near(shade(ground(x => x * 10), W, W, m(100), m(50))[mid], shade(ground((x, y) => y * 5), W, W, m(100), m(50))[mid]); // equal slopes although the spacing differs
  const big = ground((x, y) => Math.sin(x) * 60 + y * y * 3), cut = Float32Array.from({ length: 49 }, (_, q) => big[((q / 7 | 0) + 1) * W + q % 7 + 1]);
  near(shade(cut, 7, 7, m(100), m(100))[3 * 7 + 3], shade(big, W, W, m(100), m(100))[mid]);
});
