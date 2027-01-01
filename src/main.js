import * as THREE from 'three';
import { RouteMap } from './map.js';
import { World, rng } from './world.js';
import { Fx } from './fx.js';
import { Bus } from './bus.js';
import { Traffic } from './traffic.js';
import { Fleet } from './fleet.js';
import { Duty, FAULTS, clockText } from './duty.js';
import { loadBus } from './model.js';
import { Sound } from './sound.js';
import { Walker, floorAt, toBus } from './walk.js';
import { picker } from './picker.js';
import { Party } from './party.js';

// tools/shot.mjs opens the game with ?shot={...} to get the same picture every time.
const SHOT = import.meta.env.DEV && JSON.parse(new URLSearchParams(location.search).get('shot')); if (SHOT) Math.random = rng(1);
const $ = id => document.getElementById(id); picker($('pick'));
const base = import.meta.env.BASE_URL + 'map/';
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
// From level 3 the sun is the one strong light: lower and warmer, with cool light from the sky in the shadows.
const LOOK = [{ sun: '#ffd79c', power: 5.2, hemi: .8, at: [105, 74, 58], env: .9 }, { sun: '#ff8a48', power: 2.9, hemi: .5, at: [-120, 30, -36], env: .9 }, { sun: '#8fa9dc', power: .75, hemi: .36, at: [60, 120, -80], env: .8 }];
const WET = { haze: ['#a9b2b5', '#8a7f80', '#0d131c'], top: ['#7f8c94', '#525769', '#070a10'], fog: 1000 };
let level = 0, rain = false;
const pmrem = new THREE.PMREMGenerator(renderer); let time = 0, env = null;
function setTime(i) {
  time = i; const t = { ...TIMES[i], ...level >= 3 && LOOK[i] }; if (rain) Object.assign(t, { haze: WET.haze[i], top: WET.top[i], fog: WET.fog, power: t.power * (i === 2 ? .6 : .3), hemi: t.hemi * 1.25 }); sunAt = t.at; scene.background.set(t.haze); scene.fog.color.set(t.haze); scene.fog.far = t.fog; sky.material.uniforms.a.value.set(t.haze); sky.material.uniforms.b.value.set(t.top);
  sun.color.set(t.sun); sun.intensity = t.power; hemi.intensity = t.hemi;
  const s = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })), p = dome.geometry.attributes.position, c = new Float32Array(p.count * 3), q = new THREE.Color();
  for (let k = 0; k < p.count; k++) { const h = p.getY(k) / 50; (h < 0 ? q.set('#6f6a48').multiplyScalar(Math.max(.03, t.hemi / 2)) : q.set(t.haze).lerp(new THREE.Color(t.top), Math.min(1, h * 1.6))).toArray(c, k * 3); }
  dome.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); s.add(dome); env?.dispose(); env = pmrem.fromScene(s, 0, .1, 100); scene.environment = env.texture; scene.environmentIntensity = t.env ?? .75; base0 = { sun: sun.intensity, hemi: hemi.intensity, env: scene.environmentIntensity, far: t.fog, haze: new THREE.Color(t.haze) }; mooded = -1; dome.geometry.dispose(); dome.material.dispose();
}
let sunAt = TIMES[0].at, base0, mooded = -1;
// Inside a tunnel the daylight fades out and the lamps take over.
const GLOOM = new THREE.Color('#3b342a'), LAMP = new THREE.Color('#ffdfae');
function mood(k) {
  if (Math.abs(k - mooded) < .004) return; mooded = k; const mix = THREE.MathUtils.lerp; sun.intensity = base0.sun * (1 - k); hemi.intensity = mix(base0.hemi, level >= 3 ? 1.1 : 1.5, k); scene.environmentIntensity = mix(base0.env, .3, k); hemi.color.set('#dcebf5').lerp(LAMP, k);
  scene.fog.color.copy(base0.haze).lerp(GLOOM, k); scene.fog.far = mix(base0.far, 700, k); scene.background.copy(scene.fog.color);
}
const ctl = { door: false, lights: 0, signal: 0, wipers: false }; let sound = null, muted = false, turned = false, clock = 0;
const gaze = { yaw: 0, pitch: 0, drag: null };
const data = {}; let route = 'wai-panchgani', map, world, duty, bus, model, traffic, fleet = new Fleet(scene), honk = false, running = false, auto = false, cam = 0, arrived = 0, notice = '', noticeUntil = 0;
let foot = null; // the driver, when not in the seat
const figure = person(); scene.add(figure.root); const cab = () => cam === 1 && !foot;
const keys = new Set(), input = { throttle: 0, brake: 0, steer: 0 }, mini = $('mini').getContext('2d'), CAMS = ['Chase', 'Driver', 'Overhead'];
const say = (t, s = 2.5) => { notice = t; noticeUntil = performance.now() + s * 1000; };

