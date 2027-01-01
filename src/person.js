// People: one body with bones, built in code, for the driver, players, passengers and queues.
// Feet at the origin, +Z forward, +X left, 1.7 m tall. Poses are joint angles in degrees, blended from one to the next.
import * as THREE from 'three';

const RAD = Math.PI / 180, { min, max, abs, sin, cos, exp, PI } = Math, clamp = (v, a, b) => min(b, max(a, v)), ease = t => (t = clamp(t, 0, 1)) * t * (3 - 2 * t);
// name, parent, place in the standing body
const BONES = [['hips', null, [0, .93, 0]], ['spine', 'hips', [0, 1.06, 0]], ['chest', 'spine', [0, 1.22, -.01]], ['neck', 'chest', [0, 1.45, -.02]], ['head', 'neck', [0, 1.53, -.005]],
  ...[['L', 1], ['R', -1]].flatMap(([k, s]) => [['arm' + k, 'chest', [s * .185, 1.395, -.015]], ['fore' + k, 'arm' + k, [s * .215, 1.12, -.02]], ['hand' + k, 'fore' + k, [s * .225, .875, 0]], ['leg' + k, 'hips', [s * .088, .9, 0]], ['shin' + k, 'leg' + k, [s * .092, .485, .005]], ['foot' + k, 'shin' + k, [s * .095, .085, -.01]]])];
const ID = Object.fromEntries(BONES.map(([n], i) => [n, i])), AT = Object.fromEntries(BONES.map(([n, , p]) => [n, p]));
const SKIN = 0, SHIRT = 1, LOWER = 2, HAIR = 3, SHOE = 4, EYE = 5, BELT = 6, EXTRA = 7, CAP = 8;

