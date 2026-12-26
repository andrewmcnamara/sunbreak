import * as THREE from 'three';
import { rand, TAU, clamp } from './util.js';
import { heightAt } from './world.js';
import { makeBeacon } from './models.js';
import { cyl, box, Builder } from './util.js';

/** Everything a level-up can offer. `text` describes the level you would get. */
export const CARDS = [
  { id: 'cannon', name: 'Cannons', gun: 1, text: l => ['', 'Faster and harder hitting.', 'Fires three shots at once.', 'Faster and harder hitting.', 'Five shots that punch straight through.'][l - 1] },
  { id: 'missile', name: 'Missile swarm', gun: 1, text: l => l === 1 ? 'Homing missiles launch by themselves.' : `${2 + l * 2} missiles in every launch.` },
  { id: 'tesla', name: 'Chain lightning', gun: 1, text: l => l === 1 ? 'Lightning jumps between nearby machines.' : `Jumps to ${2 + l * 2} machines and hits harder.` },
  { id: 'saw', name: 'Saw blades', gun: 1, text: l => l === 1 ? 'Two blades circle you and shred anything close.' : `${1 + l} blades, spinning wider.` },
  { id: 'fire', name: 'Fire trail', gun: 1, text: l => l === 1 ? 'Your wheels leave burning tracks.' : 'Hotter flames that burn for longer.' },
  { id: 'lance', name: 'Sun lance', gun: 1, text: l => l === 1 ? 'A beam from the sky strikes the thickest crowd.' : 'Strikes more often, with a bigger blast.' },
  { id: 'nova', name: 'Shock ring', gun: 1, text: l => l === 1 ? 'A pulse blasts everything away from you.' : 'A wider and stronger pulse.' },
  { id: 'engine', name: 'Hot engine', text: () => 'Drive faster and boost more often.' },
  { id: 'plate', name: 'Armour', text: () => '+30 hull, a big repair, and slow self-repair.' },
  { id: 'magnet', name: 'Magnet', text: () => 'Pull in scrap from much further away.' },
];
const MAX = 5;