// Driver in khaki, with legs and arms that swing
function person() {
  const root = new THREE.Group(), mat = c => new THREE.MeshLambertMaterial({ color: c }), khaki = mat('#b08d57'), skin = mat('#8a5638'), dark = mat('#201a17'), add = (g, m, x, y, z, to = root) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; to.add(o); return o; };
  const limb = (x, y, len, r, m, end) => { const g = new THREE.Group(); g.position.set(x, y, 0); root.add(g); add(new THREE.CapsuleGeometry(r, len - r * 2, 4, 8), m, 0, -len / 2, 0, g); end(g); return g; };
  const legs = [1, -1].map(s => limb(s * .1, .86, .8, .085, khaki, g => add(new THREE.BoxGeometry(.1, .08, .26), dark, 0, -.81, .05, g))), arms = [1, -1].map(s => limb(s * .25, 1.4, .6, .055, khaki, g => add(new THREE.SphereGeometry(.055, 8, 6), skin, 0, -.62, 0, g)));
  add(new THREE.CapsuleGeometry(.17, .32, 4, 12), khaki, 0, 1.14, 0).scale.set(1.15, 1, .75); add(new THREE.BoxGeometry(.37, .05, .27), dark, 0, .9, 0); add(new THREE.CylinderGeometry(.05, .06, .12, 8), skin, 0, 1.5, 0); add(new THREE.SphereGeometry(.115, 14, 10), skin, 0, 1.64, 0).scale.y = 1.15; add(new THREE.SphereGeometry(.122, 14, 10, 0, 6.3, 0, 1.5), dark, 0, 1.665, -.012);
  root.visible = false; return { root, move(w, speed) { const a = Math.sin(w.pace * .62) * Math.min(1, Math.abs(speed) / 1.5) * (speed > 2.5 ? .85 : .5); legs[0].rotation.x = a; legs[1].rotation.x = -a; arms[0].rotation.x = -a * .8; arms[1].rotation.x = a * .8; root.position.set(w.x, w.y + .04 + Math.abs(Math.cos(w.pace * .62)) * .025, w.z); root.rotation.y = w.heading; } };
}
function getDown() {
  if (!foot) { if (Math.abs(bus.v) > .3) return say('Stop before leaving the seat'); auto = false; bus.parked = true; ctl.door = true; foot = new Walker(map, world.solids); say('Parking brake on. Walk out through the front door', 3); }
  else if (foot.inside) { foot = null; say('Back in the driver’s seat'); }
  else if (foot.nearDoor(bus)) { ctl.door = true; foot.board(); say('Press B again to sit down'); }
  else return say('Walk to the front door of the bus to get in');
  snap = true; gaze.yaw = gaze.pitch = 0; figure.root.visible = !!foot && !foot.inside;
}
// Buses waiting at the stands share the shape of the driven bus.
let spare; function parkBuses() {
  spare ??= model.spare();
  for (const q of world.parked) { const o = spare.clone(true); o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.heading, 0); world.addSegment(o, q.s); }
}
async function load(name) { // a route is fetched the first time it is chosen
  if (data[name]) return; const get = (end, how) => fetchOk(base + name + end).then(how), [json, heights, cover] = await Promise.all([get('.json', r => r.json()), get('.dat', r => r.arrayBuffer()), get('-cover.dat', r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]);
  data[name] = { json: { ...json, cover: new Uint8Array(cover) }, heights: new Int16Array(heights) };
}
function start(dir, slot = 0, near = 0) {
  world?.dispose(); const { json, heights } = data[route]; $('credit').textContent = json.attribution;
  map = new RouteMap(json, heights, dir === 'down'); world = new World(scene, map); duty = new Duty(map); duty.stops[0].s += slot * 13; // in a room the buses stand one behind the other
  traffic = new Traffic(map, duty.stops, Math.random, low ? 8 : 12); world.addStops(duty.stops); parkBuses(); world.setLevel(level); fx.cut = true; $('result').hidden = true;
  foot = null; figure.root.visible = false; const k = duty.stops.findLastIndex((q, i) => q.s < near && i < duty.stops.length - 1); bus = new Bus(map, k > 0 ? duty.stops[k].s - 6.2 : 15 + slot * 13); if (k > 0) duty.join(k); bus.parked = false; model.setBoard(map.places[0].mr, map.places.at(-1).mr); Object.assign(ctl, { door: false, signal: 0, wipers: false });
  auto = false; arrived = 0; Object.assign(input, { throttle: 0, brake: 0, steer: 0 }); world.update(bus.x, bus.z, 1500); snap = true;
}
// Friends' room: the leader's choice of road and sky starts the same drive for everyone
const party = new Party(scene, { tell: t => say(t, 3), sky: q => { if (q.time !== time || q.rain !== rain) { rain = q.rain; setTime(q.time); } },
  end: () => { if (traffic) traffic.all = []; },
  start: async r => { const mine = party.run; party.note('Loading the road…'); try { await Promise.all([ready, load(r.map), new Promise(ok => setTimeout(ok, 300))]); if (!party.live || party.run !== mine) return; route = r.map; map = new RouteMap(data[route].json, data[route].heights, r.dir === 'down'); party.begin(map); start(r.dir, party.slot, party.ahead()); party.panel(); show(true); } catch (e) { party.note('Could not load the road. Leave the room and join again.'); throw e; } } });
const skyLocked = () => party.live && !party.lead;
// Phones: full screen and sideways. Must be called straight from a tap. iPhones refuse both, so #turn asks the player instead.
const touch = matchMedia('(pointer:coarse)'), upright = matchMedia('(pointer:coarse) and (orientation:portrait)');
async function sideways() { if (!touch.matches) return; try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* not allowed here */ } }
$('turn').onclick = sideways;
function show(play) { running = play; $('menu').hidden = play; $('hud').hidden = !play; $('resume').hidden = play || !bus || party.live && !party.room.route; keys.clear(); if (!play && party.live && bus) { bus.v = 0; bus.parked = true; party.tell(bus, ctl, { brake: 0, horn: false, aboard: duty.aboard, away: true }, true); } // the others see a parked bus
  document.activeElement?.blur();
  if (play && !sound) sound = new Sound(); sound?.ctx[play && !muted ? 'resume' : 'suspend'](); }
