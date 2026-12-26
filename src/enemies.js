import * as THREE from 'three';
import { rand, TAU, damp, clamp, lerp, angDiff, smooth } from './util.js';
import { heightAt, normalAt, SITES, RADIUS } from './world.js';
import { skitterParts, makeWasp, makeSentinel, makeColossus } from './models.js';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Zv = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion();
const WHITE = new THREE.Color(1, 1, 1), FLASH = new THREE.Color(9, 7, 5), BOMB = new THREE.Color(7, 3, .6);

/** Matrix that lays a +x model from a to b, `len` units long at scale 1. */
function bone(a, b, len, out, thick = 1) {
  X.copy(b).sub(a); const l = X.length() || .001; X.divideScalar(l);
  Zv.copy(X).cross(UP); if (Zv.lengthSq() < 1e-4) Zv.set(0, 0, 1); Zv.normalize(); Y.copy(Zv).cross(X);
  const k = l / len; return out.makeBasis(X.multiplyScalar(k), Y.multiplyScalar(thick), Zv.multiplyScalar(thick)).setPosition(a);
}
/** Two-bone IK that bends the knee upwards. */
function knee(hip, foot, a, b, out) {
  v1.copy(foot).sub(hip); const d = clamp(v1.length(), .01, a + b - .01); v1.normalize();
  const p = clamp((a * a - b * b + d * d) / (2 * d), -a, a), h = Math.sqrt(Math.max(0, a * a - p * p));
  v2.copy(UP).addScaledVector(v1, -v1.y).normalize();
  return out.copy(hip).addScaledVector(v1, p).addScaledVector(v2, h);
}

