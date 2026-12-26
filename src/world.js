import * as THREE from 'three';
import { noise, fbm, smooth, clamp, lerp, rng, TAU, boxUV, box, cyl, plate, Builder } from './util.js';
import { sandSet, rockSet, armourSet } from './textures.js';

export const RADIUS = 112;
/** The five relic sites that hold power cores. */
export const SITES = [62, 82, 70, 88, 74].map((r, i) => {
  const a = -0.4 + i * TAU / 5 + [0, .15, -.12, .1, -.1][i];
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
});

export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  const d1 = 1 - Math.abs(noise(x * .021 + 3, z * .034 + 8, 2.5)), d2 = noise(x * .045, z * .045, 5.5);
  let h = d1 * d1 * 3.4 + d2 * 1.1 + noise(x * .13, z * .13, 9.5) * .22;
  h = lerp(1.6, h, smooth(12, 30, r));
  for (const s of SITES) h = lerp(1.9, h, smooth(8, 20, Math.hypot(x - s.x, z - s.z)));
  const wall = r + noise(x * .035, z * .035, 14.5) * 15 + noise(x * .11, z * .11, 18.5) * 4;
  if (wall > 114) { const t = smooth(114, 160, wall) * 40; h += t + Math.sin(t * 1.1) * .8; }
  return h;
}
export function normalAt(x, z, out) {
  const e = .7;
  return out.set(heightAt(x - e, z) - heightAt(x + e, z), e * 2, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

export function makeMaterials() {
  const sand = sandSet(), rock = rockSet(), arm = armourSet(7, 5, .35), old = armourSet(23, 6, .8);
  const std = (set, o) => new THREE.MeshStandardMaterial({ ...set, ...o, shadowSide: THREE.FrontSide }); // front faces, so rocks do not leak light where they meet the sand
  const glow = (c, i) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) });
  return {
    ground: std(sand, { vertexColors: true, metalness: 0, roughness: 1 }),
    rock: std(rock, { color: 0xb0673f, metalness: 0, roughness: 1 }),
    hull: std(arm, { color: 0xe9e2d2, metalness: .8, roughness: .85 }),
    accent: std(arm, { color: 0xe8641b, metalness: .7, roughness: .8 }),
    dark: std(arm, { color: 0x3a3d42, metalness: .9, roughness: .8 }),
    rubber: std(sand, { color: 0x1d1b1a, metalness: 0, roughness: .95 }),
    relic: std(old, { color: 0x4a4b52, metalness: 1, roughness: .85 }),
    relicPale: std(old, { color: 0x9c8f7e, metalness: .7, roughness: 1 }),
    enemy: std(old, { color: 0x3c3f4a, metalness: 1, roughness: .62 }),
    enemyTrim: std(old, { color: 0xb08f58, metalness: 1, roughness: .55 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0b1a22, metalness: .9, roughness: .06 }),
    glowCyan: glow(0x39d8ff, 5), glowRed: glow(0xff2a12, 6), glowWarm: glow(0xffc98a, 6), glowAmber: glow(0xff8a1f, 5),
  };
}

/** Sphere pushed into a rock by noise, with matching smooth normals. */
function rockGeo(seed, detail, shape) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, nn = g.attributes.normal;
  const f = v => {
    const n = fbm(v.x * 1.1 + seed, v.y * 1.1, v.z * 1.1 + seed * 2, 4), rid = 1 - Math.abs(noise(v.x * 2 + seed, v.y * 1.4, v.z * 2));
    return shape(v.clone().multiplyScalar(1 + n * .75 + rid * .2 - .1));
  };
  const v = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), e = .03;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    t1.set(v.y, v.z, v.x).cross(v);
    if (t1.lengthSq() < .01) t1.set(1, 0, 0).cross(v);
    t1.normalize(); t2.copy(v).cross(t1);
    const a = f(v), b = f(v.clone().addScaledVector(t1, e).normalize()), c = f(v.clone().addScaledVector(t2, e).normalize());
    b.sub(a).cross(c.sub(a)).normalize();
    if (b.dot(v) < 0) b.negate();
    p.setXYZ(i, a.x, a.y, a.z); nn.setXYZ(i, b.x, b.y, b.z);
  }
  return boxUV(g, .55);
}