function press(k) {
  if (k === 'Escape' || k === 'KeyM') return show(!running);
  if (!running) return;
  if (k === 'KeyC') { cam = (cam + 1) % CAMS.length; snap = true; say(CAMS[cam] + ' camera', 1); }
  if (k === 'KeyB') getDown();
  if (foot && /^Key[PXFGEQO]$/.test(k)) return say('Sit in the driver’s seat first'); // these are worked from the seat
  if (k === 'KeyP') bus.parked = !bus.parked;
  if (k === 'KeyX') bus.exhaust = !bus.exhaust;
  if (k === 'KeyF') { if (Math.abs(bus.v) < .5) bus.setGear(bus.gear < 0 ? 1 : -1); else say('Stop before changing direction'); }
  if (k === 'KeyT') { if (ctl.door || Math.abs(bus.v) < 1.4) ctl.door = !ctl.door; else say('Stop before opening the door'); }
  if (k === 'KeyL') { ctl.lights = (ctl.lights + 1) % 3; say(['Lights off', 'Headlights: low beam', 'Headlights: high beam'][ctl.lights], 1.2); }
  if (k === 'KeyK') ctl.wipers = !ctl.wipers;
  if (k === 'Comma' || k === 'Period') { const d = k === 'Comma' ? 1 : -1; ctl.signal = ctl.signal === d ? 0 : d; turned = false; }
  if ((k === 'KeyN' || k === 'KeyV') && skyLocked()) return say('The room leader sets the time and weather');
  if (k === 'KeyN') { setTime((time + 1) % TIMES.length); say(TIMES[time].name, 1.2); }
  if (k === 'KeyV') { rain = !rain; setTime(time); say(rain ? 'Rain' : 'Clear sky', 1.2); }
  if ((k === 'KeyN' || k === 'KeyV') && party.live) party.link.send({ t: 'sky', sky: { time, rain } });
  if (/^Digit\d$/.test(k)) { chosen = true; setLevel(+k[5]); say(`Graphics level ${level}`, 1.2); }
  if (k === 'KeyU') { muted = !muted; sound?.ctx[muted ? 'suspend' : 'resume'](); say(muted ? 'Sound off' : 'Sound on', 1.2); }
  if (k === 'KeyG') { bus.auto = !bus.auto; say(bus.auto ? 'Automatic gears' : 'Manual gears: Q and E'); }
  if (k === 'KeyE' && bus.gear > 0) bus.setGear(bus.gear + 1);
  if (k === 'KeyQ' && bus.gear > 1) bus.setGear(bus.gear - 1);
  if (k === 'KeyR') { if (foot) { foot = null; figure.root.visible = false; } else { bus.place(bus.s); traffic.clear(bus.s + 2); } snap = true; }
  if (k === 'KeyO') { auto = !auto; bus.parked = bus.exhaust = false; say(auto ? 'Auto driver on' : 'You have control'); }
}
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (running && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); keys.add(e.code); press(e.code); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && running) show(false); if (!document.hidden) party.link && !party.link.done && party.link.check(); });
for (const b of document.querySelectorAll('[data-key]')) b.onclick = () => { press(b.dataset.key); b.blur(); };
for (const b of document.querySelectorAll('[data-dir]')) b.onclick = async () => {
  if (party.live) { if (!party.lead) return party.note('The room leader chooses the road.'); sideways(); return void party.link.send({ t: 'go', route: { map: b.dataset.map, dir: b.dataset.dir } }); }
  sideways();
  const note = b.querySelector('small'), was = note.textContent, all = document.querySelectorAll('[data-dir]'); for (const q of all) q.disabled = true;
  try { if (!data[b.dataset.map]) { note.textContent = 'Loading the road…'; await load(b.dataset.map); } note.textContent = was; route = b.dataset.map; start(b.dataset.dir); show(true); } catch { note.textContent = 'Could not load. Check your connection and try again'; }
  for (const q of all) q.disabled = false;
};
for (const b of document.querySelectorAll('[data-hold]')) { b.onpointerdown = e => { b.setPointerCapture(e.pointerId); keys.add(b.dataset.hold); b.classList.add('down'); }; b.onpointerup = b.onpointercancel = () => { keys.delete(b.dataset.hold); b.classList.remove('down'); }; }
$('more').onclick = () => $('more').setAttribute('aria-expanded', document.querySelector('nav').classList.toggle('open'));
addEventListener('contextmenu', e => { if (running) e.preventDefault(); });  // a long press on a pedal is not a menu
const canvas = $('view'), fx = new Fx(renderer); fx.attach(scene);
canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); gaze.drag = [e.clientX, e.clientY, gaze.yaw, gaze.pitch]; };
canvas.onpointermove = e => { if (gaze.drag) { const [x, y, a, b] = gaze.drag; gaze.yaw = Math.max(-2.9, Math.min(2.9, a + (e.clientX - x) * .005)); gaze.pitch = Math.max(-.7, Math.min(.5, b + (e.clientY - y) * .004)); } };
canvas.onpointerup = canvas.onpointercancel = () => { gaze.drag = null; };
// Touch steering wheel: turn it round its centre, full lock at 120 degrees. It springs back when let go.
const wheel = $('wheel'), LOCK = 2.1; let turn = 0, grip = null;
const gripAt = e => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
wheel.onpointerdown = e => { wheel.setPointerCapture(e.pointerId); grip = gripAt(e); };
wheel.onpointermove = e => { if (grip === null) return; const a = gripAt(e), d = a - grip; turn = Math.max(-LOCK, Math.min(LOCK, turn + Math.atan2(Math.sin(d), Math.cos(d)))); grip = a; };
wheel.onpointerup = wheel.onpointercancel = () => { grip = null; };
$('resume').onclick = () => { sideways(); show(true); };

