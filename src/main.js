import * as THREE from 'three';
import { RouteMap } from './map.js';
import { World, rng } from './world.js';
import { Fx } from './fx.js';
import { Bus, OLD, SPEC } from './bus.js';
import { Traffic } from './traffic.js';
import { Fleet } from './fleet.js';
import { Duty, FAULTS, clockText } from './duty.js';
import { SIT, loadBus } from './model.js';
import { Sound } from './sound.js';
import { Walker, floorAt, toBus } from './walk.js';
import { picker } from './picker.js';
import { Party, place } from './party.js';
import { FLAG } from './room.js';
import { Figure, LOOKS, lookFor } from './person.js';
import { SEATS, WHEEL } from './seats.js';
import { Conductor } from './conductor.js';
import { Stands } from './stand.js';
import { Career, Ghost, card, clock as minutes, daily, fest } from './career.js';
import { Online } from './online.js';
import { copy, give, resultCard } from './photo.js';
import { ROUTES } from './atlas.js';
import { Falls, Puffs } from './effects.js';
import { Chat } from './chat.js';
import { Voice } from './voice.js';
import { Ride, Road } from './ride.js';
import { addBumps } from './bumps.js';
import { Far, loadFar } from './far.js';
import { rugged } from './relief.js';

// tools/shot.mjs opens the game with ?shot={...} to get the same picture every time.
const SHOT = import.meta.env.DEV && JSON.parse(new URLSearchParams(location.search).get('shot')); if (SHOT) Math.random = rng(1);
const $ = id => document.getElementById(id); picker($('pick'));
const base = import.meta.env.BASE_URL + 'map/';
const fetchOk = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(120e3) }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r; };
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
const scene = new THREE.Scene(), HAZE = '#c3d0d2'; scene.background = new THREE.Color(HAZE); scene.fog = new THREE.Fog(HAZE, 250, 1850);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 24000);
const hemi = new THREE.HemisphereLight('#dcebf5', '#8a7550', 1.9); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d2', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 320 }); scene.add(sun, sun.target);
const sky = new THREE.Mesh(new THREE.SphereGeometry(20000, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color(HAZE) }, b: { value: new THREE.Color('#5f9ac4') } },
  vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying float h;uniform vec3 a,b;void main(){gl_FragColor=vec4(mix(a,b,smoothstep(.02,.55,h)),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); scene.add(sky);

// Time of day. The bus paint and glass reflect a small copy of the sky.
const TIMES = [
  { name: 'Morning', haze: '#c3d0d2', top: '#5f9ac4', sun: '#fff0d2', power: 3, hemi: 1.9, at: [90, 130, 70], fog: 2500 },
  { name: 'Dusk', haze: '#d39a78', top: '#4c5c86', sun: '#ff9a5c', power: 1.7, hemi: .85, at: [-130, 38, -40], fog: 2100 },
  { name: 'Night', haze: '#0c1320', top: '#04070f', sun: '#7f9bd0', power: .5, hemi: .34, at: [60, 120, -80], fog: 1400 },
];
// From level 3 the sun is the one strong light: lower and warmer, with cool light from the sky in the shadows.
const LOOK = [{ sun: '#ffd79c', power: 5.2, hemi: .8, at: [105, 74, 58], env: .9 }, { sun: '#ff8a48', power: 2.9, hemi: .5, at: [-120, 30, -36], env: .9 }, { sun: '#8fa9dc', power: .75, hemi: .36, at: [60, 120, -80], env: .8 }];
const WET = { haze: ['#a9b2b5', '#8a7f80', '#0d131c'], top: ['#7f8c94', '#525769', '#070a10'], fog: 1000 };
let level = 0, rain = false;
const pmrem = new THREE.PMREMGenerator(renderer); let time = 0, env = null;
function setTime(i) {
  time = i; if (!model) return; const t = { ...TIMES[i], ...level >= 3 && LOOK[i] }; if (rain) Object.assign(t, { haze: WET.haze[i], top: WET.top[i], fog: WET.fog, power: t.power * (i === 2 ? .6 : .3), hemi: t.hemi * 1.25 }); sunAt = t.at; scene.background.set(t.haze); scene.fog.color.set(t.haze); scene.fog.far = t.fog; sky.material.uniforms.a.value.set(t.haze); sky.material.uniforms.b.value.set(t.top);
  sun.color.set(t.sun); sun.intensity = t.power; hemi.intensity = t.hemi;
  const s = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })), p = dome.geometry.attributes.position, c = new Float32Array(p.count * 3), q = new THREE.Color();
  for (let k = 0; k < p.count; k++) { const h = p.getY(k) / 50; (h < 0 ? q.set('#6f6a48').multiplyScalar(Math.max(.03, t.hemi / 2)) : q.set(t.haze).lerp(new THREE.Color(t.top), Math.min(1, h * 1.6))).toArray(c, k * 3); }
  dome.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); s.add(dome); env?.dispose(); env = pmrem.fromScene(s, 0, .1, 100); scene.environment = env.texture; scene.environmentIntensity = t.env ?? .75; base0 = { sun: sun.intensity, hemi: hemi.intensity, env: scene.environmentIntensity, far: t.fog, haze: new THREE.Color(t.haze), top: new THREE.Color(t.top) }; mooded = -1; dome.geometry.dispose(); dome.material.dispose();
}
let sunAt = TIMES[0].at, base0, mooded = -1;
// Inside a tunnel the daylight fades out and the lamps take over.
const GLOOM = new THREE.Color('#3b342a'), LAMP = new THREE.Color('#ffdfae'), TINT = new THREE.Color();
// m: cloud lying on a ghat road, 0 to 1
let misted = 0, cloud = null; const MIST = ['#cfd6d8', '#a9908a', '#141b25'];
function mood(k, m = 0) {
  if (Math.abs(k - mooded) < .004 && Math.abs(m - misted) < .004) return; mooded = k; misted = m; const mix = THREE.MathUtils.lerp; sun.intensity = base0.sun * (1 - k); hemi.intensity = mix(base0.hemi, level >= 3 ? 1.1 : 1.5, k); scene.environmentIntensity = mix(base0.env, .3, k); hemi.color.set('#dcebf5').lerp(LAMP, k);
  scene.fog.color.copy(base0.haze).lerp(TINT.set(MIST[time]), m).lerp(GLOOM, k); scene.fog.near = mix(250, 6, m); scene.fog.far = mix(mix(base0.far, 170, m), 700, k); sky.material.uniforms.a.value.copy(base0.haze).lerp(TINT, m); sky.material.uniforms.b.value.copy(base0.top).lerp(TINT, m); scene.background.copy(scene.fog.color);
}
const ctl = { door: false, lights: 0, signal: 0, wipers: false }; let sound = null, muted = false, turned = false, clock = 0;
const career = new Career(), trip = { run: null, ghost: null, day: null, hot: false, last: -1 }; let ghostRig = null, photo = null, shot = null; // this drive's recording, the best run to race, the daily duty, hot brakes
const gaze = { yaw: 0, pitch: 0, drag: null };
const data = {}; let route = 'wai-panchgani', map, world, duty, bus, model, traffic, fleet = new Fleet(scene), honk = false, running = false, auto = false, cam = 0, arrived = 0, notice = '', noticeUntil = 0;
const puffs = new Puffs(scene); let falls = null, fall = Infinity;
let foot = null; // the driver, when not in the seat
let figure = new Figure(LOOKS.driver), figureFor = 0; const seen = () => party.host ?? bus; // the bus the player is in or by
const indoors = () => !!foot?.inside && !(party.host && cam !== 1), cab = () => cam === 1 && !foot;
const keys = new Set(), input = { throttle: 0, brake: 0, steer: 0 }, mini = $('mini').getContext('2d'), CAMS = ['Chase', 'Driver', 'Overhead'];
const say = (t, s = 2.5) => { notice = t; noticeUntil = performance.now() + s * 1000; };

