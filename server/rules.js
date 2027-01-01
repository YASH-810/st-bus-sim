// What a room accepts from a player. Shared with the game and the tests. Everything from the network goes through here.
export const MAX = 8, ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CODE = /^[A-HJ-NP-Z]{6}$/; // no I or O: they look like 1 and 0
export const MAPS = ['wai-panchgani', 'khopoli-lonavala', 'missing-link'];
export const cleanName = s => [...String(s ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 16).join('') || 'Driver';
export const cleanRoute = r => r && MAPS.includes(r.map) && ['up', 'down'].includes(r.dir) ? { map: r.map, dir: r.dir } : null;
export const cleanSky = s => s && [0, 1, 2].includes(s.time) ? { time: s.time, rain: !!s.rain } : null;
// A bus: [ms, x, y, z, heading, speed, steering, pitch, roll, distance along the road, side, flags, people aboard, which run]
const LIMIT = [1e15, 1e6, 1e4, 1e6, 1e4, 45, 1, 1, 1, 1e6, 60, 1023, 60, 1e6];
export const cleanState = p => Array.isArray(p) && p.length === LIMIT.length && p.every((v, i) => Number.isFinite(v) && Math.abs(v) <= LIMIT[i]) ? p : null;
