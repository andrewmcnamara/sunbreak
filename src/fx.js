import * as THREE from 'three';
import { rand, TAU, box } from './util.js';
import { heightAt } from './world.js';
import { puffTexture } from './textures.js';

const MAX = 2400;
const VS = `attribute vec4 iPos,iCol,iVel; varying vec2 vUv; varying vec4 vC; varying float vR;
  void main(){ vUv=uv; vC=iCol; vR=iVel.w; vec4 mv=viewMatrix*vec4(iPos.xyz,1.); vec3 sv=(viewMatrix*vec4(iVel.xyz,0.)).xyz; float l=length(sv.xy); vec2 q=position.xy*iPos.w;
    if(l>.001){ vec2 d=sv.xy/l; q=d*(position.x*(iPos.w+l))+vec2(-d.y,d.x)*position.y*iPos.w; } else { float c=cos(vR),s=sin(vR); q=mat2(c,s,-s,c)*q; }
    mv.xy+=q; gl_Position=projectionMatrix*mv; vec4 near=projectionMatrix*(mv+vec4(0.,0.,LIFT*iPos.w,0.)); gl_Position.z=near.z/near.w*gl_Position.w; }`; // LIFT stops puffs being cut off by the ground

/** Billboard batch. Live particles are simulated; one-frame sprites are added with `draw`. */
class Batch {
  constructor(scene, mat) {
    const g = this.g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    this.at = ['iPos', 'iCol', 'iVel'].map(n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.list = []; this.n = 0;
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 3; scene.add(m);
  }
  put(x, y, z, s, r, g, b, a, vx = 0, vy = 0, vz = 0, rot = 0) {
    if (this.n >= MAX) return;
    const i = this.n++ * 4;
    this.at[0].array.set([x, y, z, s], i); this.at[1].array.set([r, g, b, a], i); this.at[2].array.set([vx, vy, vz, rot], i);
  }
  step(dt) {
    this.n = 0;
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.t += dt;
      if (p.t >= p.life) { L[i] = L[L.length - 1]; L.pop(); continue; }
      const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.bounce) { const h = heightAt(p.x, p.z) + .05; if (p.y < h) { p.y = h; p.vy = Math.abs(p.vy) * .4; p.vx *= .7; p.vz *= .7; } }
      const u = p.t / p.life, a = p.a * Math.min(1, u * 9) * (1 - u) ** p.fall, s = p.s0 + (p.s1 - p.s0) * Math.sqrt(u);
      this.put(p.x, p.y, p.z, s, p.r, p.g, p.b, a, p.vx * p.st, p.vy * p.st, p.vz * p.st, p.rot);
    }
  }
  flush() { this.g.instanceCount = this.n; for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; } }
  add(o) { if (this.list.length < 900) this.list.push(Object.assign({ t: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 0, grav: 0, s0: 1, s1: 1, r: 1, g: 1, b: 1, a: 1, fall: 1, st: 0, rot: 0, spin: 0, bounce: false }, o)); }
}

