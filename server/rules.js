// What a room accepts from a player. Shared with the game and the tests. Everything from the network goes through here.
export const MAX = 8, ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CODE = /^[A-HJ-NP-Z]{6}$/; // no I or O: they look like 1 and 0
export const KM = { 'wai-panchgani': 12.9, 'khopoli-lonavala': 48.4, 'missing-link': 17.9, 'tamhini-ghat': 19.1, 'malshej-ghat': 26.2 }, MAPS = Object.keys(KM);
export function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const today = (t = Date.now()) => new Date(t + 19800e3).toISOString().slice(0, 10); // the day in India
// The duty of the day: the same road, sky and traffic for everyone
export function daily(day = today()) {
  const seed = [...day].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261), r = rng(seed), wet = [6, 7, 8, 9].includes(+day.slice(5, 7)), maps = MAPS.filter(m => m !== 'khopoli-lonavala'); // that one takes an hour
  return { day, seed, map: maps[r() * maps.length | 0], dir: r() < .5 ? 'up' : 'down', time: [0, 0, 1, 2][r() * 4 | 0], rain: r() < (wet ? .7 : .2) };
}
const line = (s, n) => mild([...String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '').trim()].slice(0, n).join(''));
export const cleanName = s => line(s, 16) || 'Driver', cleanClub = s => line(s, 24);
export const cleanRoute = r => r && MAPS.includes(r.map) && ['up', 'down'].includes(r.dir) ? { map: r.map, dir: r.dir, convoy: !!r.convoy } : null;
// How a player's bus looks: paint, garland, and which bus
export const cleanLook = o => Object.fromEntries(['paint', 'deco', 'bus'].map(k => [k, Number.isInteger(o?.[k]) && o[k] >= 0 && o[k] < 20 ? o[k] : 0]));
export const cleanSky = s => s && [0, 1, 2].includes(s.time) ? { time: s.time, rain: !!s.rain } : null;
// A ride: which player's bus (0 is none) and the place in it: -1 standing, 0 conductor, then the seats
export const cleanRide = (bus, seat) => Number.isInteger(bus) && bus >= 0 && Number.isInteger(seat) && seat >= -1 && seat <= 34;
// Crew messages: door and bell pulled by the conductor; ticket wanted and given; bell rung, duty news and result from the driver
export const SAY = ['door', 'bell', 'want', 'gave', 'rang', 'duty', 'end', 'wheel'];
// One-tap phrases, sent as a number
export const PHRASES = [['पुढे जागा द्या', 'Give way, please'], ['थांबा', 'Stop'], ['चला, निघूया', 'Let’s go'], ['चहा घेऊया', 'Tea break'], ['ब्रेक गरम झाले', 'My brakes are hot'], ['पुढे जाम आहे', 'Traffic jam ahead'], ['मागे या', 'Follow me'], ['धन्यवाद', 'Thank you'], ['माफ करा', 'Sorry'], ['शाब्बास!', 'Well done!']];
// ponytail: a short list. Filters always miss things, which is why mute and report exist.
const BAD = /f+u+c+k+|\bs+h+i+t+|b+i+t+c+h+|a+s+s+h+o+l+e+|\bd+i+c+k+\b|p+u+s+s+y+|n+i+g+g+|\bc+u+n+t+|\br+a+p+e+|m+a+d+a+r+c+h+o+d+|b+e+h+e+n+c+h+o+d+|b+h+o+s+(a+d+|d+)|c+h+u+t+i+y+|g+a+n+d+u+\b|l+a+u+d+[ae]|r+a+n+d+i+\b|z+h+a+v+|a+i+g+h+a+l|मादरचोद|बहनचोद|भोसड|चुति?य|गांडू|लव ?ड[ाे]|रंडी|झव|आईघाल|आयघाल/gi, LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };
export const mild = t => { const plain = t.replace(/[01345@$!]/g, c => LEET[c]); let out = [...t]; if (plain.length !== t.length) return t; out = t.split(''); for (const m of plain.matchAll(BAD)) for (let i = m.index; i < m.index + m[0].length; i++) out[i] = '*'; return out.join(''); };
export const cleanText = s => typeof s === 'string' ? mild([...s.normalize('NFC').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/gu, '').trim()].slice(0, 120).join('')) : '';
export const PACKET = 484; // bytes of voice, 60 ms: see src/voice.js
// The room's other vehicles, five numbers each: see wire() in src/traffic.js
export const cleanCars = c => Array.isArray(c) && c.length % 5 === 0 && c.length <= 300 && c.every((v, i) => Number.isFinite(v) && Math.abs(v) <= [1e6, 63, 1e6, 60, 45][i % 5] && (i % 5 > 1 || v >= 0 && Number.isInteger(v))) ? c : null;
// A person uses the same list: x y z are inside the bus when `distance` (here: whose bus) is not 0, `side` is the seat, `flags` the pose
// A bus: [ms, x, y, z, heading, speed, steering, pitch, roll, distance along the road, side, flags, people aboard, which run]
const LIMIT = [1e15, 1e6, 1e4, 1e6, 1e4, 45, 1, 1, 1, 1e6, 60, 1023, 60, 1e6];
export const cleanState = p => Array.isArray(p) && p.length === LIMIT.length && p.every((v, i) => Number.isFinite(v) && Math.abs(v) <= LIMIT[i]) ? p : null;
