// Rigs public/models/lalpari.dat, a gzipped GLB (built by tools/build-bus.py). +Z is forward, +X is left.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SPEC } from './bus.js';
import { texture } from './world.js';
import { PART, still } from './person.js';
import { SEATS } from './seats.js';

export const SIT = .73; // how far a seated figure's feet are raised, so that the hips meet the cushion

const LEVEL = { y: 0, tilt: 0, roll: 0 }; // a body at rest
const FONT = '"Nirmala UI","Noto Sans Devanagari",sans-serif';
const label = (w, h, text, { bg, fg = '#111', size = .62, lines = 1, weight = 700 } = {}) => texture(w, h, g => {
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  text.split('\n').forEach((t, i) => { let px = h / lines * size; do g.font = `${weight} ${px}px ${FONT}`; while (g.measureText(t).width > w * .94 && (px -= 2) > 8); g.fillText(t, w / 2, h / lines * (i + .54)); });
}, false);

// Dust, rain streaks, sun-faded roof and seat cloth, worked out from the position on the bus. `off` is the part's pivot.
// Noise comes from one small tiling texture, so the wear costs only a few texture reads per pixel.
const NOISE = `varying vec3 vBus; varying vec2 vAo; uniform sampler2D ao, grime; uniform vec3 off;
float fbm(vec3 p){return texture2D(grime, p.zy*.11+p.x*.073).r;} float n3(vec3 p){return texture2D(grime, p.zy*.031+p.x*.057).g;} float chip(vec3 p, float much){return smoothstep(.0,.035,texture2D(grime, p.zy*1.9+p.x*1.63).b-.74+much);}
// Basket-weave floor plate: cells of four ridges, every other one turned, set on the diagonal. Fades to flat before it can shimmer
float basket(vec2 p){p=vec2(p.x+p.y,p.x-p.y)*19.;vec2 c=floor(p),f=p-c;if(mod(c.x+c.y,2.)>.5)f=f.yx;float w=fwidth(p.x)+fwidth(p.y),l=smoothstep(.46,.18,abs(fract(f.x*4.)-.5))*smoothstep(.5,.4,abs(f.y-.5));return mix(l,.5,smoothstep(.12,.4,w));}
vec3 bump(vec3 n, vec3 v, float h){vec3 a=dFdx(v),b=dFdy(v),c=cross(b,n),d=cross(n,a);float k=dot(a,c);return normalize(abs(k)*n-sign(k)*(dFdx(h)*c+dFdy(h)*d));}`;
let grime;
function grimeTexture() {
  const N = 256, d = new Uint8Array(N * N * 4), grid = f => { const g = Float32Array.from({ length: f * f }, Math.random); return (x, y) => { const u = x * f / N, v = y * f / N, i = u | 0, j = v | 0, s = t => t * t * (3 - 2 * t), a = s(u - i), b = s(v - j), q = (m, n) => g[(n % f) * f + m % f]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; }; };
  const o = [8, 16, 32, 64, 128].map(grid), w = [.4, .26, .16, .11, .07];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y * N + x) * 4; d[k] = 255 * o.reduce((a, f, i) => a + f(x, y) * w[i], 0); d[k + 1] = 255 * o[0](x, y); d[k + 2] = 255 * (o[1](x, y) * .35 + o[2](x, y) * .3 + o[3](x, y) * .2 + o[4](x, y) * .15); d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