function buildGround(scene, M) {
  const g = new THREE.PlaneGeometry(372, 372, 300, 300);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const pale = new THREE.Color(0xe0ab76), deep = new THREE.Color(0xbd7447), dark = new THREE.Color(0x7d4c3a), cliff = new THREE.Color(0x9a5535), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i), ny = g.attributes.normal.getY(i);
    uv.setXY(i, x / 6.5, z / 6.5);
    const m = fbm(x * .02, z * .02, 40, 4);
    c.copy(deep).lerp(pale, clamp(.55 + m * 1.6 + noise(x * .3, z * .3, 44.5) * .1 + (y - 2) * .07, 0, 1));
    c.lerp(dark, smooth(.1, .4, fbm(x * .035 + 9, z * .035, 60, 4)) * .6);
    c.lerp(cliff, smooth(.93, .78, ny));
    c.multiplyScalar(1 + Math.sin(y * 2.2 + m * 5) * .1 * smooth(.95, .8, ny));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // split into chunks that share vertices, so the ground off screen is not drawn
  const N = 300, C = 30, v = new THREE.Vector3();
  for (let cz = 0; cz < N; cz += C) for (let cx = 0; cx < N; cx += C) {
    const idx = [], box = new THREE.Box3();
    for (let j = cz; j < cz + C; j++) for (let i = cx; i < cx + C; i++) {
      const a = j * (N + 1) + i, b = a + N + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
      box.expandByPoint(v.fromBufferAttribute(p, a)); box.expandByPoint(v.fromBufferAttribute(p, b + 1));
    }
    const chunk = new THREE.BufferGeometry();
    for (const n in g.attributes) chunk.setAttribute(n, g.attributes[n]);
    chunk.setIndex(idx);
    chunk.boundingBox = box.expandByScalar(1); chunk.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(chunk, M.ground);
    m.receiveShadow = true;
    scene.add(m);
  }
}

