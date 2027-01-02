// Friends' rooms: smooth buses on bad internet, and the real room server with robot players.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RouteMap } from './map.js';
import { Bus, autopilot } from './bus.js';
import { Duty } from './duty.js';
import { Peer, pack } from './room.js';
import { cleanCars, cleanLook, cleanName, cleanRoute, cleanState, cleanText, daily } from '../server/rules.js';

const wait = ms => new Promise(r => setTimeout(r, ms)), good = pack({ t: 1e12, x: 1, y: 2, z: 3, heading: 0, v: 5, steer: 0, pitch: 0, roll: 0, s: 10, side: 1, flags: 0, aboard: 3, run: 1 });

test('a friend’s bus glides over late, uneven and lost messages, and stops when they end', () => {
  const json = JSON.parse(readFileSync('public/map/wai-panchgani.json', 'utf8')), bin = readFileSync('public/map/wai-panchgani.dat'), map = new RouteMap(json, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)));
  let seed = 7; const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647, b = new Bus(map, 5200), q = new Peer(map), air = [], T0 = 1e9, SHIFT = 54321; b.parked = false; let was = null, jump = 0, err = 0, off = 0, n = 0; const truth = [];
  for (let i = 0; i < 60 * 90; i++) {
    const now = T0 + i * 1000 / 60; b.step(1 / 60, autopilot(b)); truth.push([b.x, b.z]);
    if (i % 6 === 0 && rand() > .08) air.push([now + 60 + rand() * 120 + (rand() < .02 ? 400 : 0), pack({ ...b, t: now + SHIFT, flags: 0, aboard: 9, run: 1 })]);
    air.sort((a, c) => a[0] - c[0]); while (air[0]?.[0] <= now) q.push(air.shift()[1], now);
    const o = q.at(now, 1 / 60); if (!o || i < 240) { was = o; continue; } // the clocks differ by almost a minute
    jump = Math.max(jump, Math.hypot(o.x - was.x, o.z - was.z) - Math.max(o.v, was.v) / 60); let d = Infinity; for (let k = i - 40; k <= i; k++) d = Math.min(d, Math.hypot(o.x - truth[k][0], o.z - truth[k][1])); err += d; off = Math.max(off, d); n++; was = o;
  }
  const end = q.at(T0 + 90e3 + 2500, 1 / 60), later = q.at(T0 + 90e3 + 9000, 1 / 60); console.log({ jump, meanOffPath: err / n, worstOffPath: off });
  assert.ok(jump < .35, `jumped ${jump} m in one picture`); assert.ok(err / n < .15); assert.ok(off < 2.5); assert.ok(Math.hypot(end.x - later.x, end.z - later.z) < .5); assert.equal(later.v, 0);
});

test('only sensible names, roads and positions get through', () => {
  assert.equal(cleanName('  <b>Amit\u202e\n  Patil</b> and a long tail'), 'bAmit Patil/b an'); assert.equal(cleanName(''), 'Driver'); assert.equal(cleanName('अमित'), 'अमित');
  assert.ok(cleanCars([1, 5, 100.5, -2, 9])); assert.ok(cleanCars([])); for (const bad of [null, 'x', [1, 2], [1, 5, 100, -2, '9'], [1, 64, 1, 1, 1], [1.5, 5, 1, 1, 1], Array(305).fill(1)]) assert.equal(cleanCars(bad), null);
  assert.equal(cleanRoute({ map: '../x', dir: 'up' }), null); assert.deepEqual(cleanRoute({ map: 'missing-link', dir: 'up', convoy: 1, x: 2 }), { map: 'missing-link', dir: 'up', convoy: true }); assert.ok(cleanState(good)); for (const bad of [null, [], [...good, 1], good.map((v, i) => i === 5 ? 90 : v), good.map((v, i) => i === 1 ? 'x' : v), good.map((v, i) => i === 1 ? null : v)]) assert.equal(cleanState(bad), null);
});