// Surfaces as stacks of rings [y, x, z, half width, half depth], each vertex held by one or two bones
function body(woman, seg, cap) {
  const P = [], SI = [], SW = [], Z = [], I = [], v = (x, y, z, w, zone) => { P.push(x, y, z); SI.push(ID[w[0]], ID[w[1] ?? w[0]], 0, 0); SW.push(1 - (w[2] ?? 0), w[2] ?? 0, 0, 0); Z.push(zone); return P.length / 3 - 1; };
  const loft = (rings, zone, hold, n = seg, caps = true, keep) => {
    const first = P.length / 3; for (const [y, x, z, a, b] of rings) for (let k = 0; k <= n; k++) { const t = k / n * 2 * PI, c = cos(t), s = sin(t), e = .86, px = x + a * Math.sign(c) * abs(c) ** e, pz = z + b * Math.sign(s) * abs(s) ** e; v(px, y, pz, hold(px, y, pz), zone); }
    for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < n; k++) { const a = first + r * (n + 1) + k, b = a + n + 1; if (keep && !keep(P[a * 3], P[a * 3 + 1], P[a * 3 + 2])) continue; rings[0][0] > rings.at(-1)[0] ? I.push(a, a + 1, b, a + 1, b + 1, b) : I.push(a, b, a + 1, a + 1, b, b + 1); }
    if (caps) for (const r of [0, rings.length - 1]) { const [y, x, z] = rings[r], c = v(x, y, z, hold(x, y, z), zone), up = r ? rings[0][0] < y : rings[1][0] < y; for (let k = 0; k < n; k++) { const a = first + r * (n + 1) + k; up ? I.push(a, c, a + 1) : I.push(a, a + 1, c); } }
  };
  const ball = (x, y, z, a, b, c, zone, hold, n = seg, shape = null, from = 0, to = PI) => { const m = max(4, n * .7 | 0), first = P.length / 3; for (let j = 0; j <= m; j++) for (let k = 0; k <= n; k++) { const p = from + (to - from) * j / m, t = k / n * 2 * PI; let q = [sin(p) * cos(t), cos(p), sin(p) * sin(t)]; if (shape) q = shape(q); const px = x + q[0] * a, py = y + q[1] * b, pz = z + q[2] * c; v(px, py, pz, typeof hold === 'function' ? hold(px, py, pz) : [hold], zone); if (j < m && k < n) { const i = first + j * (n + 1) + k, e = i + n + 1; I.push(i, i + 1, e, i + 1, e + 1, e); } } };
  const chain = (...names) => (x, y) => { for (let i = names.length - 1; i > 0; i--) { const j = AT[names[i]][1]; if (y < j + .045) return y < j - .045 ? [names[i]] : [names[i], names[i - 1], ease((y - j + .045) / .09)]; } return [names[0]]; };
  const trunk = (x, y) => y > 1.4 ? ['chest', 'neck', ease((y - 1.42) / .08) * .6] : y > 1.14 ? ['spine', 'chest', ease((y - 1.14) / .12)] : ['hips', 'spine', ease((y - .98) / .12)];
  const W = woman ? .93 : 1, small = max(6, seg * .6 | 0);
  const torso = (woman ? [[.94, 0, .0, .142, .108], [1.02, 0, .005, .122, .094], [1.1, 0, .008, .122, .094], [1.2, 0, .018, .142, .116], [1.28, 0, .02, .15, .122], [1.36, 0, .0, .158, .1], [1.415, 0, -.018, .125, .075], [1.45, 0, -.022, .07, .056]]
    : [[.93, 0, .002, .155, .114], [1.02, 0, .006, .15, .11], [1.12, 0, .008, .155, .112], [1.24, 0, .006, .172, .118], [1.34, 0, 0, .18, .112], [1.395, 0, -.01, .162, .094], [1.43, 0, -.018, .105, .07], [1.452, 0, -.02, .066, .062]]); loft(torso, SHIRT, trunk);
  if (!woman) { loft([[.83, 0, 0, .1, .1], [.87, 0, 0, .15, .118], [.945, 0, .002, .156, .115]], LOWER, trunk); loft([[1.43, 0, -.018, .062, .06], [1.462, 0, -.014, .06, .062], [1.45, 0, -.012, .072, .07], [1.425, 0, -.012, .082, .078]], SHIRT, trunk, small + 4, false); } // trousers top and collar
  loft([[1.42, 0, -.02, .052, .054], [1.48, 0, -.012, .047, .05], [1.55, 0, -.004, .05, .055]], SKIN, (x, y) => ['neck', 'head', ease((y - 1.47) / .08)], small, false);
  // Head: narrower jaw, flat sides, a brow and a nose
  const face = ([x, y, z]) => { const jaw = y < 0 ? 1 - .2 * ease(-y * 1.1) : 1, front = max(0, z); return [x * jaw * (1 - .06 * front), y * (y < 0 ? 1.08 : 1), z * (y < -.2 ? .94 : 1) + (abs(x) < .3 && z > .6 ? .2 * ease(1 - abs(x) / .3) * ease(1 - abs(y + .12) / .3) : 0) - .05 * ease(1 - abs(y - .12) / .18) * (front > .7 && abs(x) < .6 ? 1 : 0)]; };
  const H0 = P.length; ball(0, 1.62, .008, .08, .112, .098, SKIN, 'head', seg + 4, face); ball(0, 1.607, .1, .0115, .024, .021, SKIN, 'head', 6, ([x, y, z]) => [x * (1 - y * .45), y, z * (1 - y * .7)]); if (seg > 8) ball(0, 1.566, .0955, .022, .0062, .009, EXTRA, 'head', 8); for (const s of [1, -1]) { ball(s * .078, 1.615, -.004, .012, .03, .02, SKIN, 'head', 6); if (seg > 8) { ball(s * .029, 1.636, .088, .0135, .0085, .009, EYE, 'head', 8); ball(s * .029, 1.636, .0955, .0062, .0072, .005, HAIR, 'head', 6); ball(s * .03, 1.656, .0925, .019, .0038, .007, HAIR, 'head', 6); } }
  ball(0, 1.633, -.008, .0845, .112, .1, HAIR, 'head', seg + 2, q => q[2] > .25 && q[1] < .62 ? [q[0] * .93, q[1], q[2] * .8] : q[1] < .1 ? [q[0] * .95, q[1], q[2]] : q, 0, PI * .56); if (woman) { ball(0, 1.6, -.115, .042, .045, .034, HAIR, 'head', small); ball(0, 1.668, .103, .0045, .0045, .002, EXTRA, 'head', 5); } else if (seg > 8) ball(0, 1.579, .1, .026, .006, .011, HAIR, 'head', 8);
  if (cap) loft([[1.69, 0, -.008, .083, .1], [1.765, 0, -.008, .066, .098]], CAP, () => ['head'], seg); // Gandhi topi
  for (let i = H0 + 1; i < P.length; i += 3) P[i] -= .022;
  for (const [k, s] of [['L', 1], ['R', -1]]) {
    const arm = chain('arm' + k, 'fore' + k, 'hand' + k), shoulder = (x, y, z) => y > 1.36 ? ['arm' + k, 'chest', .55 * ease((y - 1.36) / .07)] : arm(x, y, z), X = s * .185 * W, sleeve = woman ? 1.24 : 1.17, r = W;
    loft([[1.424, X - s * .055, -.016, .03, .05], [1.41, X - s * .036, -.016, .048 * r, .062 * r], [1.38, X - s * .012, -.016, .058 * r, .064 * r], [1.34, X + s * .003, -.016, .059 * r, .061 * r], [1.28, X + s * .013, -.018, .056 * r, .057 * r], [sleeve, X + s * .024, -.02, .056 * r, .056 * r]], SHIRT, shoulder, small);
    loft([[1.3, X + s * .01, -.018, .04 * r, .042 * r], [1.2, X + s * .021, -.02, .041 * r, .042 * r], [1.12, X + s * .03, -.02, .037 * r, .038 * r], [1.05, X + s * .034, -.015, .038 * r, .039 * r], [.96, X + s * .038, -.006, .031 * r, .031 * r], [.885, X + s * .04, 0, .024, .027]], SKIN, arm, small);
    ball(X + s * .04, .835, .006, .019, .052, .036, SKIN, 'hand' + k, small); ball(X + s * .034, .785, .012, .016, .04, .03, SKIN, 'hand' + k, small); ball(X + s * .022, .84, .04, .012, .035, .013, SKIN, 'hand' + k, 6);
    if (!woman) loft([[.96, s * .03, 0, .05, .09], [.9, s * .075, 0, .082, .105], [.82, s * .09, 0, .082, .096], [.7, s * .092, .002, .072, .08], [.5, s * .093, .004, .058, .062], [.3, s * .094, -.006, .054, .058], [.1, s * .095, -.006, .052, .06]], LOWER, (x, y, z) => y > .88 ? ['leg' + k, 'hips', .2 + .8 * ease((y - .86) / .08)] : chain('leg' + k, 'shin' + k)(x, y, z));
    ball(s * .096, .042, .04, .046, .05, .132, woman ? SKIN : SHOE, 'foot' + k, seg, ([x, y, z]) => [x * (z < 0 ? .8 : 1), y < -.5 ? -.84 : y * (z > .2 ? 1 - .5 * z : 1.35), z]); if (woman) ball(s * .096, .01, .04, .05, .012, .138, SHOE, 'foot' + k, seg);
  }
  if (woman) { // sari: a skirt that follows both legs, and the end over the left shoulder
    const fold = (x, y) => { const s = ease(x / .12 + .5), leg = y > .5 ? 'leg' : 'shin', k = y > .9 ? 0 : .78 * ease((.95 - y) / .25); return s > .5 ? ['hips', leg + 'L', k * ease((s - .5) * 2.4)] : ['hips', leg + 'R', k * ease((.5 - s) * 2.4)]; };
    loft([[1.03, 0, .005, .128, .1], [.96, 0, .002, .15, .116], [.86, 0, 0, .172, .13], [.7, 0, .004, .168, .128], [.5, 0, .006, .165, .128], [.3, 0, .008, .172, .138], [.14, 0, .01, .182, .15], [.06, 0, .01, .186, .154]], LOWER, fold, seg + 6, false);
    const at = y => { let i = 1; while (i < torso.length - 1 && torso[i][0] < y) i++; const a = torso[i - 1], b = torso[i], k = clamp((y - a[0]) / (b[0] - a[0]), 0, 1); return [0, 1, 2, 3, 4].map(j => a[j] + (b[j] - a[j]) * k); }, rows = 14, across = 6, first = P.length / 3;
    for (let i = 0; i <= rows * 2; i++) for (let j = 0; j <= across; j++) { const back = i > rows, k = back ? (i - rows) / rows : i / rows, y = back ? 1.432 - k * .6 : .97 + k * .462, c = back ? .085 - k * .02 : -.1 + k * .185, x = clamp(c + (j / across - .5) * (back ? .15 : .19 - k * .04), -.15, .15), [, , z, a, b] = at(max(.94, y)), A = a + .012, e = b * (max(0, 1 - abs(x / A) ** 2.3) ** (1 / 2.3)) + .012, flare = back ? k * .035 : 0; v(x, y + (abs(k - (back ? 0 : 1)) < .01 ? .008 : 0), z + (back ? -e - flare : e), trunk(x, y), LOWER); if (i && j) { const q = first + i * (across + 1) + j, o = q - across - 1; I.push(o - 1, o, q - 1, o, q, q - 1); } }
  } else loft([[.965, 0, .003, .156, .115], [.93, 0, .003, .157, .116]], BELT, trunk, seg, false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); g.setIndex(I); g.computeVertexNormals(); g.userData.zone = Z; g.userData.shared = true;
  return g;
}
const bodies = new Map(), shape = (look, seg) => { const k = [!!look.woman, !!look.cap, seg].join(); if (!bodies.has(k)) bodies.set(k, body(!!look.woman, seg, !!look.cap)); return bodies.get(k); };
const SKINS = ['#8a5638', '#7a4a30', '#a06a48', '#6c4028'], FIXED = { [HAIR]: '#15110f', [SHOE]: '#201a17', [EYE]: '#e9e4da', [BELT]: '#1b1715', [EXTRA]: '#7a3a30', [CAP]: '#f4f1e8' };
const paintBy = (g, look, white) => { const c = new THREE.Color(), zone = g.userData.zone, out = new Float32Array(zone.length * 3); zone.forEach((z, i) => c.set(z === SKIN ? look.skin ?? SKINS[0] : z === white ? '#fff' : z === SHIRT ? look.shirt : z === LOWER ? look.lower : FIXED[z]).toArray(out, i * 3)); return new THREE.BufferAttribute(out, 3); };
export const LOOKS = { driver: { shirt: '#b08d57', lower: '#8d7046' }, conductor: { shirt: '#a8834e', lower: '#5b4a33', skin: SKINS[2] } };
const SHIRTS = ['#3a68a8', '#c9483a', '#2f7d6a', '#e0c36a', '#7b4aa0', '#d0782a', '#e9e5da', '#8fb0c9'], LOWERS = ['#2b3340', '#4b4136', '#31424f', '#5d5a52'];
// The same player always looks the same
export const lookFor = id => ({ woman: id % 3 === 2, shirt: SHIRTS[id * 5 % 8], lower: id % 3 === 2 ? SHIRTS[(id * 3 + 1) % 8] : LOWERS[id % 4], skin: SKINS[id % 4] });

