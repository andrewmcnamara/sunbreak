import * as THREE from 'three';
import { rand, TAU, damp, clamp, lerp, angDiff, smooth } from './util.js';
import { heightAt, normalAt, SITES, RADIUS, buildWorld } from './world.js';
import { makeRover, makeCore, makeBeacon, makeLander } from './models.js';
import { Enemies } from './enemies.js';

const HOLD_R = 9, HOLD_T = 16; // ring radius in metres, seconds to unlock a core
const V = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), CAM = new THREE.Vector3(1, 1.12, 1).normalize();

export const UPGRADES = [
  { id: 'rate', name: 'Overclocked feeders', text: 'Cannons fire 30% faster.', max: 3, fn: p => { p.rate *= 1.3; } },
  { id: 'dmg', name: 'Tungsten rounds', text: 'Cannon shots do 35% more damage.', max: 3, fn: p => { p.dmg *= 1.35; } },
  { id: 'spread', name: 'Third barrel', text: 'Every volley fires two extra angled shots.', max: 1, fn: p => { p.spread = 1; } },
  { id: 'pierce', name: 'Rail coils', text: 'Shots pass through one more machine.', max: 2, fn: p => { p.pierce++; } },
  { id: 'shield', name: 'Shield capacitor', text: '+45 shield, and it recharges sooner.', max: 2, fn: p => { p.maxShield += 45; p.shield = p.maxShield; p.delay *= .75; } },
  { id: 'hull', name: 'Layered plating', text: '+50 hull and a full repair.', max: 2, fn: p => { p.maxHull += 50; p.hull = p.maxHull; } },
  { id: 'rack', name: 'Extended missile rack', text: '+4 missiles in every salvo.', max: 2, fn: p => { p.rack += 4; } },
  { id: 'boost', name: 'Afterburner', text: 'Boost recharges 40% faster and rams for heavy damage.', max: 1, fn: p => { p.boostCd *= .6; p.ram = 1; } },
  { id: 'nano', name: 'Repair nanites', text: 'Hull slowly repairs itself.', max: 1, fn: p => { p.nano = 1.6; } },
];

export class Game {
  constructor({ scene, camera, M, fx, sky, audio, post, ui }) {
    Object.assign(this, { scene, camera, M, fx, sky, audio, post, ui });
    this.world = buildWorld(scene, M); this.statics = this.world.colliders.length;
    this.rover = makeRover(M); scene.add(this.rover.root);
    this.lander = makeLander(M); this.lander.root.position.set(0, 1.6, 0); scene.add(this.lander.root); this.world.colliders.push({ x: 0, z: 0, r: 4.1, h: 10 });
    this.cores = SITES.map(() => { const m = makeCore(M), b = makeBeacon(0x39c8ff); scene.add(m, b); return { m, b }; });
    this.home = makeBeacon(0xffa040); this.home.scale.set(5.6, 7, 5.6); scene.add(this.home);
    this.repairs = Array.from({ length: 10 }, () => { const b = makeBeacon(0x5dff9a); b.scale.set(.4, 4, .4); b.visible = false; scene.add(b); return { b, x: 0, z: 0, t: 0 }; });
    this.foes = new Enemies(this); this.shots = []; this.missiles = [];
    this.input = { x: 0, z: 0, fire: false, boost: false, missile: false, aim: new THREE.Vector3(10, 0, 0) };
    this.focus = new THREE.Vector3(); this.camPos = new THREE.Vector3(); this.time = 0; this.reset(); this.state = 'menu';
  }
  /** Left/right sound position of a world point. */
  pan(x, z) { return clamp((x - this.p.x - z + this.p.z) / 40, -1, 1); }
  /** Widescreen shot of a world point. You cannot be hurt while it plays. */
  cinema(t, x, y, z, dist) { this.cine = { t, x, y, z, dist }; this.p.inv = Math.max(this.p.inv, t + 1); this.ui.cine(true); }
  get tough() { return 1 + this.delivered * .14; }
  get playing() { return this.state === 'play'; }
  reset() {
    this.p = { x: 8.5, z: 8.5, y: 0, vx: 0, vz: 0, a: .78, ta: .78, spd: 0, hull: 120, maxHull: 120, shield: 80, maxShield: 80, delay: 3.4, since: 9, rate: 8, dmg: 12, spread: 0, pierce: 0, rack: 6, boostCd: 2.6, boost: 0, bcd: 0, mcd: 0, cd: 0, side: 1, inv: 0, nano: 0, ram: 0, r: 1.6, n: new THREE.Vector3(0, 1, 0) };
    this.taken = {}; this.kills = 0; this.delivered = 0; this.carry = -1; this.clock = 0; this.sunT = 0; this.phase = 'cores'; this.spawnT = 7; this.slow = 0; this.queue = []; this.engine = 0; this.lift = 0; this.hurtFx = 0; this.lowT = 0;
    this.cine = null; this.ui.cine(false); this.shots.length = this.missiles.length = 0; this.fx.clear(); this.foes.reset();
    this.lander.root.position.y = 1.6; this.rover.root.visible = true; this.rover.wheels.forEach(w => { w.tx = undefined; w.yy = undefined; });
    this.cores.forEach((c, i) => { c.at = 'site'; c.lock = 0; c.m.visible = c.b.visible = true; c.b.position.set(SITES[i].x, heightAt(SITES[i].x, SITES[i].z), SITES[i].z); this.world.siteGlow[i].color.set(0xff2a12).multiplyScalar(6); });
    this.lander.sockets.forEach(m => m.color.setRGB(.02, .03, .04)); this.repairs.forEach(r => { r.b.visible = false; });
    this.focus.set(this.p.x, heightAt(this.p.x, this.p.z), this.p.z);
  }
  start() { const C = this.camera; this.from = { p: C.position.clone(), f: this.focus.clone(), fov: C.fov }; this.fly = this.state === 'menu' ? 1 : 0; this.reset(); this.state = 'play'; this.p.inv = 2.5; this.ui.toast('Recover the five power cores', 'Follow the blue markers. Bring each core back to the ship.'); }

