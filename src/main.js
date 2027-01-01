import * as THREE from 'three';
import { RouteMap } from './map.js';
import { World } from './world.js';
import { Bus, SPEC, autopilot } from './bus.js';
import { loadBus } from './model.js';
import { Sound } from './sound.js';

const $ = id => document.getElementById(id), base = import.meta.env.BASE_URL + 'map/wai-panchgani';
const fetchOk = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r; };
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene(), HAZE = '#c3d0d2'; scene.background = new THREE.Color(HAZE); scene.fog = new THREE.Fog(HAZE, 250, 1850);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 6000);
const hemi = new THREE.HemisphereLight('#dcebf5', '#8a7550', 1.9); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d2', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 320 }); scene.add(sun, sun.target);
const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color(HAZE) }, b: { value: new THREE.Color('#5f9ac4') } },
  vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying float h;uniform vec3 a,b;void main(){gl_FragColor=vec4(mix(a,b,smoothstep(.02,.55,h)),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); scene.add(sky);

// Time of day. The bus paint and glass reflect a small copy of the sky.
const TIMES = [
  { name: 'Morning', haze: '#c3d0d2', top: '#5f9ac4', sun: '#fff0d2', power: 3, hemi: 1.9, at: [90, 130, 70], fog: 1850 },
  { name: 'Dusk', haze: '#d39a78', top: '#4c5c86', sun: '#ff9a5c', power: 1.7, hemi: .85, at: [-130, 38, -40], fog: 1500 },
  { name: 'Night', haze: '#0c1320', top: '#04070f', sun: '#7f9bd0', power: .5, hemi: .34, at: [60, 120, -80], fog: 900 },
];
const pmrem = new THREE.PMREMGenerator(renderer); let time = 0, env = null;
function setTime(i) {
  time = i; const t = TIMES[i]; scene.background.set(t.haze); scene.fog.color.set(t.haze); scene.fog.far = t.fog; sky.material.uniforms.a.value.set(t.haze); sky.material.uniforms.b.value.set(t.top);
  sun.color.set(t.sun); sun.intensity = t.power; hemi.intensity = t.hemi;
  const s = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })), p = dome.geometry.attributes.position, c = new Float32Array(p.count * 3), q = new THREE.Color();
  for (let k = 0; k < p.count; k++) { const h = p.getY(k) / 50; (h < 0 ? q.set('#6f6a48').multiplyScalar(Math.max(.03, t.hemi / 2)) : q.set(t.haze).lerp(new THREE.Color(t.top), Math.min(1, h * 1.6))).toArray(c, k * 3); }
  dome.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); s.add(dome); env?.dispose(); env = pmrem.fromScene(s, 0, .1, 100); scene.environment = env.texture; scene.environmentIntensity = .75; dome.geometry.dispose(); dome.material.dispose();
}
const ctl = { door: false, lights: 0, signal: 0, wipers: false }; let sound = null, muted = false, turned = false, clock = 0;
const gaze = { yaw: 0, pitch: 0, drag: null };
let data, map, world, bus, model, running = false, auto = false, cam = 0, arrived = false, notice = '', noticeUntil = 0;
const keys = new Set(), input = { throttle: 0, brake: 0, steer: 0 }, mini = $('mini').getContext('2d'), CAMS = ['Chase', 'Driver', 'Overhead'];
const say = (t, s = 2.5) => { notice = t; noticeUntil = performance.now() + s * 1000; };

function start(dir) {
  world?.dispose();
  map = new RouteMap(data.json, data.heights, dir === 'down'); world = new World(scene, map);
  bus = new Bus(map); bus.parked = false; model.setBoard(map.places[0].mr, map.places.at(-1).mr); Object.assign(ctl, { door: false, signal: 0, wipers: false });
  arrived = auto = false; Object.assign(input, { throttle: 0, brake: 0, steer: 0 }); world.update(bus.x, bus.z, 1500); snap = true;
}
function show(play) { running = play; $('menu').hidden = play; $('hud').hidden = !play; $('resume').hidden = play || !bus; keys.clear(); document.activeElement?.blur();
  if (play && !sound) sound = new Sound(); sound?.ctx[play && !muted ? 'resume' : 'suspend'](); }