function weather(mat, ao, kind, off = [0, 0, 0]) {
  mat.onBeforeCompile = s => {
    s.uniforms.ao = { value: ao }; s.uniforms.grime = { value: grime ??= grimeTexture() }; s.uniforms.off = { value: new THREE.Vector3(...off) };
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vBus; varying vec2 vAo; uniform vec3 off;`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvBus=position+off; vAo=${ao ? 'uv' : 'vec2(0.)'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE).replace('#include <color_fragment>', `#include <color_fragment>
      float occ = ${ao ? 'texture2D(ao, vAo).r' : '1.'}, dirt = 0., lug = 0.;
      ${kind === 'paint' ? `{ float f = fbm(vBus*vec3(3.,3.,2.)), low = smoothstep(1.5,.4,vBus.y), wheel = max(exp(-pow(abs(vBus.z+.75)*1.3,2.)),exp(-pow(abs(vBus.z-5.45)*1.3,2.)))*smoothstep(1.5,.7,vBus.y);
        float streak = smoothstep(.52,.85,n3(vec3(vBus.x*14.,vBus.y*.7,vBus.z*22.)))*smoothstep(1.1,1.6,vBus.y)*smoothstep(2.72,2.4,vBus.y);
        dirt = clamp(low*f*.12+wheel*f*.3+streak*.03+(1.-occ)*.12*f,0.,.5);
        if (abs(vBus.x)<1.215 && vBus.y>.6 && abs(vBus.z-5.05)<.6) dirt *= .25; // entrance steps
        float roof = smoothstep(2.8,2.98,vBus.y); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*.86+vec3(.09,.06,.05), roof*f*.1); dirt = max(dirt, roof*f*.05);
        diffuseColor.rgb *= .97+.06*n3(vBus*1.7); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30,.225,.15), dirt);
        float patchy = smoothstep(.45,.75,fbm(vBus*1.3+5.)), much = .03*(1.-occ)+.03*wheel; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.15+.05, .6*chip(vBus*.45+3., much-.02)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10,.055,.04), .85*chip(vBus, much)); }` : ''}
      ${kind === 'rubber' ? 'dirt = .15+.5*fbm(vBus*6.); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.25,.19,.13), dirt);' : ''}
      ${kind === 'seat' ? 'float f = fbm(vBus*2.2), fold = texture2D(grime, vec2(vBus.x*.9+vBus.z*.2, vBus.y*.12)).r; diffuseColor.rgb *= (.5+.8*f)*(.45+1.1*fold); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.5,1.25,.55), smoothstep(.45,.7,fold)*.7);  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16,.17,.10), .45*smoothstep(.45,.8,fbm(vec3(vBus.x*3.,vBus.y*.9,vBus.z*3.)))); dirt = .35*f;' : ''}
      ${kind === 'metal' ? 'float f = fbm(vBus*4.); dirt = .25*f; diffuseColor.rgb *= .8+.4*f;' : ''}
      ${kind === 'green' ? 'float f = fbm(vBus*2.5); diffuseColor.rgb *= .86+.26*f;' : ''}
      ${kind === 'wicker' ? 'vec2 q = vec2(vBus.x, vBus.z)*26.; float a = sin(q.x*6.28)*.5+.5, b = sin(q.y*6.28)*.5+.5; diffuseColor.rgb *= .45+.9*abs(a-b);' : ''}
      ${kind === 'tread' ? 'lug = basket(vec2(vBus.x, vBus.z+vBus.y)); float f = fbm(vBus*3.); diffuseColor.rgb *= (.42+.85*lug)*(.75+.45*f); dirt = .3*(1.-lug);' : ''}
      ${kind === 'perf' ? 'vec2 q = fract(vec2(vBus.x, vBus.y*1.45)*130.)-.5; diffuseColor.rgb *= mix(.15,1.3,smoothstep(.2,.34,length(q)));' : ''}
      ${kind === 'grit' ? 'float f = texture2D(grime, vBus.xz*3.1).b, g2 = fbm(vec3(vBus.x*2.,vBus.z*.8,vBus.x)); lug = basket(vBus.xz*.8); diffuseColor.rgb *= (.5+.75*lug)*(.75+.4*f)*(.8+.35*g2); dirt = .2*f;' : ''}
      ${kind === 'dark' ? 'float f = fbm(vBus*5.); diffuseColor.rgb *= .6+.9*f; dirt = .25*f;' : ''}
      ${kind === 'fabric' ? 'vec3 fn = abs(cross(dFdx(vBus), dFdy(vBus))); vec2 q = (fn.x>max(fn.y,fn.z) ? vBus.zy : fn.y>fn.z ? vBus.xz : vBus.xy)*21.; q.x += .5*mod(floor(q.y),2.); q = fract(q)-.5; q.x = abs(q.x)*1.45; q.y *= 1.45; float d = min(length(q*vec2(3.2,1.)-vec2(0.,.08))-.3, min(abs(length(q-vec2(.17,.06))-.1)-.035+.3*max(0.,.02-q.y), length((q-vec2(0.,-.1))*vec2(.5,2.6))-.1)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42,.48,.66), smoothstep(.06,-.03,d))*(.85+.25*fbm(vBus*3.));' : ''}
      ${kind === 'inside' ? 'dirt = .25*fbm(vBus*3.); diffuseColor.rgb *= 1.-dirt;' : ''}
      ${['green', 'seat', 'inside', 'grit', 'wicker', 'perf', 'dark', 'tread', 'fabric'].includes(kind) ? 'diffuseColor.rgb *= mix(vec3(.13,.10,.065), vec3(1.), smoothstep(.0,.9,occ));' : 'diffuseColor.rgb *= mix(.28,1.,occ);'}`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor+dirt*.7,0.,1.);');
    const H = { grit: '.002*lug', seat: '.004*texture2D(grime, vBus.xy*1.6+vBus.z*1.3).b+.03*texture2D(grime, vec2(vBus.x*.9+vBus.z*.2, vBus.y*.12)).r', green: '.0008*texture2D(grime, vBus.zy*1.1+vBus.x).b', metal: '.0016*texture2D(grime, vBus.xz*1.7+vBus.y*1.3).b', dark: '.0012*texture2D(grime, vBus.xz*3.1+vBus.y*2.3).b', tread: '.003*lug' }[kind];
    if (H) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nnormal = bump(normal, -vViewPosition, ${H});`);
    if (ao) s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectSpecular *= occ*occ;'); // no sky glints in dark corners
    // Light inside comes through the windows, so it should not take the brown of the ground
    if (['inside', 'green', 'wicker'].includes(kind)) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb*dot(outgoingLight,vec3(.3,.6,.1))/max(.02,dot(diffuseColor.rgb,vec3(.3,.6,.1))), .85);\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => kind + !!ao;
}

