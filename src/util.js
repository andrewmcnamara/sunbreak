import * as THREE from 'three';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
export const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);

/** Seeded random generator, so the map is the same every time. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = new Uint8Array(512);
{
  const r = rng(90210), a = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = 0; i < 512; i++) P[i] = a[i & 255];
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const grad = (h, x, y, z) => {
  h &= 15;
  const u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
};

/** Perlin noise in about -1..1. x and y wrap every `per` units, so textures tile. */
export function noise(x, y, z = 0, per = 256) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const wrap = i => (((i % per) + per) % per) & 255;
  const x0 = wrap(X), x1 = wrap(X + 1), y0 = wrap(Y), y1 = wrap(Y + 1), z0 = Z & 255, z1 = (Z + 1) & 255;
  x -= X; y -= Y; z -= Z;
  const u = fade(x), v = fade(y), w = fade(z);
  const a = P[x0], b = P[x1];
  const h = (i, zz) => P[P[i & 511] + zz];
  return lerp(
    lerp(lerp(grad(h(a + y0, z0), x, y, z), grad(h(b + y0, z0), x - 1, y, z), u),
      lerp(grad(h(a + y1, z0), x, y - 1, z), grad(h(b + y1, z0), x - 1, y - 1, z), u), v),
    lerp(lerp(grad(h(a + y0, z1), x, y, z - 1), grad(h(b + y0, z1), x - 1, y, z - 1), u),
      lerp(grad(h(a + y1, z1), x, y - 1, z - 1), grad(h(b + y1, z1), x - 1, y - 1, z - 1), u), v), w);
}
export function fbm(x, y, z = 0, oct = 5, per = 256) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f, z + i * 7.3, per * f); a *= 0.5; f *= 2; }
  return s;
}

/** Assign UVs by projecting each triangle on its dominant axis. */
export function boxUV(geo, scale = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  const tri = [a, b, c];
  for (let i = 0; i < p.count; i += 3) {
    tri.forEach((v, k) => v.fromBufferAttribute(p, i + k));
    n.copy(b).sub(a).cross(e.copy(c).sub(a));
    const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    tri.forEach((v, k) => {
      const o = (i + k) * 2;
      if (y >= x && y >= z) { uv[o] = v.x; uv[o + 1] = v.z; }
      else if (x >= z) { uv[o] = v.z; uv[o + 1] = v.y; }
      else { uv[o] = v.x; uv[o + 1] = v.y; }
      uv[o] *= scale; uv[o + 1] *= scale;
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Extrude an outline along z (centred) with a bevel, so edges catch the light. */
export function plate(points, depth, bevel = 0.04) {
  const s = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])));
  const d = Math.max(0.001, depth - bevel * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}
export const box = (w, h, d, b = 0.04) =>
  plate([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], d, Math.min(b, w / 3, h / 3, d / 3));
export const cyl = (r1, r2, h, n = 16) => new THREE.CylinderGeometry(r1, r2, h, n);

/** Collects parts per material and bakes them into one mesh per material. */
export class Builder {
  constructor(uvScale = 0.5) { this.parts = new Map(); this.uvScale = uvScale; }
  add(mat, geo, pos = [0, 0, 0], rot = [0, 0, 0]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1));
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    g = boxUV(g, this.uvScale);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
    return this;
  }
  geometry(mat) { return mergeGeometries(this.parts.get(mat)); }
  build() {
    const grp = new THREE.Group();
    for (const mat of this.parts.keys()) {
      const m = new THREE.Mesh(this.geometry(mat), mat);
      m.castShadow = !mat.isMeshBasicMaterial;
      m.receiveShadow = true;
      grp.add(m);
    }
    return grp;
  }
}
