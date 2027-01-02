// What a room accepts from a player. Shared with the game and the tests. Everything from the network goes through here.
export const MAX = 8, ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CODE = /^[A-HJ-NP-Z]{6}$/; // no I or O: they look like 1 and 0
export const MAPS = ['wai-panchgani', 'khopoli-lonavala', 'missing-link'];
export const cleanName = s => [...String(s ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 16).join('') || 'Driver';
export const cleanRoute = r => r && MAPS.includes(r.map) && ['up', 'down'].includes(r.dir) ? { map: r.map, dir: r.dir, convoy: !!r.convoy } : null;
export const cleanSky = s => s && [0, 1, 2].includes(s.time) ? { time: s.time, rain: !!s.rain } : null;
// A ride: which player's bus (0 is none) and the place in it: -1 standing, 0 conductor, then the seats
export const cleanRide = (bus, seat) => Number.isInteger(bus) && bus >= 0 && Number.isInteger(seat) && seat >= -1 && seat <= 34;
// Crew messages: door and bell pulled by the conductor; ticket wanted and given; bell rung, duty news and result from the driver
export const SAY = ['door', 'bell', 'want', 'gave', 'rang', 'duty', 'end', 'wheel'];
// The room's other vehicles, five numbers each: see wire() in src/traffic.js
export const cleanCars = c => Array.isArray(c) && c.length % 5 === 0 && c.length <= 300 && c.every((v, i) => Number.isFinite(v) && Math.abs(v) <= [1e6, 63, 1e6, 60, 45][i % 5] && (i % 5 > 1 || v >= 0 && Number.isInteger(v))) ? c : null;
// A person uses the same list: x y z are inside the bus when `distance` (here: whose bus) is not 0, `side` is the seat, `flags` the pose
// A bus: [ms, x, y, z, heading, speed, steering, pitch, roll, distance along the road, side, flags, people aboard, which run]
const LIMIT = [1e15, 1e6, 1e4, 1e6, 1e4, 45, 1, 1, 1, 1e6, 60, 1023, 60, 1e6];
export const cleanState = p => Array.isArray(p) && p.length === LIMIT.length && p.every((v, i) => Number.isFinite(v) && Math.abs(v) <= LIMIT[i]) ? p : null;