function press(k) {
  if (k === 'Escape' || k === 'KeyM') return show(!running);
  if (!running) return;
  if (k === 'KeyC') { cam = (cam + 1) % CAMS.length; snap = true; say(CAMS[cam] + ' camera', 1); }
  if (k === 'KeyP') bus.parked = !bus.parked;
  if (k === 'KeyX') bus.exhaust = !bus.exhaust;
  if (k === 'KeyF') { if (Math.abs(bus.v) < .5) bus.setGear(bus.gear < 0 ? 1 : -1); else say('Stop before changing direction'); }
  if (k === 'KeyT') { if (ctl.door || Math.abs(bus.v) < 1.4) ctl.door = !ctl.door; else say('Stop before opening the door'); }
  if (k === 'KeyL') { ctl.lights = (ctl.lights + 1) % 3; say(['Lights off', 'Headlights: low beam', 'Headlights: high beam'][ctl.lights], 1.2); }
  if (k === 'KeyK') ctl.wipers = !ctl.wipers;
  if (k === 'Comma' || k === 'Period') { const d = k === 'Comma' ? 1 : -1; ctl.signal = ctl.signal === d ? 0 : d; turned = false; }
  if (k === 'KeyN') { setTime((time + 1) % TIMES.length); say(TIMES[time].name, 1.2); }
  if (k === 'KeyU') { muted = !muted; sound?.ctx[muted ? 'suspend' : 'resume'](); say(muted ? 'Sound off' : 'Sound on', 1.2); }
  if (k === 'KeyG') { bus.auto = !bus.auto; say(bus.auto ? 'Automatic gears' : 'Manual gears: Q and E'); }
  if (k === 'KeyE' && bus.gear > 0) bus.setGear(bus.gear + 1);
  if (k === 'KeyQ' && bus.gear > 1) bus.setGear(bus.gear - 1);
  if (k === 'KeyR') { bus.place(bus.s); snap = true; }
  if (k === 'KeyO') { auto = !auto; bus.parked = bus.exhaust = false; say(auto ? 'Auto driver on' : 'You have control'); }
}
addEventListener('keydown', e => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (running && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); press(e.code); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && running) show(false); });
for (const b of document.querySelectorAll('[data-key]')) b.onclick = () => { press(b.dataset.key); b.blur(); };
for (const b of document.querySelectorAll('[data-dir]')) b.onclick = () => { start(b.dataset.dir); show(true); };
for (const b of document.querySelectorAll('[data-hold]')) { b.onpointerdown = e => { b.setPointerCapture(e.pointerId); keys.add(b.dataset.hold); b.classList.add('down'); }; b.onpointerup = b.onpointercancel = () => { keys.delete(b.dataset.hold); b.classList.remove('down'); }; }
$('more').onclick = () => $('more').setAttribute('aria-expanded', document.querySelector('nav').classList.toggle('open'));
addEventListener('contextmenu', e => { if (running) e.preventDefault(); });  // a long press on a pedal is not a menu
const canvas = $('view');
canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); gaze.drag = [e.clientX, e.clientY, gaze.yaw, gaze.pitch]; };
canvas.onpointermove = e => { if (gaze.drag) { const [x, y, a, b] = gaze.drag; gaze.yaw = Math.max(-2.9, Math.min(2.9, a + (e.clientX - x) * .005)); gaze.pitch = Math.max(-.7, Math.min(.5, b + (e.clientY - y) * .004)); } };
canvas.onpointerup = canvas.onpointercancel = () => { gaze.drag = null; };
// Touch steering wheel: turn it round its centre, full lock at 120 degrees. It springs back when let go.
const wheel = $('wheel'), LOCK = 2.1; let turn = 0, grip = null;
const gripAt = e => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
wheel.onpointerdown = e => { wheel.setPointerCapture(e.pointerId); grip = gripAt(e); };
wheel.onpointermove = e => { if (grip === null) return; const a = gripAt(e), d = a - grip; turn = Math.max(-LOCK, Math.min(LOCK, turn + Math.atan2(Math.sin(d), Math.cos(d)))); grip = a; };
wheel.onpointerup = wheel.onpointercancel = () => { grip = null; };
$('resume').onclick = () => show(true);