// Paint by part. An empty one is the red of the real Lalpari
const PAINTS = [{}, { red: '#1f5fa8', band: '#123252', gold: '#e9e4d2' }, { red: '#e2701a', band: '#5a2410', gold: '#f6e7b0' }, { red: '#a98424', band: '#1c1710', gold: '#fff3c4' }], GREEN = { red: '#8fbf9a', band: '#1d5a3b', gold: '#e06a1a', grille: '#2b5f9a' }, COAT = ['red', 'band', 'gold', 'grille'];
function garland() {
  const g = mergeGeometries(Array.from({ length: 34 }, (_, i) => { const x = i / 33 * 2 - 1, q = new THREE.IcosahedronGeometry(.032, 1).translate(x * .92, 1.3 + .12 * x * x, .1), c = new THREE.Color(i % 3 ? '#f08a12' : '#f6c21c'), n = q.attributes.position.count; q.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => c.toArray()).flat(), 3)); return q; }));
  const o = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); o.position.z = SPEC.wheelbase + SPEC.front; return o;
}
export async function loadBus(url) {
  const unpack = async () => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return new GLTFLoader().parseAsync(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), ''); };
  const light = async () => { const r = await fetch(url.replace('.dat', '-far.dat')); if (!r.ok) throw new Error('no light model'); return new Uint32Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
  const [{ scene: g }, far, ao] = await Promise.all([unpack(), light().catch(() => null), new THREE.TextureLoader().loadAsync(url.replace('.dat', '-ao.jpg'))]), root = new THREE.Group(), body = new THREE.Group(), part = n => g.getObjectByName(n);
  root.rotation.order = 'YXZ'; root.add(body); body.add(g);
  const mats = {}; g.traverse(o => { if (o.isMesh) { mats[o.material.name] = o.material; o.castShadow = o.material.name !== 'glass' && o.material.name !== 'tint'; o.receiveShadow = true; } });
  // Fewer triangles for outside views: same vertices, shorter index list (tools/build-far.mjs)
  const detail = []; let cut = 0; if (far) g.traverse(o => { if (!o.isMesh) return; const q = o.geometry, n = far[cut], k = far[cut + 1]; if (n === q.attributes.position.count) detail.push([q, q.index, new THREE.BufferAttribute(far.slice(cut + 2, cut + 2 + k), 1)]); cut += 2 + k; });
  let near = true; for (const [q] of detail) q.userData.shared = true;
  ao.flipY = false; ao.anisotropy = 4;
  const KIND = { red: 'paint', band: 'paint', black: 'metal', white: 'inside', pole: 'metal', mesh: 'metal', chrome: 'metal', bronze: 'metal', under: 'green', wicker: 'wicker', strap: 'inside', tread: 'tread', weave: 'inside', hide: 'inside', back: 'dark', knob: 'plain', fabric: 'fabric', yellow: 'paint', rim: 'rubber', rubber: 'rubber', steel: 'rubber', seat: 'seat', lining: 'green', floor: 'grit', rexine: 'metal', headrest: 'inside', olive: 'green', dash: 'dark', grille: 'dark', perf: 'perf', alu: 'metal', frame: 'dark', gold: 'paint', sky: 'plain', lamp: 'plain', wheel: 'metal', boot: 'dark', teal: 'plain', pedal: 'metal' };
  const MATT = new Set(['floor', 'headrest', 'rubber', 'white', 'mesh', 'under', 'wicker', 'strap', 'weave', 'perf', 'fabric']); // matt surfaces use the cheaper lighting
  g.traverse(o => { // the shell has baked shading; moving parts get the same wear without it
    if (!o.isMesh || !KIND[o.material.name]) return;
    let top = o; while (top.parent !== g) top = top.parent; const shell = top.name.startsWith('shell'), p = top.position;
    if (MATT.has(o.material.name)) { const m = o.material; o.material = new THREE.MeshLambertMaterial({ name: m.name, color: m.color, side: m.side }); }
    else if (!shell) o.material = o.material.clone(); else mats[o.material.name] = o.material; weather(o.material, shell ? ao : null, KIND[o.material.name], shell ? [0, 0, 0] : top.name === 'door' ? p.toArray() : [0, 0, 0]);
  });
  mats.glass.depthWrite = false; mats.glass.envMapIntensity = 1.6; mats.tint.depthWrite = false;
  const wheels = ['FL', 'FR', 'RL', 'RR'].map(n => { const o = part('wheel' + n); root.attach(o); o.rotation.order = 'YXZ'; return { o, front: n[0] === 'F' }; });

  const column = new THREE.Group(), steering = part('steering'); column.position.copy(steering.position); column.rotation.x = 1; steering.position.set(0, 0, 0); column.add(steering); body.add(column);
  const door = part('door'), lever = part('lever'), wipers = [part('wiperL'), part('wiperR')];

  // Painted text. Lit like the bodywork; the destination boards glow.
  const plane = (w, h, mat, x, y, z, ry = 0, rx = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); o.rotation.set(rx, ry, 0, 'YXZ'); o.position.set(x, y, z); o.receiveShadow = true; body.add(o); return o; };
  const sign = map => new THREE.MeshStandardMaterial({ map, roughness: .6, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
  const F = SPEC.wheelbase + SPEC.front, B = -SPEC.rear, W = SPEC.width / 2, Q = Math.PI / 2;
  const yellow = '#f0ae12', plate = (t, size) => sign(label(256, 146, t, { bg: yellow, lines: 2, size })), en = plate('MH - 11\nGD - 2027', .74), mr = plate('एमएच - ११\nजीडी - २०२७', .66);
  plane(.4, .2, en, -.66, 1.495, F + .034, -.11); plane(.4, .2, mr, .66, 1.495, F + .034, .11); plane(.34, .09, sign(label(460, 120, 'लालपरी', { fg: '#26211d', size: .8, weight: 800 })), 0, 1.513, F + .058);
  plane(.44, .24, en, .88, .99, B - .008, Math.PI); plane(.44, .24, mr, -.88, .99, B - .008, Math.PI); plane(.32, .2, mr, W + .006, .82, B + .28, Q); plane(.32, .2, mr, -W - .006, .82, B + .28, -Q);
  // Depot roundel: my own design, not the MSRTC emblem
  const badge = sign(texture(320, 320, c => {
    c.translate(160, 145); c.fillStyle = '#17130f'; c.beginPath(); c.arc(0, 0, 128, 0, 7); c.fill(); c.fillStyle = '#f2b81c'; c.beginPath(); c.arc(0, 0, 112, 0, 7); c.fill(); c.fillStyle = '#17130f'; c.beginPath(); c.arc(0, 0, 84, 0, 7); c.fill(); c.fillStyle = '#f2b81c'; c.beginPath(); c.arc(0, 0, 76, 0, 7); c.fill();
    c.fillStyle = '#b3160f'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 62px ${FONT}`; c.fillText('लाल', 0, -22); c.fillText('परी', 0, 36); c.fillStyle = '#17130f'; c.fillRect(-148, 88, 296, 52); c.fillStyle = '#f2b81c'; c.font = `700 36px ${FONT}`; c.fillText('वाई आगार', 0, 117);
  }, false)); plane(.5, .5, badge, W + .006, 1.39, 6.22, Q); plane(.5, .5, badge, -W - .006, 1.38, 5.55, -Q);
  // Advert panel with torn edges, cut away over the rear wheel arch. Invented artwork.
  const LEN = 6.3, HI = .78, CZ = 1.2, CY = 1.27;
  for (const sd of [1, -1]) plane(LEN, HI, sign(texture(2520, 312, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0), P = w / LEN; g.addColorStop(0, '#d9c4d8'); g.addColorStop(.3, '#dfa6cf'); g.addColorStop(.62, '#c96bb4'); g.addColorStop(1, '#a93a97'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.globalAlpha = .28; for (let i = 0; i < 26; i++) { c.fillStyle = ['#fff', '#8fb7c9', '#f6e3f0', '#7d2f7a'][i % 4]; c.beginPath(); c.ellipse((i * 397) % w, (i * 131) % h, 60 + (i * 53) % 130, 18 + (i * 17) % 40, i, 0, 7); c.fill(); } c.globalAlpha = 1;
    c.textBaseline = 'middle'; c.fillStyle = '#433a52'; c.font = `700 62px ${FONT}`; c.fillText('घाटातली वाट...', 120, 92); c.fillText('आपली लालपरी!', 120, 200);
    c.font = `800 138px ${FONT}`; c.lineWidth = 16; c.strokeStyle = '#fff'; c.lineJoin = 'round'; c.strokeText('महाबळेश्वर', 690, 132); const t = c.createLinearGradient(690, 0, 1330, 0); ['#1f8f6a', '#2a7fc0', '#d0322b', '#e08a12'].forEach((q, i) => t.addColorStop(i / 3, q)); c.fillStyle = t; c.fillText('महाबळेश्वर', 690, 132);
    c.fillStyle = '#fff'; c.font = `800 72px ${FONT}`; c.fillText('रस्ता सुरक्षा', 1560, 88); c.font = `700 54px ${FONT}`; c.fillText('अभियान', 1620, 176);
    for (const [x, y] of [[1450, 130], [2030, 130]]) { c.save(); c.translate(x, y); c.fillStyle = '#f0b41a'; c.beginPath(); c.arc(0, 0, 62, 0, 7); c.fill(); c.fillStyle = '#c4161f'; c.beginPath(); c.moveTo(0, 46); c.bezierCurveTo(-58, 4, -42, -34, 0, -26); c.bezierCurveTo(42, -34, 58, 4, 0, 46); c.fill(); c.fillStyle = '#2f8a3a'; c.fillRect(-18, -38, 36, 10); c.restore(); }
    c.fillStyle = '#fff'; c.font = `600 38px ${FONT}`; ['वाहन सावकाश चालवा', 'घाटात ओव्हरटेक टाळा', 'हॉर्न द्या, सुरक्षित रहा'].forEach((q, i) => c.fillText(q, 2110, 74 + i * 62));
    c.globalCompositeOperation = 'destination-out'; const wheel = w / 2 + sd * CZ * P; c.beginPath(); c.arc(wheel, h / 2 + (CY - .5) * P, .6 * P, 0, 7); c.fill();
    for (let e = 0; e < 2; e++) { c.beginPath(); c.moveTo(e ? w : 0, 0); for (let y = 0; y <= h; y += 13) { const d = 12 + 60 * Math.abs(Math.sin(y * .05 + e * 2) * Math.cos(y * .13)) * (e ? .3 : 1); c.lineTo(e ? w - d : d, y); } c.lineTo(e ? w : 0, h); c.fill(); }
    for (let i = 0; i < 46; i++) { c.globalAlpha = .75; c.beginPath(); c.ellipse((i * 211) % w, i % 2 ? h - (i * 7) % 22 : (i * 5) % 12, 8 + (i * 13) % 26, 3 + i % 7, 0, 0, 7); c.fill(); } c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }, false)), sd * (W + .0075), CY, CZ, sd * Q);
  // Card destination sign hanging inside the windscreen, readable from both sides
  const card = new THREE.MeshStandardMaterial({ roughness: .9 }); plane(.88, .27, card, .46, 2.5, F - .262, 0, -.09); plane(.88, .27, card, .46, 2.5, F - .268, Math.PI, .09);
  // Notices on the bulkhead
  plane(.5, .2, sign(label(300, 120, 'MH - 11\nGD - 2027', { fg: '#16170f', lines: 2, size: .8 })), -.66, 2.78, 5.562, Math.PI); plane(.5, .2, sign(label(300, 120, 'एमएच - ११\nजीडी - २०२७', { fg: '#16170f', lines: 2, size: .72 })), .74, 2.74, 5.562, Math.PI); plane(.85, .09, sign(label(620, 66, 'धूम्रपान करण्यास सक्त मनाई आहे', { fg: '#c2221a', size: .8 })), -.68, 2.59, 5.562, Math.PI);
  // Seat numbers painted above the windows: one long strip a side, windows count from the front
  for (const [sd, pitch, n] of [[1, 1.13, 7], [-1, 1.2, 7]]) plane(9, .1, sign(texture(4096, 46, (c, w, h) => { c.fillStyle = '#a81f14'; c.font = `700 40px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; for (let i = 0; i < n; i++) { const z = B + .22 + i * pitch + .74, k = (n - 1 - i) * 4 + (sd > 0 ? 1 : 3), two = v => v.toLocaleString('mr-IN-u-nu-deva', { minimumIntegerDigits: 2 }); c.fillText(two(k) + ' - ' + two(k + 1), (sd > 0 ? z - B : 9 - (z - B)) / 9 * w, h * .55); } }, false)), sd * (W - .056), 2.413, B + 4.5, -sd * Q);
  // Gauges
  const pod = new THREE.Group(); pod.position.set(-.72, 1.694, 6.816); pod.rotation.x = .745; body.add(pod);
  const dash = new THREE.Group(); dash.rotation.y = Math.PI; pod.add(dash);
  // Black glass windows in a knurled plate; each scale is an arc around a pivot at the foot of its window
  // x, y, width, height, scale radius, sweep either side, max, step, unit, where the red starts
  const DIALS = [[-.215, .022, .19, .15, .108, .92, 120, 20, 'km/h', 80], [.15, .022, .135, .15, .092, .72, 30, 10, 'x100 rpm', 24], [-.032, .063, .115, .068, .05, .95, 10, 5, 'bar', -4], [-.032, -.019, .115, .068, .05, .95, 600, 300, 'brake °C', 300]];
  const foot = (y, h) => y - h / 2 + h * .13;
  const faceMap = texture(1920, 816, (c, w, h) => {
    const S = w / .64; c.fillStyle = '#3a342e'; c.fillRect(0, 0, w, h); for (let y = 0, k = 0; y < h; y += 9, k++) for (let x = k % 2 * 6; x < w; x += 12) { c.fillStyle = '#1d1a17'; c.fillRect(x + 2, y + 2, 7, 6); c.fillStyle = '#7b7265'; c.fillRect(x, y, 6, 5); }
    c.translate(w / 2, h / 2); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [x, y, dw, dh, r, sweep, max, step, unit, red] of DIALS) {
      c.save(); c.translate(x * S, -y * S); c.fillStyle = '#14110f'; c.fillRect(-dw / 2 * S - 10, -dh / 2 * S - 10, dw * S + 20, dh * S + 20); c.strokeStyle = '#6d665b'; c.lineWidth = 3; c.strokeRect(-dw / 2 * S - 10, -dh / 2 * S - 10, dw * S + 20, dh * S + 20);
      const g = c.createLinearGradient(0, -dh / 2 * S, 0, dh / 2 * S); g.addColorStop(0, '#1c1e20'); g.addColorStop(.5, '#07090b'); g.addColorStop(1, '#030405'); c.fillStyle = g; c.fillRect(-dw / 2 * S, -dh / 2 * S, dw * S, dh * S); c.translate(0, (y - foot(y, dh)) * S);
      const big = r > .06, R = r * S;
      for (let i = 0, n = max / step * (big ? 2 : 1); i <= n; i++) {
        const v = i * max / n, a = -sweep + 2 * sweep * i / n, main = !big || i % 2 === 0, q = [Math.sin(a), -Math.cos(a)];
        c.strokeStyle = c.fillStyle = (red < 0 ? v < -red : v >= red) ? '#ff5a3c' : '#eceade'; c.lineWidth = main ? 7 : 4; c.beginPath(); c.moveTo(q[0] * R, q[1] * R); c.lineTo(q[0] * R * (main ? .87 : .93), q[1] * R * (main ? .87 : .93)); c.stroke();
        if (main) { c.font = `600 ${big ? 40 : 30}px sans-serif`; c.fillText(Math.round(v), q[0] * R * .72, q[1] * R * .72); }
      }
      c.fillStyle = '#a9ada6'; c.font = `${big ? 30 : 21}px sans-serif`; c.fillText(unit, R * (big ? .48 : .6), -R * .04); c.restore();
    }
  }, false);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceMap }); dash.add(new THREE.Mesh(new THREE.PlaneGeometry(.64, .272), faceMat));
  const gloss = new THREE.MeshStandardMaterial({ color: '#15161a', metalness: 1, roughness: .12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); // adds only the reflection
  const needles = DIALS.map(([x, y, dw, dh, r, sweep, max]) => {
    const p = new THREE.Group(); p.position.set(x, foot(y, dh), .004); p.add(new THREE.Mesh(new THREE.PlaneGeometry(r * .045, r * .9).translate(0, r * .45, 0), new THREE.MeshBasicMaterial({ color: '#ff6a2b' })), new THREE.Mesh(new THREE.CircleGeometry(r * .09, 16).translate(0, 0, .001), new THREE.MeshBasicMaterial({ color: '#2b2b2b' })));
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(dw, dh), gloss); pane.position.set(x, y, .007); dash.add(p, pane); return v => { p.rotation.z = sweep - 2 * sweep * Math.min(1, Math.max(0, v / max)); };
  });
  const lamp = (x, y, on) => { const m = new THREE.MeshBasicMaterial({ color: '#222' }), o = new THREE.Mesh(new THREE.CircleGeometry(.008, 12), m); o.position.set(x, y, .003); dash.add(o); return v => m.color.set(v ? on : '#262626'); };
  const tell = { left: lamp(-.27, -.118, '#3dff5a'), right: lamp(-.14, -.118, '#3dff5a'), park: lamp(.075, -.1, '#ff2b1c'), air: lamp(.105, -.1, '#ff2b1c'), high: lamp(-.205, -.118, '#4a8dff'), heat: lamp(.135, -.1, '#ff2b1c'), door: lamp(.165, -.1, '#ffb01c') };

  // Mirrors: a camera at each housing looks back, and its picture is shown flipped on the glass
  const mirrors = [1, -1].map(s => {
    const rt = new THREE.WebGLRenderTarget(164, 372, { type: THREE.HalfFloatType }); rt.texture.wrapS = THREE.RepeatWrapping; rt.texture.repeat.x = -1; rt.texture.offset.x = 1;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(.152, .345), new THREE.MeshBasicMaterial({ map: rt.texture })); glass.position.set(s * 1.4662, 2.07, 6.941); glass.rotation.y = Math.PI + s * .2; body.add(glass);
    const cam = new THREE.PerspectiveCamera(40, .152 / .345, .15, 260); cam.position.set(s * 1.47, 2.07, 6.9); cam.rotation.order = 'YXZ'; cam.rotation.set(-.1, s * .12, 0); body.add(cam);
    return { rt, cam, glass };
  });

  // Passengers in the seats, and the conductor in khaki. `taken` are places used by real players.
  const DRESS = ['#f1efe6', '#b8326f', '#3a68a8', '#d98a24', '#3f7d55', '#e9e2cf', '#7b4aa0', '#c9483a', '#5d6a75'], tinted = new THREE.MeshLambertMaterial({ vertexColors: true }), put = new THREE.Object3D(), tone = new THREE.Color(); tinted.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nif(color.g<.995) vColor.rgb=color.rgb;\n#endif'); }; // only the white cloth takes the copy's colour
  const folk = [still({ shirt: '#fff', lower: '#3a3f4a' }, 'sit', { white: PART.SHIRT }), still({ woman: true, shirt: '#5a2340', lower: '#fff', skin: '#7a4a30' }, 'sit', { white: PART.LOWER })].map(g => { const o = new THREE.InstancedMesh(g, tinted, SEATS.length); g.userData.shared = true; o.setColorAt(0, tone); o.frustumCulled = false; o.count = 0; body.add(o); return o; });
  const fill = (pair, n, taken = []) => {
    const key = n + ':' + taken; if (pair.key === key) return; pair.key = key; const used = [0, 0]; let left = Math.min(n, SEATS.length - 1);
    for (let i = 0; i < SEATS.length; i++) { if (taken.includes(i) || i && left-- <= 0) continue; const [x, z] = SEATS[i], k = i % 3 === 2 ? 1 : 0, j = used[k]++; put.position.set(x, SIT, z - .04); put.rotation.y = Math.sin(i * 5) * .1; put.scale.setScalar(.95 + (i * 7 % 5) * .02); put.updateMatrix(); pair[k].setMatrixAt(j, put.matrix); pair[k].setColorAt(j, tone.set(i ? DRESS[i * 4 % 9] : '#b08d57')); }
    pair.forEach((o, k) => { o.count = used[k]; o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = true; });
  };

  const beam = new THREE.SpotLight('#ffe9bf', 0, 170, .55, .6, 1.5), bt = beam.target; beam.position.set(0, 1.1, F + .25); root.add(beam, bt);
  const cabin = new THREE.PointLight('#ffe2ae', 0, 9, 1.4); cabin.position.set(0, 2.75, 2); body.add(cabin); let mirrorsReady = false; const lamps = on => { beam.visible = cabin.visible = on; }; // together, so there are only two sets of shaders
  const glow = (n, hex, v) => { mats[n].emissive.set(hex); mats[n].emissiveIntensity = v; };

  let joined; const flat = () => {
    if (joined) return joined; root.updateMatrixWorld(true); const few = new Map(detail.map(([q, , i]) => [q, i])), moving = [door, ...wheels.map(w => w.o)], out = new THREE.Group(), v = new THREE.Vector3(), nm = new THREE.Matrix3(), m4 = new THREE.Matrix4(); out.rotation.order = 'YXZ';
    const join = (top, name) => {
      const sets = new Map(), inv = top.matrixWorld.clone().invert(), group = new THREE.Group(); group.name = name; group.rotation.order = 'YXZ';
      const walk = o => {
        if (o !== top && moving.includes(o) || o === pod || o.isInstancedMesh || o.isSprite) return; for (const c of o.children) walk(c); if (!o.isMesh) return;
        const g = o.geometry, idx = few.get(g) ?? g.index, used = new Map(), index = Array.from(idx.array, i => used.get(i) ?? (used.set(i, used.size), used.size - 1)), q = new THREE.BufferGeometry(), names = Object.keys(g.attributes).sort(), M = m4.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(M);
        for (const n of names) { const a = g.attributes[n], k = a.itemSize, arr = new Float32Array(used.size * k); for (const [i, j] of used) { if (n === 'position' || n === 'normal') { v.fromBufferAttribute(a, i); if (n === 'normal') v.applyNormalMatrix(nm); else v.applyMatrix4(M); v.toArray(arr, j * 3); } else for (let e = 0; e < k; e++) arr[j * k + e] = a.getComponent(i, e); } q.setAttribute(n, new THREE.BufferAttribute(arr, k)); } q.setIndex(index);
        const mat = o.material, key = (mat.name && mats[mat.name] !== mat ? mat.name : mat.uuid) + names.map(n => n + g.attributes[n].itemSize); (sets.get(key) ?? sets.set(key, { mat, cast: o.castShadow, list: [] }).get(key)).list.push(q);
      }; walk(top);
      for (const { mat, cast, list } of sets.values()) { const g = mergeGeometries(list), o = new THREE.Mesh(g, mat); g.userData.shared = true; o.castShadow = cast; o.receiveShadow = true; group.add(o); } return group;
    };
    const shell = join(body, 'flatBody'), gate = join(door, 'flatDoor'); gate.position.copy(door.position); shell.add(gate); out.add(shell); wheels.forEach((w, i) => { const q = join(w.o, 'flatWheel' + i); q.position.copy(w.o.position); out.add(q); }); return joined = out;
  };
  // Each bus gets its own copies of the painted parts; they share the shaders, so a new colour costs nothing
  const dresser = (top, hang) => {
    let was = '0,0,0', flowers; const own = new Map(), tone = new THREE.Color();
    return look => {
      const { paint = 0, deco = 0, bus = 0 } = look ?? {}, key = [paint, deco, bus].join(); if (key === was) return; was = key; flat(); const P = bus ? GREEN : PAINTS[paint] ?? {};
      top.traverse(m => { const o = m.material; if (!COAT.includes(o?.name)) return; let c = own.get(o); if (!c) { c = Object.assign(o.clone(), { onBeforeCompile: o.onBeforeCompile, customProgramCacheKey: o.customProgramCacheKey }); c.userData.first = o.color.clone(); own.set(o, c); own.set(c, c); } m.material = c; c.color.copy(P[o.name] ? tone.set(P[o.name]) : c.userData.first); });
      if (deco && !flowers) hang.add(flowers = garland()); if (flowers) flowers.visible = !!deco;
    };
  };
  let spin = 0, doorAt = 0, wipe = 0, turn = 0, tick = 0; const at = new THREE.Vector3(); const lx = new THREE.Vector2();
  return {
    root, body, dress: dresser(root, body), eye: new THREE.Vector3(-.74, 2.44, 6.1), mirrors,
    setNear(on) { if (on !== near) { near = on; for (const [q, full, few] of detail) q.setIndex(on ? full : few); } },
    // A light copy for parked buses. Its parts are joined by material, so one costs tens of draw calls instead of hundreds.
    spare() { return flat().clone(true); },
    // A friend's bus: the same, with its own wheels, door, lamps and people. No beams, which would be costly.
    friend() {
      const o = this.spare(), own = {}, get = n => o.getObjectByName(n), shell = get('flatBody'), gate = get('flatDoor'), rolls = wheels.map((w, i) => get('flatWheel' + i)), crowd = folk.map(f => f.clone()); shell.add(...crowd); let at = 0, roll = 0;
      o.traverse(m => { const n = m.material?.name; if (/^lamp(Left|Right|Head|Tail|Brake|Reverse)$/.test(n)) m.material = own[n] ??= m.material.clone(); }); const lit = (n, hex, v) => { own[n].emissive.set(hex); own[n].emissiveIntensity = v; };
      return { root: o, body: shell, dress: dresser(o, shell), sync(b, f, dt, time, ride) { // f = flags from room.js, ride = where the springs are
        o.position.set(b.x, b.y, b.z); o.rotation.set(-b.pitch, b.heading, 0); const r = ride?.pose(1.3) ?? LEVEL; shell.position.y = r.y; shell.rotation.set(-r.tilt, 0, b.roll + r.roll); roll += b.v * dt / SPEC.tyre; rolls.forEach((q, i) => { q.position.y = SPEC.tyre + (ride?.h[i] ?? 0); q.rotation.x = roll; if (wheels[i].front) q.rotation.y = b.steer; });
        at += Math.max(-dt * 1.3, Math.min(dt * 1.3, (f & 1) - at)); gate.rotation.y = -1.7 * at * at * (3 - 2 * at); const blink = time % .72 < .38; fill(crowd, b.aboard, b.taken);
        lit('lampLeft', '#ff8a00', f & 8 && blink ? 4 : 0); lit('lampRight', '#ff8a00', f & 16 && blink ? 4 : 0); lit('lampHead', '#fff2d2', f & 4 ? 4.4 : f & 2 ? 2.2 : 0); lit('lampTail', '#ff1a10', f & 6 ? 1.3 : 0); lit('lampBrake', '#ff1a10', f & 32 ? 4 : 0); lit('lampReverse', '#ffffff', f & 256 ? 2.5 : 0);
      } };
    },
    setPeople(n, taken) { fill(folk, n, taken); },
    setBoard(from, to) {
      card.map?.dispose(); card.map = texture(704, 216, (c, w, h) => { c.fillStyle = '#e6dcc2'; c.fillRect(0, 0, w, h); c.strokeStyle = '#6b5136'; c.lineWidth = 12; c.strokeRect(0, 0, w, h); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#c4161c'; c.font = `800 104px ${FONT}`; c.fillText(from, w * .22, h * .54, w * .38); c.fillText(to, w * .73, h * .54, w * .48); c.fillStyle = '#1d3d9c'; c.font = `700 44px ${FONT}`; c.fillText('ते', w * .44, h * .6); }, false); card.needsUpdate = true;
    },
    // c = controls: { door, lights 0-2, signal -1/0/1, wipers, brake, night }. ride = the springs, k = how much of their movement to show
    sync(b, c, dt, time, ride, k = 1) {
      root.position.set(b.x, b.y, b.z); root.rotation.set(-b.pitch, b.heading, 0);
      const r = ride?.pose(k) ?? LEVEL;
      // Engine shake at idle, road shake at speed
      const shake = .0006 + Math.min(.0012, Math.abs(b.v) * .00007); body.rotation.set(-r.tilt + Math.sin(time * 31) * shake * .5, 0, b.roll + r.roll + Math.sin(time * 23.7) * shake); body.position.y = r.y + Math.sin(time * 27) * shake * 2;
      spin += b.v * dt / SPEC.tyre; wheels.forEach((w, i) => { w.o.position.y = SPEC.tyre + (ride?.h[i] ?? 0); w.o.rotation.x = spin; if (w.front) w.o.rotation.y = b.steer; });
      steering.rotation.z = -b.steer * 11;
      doorAt += Math.max(-dt * 1.3, Math.min(dt * 1.3, (c.door ? 1 : 0) - doorAt)); door.rotation.y = -1.7 * doorAt * doorAt * (3 - 2 * doorAt);
      if (c.wipers || wipe % 1 > .02) wipe += dt * .75; const sweep = (1 - Math.cos(wipe * 2 * Math.PI)) / 2; for (const w of wipers) w.rotation.z = .55 - 1.25 * sweep;
      const g = b.gear, row = g < 0 ? 1 : g % 2 ? 1 : -1, col = g < 0 ? 1.6 : 1 - Math.floor((g - 1) / 2); lx.x += ((b.shift > .15 ? 0 : row) - lx.x) * Math.min(1, dt * 12); lx.y += (col - lx.y) * Math.min(1, dt * 12); lever.rotation.set(lx.x * .17, 0, -lx.y * .13);
      turn = c.signal ? turn + dt : 0; const blink = c.signal && turn % .72 < .38;
      glow('lampLeft', '#ff8a00', blink && c.signal > 0 ? 4 : 0); glow('lampRight', '#ff8a00', blink && c.signal < 0 ? 4 : 0);
      glow('lampHead', '#fff2d2', c.lights * 2.2); glow('lampTail', '#ff1a10', c.lights ? 1.3 : 0); glow('lampBrake', '#ff1a10', c.brake > .03 ? 4 : 0); glow('lampReverse', '#ffffff', g < 0 ? 2.5 : 0);
      beam.intensity = c.lights ? (c.lights > 1 ? 900 : 480) : 0; lamps(c.lights > 0); bt.position.set(0, c.lights > 1 ? -1 : -2.4, F + 45); cabin.intensity = c.lights && c.night ? 2.2 : 0;
      faceMat.color.setScalar(c.night && !c.lights ? .15 : c.night ? .75 : .8);
      needles[0](Math.abs(b.v) * 3.6); needles[1](b.rpm / 100); needles[2](b.air); needles[3](b.temp);
      tell.left(blink && c.signal > 0); tell.right(blink && c.signal < 0); tell.park(b.parked); tell.air(b.air < 4.5); tell.high(c.lights > 1); tell.heat(b.temp > 300); tell.door(c.door);
      return blink;
    },
    // Shaders differ by lamps on or off and by screen or mirror. Each set takes long on a first visit, so the driver builds them side by side
    // while the page stays alive: first what the menu shows, the others behind it. Until its set is ready a mirror keeps its last picture.
    async warm(renderer, scene, camera) { lamps(false); root.updateMatrixWorld(true); await renderer.compileAsync(scene, camera); },
    // One shader at a time: a long queue would hold up anything new that the game needs meanwhile.
    async warmRest(renderer, scene, camera, step) {
      // Lamps change only the shaders that use light. Any other material would stay on its unfinished copy, and the next picture would wait for it.
      const lit = o => [o.material].flat().some(m => m.lights || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial);
      let done = 0; const build = async (on, rt) => { const seen = new Set(), list = []; scene.traverse(o => { const k = o.material && !o.isSprite && [o.material].flat().map(m => m.uuid) + !!o.isInstancedMesh + !!o.isSkinnedMesh + !!o.receiveShadow; if (k && !seen.has(k) && (!on || lit(o))) { seen.add(k); list.push(o); } });
        for (const [i, o] of list.entries()) { step?.((done + (i + 1) / list.length) / 3); const was = beam.visible; lamps(on); renderer.setRenderTarget(rt); const ready = renderer.compileAsync(o, camera, scene); renderer.setRenderTarget(null); lamps(was); await ready; } done++; };
      await build(false, mirrors[0].rt); mirrorsReady = true; await build(true, null); await build(true, mirrors[0].rt); return true;
    },
    // Every other frame, and only for mirrors the driver can see. Shadows are reused from the previous main pass.
    renderMirror(renderer, scene, camera) {
      if (!mirrorsReady || ++tick % 2) return; camera.updateMatrixWorld();
      const seen = mirrors.filter(m => { m.glass.getWorldPosition(at).project(camera); return at.z < 1 && Math.abs(at.x) < 1.15 && Math.abs(at.y) < 1.3; }); if (!seen.length) return;
      const m = seen[(tick >> 1) % seen.length], auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; for (const q of mirrors) q.glass.visible = false;
      renderer.setRenderTarget(m.rt); renderer.render(scene, m.cam); renderer.setRenderTarget(null); for (const q of mirrors) q.glass.visible = true; renderer.shadowMap.autoUpdate = auto;
    },
  };
}
