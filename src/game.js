import * as THREE from 'three';
import { rand, TAU, damp, clamp, lerp, angDiff, smooth } from './util.js';
import { heightAt, normalAt, SITES, RADIUS, buildWorld } from './world.js';
import { makeRover, makeCore, makeBeacon, makeLander } from './models.js';
import { Enemies } from './enemies.js';
import { Arsenal } from './weapons.js';

const HOLD_R = 13, HOLD_T = 34; // ring radius in metres, seconds to unlock a core
const V = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), CAM = new THREE.Vector3(1, 1.12, 1).normalize();

export class Game {
  constructor({ scene, camera, M, fx, sky, audio, post, ui }) {
    Object.assign(this, { scene, camera, M, fx, sky, audio, post, ui });
    this.world = buildWorld(scene, M); this.statics = this.world.colliders.length;
    this.rover = makeRover(M); scene.add(this.rover.root);
    this.lander = makeLander(M); this.lander.root.position.set(0, 1.6, 0); scene.add(this.lander.root); this.world.colliders.push({ x: 0, z: 0, r: 4.1, h: 10 });
    this.cores = SITES.map(() => { const m = makeCore(M), b = makeBeacon(0x39c8ff); scene.add(m, b); return { m, b }; });
    this.home = makeBeacon(0xffa040); this.home.scale.set(5.6, 7, 5.6); scene.add(this.home);
    this.repairs = Array.from({ length: 10 }, () => { const b = makeBeacon(0x5dff9a); b.scale.set(.4, 4, .4); b.visible = false; scene.add(b); return { b, x: 0, z: 0, t: 0 }; });
    this.foes = new Enemies(this); this.arms = new Arsenal(this); this.scrap = []; this.shots = []; this.missiles = [];
    this.input = { x: 0, z: 0, boost: false, manual: false, aim: new THREE.Vector3(10, 0, 0) };
    this.focus = new THREE.Vector3(); this.camPos = new THREE.Vector3(); this.time = 0; this.reset(); this.state = 'menu';
  }
  /** Left/right sound position of a world point. */
  pan(x, z) { return clamp((x - this.p.x - z + this.p.z) / 40, -1, 1); }
  /** Widescreen shot of a world point. You cannot be hurt while it plays. */
  cinema(t, x, y, z, dist) { this.cine = { t, x, y, z, dist }; this.p.inv = Math.max(this.p.inv, t + 1); this.ui.cine(true); }
  get tough() { return 1 + this.clock / 60 * .55 + this.delivered * .34; }
  get need() { return 5 + this.level * 4 + (this.level ** 1.7 | 0); }
  get playing() { return this.state === 'play'; }
  reset() {
    this.p = { x: 8.5, z: 8.5, y: 0, vx: 0, vz: 0, a: .78, ta: .78, spd: 0, speed: 18, hull: 120, maxHull: 120, shield: 60, maxShield: 60, delay: 3, since: 9, boostCd: 1.9, boost: 0, bcd: 0, cd: 0, side: 1, inv: 0, nano: 0, magnet: 7, surge: 0, ramId: 0, r: 1.6, n: new THREE.Vector3(0, 1, 0) };
    this.arms.reset(); this.scrap.length = 0; this.score = 0; this.combo = 0; this.comboT = 0; this.bestCombo = 0; this.xp = 0; this.level = 1; this.pending = 0; this.pull = 0; this.waspT = 22; this.eliteT = 28; this.kills = 0; this.delivered = 0; this.clock = 0; this.sunT = 0; this.phase = 'cores'; this.spawnT = .4; this.slow = 0; this.engine = 0; this.lift = 0; this.hurtFx = 0; this.lowT = 0;
    this.reward = null; this.cine = null; this.ui.cine(false); this.shots.length = this.missiles.length = 0; this.fx.clear(); this.foes.reset();
    this.lander.root.position.y = 1.6; this.rover.root.visible = true; this.rover.wheels.forEach(w => { w.tx = undefined; w.yy = undefined; });
    this.cores.forEach((c, i) => { c.at = 'site'; c.lock = 0; c.m.visible = c.b.visible = true; c.b.position.set(SITES[i].x, heightAt(SITES[i].x, SITES[i].z), SITES[i].z); this.world.siteGlow[i].color.set(0xff2a12).multiplyScalar(6); });
    this.lander.sockets.forEach(m => m.color.setRGB(.02, .03, .04)); this.repairs.forEach(r => { r.b.visible = false; });
    this.focus.set(this.p.x, heightAt(this.p.x, this.p.z), this.p.z);
  }
  start() { const C = this.camera; this.from = { p: C.position.clone(), f: this.focus.clone(), fov: C.fov }; this.fly = this.state === 'menu' ? 1 : 0; this.reset(); this.state = 'play'; this.p.inv = 2; for (let i = 0; i < 9; i++) this.drop(this.p.x + 5 + i * 1.6, this.p.z + 5 + i * 1.6, 1); this.ui.toast('Run them over', 'Your guns fire by themselves. Follow a blue marker to a power core.'); }