const held = (...k) => k.some(x => keys.has(x)) ? 1 : 0, toward = (v, t, d) => v + Math.max(-d, Math.min(d, t - v));
function drive(dt) {
  if (grip === null) turn = toward(turn, 0, dt * 7);
  wheel.style.transform = `rotate(${turn}rad)`;
  if (auto) Object.assign(input, autopilot(bus));
  else {
    const back = bus.gear < 0;
    input.throttle = toward(input.throttle, held('KeyW', 'ArrowUp'), dt * 2);
    input.brake = toward(input.brake, held('Space') || held('KeyS', 'ArrowDown') * .65, dt * (held('KeyS', 'ArrowDown', 'Space') ? 1.3 : 4));
    input.steer = held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight') - turn / LOCK;
    if (back && input.brake) input.throttle = 0;
  }
  const n = Math.ceil(dt * 90); for (let i = 0; i < n; i++) bus.step(dt / n, input);
  // The indicator cancels when the wheel comes back after a turn
  if (ctl.signal) { if (bus.steer * ctl.signal > .12) turned = true; else if (turned && bus.steer * ctl.signal < .03) ctl.signal = 0; }
}

let snap = true; const want = new THREE.Vector3(), aim = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function view(dt) {
  if (!gaze.drag) { const k = Math.exp(-dt * 4); gaze.yaw *= k; gaze.pitch *= k; }
  const f = [Math.sin(bus.heading), Math.cos(bus.heading)], far = cam !== 1; let fov = 62;
  if (cam === 1) {
    fov = 70; model.root.updateMatrixWorld(true); model.body.localToWorld(camera.position.copy(model.eye));
    // Look into the bend, as a driver does. Dragging turns the head.
    const a = bus.steer * .55 + gaze.yaw, p = -.17 + gaze.pitch;
    look.set(model.eye.x + Math.sin(a) * Math.cos(p), model.eye.y + Math.sin(p), model.eye.z + Math.cos(a) * Math.cos(p)); model.body.localToWorld(look); up.set(0, 1, 0);
  } else if (cam === 0) {
    const a = bus.heading - gaze.yaw; want.set(bus.x - Math.sin(a) * 13, bus.y + 5.6 + gaze.pitch * 9, bus.z - Math.cos(a) * 13); want.y = Math.max(want.y, map.terrain(want.x, want.z) + 1.5);
    const ahead = 2.3 + 4.7 * Math.max(0, Math.cos(gaze.yaw)); aim.set(bus.x + f[0] * ahead, bus.y + 1.9, bus.z + f[1] * ahead); const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    camera.position.lerp(want, k); look.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 12)); up.set(0, 1, 0);
  } else { camera.position.set(bus.x + f[0] * 10, bus.y + 65, bus.z + f[1] * 10); look.set(bus.x + f[0] * 10, bus.y, bus.z + f[1] * 10); up.set(f[0], 0, f[1]); }
  camera.up.copy(up); camera.lookAt(look); snap = false;
  if (camera.fov !== fov || camera.near !== (far ? .5 : .06)) { camera.fov = fov; camera.near = far ? .5 : .06; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position); sun.target.position.set(bus.x, bus.y, bus.z); const o = TIMES[time].at; sun.position.set(bus.x + o[0], bus.y + o[1], bus.z + o[2]);
}