// Joint angles for each pose. Bending forward, a knee and an elbow are all positive here.
const ZERO = { hipY: 0, lean: 0, twist: 0, tilt: 0, headX: 0, headY: 0, legL: 0, legR: 0, kneeL: 0, kneeR: 0, footL: 0, footR: 0, outL: 0, outR: 0, armL: 0, armR: 0, sideL: 4, sideR: 4, elbowL: 12, elbowR: 12, turnL: 0, turnR: 0 };
const bump = (p, at, w) => { let d = abs(p - at); d = min(d, 1 - d); return exp(-d * d / (w * w)); };
const THIGH = .415, SHIN = .4, FOOT = .085, legDrop = (hip, knee) => THIGH * cos(hip * RAD) + SHIN * cos((hip - knee) * RAD);
export const POSES = {
  stand: (o, { t, seed }) => { const s = sin(t * .5 + seed); Object.assign(o, { lean: 1 + sin(t * 1.7 + seed) * .5, tilt: s * 1.2, headY: sin(t * .31 + seed * 3) * 14, armL: 2 + s, armR: 2 - s, kneeL: 3, legL: 2, kneeR: 3, legR: 2 }); },
  walk: (o, { phase, v }) => {
    const sp = abs(v), run = ease((sp - 2) / 1.6), k = min(1, sp / 1.2) * (1 - run) + run * 1.35;
    for (const [s, off] of [['L', 0], ['R', .5]]) { const p = ((phase + off) % 1 + 1) % 1; o['leg' + s] = k * (23 * cos(p * 2 * PI) + 5) + run * 8; o['knee' + s] = 4 + k * (bump(p, .72, .13) * (56 + run * 30) + bump(p, .13, .09) * (13 + run * 16)); o['foot' + s] = k * (bump(p, .6, .09) * 20 - bump(p, .42, .14) * 8 - bump(p, .97, .1) * 9); const q = cos(p * 2 * PI); o['arm' + s] = -q * k * (20 + run * 14); o['elbow' + s] = 14 + k * 8 * (1 - q) / 2 + run * 68; }
    Object.assign(o, { lean: 2 + k * 2 + run * 6, twist: k * 5 * cos(phase * 2 * PI), tilt: k * 2.2 * sin(phase * 2 * PI), sideL: 5, sideR: 5 });
  },
  sit: (o, { t, seed }) => Object.assign(o, { legL: 86, legR: 86, kneeL: 82, kneeR: 82, outL: 6, outR: 6, lean: -4, armL: 17, armR: 15, elbowL: 42, elbowR: 45, turnL: 10, turnR: 10, headY: sin(t * .27 + seed * 3) * 24, headX: sin(t * .4 + seed) * 4, seated: 1 }),
  drive: (o, { steer = 0 }) => Object.assign(o, { legL: 74, legR: 72, kneeL: 62, kneeR: 54, outL: 9, outR: 5, lean: 2, armL: 52 + steer * 16, armR: 52 - steer * 16, sideL: 10, sideR: 10, elbowL: 36, elbowR: 36, turnL: 10, turnR: 10, headY: steer * 25, seated: 1 }),
  hold: (o, { t, seed }) => Object.assign(o, { outL: 7, outR: 7, kneeL: 6, kneeR: 6, legL: 3, legR: 3, armR: 160 + sin(t * 1.3 + seed) * 2, elbowR: 22, sideR: -6, armL: 4, tilt: sin(t * 1.1 + seed) * 2, headY: sin(t * .3 + seed) * 18 }),
  wave: (o, { t }) => Object.assign(o, { armR: 150, sideR: 18, elbowR: 34 + sin(t * 9) * 24, armL: 2, kneeL: 3, legL: 2, kneeR: 3, legR: 2 }),
  ticket: (o, { t }) => Object.assign(o, { armL: 26, armR: 24 + sin(t * 2.6) * 5, elbowL: 84, elbowR: 78 + sin(t * 2.6) * 10, turnL: 34, turnR: 34, headX: 16, kneeL: 3, legL: 2, kneeR: 3, legR: 2 }),
};
function apply(b, o) {
  const r = (n, x, y = 0, z = 0) => b[ID[n]].rotation.set(x * RAD, y * RAD, z * RAD);
  // Standing on the lower foot gives the rise and fall of the walk by itself
  const drop = o.seated > .5 ? THIGH + SHIN : max(legDrop(o.legL, o.kneeL), legDrop(o.legR, o.kneeR)); b[0].position.y = AT.hips[1] - (THIGH + SHIN - drop);
  r('hips', 0, o.twist, o.tilt); r('spine', o.lean * .5, -o.twist * .8, -o.tilt * .7); r('chest', o.lean * .5, -o.twist, -o.tilt * .3); r('neck', -o.lean * .4 + o.headX * .4, o.headY * .4 + o.twist * .5); r('head', -o.lean * .4 + o.headX * .6, o.headY * .6 + o.twist * .3);
  for (const [k, s] of [['L', 1], ['R', -1]]) { r('leg' + k, -o['leg' + k], 0, s * o['out' + k]); r('shin' + k, o['knee' + k]); r('foot' + k, o.seated > .5 ? o['leg' + k] - o['knee' + k] : o['foot' + k] + o['leg' + k] - o['knee' + k] - clamp(o['leg' + k] - o['knee' + k], -40, 22) * .55); r('arm' + k, -o['arm' + k], 0, s * o['side' + k]); r('fore' + k, -o['elbow' + k], -s * o['turn' + k]); r('hand' + k, 0); }
}
const stride = v => .72 + .42 * abs(v); // metres for two steps