export class Arsenal {
  constructor(g) {
    this.g = g; const M = g.M, B = new Builder(.8);
    B.add(M.enemyTrim, cyl(.72, .72, .1, 24)).add(M.dark, cyl(.3, .3, .2, 12)); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; B.add(M.enemyTrim, box(.3, .08, .2, .02), [Math.cos(a) * .78, 0, Math.sin(a) * .78], [0, -a + .6, 0]); }
    this.saws = Array.from({ length: 6 }, () => { const m = B.build(); m.visible = false; g.scene.add(m); return m; });
    this.beams = [0, 1, 2].map(() => { const b = makeBeacon(0xffc27a); b.visible = false; g.scene.add(b); return { b, t: 0 }; });
    this.reset();
  }
  reset() { this.lv = { cannon: 1 }; this.cd = { missile: 1, tesla: .5, lance: 1, nova: 1, fire: 0, burn: 0 }; this.bolts = []; this.fires = []; this.rings = []; this.spin = 0; for (const s of this.saws) s.visible = false; for (const b of this.beams) b.b.visible = false; }
  l(id) { return this.lv[id] || 0; }
  /** Three cards, leaning towards weapons you already have so builds come together. */
  offer() {
    const pool = CARDS.filter(c => this.l(c.id) < MAX).map(c => ({ c, w: Math.random() * (this.l(c.id) ? 1.5 : c.gun ? 1.35 : 1) })).sort((a, b) => b.w - a.w).slice(0, 3);
    return pool.map(({ c }) => { const n = this.l(c.id) + 1; return { id: c.id, name: c.name, text: c.text(n), tag: n === 1 ? 'New' : n === MAX ? 'Final level' : `Level ${n}` }; });
  }
  take(id) {
    const p = this.g.p; this.lv[id] = this.l(id) + 1;
    if (id === 'plate') { p.maxHull += 30; p.hull = Math.min(p.maxHull, p.hull + 60); p.nano += .7; }
    if (id === 'engine') { p.speed *= 1.09; p.boostCd *= .84; }
    if (id === 'magnet') p.magnet *= 1.5;
  }
  get cannon() { const l = this.l('cannon'), s = this.g.p.surge > 0 ? 1.8 : 1; return { rate: (8 + l * 1.1) * s, dmg: 11 + l * 2.6, fan: l >= 5 ? 5 : l >= 3 ? 3 : 1, pierce: l >= 5 ? 3 : l >= 3 ? 1 : 0 }; }
  near(x, z, r) { return this.g.foes.list.filter(e => !e.dead && !(e.up < -1) && Math.hypot(e.x - x, e.z - z) < r + e.r); }
  blast(x, z, r, d, push = 0) { for (const e of this.near(x, z, r)) { if (push && e.vx !== undefined && e.type !== 'boss') { const dx = e.x - x, dz = e.z - z, l = Math.hypot(dx, dz) || 1; e.vx += dx / l * push; e.vz += dz / l * push; } this.g.foes.damage(e, d, e.x, e.y + 1, e.z, true); } }
  arc(a, b) { const pts = [a]; for (let i = 1; i < 6; i++) { const k = i / 6; pts.push([a[0] + (b[0] - a[0]) * k + rand(-.5, .5), a[1] + (b[1] - a[1]) * k + rand(-.3, .7), a[2] + (b[2] - a[2]) * k + rand(-.5, .5)]); } pts.push(b); this.bolts.push({ pts, t: .16 }); }
  update(dt, on) {
    const g = this.g, p = g.p, fx = g.fx, cd = this.cd; for (const k in cd) cd[k] -= dt;
    let l;
    if (on && (l = this.l('missile')) && cd.missile < 0) cd.missile = g.salvo(2 + l * 2) ? 4.2 - l * .25 : .3;
    if (on && (l = this.l('tesla')) && cd.tesla < 0) {
      let from = [p.x, p.y + 2, p.z]; const seen = new Set(); cd.tesla = .25;
      for (let i = 0; i < 2 + l * 2; i++) { let best = null, bd = i ? 9 : 15 + l; for (const e of g.foes.list) { if (e.dead || seen.has(e) || e.up < -1) continue; const d = Math.hypot(e.x - from[0], e.z - from[2]); if (d < bd) { bd = d; best = e; } } if (!best) break; seen.add(best); const to = [best.x, best.y + (best.type === 'boss' ? 5 : .8), best.z]; this.arc(from, to); g.foes.damage(best, 20 + l * 9, to[0], to[1], to[2], true); from = to; }
      if (seen.size) { cd.tesla = 1.25 - l * .1; g.audio.play('zap'); fx.light(from[0], from[1] + 1, from[2], 0x7fc8ff, 160, 16, 20); }
    }
    if (on && (l = this.l('lance')) && cd.lance < 0) {
      let best = null, bn = 0; for (let i = 0; i < 10; i++) { const L = g.foes.list, e = L[Math.random() * L.length | 0]; if (!e || e.dead || Math.hypot(e.x - p.x, e.z - p.z) > 24) continue; const n = this.near(e.x, e.z, 5).length + (e.type === 'boss' ? 8 : 0); if (n > bn) { bn = n; best = e; } }
      cd.lance = .4; if (best) { cd.lance = 5.2 - l * .6; const x = best.x, z = best.z, r = 5 + l * .5; fx.marker(x, z, r, .5, 0xffb050, 2.5); this.rings.push({ hit: .5, x, z, r, d: 90 + l * 45 }); }
    }
    if (on && (l = this.l('nova')) && cd.nova < 0 && this.near(p.x, p.z, 8).length) { cd.nova = 5 - l * .45; this.ring(p.x, p.z, 7.5 + l * 1.3, 24 + l * 16); }
    if (on && (l = this.l('fire'))) {
      if (cd.fire < 0 && Math.hypot(p.vx, p.vz) > 6) { cd.fire = .13; const c = Math.cos(p.a), s = Math.sin(p.a); this.fires.push({ x: p.x - c * 1.7, z: p.z - s * 1.7, t: 1.6 + l * .5 }); if (this.fires.length > 44) this.fires.shift(); }
    }
    const burn = cd.burn < 0; if (burn) cd.burn = .25;
    this.fires = this.fires.filter(f => (f.t -= dt) > 0);
    if (burn && this.fires.length) for (const e of g.foes.list) if (!e.dead && e.type !== 'wasp' && !(e.up < -1) && this.fires.some(f => Math.hypot(f.x - e.x, f.z - e.z) < 1.5 + e.r)) g.foes.damage(e, 5 + this.l('fire') * 4, e.x, e.y + .5, e.z, true);
    for (const f of this.fires) { const y = heightAt(f.x, f.z), k = clamp(f.t * 1.4, 0, 1); for (const s of [-1, 1]) fx.glow.put(f.x + rand(-.25, .25) + s * .5, y + .45 + rand(.35), f.z + rand(-.25, .25) - s * .5, rand(1, 1.6) * k, 2.2, .6, .08, .55, 0, rand(.4, 1.1), 0); }
    // saws
    const n = this.l('saw') ? this.l('saw') + 1 : 0, R = 3.7 + n * .22; this.spin += dt * 3.6;
    this.saws.forEach((m, i) => {
      m.visible = i < n && g.rover.root.visible; if (!m.visible) return; const a = this.spin + i / n * TAU, x = p.x + Math.cos(a) * R, z = p.z + Math.sin(a) * R, y = heightAt(x, z) + .8; m.position.set(x, y, z); m.rotation.set(.12, m.rotation.y + dt * 30, 0); fx.glow.put(x, y, z, 1.9, 1.4, .7, .2, .5);
      if (on) for (const e of g.foes.list) if (!e.dead && !(e.up < -1) && (e.sawT || 0) < g.time && Math.hypot(e.x - x, e.z - z) < e.r + .85) { e.sawT = g.time + .22; g.foes.damage(e, 22 + n * 5, x, y, z, true); }
    });
    // delayed strikes and expanding rings
    for (const r of this.rings) {
      if (r.hit !== undefined) { r.hit -= dt; if (r.hit <= 0 && r.bomb) { r.dead = true; fx.explosion(r.x, heightAt(r.x, r.z) + .6, r.z, 1.5); g.audio.play('boom', .9, g.pan(r.x, r.z)); if (Math.hypot(p.x - r.x, p.z - r.z) < 4.6) g.hurt(13, r.x, r.z); this.blast(r.x, r.z, r.r, r.d, 12); } else if (r.hit <= 0) { r.dead = true; const y = heightAt(r.x, r.z), q = this.beams.reduce((a, b) => (a.t < b.t ? a : b)); q.t = .42; q.b.visible = true; q.b.position.set(r.x, y, r.z); q.w = r.r * .32; fx.explosion(r.x, y + .6, r.z, 1.7); g.audio.play('lance', 1, g.pan(r.x, r.z)); g.post.shock(q.b.position, 2, g.camera); this.blast(r.x, r.z, r.r, r.d); } }
      else { r.t += dt * 2.6; const q = r.t * r.r; for (let i = 0; i < 44; i++) { const a = i / 44 * TAU, x = r.x + Math.cos(a) * q, z = r.z + Math.sin(a) * q; fx.glow.put(x, heightAt(x, z) + .5, z, 1.3, .7, 2.4, 4, 1.2 - r.t, -Math.sin(a) * r.r * .13, 0, Math.cos(a) * r.r * .13); } if (r.t >= 1) r.dead = true; }
    }
    this.rings = this.rings.filter(r => !r.dead);
    for (const q of this.beams) if (q.t > 0) { q.t -= dt; const k = Math.max(0, q.t / .42); q.b.scale.set(q.w * k + .1, 60, q.w * k + .1); q.b.material.uniforms.k.value = 7 * k; if (q.t <= 0) q.b.visible = false; }
    this.bolts = this.bolts.filter(b => (b.t -= dt) > 0);
    for (const b of this.bolts) for (let i = 1; i < b.pts.length; i++) { const u = b.pts[i - 1], v = b.pts[i]; fx.glow.put((u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2, .42, 2.4, 5, 9, b.t * 7, v[0] - u[0], v[1] - u[1], v[2] - u[2]); }
  }
  ring(x, z, r, d, push = 22) { this.rings.push({ t: 0, x, z, r }); this.blast(x, z, r, d, push); this.g.audio.play('nova'); this.g.fx.dust(x, heightAt(x, z), z, 0, 0, 5, 1.6, .3); this.g.fx.light(x, 4, z, 0x6fc4ff, 300, 7, 30); }
}