// My own figure: at the wheel, in a seat, or on foot. Hidden when looking through its eyes.
function me(dt, live) {
  const id = party.live ? party.room.you : 0; if (id !== figureFor) { figure.dispose(); figure = new Figure(id ? lookFor(id) : LOOKS.driver); figureFor = id; }
  const pose = !foot ? 'drive' : foot.seat >= 0 ? 'sit' : held('KeyH') ? 'wave' : crew.busy ? 'ticket' : foot.inside && Math.abs(seen().v) > .5 && Math.abs(foot.v) < .1 ? 'hold' : 'stand', home = !foot || foot.inside ? model.body : scene, show = foot ? !indoors() && !(cam === 1 && !foot.inside) : cam !== 1;
  party.tellMe(foot, pose); figure.root.visible = show; if (!show) return; if (figure.root.parent !== home) home.add(figure.root); dt = live ? dt : .001;
  if (!foot) place(figure, WHEEL[0], SIT + .1, WHEEL[1] - .1, 0, dt, pose, { steer: bus.steer }); else if (foot.seat >= 0) place(figure, foot.x, SIT, foot.z - .04, 0, dt, pose); else place(figure, foot.x, foot.inside ? floorAt(foot.x) : foot.y, foot.z, foot.heading, dt, pose, { v: foot.v });
}
const doorOpen = () => party.host ? !!(party.host.flags & 1) && Math.abs(party.host.v) < .3 || party.host.away : ctl.door;
function getDown() {
  const h = party.host, near = foot && !foot.inside && party.list.find(c => !c.rides && foot.nearDoor(c.o));
  if (!foot) { if (Math.abs(bus.v) > .3) return say('Stop before leaving the seat'); auto = false; bus.parked = true; ctl.door = true; foot = new Walker(map, world.solids); say('Parking brake on. Walk out through the front door', 3); }
  else if (h) { // in a friend's bus: sit down or stand up
    const mine = party.ride?.seat; if (foot.seat > 0) return party.ask(party.aboard, -1); if (foot.seat === 0) return foot.stand(); const i = foot.free(party.taken(party.aboard).filter(k => k || mine)); if (i < 0) return say('Walk to a free seat'); if (i === 0) return mine === 0 ? foot.sit(0) : say('That is the conductor’s seat'); return mine === 0 ? say('The conductor sits in front') : party.ask(party.aboard, i);
  }
  else if (foot.inside) { foot = null; say('Back in the driver’s seat'); }
  else if (foot.nearDoor(bus)) { ctl.door = true; foot.board(); say('Press B again to sit down'); }
  else if (near) { if (Math.abs(near.v) > .3) return say('Wait until the bus stops'); if (!(near.o.flags & 1)) return say(`Ask ${near.q.name} to open the door`); return party.ask(near.id, -1); }
  else return say('Walk to the front door of the bus to get in');
  snap = true; gaze.yaw = gaze.pitch = 0;
}
// My place in a friend's bus changed: the room has agreed, or the driver put me down
function rode(mine, was) {
  if (!mine) { if (foot?.inside && party.aboard && party.aboard !== party.room.you) say('The driver asks you to get down at the next stop', 4); crew.clear(); return; }
  if (!was || was.bus !== mine.bus) { if (!foot) bus.place(Math.max(29, bus.s - 14)); foot ??= new Walker(map, world.solids); foot.board(); cam = 1; snap = true; crew.clear(); say(`You are in ${party.room.players.find(p => p.id === mine.bus)?.name}’s bus. Press B at a seat, J to be conductor`, 5); }
  if (!running) show(true);
  if (mine.seat > 0) foot.sit(mine.seat); else if (foot.seat > 0) foot.stand(); if (mine.seat === 0 && was?.seat !== 0) say('You are the conductor. T: door, J: bell, and give the tickets', 5); gaze.yaw = gaze.pitch = 0;
}
// The driver gave me the wheel: my own bus takes the place of that one, with its people and its duty
function takeWheel() {
  const h = party.host, v = party.duty; party.duty = null; foot = null; crew.clear(); party.news = null; party.aboard = 0; party.host = null; auto = false; snap = true; if (!h) return;
  bus.place(h.s); Object.assign(bus, { x: h.x, y: h.y, z: h.z, heading: h.heading, side: h.side }); ctl.door = !!(h.flags & 1); if (!duty.take(v)) duty.join(Math.max(0, duty.stops.findIndex(q => q.s > h.s + 2))); arrived = 0; if (!running) show(true); say(`${party.name(h.id)} gave you the wheel. P: parking brake`, 5);
}
function stepOff() { crew.clear(); party.out(); snap = true; say('You are on the road. R brings your own bus here', 4); }
const bring = () => { // my own bus comes to where I am, behind any friends' buses there
  let s = party.host ? party.host.s : foot.inside ? bus.s : map.legs(foot.x, foot.z)[0]?.s ?? bus.s; while (s > 29 && party.list.some(c => !c.rides && Math.abs(c.o.s - s) < 13)) s -= 14; crew.clear(); party.out(); foot = null; if (Math.abs(s - bus.s) > 2) { bus.place(s); const k = duty.stops.findIndex(q => q.s > s + 10); if (k > duty.i) duty.join(k); } bus.parked = true; ctl.door = false; for (const q of party.peers.values()) q.apart = false;
};
// Crew messages. From the conductor: door, bell, ticket given. From the driver: ticket wanted, bell rung, duty news, result
const PHASE = ['drive', 'serve', 'ready'];
function said(from, k, v) {
  if (from === party.crew?.id) { if (k === 'door') press('KeyT', true); if (k === 'bell') { if (duty.phase === 'ready' && !ctl.door) duty.pull = true; else { sound?.bell(1); party.say('rang', 1); say(`${party.crew.name} rang the bell: stop`, 2); } } if (k === 'gave') duty.ticket(!!v[0]); return; }
  if (from !== party.aboard) return; if (k === 'wheel') party.duty = v; if (k === 'rang') sound?.bell(v[0] === 2 ? 2 : 1); if (k === 'want' && duty.stops[v[0]]) crew.want(v[0], v[1]); if (k === 'duty' && duty.stops[v[0]]) party.news = { i: v[0], phase: PHASE[v[1]] ?? 'drive', now: v[2], due: v[3], aboard: v[4] };
  if (k === 'end') say(`+${career.ride(v[1] >= 0 && party.ride?.seat === 0 ? v[1] : v[0])} points. Last stop. Driver ${v[0]} / 100${v[1] >= 0 ? `, tickets ${v[2]} of ${v[3]}, crew score ${v[1]}` : ''}`, 8);
}
const crew = new Conductor({ give: ok => party.say('gave', ok ? 1 : 0), say: t => say(t, 1.6), speak: t => muted || sound?.speak(t), stops: () => duty.stops, next: () => party.news?.i ?? 0 });
// Buses waiting at the stands share the shape of the driven bus.
let spare; function parkBuses() {
  spare ??= model.spare();
  for (const q of world.parked) { const o = spare.clone(true); o.position.set(q.x, q.y, q.z); o.rotation.set(0, q.heading, 0); world.addSegment(o, q.s); }
}
async function load(name) { // a route is fetched the first time it is chosen
  if (data[name]) return; const get = (end, how) => fetchOk(base + name + end).then(how), [json, heights, cover] = await Promise.all([get('.json', r => r.json()), get('.dat', r => r.arrayBuffer()), get('-cover.dat', r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]);
  data[name] = { json: { ...json, cover: new Uint8Array(cover) }, heights: new Int16Array(heights) };
}
// The hills on the horizon come when they come: without them there is haze
let far = null;
function hills(name) { const d = data[name], w = world; (d.far ??= fetchOk(base + name + '-far.dat').then(loadFar)).then(q => { if (world === w) far = new Far(w, q); }).catch(e => { d.far = null; console.warn('No far hills:', e.message); }); }
function start(dir, slot = 0, near = 0, day = null) {
  const rand = day ? rng(day.seed) : Math.random, best = career.c.best[`${route}-${dir}`]; Object.assign(trip, { dir, day, hot: false, last: -1, run: party.live ? null : new Ghost(), ghost: !party.live && best ? new Ghost(best.track) : null }); career.fresh = [];
  world?.dispose(); far = null; const { json, heights } = data[route]; $('credit').textContent = json.attribution;
  map = new RouteMap(json, heights, dir === 'down'); cloud = json.mist ? json.mist.map(s => dir === 'down' ? map.length - s : s).sort((a, b) => a - b) : null; data[route].rough = rugged(map, data[route].rough); world = new World(scene, map); hills(route); duty = new Duty(map, rand, fest(day?.day)?.crowd); duty.stops[0].s += slot * 13; // in a room the buses stand one behind the other
  traffic = new Traffic(map, duty.stops, rand, low ? 8 : 12); world.addStops(duty.stops); stands?.close(); stands = new Stands(world.stops); falls = new Falls(world); if (party.live) traffic.all = []; traffic.keep = party.convoy ? 4 : 0; parkBuses(); bumps = new Road(map, duty.stops); ride = new Ride(bumps); traffic.bumps = bumps; addBumps(world, bumps); world.setLevel(level); fx.cut = true; $('result').hidden = true; $('menu').classList.remove('fresh');
  foot = null; crew.clear(); party.news = null; const k = duty.stops.findLastIndex((q, i) => q.s < near && i < duty.stops.length - 1); bus = new Bus(map, k > 0 ? duty.stops[k].s - 6.2 : 15 + slot * 13); if (k > 0) duty.join(k); bus.spec = career.c.look.bus ? OLD : SPEC; bus.parked = false; model.setBoard(map.places[0].mr, map.places.at(-1).mr); Object.assign(ctl, { door: false, signal: 0, wipers: false });
  auto = false; arrived = 0; Object.assign(input, { throttle: 0, brake: 0, steer: 0 }); world.update(bus.x, bus.z, 1500); snap = true;
}
// Friends' room: the leader's choice of road and sky starts the same drive for everyone
const party = new Party(scene, { tell: t => say(t, 3), ride: rode, chat: m => chat.add(m), voice: b => voice.hear(b), wheel: takeWheel, give: () => duty.give(), say: said, sky: q => { if (q.time !== time || q.rain !== rain) { rain = q.rain; setTime(q.time); } },
  end: () => { if (traffic) { traffic.friends = []; traffic.keep = 0; } if (duty) duty.hold = ''; if (foot?.inside) foot = null; crew.clear(); chat.clear(); voice.stop(); voiceKey(); },
  start: r => { const mine = party.run; return enter(r.map, r.dir, () => { route = r.map; map = new RouteMap(data[route].json, data[route].heights, r.dir === 'down'); party.begin(map); start(r.dir, party.slot, party.ahead()); online.begin(r.map, r.dir); party.panel(); }, () => party.live && party.run === mine); } });
const online = new Online(party);
const chat = new Chat(party, () => !!foot || !bus || Math.abs(bus.v) < .3), voice = new Voice(party, t => { say(t, 4); party.note(t); });
function voiceKey() { $('voice').textContent = `Voice: ${voice.on ? 'on' : 'off'}`; $('voice').setAttribute('aria-pressed', voice.on); $('voicenote').hidden = !voice.on; }
$('voice').onclick = async () => { const t = voice.toggle(); voiceKey(); await t; voiceKey(); };
const skyLocked = () => party.live ? !party.lead : !!trip.day && running;
// Phones: full screen and sideways. Must be called straight from a tap. iPhones refuse both; index.html turns the page there.
// #turn is left for when another site shows the game upright in its own frame.
const touch = matchMedia('(pointer:coarse)'), upright = matchMedia('(pointer:coarse) and (orientation:portrait)');
async function sideways() { if (!touch.matches) return; await fill(); }
async function fill() { try { if (!outer.document.fullscreenElement) await outer.document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await outer.screen.orientation.lock('landscape'); } catch { /* not allowed here */ } }
$('full').hidden = !outer.document.fullscreenEnabled; $('full').onclick = () => outer.document.fullscreenElement ? outer.document.exitFullscreen() : fill();
outer.document.addEventListener('fullscreenchange', () => { $('full').lastElementChild.textContent = outer.document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
$('turn').onclick = sideways;
function show(play) { running = play; $('menu').hidden = play; $('hud').hidden = !play; $('resume').hidden = play || !bus || party.live && !party.room.route; keys.clear(); if (!play && party.live && bus) { bus.v = 0; bus.parked = true; party.tell(bus, ctl, { brake: 0, horn: false, aboard: duty.aboard, away: true, out: !!foot }, true); } // the others see a parked bus
  document.activeElement?.blur();
  if (play && !sound) { sound = new Sound(); sound.horn = career.c.look.horn; } if (!play && photo) shoot(false); if (!play) { menu(); page('home'); } sound?.ctx[play && !muted ? 'resume' : 'suspend'](); }
// Menu pages. Escape or Back goes to the first one
const PAGES = { home: '', solo: 'Solo: choose a road', multi: 'Multiplayer', settings: 'Settings', help: 'Help and controls' };
function page(to) {
  if (to === 'solo' && party.live) { to = 'multi'; party.note('You are in a room. Leave it first to play solo.'); }
  $('menu').dataset.page = to; $('pagename').textContent = PAGES[to]; $('menu').scrollTop = 0; (to === 'home' ? document.querySelector('#modes button:not([hidden])') : $('top').firstElementChild).focus({ focusVisible: false });
}
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => page(b.dataset.go);
function hush(yes) { muted = yes; $('soundkey').textContent = `Sound: ${muted ? 'off' : 'on'}`; $('soundkey').setAttribute('aria-pressed', !muted); sound?.ctx[muted || !running ? 'suspend' : 'resume'](); }
$('soundkey').onclick = () => hush(!muted);
function press(k, byCrew = false) {
  if (k === 'Escape' && !$('loading').hidden) return $('back').click();
  if (k === 'Escape' && !running && $('menu').dataset.page !== 'home') return page('home');
  if (!bus || !$('loading').hidden) return; if (photo && k !== 'KeyZ' && k !== 'Escape') return; if (k === 'KeyZ' && running || photo) return shoot(!photo);
  if (k === 'Escape' || k === 'KeyM') return show(!running);
  if (!running) return;
  if (crew.busy && /^Digit[123]$/.test(k)) return crew.pick(+k[5] - 1);
  if (k === 'KeyI' || k === 'Enter') { keys.clear(); return chat.show(!chat.open, k === 'Enter'); }
  if (k === 'KeyJ') { if (!party.host) return say(party.live ? 'Get in a friend’s bus to be the conductor' : 'The conductor rings the bell'); return party.ride?.seat === 0 ? party.say('bell') : party.ask(party.aboard, 0); }
  if (party.host && !byCrew) { if (k === 'KeyT') return party.ride?.seat === 0 ? party.say('door') : say('The driver or conductor opens the door'); if (/^(Key[LK]|Comma|Period)$/.test(k)) return say('Only the driver can do that'); }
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
  if ((k === 'KeyN' || k === 'KeyV') && skyLocked()) return say(party.live ? 'The room leader sets the time and weather' : 'Today’s duty has the same weather for everyone');
  if (k === 'KeyN') { setTime((time + 1) % TIMES.length); say(TIMES[time].name, 1.2); }
  if (k === 'KeyV') { rain = !rain; setTime(time); say(rain ? 'Rain' : 'Clear sky', 1.2); }
  if ((k === 'KeyN' || k === 'KeyV') && party.live) party.link.send({ t: 'sky', sky: { time, rain } });
  if (/^Digit\d$/.test(k)) { chosen = true; setLevel(+k[5]); say(`Graphics level ${level}`, 1.2); }
  if (k === 'KeyU') { hush(!muted); say(muted ? 'Sound off' : 'Sound on', 1.2); }
  if (k === 'KeyG') { bus.auto = !bus.auto; say(bus.auto ? 'Automatic gears' : 'Manual gears: Q and E'); }
  if (k === 'KeyE' && bus.gear > 0) bus.setGear(bus.gear + 1);
  if (k === 'KeyQ' && bus.gear > 1) bus.setGear(bus.gear - 1);
  if (k === 'KeyR') { if (foot) bring(); else { bus.place(bus.s); traffic.clear(bus.s + 2); } snap = true; }
  if (k === 'KeyO') { auto = !auto; bus.parked = bus.exhaust = false; say(auto ? 'Auto driver on' : 'You have control'); }
}
$('savephoto').onclick = async () => { draw(.001); const c = copy(renderer.domElement); say(await give(c, 'ghat-duty', 'घाट ड्युटी')); };
$('nearer').onclick = () => { photo.far = Math.max(5, photo.far * .8); }; $('farther').onclick = () => { photo.far = Math.min(60, photo.far * 1.25); };
addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; if (running && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (!photo) keys.add(e.code); press(e.code); });
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && running) show(false); if (!document.hidden) party.link && !party.link.done && party.link.check(); });
for (const b of document.querySelectorAll('[data-key]')) b.onclick = () => { press(b.dataset.key); b.blur(); };
for (const b of document.querySelectorAll('[data-dir]')) b.onclick = async () => {
  if (party.live) { if (!party.lead) return party.note('The room leader chooses the road.'); sideways(); return void party.link.send({ t: 'go', route: { map: b.dataset.map, dir: b.dataset.dir, convoy: party.wish } }); }
  sideways(); go(b.dataset.map, b.dataset.dir);
};
const go = (to, dir, day) => enter(to, dir, () => { route = to; if (day) { rain = day.rain; setTime(day.time); } start(dir, 0, 0, day); online.begin(route, dir, day?.day); });
// The loading screen. Nothing of the game is fetched or built before a road is chosen; then all of it is, so that the drive itself does not stop to prepare things.
const TIPS = ['Stop in the yellow bay, then open the door.', 'Going down a ghat, use a low gear and the exhaust brake. The brakes stay cool.', 'Wait for the double bell before you leave a stop.', 'Smooth braking keeps passengers happy and your score high.', 'Press C to change the camera. The cab view has real mirrors.', 'In the rain the road is slippery. Brake early.', 'Low air? Wait for the pressure before you release the brake.'];
const pause = ms => new Promise(ok => setTimeout(ok, ms)); let entering = 0, warmed = false;
function stage(text, part) { $('stage').textContent = text; $('way').style.setProperty('--part', part); }
async function enter(to, dir, begin, wanted = () => true) {
  const me = ++entering, mine = () => me === entering, r = ROUTES.find(q => q.id === to), k = dir === 'up' ? 0 : 1; let part = .03, failed = false;
  $('bound').replaceChildren(r.mr, Object.assign(document.createElement('span'), { textContent: r.name })); $('leg').textContent = `${r.ends[k][0]} to ${r.ends[1 - k][0]}, ${r.km} km`; $('tip').textContent = TIPS[Math.random() * TIPS.length | 0]; if (running) show(false); $('loading').hidden = false; stage(model ? 'Loading the road…' : 'Fetching the bus and the road…', part);
  const got = p => p.then(() => { if (mine()) stage($('stage').textContent, part += .2); });
  try {
    await Promise.all([got(engine()), got(load(to)), pause(300)]); if (!mine() || !wanted()) return;
    renderer.setAnimationLoop(null); stage('Building the road…', .45); await pause(60); if (!mine() || !wanted()) return; begin(); dress(); stage(warmed ? 'Painting the bus…' : 'Painting the bus… the first time takes longest', .55); await pause(60); await model.warm(renderer, scene, camera);
    if (!warmed) { warmed = true; await Promise.race([model.warmRest(renderer, scene, camera, q => mine() && !$('loading').hidden && stage('Fixing the mirrors and lamps…', .65 + q * .3)).catch(console.error), pause(6000)]); } // on a slow device the rest is finished during the drive
    if (!mine() || !wanted()) return; stage('Starting the engine…', 1); await pause(60); last = 0; frame(performance.now()); await pause(60); if (mine() && wanted()) show(true);
  } catch (e) { failed = mine(); if (failed) { stage('Could not load the game. Check your connection, then try again.', 0); } console.error(e); }
  finally { if (mine()) { if (!failed) $('loading').hidden = true; if (model && world) renderer.setAnimationLoop(frame); } }
}
$('back').onclick = () => { entering++; $('loading').hidden = true; if (model && world) renderer.setAnimationLoop(frame); if (party.live) party.note('The road is not loaded. Leave the room and join again.'); };
// Menu: the duty of the day and the driver card
function menu() {
  const d = daily(), r = ROUTES.find(q => q.id === d.map), k = d.dir === 'up' ? 0 : 1, mine = career.c.days[d.day]; $('daily').replaceChildren(`आजची ड्युटी: ${r.name}, ${r.ends[k][0]} to ${r.ends[1 - k][0]}`, Object.assign(document.createElement('small'), { textContent: `${TIMES[d.time].name}${d.rain ? ', rain' : ''}. Same road, weather and traffic for everyone today. ${mine === undefined ? '+50 points' : `Your best: ${mine} / 100`}` }));
  const f = fest(); $('fest').textContent = f ? `${f.mr} ${f.name}. ${f.text} Points × ${f.bonus}.` : ''; $('today').hidden = party.live; card($('record'), career, dress);
}
function dress() { const look = { ...career.c.look }; look.deco ||= fest()?.garland ?? 0; model?.dress(look); party.dress(look); if (bus) { bus.spec = look.bus ? OLD : SPEC; bus.gear = Math.min(bus.gear, bus.spec.gears.length); } if (sound) sound.horn = career.c.look.horn; }
$('daily').onclick = () => { const d = daily(); sideways(); go(d.map, d.dir, d); };
let ghosts = true; $('ghost').onclick = () => { ghosts = !ghosts; $('ghost').textContent = `Ghost bus: ${ghosts ? 'on' : 'off'}`; $('ghost').setAttribute('aria-pressed', ghosts); };
// Photo mode: the world waits (not in a room, where it cannot) and the camera goes round the bus
function shoot(on) {
  if (on && party.live && Math.abs(seen().v) > .3) return say('Stop the bus first'); keys.clear(); photo = on ? { yaw: seen().heading + .6, pitch: .18, far: 15 } : null; snap = true; $('hud').classList.toggle('photo', on); $('photobar').hidden = !on; if (!party.live) sound?.ctx[on || muted ? 'suspend' : 'resume']();
}
// My best run on this road, as a bus that nobody can touch
function race(dt) {
  const g = ghosts && !party.live && trip.ghost, t = duty.time; if (!g) { if (ghostRig) ghostRig.root.visible = false; return; } ghostRig ??= model.friend(); if (!ghostRig.root.parent) scene.add(ghostRig.root); ghostRig.dress({ paint: 1 });
  const q = g.at(t), p = map.at(q.s, q.side), f = map.at(q.s + 6, q.side), far = Math.hypot(p.x - bus.x, p.z - bus.z); ghostRig.root.visible = far > 13 && far < 300 && !duty.done; ghostRig.sync({ x: p.x, y: p.y, z: p.z, heading: p.heading, pitch: Math.atan2(f.y - p.y, 6), roll: 0, v: q.v, steer: 0, aboard: 20, taken: [] }, time === 2 ? FLAG.low : 0, dt, clock);
}
const ghostGap = () => { const g = ghosts && !duty.done && trip.ghost; if (!g || bus.s < 60) return ''; const d = Math.round(duty.time - g.when(bus.s)); return `Ghost bus: you are ${Math.abs(d)} s ${d > 0 ? 'behind' : 'ahead'}`; };
// Stamps are given for stands and stops served, and tunnels and bridges passed
function stamps() {
  const h = party.host, b = seen(), i = h ? party.news?.i : duty.i, serving = h ? party.news?.phase === 'serve' : duty.phase === 'serve'; if (!h && duty.usedAuto || h && !party.news) return; const win = n => { if (career.stamp(route, n)) say(`Stamp: ${n}`, 2); };
  if (serving && trip.last !== i) { trip.last = i; win(i === 0 ? map.places[0].name : i === duty.stops.length - 1 ? map.places.at(-1).name : duty.stops[i].name); } for (const q of map.spans) if (q.name && b.s > map.s[q.b] && b.s < map.s[q.b] + 40) win(q.name);
}
for (const b of document.querySelectorAll('[data-hold]')) { b.onpointerdown = e => { b.setPointerCapture(e.pointerId); keys.add(b.dataset.hold); b.classList.add('down'); }; b.onpointerup = b.onpointercancel = () => { keys.delete(b.dataset.hold); b.classList.remove('down'); }; }
$('do').onclick = () => press($('do').dataset.do); // phones: the one thing to do next
for (const b of document.querySelectorAll('nav .x')) b.addEventListener('click', () => { document.querySelector('nav').classList.remove('open'); $('more').setAttribute('aria-expanded', false); });
$('more').onclick = () => $('more').setAttribute('aria-expanded', document.querySelector('nav').classList.toggle('open'));
addEventListener('contextmenu', e => { if (running) e.preventDefault(); });  // a long press on a pedal is not a menu
const canvas = $('view'), fx = new Fx(renderer); fx.attach(scene);
canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); gaze.drag = photo ? [e.clientX, e.clientY, photo.yaw, photo.pitch] : [e.clientX, e.clientY, gaze.yaw, gaze.pitch]; };
canvas.onwheel = e => { if (photo) photo.far = Math.max(5, Math.min(60, photo.far * (1 + Math.sign(e.deltaY) * .1))); };
canvas.onpointermove = e => { if (photo && gaze.drag) { const [x, y, a, b] = gaze.drag; photo.yaw = a - (e.clientX - x) * .006; photo.pitch = Math.max(.02, Math.min(1.3, b + (e.clientY - y) * .005)); } else if (gaze.drag) { const [x, y, a, b] = gaze.drag; gaze.yaw = Math.max(-2.9, Math.min(2.9, a + (e.clientX - x) * .005)); gaze.pitch = Math.max(-.7, Math.min(.5, b + (e.clientY - y) * .004)); } };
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
  const together = party.convoy?.score(party.drivers(bus), map.length);
  const rows = [...(together >= 0 && together !== null ? [['Convoy score', `${together} / 100`]] : []), ['Passengers carried', d.carried], ['Fares collected', '₹' + d.fares], ['Arrival', late > 0 ? `${late} min late` : 'On time'], ...(d.crew?.asked ? [[`Tickets by ${d.crew.name}`, `${d.crew.right} of ${d.crew.asked} right`], ['Crew score', `${d.crewScore} / 100`]] : []), ...Object.entries(d.faults).map(([k, c]) => [FAULTS[k][0], `${c} × −${FAULTS[k][1]}`])];
  const km = map.length / 1000, earned = career.finish({ map: route, dir: trip.dir, score: n, km, auto: d.usedAuto, hot: trip.hot, convoy: together >= 0 && together !== null ? together : 0, bonus: fest(trip.day?.day)?.bonus, day: trip.day?.day, time: d.time, track: trip.run && !d.usedAuto ? trip.run.track : null }); rows.unshift(...earned); menu(); const sent = d.usedAuto ? null : online.finish(n, d.time), table = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Put my name in today’s table', hidden: true }); table.onclick = async () => { table.textContent = await online.publish(); if (/number/.test(table.textContent)) table.disabled = true; };
  const daysOwn = !!trip.day; sent?.then(a => { if (!a) return; table.hidden = !daysOwn; if (a.km) $('result').append(Object.assign(document.createElement('p'), { textContent: `Your depot: +${a.km} safe km` })); });
  const share = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Share this result' }), photo0 = shot, [a, b] = [map.places[0], map.places.at(-1)]; share.onclick = async () => { share.textContent = await give(resultCard(photo0, { title: 'घाट ड्युटी  Ghat Duty', route: `${a.mr} ते ${b.mr}  ${a.name} to ${b.name}`, score: n, lines: [`${word}. ${d.carried} passengers, ${minutes(d.time)} min`, location.host] }), 'ghat-duty-result', `${a.name} to ${b.name}: ${n} / 100. ${location.origin}`) || 'Share this result'; };
  $('result').replaceChildren(...[['h2', `${d.usedAuto ? 'Auto driver helped: ' : ''}${n} / 100`], ['b', word], ...rows.map(r => ['p', r.join(': ')])].map(([tag, text]) => Object.assign(document.createElement(tag), { textContent: text })), ...photo0 ? [share] : [], table); $('result').hidden = false;
}
let lastHost = null, newsAt = 0, stands = null;
function drive(dt) {
  if (grip === null) turn = toward(turn, 0, dt * 7);
  wheel.style.transform = `rotate(${turn}rad)`;
  if (foot) {
    if (party.aboard && !party.host && !party.peers.has(party.aboard)) { foot.exit(lastHost ?? bus); stepOff(); say('The driver left the room. R brings your own bus here', 5); } else if (party.host) { lastHost = party.host; if (foot.inside && !party.ride && doorOpen()) { foot.exit(party.host); stepOff(); } } foot.buses = party.list.filter(c => c.id !== party.aboard && !c.rides && c.gap !== undefined).map(c => c.o);
    Object.assign(input, { throttle: 0, brake: 0, steer: 0 });
    const what = foot.step(dt, { turn: Math.max(-1, Math.min(1, held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight') - turn / LOCK * 1.6)), go: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'), run: held('ShiftLeft', 'ShiftRight') }, seen(), doorOpen());
    if (what === 'out') { snap = true; if (party.aboard) stepOff(); else say('You are on the road. Hold Shift to run', 3); } if (what === 'shut') say(party.host ? Math.abs(party.host.v) < .3 ? 'The door is closed' : 'Wait for the stop' : 'Open the door first');
  } else if (auto) { const road = traffic.help(bus, dt, duty.gap(bus)); honk = road.horn; road.cap = Math.min(road.cap, bumps.cap(bus.s)); Object.assign(input, duty.auto(bus, ctl, road)); }
  else {
    const back = bus.gear < 0;
    input.throttle = toward(input.throttle, held('KeyW', 'ArrowUp'), dt * 2);
    input.brake = toward(input.brake, held('Space') || held('KeyS', 'ArrowDown') * .65, dt * (held('KeyS', 'ArrowDown', 'Space') ? 1.3 : 4));
    input.steer = held('KeyA', 'ArrowLeft') - held('KeyD', 'ArrowRight') - turn / LOCK;
    if (back && input.brake) input.throttle = 0;
  }
  bus.wet = rain && !map.depth(bus.s); const n = Math.ceil(dt * 90); for (let i = 0; i < n; i++) bus.step(dt / n, input);
  if (!auto || foot) honk = false; const how = { horn: honk || !!held('KeyH') && !foot, foot: foot && !foot.inside ? foot : null, merging: ctl.signal < 0 || map.yard(bus.s) > 0 && bus.v > .5 };
  if (party.live) { if (traffic.share(bus, party.list) && Math.abs(bus.v) > .3) say('You bumped a friend’s bus', 1.5); for (const c of party.list) if (c.toot) sound?.toot('bus', c.far); party.road(dt, traffic, bus, ctl.door, how); duty.hold = party.convoy && !duty.i ? party.waiting() : ''; } else traffic.update(dt, bus, how);
  if (traffic.toot) sound?.toot(traffic.toot.kind, Math.hypot(traffic.toot.x - seen().x, traffic.toot.z - seen().z));
  duty.hire(party.crew?.name); if (party.live && !party.host && party.riders(party.room.you).length && clock > newsAt) { newsAt = clock + 1; party.say('duty', duty.i, PHASE.indexOf(duty.phase), duty.now, duty.stop.due, duty.aboard); }
  if (!party.host) for (const e of duty.update(dt, bus, ctl.door)) { // my own duty waits while I ride with a friend
    if (e.bell) party.say('rang', e.bell); if (e.board !== undefined && party.crew) party.say('want', e.to, e.fare); if (e.done) { const c = duty.crew; party.say('end', duty.score, duty.crewScore ?? -1, c?.right ?? 0, c?.asked ?? 0); }
    if (e.bell) sound?.bell(e.bell); if (e.say) say(e.say); if (e.speak && !muted) sound?.speak(e.speak); if (e.board !== undefined) world.board(e.board); if (e.alight !== undefined) world.alight(e.alight);
    if (e.done) { auto = false; bus.parked = true; arrived = clock; say(`${duty.stop.name} reached. Duty complete!`, 4); }
  }
  if (bus.temp > 300) trip.hot = true; if (!duty.done && !foot) trip.run?.note(duty.time, bus.s, bus.side); stamps();
  if (!party.host) world.walk(dt, model.body.localToWorld(doorway.set(1.35, 0, 5.05)));
  if (arrived && clock > arrived + 3.5) { arrived = 0; draw(dt); shot = copy(renderer.domElement, 1080, 1080); result(); show(false); }
  // The indicator cancels when the wheel comes back after a turn
  if (ctl.signal) { if (bus.steer * ctl.signal > .12) turned = true; else if (turned && bus.steer * ctl.signal < .03) ctl.signal = 0; }
}

// Wheels over holes, joints and speed breakers: what is heard, and what the passengers say
let bumps = null, ride = null, knockAt = 0, cryAt = 0; const calm = matchMedia('(prefers-reduced-motion:reduce)');
function jolt(b) {
  for (const { kind, hard } of ride.hits) {
    if (kind === 'breaker' && b === bus && !foot && hard > .75 && duty.aboard && clock > cryAt) { cryAt = clock + 20; say('“अहो, हळू!” Slow down at speed breakers'); if (!muted) sound?.speak('अहो, हळू!'); }
    if (!sound || clock < knockAt) continue; knockAt = clock + .06;
    if (kind === 'hole') { sound.thud(70, .3 * hard + .001, .12); sound.burst('bandpass', 2100, 4, .08 * hard + .001, .12); } else if (kind === 'joint') sound.thud(110, .14 * hard + .001, .06); else sound.thud(55, .3 * hard + .001, .2);
  }
}
// A view from inside. The eye goes with the body, but the head keeps the picture two thirds steady; with reduced motion it stays with the road.
const headA = new THREE.Vector3(), headB = new THREE.Vector3();
function head(x, y, z, a, p) {
  model.root.updateMatrixWorld(true); const still = calm.matches; (still ? model.root : model.body).localToWorld(camera.position.set(x, y, z)); headA.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p));
  headB.copy(headA).transformDirection(model.body.matrixWorld); headA.transformDirection(model.root.matrixWorld); look.copy(camera.position).add(still ? headA : headA.lerp(headB, .35));
}