export class FX {
  constructor(scene, sky, M) {
    this.scene = scene; this.sky = sky; this.shake = 0;
    this.su = { map: { value: puffTexture() }, sun: { value: new THREE.Color() }, amb: { value: new THREE.Color() }, sv: { value: new THREE.Vector3() } };
    this.smoke = new Batch(scene, new THREE.ShaderMaterial({ uniforms: this.su, defines: { LIFT: '.7' }, vertexShader: VS, transparent: true, depthWrite: false,
      fragmentShader: `varying vec2 vUv; varying vec4 vC; varying float vR; uniform sampler2D map; uniform vec3 sun,amb,sv;
        void main(){ vec4 t=texture2D(map,vUv); float a=t.a*vC.a; if(a<.004) discard; vec2 n=t.rg*2.-1.; float c=cos(vR),s=sin(vR); n=mat2(c,s,-s,c)*n;
        float l=clamp(dot(vec3(n,sqrt(max(0.,1.-dot(n,n)))),sv)*.6+.4,0.,1.); gl_FragColor=vec4(vC.rgb*(amb+sun*l*l*1.9),a); }` }));
    this.glow = new Batch(scene, new THREE.ShaderMaterial({ defines: { LIFT: '.25' }, vertexShader: VS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      fragmentShader: 'varying vec2 vUv; varying vec4 vC; varying float vR; void main(){ float l=length(vUv-.5)*2.; float f=pow(max(0.,1.-l),2.); gl_FragColor=vec4(vC.rgb*vC.a*(f+pow(f,6.)*3.),1.); }' }));
    this.lights = Array.from({ length: 6 }, () => { const l = new THREE.PointLight(0xffffff, 0, 26, 1.8); l.userData = { p: 0, d: 8 }; scene.add(l); return l; });
    this.makeTracks(); this.makeScorch(); this.makeMarkers(); this.makeDebris(M);
  }
  light(x, y, z, color, power, decay = 9, range = 26) {
    const l = this.lights.filter(q => q.visible).reduce((a, b) => (a.userData.p < b.userData.p ? a : b));
    if (l.userData.p > power) return;
    l.position.set(x, y, z); l.color.set(color); l.distance = range; l.userData.p = power; l.userData.d = decay;
  }
  // --- tyre tracks: a ring buffer of quads that darken the sand
  makeTracks() {
    const N = this.tn = 1500, g = this.tg = new THREE.BufferGeometry(), idx = [];
    for (let i = 0; i < N; i++) { const a = i * 4; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 12), 3)); g.setAttribute('d', new THREE.BufferAttribute(new Float32Array(N * 12).fill(-999), 3)); g.setIndex(idx);
    this.tu = { time: { value: 0 } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.tu, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      vertexShader: 'attribute vec3 d; varying vec3 v; void main(){ v=d; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 v; uniform float time; void main(){ float age=time-v.z; float a=smoothstep(38.,20.,age)*smoothstep(1.,.75,abs(v.x)); float tr=.55+.45*smoothstep(-.3,.3,sin(v.y*24.+abs(v.x)*5.)); gl_FragColor=vec4(vec3(1.)-vec3(.36,.42,.46)*a*tr,1.); }' }));
    m.frustumCulled = false; m.renderOrder = 1; this.scene.add(m); this.ti = 0;
  }
  /** Extend one wheel's track to (x, z). `w` keeps that wheel's last point. */
  track(w, x, z, time) {
    if (w.tx === undefined || Math.hypot(x - w.tx, z - w.tz) > 3) { w.tx = x; w.tz = z; w.td = 0; w.te = null; return; }
    const dx = x - w.tx, dz = z - w.tz, l = Math.hypot(dx, dz); if (l < .32) return;
    const nx = -dz / l * .2, nz = dx / l * .2, e = [x + nx, z + nz, x - nx, z - nz], s = w.te || [w.tx + nx, w.tz + nz, w.tx - nx, w.tz - nz];
    const i = this.ti++ % this.tn, P = this.tg.attributes.position, D = this.tg.attributes.d, d1 = w.td + l;
    [[s[0], s[1], -1, w.td], [s[2], s[3], 1, w.td], [e[0], e[1], -1, d1], [e[2], e[3], 1, d1]].forEach((q, k) => { P.setXYZ(i * 4 + k, q[0], heightAt(q[0], q[1]) + .035, q[1]); D.setXYZ(i * 4 + k, q[2], q[3], time); });
    P.needsUpdate = D.needsUpdate = true; w.tx = x; w.tz = z; w.td = d1; w.te = e;
  }
  conform(m, x, z, r, lift) {
    const p = m.geometry.attributes.position, o = m.userData.base;
    for (let i = 0; i < p.count; i++) { const px = x + o[i * 2] * r, pz = z + o[i * 2 + 1] * r; p.setXYZ(i, px, heightAt(px, pz) + lift, pz); }
    p.needsUpdate = true;
  }
  decal(geo, mat) { geo.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, mat), p = geo.attributes.position; m.userData.base = Float32Array.from({ length: p.count * 2 }, (_, i) => (i % 2 ? p.getZ(i >> 1) : p.getX(i >> 1))); m.frustumCulled = false; m.visible = false; this.scene.add(m); return m; }
  makeScorch() {
    const mat = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10, uniforms: { heat: { value: 0 }, map: this.su.map }, blending: THREE.NormalBlending,
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 v; uniform float heat; uniform sampler2D map; void main(){ float a=texture2D(map,v).a; a=a*a; gl_FragColor=vec4(vec3(.018,.012,.01)+vec3(3.,.5,.06)*heat*pow(a,4.),a*.82); }' });
    this.sc = Array.from({ length: 22 }, () => { const m = this.decal(new THREE.PlaneGeometry(2, 2, 7, 7), mat()); m.renderOrder = 1; return m; }); this.si = 0;
  }
  scorch(x, z, r) { const m = this.sc[this.si++ % this.sc.length]; m.visible = true; m.material.uniforms.heat.value = 1; this.conform(m, x, z, r, .05); }
  makeMarkers() {
    this.mk = Array.from({ length: 18 }, () => { const m = this.decal(new THREE.RingGeometry(.001, 1, 40, 5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40, uniforms: { k: { value: 0 }, c: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 v; void main(){ v=uv*2.-1.; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 v; uniform float k; uniform vec3 c; void main(){ float l=length(v); float e=smoothstep(.9,.96,l); float f=smoothstep(k,k-.04,l)*.22; float s=step(.5,fract(atan(v.y,v.x)*3.82))*.6+.4; gl_FragColor=vec4(c*(e*s+f),1.); }' })); m.renderOrder = 2; m.userData.t = m.userData.life = 0; return m; });
  }
  // --- wreckage and shell casings: solid pieces that tumble, bounce and cast shadows
  makeDebris(M) {
    const N = 220, m = this.dm = new THREE.InstancedMesh(box(1, .28, .7, .08), M.enemy, N); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.scene.add(m);
    this.bits = []; this.dn = N; this.o3 = new THREE.Object3D(); this.dc = new THREE.Color(); for (let i = 0; i < N; i++) m.setColorAt(i, this.dc.set(0xffffff));
  }
  bit(o) { if (this.bits.length >= this.dn) this.bits.shift(); this.bits.push(Object.assign({ t: 0, rx: rand(TAU), ry: rand(TAU), rz: rand(TAU), wx: rand(-14, 14), wz: rand(-14, 14) }, o)); }
  wreck(x, y, z, k) { for (let i = 0; i < 9 * k; i++) { const a = rand(TAU), v = rand(3, 11) * Math.sqrt(k), s = rand(.2, .62) * Math.sqrt(k); this.bit({ x, y, z, vx: Math.cos(a) * v, vy: rand(5, 14), vz: Math.sin(a) * v, sx: s, sy: s * rand(.5, 1.6), sz: s * rand(.5, 1.3), life: rand(4, 7), hot: i % 3 === 0 ? 1 : 0, c: rand(.7, 2) }); } }
  casing(x, y, z, a) { this.bit({ x, y, z, vx: Math.cos(a) * rand(2, 4), vy: rand(3, 5), vz: Math.sin(a) * rand(2, 4), sx: .2, sy: .24, sz: .1, life: 2.2, hot: 0, c: 0 }); }
  stepBits(dt) {
    const L = this.bits, o = this.o3, m = this.dm;
    for (let i = L.length - 1; i >= 0; i--) {
      const b = L[i]; b.t += dt; if (b.t > b.life) { L.splice(i, 1); continue; }
      b.vy -= 24 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; const g = heightAt(b.x, b.z) + b.sx * .2;
      if (b.y < g) { b.y = g; if (b.vy < -3 && b.sx > .3) this.dust(b.x, g, b.z, 0, 0, 1, .5, .25); b.vy = b.vy < -2 ? -b.vy * .36 : 0; b.vx *= .62; b.vz *= .62; b.wx *= .5; b.wz *= .5; }
      b.rx += b.wx * dt; b.rz += b.wz * dt; if (b.hot && b.t < 1.1) { this.glow.put(b.x, b.y, b.z, b.sx * 2, 5, 1.6, .3, 1 - b.t / 1.1); if (Math.random() < dt * 26) this.smoke.add({ x: b.x, y: b.y, z: b.z, s0: .3, s1: 1.1, r: .12, g: .1, b: .1, a: .4, life: .8, rot: rand(TAU) }); }
    }
    L.forEach((b, i) => { const f = Math.min(1, (b.life - b.t) * 1.5); o.position.set(b.x, b.y, b.z); o.rotation.set(b.rx, b.ry, b.rz); o.scale.set(b.sx * f, b.sy * f, b.sz * f); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, b.c ? this.dc.setRGB(b.c, b.c, b.c) : this.dc.setRGB(7, 4.4, 1.4)); });
    m.count = L.length; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
  }
  /** Ground circle that fills up over `life` seconds, then vanishes. */
  marker(x, z, r, life, color = 0xff2a10, power = 3) { const m = this.mk.find(q => !q.visible); if (!m) return; m.visible = true; m.userData.t = 0; m.userData.life = life; m.material.uniforms.c.value.set(color).multiplyScalar(power); this.conform(m, x, z, r, .08); }

  dust(x, y, z, vx, vz, n = 1, s = 1, a = .3) { for (let i = 0; i < n; i++) this.smoke.add({ x: x + rand(-.3, .3), y: y + .1, z: z + rand(-.3, .3), vx: vx + rand(-1, 1), vy: rand(.4, 1.6), vz: vz + rand(-1, 1), drag: 1.7, grav: -.1, s0: .5 * s, s1: rand(2, 3.8) * s, life: rand(.8, 1.9), r: .62, g: .4, b: .26, a, fall: 1.4, rot: rand(TAU), spin: rand(-.6, .6) }); }
  sparks(x, y, z, n, sp = 12, c = [6, 2.6, .7], dx = 0, dz = 0) { for (let i = 0; i < n; i++) { const a = rand(TAU), v = rand(.2, 1) * sp; this.glow.add({ x, y, z, vx: Math.cos(a) * v + dx, vy: rand(.1, 1) * sp * .7, vz: Math.sin(a) * v + dz, drag: 1.2, grav: 20, s0: .13, s1: .05, r: c[0], g: c[1], b: c[2], life: rand(.25, .75), st: .045, bounce: true }); } }
  explosion(x, y, z, k = 1) {
    // `busy` rises with many blasts at once and thins out the fire, so the rover stays visible
    this.busy = (this.busy || 0) + k; const calm = 1 / (1 + this.busy * .35);
    this.glow.add({ x, y, z, s0: 3 * k, s1: 8 * k, r: 6 * calm, g: 2.4 * calm, b: .7 * calm, life: .16 });
    for (let i = 0; i < 9 * k * calm; i++) { const a = rand(TAU), v = rand(1, 6) * k; this.glow.add({ x, y, z, vx: Math.cos(a) * v, vy: rand(1, 6) * k, vz: Math.sin(a) * v, drag: 3, s0: 1.2 * k, s1: 2.9 * k, r: 3.4, g: 1, b: .2, life: rand(.2, .5), a: .8 }); }
    for (let i = 0; i < 9 * k; i++) { const a = rand(TAU), v = rand(1, 6) * k; this.smoke.add({ x, y, z, vx: Math.cos(a) * v, vy: rand(1, 5) * k, vz: Math.sin(a) * v, drag: 1.9, grav: -.7, s0: 1 * k, s1: rand(3, 5) * k, r: .1, g: .085, b: .08, life: rand(1, 2.4), a: .62, fall: 1.3, rot: rand(TAU), spin: rand(-.7, .7) }); }
    this.sparks(x, y, z, 16 * k | 0, 15 * Math.sqrt(k)); this.dust(x, heightAt(x, z), z, 0, 0, 6 * k | 0, 1.6 * k, .4);
    this.scorch(x, z, 2.1 * k); this.light(x, y + 1.5, z, 0xff8a3a, 420 * k * calm * (k < .7 ? .4 : 1), 7, 34); this.shake = Math.min(1.4, this.shake + (k < .7 ? .05 : .24 * k));
  }
  begin(dt, time) {
    this.busy = (this.busy || 0) * Math.exp(-2.5 * dt); this.tu.time.value = time; this.smoke.step(dt); this.glow.step(dt); this.stepBits(dt);
    for (const l of this.lights) { l.userData.p *= Math.exp(-l.userData.d * dt); if (l.userData.p < .5) l.userData.p = 0; l.intensity = l.userData.p; }
    for (const m of this.sc) m.material.uniforms.heat.value *= Math.exp(-1.4 * dt);
    for (const m of this.mk) if (m.visible) { m.userData.t += dt; m.material.uniforms.k.value = m.userData.t / m.userData.life; if (m.userData.t > m.userData.life) m.visible = false; }
    this.shake = Math.max(0, this.shake - dt * 2.2 * (this.shake + .25));
  }
  clear() { this.smoke.list.length = this.glow.list.length = this.bits.length = 0; for (const m of [...this.sc, ...this.mk]) m.visible = false; this.tg.attributes.d.array.fill(-999); this.tg.attributes.d.needsUpdate = true; }
  end(camera) {
    const s = this.sky; this.su.sun.value.copy(s.color).multiplyScalar(s.sun.intensity * .3); this.su.amb.value.copy(s.fog).multiplyScalar(.7); this.su.sv.value.copy(s.dir).transformDirection(camera.matrixWorldInverse);
    this.smoke.flush(); this.glow.flush();
  }
}