test('room server: 8 robots, a full room, a lost line, a new leader, a removed player and an end', { timeout: 90e3 }, async () => {
  const PORT = 8799, p = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', PORT, '--persist-to', mkdtempSync(join(tmpdir(), 'room-'))], { env: { ...process.env, CI: '1' } }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d; });
  const robot = (code, name, key, make = false) => new Promise(ok => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/room/${code}`), r = { ws, name, got: 0, from: new Set(), said: [], denied: [], room: null, no: null, send: m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) }; ws.onopen = () => r.send({ t: 'hi', name, key, make }); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'at') { r.got++; r.from.add(m.id); } else if (m.t === 'say') r.said.push(m); else if (m.t === 'deny') r.denied.push(m.why); else if (m.t === 'no') { r.no = m.why; ok(r); } else { r.room = m; ok(r); } }; ws.onerror = () => ok(r); });
  const key = i => `robot-key-0000000${i}`;
  try {
    for (let i = 0; i < 160 && !/Ready on/.test(log); i++) await wait(250); assert.match(log, /Ready on/, log.slice(-600));
    assert.equal((await fetch(`http://127.0.0.1:${PORT}/`)).status, 200, 'the game page is still served'); assert.equal((await fetch(`http://127.0.0.1:${PORT}/room/abc`)).status, 404);
    assert.equal((await robot('NEWFUN', 'Lost', key(99))).no, 'none'); const all = [await robot('GHATSS', 'R1', key(1), true)]; assert.equal((await robot('GHATSS', 'X', key(98), true)).no, 'taken');
    for (let i = 2; i <= 8; i++) all.push(await robot('GHATSS', 'R' + i, key(i))); assert.equal((await robot('GHATSS', 'R9', key(9))).no, 'full');
    all[3].send({ t: 'go', route: { map: 'missing-link', dir: 'up' } }); await wait(200); assert.equal(all[0].room.route, null, 'only the leader chooses the road');
    all[0].send({ t: 'go', route: { map: 'missing-link', dir: 'up' } }); all[0].send({ t: 'sky', sky: { time: 2, rain: true } }); await wait(300); for (const r of all) { assert.equal(r.room.route.map, 'missing-link'); assert.equal(r.room.sky.time, 2); assert.equal(r.room.players.length, 8); }
    for (let k = 0; k < 50; k++) { for (const r of all) r.send({ t: 'at', p: good }); await wait(100); } await wait(300); for (const r of all) { assert.equal(r.from.size, 7); assert.ok(r.got > 340 && r.got <= 350, `${r.name} got ${r.got} of 350`); }
    const n = all[1].got; for (let k = 0; k < 300; k++) all[0].send({ t: 'at', p: good }); all[0].send('not json'); all[0].send({ t: 'at', p: [1] }); all[0].send('x'.repeat(5000)); await wait(400); assert.ok(all[1].got - n <= 52, 'a flood is cut down');
    all[0].ws.close(); const t0 = Date.now(); while (all[1].room.leader === 1 && Date.now() - t0 < 8000) await wait(20); console.log({ newLeaderAfterMs: Date.now() - t0 }); assert.equal(all[1].room.leader, all[1].room.you, 'the next player leads'); assert.ok(all[1].room.players[0].lost); const back = await robot('GHATSS', 'R1', key(1)); assert.equal(back.room.you, 1, 'the lost player gets the same place back'); assert.equal(back.room.players.length, 8);
    // Riding: one conductor to a bus, one person to a seat, messages only between driver and crew, and the driver may refuse
    await wait(1100); const ride = (r, bus, seat) => r.send({ t: 'ride', bus, seat }), of = id => back.room.players.find(p => p.id === id).ride; ride(all[1], 1, 0); await wait(100); ride(all[2], 1, 0); ride(all[3], 1, 7); await wait(100); ride(all[5], 1, 7); ride(all[6], 1, 99); ride(all[6], 77, -1); await wait(300);
    assert.deepEqual(of(2), { bus: 1, seat: 0 }); assert.deepEqual(all[2].denied, ['crew']); assert.deepEqual(of(4), { bus: 1, seat: 7 }); assert.deepEqual(all[5].denied, ['seat']); assert.equal(of(7), null);
    all[1].send({ t: 'say', k: 'bell', v: [1, 'x'] }); back.send({ t: 'say', k: 'want', v: [3, 20] }); all[6].send({ t: 'say', k: 'door' }); all[1].send({ t: 'say', k: 'hack' }); await wait(300); assert.deepEqual(back.said, [{ t: 'say', from: 2, k: 'bell', v: [1, 0] }]); assert.deepEqual(all[3].said.map(m => m.v), [[3, 20]]); assert.equal(all[6].said.length, 0);
    // Traffic reaches everyone else as sent, and the driver can give the wheel only to someone in that bus
    const cars = []; all[6].ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.t === 'cars') cars.push(m); }); back.send({ t: 'cars', run: 1, c: [7, 5, 900.5, -2, 9] }); back.send({ t: 'cars', run: 1, c: ['x'] }); await wait(300); assert.deepEqual(cars, [{ t: 'cars', id: 1, run: 1, c: [7, 5, 900.5, -2, 9] }]);
    back.send({ t: 'swap', id: 7 }); all[1].send({ t: 'swap', id: 4 }); await wait(200); assert.equal(of(1), null); back.send({ t: 'swap', id: 4 }); await wait(200); assert.deepEqual([of(1), of(2), of(4)], [{ bus: 4, seat: 7 }, { bus: 4, seat: 0 }, null], 'the driver takes the seat, the conductor stays');
    all[3].send({ t: 'swap', id: 1 }); await wait(200); assert.deepEqual([of(1), of(2), of(4)], [null, { bus: 1, seat: 0 }, { bus: 1, seat: 7 }], 'and back again');
    back.send({ t: 'open', yes: false }); back.send({ t: 'off', id: 4 }); await wait(300); assert.equal(of(4), null); ride(all[3], 1, -1); await wait(200); assert.deepEqual(all[3].denied, ['shut']);
    await wait(1100); back.send({ t: 'kick', id: 5 }); await wait(400); assert.equal(all[4].no, 'removed'); assert.equal((await robot('GHATSS', 'R5', key(5))).no, 'removed'); assert.equal(back.room.players.length, 7);
    all[7].ws.close(4002); await wait(300); assert.equal(back.room.players.length, 6, 'pressing Leave frees the place at once');
  } finally { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', p.pid, '/t', '/f']); else p.kill(); }
});

