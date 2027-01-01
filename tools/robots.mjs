// Robot friends for a room, to test without other people. The room leader must be you.
// START=3500 in the environment puts them part of the way.
// node tools/robots.mjs CODE [how many] [ws://127.0.0.1:8787] [seconds]
import { readFileSync } from 'node:fs';
import { Bus } from '../src/bus.js';
import { Duty } from '../src/duty.js';
import { RouteMap } from '../src/map.js';
import { FLAG, Link, clock, pack } from '../src/room.js';
const [code, count = 3, base = 'ws://127.0.0.1:8787', secs = 600] = process.argv.slice(2), NAMES = ['Amit', 'Sneha', 'राहुल', 'Pooja', 'Ganesh', 'मीना', 'Vikas'], maps = {};
const road = ({ map, dir }) => maps[map + dir] ??= (() => { const b = readFileSync(`public/map/${map}.dat`); return new RouteMap(JSON.parse(readFileSync(`public/map/${map}.json`, 'utf8')), new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), dir === 'down'); })();
for (let i = 0; i < count; i++) {
  let run = -1, bus, duty; const ctl = { door: false }, link = new Link(base, code, { name: NAMES[i % 7], key: crypto.randomUUID() }, { end: why => { console.log(NAMES[i], why); clearInterval(timer); }, room: m => { if (!m.route || m.run === run) return; run = m.run; const slot = m.players.findIndex(p => p.id === m.you); duty = new Duty(road(m.route)); duty.stops[0].s += slot * 13; bus = new Bus(road(m.route), +(process.env.START ?? 15) + slot * 13); bus.parked = false; if (process.env.START) duty.join(duty.stops.findIndex(q => q.s > bus.s + 20)); } });
  let last = clock(), tick = 0; const timer = setInterval(() => { const now = clock(), dt = Math.min(.2, (now - last) / 1000); last = now; if (!bus) return; let input; for (let k = 0; k < 6; k++) { input = duty.auto(bus, ctl); bus.step(dt / 6, input); duty.update(dt / 6, bus, ctl.door); } if (++tick % 2 === 0) link.send({ t: 'at', p: pack({ ...bus, t: now, flags: ctl.door * FLAG.door | FLAG.low | (input.brake > .03) * FLAG.brake, aboard: duty.aboard, run }) }); }, 50);
  setTimeout(() => link.end('time is up'), secs * 1000);
}
setTimeout(() => process.exit(), secs * 1000 + 500);
