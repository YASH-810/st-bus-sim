// The real server with its depots, daily table, public rooms and reports
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanLook, cleanText, daily } from '../server/rules.js';

const wait = ms => new Promise(r => setTimeout(r, ms)), PORT = 8798, SITE = `http://127.0.0.1:${PORT}`;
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