export const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
export class Figure {
  constructor(look = LOOKS.driver, seg = 14) {
    const g = new THREE.BufferGeometry(), base = shape(look, seg); Object.assign(g.attributes, base.attributes); g.setIndex(base.index); g.setAttribute('color', paintBy(base, look)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.3);
    const bones = this.bones = BONES.map(([n]) => Object.assign(new THREE.Bone(), { name: n })); BONES.forEach(([, p, a], i) => { const o = p ? AT[p] : [0, 0, 0]; bones[i].position.set(a[0] - o[0], a[1] - o[1], a[2] - o[2]); if (p) bones[ID[p]].add(bones[i]); });
    const m = this.mesh = new THREE.SkinnedMesh(g, material); m.add(bones[0]); m.updateMatrixWorld(true); m.bind(new THREE.Skeleton(bones)); m.castShadow = m.receiveShadow = true; this.root = new THREE.Group(); this.root.add(m); this.root.visible = false;
    this.now = { ...ZERO, seated: 0 }; this.phase = 0; this.t = 0; this.seed = Math.random() * 9;
  }
  // pose: a name in POSES. v: speed over the ground in m/s, which sets the steps
  step(dt, pose, { v = 0, steer = 0, snap = false } = {}) {
    this.t += dt; this.phase += v * dt / stride(v); if (pose === 'stand' && abs(v) > .15) pose = 'walk'; const want = { ...ZERO, seated: 0 }; POSES[pose](want, { t: this.t, seed: this.seed, phase: this.phase, v, steer });
    const k = snap ? 1 : 1 - exp(-dt * (pose === 'walk' ? 16 : 8)); for (const key in want) this.now[key] += (want[key] - this.now[key]) * k; this.v = v; apply(this.bones, this.now);
  }
  dispose() { this.root.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.skeleton.dispose(); }
}
// A person frozen in one pose, for crowds. `white` leaves one part white, to be coloured per copy.
export function still(look, pose, { seg = 8, white = null, seed = 1, v = 0, phase = 0 } = {}) {
  const f = new Figure(look, seg), o = { ...ZERO, seated: 0 }; POSES[pose](o, { t: 0, seed, phase, v }); apply(f.bones, o); f.mesh.updateMatrixWorld(true); const base = shape(look, seg), n = base.attributes.position.count, p = new Float32Array(n * 3), q = new THREE.Vector3();
  for (let i = 0; i < n; i++) f.mesh.applyBoneTransform(i, q.fromBufferAttribute(base.attributes.position, i)).toArray(p, i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', paintBy(base, look, white)); g.setIndex(base.index.clone()); g.computeVertexNormals(); return g;
}
const FRAMES = 8, WAITING = [{ shirt: '#f3f1ea', lower: '#e9e4d6', cap: true, skin: SKINS[1] }, { woman: true, shirt: '#2a7d68', lower: '#c2347a' }, { shirt: '#3f6fb0', lower: '#31343c', skin: SKINS[1] }, { woman: true, shirt: '#7c1f3a', lower: '#e08a1e', skin: SKINS[2] }]; let waiting;
// For queues: standing, and the moments of a walk, for four different people
export const queue = () => waiting ??= WAITING.map(l => { const stand = still(l, 'stand'), walk = Array.from({ length: FRAMES }, (_, i) => still(l, 'walk', { v: 1.4, phase: i / FRAMES })); for (const g of [stand, ...walk]) g.userData.shared = true; return { stand, walk }; });
export const PART = { SHIRT, LOWER };