let snap = true, eyeY = 1.08; const want = new THREE.Vector3(), aim = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
function view(dt) {
  const bus = seen();
  if (!gaze.drag) { const k = Math.exp(-dt * 4); gaze.yaw *= k; gaze.pitch *= k; }
  const f = [Math.sin(bus.heading), Math.cos(bus.heading)], far = cam !== 1 && !indoors(), deep = map.depth(bus.s), who = foot && !foot.inside ? foot : bus; let fov = 62;
  const thick = cloud ? Math.max(0, Math.min(1, (bus.s - cloud[0]) / 600, (cloud[1] - bus.s) / 600)) * (rain ? 1 : [.85, .5, .7][time]) : 0; if (running && thick > .3 && !cloud.told) { cloud.told = true; say('Fog ahead: slow down and use low beam', 4); }
  mood(Math.min(1, deep / 110), thick);
  if (foot && !(party.host && cam !== 1)) {
    fov = 68; const a = foot.heading - gaze.yaw, p = -.06 + gaze.pitch; up.set(0, 1, 0);
    if (foot.inside) { eyeY = snap ? floorAt(foot.x) : eyeY + (floorAt(foot.x) - eyeY) * Math.min(1, dt * 9); const y = foot.seat >= 0 ? SIT + 1.58 : eyeY + 1.58 + Math.sin(foot.pace) * .012; head(foot.x, y, foot.z, a, p); }
    else if (cam === 1) { camera.position.set(foot.x, foot.y + 1.66, foot.z); look.set(foot.x + Math.sin(a), foot.y + 1.66 + Math.sin(p), foot.z + Math.cos(a)); }
    else {
      let d = 4.4; while (d > 1 && foot.blocked(bus, foot.x - Math.sin(a) * d, foot.z - Math.cos(a) * d)) d -= .3; // stay out of the bus and houses
      want.set(foot.x - Math.sin(a) * d, foot.y + 1.5 + d * .2 + gaze.pitch * 3, foot.z - Math.cos(a) * d); want.y = Math.max(want.y, (foot.ground(want.x, want.z) ?? foot.y) + .4); aim.set(foot.x, foot.y + 1.45, foot.z); camera.position.lerp(want, snap ? 1 : 1 - Math.exp(-dt * 9)); look.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 16));
    }
  } else if (cam === 1) {
    fov = 70;
    // Look into the bend, as a driver does. Dragging turns the head.
    const a = bus.steer * .55 + gaze.yaw, p = -.17 + gaze.pitch;
    head(model.eye.x, model.eye.y, model.eye.z, a, p); up.set(0, 1, 0);
  } else if (cam === 0 || deep) { // the overhead view cannot see into a tunnel
    const a = bus.heading - gaze.yaw; want.set(bus.x - Math.sin(a) * 13, bus.y + 5.6 + gaze.pitch * 9, bus.z - Math.cos(a) * 13); if (!map.kindAt(bus.s - 13)) want.y = Math.max(want.y, map.terrain(want.x, want.z) + 1.5);
    const ahead = 2.3 + 4.7 * Math.max(0, Math.cos(gaze.yaw)); aim.set(bus.x + f[0] * ahead, bus.y + 1.9, bus.z + f[1] * ahead); const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    camera.position.lerp(want, k); look.lerp(aim, snap ? 1 : 1 - Math.exp(-dt * 12)); up.set(0, 1, 0);
  } else { camera.position.set(bus.x + f[0] * 10, bus.y + 65, bus.z + f[1] * 10); look.set(bus.x + f[0] * 10, bus.y, bus.z + f[1] * 10); up.set(f[0], 0, f[1]); }
  camera.up.copy(up); camera.lookAt(look); snap = false;
  if (camera.fov !== fov || camera.near !== (far ? .5 : .06)) { camera.fov = fov; camera.near = far ? .5 : .06; camera.updateProjectionMatrix(); }
  if (photo) { const p = photo, c = Math.cos(p.pitch) * p.far; camera.position.set(who.x + Math.sin(p.yaw) * c, bus.y + 1.6 + Math.sin(p.pitch) * p.far, who.z + Math.cos(p.yaw) * c); camera.position.y = Math.max(camera.position.y, map.terrain(camera.position.x, camera.position.z) + .5); camera.up.set(0, 1, 0); camera.lookAt(who.x, bus.y + 1.6, who.z); }
  sky.position.copy(camera.position); sun.target.position.set(who.x, bus.y, who.z); const o = sunAt; sun.position.set(who.x + o[0], bus.y + o[1], who.z + o[2]);
  if (level >= 3) { // move the shadow map in whole texels, so edges do not crawl
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); const m = new THREE.Matrix4().lookAt(sun.position, sun.target.position, up.set(0, 1, 0)), r = m.clone().transpose(), t = 110 / sun.shadow.mapSize.x, q = new THREE.Vector3(who.x, bus.y, who.z).applyMatrix4(r), d = new THREE.Vector3(Math.round(q.x / t) * t - q.x, Math.round(q.y / t) * t - q.y, 0).applyMatrix4(m); sun.position.add(d); sun.target.position.add(d);
  }
  if (level >= 8 && running && !calm.matches) { const a = Math.min(1, Math.abs(bus.v) / 22) ** 2 * .012; camera.position.x += Math.sin(clock * 23) * a; camera.position.y += Math.sin(clock * 31 + 1) * a; }
}