const held = (...k) => k.some(x => keys.has(x)) ? 1 : 0, toward = (v, t, d) => v + Math.max(-d, Math.min(d, t - v));
const doorway = new THREE.Vector3();
function result() {
  const d = duty, n = d.score, late = Math.round(d.late / 60), word = n >= 90 ? 'शाब्बास! Excellent duty' : n >= 70 ? 'Good duty' : n >= 50 ? 'Fair duty' : 'The depot manager wants a word';
  const rows = [['Passengers carried', d.carried], ['Fares collected', '₹' + d.fares], ['Arrival', late > 0 ? `${late} min late` : 'On time'], ...Object.entries(d.faults).map(([k, c]) => [FAULTS[k][0], `${c} × −${FAULTS[k][1]}`])];
  $('result').replaceChildren(...[['h2', `${d.usedAuto ? 'Auto driver helped: ' : ''}${n} / 100`], ['b', word], ...rows.map(r => ['p', r.join(': ')])].map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text }))); $('result').hidden = false;
}
function drive(dt) {
  if (grip === null) turn = toward(turn, 0, dt * 7);
  wheel.style.transform = `rotate(${turn}rad)`;
  if (foot) {
    Object.assign(input, { throttle: 0, brake: 0, steer: 0 });
    const what = foot.step(dt, { turn: Math.max(-1, Math.min(1, held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight') - turn / LOCK * 1.6)), go: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'), run: held('ShiftLeft', 'ShiftRight') }, bus, ctl.door);
    if (what === 'out') { snap = true; figure.root.visible = true; say('You are on the road. Hold Shift to run', 3); } if (what === 'shut') say('Open the door first'); if (!foot.inside) figure.move(foot, foot.v);
  } else if (auto) { const road = traffic.help(bus, dt, duty.gap(bus)); honk = road.horn; Object.assign(input, duty.auto(bus, ctl, road)); }
  else {
    const back = bus.gear < 0;
    input.throttle = toward(input.throttle, held('KeyW', 'ArrowUp'), dt * 2);
    input.brake = toward(input.brake, held('Space') || held('KeyS', 'ArrowDown') * .65, dt * (held('KeyS', 'ArrowDown', 'Space') ? 1.3 : 4));
    input.steer = held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight') - turn / LOCK;
    if (back && input.brake) input.throttle = 0;
  }
  const n = Math.ceil(dt * 90); for (let i = 0; i < n; i++) bus.step(dt / n, input);
  if (!auto || foot) honk = false; if (party.live) { if (traffic.share(bus, party.list) && Math.abs(bus.v) > .3) say('You bumped a friend’s bus', 1.5); for (const c of party.list) if (c.toot) sound?.toot('bus', c.far); } else traffic.update(dt, bus, { horn: honk || !!held('KeyH'), foot: foot && !foot.inside ? foot : null, merging: ctl.signal < 0 || map.yard(bus.s) > 0 && bus.v > .5 });
  if (traffic.toot) sound?.toot(traffic.toot.kind, Math.hypot(traffic.toot.x - bus.x, traffic.toot.z - bus.z));
  for (const e of duty.update(dt, bus, ctl.door)) {
    if (e.bell) sound?.bell(e.bell); if (e.say) say(e.say); if (e.speak && !muted) sound?.speak(e.speak); if (e.board !== undefined) world.board(e.board); if (e.alight !== undefined) world.alight(e.alight);
    if (e.done) { auto = false; bus.parked = true; arrived = clock; say(`${duty.stop.name} reached. Duty complete!`, 4); }
  }
  world.walk(dt, model.body.localToWorld(doorway.set(1.35, 0, 5.05)));
  if (arrived && clock > arrived + 3.5) { arrived = 0; result(); show(false); }
  // The indicator cancels when the wheel comes back after a turn
  if (ctl.signal) { if (bus.steer * ctl.signal > .12) turned = true; else if (turned && bus.steer * ctl.signal < .03) ctl.signal = 0; }
}

let snap = true, eyeY = 1.08; const want = new THREE.Vector3(), aim = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function view(dt) {
  if (!gaze.drag) { const k = Math.exp(-dt * 4); gaze.yaw *= k; gaze.pitch *= k; }
  const f = [Math.sin(bus.heading), Math.cos(bus.heading)], far = cam !== 1 && !foot?.inside, deep = map.depth(bus.s), who = foot && !foot.inside ? foot : bus; let fov = 62;
  mood(Math.min(1, deep / 110));
  if (foot) {
    fov = 68; const a = foot.heading - gaze.yaw, p = -.06 + gaze.pitch; up.set(0, 1, 0);
    if (foot.inside) { model.root.updateMatrixWorld(true); eyeY = snap ? floorAt(foot.x) : eyeY + (floorAt(foot.x) - eyeY) * Math.min(1, dt * 9); const y = eyeY + 1.58 + Math.sin(foot.pace) * .012; model.body.localToWorld(camera.position.set(foot.x, y, foot.z)); model.body.localToWorld(look.set(foot.x + Math.sin(a), y + Math.sin(p), foot.z + Math.cos(a))); }
    else if (cam === 1) { camera.position.set(foot.x, foot.y + 1.66, foot.z); look.set(foot.x + Math.sin(a), foot.y + 1.66 + Math.sin(p), foot.z + Math.cos(a)); }
    else {
      let d = 4.4; while (d > 1 && foot.blocked(bus, foot.x - Math.sin(a) * d, foot.z - Math.cos(a) * d)) d -= .3; // stay out of the bus and houses
      want.set(foot.x - Math.sin(a) * d, foot.y + 1.5 + d * .2 + gaze.pitch * 3, foot.z - Math.cos(a) * d); want.y = Math.max(want.y, (foot.ground(want.x, want.z) ?? foot.y) + .4); aim.set(foot.x, foot.y + 1.45, foot.z); camera.position.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 9)); look.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 16));
    }
  } else if (cam === 1) {
    fov = 70; model.root.updateMatrixWorld(true); model.body.localToWorld(camera.position.copy(model.eye));
    // Look into the bend, as a driver does. Dragging turns the head.
    const a = bus.steer * .55 + gaze.yaw, p = -.17 + gaze.pitch;
    look.set(model.eye.x + Math.sin(a) * Math.cos(p), model.eye.y + Math.sin(p), model.eye.z + Math.cos(a) * Math.cos(p)); model.body.localToWorld(look); up.set(0, 1, 0);
  } else if (cam === 0 || deep) { // the overhead view cannot see into a tunnel
    const a = bus.heading - gaze.yaw; want.set(bus.x - Math.sin(a) * 13, bus.y + 5.6 + gaze.pitch * 9, bus.z - Math.cos(a) * 13); if (!map.kindAt(bus.s - 13)) want.y = Math.max(want.y, map.terrain(want.x, want.z) + 1.5);
    const ahead = 2.3 + 4.7 * Math.max(0, Math.cos(gaze.yaw)); aim.set(bus.x + f[0] * ahead, bus.y + 1.9, bus.z + f[1] * ahead); const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    camera.position.lerp(want, k); look.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 12)); up.set(0, 1, 0);
  } else { camera.position.set(bus.x + f[0] * 10, bus.y + 65, bus.z + f[1] * 10); look.set(bus.x + f[0] * 10, bus.y, bus.z + f[1] * 10); up.set(f[0], 0, f[1]); }
  camera.up.copy(up); camera.lookAt(look); snap = false;
  if (camera.fov !== fov || camera.near !== (far ? .5 : .06)) { camera.fov = fov; camera.near = far ? .5 : .06; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position); sun.target.position.set(who.x, bus.y, who.z); const o = sunAt; sun.position.set(who.x + o[0], bus.y + o[1], who.z + o[2]);
  if (level >= 3) { // move the shadow map in whole texels, so edges do not crawl
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); const m = new THREE.Matrix4().lookAt(sun.position, sun.target.position, up.set(0, 1, 0)), r = m.clone().transpose(), t = 110 / sun.shadow.mapSize.x, q = new THREE.Vector3(who.x, bus.y, who.z).applyMatrix4(r), d = new THREE.Vector3(Math.round(q.x / t) * t - q.x, Math.round(q.y / t) * t - q.y, 0).applyMatrix4(m); sun.position.add(d); sun.target.position.add(d);
  }
  if (level >= 8 && running) { const a = Math.min(1, Math.abs(bus.v) / 22) ** 2 * .012; camera.position.x += Math.sin(clock * 23) * a; camera.position.y += Math.sin(clock * 31 + 1) * a; }
}

