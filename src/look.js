// Graphics levels 1 and 2, and the wet road of level 5: extra scenery and realistic surfaces for World. Level 0 never touches this file's output.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint, rng } from './world.js';

// Shared by every upgraded surface. main.js fills these in once per frame.
export const U = { uNight: { value: 0 }, uWet: { value: 0 }, uMirror: { value: 0 }, uTime: { value: 0 }, tRefl: { value: null }, uRefl: { value: new THREE.Matrix4() }, uPlane: { value: new THREE.Vector4(0, 1, 0, 0) }, tGrain: { value: null } };

// Tiling noise, 0 to 1
function noise(seed, f) { const r = rng(seed), g = Float32Array.from({ length: f * f }, r), s = t => t * t * (3 - 2 * t); return (u, v) => { const x = (u - Math.floor(u)) * f, y = (v - Math.floor(v)) * f, i = x | 0, j = y | 0, a = s(x - i), b = s(y - j), q = (m, n) => g[(n % f) * f + m % f]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; }; }
const fbm = (seed, f, n = 5) => { const o = Array.from({ length: n }, (_, i) => noise(seed + i, f << i)); return (u, v) => { let a = 0, w = .5, t = 0; for (const k of o) { a += k(u, v) * w; t += w; w *= .55; } return a / t; }; };
// Colour, normal and roughness all come from one height function, so cracks and joints line up. `metres` is the tile size, `depth` the relief.
function surface(N, metres, depth, height, look) {
  const H = new Float32Array(N * N), C = new Uint8Array(N * N * 4), M = new Uint8Array(N * N * 4), R = new Uint8Array(N * N * 4), k = depth / (metres / N) / 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] = height(x / N, y / N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, q = i * 4, at = (a, b) => H[((y + b + N) % N) * N + (x + a + N) % N], dx = (at(-1, 0) - at(1, 0)) * k, dy = (at(0, -1) - at(0, 1)) * k, l = Math.hypot(dx, dy, 1), cavity = Math.max(.45, Math.min(1, 1 - ((at(-3, 0) + at(3, 0) + at(0, -3) + at(0, 3)) / 4 - H[i]) * 2.2));
    const { c, r, mask = 0 } = look(H[i], x / N, y / N); for (let a = 0; a < 3; a++) C[q + a] = 255 * Math.min(1, c[a] * cavity); C[q + 3] = 255;
    M[q] = 127.5 + 127.5 * dx / l; M[q + 1] = 127.5 + 127.5 * dy / l; M[q + 2] = 127.5 + 127.5 / l; M[q + 3] = 255; R[q] = 255 * mask; R[q + 1] = 255 * r; R[q + 2] = 0; R[q + 3] = 255;
  }
  const tex = (d, srgb) => { const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { map: tex(C, true), normalMap: tex(M), roughnessMap: tex(R) };
}
const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const HEAD = `varying vec3 vW; uniform float uNight, uWet, uMirror, uTime; uniform sampler2D tGrain, tRefl; uniform mat4 uRefl; uniform vec4 uPlane;
float hash(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}`;
// Road, shoulder and hillside are textured by world position, so nothing stretches. `road` adds paint, puddles and the mirror.
function groundMaterial(t, scale, { road, lanes = 2, ...opts } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, ...opts }); if (road) m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, { tC: { value: t.map }, tN: { value: t.normalMap }, tR: { value: t.roughnessMap } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD} uniform sampler2D tC,tN,tR; float puddle=0.,damp=0.,line=0.; vec2 nT;`)
      .replace('#include <map_fragment>', `vec2 q=vW.xz/${scale.toFixed(2)}; vec3 big=texture2D(tGrain,vW.xz/47.).rgb, mid=texture2D(tGrain,vW.zx/9.3).rgb;
        vec3 near=texture2D(tC,q).rgb; diffuseColor.rgb*=mix(near,texture2D(tC,q*.23+.37).rgb,.35)*(.72+.56*big.r)*(.85+.3*mid.g); nT=texture2D(tN,q).xy*2.-1.;
        ${road ? `float u=vUv.x, v=vUv.y*9., wear=.35+.65*smoothstep(.3,.62,mid.r), px=fwidth(u)*.7;
        diffuseColor.rgb*=1.-.22*(exp(-pow((u-.24)*16.,2.))+exp(-pow((u-.4)*16.,2.))+exp(-pow((u-.62)*16.,2.))+exp(-pow((u-.78)*16.,2.))); // tyre tracks
        float edge=min(u,1.-u); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.135,.08),smoothstep(.07,.0,edge)*.75*big.g+smoothstep(.62,.8,mid.b)*.12); // dust from the shoulder
        line=max(smoothstep(.008+px,.008,abs(edge-.042)),smoothstep(.006+px,.006,abs(fract(u*${lanes}.+.5)-.5)/${lanes}.)*step(.09,edge)*step(fract(v/9.),.4)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.54,.47),line*wear);
        damp=uWet; puddle=uWet*smoothstep(.53,.62,texture2D(tGrain,vW.xz/13.).r*.72+.2*smoothstep(.2,.03,edge)+.1*mid.g);` : 'damp=uWet;'}
        diffuseColor.rgb*=mix(1.,.5,damp)*mix(1.,.55,puddle);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=mix(mix(texture2D(tR,q).g,${road ? '.38' : '.75'},damp),.05,puddle);`)
      .replace('#include <normal_fragment_maps>', `vec2 rip=vec2(0.); ${road ? `if(puddle>.05&&length(vViewPosition)<35.){vec2 g=vW.xz*3.5;for(int i=0;i<2;i++){vec2 c=floor(g)+float(i)*vec2(.5),f=fract(g+float(i)*.5)-.5;float h=hash(c+float(i)*17.),a=fract(uTime*.9+h);f-=(vec2(h,hash(c+3.))-.5)*.5;float d=length(f);rip+=f/max(d,.01)*sin((d-a*.5)*50.)*smoothstep(.06,.0,abs(d-a*.5))*(1.-a);}}` : ''}
        vec2 tilt=nT*mix(mix(1.,.5,damp),.03,puddle)+rip*.12*puddle; normal=normalize(normal+(viewMatrix*vec4(tilt.x,0.,tilt.y,0.)).xyz*faceDirection);`)
      .replace('#include <opaque_fragment>', `${road ? `if(uMirror>0.){ // level 5: the mirrored scene, sharp in puddles and smeared towards the viewer on damp tar
          vec4 r=uRefl*vec4(vW,1.); vec2 uv=r.xy/r.w+tilt*.05; float far=length(vViewPosition), off=abs(dot(uPlane.xyz,vW)+uPlane.w); vec3 V=normalize(vViewPosition);
          float fres=.03+.97*pow(1.-clamp(dot(normal,V),0.,1.),4.), blur=(1.-puddle)*.035; vec3 c=vec3(0.); for(int i=0;i<5;i++) c+=texture2D(tRefl,clamp(uv+vec2((hash(gl_FragCoord.xy+float(i))-.5)*.25,float(i)-2.)*blur,.002,.998)).rgb*.2;
          float k=uMirror*mix(.3*damp,.95,puddle)*fres*smoothstep(110.,45.,far)*smoothstep(1.6,.3,off)*(1.-line*.5); outgoingLight=mix(outgoingLight,min(c,vec3(3.)),clamp(k,0.,.85)); }` : ''}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'ground' + !!road + lanes; return m;
}