function hud() {
  const next = map.places.find(p => p.s > bus.s + 20) ?? map.places.at(-1), left = Math.max(0, next.s - bus.s - SPEC.wheelbase), set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  set('place', `${next.mr} ${next.name}`); set('dist', left > 950 ? (left / 1000).toFixed(1) + ' km' : Math.round(left / 10) * 10 + ' m');
  set('speed', String(Math.round(Math.abs(bus.v) * 3.6))); set('gear', bus.gear < 0 ? 'R' : bus.gear + (bus.auto ? 'A' : '')); set('rpm', Math.round(bus.rpm / 50) * 50 + ' rpm'); set('grade', Math.round(bus.grade * 100) + '%');
  $('hud').classList.toggle('cab', cam === 1); $('air').value = bus.air; $('heat').value = bus.temp;
  document.querySelector('[data-key=KeyP]').classList.toggle('on', bus.parked); document.querySelector('[data-key=KeyX]').classList.toggle('on', bus.exhaust); document.querySelector('[data-key=KeyF]').classList.toggle('on', bus.gear < 0);
  if (!arrived && left < 30 && Math.abs(bus.v) < .3 && next === map.places.at(-1)) { arrived = true; auto = false; bus.parked = true; say(`${next.name} reached. Open the menu to drive back.`, 12); }
  set('msg', performance.now() < noticeUntil ? notice : bus.scrape ? 'Touching the parapet' : bus.air < 3.5 ? 'Low air: brakes locked, wait for pressure' : bus.fade < .85 ? 'Brakes fading: use low gear and the exhaust brake' : bus.parked ? 'Release the parking brake' : ctl.door && Math.abs(bus.v) > .5 ? 'Passenger door is open' : '');
  for (const [k, on] of [['KeyT', ctl.door], ['KeyL', ctl.lights], ['Comma', ctl.signal > 0], ['Period', ctl.signal < 0]]) document.querySelector(`[data-key=${k}]`).classList.toggle('on', !!on);
  // Heading-up view of the next bends
  const c = mini, S = 180, k = .3, sn = Math.sin(bus.heading), cs = Math.cos(bus.heading), to = i => { const dx = map.x[i] - bus.x, dz = map.z[i] - bus.z; return [S / 2 - (dx * cs - dz * sn) * k, S * .72 - (dx * sn + dz * cs) * k]; };
  c.clearRect(0, 0, S, S); c.beginPath(); for (let i = Math.max(0, bus.idx - 120); i < Math.min(map.n, bus.idx + 220); i++) c.lineTo(...to(i)); c.lineWidth = 6; c.lineJoin = 'round'; c.strokeStyle = '#f4f1e6'; c.stroke();
  c.fillStyle = '#e0352b'; c.beginPath(); c.moveTo(S / 2, S * .72 - 11); c.lineTo(S / 2 + 7, S * .72 + 7); c.lineTo(S / 2 - 7, S * .72 + 7); c.fill();
}

// Low graphics: fewer pixels, no shadows, mirrors refreshed less often. Phones start on Low.
let low = matchMedia('(pointer:coarse)').matches, ratio, slow = 0, skip = 0;
try { low = JSON.parse(localStorage.getItem('low')) ?? low; } catch { /* storage blocked: keep the default */ }
function quality() { ratio = Math.min(devicePixelRatio, 1.5) * (low ? .7 : 1); slow = 0; sun.castShadow = !low; $('quality').textContent = `Graphics: ${low ? 'Low' : 'High'}`; resize(); }
$('quality').onclick = () => { low = !low; try { localStorage.setItem('low', low); } catch { /* not remembered */ } quality(); };
// Lower the resolution further on slow devices.
function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); quality();
let last = performance.now();
function frame(now) {
  const real = (now - last) / 1000, dt = Math.min(.05, Math.max(.001, real)); last = now;
  if (running) { slow = real > 1 / 32 && real < .5 ? slow + 1 : Math.max(0, slow - 1); if (slow > 90 && ratio > .65) { ratio = Math.max(.65, ratio * .8); slow = 0; resize(); } drive(dt); hud(); }
  clock += running ? dt : 0; const state = { ...ctl, night: time === 2, brake: bus.parked ? 0 : input.brake, throttle: input.throttle, horn: running && held('KeyH'), inside: cam === 1 };
  state.blink = model.sync(bus, state, running ? dt : .001, clock); if (running) sound?.update(bus, state);
  world.update(bus.x, bus.z); view(dt); if (cam === 1 && (!low || ++skip % 3 === 0)) model.renderMirror(renderer, scene, camera); renderer.render(scene, camera);
}
try {
  const [json, heights, loaded] = await Promise.all([fetchOk(base + '.json').then(r => r.json()), fetchOk(base + '.bin').then(r => r.arrayBuffer()), loadBus(import.meta.env.BASE_URL + 'models/lalpari.bin')]);
  model = loaded; scene.add(model.root); setTime(0);
  data = { json, heights: new Int16Array(heights) }; $('credit').textContent = json.attribution;
  start('up'); $('resume').hidden = true; model.warm(renderer, scene, camera); renderer.setAnimationLoop(frame);
  for (const b of document.querySelectorAll('[data-dir]')) b.disabled = false;
  $('load').remove();
  if (import.meta.env.DEV) window.game = { get bus() { return bus; }, get map() { return map; }, get world() { return world; }, renderer, press, frame, camera, scene, input, drive, ctl, gaze, Sound, get model() { return model; }, get sound() { return sound; } };
} catch (e) { $('load').textContent = 'The game could not load. ' + e.message; throw e; }