const seatKey = document.querySelector('[data-key=KeyB]'), set2 = t => { if (seatKey.textContent !== t) seatKey.textContent = t; };
const friends = () => { const n = party.list[0], far = n && (n.far > 950 ? (n.far / 1000).toFixed(1) + ' km' : Math.round(n.far / 10) * 10 + ' m'); return n ? `${n.q.name}: ${far} ${n.s > bus.s ? 'ahead' : 'behind'}` : `Room ${party.link.code}: no friends here yet`; };
function hud() {
  const next = duty.stop, left = Math.max(0, duty.gap(bus)), set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  set('place', `${next.mr} ${next.name}`); set('friends', party.live ? friends() : ''); set('dist', left > 950 ? (left / 1000).toFixed(1) + ' km' : Math.round(left / 5) * 5 + ' m');
  set('duty', `${clockText(duty.now)} · due ${clockText(next.due)} · ${duty.aboard} aboard`); $('duty').classList.toggle('late', duty.now > next.due + 60);
  set('speed', String(Math.round(Math.abs(bus.v) * 3.6))); set('gear', bus.gear < 0 ? 'R' : bus.gear + (bus.auto ? 'A' : '')); set('rpm', Math.round(bus.rpm / 50) * 50 + ' rpm'); set('grade', Math.round(bus.grade * 100) + '%');
  $('hud').classList.toggle('cab', cab()); $('hud').classList.toggle('room', party.live); $('hud').classList.toggle('foot', !!foot); set2(foot ? foot.inside ? 'Sit down' : 'Get in' : 'Get down'); $('air').value = bus.air; $('heat').value = bus.temp;
  document.querySelector('[data-key=KeyP]').classList.toggle('on', bus.parked); document.querySelector('[data-key=KeyX]').classList.toggle('on', bus.exhaust); document.querySelector('[data-key=KeyF]').classList.toggle('on', bus.gear < 0);
  set('msg', performance.now() < noticeUntil ? notice : foot ? foot.inside ? 'Press B to sit, or walk out through the door' : foot.nearDoor(bus) ? 'Press B to get in' : '' : bus.hit ? 'You touched another vehicle' : bus.scrape ? 'Touching the parapet' : bus.air < 3.5 ? 'Low air: brakes locked, wait for pressure' : bus.fade < .85 ? 'Brakes fading: use low gear and the exhaust brake' : ctl.door && Math.abs(bus.v) > .5 ? 'Passenger door is open' : duty.hint && (duty.phase !== 'drive' || !bus.parked) ? duty.hint : bus.parked && !duty.done ? 'Release the parking brake' : '');
  for (const [k, on] of [['KeyT', ctl.door], ['KeyL', ctl.lights], ['Comma', ctl.signal > 0], ['Period', ctl.signal < 0]]) document.querySelector(`[data-key=${k}]`).classList.toggle('on', !!on);
  // Heading-up view of the next bends
  const c = mini, S = 180, k = .3, sn = Math.sin(bus.heading), cs = Math.cos(bus.heading), to = i => { const dx = map.x[i] - bus.x, dz = map.z[i] - bus.z; return [S / 2 - (dx * cs - dz * sn) * k, S * .72 - (dx * sn + dz * cs) * k]; };
  c.clearRect(0, 0, S, S); c.beginPath(); for (let i = Math.max(0, bus.idx - 120); i < Math.min(map.n, bus.idx + 220); i++) c.lineTo(...to(i)); c.lineWidth = 6; c.lineJoin = 'round'; c.strokeStyle = '#f4f1e6'; c.stroke();
  c.fillStyle = '#2b6fd0'; for (const { x, z } of party.list) { const dx = x - bus.x, dz = z - bus.z; c.beginPath(); c.arc(S / 2 - (dx * cs - dz * sn) * k, S * .72 - (dx * sn + dz * cs) * k, 7, 0, 7); c.fill(); }
  c.fillStyle = '#e0352b'; c.beginPath(); c.moveTo(S / 2, S * .72 - 11); c.lineTo(S / 2 + 7, S * .72 + 7); c.lineTo(S / 2 - 7, S * .72 + 7); c.fill();
}