function buildRocks(scene, M, R, colliders) {
  const terrace = (a, k, amt) => { a.y += Math.sin(a.y * k) * amt; return a; };
  const shapes = [
    [1, 8, a => a.set(a.x, a.y * .75, a.z)],
    [5, 8, a => a.set(a.x * 1.2, a.y * .55, a.z * .9)],
    [9, 11, a => terrace(a.set(a.x * .62, a.y * 1.9, a.z * .62), 6, .12)],
    [14, 11, a => terrace(a.set(a.x * (.85 + a.y * .12), a.y * 1.35, a.z * .7), 7, .11)],
  ];
  const lists = shapes.map(() => []), dm = new THREE.Object3D(), tint = new THREE.Color();
  const free = (x, z, r) => Math.hypot(x, z) > 19 + r && SITES.every(s => Math.hypot(x - s.x, z - s.z) > 13 + r) && colliders.every(q => Math.hypot(x - q.x, z - q.z) > q.r + r + 3.6);
  const place = (v, x, z, s, sink) => {
    dm.position.set(x, heightAt(x, z) + s * sink, z);
    dm.rotation.set((R() - .5) * .25, R() * TAU, (R() - .5) * .25);
    dm.scale.set(s, s * (.85 + R() * .3), s);
    dm.updateMatrix();
    lists[v].push({ m: dm.matrix.clone(), t: .75 + R() * .45, s, x, z });
  };
  for (let i = 0, placed = 0; i < 900 && placed < 46; i++) {
    const a = R() * TAU, r = 20 + Math.sqrt(R()) * 88, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const tall = R() < .42, s = tall ? 2.4 + R() * 3.4 : 1.5 + R() * 2.6, v = (tall ? 2 : 0) + (R() * 2 | 0), rad = s * (tall ? .72 : 1);
    if (!free(x, z, rad)) continue;
    placed++;
    place(v, x, z, s, tall ? .9 : .2);
    colliders.push({ x, z, r: rad * .95, h: s * (tall ? 2.4 : .8) });
    for (let k = 0; k < 5; k++) { const b = R() * TAU, d = rad * (1 + R() * .7); place(R() * 2 | 0, x + Math.cos(b) * d, z + Math.sin(b) * d, .18 + R() * .55, .1); }
  }
  for (let i = 0; i < 64; i++) { const a = i / 64 * TAU + R() * .08, r = 124 + R() * 22; place(2 + (R() * 2 | 0), Math.cos(a) * r, Math.sin(a) * r, 5 + R() * 7, .5); }
  for (let i = 0; i < 1100; i++) { const a = R() * TAU, r = 12 + Math.sqrt(R()) * 108; place(R() * 2 | 0, Math.cos(a) * r, Math.sin(a) * r, .05 + R() * R() * .34, .15); }
  shapes.forEach(([seed, detail, fn], i) => {
    const full = rockGeo(seed, detail, fn), low = rockGeo(seed, 2, fn);
    const cells = new Map(); // grouped by area so off-screen rocks are culled
    for (const q of lists[i]) {
      const small = q.s < .7, k = `${Math.floor(q.x / 50)},${Math.floor(q.z / 50)},${small}`;
      if (!cells.has(k)) cells.set(k, { small, list: [] });
      cells.get(k).list.push(q);
    }
    for (const { small, list } of cells.values()) {
      const mesh = new THREE.InstancedMesh(small ? low : full, M.rock, list.length);
      list.forEach((q, j) => { mesh.setMatrixAt(j, q.m); mesh.setColorAt(j, tint.setRGB(q.t, q.t * .97, q.t * .95)); });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  });
}

/** Broken ring of monoliths around each core. Returns the glow material of each ring. */
function buildSites(scene, M, R, colliders) {
  return SITES.map((s, si) => {
    const B = new Builder(.22), gy = 1.9, glow = M.glowRed.clone();
    B.add(M.relicPale, cyl(5.6, 6.2, .5, 10), [0, gy + .05, 0]).add(M.relic, cyl(4.2, 4.5, .3, 10), [0, gy + .38, 0]).add(M.relicPale, cyl(1.5, 2, .7, 8), [0, gy + .7, 0]);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; B.add(M.relic, box(.5, .16, 2.4, .03), [Math.cos(a) * 3.3, gy + .55, Math.sin(a) * 3.3], [0, -a + Math.PI / 2, 0]); }
    for (let i = 0; i < 7; i++) {
      if ((i + si) % 7 === 2) continue;
      const a = i / 7 * TAU + si, x = Math.cos(a) * 10.6, z = Math.sin(a) * 10.6, broken = R() < .35, h = broken ? 2 + R() * 1.6 : 6 + R() * 3.5;
      const y = heightAt(s.x + x, s.z + z), rot = [(R() - .5) * .16, -a + Math.PI / 2, (R() - .5) * .2];
      B.add(M.relic, plate([[-.95, 0], [.95, 0], [.62, h * .8], [.1, h], [-.62, h * (broken ? .7 : .92)]], 1.1, .1), [x, y - .4, z], rot);
      B.add(M.relicPale, box(2.6, .9, 1.9, .12), [x, y + .1, z], [0, rot[1], 0]);
      if (!broken) B.add(glow, box(.1, h * .42, 1.2, .01), [x, y + h * .42, z], rot);
      colliders.push({ x: s.x + x, z: s.z + z, r: 1.35, h });
    }
    const grp = B.build();
    grp.position.set(s.x, 0, s.z);
    scene.add(grp);
    return glow;
  });
}

