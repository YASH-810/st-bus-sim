// People who walk about on the platform of a bus stand: to a bench, the timetable, the enquiry window. Recast finds
// the way round the pillars and each other. All places are in the stop's own axes, `h` is the edge of the road.
import { Figure, lookFor } from './person.js';
import { KERB } from './map.js';

const AREA = [.95, 9.5, -14.6, 10.6], SEAT = -.35; // x from the edge, then z; how far a figure sinks to meet the bench
const BLOCKS = [[7.15, 9.7, -14, 10], [.9, 2.75, -7.2, 4.6], ...[-13, -7.5, -2, 3.5, 9].map(z => [1.28, 1.52, z - .12, z + .12]), ...[-11, -5, 1, 7].map(z => [4.95, 5.5, z - 1.7, z + 1.7])]; // offices, queue, pillars, benches
// x, z, the way to face, and for a bench the x to sit at
export const GOALS = [...[-11, -5, 1, 7].flatMap(z => [-1.05, 0, 1.05].map(d => [4.5, z + d, -Math.PI / 2, 5.14])), [6.6, 3.5, Math.PI / 2], [6.6, 4.4, Math.PI / 2], [6.6, -7.4, Math.PI / 2], [2.2, 7.4, -Math.PI / 2], [2.3, -10.5, -Math.PI / 2], [3.6, -13.8, -.6], [3.4, 9.8, -2.4]];

function ground(h) {
  const P = [], I = [], box = (a, b, c, d, lo, hi) => { const n = P.length / 3; for (const y of [lo, hi]) P.push(h + a, y, c, h + b, y, c, h + b, y, d, h + a, y, d); for (const f of [[4, 6, 5], [4, 7, 6], [0, 1, 2], [0, 2, 3], [0, 5, 1], [0, 4, 5], [1, 6, 2], [1, 5, 6], [2, 7, 3], [2, 6, 7], [3, 4, 0], [3, 7, 4]]) I.push(...f.map(i => i + n)); };
  box(...AREA, -.4, 0); for (const b of BLOCKS) box(...b, -.3, 2.6); return [P, I];
}

// Started once and shared: a second start while the first is in use swaps its memory, and the page then hangs for good
let ready; const recast = () => ready ??= Promise.all([import('recast-navigation'), import('recast-navigation/generators')]).then(async m => { await m[0].init(); return m; }).catch(e => { ready = null; throw e; });

export class Stand {
  static async open(parent, h, n) {
    const [R, { generateSoloNavMesh }] = await recast();
    const cs = .1, ch = .1, { success, navMesh, error } = generateSoloNavMesh(...ground(h), { cs, ch, walkableRadius: 3, walkableHeight: 17, walkableClimb: 2, maxEdgeLen: 60, minRegionArea: 40 }); if (!success) throw new Error('No walking area: ' + error);
    return new Stand(parent, h, n, navMesh, new R.Crowd(navMesh, { maxAgents: n + 1, maxAgentRadius: .4 }), new R.NavMeshQuery(navMesh));
  }
  constructor(parent, h, n, mesh, crowd, query) {
    Object.assign(this, { h, mesh, crowd, query, you: null }); const first = [0, 4, 8, 12, 14, 15, 17, 2, 10];
    this.people = Array.from({ length: n }, (_, i) => { const goal = first[i % first.length], [x, z, face] = GOALS[goal], f = new Figure(lookFor(i * 7 + 3), 8); parent.add(f.root); return { f, goal, wait: 2 + i * 2.3, sat: 0, face, moving: false, stuck: 0, agent: crowd.addAgent({ x: h + x, y: 0, z }, { radius: .28, height: 1.7, maxAcceleration: 4, maxSpeed: 1 + i % 4 * .12, collisionQueryRange: 2.5, pathOptimizationRange: 8, separationWeight: 1 }) }; });
  }
  // `foot`: the player's place in the stop's axes, or null
  step(dt, foot) {
    // Recast crashes if an agent is put off the walking area, so the player takes part only when on it, and waits in a corner otherwise
    const on = (x, z) => { const q = this.query.findClosestPoint({ x, y: 0, z }, { halfExtents: { x: .4, y: .5, z: .4 } }); return q.success && q.polyRef ? q.point : null; }, place = foot && on(foot.x, foot.z) || on(this.h + 1.3, 10.2);
    if (place) { this.you ??= this.crowd.addAgent(place, { radius: .35, height: 1.7, maxSpeed: 0, maxAcceleration: 0 }); this.you.teleport(place); }
    this.crowd.update(Math.min(dt, .1));
    for (const p of this.people) {
      const g = GOALS[p.goal], at = p.agent.position(), vel = p.agent.velocity(), v = Math.hypot(vel.x, vel.z), d = Math.hypot(at.x - this.h - g[0], at.z - g[1]);
      if (p.moving) { p.stuck = v < .15 ? p.stuck + dt : 0; if (d < .3 || p.stuck > 5) { p.moving = false; p.wait = (g[3] && d < .6 ? 20 : 7) + Math.random() * 14; p.agent.resetMoveTarget(); } }
      else if ((p.wait -= dt) < 0 && p.sat < .02) { const free = GOALS.map((_, i) => i).filter(i => !this.people.some(q => q.goal === i)), i = free[Math.random() * free.length | 0]; p.goal = i; p.stuck = 0; p.moving = p.agent.requestMoveTarget({ x: this.h + GOALS[i][0], y: 0, z: GOALS[i][1] }); }
      const sit = !p.moving && g[3] && d < .6 && p.wait > 0; p.sat += Math.max(-dt * 1.6, Math.min(dt * 1.6, (sit ? 1 : 0) - p.sat)); const k = p.sat * p.sat * (3 - 2 * p.sat), want = p.moving && v > .15 ? Math.atan2(vel.x, vel.z) : p.moving ? p.face : g[2]; p.face += Math.atan2(Math.sin(want - p.face), Math.cos(want - p.face)) * Math.min(1, dt * 6);
      p.f.root.position.set(at.x + k * (g[3] ? this.h + g[3] - at.x : 0), KERB + (SEAT - KERB) * k, at.z); p.f.root.rotation.y = p.face; p.f.root.visible = true; p.f.step(dt, sit ? 'sit' : 'stand', { v: p.moving ? v : 0 });
    }
  }
  close() { for (const p of this.people) p.f.dispose(); this.query.destroy(); this.crowd.destroy(); this.mesh.destroy(); }
}

// Keeps people on the one stand that is near, and none on the open road.
export class Stands {
  constructor(stops) { Object.assign(this, { stops, at: null, live: null, gone: false }); }
  step(dt, x, z, n, foot) {
    const near = this.stops.find(q => q.end && Math.hypot(q.g.position.x - x, q.g.position.z - z) < (q === this.at ? 130 : 110)) ?? null;
    if (near !== this.at) { this.live?.close(); this.live = null; this.at = near; if (near) Stand.open(near.g, near.h, n).then(s => { if (this.at === near && !this.gone && !this.live) this.live = s; else s.close(); }, e => console.warn('No people on the platform:', e)); }
    if (!this.live) return; let p = null; if (foot && !foot.inside) { const g = near.g, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y), a = foot.x - g.position.x, b = foot.z - g.position.z; p = { x: c * a - s * b, z: s * a + c * b }; }
    try { this.live.step(dt, p); } catch (e) { console.warn('People on the platform stopped:', e); for (const q of this.live.people) q.f.dispose(); this.live = null; } // never stops the game
  }
  close() { this.gone = true; this.live?.close(); this.live = this.at = null; }
}