const setKey = (k, t, how = 'key') => { const b = document.querySelector(`[data-${how}=${k}] span`); if (b.textContent !== t) b.textContent = t; };
const near5 = n => Math.round(n / 5) * 5 + ' m', PAIR = { close: (n, g) => `too close to ${n}, ${Math.max(0, Math.round(g))} m`, far: (n, g) => `catch up with ${n}, ${near5(g)}`, good: (n, g, back) => `${n} ${near5(g)} ${back ? 'behind' : 'ahead'}`, wait: (n, g) => `${n} is ${near5(g)} behind, slow down` };
const friends = () => { if (party.convoy && party.pair && !party.host) { const q = party.pair; return `Convoy ${party.convoy.keeping}%: ${PAIR[q.word](party.name(q.ahead ?? q.behind), q.gap, q.behind)}`; } if (party.host) return `With ${party.host.name}${party.ride?.seat === 0 ? ', you are the conductor' : ''}`; const mates = party.riders(party.room?.you).map(p => p.name + (p.ride.seat ? '' : ' (conductor)')); if (mates.length) return `With you: ${mates.join(', ')}`; const n = party.list.find(c => !c.rides), far = n && (n.far > 950 ? (n.far / 1000).toFixed(1) + ' km' : Math.round(n.far / 10) * 10 + ' m'); return n ? `${n.q.name}: ${far} ${n.s > bus.s ? 'ahead' : 'behind'}` : `Room ${party.link.code}: no friends here yet`; };
function hud() {
  const bus = seen(), h = party.host, D = h ? { stop: duty.stops[party.news?.i ?? 0], now: party.news?.now ?? 0, aboard: party.news?.aboard ?? 0 } : duty, next = D.stop, left = Math.max(0, h ? party.news?.i ? duty.gap.call({ stop: next }, h) : 0 : duty.gap(bus)), set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  $('hud').classList.toggle('mic', voice.on); set('talking', voice.held ? 'You are talking' : voice.talking.map(id => party.name(id)).join(', ')); if (chat.open && !chat.mayType()) $('write').hidden = true;
  set('place', `${next.mr} ${next.name}`); set('friends', party.live ? friends() : ghostGap()); set('dist', left > 950 ? (left / 1000).toFixed(1) + ' km' : Math.round(left / 5) * 5 + ' m');
  set('duty', `${clockText(D.now)} · due ${clockText(next.due)} · ${D.aboard} aboard`); $('duty').classList.toggle('late', D.now > next.due + 60);
  set('speed', String(Math.round(Math.abs(bus.v) * 3.6))); set('gear', bus.gear < 0 ? 'R' : bus.gear + (bus.auto ? 'A' : '')); set('rpm', Math.round(bus.rpm / 50) * 50 + ' rpm'); set('grade', Math.round(bus.grade * 100) + '%');
  $('hud').classList.toggle('cab', cab()); $('hud').classList.toggle('room', party.live); $('hud').classList.toggle('foot', !!foot); $('hud').classList.toggle('ride', !!h); setKey('KeyB', !foot ? 'Get down' : h ? foot.seat >= 0 ? 'Stand up' : 'Sit here' : foot.inside ? 'Sit down' : 'Get in'); setKey('KeyJ', party.ride?.seat === 0 ? 'Ring bell' : 'Be conductor'); setKey('KeyR', foot && party.live ? 'Bring my bus' : 'Back to road'); setKey('KeyH', foot ? 'Wave' : 'Horn', 'hold'); crew.draw(); $('air').value = bus.air; $('heat').value = bus.temp;
  const todo = !touch.matches ? null : h ? party.ride?.seat === 0 && party.news?.phase === 'ready' ? h.flags & 1 ? ['Close the door', 'KeyT'] : ['Ring the double bell', 'KeyJ'] : foot.seat < 0 ? ['Sit here', 'KeyB'] : null
    : foot ? foot.inside ? ['Sit down', 'KeyB'] : foot.nearDoor(bus) || party.list.some(c => !c.rides && foot.nearDoor(c.o)) ? ['Get in', 'KeyB'] : null
    : /^Open the door/.test(duty.hint) && !ctl.door ? ['Open the door', 'KeyT'] : ctl.door && (/close the door/.test(duty.hint) || Math.abs(bus.v) > .5) ? ['Close the door', 'KeyT'] : bus.parked && duty.phase === 'drive' && !duty.done ? ['Release the parking brake', 'KeyP'] : null;
  $('do').hidden = !todo; if (todo) { set('do', todo[0]); $('do').dataset.do = todo[1]; } $('hud').classList.toggle('warn', bus.temp > 220 || bus.air < 5);
  document.querySelector('[data-key=KeyP]').classList.toggle('on', bus.parked); document.querySelector('[data-key=KeyX]').classList.toggle('on', bus.exhaust); document.querySelector('[data-key=KeyF]').classList.toggle('on', bus.gear < 0);
  set('msg', performance.now() < noticeUntil ? notice : h ? h.away ? 'The driver has lost the connection. R brings your own bus here' : foot.seat >= 0 ? '' : Math.abs(h.v) < .3 && doorOpen() ? 'Door open: you can walk out' : party.ride?.seat === 0 && party.news?.phase === 'ready' ? h.flags & 1 ? 'All aboard: close the door (T)' : 'Ring the double bell (J)' : '' : foot ? foot.inside ? 'Press B to sit, or walk out through the door' : foot.nearDoor(bus) || party.list.some(c => !c.rides && foot.nearDoor(c.o)) ? 'Press B to get in' : '' : bus.hit ? 'You touched another vehicle' : bus.scrape ? 'Touching the parapet' : bus.air < 3.5 ? 'Low air: brakes locked, wait for pressure' : bus.fade < .85 ? 'Brakes fading: use low gear and the exhaust brake' : ctl.door && Math.abs(bus.v) > .5 ? 'Passenger door is open' : duty.hint && (duty.phase !== 'drive' || !bus.parked) ? duty.hint : bus.parked && !duty.done ? 'Release the parking brake' : '');
  for (const [k, on] of [['KeyT', h ? h.flags & 1 : ctl.door], ['KeyL', ctl.lights], ['Comma', ctl.signal > 0], ['Period', ctl.signal < 0]]) document.querySelector(`[data-key=${k}]`).classList.toggle('on', !!on);
  // Heading-up view of the next bends
  const c = mini, S = 180, k = .3, sn = Math.sin(bus.heading), cs = Math.cos(bus.heading), to = i => { const dx = map.x[i] - bus.x, dz = map.z[i] - bus.z; return [S / 2 - (dx * cs - dz * sn) * k, S * .72 - (dx * sn + dz * cs) * k]; };
  c.clearRect(0, 0, S, S); c.beginPath(); for (let i = Math.max(0, bus.idx - 120); i < Math.min(map.n, bus.idx + 220); i++) c.lineTo(...to(i)); c.lineWidth = 6; c.lineJoin = 'round'; c.strokeStyle = '#f4f1e6'; c.stroke();
  c.fillStyle = '#2b6fd0'; for (const { x, z, rides } of party.list) { if (rides) continue; const dx = x - bus.x, dz = z - bus.z; c.beginPath(); c.arc(S / 2 - (dx * cs - dz * sn) * k, S * .72 - (dx * sn + dz * cs) * k, 7, 0, 7); c.fill(); }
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
  const real = (now - last) / 1000, dt = Math.min(.05, Math.max(.001, real)); last = now; const live = running && !upright.matches && !(photo && !party.live); // wait while the phone is being turned
  party.walking = !!foot && !foot.inside; voice.talk(live && held('KeyY')); if (live) { slow = real > 1 / 32 && real < .5 ? slow + 1 : Math.max(0, slow - 1); if (slow > 90 && level && !chosen) { slow = 0; setLevel(0); } // the player did not ask for more, so drop the extras first
    else if (slow > 90 && ratio > .65) { ratio = Math.max(.65, ratio * .8); slow = 0; resize(); } drive(dt); hud(); }
  clock += live ? dt : 0; const state = { ...ctl, night: time === 2, brake: bus.parked ? 0 : input.brake, throttle: input.throttle, horn: live && !foot && (held('KeyH') || honk), rain: rain && !map.depth(seen().s), near: traffic.near, inside: cab() || indoors() };
  party.tell(bus, ctl, { brake: state.brake, horn: state.horn, aboard: duty.aboard, away: !live, out: !!foot }); party.sync(dt, bus, model, low ? 2 : 4, clock + now / 1000, bumps);
  const at = seen(), h = party.host; if (h) Object.assign(state, { door: !!(h.flags & 1), lights: h.flags & 4 ? 2 : h.flags & 2 ? 1 : 0, signal: h.flags & 8 ? 1 : h.flags & 16 ? -1 : 0, brake: h.flags & 32 ? .5 : 0, horn: !!(h.flags & 64), throttle: h.accel > .1 ? .6 : 0 });
  race(live ? dt : .001); fleet.sync(party.live ? [...party.drawn.filter(c => !c.near), ...traffic.all.filter(c => Math.hypot(c.x - at.x, c.z - at.z) < 750)] : traffic.all, time); model.setPeople(h ? h.aboard : duty.aboard, party.live ? party.taken(h ? party.aboard : party.room.you) : []); model.setNear(state.inside || !!foot); if (live) { ride.step(dt, at); jolt(at); } state.blink = model.sync(at, state, live ? dt : .001, clock, ride, calm.matches ? .3 : state.inside ? 1 : 1.3); me(dt, live); voice.update(camera, state.rain); fall = falls.update(rain, clock, time, at.x, at.z); if (live) puffs.update(dt, at, model.root, { ...state, night: time, half: map.at(at.s).half }, camera, renderer.domElement.height);
  state.people = h ? h.aboard : duty.aboard; state.fall = fall; state.dark = time === 2 || map.depth(at.s) > 0; state.stand = Math.max(0, 1 - Math.min(...world.stops.map(q => Math.abs(q.s - at.s))) / 45) * (foot && !foot.inside ? 1 : .5); if (live) sound?.update(at, state);
  stands.step(live ? dt : .001, at.x, at.z, low ? 4 : 8, foot); world.update(at.x, at.z, 5, map.depth(at.s) > 900); far?.update(at.x, at.z, scene.fog.far < 1100, low); view(dt); if (cab() && (!low || ++skip % 3 === 0)) model.renderMirror(renderer, scene, camera); draw(dt);
}
function draw(dt) {
  const bus = seen();
  const t = { ...TIMES[time], ...level >= 3 && LOOK[time] }, night = [0, .55, 1][time], sc = world.scenery; if (sc && level >= 1) sc.update(bus.s, level >= 6 ? night : 0);
  fx.render(scene, camera, { level, night, rain: rain && !map.depth(bus.s), time: clock, haze: scene.fog.color, lamps: sc?.lamps ?? [], lights: ctl.lights, root: model.root, speed: bus.v, inside: cab() || indoors(), cheap: preset < 3, floor: bus.y, hide: level >= 5 && sc ? [...[...sc.segs.values()].flatMap(g => g.children.slice(0, 1)), ...[...world.chunks.values()].map(c => c.o)] : [], dt });
}
let engineOn; // the bus model, fetched once; after a failure the next try begins again
const engine = () => engineOn ??= loadBus(import.meta.env.BASE_URL + 'models/lalpari.dat').then(m => { model = m; scene.add(model.root); setTime(time); }).catch(e => { engineOn = null; throw e; });
rain ||= !SHOT && !!fest()?.rain; menu(); dress(); if (/[?&](room|depot)=/.test(location.search)) page('multi');
async function picture() {
  route = SHOT.map ?? route; await Promise.all([engine(), load(route)]); start('up'); dress(); await model.warm(renderer, scene, camera);
  { // one frozen picture, for comparing levels
    renderer.setAnimationLoop(null); window.pose = shot => { const t0 = performance.now(), q = { s: 15, cam: 0, time: 0, level: 0, rain: false, v: 0, lights: 0, yaw: 0, ...shot }; $('menu').hidden = true; rain = q.rain; ctl.lights = q.lights; bus.place(q.s); bus.parked = false; traffic.all = []; traffic.fill(bus.s, true); if (q.near) for (const [kind, dir, gap] of q.near) traffic.add(kind, dir, bus.s + gap); cam = q.cam; preset = 3; ratio = 1; resize(); time = q.time; setLevel(q.level); gaze.yaw = q.yaw; gaze.drag = [0, 0, 0, 0]; clock = 20; snap = true;
    while (world.update(bus.x, bus.z, 9e9)); while (far?.update(bus.x, bus.z, scene.fog.far < 1100, q.low)); const t1 = performance.now(); if (world.scenery) world.scenery.eager = true;
    for (let i = 0; i < 8; i++) { bus.v = q.v; bus.step(1 / 60, { steer: autoSteer() }); traffic.update(1 / 60, bus); fleet.sync(traffic.all, q.time); model.setPeople(q.people ?? 20); model.setNear(q.full ?? cam === 1); ride.step(1 / 60, bus); model.sync(bus, { ...ctl, night: q.time === 2, brake: 0, throttle: 0, inside: cam === 1 }, 1 / 60, clock, ride, cam === 1 ? 1 : 1.3); snap = true; view(1 / 60); if (cam === 1) model.renderMirror(renderer, scene, camera); draw(1 / 60); clock += 1 / 60; }
      window.took = [Math.round(t1 - t0), Math.round(performance.now() - t1)]; // ms to build, ms to draw
    }; pose(SHOT); document.title = 'shot ready'; return;
  }
}
if (import.meta.env.DEV) window.game = { get far() { return far; }, get bumps() { return bumps; }, get ride() { return ride; }, career, trip, get bus() { return bus; }, get foot() { return foot; }, toBus, get traffic() { return traffic; }, get map() { return map; }, get world() { return world; }, get duty() { return duty; }, result, fx, party, get stands() { return stands; }, crew, get figure() { return figure; }, setLevel, draw, set rain(v) { rain = v; setTime(time); }, set night(v) { setTime(v); }, get level() { return level; }, renderer, press, frame, camera, scene, input, drive, ctl, gaze, Sound, get model() { return model; }, get sound() { return sound; } };
const autoSteer = () => duty.auto(bus, { door: false }).steer;
if (SHOT) picture();