/** Half-buried ribs of something huge. Their shadows stripe the sand. */
function buildRibs(scene, M, R, colliders) {
  const B = new Builder(.2);
  for (const [cx, cz, a, cnt] of [[34, -34, .6, 8], [-30, 22, 2.3, 7], [8, 52, 1.2, 6], [-46, -40, .1, 7]]) {
    for (let i = 0; i < cnt; i++) for (const sd of [-1, 1]) {
      if (R() < .18) continue;
      const t = (i - cnt / 2) * 4.2, big = 5.6 + Math.sin(i / cnt * Math.PI) * 4, cut = R() < .3 ? .55 : 1;
      const ox = cx + Math.cos(a) * t, oz = cz + Math.sin(a) * t, px = -Math.sin(a) * sd, pz = Math.cos(a) * sd;
      const fx = ox + px * big * .72, fz = oz + pz * big * .72, base = heightAt(fx, fz) - .6, pts = [];
      for (let k = 0; k <= 8; k++) { const q = k / 8 * cut * 1.45; pts.push(new THREE.Vector3(ox + px * Math.cos(q) * big * .72, base + Math.sin(q) * big, oz + pz * Math.cos(q) * big * .72)); }
      const curve = new THREE.CatmullRomCurve3(pts), tube = new THREE.TubeGeometry(curve, 16, .5, 6), tp = tube.attributes.position, c = new THREE.Vector3();
      for (let k = 0; k < tp.count; k++) {
        const ring = Math.floor(k / 7) / 16, th = lerp(1.15, .3, ring);
        curve.getPointAt(ring, c);
        tp.setXYZ(k, lerp(c.x, tp.getX(k), th), lerp(c.y, tp.getY(k), th), lerp(c.z, tp.getZ(k), th));
      }
      tube.computeVertexNormals();
      B.add(M.relicPale, tube);
      colliders.push({ x: fx, z: fz, r: .85, h: 4 });
    }
  }
  scene.add(B.build());
}

export function buildWorld(scene, M) {
  const R = rng(4242), colliders = [];
  buildGround(scene, M);
  const siteGlow = buildSites(scene, M, R, colliders);
  buildRibs(scene, M, R, colliders);
  buildRocks(scene, M, R, colliders);
  return { colliders, siteGlow };
}

/** Sun, sky and image-based light. `t` runs from 0 (late afternoon) to 1 (last light). */
export class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.dir = new THREE.Vector3(); this.color = new THREE.Color(); this.fog = new THREE.Color();
    this.sun = new THREE.DirectionalLight(0xffffff, 5);
    this.sun.castShadow = true;
    const s = this.sun.shadow, c = s.camera;
    s.mapSize.set(4096, 4096);
    c.left = c.bottom = -62; c.right = c.top = 62; c.near = 1; c.far = 330;
    s.bias = -.0005; s.normalBias = .05; s.radius = 2.2;
    scene.add(this.sun, this.sun.target);
    this.pmrem = new THREE.PMREMGenerator(renderer); this.env = null; this.envT = -9;
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { d: { value: this.dir }, zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sun: { value: this.color }, gnd: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 v; void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 v; uniform vec3 d,zen,hor,sun,gnd;
        void main(){ vec3 n=normalize(v); float m=max(dot(n,d),0.);
          vec3 c=mix(hor,zen,pow(clamp(n.y,0.,1.),.5));
          c+=sun*(pow(m,6.)*.45+pow(m,90.)*2.5);
          gl_FragColor=vec4(mix(c,gnd,smoothstep(.02,-.12,n.y)),1.); }`,
    });
    this.skyScene = new THREE.Scene();
    this.skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), this.mat));
    this.hi = new THREE.Color(1, .83, .6); this.mid = new THREE.Color(1, .56, .26); this.low = new THREE.Color(1, .33, .13);
  }
  set(t, focus) {
    const el = lerp(.62, .27, t), az = lerp(3.02, 2.62, t);
    this.dir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    this.color.copy(this.hi).lerp(this.mid, smooth(0, .55, t)).lerp(this.low, smooth(.6, 1, t));
    this.sun.color.copy(this.color);
    this.sun.intensity = lerp(6.4, 6.8, t);
    this.fog.setRGB(lerp(.62, .5, t), lerp(.42, .2, t), lerp(.3, .16, t));
    const u = this.mat.uniforms;
    u.zen.value.setRGB(lerp(.2, .1, t), lerp(.36, .15, t), lerp(.62, .4, t));
    u.hor.value.setRGB(lerp(.85, .75, t), lerp(.62, .3, t), lerp(.5, .3, t));
    u.gnd.value.setRGB(lerp(.36, .2, t), lerp(.2, .09, t), lerp(.12, .06, t));
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.dir, 190);
    if (Math.abs(t - this.envT) > .025) {
      this.envT = t;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.skyScene, 0, .1, 100);
      this.scene.environment = this.env.texture;
      if (old) old.dispose();
    }
    this.scene.environmentIntensity = lerp(.62, .95, t);
  }
}