test('a friend as conductor: waits for the friend’s bell, counts tickets and shares the score', () => {
  const json = JSON.parse(readFileSync('public/map/wai-panchgani.json', 'utf8')), bin = readFileSync('public/map/wai-panchgani.dat'), map = new RouteMap(json, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length))), d = new Duty(map, () => .5), b = new Bus(map); let wants = 0; d.hire('Sneha');
  const run = (secs, door) => { let bell = 0; for (let i = 0; i < secs * 10; i++) for (const e of d.update(.1, b, door)) { if (e.board !== undefined) { wants++; assert.ok(e.to > 0 && e.fare >= 10); } if (e.bell === 2) bell++; } return bell; };
  run(15, true); assert.equal(d.phase, 'ready'); assert.equal(wants, d.stops[0].wait + d.carried); assert.equal(run(8, false), 0, 'no bell by itself'); for (let i = 0; i < wants; i++) d.ticket(i > 0); d.ticket(true); d.pull = true; assert.equal(run(.3, false), 1); assert.equal(d.crew.asked, wants); assert.equal(d.crew.right, wants - 1); assert.equal(d.crewScore, Math.round((100 + 100 * (wants - 1) / wants) / 2));
  d.hire(); d.hire(); assert.ok(d.crew.gone && d.crewScore, 'the work still counts after the friend gets down'); assert.equal(new Duty(map, () => .5).crewScore, null);
});

test('platform: people reach benches and windows, and never walk through pillars, benches or the office', async () => {
  const { Stand } = await import('./stand.js'), { Group } = await import('three'), h = 12, s = await Stand.open(new Group(), h, 8), been = new Set(); let sat = 0, close = 9;
  for (let i = 0; i < 20 * 180; i++) { s.step(.05, null); for (const p of s.people) { const { x, z } = p.agent.position(), X = x - h; if (!p.moving) been.add(p.goal); if (p.sat === 1) sat++;
    assert.ok(X > .9 && X < 7.2 && z > -14.7 && z < 10.7, `off the platform at ${X}, ${z}`); for (const b of [-11, -5, 1, 7]) assert.ok(!(X > 5 && X < 5.45 && Math.abs(z - b) < 1.6), 'inside a bench'); for (const q of s.people) if (q !== p) close = Math.min(close, Math.hypot(x - q.agent.position().x, z - q.agent.position().z)); } }
  console.log({ placesUsed: been.size, closest: +close.toFixed(2) }); assert.ok(been.size >= 12, 'they move about'); assert.ok(sat > 500, 'some sit'); assert.ok(close > .3, 'nobody walks through another');
  for (let x = -40; x < 60; x += 1.3) for (let z = -60; z < 60; z += 1.7) s.step(.02, { x, z }); // the player anywhere, on the platform or far from it
  s.close();
});

test('platform: two stands opened at the same moment share one Recast', async () => { // the menu's and the drive's, when a drive starts early; in its own process, as a hang cannot be stopped from inside
  const code = `const { Stand } = await import('./src/stand.js'), { Group } = await import('three'); const [a, b] = await Promise.all([Stand.open(new Group(), 12, 8), Stand.open(new Group(), 12, 8)]); a.close(); for (let i = 0; i < 2000; i++) b.step(.05, null); for (const p of b.people) { const { x, z } = p.agent.position(); if (!(x > 12 && x < 20 && Math.abs(z) < 15)) throw new Error('lost at ' + x + ' ' + z); } console.log('fine');`;
  const { spawnSync } = await import('node:child_process'), r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 15e3 }); assert.equal(r.stdout.trim(), 'fine', r.stderr.slice(0, 400) || 'it hung');
});