// Graphics presets. Low: fewer pixels, no shadows, mirrors refreshed less often. Phones start on Low. Keys 0-9 pick any level.
const PRESETS = [['Low', 0], ['Medium', 1], ['High', 4], ['Ultra', 9]];
let preset = matchMedia('(pointer:coarse)').matches ? 0 : 1, low, ratio, slow = 0, skip = 0, chosen = false;
try { const p = JSON.parse(localStorage.getItem('graphics')); if (PRESETS[p]) { preset = p; chosen = true; } } catch { /* storage blocked: keep the default */ }
function setLevel(n) { level = n; world?.setLevel(n); fx.setLevel(n); setTime(time); }
function quality() { low = preset === 0; if (traffic) traffic.count = low ? 8 : 12; setLevel(PRESETS[preset][1]); ratio = Math.min(devicePixelRatio, 1.5) * (low ? .7 : 1); slow = 0; sun.castShadow = !low; $('quality').textContent = `Graphics: ${PRESETS[preset][0]}`; resize(); }
$('quality').onclick = () => { chosen = true; preset = (preset + 1) % PRESETS.length; try { localStorage.setItem('graphics', preset); } catch { /* not remembered */ }
  $('quality').textContent = `Graphics: ${PRESETS[preset][0]}, preparing…`; setTimeout(quality, 60); }; // the first switch builds shaders, which can take seconds
