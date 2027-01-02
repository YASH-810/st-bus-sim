// Robot friends for a room, to test without other people. The room leader must be you.
// CREW=1: the first robot is conductor in the leader's bus and the second a passenger there.
// START=3500 in the environment puts them part of the way.
// node tools/robots.mjs CODE [how many] [ws://127.0.0.1:8787] [seconds]
import { readFileSync } from 'node:fs';
import { Bus } from '../src/bus.js';
import { Duty } from '../src/duty.js';
import { RouteMap } from '../src/map.js';
import { Traffic } from '../src/traffic.js';
import { FLAG, Link, POSE, clock, pack } from '../src/room.js';
const [code, count = 3, base = 'ws://127.0.0.1:8787', secs = 600] = process.argv.slice(2), NAMES = ['Amit', 'Sneha', 'राहुल', 'Pooja', 'Ganesh', 'मीना', 'Vikas'], maps = {};
const road = ({ map, dir }) => maps[map + dir] ??= (() => { const b = readFileSync(`public/map/${map}.dat`); return new RouteMap(JSON.parse(readFileSync(`public/map/${map}.json`, 'utf8')), new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), dir === 'down'); })();
for (let i = 0; i < count; i++) {
  let run = -1, bus, duty, traffic, boss = 0, crew = false, riding = null, asked = false, since = clock(); const ctl = { door: false }, link = new Link(base, code, { name: NAMES[i % 7], key: crypto.randomUUID() }, { cars: m => { if (m.run === run) traffic?.take(m.c); }, say: m => { if (!crew) return; if (m.k === 'want') setTimeout(() => link.send({ t: 'say', k: 'gave', v: [Math.random() < .8 ? 1 : 0] }), 700); if (m.k === 'duty' && m.v[1] === 2) link.send({ t: 'say', k: 'bell' }); }, end: why => { console.log(NAMES[i], why); clearInterval(timer); }, room: m => { boss = m.leader; const me = m.players.find(p => p.id === m.you); if (process.env.CREW && i < 2 && m.route && !me.ride && m.run === run && !asked) { asked = true; link.send({ t: 'ride', bus: boss, seat: i ? 6 : 0 }); } crew = i === 0 && me.ride?.seat === 0; riding = me.ride; if (!m.route || m.run === run) return; run = m.run; const slot = m.players.findIndex(p => p.id === m.you); duty = new Duty(road(m.route)); duty.stops[0].s += slot * 13; bus = new Bus(road(m.route), +(process.env.START ?? 15) + slot * 13); bus.parked = false; traffic = new Traffic(road(m.route), duty.stops); traffic.all = []; if (process.env.START) duty.join(duty.stops.findIndex(q => q.s > bus.s + 20)); } });
  let last = clock(), tick = 0; const timer = setInterval(() => { const now = clock(), dt = Math.min(.2, (now - last) / 1000); last = now; if (!bus) return; if (process.env.CREW && i < 2 && !asked && now - since > 4000) { asked = true; link.send({ t: 'ride', bus: boss, seat: i ? 6 : 0 }); }
    if (riding) { const t = (now - since) / 1000, z = 2 + 3 * Math.sin(t * .35), v = 1.05 * Math.cos(t * .35), still = i || Math.abs(v) < .25; if (++tick % 2 === 0) { link.send({ t: 'me', p: pack({ t: now, x: i ? 0 : .05, y: 0, z: i ? 0 : z, heading: v > 0 ? 0 : Math.PI, v: still ? 0 : Math.abs(v), steer: 0, pitch: 0, roll: 0, s: riding.bus, side: i ? 6 : -1, flags: POSE.indexOf(i ? 'sit' : still ? 'ticket' : 'stand'), aboard: 0, run }) }); if (tick % 20 === 0) link.send({ t: 'at', p: pack({ ...bus, v: 0, t: now, flags: FLAG.out, aboard: 0, run }) }); } return; }
    let input; traffic.follow(dt, bus); const way = traffic.help(bus, dt, duty.gap(bus)); for (let k = 0; k < 6; k++) { input = duty.auto(bus, ctl, way); bus.step(dt / 6, input); duty.update(dt / 6, bus, ctl.door); } if (++tick % 2 === 0) link.send({ t: 'at', p: pack({ ...bus, t: now, flags: ctl.door * FLAG.door | FLAG.low | way.horn * FLAG.horn | (input.brake > .03) * FLAG.brake, aboard: duty.aboard, run }) }); }, 50);
  setTimeout(() => link.end('time is up'), secs * 1000);
}
setTimeout(() => process.exit(), secs * 1000 + 500);