  collide(e, r) {
    for (const c of this.world.colliders) { const dx = e.x - c.x, dz = e.z - c.z, m = c.r + r * .8; if (Math.abs(dx) > m || Math.abs(dz) > m) continue; const d = Math.hypot(dx, dz); if (d < m && d > .001) { const nx = dx / d, nz = dz / d; e.x = c.x + nx * m; e.z = c.z + nz * m; const v = e.vx * nx + e.vz * nz; if (v < 0) { e.vx -= nx * v; e.vz -= nz * v; } } }
    const d = Math.hypot(e.x, e.z), lim = RADIUS - 5; if (d > lim) { const nx = e.x / d, nz = e.z / d, v = e.vx * nx + e.vz * nz; e.x = nx * lim; e.z = nz * lim; if (v > 0) { e.vx -= nx * v; e.vz -= nz * v; } }
  }
  shoot(x, y, z, a, sp, dmg, mine, o = {}) { this.shots.push({ x, y, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, a, dmg, mine, life: mine ? .95 : 2.2, s: o.s || .3, pierce: o.pierce || 0, hit: null }); }
  hitMark() { this.ui.hit(); }
  hurt(d, x, z, cont = false) {
    const p = this.p; if (!this.playing || p.inv > 0 || this.god) return;
    p.since = 0; const s = Math.min(p.shield, d); p.shield -= s; p.hull -= d - s; this.hurtFx = Math.min(1, this.hurtFx + (cont ? d * .06 : .3 + d * .012));
    if (!cont) { p.inv = .2; this.fx.shake = Math.min(1.3, this.fx.shake + .3 + d * .012); this.audio.play('hurt'); this.fx.sparks(p.x, p.y + 1.2, p.z, 10, 10, s > 0 ? [1.5, 4, 7] : [6, 2.6, .7]); }
    if (p.hull <= 0) this.die();
  }
  die() {
    const p = this.p; p.hull = 0; this.state = 'dead'; this.slow = 1.2; this.rover.root.visible = false; this.fx.explosion(p.x, p.y + 1, p.z, 2.4); this.audio.play('boom', 1.5); this.post.shock(V.set(p.x, p.y, p.z), 3, this.camera); this.fx.wreck(p.x, p.y + 1, p.z, 3); this.audio.play('lose');
    setTimeout(() => this.ui.end(false, this), 1900);
  }
  dropRepair(x, z) { const r = this.repairs.find(q => !q.b.visible); if (r) { r.b.visible = true; r.x = x; r.z = z; r.t = 22; r.b.position.set(x, heightAt(x, z), z); } }
  spawnNear(type, r0, r1) {
    for (let k = 0; k < 14; k++) { const a = rand(TAU), r = rand(r0, r1), x = this.p.x + Math.cos(a) * r, z = this.p.z + Math.sin(a) * r; if (Math.hypot(x, z) > RADIUS - 8 || Math.hypot(x, z) < 12) continue; if (type !== 'wasp' && this.world.colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + 2)) continue; type === 'wasp' ? this.foes.spawnWasp(x, z) : this.foes.spawnSkitter(x, z, type === 'elite'); return; }
  }
  // --- rewards
  drop(x, z, val) { if (this.scrap.length > 240) { this.scrap[Math.random() * 240 | 0].val += val; return; } const a = rand(TAU), v = rand(2, 6); this.scrap.push({ x, z, y: heightAt(x, z) + 1, vx: Math.cos(a) * v, vz: Math.sin(a) * v, val, go: 0, ph: rand(TAU) }); }
  killed(e) {
    const n = { skitter: e.s > 1.2 ? 14 : 1, wasp: 3, sentinel: 12, boss: 0 }[e.type]; for (let i = 0; i < Math.min(n, 7); i++) this.drop(e.x, e.z, Math.ceil(n / 7));
    this.combo++; this.comboT = 1.6; this.bestCombo = Math.max(this.bestCombo, this.combo); this.score += Math.round({ skitter: e.s > 1.2 ? 150 : 10, wasp: 40, sentinel: 200, boss: 5000 }[e.type] * (1 + Math.min(this.combo, 200) / 20));
    if (this.p.boost > 0) this.p.bcd -= .22;
    const c = this.cores.find(q => q.at === 'site' && q.lock > 0 && Math.hypot(q.m.position.x - e.x, q.m.position.z - e.z) < HOLD_R + 8); if (c) c.lock = Math.min(1, c.lock + .005);
    if (this.combo % 50 === 0) { this.p.surge = 6; this.audio.play('surge'); this.ui.call(`${this.combo} combo. Power surge!`); this.arms.ring(this.p.x, this.p.z, 11, 60); }
  }
  rewards(dt) {
    const p = this.p; this.pull -= dt; if (this.combo && (this.comboT -= dt) <= 0) this.combo = 0; this.chime = Math.max(0, (this.chime || 0) - dt * 5);
    for (let i = this.scrap.length - 1; i >= 0; i--) {
      const q = this.scrap[i], dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz) || 1; if (d < p.magnet || this.pull > 0) q.go = 1;
      if (q.go) { const v = 20 + (q.go += dt * 34); q.vx = dx / d * v; q.vz = dz / d * v; } else { q.vx *= Math.exp(-4 * dt); q.vz *= Math.exp(-4 * dt); }
      q.x += q.vx * dt; q.z += q.vz * dt; const y = heightAt(q.x, q.z) + .55 + Math.sin(this.time * 4 + q.ph) * .12; if (Math.abs(q.x - this.focus.x) < 40 && Math.abs(q.z - this.focus.z) < 40) this.fx.glow.put(q.x, y, q.z, .8 + Math.min(q.val, 4) * .16, .5, 2.4, 4.4, 1);
      if (d < 1.9) { this.scrap.splice(i, 1); this.xp += q.val; this.score += q.val; this.chime = Math.min(14, this.chime + 1); this.audio.play('scrap', this.chime); }
    }
    if (this.playing && !this.cine && this.xp >= this.need) { this.xp -= this.need; this.level++; this.audio.play('level'); this.choose(1, `Level ${this.level}`); }
  }
  /** Offer cards `n` times, then run `done`. */
  choose(n, title, done) {
    this.state = 'upgrade'; this.ui.upgrades(title, n > 1 ? `Choose ${n} upgrades` : 'Choose one', this.arms.offer(), u => { this.arms.take(u.id); this.audio.play('pick'); if (n > 1) { this.choose(n - 1, title, done); return; } this.state = 'play'; this.p.inv = Math.max(this.p.inv, .9); this.arms.ring(this.p.x, this.p.z, 8, 20); done?.(); });
  }
  director(dt) {
    if (this.phase === 'board' || this.cine) return; this.spawnT -= dt; this.waspT -= dt; this.eliteT -= dt;
    const n = this.delivered, boss = this.phase === 'boss', holding = this.cores.some(c => c.at === 'site' && c.inside), want = boss ? 34 : Math.min(82, 24 + this.clock * .22 + n * 8 + (holding ? 14 : 0));
    if (this.spawnT < 0) { // packs: a clump comes up on one side, so there is always a gap to break for
      this.spawnT = boss ? 1.7 : Math.max(.6, 1.7 - this.clock * .004 - n * .08) * (holding ? .75 : 1); if (this.foes.count('skitter') < want) { const a = rand(TAU), r = rand(17, 25), size = boss ? 9 : 6 + n * 2 + Math.min(8, this.clock / 22 | 0); for (let i = 0; i < size; i++) { const x = this.p.x + Math.cos(a) * r + rand(-5, 5), z = this.p.z + Math.sin(a) * r + rand(-5, 5); if (Math.hypot(x, z) < RADIUS - 7 && Math.hypot(x, z) > 7 && !this.world.colliders.some(c => Math.hypot(c.x - x, c.z - z) < c.r + 1)) this.foes.spawnSkitter(x, z, false, this.clock > 18 && Math.random() < .09); } } }
    if (this.waspT < 0) { this.waspT = 15 - n * 1.6; for (let i = 0; i <= n >> 1; i++) this.spawnNear('wasp', 22, 28); }
    if (this.eliteT < 0) { this.eliteT = 24 - n * 2; this.spawnNear('elite', 20, 26); if (n > 2) this.spawnNear('elite', 20, 26); }
    // stragglers far behind come up again near you
    for (const e of this.foes.list) if (e.type === 'skitter' && Math.hypot(e.x - this.p.x, e.z - this.p.z) > 46) { e.dead = true; this.spawnNear(e.s > 1.2 ? 'elite' : 'skitter', 18, 30); break; }
  }
  bossDead() { this.phase = 'board'; this.engine = .4; for (const e of [...this.foes.list]) if (e.type !== 'boss' && e.type !== 'sentinel') this.foes.kill(e); this.ui.toast('The Colossus is down', 'The ship is ready. Drive back and board.'); }
  /** A core is free: wipe the area, pull in all scrap and hand out two upgrades. */
  collect(i) {
    const c = this.cores[i], s = SITES[i], p = this.p; c.at = 'home'; c.inside = false; c.m.visible = c.b.visible = false; this.world.siteGlow[i].color.setRGB(.05, .01, .01); this.lander.sockets[this.delivered].color.setRGB(1, 4.2, 5); this.delivered++;
    this.score += 1000; p.hull = Math.min(p.maxHull, p.hull + 45); p.shield = p.maxShield; p.inv = 1.5; this.pull = 2.5; this.slow = .7; this.audio.play('deliver'); this.audio.play('boom', 1.5); this.fx.shake = 1; this.fx.light(s.x, 5, s.z, 0x4fdcff, 900, 3, 60); this.post.shock(V.set(s.x, 3, s.z), 3, this.camera);
    for (const r of [12, 22, 34]) this.arms.rings.push({ t: 0, x: s.x, z: s.z, r }); this.arms.blast(s.x, s.z, 34, 600, 20); this.reward = { t: .9, n: this.delivered };
  }
  afterCore(n) {
    this.choose(2, `Power core ${n} of 5`, () => {
      if (n === 5) { this.phase = 'boss'; this.engine = .15; const a = rand(TAU), bx = clamp(this.p.x + Math.cos(a) * 30, -75, 75), bz = clamp(this.p.z + Math.sin(a) * 30, -75, 75); this.foes.spawnBoss(bx, bz); this.cinema(3.6, bx, 5, bz, 50); this.ui.title('Colossus'); }
      else this.ui.toast(`${5 - n} ${n === 4 ? 'core' : 'cores'} to go`, 'The swarm is growing.');
    });
  }
  salvo(n) {
    const p = this.p, t = this.foes.list.filter(e => !e.dead && !(e.up < -1) && Math.hypot(e.x - p.x, e.z - p.z) < 30); if (!t.length) return false; t.sort((a, b) => (b.max || b.hp) - (a.max || a.hp));
    for (let i = 0; i < n; i++) { const a = p.a + Math.PI + (i - n / 2) * .4; this.missiles.push({ x: p.x, y: p.y + 1.9, z: p.z, vx: Math.cos(a) * 9, vy: 15 + rand(4), vz: Math.sin(a) * 9, wait: i * .06, t: 0, e: t[i % t.length] }); } return true;
  }
  target() { const p = this.p; let best = null, bd = 27; for (const e of this.foes.list) { if (e.dead || e.up < -1) continue; const d = Math.hypot(e.x - p.x, e.z - p.z) - (e.type === 'boss' ? 6 : e.type === 'wasp' ? 3 : 0); if (d < bd) { bd = d; best = e; } } return best; }
  player(dt) {
    const p = this.p, I = this.input, R = this.rover, len = Math.hypot(I.x, I.z), on = this.playing && !this.cine;
    const mx = on ? I.x / Math.max(1, len) : 0, mz = on ? I.z / Math.max(1, len) : 0, mag = Math.min(1, len) * (on ? 1 : 0), max = p.speed * (p.surge > 0 ? 1.12 : 1); p.surge -= dt;
    p.bcd -= dt; p.cd -= dt; p.inv -= dt; p.boost -= dt; p.since += dt;
    if (on && I.boost && p.bcd <= 0 && mag > .1) { p.boost = .42; p.inv = .42; p.bcd = p.boostCd; p.ramId++; p.a += angDiff(p.a, Math.atan2(mz, mx)) * .85; this.audio.play('boost'); this.fx.shake += .2; this.fx.dust(p.x, p.y, p.z, -mx * 6, -mz * 6, 12, 1.4, .4); }
    let turn = 0;
    if (mag > .05) { const w = Math.atan2(mz, mx), df = angDiff(p.a, w); turn = clamp(df * 7, -5.4, 5.4); p.a += turn * dt; p.spd = damp(p.spd, max * mag * clamp(Math.cos(df) * .9 + .35, .3, 1), 4.6, dt); } else p.spd = damp(p.spd, 0, 2.6, dt);
    const c = Math.cos(p.a), s = Math.sin(p.a), v = p.boost > 0 ? 42 : p.spd, grip = p.boost > 0 ? 14 : 4.6; p.vx = damp(p.vx, c * v, grip, dt); p.vz = damp(p.vz, s * v, grip, dt);
    p.x += p.vx * dt; p.z += p.vz * dt; this.collide(p, p.r);
    for (const e of this.foes.list) if (e.solid) { const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz), m = p.r + e.r; if (d < m && d > .01) { p.x = e.x + dx / d * m; p.z = e.z + dz / d * m; } }
    // speed kills: small machines are crushed, big ones only by boosting
    const pace = Math.hypot(p.vx, p.vz), bo = p.boost > 0; if (on && (bo || pace > 9)) for (const e of this.foes.list) { if (e.dead || e.type === 'boss' || e.type === 'wasp' && !bo || e.up < -1 || Math.hypot(e.x - p.x, e.z - p.z) > e.r + (bo ? 2.6 : 1.5)) continue; const big = e.type === 'sentinel' || e.s > 1.2; if (big && (!bo || e.ram === p.ramId)) continue; e.ram = p.ramId; this.foes.damage(e, big ? 130 : 400, e.x, e.y + .8, e.z); this.fx.shake = Math.min(.7, this.fx.shake + .09); this.audio.play('crush', 1, 0); if (!bo) { p.spd *= .9; p.vx *= .9; p.vz *= .9; } }
    // suspension
    const gy = heightAt(p.x, p.z); p.y = damp(p.y || gy, gy, 14, dt); normalAt(p.x, p.z, N); p.n.lerp(N, 1 - Math.exp(-9 * dt)).normalize();
    Q.setFromUnitVectors(UP, p.n); Q2.setFromAxisAngle(UP, -p.a); R.root.quaternion.copy(Q).multiply(Q2); R.root.position.set(p.x, p.y, p.z);
    const fwd = p.vx * c + p.vz * s, slip = -p.vx * s + p.vz * c, acc = (fwd - (p.lf || 0)) / Math.max(dt, .001); p.lf = fwd; p.pitch = damp(p.pitch || 0, clamp(acc * .004, -.07, .09), 7, dt); p.roll = damp(p.roll || 0, clamp(turn * fwd * .0024 + slip * .012, -.12, .12), 7, dt);
    R.body.rotation.set(p.roll, 0, p.pitch); R.body.position.y = Math.sin(this.time * 31) * .006 + Math.sin(this.time * 13) * Math.abs(fwd) * .0011;
    R.root.updateMatrixWorld(true);
    R.wheels.forEach((w, i) => { V.set(w.x, 0, w.z).applyMatrix4(R.root.matrixWorld); const off = clamp(heightAt(V.x, V.z) - V.y, -.28, .32); w.yy = damp(w.yy ?? off, off, 22, dt); w.steer.position.y = w.y + w.yy; w.steer.rotation.y = damp(w.steer.rotation.y, -clamp(turn * .16, -.5, .5) * Math.sign(w.x), 10, dt); w.spin.rotation.z -= fwd * dt / .5; if (R.root.visible) { this.fx.track(w, V.x, V.z, this.time); if (Math.abs(fwd) + Math.abs(slip) > 3 && Math.random() < dt * (Math.abs(fwd) * .55 + Math.abs(slip) * 3)) this.fx.dust(V.x, V.y, V.z, -p.vx * .12, -p.vz * .12, 1, .75, .24); } });
    if (p.boost > 0) for (const k of [-.36, .36]) { V.set(-2.3, .95, k).applyMatrix4(R.root.matrixWorld); this.fx.glow.put(V.x, V.y, V.z, .8, 3, 5, 9, 1, -c * 2.6, 0, -s * 2.6); this.fx.light(V.x, V.y, V.z, 0x66b0ff, 90, 20); }
    // turret
    const gun = this.arms.cannon, tg = on && !I.manual ? this.target() : null; let shoot = on && I.manual, tw = p.a;
    if (I.manual) tw = Math.atan2(I.aim.z - p.z, I.aim.x - p.x); else if (tg) { const k = Math.hypot(tg.x - p.x, tg.z - p.z) / 78; tw = Math.atan2(tg.z + (tg.vz || 0) * k - p.z, tg.x + (tg.vx || 0) * k - p.x); shoot = Math.abs(angDiff(p.ta, tw)) < .35; }
    p.ta += angDiff(p.ta, tw) * Math.min(1, dt * 18); R.turret.rotation.y = -(p.ta - p.a); p.kick = damp(p.kick || 0, 0, 16, dt); R.guns.position.x = -p.kick * .22;
    if (shoot && p.cd <= 0) {
      p.cd = 1 / gun.rate; p.side *= -1; p.kick = 1; V.set(1.6, .3, p.side * .3).applyMatrix4(R.turret.matrixWorld);
      for (let q = 0; q < gun.fan; q++) this.shoot(V.x, V.y, V.z, p.ta + (q - (gun.fan - 1) / 2) * .1 + rand(-.012, .012), 78, gun.dmg, true, { pierce: gun.pierce });
      this.fx.glow.add({ x: V.x, y: V.y, z: V.z, vx: Math.cos(p.ta), vz: Math.sin(p.ta), s0: 1, s1: 1.7, r: 9, g: 4.6, b: 1.4, life: .055, st: .9 }); this.fx.light(V.x, V.y, V.z, 0xffa050, 130, 24, 18); this.audio.play('shot'); this.fx.casing(p.x, p.y + 2, p.z, p.ta + p.side * 1.7);
    }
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
        const inside = c.inside = this.playing && Math.hypot(p.x - s.x, p.z - s.z) < HOLD_R;
        if (inside) { if (!c.lock) { this.audio.play('charge', 1.2); this.ui.toast('Freeing the core', 'Stay in the ring. Every kill speeds it up.'); } c.lock = Math.min(1, c.lock + dt / HOLD_T); }
        if (c.lock > 0) { const n = 80; for (let k = 0; k < n; k++) { const q = k / n * TAU - Math.PI / 2, on = k / n < c.lock, gx = s.x + Math.cos(q) * HOLD_R, gz = s.z + Math.sin(q) * HOLD_R; this.fx.glow.put(gx, heightAt(gx, gz) + .3, gz, on ? .95 : .5, on ? .6 : .3, on ? 2.6 : .5, on ? 3.6 : .6, 1); } }
        if (inside && c.lock >= 1) this.collect(i);
      }
      c.b.material.uniforms.k.value = .8 + Math.sin(t * 2 + i) * .15;
    });
    const d0 = Math.hypot(p.x, p.z), near = this.phase === 'board'; if (this.reward && this.playing && (this.reward.t -= dt) < 0) { const n = this.reward.n; this.reward = null; this.afterCore(n); } this.home.visible = near; this.home.position.y = 1.4; this.home.material.uniforms.k.value = .5 + Math.sin(t * 3) * .15;
    if (this.playing && this.phase === 'board' && d0 < 7.6) this.launch();
    for (const r of this.repairs) if (r.b.visible) { r.t -= dt; this.fx.glow.put(r.x, r.b.position.y + .7 + Math.sin(t * 3) * .1, r.z, 1.5, .5, 3, 1.2, 1); if (r.t < 0) r.b.visible = false; else if (Math.hypot(p.x - r.x, p.z - r.z) < 3 && this.playing && p.hull < p.maxHull) { r.b.visible = false; p.hull = Math.min(p.maxHull, p.hull + 22); this.audio.play('pick'); } }
    if (this.engine > 0) this.exhaust(this.engine, dt);
  }
  exhaust(k, dt) { const y = this.lander.root.position.y; for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Math.PI / 4, x = Math.cos(a) * 1.1, z = Math.sin(a) * 1.1; this.fx.glow.put(x, y + 1 - k * .8, z, .9 + k * .8, 3 * k, 5 * k, 9 * k, 1, 0, -k * 3.6, 0); } if (Math.random() < dt * 50 * k && y < 26) { const a = rand(TAU); this.fx.dust(Math.cos(a) * 3, 1.7, Math.sin(a) * 3, Math.cos(a) * 13 * k, Math.sin(a) * 13 * k, 2, 1 + k * 1.6, .4 * k); } }
  launch() { this.state = 'launch'; this.lift = 0; this.rover.root.visible = false; this.audio.play('boom', 1.6); this.audio.play('win'); this.ui.hud(false); this.ui.cine(true); setTimeout(() => { this.state = 'win'; this.ui.end(true, this); }, 7600); }
  bot() { // plays the game by itself, used for testing
    const p = this.p, I = this.input, F = this.foes.list.filter(e => !e.dead);
    let tx = 0, tz = 0; if (this.phase === 'cores') { const near = SITES.map((q, k) => k).filter(k => this.cores[k].at === 'site').sort((j, k) => Math.hypot(SITES[j].x - p.x, SITES[j].z - p.z) - Math.hypot(SITES[k].x - p.x, SITES[k].z - p.z)), i = near[0] ?? 0; const a = this.time * 1.1; tx = SITES[i].x + Math.cos(a) * 8.6; tz = SITES[i].z + Math.sin(a) * 8.6; } else if (this.phase === 'boss') { const b = F.find(e => e.type === 'boss'), a = this.time * .5; tx = b.x + Math.cos(a) * 17; tz = b.z + Math.sin(a) * 17; }
    let dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d; const ux = dx, uz = dz; for (const c of this.world.colliders) { if (c.r === 4.1 && this.phase !== 'boss') continue; const ox = c.x - p.x, oz = c.z - p.z, l = Math.hypot(ox, oz), side = ux * oz - uz * ox; if (l < c.r + 6 && ox * ux + oz * uz > 0 && Math.abs(side) < c.r + 2.4) { const k = side > 0 ? 1 : -1; dx += uz * k * 1.5; dz -= ux * k * 1.5; } }
    I.x = dx; I.z = dz; I.boost = Math.random() < .02;
  }
  update(real) {
    if (this.slow > 0) this.slow -= real; const dt = real * (this.slow > 0 ? .3 : 1), live = this.state !== 'upgrade' && this.state !== 'paused';
    if (live) {
      this.time += dt; this.fx.begin(dt, this.time); if (this.autoplay && this.playing) this.bot();
      if (this.playing) { this.clock += dt; this.director(dt); }
      this.player(dt); this.foes.update(this.state === 'launch' || this.state === 'win' || this.state === 'menu' ? 0 : dt); this.projectiles(dt); this.arms.update(dt, this.playing && !this.cine); this.objects(dt); this.rewards(dt);
      if (this.state === 'launch' || this.state === 'win') { this.lift += dt; this.engine = Math.min(1, this.engine + dt * .5); if (this.lift > 1.6) this.lander.root.position.y = 1.6 + (this.lift - 1.6) ** 2.5 * .55; this.fx.shake = Math.max(this.fx.shake, .5 * smooth(9, 2, this.lift)); }
      const goal = this.state === 'menu' ? .5 : this.phase === 'cores' ? Math.min(.8, this.delivered * .14 + this.clock / 600 * .25) : 1; this.sunT = this.state === 'menu' || !this.clock ? (this.state === 'menu' ? goal : 0) : damp(this.sunT, goal, .16, dt);
      if (Math.random() < dt * 5) { const a = rand(TAU), r = rand(8, 40), x = this.focus.x + Math.cos(a) * r, z = this.focus.z + Math.sin(a) * r; this.fx.smoke.add({ x, y: heightAt(x, z) + rand(.3, 1.5), z, vx: 4, vz: 1.4, s0: 3, s1: 10, r: .6, g: .4, b: .27, a: .075, life: 4.5, rot: rand(TAU), spin: .1 }); }
      this.hurtFx = Math.max(0, this.hurtFx - dt * 2.3);
    }
    if (this.cine && live && (this.cine.t -= real) <= 0) { this.cine = null; this.ui.cine(false); }
    // score: combat holds for a few seconds after the last threat
    this.heat = this.foes.threats > 14 || this.cores.some(c => c.at === 'site' && c.lock > 0 && c.lock < 1 && Math.hypot(c.m.position.x - this.p.x, c.m.position.z - this.p.z) < 12) ? 5 : Math.max(0, (this.heat || 0) - real);
    const quiet = this.state === 'dead' || this.state === 'launch' || this.state === 'win', score = quiet ? 4 : this.state === 'menu' ? 0 : this.phase === 'boss' ? 3 : this.phase === 'board' ? 2 : this.heat > 0 ? 2 : 1;
    this.view(real); this.audio.update(Math.hypot(this.p.vx, this.p.vz), this.p.boost > 0 ? 1 : 0, this.playing, score, !live); this.ui.update(this);
  }
  view(dt) {
    const p = this.p, C = this.camera; let dist = this.phase === 'boss' ? 68 : 58, fov = 25;
    if (C.aspect < 1) dist *= 1.25;
    if (this.state === 'menu') { const a = .95 + Math.sin(this.time * .07) * .35; this.focus.set(3.5, 3.4, 3.5); C.position.set(this.focus.x + Math.cos(a) * 23, 6.4, this.focus.z + Math.sin(a) * 23); fov = 34; C.lookAt(this.focus); this.camPos.copy(C.position); }
    else {
      if (this.state === 'launch' || this.state === 'win') V.set(0, Math.min(34, this.lander.root.position.y * .85 + 2), 0); else { const ax = clamp(((this.input.manual ? this.input.aim.x : p.x) - p.x) * .2, -5, 5), az = clamp(((this.input.manual ? this.input.aim.z : p.z) - p.z) * .2, -5, 5); V.set(p.x + p.vx * .22 + ax, heightAt(p.x, p.z) + 1, p.z + p.vz * .22 + az); const b = this.phase === 'boss' && this.foes.list.find(e => e.type === 'boss'); if (b) { V.x += clamp((b.x - p.x) * .35, -9, 9); V.z += clamp((b.z - p.z) * .35, -9, 9); } }
      const q = this.cine; if (q) { V.set(q.x, heightAt(q.x, q.z) + q.y, q.z); dist = q.dist; }
      this.focus.x = damp(this.focus.x, V.x, 4.2, dt); this.focus.y = damp(this.focus.y, V.y, 2.4, dt); this.focus.z = damp(this.focus.z, V.z, 4.2, dt); this.dist = damp(this.dist || dist, dist, 1.4, dt);
      const s = this.fx.shake ** 1.6 * .8, t = performance.now() * .03; C.position.copy(this.focus).addScaledVector(CAM, this.dist);
      if (this.fly > 0) { this.fly = Math.max(0, this.fly - dt / 2.4); const e = smooth(0, 1, this.fly), F = this.from; C.position.lerp(F.p, e); C.position.y += Math.sin(e * Math.PI) * 5; fov = lerp(fov, F.fov, e); C.lookAt(N.copy(this.focus).lerp(F.f, e)); } else C.lookAt(this.focus); C.translateX(Math.sin(t * 1.3) * s); C.translateY(Math.cos(t * 1.7) * s); C.rotateZ(Math.sin(t) * s * .008);
    }
    if (C.fov !== fov) { C.fov = fov; C.updateProjectionMatrix(); } C.updateMatrixWorld();
    V.copy(this.focus); V.y = 2; this.sky.set(this.sunT, V);
  }
}
