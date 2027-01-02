// Smoke, dust and monsoon waterfalls. Cheap enough for phones: one draw for all puffs, one for the falls.
// ponytail: soft round puffs moved by the CPU. Try Effekseer if they ever need to look like film smoke.
import * as THREE from 'three';
import { rng } from '../server/rules.js';

const MAX = 180, TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';
export class Puffs {
  constructor(scene) {
    const g = new THREE.BufferGeometry(); this.p = new Float32Array(MAX * 3); this.c = new Float32Array(MAX * 4); this.z = new Float32Array(MAX); this.list = []; this.due = {};
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('tone', new THREE.BufferAttribute(this.c, 4)); g.setAttribute('size', new THREE.BufferAttribute(this.z, 1));
    this.o = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 400 }, light: { value: 1 } }, vertexShader: 'attribute vec4 tone; attribute float size; uniform float px; varying vec4 c; void main(){ c=tone; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(220.,size*px/max(.5,-m.z)); c.a*=smoothstep(.8,3.,-m.z); }', fragmentShader: 'uniform float light; varying vec4 c; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(c.rgb*light,c.a*smoothstep(.5,.08,d));' + TAIL }));
    this.o.frustumCulled = false; this.o.visible = false; this.at = new THREE.Vector3(); scene.add(this.o);
  }
  // `rate` a second from a place on the bus; each has a colour, size, life, and how fast it rises
  emit(key, rate, dt, root, [x, y, z], look) {
    this.due[key] = (this.due[key] ?? 0) + rate * dt; while (this.due[key] >= 1) { this.due[key]--; if (this.list.length >= MAX) continue; const r = Math.random, q = root.localToWorld(this.at.set(x + (r() - .5) * .3, y, z + (r() - .5) * .3)); this.list.push({ x: q.x, y: q.y, z: q.z, vx: (r() - .5) * .8 + .5, vz: (r() - .5) * .8 + .2, t: 0, ...look }); }
  }
  // bus: the one being looked at. on: throttle, rain, night 0-2, half (road half width)
  update(dt, bus, root, on, camera, height) {
    const v = Math.abs(bus.v), load = on.throttle * (bus.rpm ?? 900) / 2000, edge = Math.abs(bus.side) > on.half - 1.5;
    if (bus.rpm) this.emit('smoke', 2 + load * 26, dt, root, [-.9, .45, -3.2], { c: [.13, .125, .12], a: .1 + load * .3, s: .35, grow: 1.5, life: 1.6, up: .7 });
    if (!on.rain && v > 4) for (const s of [1, -1]) this.emit('dust' + s, (edge && s * bus.side > 0 ? 26 : 3) * Math.min(1, v / 12), dt, root, [s * 1.1, .2, -.4], { c: [.62, .5, .36], a: edge && s * bus.side > 0 ? .34 : .1, s: .6, grow: 1.9, life: 1.9, up: .35 });
    if (bus.temp > 320) for (const s of [1, -1]) for (const z of [0, 5.5]) this.emit('hot' + s + z, (bus.temp - 320) / 14, dt, root, [s * 1.35, .5, z], { c: [.8, .8, .8], a: .45, s: .5, grow: 1.9, life: 1.9, up: .9 });
    this.list = this.list.filter(q => (q.t += dt) < q.life); this.o.visible = this.list.length > 0; this.list.forEach((q, i) => { const k = q.t / q.life; q.x += q.vx * dt; q.z += q.vz * dt; q.y += q.up * dt; this.p.set([q.x, q.y, q.z], i * 3); this.c.set([...q.c, q.a * (1 - k) * Math.min(1, k * 8)], i * 4); this.z[i] = q.s + q.grow * k; });
    const g = this.o.geometry; g.setDrawRange(0, this.list.length); for (const k of ['position', 'tone', 'size']) g.attributes[k].needsUpdate = true; this.o.material.uniforms.px.value = height * camera.projectionMatrix.elements[5] / 2; this.o.material.uniforms.light.value = [1, .6, .12][on.night];
  }
}

// Where streams come down the cut slopes beside a hill road. Found before the trees are planted, so that nothing hides them.
export function gullies(m) {
  const r = rng(77), out = [];
  for (let s = 700; s < m.length - 700 && out.length < 24; s += 40) for (const sd of [1, -1]) {
    const at = m.at(s), top = m.at(s, sd * (at.half + 15)); if (m.kindAt(s) || m.terrain(top.x, top.z) < at.y + 7 || out.some(q => Math.abs(q.s - s) < 320) || m.legs(top.x, top.z).some(l => Math.abs(l.s - s) > 60 && l.d < l.half + 8)) continue;
    out.push({ s, sd, half: at.half, w: 1.3 + r() * 1.6, sway: r() * 6, x: at.x, y: at.y, z: at.z });
  }
  return out;
}
// The water itself, only while it rains
export class Falls {
  constructor(world) {
    const m = world.map, P = [], UV = [], I = [], n = 24; this.spots = world.gullies.filter(q => !(world.stops ?? []).some(p => Math.abs(p.s - q.s) < 60));
    for (const { s, sd, half, w, sway, y } of this.spots) {
      const b = P.length / 3; let low = Infinity;
      for (let j = 0; j <= n; j++) { // level from edge to edge, above every bump of the coarser ground drawn there, and never uphill
        const off = half + 15 - 12.9 * j / n, pair = [-1, 1].map(e => m.at(s + Math.sin(j * .3 + sway) * .6 + e * w * (.5 + .5 * j / n), sd * off)); let top = y - .2; for (const q of pair) for (const [a, c] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) top = Math.max(top, m.terrain(q.x + a, q.z + c)); low = Math.min(low, top + .12);
        pair.forEach((q, e) => { P.push(q.x, low, q.z); UV.push(e, j / n); }); if (j < n) { const k = b + j * 2; I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
    this.o = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40, uniforms: { time: { value: 0 }, light: { value: 1 } }, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `uniform float time,light; varying vec2 v; float h(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){ float a=n(vec2(v.x*9.,v.y*7.-time*2.6))*.6+n(vec2(v.x*23.,v.y*16.-time*4.5))*.4, e=smoothstep(0.,.25,v.x)*smoothstep(1.,.75,v.x)*smoothstep(0.,.06,v.y); gl_FragColor=vec4(mix(vec3(.45,.5,.5),vec3(.95),a)*light,e*smoothstep(.22,.7,a+.12)*.85);` + TAIL }));
    this.o.frustumCulled = false; this.o.visible = false; if (I.length) world.root.add(this.o);
  }
  // Returns metres to the nearest one, for the sound
  update(rain, time, night, x, z) { this.o.visible = rain; if (!rain) return Infinity; this.o.material.uniforms.time.value = time % 1000; this.o.material.uniforms.light.value = [.9, .55, .1][night]; return Math.min(Infinity, ...this.spots.map(q => Math.hypot(q.x - x, q.z - z))); }
}