// Depots, the table of the day, public rooms and reports
const PORT = 8798, SITE = `http://127.0.0.1:${PORT}`;
test('words: bad ones are starred, ordinary ones stay', () => { assert.equal(cleanText('chal  nighuya\n<b>'), 'chal nighuya b'); assert.ok(cleanText('fuuuck you').includes('*')); assert.equal(cleanText('class assessment, Scunthorpe road'), 'class assessment, Scunthorpe road'); assert.deepEqual(cleanLook({ paint: 2, deco: 'x', bus: 99 }), { paint: 2, deco: 0, bus: 0 }); });
test('hub: depots, the table of the day, public rooms and reports', { timeout: 90e3 }, async () => {
  const p = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', PORT, '--var', 'ADMIN_KEY:only-for-this-test', '--persist-to', mkdtempSync(join(tmpdir(), 'hub-'))], { env: { ...process.env, CI: '1' } }); let log = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { log += d; });
  const ask = async (what, m = {}) => (await fetch(`${SITE}/api/${what}`, { method: 'POST', body: JSON.stringify(m) })).json(), A = 'driver-key-00000001', B = 'driver-key-00000002', d = daily();
  const robot = (code, key, more) => new Promise(ok => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/room/${code}`), r = { ws, got: [], send: m => ws.send(JSON.stringify(m)) }; ws.onopen = () => r.send({ t: 'hi', name: key.slice(-3), key, ...more }); ws.onmessage = e => { if (typeof e.data !== 'string') return r.got.push({ t: 'voice' }); const m = JSON.parse(e.data); r.got.push(m); if (m.t === 'room') { r.room = m; ok(r); } if (m.t === 'no') ok(r); }; ws.binaryType = 'arraybuffer'; });
  try {
    for (let i = 0; i < 160 && !/Ready on/.test(log); i++) await wait(250); assert.match(log, /Ready on/, log.slice(-600));
    const made = await ask('found', { key: A, club: 'Wai  Depot', name: 'Asha', code: 'WAYDEP' }); assert.equal(made.name, 'Wai Depot'); assert.equal((await ask('join', { key: B, code: 'NEWFUN', name: 'Bala' })).error !== undefined, true);
    const both = await ask('join', { key: B, code: 'WAYDEP', name: 'Bala' }); assert.equal(both.members.length, 2); assert.ok(!JSON.stringify(both).includes('driver-key'), 'keys stay secret'); assert.equal((await ask('quit', { key: B })).code, undefined);
    assert.ok((await ask('begin', { key: A, day: d.day, map: 'khopoli-lonavala', dir: 'up' })).error, 'not the duty of today'); assert.ok((await ask('begin', { key: A, day: d.day, map: d.map, dir: d.dir })).ok);
    assert.ok((await ask('finish', { key: A, score: 100, time: 1500 })).error, 'too quick to be true'); assert.ok((await ask('finish', { key: A, score: 100, time: 3 })).error); assert.ok((await ask('publish', { key: A, name: 'Asha' })).error); assert.deepEqual((await ask('table')).list, []);
    assert.ok((await ask('toString', { key: A })).error); assert.ok((await ask('join', { key: [A] })).error); assert.equal((await fetch(`${SITE}/api/table`)).status, 404); assert.equal((await fetch(`${SITE}/api/reports`)).status, 404); assert.ok((await ask('forget', { key: A })).ok); assert.ok((await ask('join', { key: B, code: 'WAYDEP', name: 'B' })).error, 'an empty depot is gone');
    const x = await robot('PUBLYC', 'robot-key-00000001', { make: true, open: true }), y = await robot('PUBLYC', 'robot-key-00000002', {}); assert.equal(x.room.open, true); await wait(300); assert.equal((await ask('rooms')).list[0].n, 2);
    x.send({ t: 'chat', text: 'call me' }); await wait(50); x.send({ t: 'chat', n: 2 }); y.send({ t: 'ear', yes: true }); x.ws.send(new Uint8Array(484)); await wait(300); const said = y.got.filter(m => m.t === 'chat'); assert.equal(said.length, 1, 'only phrases in a public room'); assert.equal(said[0].n, 2); assert.ok(!y.got.some(m => m.t === 'voice'));
    y.send({ t: 'report', id: 1 }); await wait(300); const list = await (await fetch(`${SITE}/api/reports`, { headers: { Authorization: 'Bearer only-for-this-test' } })).json(); assert.equal(list.length, 1); assert.equal(list[0].room, 'PUBLYC'); assert.ok(list[0].lines.length); x.ws.close(4002); y.ws.close(4002); await wait(400); assert.equal((await ask('rooms')).list.length, 0);
  } finally { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', p.pid, '/T', '/F']); else p.kill(); }
});