const CAP = 84, LEGS = 6;
export class Enemies {
  constructor(game) {
    this.g = game; this.list = []; this.M = game.M;
    const S = skitterParts(this.M), im = ([geo, mat], n) => { const m = new THREE.InstancedMesh(geo, mat.isMeshBasicMaterial ? mat : mat.clone(), n); m.castShadow = !mat.isMeshBasicMaterial; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; game.scene.add(m); for (let i = 0; i < n; i++) m.setColorAt(i, WHITE); return m; };
    this.sb = S.body.map(p => im(p, CAP)); this.su = im(S.upper, CAP * LEGS); this.sl = im(S.lower, CAP * LEGS);
    this.wasps = Array.from({ length: 9 }, () => { const w = makeWasp(this.M); w.root.visible = false; game.scene.add(w.root); return w; });
    this.sentinels = SITES.map(() => { const s = makeSentinel(this.M); game.scene.add(s.root); return s; });
    this.bossModel = makeColossus(this.M); this.bossModel.root.visible = false; game.scene.add(this.bossModel.root);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateZ(-Math.PI / 2).translate(.5, 0, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 1.6, .5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.visible = false; this.beam.frustumCulled = false; game.scene.add(this.beam);
  }
  reset() {
    for (const e of this.list) if (e.root) e.root.visible = false;
    this.list.length = 0; this.beam.visible = false; this.bossModel.root.visible = false;
    SITES.forEach((s, i) => {
      const a = Math.atan2(s.z, s.x) + Math.PI + .5, x = s.x + Math.cos(a) * 7.6, z = s.z + Math.sin(a) * 7.6, m = this.sentinels[i];
      m.root.position.set(x, heightAt(x, z), z); m.root.visible = true; m.head.rotation.set(0, 0, -.45);
      this.list.push({ type: 'sentinel', x, z, y: heightAt(x, z), r: 1.5, hp: 260, max: 260, root: m.root, head: m.head, a, cd: 2, burst: 0, awake: 0, flash: 0, solid: true });
    });
  }
  count(t) { let n = 0; for (const e of this.list) if (e.type === t) n++; return n; }
  get threats() { return this.count('skitter') + this.count('wasp'); }

  spawnSkitter(x, z, elite = false, bomb = false) {
    if (this.count('skitter') >= CAP) return;
    const e = { type: 'skitter', bomb, x, z, y: heightAt(x, z), r: elite ? 1.5 : 1, s: elite ? 1.5 : rand(.85, 1.05), hp: (elite ? 420 : bomb ? 30 : 34) * this.g.tough, a: rand(TAU), vx: 0, vz: 0, up: -2.2, cd: rand(.4, 1.2), leap: 0, flash: 0, n: new THREE.Vector3(0, 1, 0), feet: [], sp: elite ? 8.5 : rand(8.5, 13), side: rand(-1, 1) };
    for (let i = 0; i < LEGS; i++) { const s = i % 2 ? 1 : -1, f = [.95, 0, -.95][i >> 1]; e.feet.push({ lx: f * 1.35, lz: s * 1.55, hx: f * .5, hz: s * .4, p: new THREE.Vector3(x, e.y - 1, z), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 }); }
    this.list.push(e); this.g.fx.dust(x, e.y, z, 0, 0, 12, 1.7, .5);
  }
  spawnWasp(x, z) {
    const w = this.wasps.find(q => !q.root.visible); if (!w) return;
    w.root.visible = true; this.list.push({ type: 'wasp', x, z, y: heightAt(x, z) + 16, r: 1.15, hp: 62 * this.g.tough, root: w.root, ring: w.ring, a: 0, vx: 0, vz: 0, cd: rand(1.5, 3), burst: 0, orb: Math.random() < .5 ? 1 : -1, ph: rand(TAU), flash: 0 });
  }
  spawnBoss(x, z) {
    const b = this.bossModel; b.root.visible = true;
    const e = { type: 'boss', x, z, y: heightAt(x, z), r: 3.4, hp: 26000, max: 26000, root: b.root, a: Math.atan2(-z, -x), up: -9, cd: 4, mode: 'rise', t: 0, flash: 0, feet: [], ph: 0, spd: 0 };
    b.legs.forEach((l, i) => { const p = new THREE.Vector3(); this.bossHome(e, l, p); e.feet.push({ p, from: p.clone(), to: p.clone(), t: 1, i }); });
    this.list.push(e); this.g.audio.play('roar'); this.g.fx.shake = 1.2;
    for (let i = 0; i < 40; i++) { const a = rand(TAU), r = rand(6); this.g.fx.dust(x + Math.cos(a) * r, heightAt(x, z), z + Math.sin(a) * r, Math.cos(a) * 5, Math.sin(a) * 5, 1, 4, .5); }
    return e;
  }
  bossHome(e, l, out) { const c = Math.cos(e.a), s = Math.sin(e.a), x = l.x * 2.2, z = l.s * 6; out.set(e.x + c * x - s * z, 0, e.z + s * x + c * z); out.y = heightAt(out.x, out.z); return out; }

  damage(e, d, x, y, z, quiet = false) {
    if (e.dead || (e.type === 'boss' && e.mode === 'rise')) return;
    e.hp -= d; e.flash = 1; if (e.type === 'sentinel') e.awake = Math.max(e.awake, .01);
    if (!quiet) { this.g.fx.sparks(x, y, z, 3, 9); this.g.audio.play('hit', 1, this.g.pan(x, z)); this.g.hitMark(); }
    if (e.hp <= 0) this.kill(e);
  }
  kill(e) {
    const g = this.g; e.dead = true; g.kills++; const small = e.type === 'skitter' && e.s < 1.2;
    const y = e.y + (e.type === 'boss' ? 6 : 1), k = { skitter: small ? .5 : 2, wasp: 1, sentinel: 2, boss: 4 }[e.type];
    g.fx.explosion(e.x, y, e.z, k); g.fx.wreck(e.x, y, e.z, k * 1.2); g.ui.hit(true); g.audio.play('boom', Math.min(1.6, .6 + k * .3), g.pan(e.x, e.z)); g.audio.play('kill', 1, g.pan(e.x, e.z)); if (e.bomb) g.arms.rings.push({ hit: .13, x: e.x, z: e.z, r: 5.5, d: 150, bomb: true }); if (!small) g.post.shock(v3.set(e.x, y, e.z), k, g.camera); g.killed(e);
    if (e.root) e.root.visible = false;
    if (Math.random() < .012 || !small && e.type !== 'boss' && e.type !== 'wasp') g.dropRepair(e.x, e.z);
    if (e.type === 'boss') { this.beam.visible = false; g.slow = 2.2; g.cinema(2.8, e.x, 4, e.z, 46); for (let i = 0; i < 9; i++) setTimeout(() => { if (g.state !== 'menu') { const q = rand(TAU), r = rand(6); g.fx.explosion(e.x + Math.cos(q) * r, e.y + rand(1, 7), e.z + Math.sin(q) * r, rand(1, 2.2)); g.audio.play('boom', 1.2); } }, 180 * i); g.bossDead(); }
  }
  update(dt) {
    const g = this.g, P = g.p, ni = { s: 0, l: 0 }; this.leaping = this.list.filter(e => e.leap > 0).length;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].dead) this.list.splice(i, 1);
    for (const e of this.list) { e.flash = Math.max(0, e.flash - dt * 9); this[e.type](e, dt, P, ni); }
    for (const m of [...this.sb, this.su, this.sl]) { m.count = m === this.su || m === this.sl ? ni.l : ni.s; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  move(e, dt, r) {
    for (const o of this.list) if (o !== e && !o.dead && o.type !== 'wasp' && e.type !== 'wasp') { const dx = e.x - o.x, dz = e.z - o.z, d = Math.hypot(dx, dz), m = (r + o.r) * .85; if (d < m && d > .01) { e.x += dx / d * (m - d) * .5; e.z += dz / d * (m - d) * .5; } }
    e.x += e.vx * dt; e.z += e.vz * dt; if (e.type !== 'wasp') this.g.collide(e, r);
  }
  skitter(e, dt, P, ni) {
    const g = this.g, dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz) || 1, want = Math.atan2(dz, dx);
    if (e.up < 0) e.up = Math.min(0, e.up + dt * 3.4);
    else if (e.leap > 0) {
      e.leap -= dt;
      if (e.leap < .42 && !e.hit && d < e.r + 1.7) { e.hit = true; g.hurt((e.s > 1.2 ? 18 : 9) + g.delivered * 2, e.x, e.z); }
      if (e.leap <= 0) { e.cd = rand(.7, 1.5); g.fx.dust(e.x, e.y, e.z, 0, 0, 3, 1); }
    } else {
      e.cd -= dt; e.a += angDiff(e.a, want + e.side * .5 * smooth(5, 16, d)) * Math.min(1, dt * 5);
      const sp = e.sp * (d < 3.4 ? .15 : 1); e.vx = damp(e.vx, Math.cos(e.a) * sp, 5, dt); e.vz = damp(e.vz, Math.sin(e.a) * sp, 5, dt);
      if (d < 7 && e.cd < 0 && g.playing && this.leaping < 8) { this.leaping++; const lx = dx + P.vx * .4, lz = dz + P.vz * .4, ll = Math.hypot(lx, lz) || 1, lv = clamp(ll / .5, 9, 24); e.leap = .62; e.hit = false; e.vx = lx / ll * lv; e.vz = lz / ll * lv; e.a = Math.atan2(lz, lx); }
    }
    if (e.up === 0) this.move(e, dt, e.r);
    const jump = e.leap > 0 ? Math.sin((1 - e.leap / .62) * Math.PI) * 1.7 : 0, sc = e.s;
    e.y = heightAt(e.x, e.z); normalAt(e.x, e.z, v1); e.n.lerp(v1, Math.min(1, dt * 8)).normalize();
    const c = Math.cos(e.a), s = Math.sin(e.a), by = e.y + .78 * sc + e.up + jump + Math.sin(g.time * 9 + e.side * 9) * .05;
    X.set(c, 0, s); Zv.copy(X).cross(e.n).normalize(); X.copy(e.n).cross(Zv); 
    m4.makeBasis(X.multiplyScalar(sc), Y.copy(e.n).multiplyScalar(sc), Zv.multiplyScalar(sc)).setPosition(e.x, by, e.z);
    const col = e.flash > 0 ? FLASH : e.bomb ? BOMB : WHITE; if (e.bomb) g.fx.glow.put(e.x, by + .3, e.z, 2.6 + Math.sin(g.time * 12) * .5, 4, 1.5, .1, .8);
    for (const m of this.sb) { m.setMatrixAt(ni.s, m4); m.setColorAt(ni.s, col); } ni.s++;
    const hip = this.h1 ||= new THREE.Vector3(), kn = this.h2 ||= new THREE.Vector3(), home = this.h3 ||= new THREE.Vector3(), bm = this.h4 ||= new THREE.Matrix4();
    e.feet.forEach((f, i) => {
      const fx = f.lx * sc, fz = f.lz * sc; home.set(e.x + c * fx - s * fz + e.vx * .1, 0, e.z + s * fx + c * fz + e.vz * .1); home.y = heightAt(home.x, home.z) + e.up;
      if (jump > 0 || e.up < 0) { f.p.lerp(home.setY(home.y + jump * .8), Math.min(1, dt * 22)); f.t = 1; }
      else if (f.t < 1) { f.t = Math.min(1, f.t + dt * 9); f.p.lerpVectors(f.from, home, f.t); f.p.y += Math.sin(f.t * Math.PI) * .45 * sc; }
      else if (f.p.distanceTo(home) > (.75 + (i % 3) * .18) * sc) { f.from.copy(f.p); f.t = 0; }
      hip.set(f.hx, .1, f.hz).applyMatrix4(m4); knee(hip, f.p, 1.05 * sc, 1.35 * sc, kn);
      this.su.setMatrixAt(ni.l, bone(hip, kn, 1, bm, sc)); this.su.setColorAt(ni.l, col); this.sl.setMatrixAt(ni.l, bone(kn, f.p, 1, bm, sc)); this.sl.setColorAt(ni.l, col); ni.l++;
    });
  }
  wasp(e, dt, P) {
    const g = this.g, dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz) || 1, k = clamp((d - 14) / 6, -1, 1), nx = dx / d, nz = dz / d;
    e.vx = damp(e.vx, (nx * k * 10 - nz * e.orb * 6), 2, dt); e.vz = damp(e.vz, (nz * k * 10 + nx * e.orb * 6), 2, dt); this.move(e, dt, e.r);
    e.y = damp(e.y, heightAt(e.x, e.z) + 3.1 + Math.sin(g.time * 2.4 + e.ph) * .4, 2.2, dt); e.a += angDiff(e.a, Math.atan2(dz, dx)) * Math.min(1, dt * 5);
    e.cd -= dt; if (e.cd < 0 && d < 26 && g.playing) { if (e.burst <= 0) e.burst = 3; e.burst--; e.cd = e.burst > 0 ? .17 : rand(1.8, 3); const a = Math.atan2(dz + P.vz * d / 34, dx + P.vx * d / 34) + rand(-.05, .05); g.shoot(e.x + nx, e.y - .4, e.z + nz, a, 27, 8, false, { s: .42 }); g.audio.play('plasma', 1, g.pan(e.x, e.z)); }
    e.root.position.set(e.x, e.y, e.z); e.root.rotation.set(0, -e.a, 0); e.root.rotateX(e.orb * .28); e.root.rotateZ(-.12); e.ring.rotation.y += dt * 22; e.root.scale.setScalar(1 + e.flash * .12);
    if (Math.random() < dt * 9) g.fx.dust(e.x, heightAt(e.x, e.z), e.z, 0, 0, 1, .7, .14);
  }
  sentinel(e, dt, P) {
    const g = this.g, dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz) || 1;
    if (!e.awake) { if (d < 33 && g.playing) { e.awake = .01; g.audio.play('charge', .6); } }
    else {
      e.awake = Math.min(1, e.awake + dt * .9); e.head.rotation.z = lerp(-.45, .0, smooth(0, 1, e.awake));
      if (d < 46) { const lock = e.burst > 0 ? .7 : 2.6; e.a += clamp(angDiff(e.a, Math.atan2(dz, dx)), -lock * dt, lock * dt); }
      e.cd -= dt;
      if (e.awake >= 1 && g.playing) {
        const c = Math.cos(e.a), s = Math.sin(e.a), mx = e.x + c * 2.5, mz = e.z + s * 2.5, my = e.y + 2.45;
        if (!e.burst && e.cd < 0 && d < 36) { e.burst = 4; e.cd = .95; g.audio.play('charge', .9); }
        else if (e.burst) {
          if (e.burst === 4) { const q = 1 - e.cd / .95; g.fx.glow.put(mx, my, mz, .6 + q * 1.8, 5 * q, .8 * q, .2, 1); for (let i = 1; i < 26; i++) g.fx.glow.put(mx + c * i * 1.2, lerp(my, heightAt(e.x + c * 30, e.z + s * 30) + 1.2, i / 26), mz + s * i * 1.2, .16, 3, .4, .1, q, c * .8, 0, s * .8); }
          if (e.cd < 0) { e.burst--; e.cd = .16; g.shoot(mx, my, mz, e.a, 44, 17, false, { s: .75 }); g.audio.play('shot', 1, g.pan(e.x, e.z)); g.fx.light(mx, my, mz, 0xff4a20, 160); if (!e.burst) e.cd = rand(1.8, 2.8); }
        }
      }
    }
    e.head.rotation.y = -e.a; e.root.scale.setScalar(1 + e.flash * .04);
  }
  slam(x, z, r, dmg) { const g = this.g; g.fx.explosion(x, heightAt(x, z) + .5, z, r / 3.4); g.audio.play('stomp', 1.2); g.post.shock(v3.set(x, heightAt(x, z), z), r * .4, g.camera); if (Math.hypot(g.p.x - x, g.p.z - z) < r + .8) g.hurt(dmg, x, z); }
  later(e, t, fn) { (e.q ||= []).push({ t, fn }); }
  bossEvents(e, dt) { if (!e.q) return; for (const o of e.q) { o.t -= dt; if (o.t <= 0) o.fn(); } e.q = e.q.filter(o => o.t > 0); }
  setMode(e, m) { e.mode = m; e.t = 0; }
  boss(e, dt, P) {
  const g = this.g, B = this.bossModel, dx = P.x - e.x, dz = P.z - e.z, d = Math.hypot(dx, dz) || 1, want = Math.atan2(dz, dx), rage = e.hp < e.max * .45 ? 1 : 0;
  e.t += dt; this.bossEvents(e, dt); this.beam.visible = false;
  let speed = 0;
  if (e.mode === 'rise') { e.up = Math.min(0, e.up + dt * 3.2); g.fx.shake = Math.max(g.fx.shake, .5); if (Math.random() < dt * 30) g.fx.dust(e.x + rand(-6, 6), e.y, e.z + rand(-6, 6), 0, 0, 2, 3, .4); if (e.up === 0) { this.setMode(e, 'walk'); e.cd = 1.5; g.audio.play('roar'); } }
  else if (e.mode === 'walk') {
    e.a += clamp(angDiff(e.a, want), -.75 * dt, .75 * dt); speed = d > 13 ? 6.2 + rage * 1.6 : d < 8 ? -2 : 1.4; e.cd -= dt;
    if (e.cd < 0 && g.playing) { const o = d < 13 ? ['stomp', 'stomp', 'rain', 'beam'] : ['rain', 'beam', 'beam', 'call']; let n = o[Math.random() * 4 | 0]; if (n === e.lastMode) n = o[Math.random() * 4 | 0]; e.lastMode = n; this.setMode(e, n); e.fired = false; }
  } else if (e.mode === 'stomp') {
    if (!e.fired) { e.fired = true; const tx = P.x + P.vx * .55, tz = P.z + P.vz * .55, n = 1 + rage * 2; for (let i = 0; i < n; i++) { const x = i ? tx + rand(-8, 8) : tx, z = i ? tz + rand(-8, 8) : tz; g.fx.marker(x, z, 5.4, 1 + i * .28); this.later(e, 1 + i * .28, () => this.slam(x, z, 5.4, 32)); } g.audio.play('charge', 1); }
    if (e.t > 1.7) { this.setMode(e, 'walk'); e.cd = rand(1, 2) - rage * .5; }
  } else if (e.mode === 'rain') {
    if (!e.fired) { e.fired = true; const n = 8 + rage * 5; for (let i = 0; i < n; i++) { const a = rand(TAU), r = i < 3 ? rand(2) : rand(3, 15), t = 1.15 + i * .12; this.later(e, i * .1, () => { const x = P.x + P.vx * .7 + Math.cos(a) * r, z = P.z + P.vz * .7 + Math.sin(a) * r; g.fx.marker(x, z, 3, t); g.audio.play('missile'); g.fx.glow.add({ x: e.x, y: e.y + 9, z: e.z, vx: (x - e.x) * .3, vy: 34, vz: (z - e.z) * .3, s0: .5, s1: .4, r: 7, g: 2.4, b: .6, life: .7, st: .06 }); g.fx.dust(e.x, e.y + 8, e.z, 0, 0, 2, 1.6, .4); this.later(e, t - .28, () => g.fx.glow.add({ x: x + 4, y: heightAt(x, z) + 22, z: z + 2, vx: -14, vy: -78, vz: -7, s0: .6, s1: .6, r: 9, g: 3, b: .8, life: .28, st: .05, fall: 0 })); this.later(e, t, () => this.slam(x, z, 3, 17)); }); } }
    if (e.t > 2.4) { this.setMode(e, 'walk'); e.cd = rand(1.4, 2.4) - rage * .7; }
  } else if (e.mode === 'beam') {
    const CH = 1.15; if (e.t < CH) e.a += clamp(angDiff(e.a, want), -1.5 * dt, 1.5 * dt); else e.a += clamp(angDiff(e.a, want), -.52 * dt, .52 * dt) * (1 + rage * .35);
    if (!e.fired) { e.fired = true; g.audio.play('charge', 1.1); }
    const hx = e.x + Math.cos(e.a) * 5.2, hz = e.z + Math.sin(e.a) * 5.2, hy = e.y + 6.4, L = 46; let ex = hx, ez = hz, len = 3;
    outer: for (len = 3; len < L; len += 1) { ex = hx + Math.cos(e.a) * len; ez = hz + Math.sin(e.a) * len; const by = lerp(hy, .9 + heightAt(ex, ez), Math.min(1, len / 13)); for (const c of g.world.colliders) if (Math.hypot(ex - c.x, ez - c.z) < c.r && by < c.h + 2) break outer; }
    const hot = e.t > CH, w = hot ? .42 + Math.sin(g.time * 60) * .07 : .05 * e.t;
    const mid = this.b1 ||= new THREE.Vector3(), end = this.b2 ||= new THREE.Vector3(), st = this.b3 ||= new THREE.Vector3(); st.set(hx, hy, hz); end.set(ex, heightAt(ex, ez) + .8, ez);
    this.beam.visible = true; this.beam.matrixAutoUpdate = false; bone(st, end, 1, this.beam.matrix, w); this.beam.matrixWorldNeedsUpdate = true;
    g.fx.glow.put(hx, hy, hz, hot ? 5 : e.t * 3, 5, .9, .3, 1);
    if (hot) {
      g.fx.glow.put(end.x, end.y, end.z, 6, 6, 1.4, .4, 1); g.fx.sparks(end.x, end.y, end.z, 2, 13); g.fx.light(end.x, end.y + 1, end.z, 0xff4a1a, 260, 14); if (Math.random() < dt * 30) g.fx.dust(end.x, end.y - .5, end.z, 0, 0, 1, 1.6, .5); if (Math.random() < dt * 8) g.fx.scorch(end.x, end.z, 1.3); g.fx.shake = Math.max(g.fx.shake, .3);
      const px = P.x - hx, pz = P.z - hz, al = px * Math.cos(e.a) + pz * Math.sin(e.a), ac = Math.abs(-px * Math.sin(e.a) + pz * Math.cos(e.a)); if (al > 2 && al < len + 1.5 && ac < 1.5) g.hurt(46 * dt, hx, hz, true);
    }
    if (e.t > CH + 2.3) { this.setMode(e, 'walk'); e.cd = rand(1.2, 2.2) - rage * .6; }
  } else if (e.mode === 'call') { if (!e.fired) { e.fired = true; g.audio.play('roar'); g.fx.shake = .7; for (let i = 0; i < 4; i++) g.spawnNear('skitter', 16, 24); if (rage) g.spawnNear('wasp', 20, 26); } if (e.t > 1.4) { this.setMode(e, 'walk'); e.cd = 1.4; } }
  e.spd = damp(e.spd, speed, 2, dt); e.vx = Math.cos(e.a) * e.spd; e.vz = Math.sin(e.a) * e.spd; e.x += e.vx * dt; e.z += e.vz * dt;
  const rr = Math.hypot(e.x, e.z); if (rr > RADIUS - 12) { e.x *= (RADIUS - 12) / rr; e.z *= (RADIUS - 12) / rr; } if (rr < 17) { e.x *= 17 / rr; e.z *= 17 / rr; }
  e.y = damp(e.y, heightAt(e.x, e.z), 3, dt); e.ph += dt;
  const crouch = e.mode === 'stomp' ? Math.sin(clamp(e.t / 1, 0, 1) * Math.PI) * 1.3 : 0, by = e.y + 6.2 + e.up + Math.sin(e.ph * 1.7) * .22 + crouch;
  B.body.position.set(e.x, by, e.z); B.body.rotation.set(Math.sin(e.ph * 1.3) * .03, -e.a, Math.sin(e.ph * .9) * .03 + crouch * .1); B.head.rotation.y = clamp(-angDiff(e.a, want), -.7, .7); B.body.scale.setScalar(1 + e.flash * .012);
  const c = Math.cos(e.a), s = Math.sin(e.a), hip = this.h1 ||= new THREE.Vector3(), kn = this.h2 ||= new THREE.Vector3(), home = this.h3 ||= new THREE.Vector3(), moving = e.feet.filter(f => f.t < 1).length;
  B.legs.forEach((l, i) => {
    const f = e.feet[i]; this.bossHome(e, l, home); home.x += e.vx * .4; home.z += e.vz * .4;
    if (f.t < 1) { f.t = Math.min(1, f.t + dt * 1.9); f.p.lerpVectors(f.from, f.to, smooth(0, 1, f.t)); f.p.y += Math.sin(f.t * Math.PI) * 2.1; if (f.t === 1) { g.audio.play('stomp', .7); g.fx.shake = Math.max(g.fx.shake, .4); g.fx.dust(f.p.x, f.p.y, f.p.z, 0, 0, 7, 2, .4); if (Math.hypot(P.x - f.p.x, P.z - f.p.z) < 2) g.hurt(16, f.p.x, f.p.z); } }
    else if (moving < 2 && f.p.distanceTo(home) > 2.6) { f.from.copy(f.p); f.to.copy(home); f.t = 0; }
    hip.set(e.x + c * l.x - s * l.s * 2.4, by, e.z + s * l.x + c * l.s * 2.4); v3.copy(f.p); v3.y += Math.min(0, e.up); knee(hip, v3, 5, 6.5, kn);
    for (const [o, a, b, n] of [[l.up, hip, kn, 5], [l.lo, kn, v3, 6.5]]) { o.matrixAutoUpdate = false; bone(a, b, n, o.matrix); o.matrixWorldNeedsUpdate = true; }
  });
  }
}