// Lower the resolution further on slow devices.
function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); quality();
let last = performance.now();
function frame(now) {
  if (!running && now - last < 120) return; // behind the menu a few pictures a second are enough: saves battery
  const real = (now - last) / 1000, dt = Math.min(.05, Math.max(.001, real)); last = now; const live = running && !upright.matches; // wait while the phone is being turned
  if (live) { slow = real > 1 / 32 && real < .5 ? slow + 1 : Math.max(0, slow - 1); if (slow > 90 && level && !chosen) { slow = 0; setLevel(0); } // the player did not ask for more, so drop the extras first
    else if (slow > 90 && ratio > .65) { ratio = Math.max(.65, ratio * .8); slow = 0; resize(); } drive(dt); hud(); }
  clock += live ? dt : 0; const state = { ...ctl, night: time === 2, brake: bus.parked ? 0 : input.brake, throttle: input.throttle, horn: live && (held('KeyH') || honk), rain: rain && !map.depth(bus.s), near: traffic.near, inside: cab() || !!foot?.inside };
  party.sync(dt, bus, model, camera, low ? 2 : 4, clock + now / 1000); party.tell(bus, ctl, { brake: state.brake, horn: state.horn, aboard: duty.aboard, away: !live });
  fleet.sync(party.live ? party.list.filter(c => !c.near) : traffic.all, time); model.setPeople(duty.aboard); model.setNear(state.inside || !!foot); state.blink = model.sync(bus, state, live ? dt : .001, clock); if (live) sound?.update(bus, state);
  world.update(bus.x, bus.z, 5, map.depth(bus.s) > 900); view(dt); if (cab() && (!low || ++skip % 3 === 0)) model.renderMirror(renderer, scene, camera); draw(dt);
}
function draw(dt) {
  const t = { ...TIMES[time], ...level >= 3 && LOOK[time] }, night = [0, .55, 1][time], sc = world.scenery; if (sc && level >= 1) sc.update(camera, bus.s, scene.fog.color, sky.material.uniforms.b.value, level >= 6 ? night : 0);
  fx.render(scene, camera, { level, night, rain: rain && !map.depth(bus.s), time: clock, haze: scene.fog.color, lamps: sc?.lamps ?? [], lights: ctl.lights, root: model.root, speed: bus.v, inside: cab() || !!foot?.inside, cheap: preset < 3, floor: bus.y, hide: level >= 5 && sc ? [...[...sc.segs.values()].flatMap(g => g.children.slice(0, 1)), ...[...world.chunks.values()].map(c => c.o)] : [], dt });
}
let isReady; const ready = new Promise(ok => { isReady = ok; }); // the bus model has loaded
async function boot() {
  if (SHOT?.map) route = SHOT.map; const [loaded] = await Promise.all([loadBus(import.meta.env.BASE_URL + 'models/lalpari.dat'), load(route)]);
  model = loaded; scene.add(model.root); setTime(0);
  isReady(); start('up'); $('resume').hidden = true; model.warm(renderer, scene, camera); renderer.setAnimationLoop(frame);
  for (const b of document.querySelectorAll('[data-dir]')) b.disabled = false;
  $('load').remove();
  if (SHOT) { // one frozen picture, for comparing levels
    renderer.setAnimationLoop(null); window.pose = shot => { const t0 = performance.now(), q = { s: 15, cam: 0, time: 0, level: 0, rain: false, v: 0, lights: 0, yaw: 0, ...shot }; $('menu').hidden = true; rain = q.rain; ctl.lights = q.lights; bus.place(q.s); bus.parked = false; traffic.all = []; traffic.fill(bus.s, true); if (q.near) for (const [kind, dir, gap] of q.near) traffic.add(kind, dir, bus.s + gap); cam = q.cam; preset = 3; ratio = 1; resize(); time = q.time; setLevel(q.level); gaze.yaw = q.yaw; gaze.drag = [0, 0, 0, 0]; clock = 20; snap = true;
    while (world.update(bus.x, bus.z, 9e9)); const t1 = performance.now(); if (world.scenery) world.scenery.eager = true;
    for (let i = 0; i < 8; i++) { bus.v = q.v; bus.step(1 / 60, { steer: autoSteer() }); traffic.update(1 / 60, bus); fleet.sync(traffic.all, q.time); model.setPeople(q.people ?? 20); model.setNear(q.full ?? cam === 1); model.sync(bus, { ...ctl, night: q.time === 2, brake: 0, throttle: 0, inside: cam === 1 }, 1 / 60, clock); snap = true; view(1 / 60); if (cam === 1) model.renderMirror(renderer, scene, camera); draw(1 / 60); clock += 1 / 60; }
      window.took = [Math.round(t1 - t0), Math.round(performance.now() - t1)]; // ms to build, ms to draw
    }; pose(SHOT); document.title = 'shot ready'; return;
  }
  if (import.meta.env.DEV) window.game = { get bus() { return bus; }, get foot() { return foot; }, toBus, get traffic() { return traffic; }, get map() { return map; }, get world() { return world; }, get duty() { return duty; }, result, fx, party, setLevel, draw, set rain(v) { rain = v; setTime(time); }, set night(v) { setTime(v); }, get level() { return level; }, renderer, press, frame, camera, scene, input, drive, ctl, gaze, Sound, get model() { return model; }, get sound() { return sound; } };
}
const autoSteer = () => duty.auto(bus, { door: false }).steer;
boot().catch(e => { $('load').textContent = 'The game could not load. ' + e.message; throw e; });