  collide(e, r) {
    for (const c of this.world.colliders) { const dx = e.x - c.x, dz = e.z - c.z, m = c.r + r * .8; if (Math.abs(dx) > m || Math.abs(dz) > m) continue; const d = Math.hypot(dx, dz); if (d < m && d > .001) { const nx = dx / d, nz = dz / d; e.x = c.x + nx * m; e.z = c.z + nz * m; const v = e.vx * nx + e.vz * nz; if (v < 0) { e.vx -= nx * v; e.vz -= nz * v; } } }
    const d = Math.hypot(e.x, e.z), lim = RADIUS - 5; if (d > lim) { const nx = e.x / d, nz = e.z / d, v = e.vx * nx + e.vz * nz; e.x = nx * lim; e.z = nz * lim; if (v > 0) { e.vx -= nx * v; e.vz -= nz * v; } }
  }
  shoot(x, y, z, a, sp, dmg, mine, o = {}) { this.shots.push({ x, y, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, a, dmg, mine, life: mine ? .95 : 2.2, s: o.s || .3, pierce: o.pierce || 0, hit: null }); }
  hitMark() { this.ui.hit(); }
  hurt(d, x, z, cont = false) {
    const p = this.p; if (!this.playing || p.inv > 0 || this.god) return;
    p.since = 0; const s = Math.min(p.shield, d); p.shield -= s; p.hull -= d - s; this.hurtFx = Math.min(1, this.hurtFx + (cont ? d * .06 : .3 + d * .012));
    if (!cont) { this.fx.shake = Math.min(1.3, this.fx.shake + .3 + d * .012); this.audio.play('hurt'); this.fx.sparks(p.x, p.y + 1.2, p.z, 10, 10, s > 0 ? [1.5, 4, 7] : [6, 2.6, .7]); }
    if (p.hull <= 0) this.die();
  }
  die() {
    const p = this.p; p.hull = 0; this.state = 'dead'; this.slow = 1.2; this.rover.root.visible = false; this.fx.explosion(p.x, p.y + 1, p.z, 2.4); this.audio.play('boom', 1.5); this.post.shock(V.set(p.x, p.y, p.z), 3, this.camera); this.fx.wreck(p.x, p.y + 1, p.z, 3); this.audio.play('lose');
    if (this.carry >= 0) { const c = this.cores[this.carry]; c.m.visible = false; }
    setTimeout(() => this.ui.end(false, this), 1900);
  }
  dropRepair(x, z) { const r = this.repairs.find(q => !q.b.visible); if (r) { r.b.visible = true; r.x = x; r.z = z; r.t = 22; r.b.position.set(x, heightAt(x, z), z); } }
  spawnNear(type, r0, r1) {
    for (let k = 0; k < 14; k++) { const a = rand(TAU), r = rand(r0, r1), x = this.p.x + Math.cos(a) * r, z = this.p.z + Math.sin(a) * r; if (Math.hypot(x, z) > RADIUS - 8 || Math.hypot(x, z) < 12) continue; if (type !== 'wasp' && this.world.colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + 2)) continue; type === 'wasp' ? this.foes.spawnWasp(x, z) : this.foes.spawnSkitter(x, z, type === 'elite'); return; }
  }
  wave(n) { for (let i = 0; i < n; i++) this.queue.push({ t: i * .22, k: Math.random() < .12 * this.delivered ? (Math.random() < .5 ? 'elite' : 'wasp') : 'skitter' }); if (this.delivered) this.queue.push({ t: .8, k: 'wasp' }); }
  director(dt) {
    for (const q of this.queue) { q.t -= dt; if (q.t <= 0) this.spawnNear(q.k, 17, 30); } this.queue = this.queue.filter(q => q.t > 0);
    if (this.phase === 'board') return; this.spawnT -= dt;
    const n = this.delivered, cap = this.phase === 'boss' ? 6 : 6 + n * 2 + (this.carry >= 0 ? 4 : 0);
    if (this.spawnT < 0) { this.spawnT = this.phase === 'boss' ? 10 : 9.5 - n * .7; if (this.foes.threats < cap) this.wave(2 + (n + 1 >> 1)); }
  }
  bossDead() { this.phase = 'board'; this.engine = .4; for (const e of [...this.foes.list]) if (e.type !== 'boss' && e.type !== 'sentinel') this.foes.kill(e); this.queue.length = 0; this.ui.toast('The Colossus is down', 'The ship is ready. Drive back and board.'); }
  deliver() {
    const i = this.carry; this.carry = -1; this.cores[i].at = 'home'; this.cores[i].m.visible = false; this.lander.sockets[this.delivered].color.setRGB(1, 4.2, 5); this.delivered++;
    const p = this.p; p.hull = Math.min(p.maxHull, p.hull + 40); p.shield = p.maxShield; this.audio.play('deliver'); this.fx.light(p.x, 4, p.z, 0x4fdcff, 500, 3, 40);
    const got = this.taken, pool = UPGRADES.filter(u => (got[u.id] || 0) < u.max).sort(() => Math.random() - .5).slice(0, 3);
    this.state = 'upgrade'; this.ui.upgrades(pool, u => { u.fn(p); got[u.id] = (got[u.id] || 0) + 1; this.audio.play('pick'); this.state = 'play'; p.inv = 1;
      if (this.delivered === 5) { this.phase = 'boss'; this.engine = .15; const a = rand(TAU); const bx = Math.cos(a) * 46, bz = Math.sin(a) * 46; this.foes.spawnBoss(bx, bz); this.cinema(3.6, bx, 5, bz, 50); this.ui.title('Colossus'); }
      else this.ui.toast(`${5 - this.delivered} ${this.delivered === 4 ? 'core' : 'cores'} left`, 'The ship repaired some of your hull.'); });
  }
  salvo() {
    const p = this.p, t = this.foes.list.filter(e => !e.dead && Math.hypot(e.x - p.x, e.z - p.z) < 38).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)); if (!t.length) return; p.mcd = 6.5;
    for (let i = 0; i < p.rack; i++) this.missiles.push({ x: p.x, y: p.y + 1.9, z: p.z, vx: Math.cos(p.a + Math.PI + (i - p.rack / 2) * .35) * 9, vy: 15 + rand(4), vz: Math.sin(p.a + Math.PI + (i - p.rack / 2) * .35) * 9, wait: i * .06, t: 0, e: t[i % Math.min(t.length, 5)] });
  }
  player(dt) {
    const p = this.p, I = this.input, R = this.rover, len = Math.hypot(I.x, I.z), on = this.playing && !this.cine;
    const mx = on ? I.x / Math.max(1, len) : 0, mz = on ? I.z / Math.max(1, len) : 0, mag = Math.min(1, len) * (on ? 1 : 0), max = (this.carry >= 0 ? 13 : 15.5);
    p.bcd -= dt; p.mcd -= dt; p.cd -= dt; p.inv -= dt; p.boost -= dt; p.since += dt;
    if (on && I.boost && p.bcd <= 0 && mag > .1) { p.boost = .42; p.inv = .42; p.bcd = p.boostCd; p.a += angDiff(p.a, Math.atan2(mz, mx)) * .85; this.audio.play('boost'); this.fx.shake += .2; this.fx.dust(p.x, p.y, p.z, -mx * 6, -mz * 6, 12, 1.4, .4); }
    let turn = 0;
    if (mag > .05) { const w = Math.atan2(mz, mx), df = angDiff(p.a, w); turn = clamp(df * 5, -3.9, 3.9); p.a += turn * dt; p.spd = damp(p.spd, max * mag * clamp(Math.cos(df) * .9 + .35, .25, 1), 3, dt); } else p.spd = damp(p.spd, 0, 2.6, dt);
    const c = Math.cos(p.a), s = Math.sin(p.a), v = p.boost > 0 ? 36 : p.spd, grip = p.boost > 0 ? 14 : 4.6; p.vx = damp(p.vx, c * v, grip, dt); p.vz = damp(p.vz, s * v, grip, dt);
    p.x += p.vx * dt; p.z += p.vz * dt; this.collide(p, p.r);
    for (const e of this.foes.list) if (e.solid) { const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz), m = p.r + e.r; if (d < m && d > .01) { p.x = e.x + dx / d * m; p.z = e.z + dz / d * m; } }
    if (p.boost > 0 && p.ram) for (const e of this.foes.list) if (!e.dead && e.type !== 'boss' && Math.hypot(e.x - p.x, e.z - p.z) < 3 && e.rammed !== this.time - (this.time % .5)) { e.rammed = this.time - (this.time % .5); this.foes.damage(e, 90, e.x, e.y + 1, e.z); }
    // suspension
    const gy = heightAt(p.x, p.z); p.y = damp(p.y || gy, gy, 14, dt); normalAt(p.x, p.z, N); p.n.lerp(N, 1 - Math.exp(-9 * dt)).normalize();
    Q.setFromUnitVectors(UP, p.n); Q2.setFromAxisAngle(UP, -p.a); R.root.quaternion.copy(Q).multiply(Q2); R.root.position.set(p.x, p.y, p.z);
    const fwd = p.vx * c + p.vz * s, slip = -p.vx * s + p.vz * c, acc = (fwd - (p.lf || 0)) / Math.max(dt, .001); p.lf = fwd; p.pitch = damp(p.pitch || 0, clamp(acc * .004, -.07, .09), 7, dt); p.roll = damp(p.roll || 0, clamp(turn * fwd * .0024 + slip * .012, -.12, .12), 7, dt);
    R.body.rotation.set(p.roll, 0, p.pitch); R.body.position.y = Math.sin(this.time * 31) * .006 + Math.sin(this.time * 13) * Math.abs(fwd) * .0011;
    R.root.updateMatrixWorld(true);
    R.wheels.forEach((w, i) => { V.set(w.x, 0, w.z).applyMatrix4(R.root.matrixWorld); const off = clamp(heightAt(V.x, V.z) - V.y, -.28, .32); w.yy = damp(w.yy ?? off, off, 22, dt); w.steer.position.y = w.y + w.yy; w.steer.rotation.y = damp(w.steer.rotation.y, -clamp(turn * .16, -.5, .5) * Math.sign(w.x), 10, dt); w.spin.rotation.z -= fwd * dt / .5; if (R.root.visible) { this.fx.track(w, V.x, V.z, this.time); if (Math.abs(fwd) + Math.abs(slip) > 3 && Math.random() < dt * (Math.abs(fwd) * .55 + Math.abs(slip) * 3)) this.fx.dust(V.x, V.y, V.z, -p.vx * .12, -p.vz * .12, 1, .75, .24); } });
    if (p.boost > 0) for (const k of [-.36, .36]) { V.set(-2.3, .95, k).applyMatrix4(R.root.matrixWorld); this.fx.glow.put(V.x, V.y, V.z, .8, 3, 5, 9, 1, -c * 2.6, 0, -s * 2.6); this.fx.light(V.x, V.y, V.z, 0x66b0ff, 90, 20); }
    // turret
    if (on) { const w = Math.atan2(I.aim.z - p.z, I.aim.x - p.x); p.ta += angDiff(p.ta, w) * Math.min(1, dt * 17); } R.turret.rotation.y = -(p.ta - p.a); p.kick = damp(p.kick || 0, 0, 16, dt); R.guns.position.x = -p.kick * .22;
    if (on && I.fire && p.cd <= 0) {
      p.cd = 1 / p.rate; p.side *= -1; p.kick = 1; V.set(1.6, .3, p.side * .3).applyMatrix4(R.turret.matrixWorld);
      for (const q of p.spread ? [0, -.13, .13] : [0]) this.shoot(V.x, V.y, V.z, p.ta + q + rand(-.012, .012), 78, q ? p.dmg * .55 : p.dmg, true, { pierce: p.pierce });
      this.fx.glow.add({ x: V.x, y: V.y, z: V.z, vx: Math.cos(p.ta), vz: Math.sin(p.ta), s0: 1, s1: 1.7, r: 9, g: 4.6, b: 1.4, life: .055, st: .9 }); this.fx.light(V.x, V.y, V.z, 0xffa050, 130, 24, 18); this.audio.play('shot'); this.fx.shake = Math.max(this.fx.shake, .1); this.fx.casing(p.x, p.y + 2, p.z, p.ta + p.side * 1.7);
    }
    if (on && I.missile && p.mcd <= 0) this.salvo();
    if (p.since > p.delay) p.shield = Math.min(p.maxShield, p.shield + 24 * dt); p.hull = Math.min(p.maxHull, p.hull + p.nano * dt);
    if (on && p.hull < 30) { this.lowT -= dt; if (this.lowT < 0) { this.lowT = 1.1; this.audio.play('low'); } if (Math.random() < dt * 14) this.fx.smoke.add({ x: p.x, y: p.y + 1.4, z: p.z, vy: 2, s0: .5, s1: 2.6, r: .06, g: .05, b: .05, a: .5, life: 1.4, rot: rand(TAU) }); }
    // is a rock between the camera and the rover?
    let hid = 0; for (let k = 2; k < 14; k += 1.3) { const x = p.x + CAM.x * k, y = p.y + 1 + CAM.y * k, z = p.z + CAM.z * k; for (const o of this.world.colliders) if (Math.hypot(x - o.x, z - o.z) < o.r && y < heightAt(o.x, o.z) + o.h * 1.15) hid = 1; }
    R.ghostMat.opacity = damp(R.ghostMat.opacity, hid * .4, 9, dt); R.ghostMat.visible = R.ghostMat.opacity > .01; R.lamp.intensity = smooth(.45, .85, this.sunT) * 420;
  }
  projectiles(dt) {
    const p = this.p, F = this.foes.list;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const b = this.shots[i]; let gone = (b.life -= dt) <= 0; const n = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vz) * dt / .8));
      for (let k = 0; k < n && !gone; k++) {
        b.x += b.vx * dt / n; b.z += b.vz * dt / n; const g = heightAt(b.x, b.z); b.y = damp(b.y, g + 1.25, b.mine ? 5 : 2.4, dt / n); if (b.y < g + .15) b.y = g + .15;
        if (b.mine) { for (const e of F) if (!e.dead && e !== b.hit && Math.hypot(e.x - b.x, e.z - b.z) < e.r + .35) { const y = e.type === 'boss' ? e.y + rand(4, 7) : e.type === 'wasp' ? e.y : b.y; this.foes.damage(e, b.dmg, b.x, y, b.z); b.hit = e; if (b.pierce-- <= 0) { gone = true; break; } } }
        else if (Math.hypot(p.x - b.x, p.z - b.z) < 1.5 && this.playing) { if (p.inv <= 0) { this.hurt(b.dmg, b.x, b.z); gone = true; } }
        if (!gone) for (const c of this.world.colliders) if (Math.hypot(c.x - b.x, c.z - b.z) < c.r) { gone = true; this.fx.sparks(b.x, b.y, b.z, 4, 8); this.fx.dust(b.x, b.y, b.z, 0, 0, 2, .6, .35); break; }
      }
      if (gone) { this.shots.splice(i, 1); continue; }
      const l = Math.hypot(b.vx, b.vz), dx = b.vx / l, dz = b.vz / l; b.mine ? this.fx.glow.put(b.x, b.y, b.z, .34, 8, 4.4, 1.3, 1, dx * 2.1, 0, dz * 2.1) : (this.fx.glow.put(b.x, b.y, b.z, b.s * 2.4, 7, .9, .5, 1, dx * .9, 0, dz * .9), this.fx.glow.put(b.x, b.y, b.z, b.s, 8, 6, 5, 1));
    }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i]; if ((m.wait -= dt) > 0) { m.x = p.x; m.z = p.z; continue; } if (!m.t) { this.audio.play('missile'); } m.t += dt;
      if (m.e.dead) { const n = F.filter(e => !e.dead).sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z))[0]; if (n) m.e = n; }
      const e = m.e, ty = e.y + (e.type === 'boss' ? 5 : .8), dx = e.x - m.x, dy = ty - m.y, dz = e.z - m.z, d = Math.hypot(dx, dy, dz) || 1, k = clamp((m.t - .22) * 9, 0, 11), sp = 34;
      m.vx = damp(m.vx, dx / d * sp, k, dt); m.vy = damp(m.vy, dy / d * sp, k, dt); m.vz = damp(m.vz, dz / d * sp, k, dt); m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      this.fx.glow.put(m.x, m.y, m.z, .6, 8, 4, 1.2, 1, -m.vx * .03, -m.vy * .03, -m.vz * .03); if (Math.random() < dt * 45) this.fx.smoke.add({ x: m.x, y: m.y, z: m.z, s0: .25, s1: 1.1, r: .5, g: .46, b: .42, a: .34, life: .8, rot: rand(TAU) });
      if (d < e.r + .8 || m.y < heightAt(m.x, m.z) || m.t > 4) { this.missiles.splice(i, 1); this.fx.explosion(m.x, m.y, m.z, .75); this.audio.play('boom', .5); for (const o of [...F]) if (!o.dead && Math.hypot(o.x - m.x, o.z - m.z) < 2.8 + o.r) this.foes.damage(o, 46, o.x, o.y + 1, o.z); }
    }
  }
  objects(dt) {
    const p = this.p, t = this.time;
    this.cores.forEach((c, i) => {
      if (c.at === 'site') { const s = SITES[i]; c.m.position.set(s.x, 3.75 + Math.sin(t * 1.7 + i) * .15, s.z); c.m.rotation.y = t * .8; this.fx.glow.put(s.x, 3.75, s.z, 3.4, .25, 1.1, 1.6, .8);
        // hold the ring until the core unlocks; leaving lets it slip back
        const inside = this.playing && this.carry < 0 && Math.hypot(p.x - s.x, p.z - s.z) < HOLD_R;
        if (inside) {
          if (!c.lock) { this.audio.play('charge', 1.2); this.ui.toast('Unlocking the core', 'Stay inside the ring.'); this.wave(3 + (this.delivered >> 1)); c.next = .33; }
          c.lock = Math.min(1, c.lock + dt / HOLD_T); if (c.lock > c.next) { c.next += .33; this.wave(3 + (this.delivered >> 1)); }
        } else c.lock = Math.max(0, c.lock - dt * .05);
        if (c.lock > 0) { const n = 60; for (let k = 0; k < n; k++) { const q = k / n * TAU - Math.PI / 2, on = k / n < c.lock, gx = s.x + Math.cos(q) * HOLD_R, gz = s.z + Math.sin(q) * HOLD_R; this.fx.glow.put(gx, heightAt(gx, gz) + .3, gz, on ? .9 : .5, on ? .6 : .3, on ? 2.6 : .5, on ? 3.6 : .6, 1); } }
        if (inside && c.lock >= 1) { this.carry = i; c.at = 'rover'; c.b.visible = false; this.world.siteGlow[i].color.setRGB(.05, .01, .01); this.audio.play('pick'); this.fx.light(s.x, 4, s.z, 0x4fdcff, 500, 3, 40); this.wave(4 + this.delivered); this.ui.toast('Core secured', 'It draws the machines. Get it to the ship.'); } }
      else if (c.at === 'rover') { V.set(-1.2, 2.02, 0).applyMatrix4(this.rover.body.matrixWorld); c.m.position.copy(V); c.m.rotation.y = t * 2; this.fx.glow.put(V.x, V.y, V.z, 3, .25, 1.1, 1.6, .8); }
      c.b.material.uniforms.k.value = .8 + Math.sin(t * 2 + i) * .15;
    });
    const d0 = Math.hypot(p.x, p.z), near = this.carry >= 0 || this.phase === 'board'; this.home.visible = near; this.home.position.y = 1.4; this.home.material.uniforms.k.value = .5 + Math.sin(t * 3) * .15;
    if (this.playing && this.carry >= 0 && d0 < 10) this.deliver(); if (this.playing && this.phase === 'board' && d0 < 7.6) this.launch();
    for (const r of this.repairs) if (r.b.visible) { r.t -= dt; this.fx.glow.put(r.x, r.b.position.y + .7 + Math.sin(t * 3) * .1, r.z, 1.5, .5, 3, 1.2, 1); if (r.t < 0) r.b.visible = false; else if (Math.hypot(p.x - r.x, p.z - r.z) < 3 && this.playing && p.hull < p.maxHull) { r.b.visible = false; p.hull = Math.min(p.maxHull, p.hull + 22); this.audio.play('pick'); } }
    if (this.engine > 0) this.exhaust(this.engine, dt);
  }
  exhaust(k, dt) { const y = this.lander.root.position.y; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4, x = Math.cos(a) * 1.1, z = Math.sin(a) * 1.1; this.fx.glow.put(x, y + 1 - k * .8, z, .9 + k * .8, 3 * k, 5 * k, 9 * k, 1, 0, -k * 3.6, 0); } if (Math.random() < dt * 50 * k && y < 26) { const a = rand(TAU); this.fx.dust(Math.cos(a) * 3, 1.7, Math.sin(a) * 3, Math.cos(a) * 13 * k, Math.sin(a) * 13 * k, 2, 1 + k * 1.6, .4 * k); } }
  launch() { this.state = 'launch'; this.lift = 0; this.rover.root.visible = false; this.audio.play('boom', 1.6); this.audio.play('win'); this.ui.hud(false); this.ui.cine(true); setTimeout(() => { this.state = 'win'; this.ui.end(true, this); }, 7600); }
  bot() { // plays the game by itself, used for testing
    const p = this.p, I = this.input, F = this.foes.list.filter(e => !e.dead && (e.type !== 'sentinel' || e.awake)), n = F.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    let tx = 0, tz = 0; if (this.carry < 0 && this.phase === 'cores') { const i = this.cores.findIndex(c => c.at === 'site'); const a = this.time * 1.1; tx = SITES[i].x + Math.cos(a) * 5.5; tz = SITES[i].z + Math.sin(a) * 5.5; } else if (this.phase === 'boss') { const b = F.find(e => e.type === 'boss'), a = this.time * .5; tx = b.x + Math.cos(a) * 17; tz = b.z + Math.sin(a) * 17; }
    let dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; const ux = dx, uz = dz; for (const c of this.world.colliders) { if (c.r === 4.1 && this.phase !== 'boss') continue; const ox = c.x - p.x, oz = c.z - p.z, l = Math.hypot(ox, oz), side = ux * oz - uz * ox; if (l < c.r + 6 && ox * ux + oz * uz > 0 && Math.abs(side) < c.r + 2.4) { const k = side > 0 ? 1 : -1; dx += uz * k * 1.5; dz -= ux * k * 1.5; } }
    I.x = dx; I.z = dz; if (n) { const l = Math.hypot(n.x - p.x, n.z - p.z) / 78; I.aim.set(n.x + (n.vx || 0) * l, 0, n.z + (n.vz || 0) * l); } I.fire = !!n && Math.hypot(n.x - p.x, n.z - p.z) < 32; I.missile = I.fire; I.boost = p.since < .3;
  }
  update(real) {
    if (this.slow > 0) this.slow -= real; const dt = real * (this.slow > 0 ? .3 : 1), live = this.state !== 'upgrade' && this.state !== 'paused';
    if (live) {
      this.time += dt; this.fx.begin(dt, this.time); if (this.autoplay && this.playing) this.bot();
      if (this.playing) { this.clock += dt; this.director(dt); }
      this.player(dt); this.foes.update(this.state === 'launch' || this.state === 'win' || this.state === 'menu' ? 0 : dt); this.projectiles(dt); this.objects(dt);
      if (this.state === 'launch' || this.state === 'win') { this.lift += dt; this.engine = Math.min(1, this.engine + dt * .5); if (this.lift > 1.6) this.lander.root.position.y = 1.6 + (this.lift - 1.6) ** 2.5 * .55; this.fx.shake = Math.max(this.fx.shake, .5 * smooth(9, 2, this.lift)); }
      const goal = this.state === 'menu' ? .5 : this.phase === 'cores' ? Math.min(.8, this.delivered * .14 + this.clock / 600 * .25) : 1; this.sunT = this.state === 'menu' || !this.clock ? (this.state === 'menu' ? goal : 0) : damp(this.sunT, goal, .16, dt);
      if (Math.random() < dt * 5) { const a = rand(TAU), r = rand(8, 40), x = this.focus.x + Math.cos(a) * r, z = this.focus.z + Math.sin(a) * r; this.fx.smoke.add({ x, y: heightAt(x, z) + rand(.3, 1.5), z, vx: 4, vz: 1.4, s0: 3, s1: 10, r: .6, g: .4, b: .27, a: .075, life: 4.5, rot: rand(TAU), spin: .1 }); }
      this.hurtFx = Math.max(0, this.hurtFx - dt * 2.3);
    }
    if (this.cine && live && (this.cine.t -= real) <= 0) { this.cine = null; this.ui.cine(false); }
    // score: combat holds for a few seconds after the last threat
    this.heat = this.foes.threats > 1 || this.carry >= 0 || this.cores.some(c => c.at === 'site' && c.lock > 0 && c.lock < 1 && Math.hypot(c.m.position.x - this.p.x, c.m.position.z - this.p.z) < 12) ? 5 : Math.max(0, (this.heat || 0) - real);
    const quiet = this.state === 'dead' || this.state === 'launch' || this.state === 'win', score = quiet ? 4 : this.state === 'menu' ? 0 : this.phase === 'boss' ? 3 : this.phase === 'board' ? 2 : this.heat > 0 ? 2 : 1;
    this.view(real); this.audio.update(Math.hypot(this.p.vx, this.p.vz), this.p.boost > 0 ? 1 : 0, this.playing, score, !live); this.ui.update(this);
  }
  view(dt) {
    const p = this.p, C = this.camera; let dist = this.phase === 'boss' ? 66 : 55, fov = 25;
    if (C.aspect < 1) dist *= 1.25;
    if (this.state === 'menu') { const a = .95 + Math.sin(this.time * .07) * .35; this.focus.set(3.5, 3.4, 3.5); C.position.set(this.focus.x + Math.cos(a) * 23, 6.4, this.focus.z + Math.sin(a) * 23); fov = 34; C.lookAt(this.focus); this.camPos.copy(C.position); }
    else {
      if (this.state === 'launch' || this.state === 'win') V.set(0, Math.min(34, this.lander.root.position.y * .85 + 2), 0); else { const ax = clamp((this.input.aim.x - p.x) * .2, -5, 5), az = clamp((this.input.aim.z - p.z) * .2, -5, 5); V.set(p.x + p.vx * .22 + ax, heightAt(p.x, p.z) + 1, p.z + p.vz * .22 + az); const b = this.phase === 'boss' && this.foes.list.find(e => e.type === 'boss'); if (b) { V.x += clamp((b.x - p.x) * .35, -9, 9); V.z += clamp((b.z - p.z) * .35, -9, 9); } }
      const q = this.cine; if (q) { V.set(q.x, heightAt(q.x, q.z) + q.y, q.z); dist = q.dist; }
      this.focus.x = damp(this.focus.x, V.x, 4.2, dt); this.focus.y = damp(this.focus.y, V.y, 2.4, dt); this.focus.z = damp(this.focus.z, V.z, 4.2, dt); this.dist = damp(this.dist || dist, dist, 1.4, dt);
      const s = this.fx.shake ** 1.6 * .8, t = performance.now() * .03; C.position.copy(this.focus).addScaledVector(CAM, this.dist);
      if (this.fly > 0) { this.fly = Math.max(0, this.fly - dt / 2.4); const e = smooth(0, 1, this.fly), F = this.from; C.position.lerp(F.p, e); C.position.y += Math.sin(e * Math.PI) * 5; fov = lerp(fov, F.fov, e); C.lookAt(N.copy(this.focus).lerp(F.f, e)); } else C.lookAt(this.focus); C.translateX(Math.sin(t * 1.3) * s); C.translateY(Math.cos(t * 1.7) * s); C.rotateZ(Math.sin(t) * s * .008);
    }
    if (C.fov !== fov) { C.fov = fov; C.updateProjectionMatrix(); } C.updateMatrixWorld();
    V.copy(this.focus); V.y = 2; this.sky.set(this.sunT, V);
  }
}