export function surfaces(world) {
  const a = fbm(1, 8), b = noise(9, 128), c = noise(12, 64), d = fbm(31, 4), e = fbm(41, 6, 6), f = noise(55, 96), g = fbm(61, 5, 6), rnd = fbm(71, 4, 6), rnd2 = fbm(81, 4, 6), rnd3 = fbm(91, 8, 5), N = 256, gd = new Uint8Array(N * N * 4), stretch = (v, k = 2.2) => Math.min(1, Math.max(0, (v - .5) * k + .5));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const q = (y * N + x) * 4; gd[q] = 255 * stretch(rnd(x / N, y / N)); gd[q + 1] = 255 * stretch(rnd2(x / N, y / N)); gd[q + 2] = 255 * stretch(rnd3(x / N, y / N)); gd[q + 3] = 255; }
  const gt = U.tGrain.value = new THREE.DataTexture(gd, N, N); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.magFilter = THREE.LinearFilter; gt.minFilter = THREE.LinearMipmapLinearFilter; gt.generateMipmaps = true; gt.needsUpdate = true;
  const tar = surface(512, 2.4, .012, (u, v) => { const crack = Math.abs(a(u, v) - .5); return .35 * b(u, v) + .4 * c(u, v) + .25 * f(u, v) - (crack < .006 ? .55 : 0); }, h => ({ c: mix3([.2, .2, .21], [.43, .42, .41], step(.3, .8, h)), r: .95 - .15 * h }));
  const soil = surface(512, 3, .05, (u, v) => d(u, v) * .6 + Math.max(0, f(u, v) - .55) * .9, (h, u, v) => ({ c: mix3(mix3([.36, .25, .16], [.6, .45, .31], h), [.56, .45, .34], step(.66, .9, f(u, v))), r: .95 }));
  const turf = surface(512, 5, .12, (u, v) => e(u, v) * .6 + b(u * 2, v) * .4, (h, u, v) => ({ c: mix3([.5, .48, .38], [1, 1, .92], step(.25, .7, h)).map(x => x * (.85 + .3 * g(u, v))), r: 1 }));
  // One storey of painted plaster, 3.2 m wide and 3.3 m high: floor band, window recess, frame, sill and sunshade
  const box = (u, v, x0, x1, y0, y1) => u > x0 && u < x1 && v > y0 && v < y1, glass = (u, v) => box(u, v, .31, .69, .34, .7) && Math.abs(u - .5) > .012 && Math.abs(v - .56) > .01;
  const wall = surface(512, 3.2, .09, (u, v) => (box(u, v, .25, .75, .74, .775) ? .95 : box(u, v, .26, .74, .29, .32) ? .85 : v > .96 ? .8 : glass(u, v) ? .05 : box(u, v, .29, .71, .32, .72) ? .3 : .5) + (glass(u, v) ? 0 : .07 * g(u, v) + .02 * f(u, v)), (h, u, v) => {
    if (glass(u, v)) return { c: [.1, .13, .15], r: .08, mask: 1 }; if (box(u, v, .29, .71, .32, .72)) return { c: [.34, .24, .17], r: .6 };
    const run = step(.5, .75, noiseRun(u, v)) * (v < .29 ? step(0, .29, v) : .25), damp = step(.18, 0, v) * .35; return { c: mix3([.86, .85, .82], [.42, .38, .33], Math.min(.8, run * .6 + damp + .2 * g(u, v))), r: .9 };
  });
  const plaster = (map, opts = {}) => { const m = new THREE.MeshStandardMaterial({ ...map, roughness: 1, normalScale: new THREE.Vector2(1, 1), ...opts }); m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD).replace('#include <color_fragment>', '#include <color_fragment>\nvec3 big=texture2D(tGrain,vec2(vW.x+vW.z,vW.y)/17.).rgb; diffuseColor.rgb*=(.62+.55*big.r)*mix(vec3(1.),vec3(.8,.78,.66),smoothstep(.55,.9,big.g))*mix(1.,.72,uWet);')
      .replace('#include <emissivemap_fragment>', `float lit=texture2D(roughnessMap,vRoughnessMapUv).r, id=hash(floor(vMapUv)*3.7+floor(vColor.rg*97.)); totalEmissiveRadiance+=lit*step(.52,id)*uNight*mix(vec3(1.7,.95,.38),vec3(1.5,1.25,.8),step(.85,id))*(.5+.9*hash(vec2(id,2.)));`);
  }; m.customProgramCacheKey = () => 'plaster'; return m; };
  // Trees: rounder light, leafy speckle and a soft edge instead of flat facets
  const tree = new THREE.MeshLambertMaterial({ vertexColors: true }); tree.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float crown;').replace('#include <beginnormal_vertex>', 'crown=smoothstep(2.1,2.7,position.y); vec3 objectNormal=normalize(mix(normal,normalize((position-vec3(0.,3.3,0.))*vec3(1.,1.3,1.)),crown*.75));').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position+instanceMatrix[3].xyz*.37;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float crown;\n' + HEAD).replace('#include <color_fragment>', `#include <color_fragment>\nvec3 fa=abs(normalize(cross(dFdx(vW),dFdy(vW)))); vec2 tq=fa.x>max(fa.y,fa.z)?vW.zy:fa.y>fa.z?vW.xz:vW.xy; float leaf=texture2D(tGrain,tq*.33).b, big=texture2D(tGrain,tq*.085+.4).r, fine=texture2D(tGrain,tq*.9+.2).b;
      float rim=1.-abs(dot(normalize(vNormal),normalize(vViewPosition))); if(crown>.5&&leaf*.6+fine*.4<.2+.3*smoothstep(.45,1.,rim)) discard; diffuseColor.rgb*=mix(1.,(.35+.75*leaf+.35*fine)*(.7+.6*big),crown)*mix(1.,.8,uWet);`); }; tree.customProgramCacheKey = () => 'tree';
  return { tree, lane: groundMaterial(tar, 2.4, { side: THREE.DoubleSide, color: '#c9c2b4', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), tar: groundMaterial(tar, 2.4, { road: true }), tar4: groundMaterial(tar, 2.4, { road: true, lanes: 4 }), verge: groundMaterial(tar, 2.4, { side: THREE.DoubleSide, color: '#cfccc4' }), dirt: groundMaterial(soil, 3, { side: THREE.DoubleSide }), ground: groundMaterial(turf, 5, { vertexColors: true }), wall: plaster(wall, { vertexColors: true, side: THREE.DoubleSide }) };
}
const runs = noise(77, 48); function noiseRun(u, v) { return runs(u, v * .06); }

// ---- Level 1: scenery
const box = (w, h, d, x, y, z, c, ry = 0) => paint(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), c);
const noUv = g => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }, merge = l => mergeGeometries(l.map(noUv));
function kit() {
  const r = rng(5), blades = [], P = [], C = [], lo = new THREE.Color('#8a9a4c'), hi = new THREE.Color('#d2cf86');
  for (let i = 0; i < 9; i++) { const a = r() * 6.3, x = (r() - .5) * .7, z = (r() - .5) * .7, h = .2 + r() * .3, w = .035, lx = Math.cos(a) * h * .45, lz = Math.sin(a) * h * .45; P.push(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, x + Math.sin(a) * w, 0, z - Math.cos(a) * w, x + lx, h, z + lz); const t = P.slice(-9); P.push(...t.slice(3, 6), ...t.slice(0, 3), ...t.slice(6)); /* same blade seen from behind */ for (const c of [lo, lo, hi, lo, lo, hi]) C.push(c.r, c.g, c.b); }
  const grass = new THREE.BufferGeometry(); grass.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); grass.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); grass.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const lump = (geo, k, sy, c) => { const p = geo.attributes.position; for (let j = 0; j < p.count; j++) { const f = 1 + k * Math.sin(p.getX(j) * 5.3 + 1) * Math.cos(p.getZ(j) * 4.7 + p.getY(j) * 3); p.setXYZ(j, p.getX(j) * f, p.getY(j) * f * sy, p.getZ(j) * f); } geo.computeVertexNormals(); return paint(geo, c); };
  const bush = merge([lump(new THREE.IcosahedronGeometry(.55, 2), .25, .75, '#4d6a2e').translate(0, .3, 0), lump(new THREE.IcosahedronGeometry(.4, 2), .3, .8, '#6b7d38').translate(.45, .24, .2), lump(new THREE.IcosahedronGeometry(.36, 2), .3, .8, '#58702f').translate(-.3, .22, .35)]);
  const rock = noUv(lump(new THREE.DodecahedronGeometry(.4, 1), .3, .65, '#7d6f60'));
  const pole = merge([paint(new THREE.CylinderGeometry(.1, .15, 8.4, 8).translate(0, 4, 0), '#a5a19a'), box(1.9, .1, .1, 0, 7.7, 0, '#5c5f60'), ...[-.85, 0, .85].map(x => paint(new THREE.CylinderGeometry(.045, .07, .2, 8).translate(x, 7.85, 0), '#e9e4d8'))]);
  const lamp = merge([paint(new THREE.CylinderGeometry(.055, .09, 6.2, 8).translate(0, 3, 0), '#6b7072'), paint(new THREE.CylinderGeometry(.035, .04, 1.9, 6).rotateZ(1.35).translate(-.9, 6.25, 0), '#6b7072'), box(.7, .1, .24, -2, 6.45, 0, '#4b4f51')]);
  const bend = merge([box(.07, 2.1, .07, 0, 1, 0, '#777b7c'), paint(new THREE.CylinderGeometry(.52, .52, .03, 3).rotateX(Math.PI / 2).translate(0, 2.25, -.05), '#c22219'), paint(new THREE.CylinderGeometry(.37, .37, .034, 3).rotateX(Math.PI / 2).translate(0, 2.25, -.055), '#f3efe2'), box(.07, .3, .04, 0, 2.2, -.06, '#16181a')]);
  return { grass, bush, rock, pole, lamp, bend };
}
const SPAN = 50, SEG = 100;
export class Scenery {
  constructor(world) {
    this.w = world; this.root = new THREE.Group(); world.root.add(this.root); this.segs = new Map(); this.kit = kit(); this.count = 0; this.lamps = [];
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }); this.leaf = new THREE.MeshLambertMaterial({ vertexColors: true }); this.wire = new THREE.LineBasicMaterial({ color: '#23272a' });
    this.glow = new THREE.MeshBasicMaterial({ color: '#8d8b80' }); const m = world.map, far = s => Math.min(s, m.length - s);
    for (let s = 24; s < m.length - 12; s += 32) if ((far(s) < 900 || m.kindAt(s) === 1) && m.kindAt(s) !== 2 && !this.busy(s, 9)) { const h = m.at(s).half, p = m.at(s, h - .1); this.lamps.push({ s, p: new THREE.Vector3(p.x, p.y + 6.3, p.z) }); }
    this.town(); this.ridges();
  }
  busy(s, r) { return this.w.map.yard(s) > 0 || this.w.map && (this.w.stops ?? []).some(q => Math.abs(q.s - 4 - s) < r); }
  inst(geo, mat, list, parent, shadow) { if (!list.length) return; const o = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((x, i) => { o.setMatrixAt(i, x.m ?? x); if (x.c) o.setColorAt(i, x.c); }); o.castShadow = !!shadow; o.receiveShadow = true; o.computeBoundingSphere(); parent.add(o); this.count += list.length; return o; }

  // 100 m of roadside, built a little per frame as the bus comes near and dropped when it is far away
  *seg(k) {
    const m = this.w.map, r = rng(900 + k), g = new THREE.Group(), d = new THREE.Object3D(), c = new THREE.Color(), L = { grass: [], bush: [], rock: [], pole: [], lamp: [], bend: [] }, s0 = k * SEG;
    const put = (key, x, y, z, ry, sc, sy = sc, tint) => { d.position.set(x, y, z); d.rotation.set(0, ry, 0); d.scale.set(sc, sy, sc); d.updateMatrix(); L[key].push({ m: d.matrix.clone(), c: tint?.clone() }); };
    const open = new Map(), clear = (s, sd) => { const key = Math.round(s / 8) * sd || .5; if (!open.has(key)) { const q = m.at(s), p = m.at(s, sd * (q.half + 9)); open.set(key, !m.kind[q.i] && !m.legs(p.x, p.z).slice(1).some(l => l.d < l.half + 11)); } return open.get(key); };
    const edge = Math.min(s0, m.length - s0) < 900, n = edge ? 900 : 1700;
    for (let i = 0; i < n; i++) {
      if (i % 12 === 0) yield;
      const s = s0 + r() * SEG, sd = r() < .5 ? 1 : -1, off = 1.7 + r() ** 2.2 * 15, p0 = m.at(Math.min(s, m.length - 1)), p = m.at(s, sd * (p0.half + off)); if (sd > 0 && this.busy(s, 9)) continue;
      const t = r(); if (!clear(s, sd) || !this.w.free(p.x, p.z)) continue; const y = m.terrain(p.x, p.z) - .05;
      if (t < .95) put('grass', p.x, y, p.z, r() * 6.3, .8 + r() * .9, .7 + r() * .9, c.setHSL(.17 + r() * .07, .5, .62 + r() * .25)); else if (t < .983) put('bush', p.x, y, p.z, r() * 6.3, .5 + r() * 1.1, .5 + r() * .9, c.setHSL(.2 + r() * .06, .3, .7 + r() * .25)); else put('rock', p.x, y, p.z, r() * 6.3, .4 + r() * 1.3, .4 + r(), c.setScalar(.75 + r() * .4));
    }
    const pole = s => { const q = m.at(s), p = m.at(s, -(q.half + 3.4)); return { p, y: m.terrain(p.x, p.z) - .3, ok: s < m.length - 5 && !m.wide(s) && !this.w.centres.some(c => Math.hypot(c[0] - p.x, c[1] - p.z) < 5) && !m.legs(p.x, p.z).some(l => l.d < l.half + 1.5), h: q.heading }; }, W = [];
    for (let s = s0 + 10; s < s0 + SEG; s += SPAN) {
      const a = pole(s), b = pole(s + SPAN); if (a.ok) put('pole', a.p.x, a.y, a.p.z, a.h, 1); if (!a.ok || !b.ok) continue;
      for (const x of [-.85, 0, .85]) for (let t = 0; t < 10; t++) for (const q of [t / 10, (t + 1) / 10]) { const A = [a.p.x + Math.cos(a.h) * x, a.y + 7.95, a.p.z - Math.sin(a.h) * x], B = [b.p.x + Math.cos(b.h) * x, b.y + 7.95, b.p.z - Math.sin(b.h) * x]; W.push(A[0] + (B[0] - A[0]) * q, A[1] + (B[1] - A[1]) * q - 3.2 * q * (1 - q), A[2] + (B[2] - A[2]) * q); }
    }
    if (W.length) { const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(W, 3)), this.wire); g.add(l); }
    for (const l of this.lamps) if (l.s >= s0 && l.s < s0 + SEG) { const q = m.at(l.s), p = m.at(l.s, q.half + 1.9); put('lamp', p.x, m.at(l.s).y - .2, p.z, q.heading, 1); }
    for (let s = s0; s < s0 + SEG; s += 20) if (Math.abs(m.at(s + 45).curv) > .035 && Math.abs(m.at(s).curv) < .012 && !this.busy(s, 14)) { const q = m.at(s), p = m.at(s, q.half + 1.7); put('bend', p.x, p.y - .25, p.z, q.heading, 1); break; }
    for (const key in L) this.inst(this.kit[key], key === 'grass' ? this.leaf : this.mat, L[key], g, key !== 'grass'); return g;
  }
  // Shop fronts, sunshades, tanks, parapets and pipes, fitted to the walls that face the road
  town() {
    const m = this.w.map, r = rng(77), d = new THREE.Object3D(), c = new THREE.Color(), L = { band: [], shade: [], shutter: [], board: [], tank: [], pipe: [], rail: [] }, near = new THREE.Group();
    const put = (k, x, y, z, ry, sx, sy, sz, tint, rx = 0) => { d.rotation.order = 'YXZ'; d.position.set(x, y, z); d.rotation.set(rx, ry, 0); d.scale.set(sx, sy, sz); d.updateMatrix(); L[k].push({ m: d.matrix.clone(), c: c.set(tint).clone() }); };
    for (const { v, top, base, h, plain } of this.w.solids) { if (plain || !m.legs(...v[0]).length) continue; // too far from the road to see such detail
      const cx = v.reduce((a, p) => a + p[0], 0) / v.length, cz = v.reduce((a, p) => a + p[1], 0) / v.length; if (r() < .75) put('tank', cx + (r() - .5) * 2, top + .95, cz + (r() - .5) * 2, r() * 6, 1, 1, 1, r() < .7 ? '#17191b' : '#d9d6cc');
      v.forEach((p, i) => {
        const q = v[(i + 1) % v.length], w = Math.hypot(q[0] - p[0], q[1] - p[1]); if (w < 1) return; const x = (p[0] + q[0]) / 2, z = (p[1] + q[1]) / 2; let nx = (q[1] - p[1]) / w, nz = -(q[0] - p[0]) / w; if (nx * (x - cx) + nz * (z - cz) < 0) { nx = -nx; nz = -nz; }
        const ry = Math.atan2(nx, nz); put('rail', x, top + .42, z, ry, w + .18, .85, .16, '#cfc6b4'); put('band', x + nx * .08, top - .06, z + nz * .08, ry, w + .5, .14, .5, '#b6aa98');
        const leg = m.legs(x + nx * 4, z + nz * 4)[0], back = m.legs(x, z)[0]; if (!leg || !back || leg.d > back.d - 2.5 || leg.d > leg.half + 9) return; // only walls facing the road get shops
        const ground = m.terrain(x + nx, z + nz), n = Math.max(1, Math.floor(w / 3.3)), tx = (q[0] - p[0]) / w, tz = (q[1] - p[1]) / w;
        for (let k = 0; k < n; k++) { const a = (k + .5) / n * w - w / 2, X = x + tx * a, Z = z + tz * a, bw = w / n; put('shutter', X + nx * .07, ground + 1.25, Z + nz * .07, ry, bw * .8, 2.5, .1, ['#47657a', '#6d7477', '#7c4b35', '#3f6b57'][r() * 4 | 0]); put('board', X + nx * .22, ground + 2.95, Z + nz * .22, ry, bw * .94, .7, .14, ['#b3261e', '#f0b323', '#1d5f9e', '#1f7a4a', '#efe9da', '#7a2d73'][r() * 6 | 0]); if (r() < .6) put('shade', X + nx * .85, ground + 2.5, Z + nz * .85, ry, bw * .96, .05, 1.5, ['#c9863b', '#5a7fa3', '#8a3b32', '#d8d2c0'][r() * 4 | 0], .28); }
        put('pipe', x + tx * (w / 2 - .25) + nx * .1, (top + ground) / 2, z + tz * (w / 2 - .25) + nz * .1, 0, 1, top - ground, 1, '#8b8c88');
      });
    }
    const cube = noUv(new THREE.BoxGeometry(1, 1, 1)), rib = noUv(new THREE.BoxGeometry(1, 1, 1, 1, 14, 1)), pos = rib.attributes.position; for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > .4) pos.setZ(i, .5 + .5 * (Math.round((pos.getY(i) + .5) * 14) % 2)); rib.computeVertexNormals();
    const tank = merge([new THREE.CylinderGeometry(.55, .58, 1.1, 14), new THREE.CylinderGeometry(.22, .5, .22, 14).translate(0, .65, 0), new THREE.CylinderGeometry(.6, .6, .06, 14).translate(0, .15, 0), new THREE.BoxGeometry(1.1, .35, 1.1).translate(0, -.7, 0)]);
    const solid = new THREE.MeshStandardMaterial({ roughness: .75 }); for (const k in L) this.inst({ tank, shutter: rib, pipe: noUv(new THREE.CylinderGeometry(.055, .055, 1, 7)) }[k] ?? cube, solid, L[k], near, k === 'shade' || k === 'rail' || k === 'tank'); this.root.add(near); this.solid = solid;
    const bulbs = this.lamps.map(l => { const q = m.at(l.s); d.rotation.set(0, q.heading, 0); d.position.set(l.p.x, l.p.y - .08, l.p.z); d.scale.set(.6, .05, .2); d.updateMatrix(); return d.matrix.clone(); }); this.inst(cube, this.glow, bulbs, near);
  }
  // Two rows of flat-topped Sahyadri hills as silhouettes. They move with the camera, like the sky.
  ridges() {
    this.far = [0, 1].map(k => { const n = noise(301 + k, 24), q = noise(330 + k, 96), R = 5000 - k * 1900, P = [], I = []; for (let i = 0; i <= 240; i++) { const u = i / 240, a = u * Math.PI * 2, t = Math.max(0, n(u, .3) - .32) * 1.5, h = Math.min(.62, t) * (620 - k * 300) + q(u, .7) * 45; P.push(Math.cos(a) * R, -500, Math.sin(a) * R, Math.cos(a) * R, h, Math.sin(a) * R); if (i < 240) { const j = i * 2; I.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('up', new THREE.Float32BufferAttribute(P.filter((_, i) => i % 3 === 1).map((_, i) => i % 2), 1)); g.setIndex(I); const o = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() } }, vertexShader: 'attribute float up; varying float y; void main(){y=up;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform vec3 a,b; varying float y; void main(){gl_FragColor=vec4(mix(a,b,smoothstep(.72,1.,y)),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); o.renderOrder = -1; o.frustumCulled = false; this.root.add(o); return o; });
  }
  update(camera, s, haze, top, night) {
    this.far.forEach((o, k) => { o.position.set(camera.position.x, this.w.map.at(s).y - 60, camera.position.z); o.material.uniforms.a.value.copy(haze); o.material.uniforms.b.value.copy(haze).lerp(top, .3 + k * .15).multiplyScalar(.78 - k * .12); });
    this.glow.color.set('#8d8b80').lerp(new THREE.Color(10, 6.4, 2.6), night);
    const k0 = Math.floor(s / SEG), last = Math.floor(this.w.map.length / SEG); let built = false;
    for (const [k, g] of this.segs) if (Math.abs(k - k0) > 4) { this.root.remove(g); g.traverse(o => { if (o.isInstancedMesh) { this.count -= o.count; o.dispose(); } else if (o.isLineSegments) o.geometry.dispose(); }); this.segs.delete(k); }
    for (const a of [0, 1, -1, 2, 3, -2]) { const k = k0 + a; if (k < 0 || k > last || this.segs.has(k)) continue; if (built && !this.eager) break;
      if (this.job?.k !== k) this.job = { k, run: this.seg(k) }; const t0 = performance.now(); let q; do q = this.job.run.next(); while (!q.done && (this.eager || performance.now() - t0 < 2.5)); built = true;
      if (q.done) { this.segs.set(k, q.value); this.root.add(q.value); this.job = null; } }
    this.eager = false; for (const [k, g] of this.segs) if (g.children[0]) { const grass = g.children.find(o => o.material === this.leaf); if (grass) grass.visible = Math.abs(k + .5 - s / SEG) < 1.6; } // grass is too small to see further off
  }
}
