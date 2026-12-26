import * as THREE from 'three';
import { noise, fbm, smooth, clamp, rng, TAU } from './util.js';

/** Build albedo, normal and roughness/metalness maps from one tiling surface function. */
function pbr(size, fn, normalStrength) {
  const n = size * size, H = new Float32Array(n);
  const col = new Uint8Array(n * 4), rgh = new Uint8Array(n * 4), nor = new Uint8Array(n * 4);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const s = fn(x / size, y / size), c = clamp(s.c, 0, 1) * 255, o = i * 4;
    H[i] = s.h;
    col[o] = col[o + 1] = col[o + 2] = c; col[o + 3] = 255;
    rgh[o] = 255; rgh[o + 1] = clamp(s.r, 0, 1) * 255; rgh[o + 2] = clamp(s.m, 0, 1) * 255; rgh[o + 3] = 255;
  }
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (H[y * size + (x + 1) % size] - H[y * size + (x + size - 1) % size]) * normalStrength;
    const dy = (H[((y + 1) % size) * size + x] - H[((y + size - 1) % size) * size + x]) * normalStrength;
    const l = 1 / Math.hypot(dx, dy, 1), o = i * 4;
    nor[o] = (-dx * l * .5 + .5) * 255; nor[o + 1] = (-dy * l * .5 + .5) * 255; nor[o + 2] = (l * .5 + .5) * 255; nor[o + 3] = 255;
  }
  const tex = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const rough = tex(rgh);
  return { map: tex(col, true), normalMap: tex(nor), roughnessMap: rough, metalnessMap: rough };
}

export const sandSet = () => pbr(512, (u, v) => {
  const warp = fbm(u * 4, v * 4, 1, 3, 4) * 1.5;
  const patch = smooth(-.25, .3, fbm(u * 3, v * 3, 9, 3, 3));
  const rip = Math.pow(Math.sin((v * 13 + u * 2 + warp) * TAU) * .5 + .5, 1.5);
  const grain = noise(u * 128, v * 128, 3.5, 128), peb = smooth(.42, .6, noise(u * 40, v * 40, 5.5, 40)), f = fbm(u * 8, v * 8, 2, 4, 8);
  return { h: rip * 2.6 * patch + grain * .7 + peb * 2.4 + f * 2, c: .8 + rip * .1 * patch + grain * .06 + f * .16 - peb * .22, r: .93 - peb * .15 - rip * .05, m: 0 };
}, .55);

export const rockSet = () => pbr(512, (u, v) => {
  const w = fbm(u * 4, v * 4, 11, 5, 4);
  const str = Math.sin((v * 9 + w * 1.6) * TAU) * .5 + .5;
  const crack = 1 - smooth(0, .055, Math.abs(noise(u * 6, v * 6, 21.4, 6) + w * .2));
  const crack2 = 1 - smooth(0, .05, Math.abs(noise(u * 14, v * 14, 31.4, 14)));
  const f = fbm(u * 16, v * 16, 15, 4, 16);
  return { h: str * 3 + w * 9 + f * 5 - crack * 5 - crack2 * 1.6, c: .74 + w * .34 + f * .3 + str * .08 - crack * .32 - crack2 * .1, r: .86 + f * .2, m: 0 };
}, .6);

/** Painted armour: panel seams, rivets, chipped edges that show bare metal, dust. */
export const armourSet = (seed, depth, wear) => {
  const r = rng(seed), rects = [];
  const split = (x, y, w, h, d) => {
    if (d === 0 || (d < 3 && r() < .22)) { rects.push({ x, y, w, h, t: r() }); return; }
    const k = .3 + r() * .4;
    if (w > h) { split(x, y, w * k, h, d - 1); split(x + w * k, y, w * (1 - k), h, d - 1); }
    else { split(x, y, w, h * k, d - 1); split(x, y + h * k, w, h * (1 - k), d - 1); }
  };
  split(0, 0, 1, 1, depth);
  return pbr(512, (u, v) => {
    const c = rects.find(q => u >= q.x && u < q.x + q.w && v >= q.y && v < q.y + q.h) || rects[0];
    const ex = Math.min(u - c.x, c.x + c.w - u), ey = Math.min(v - c.y, c.y + c.h - v), e = Math.min(ex, ey);
    const seam = 1 - smooth(.002, .005, e), rivet = 1 - smooth(.004, .007, Math.hypot(ex - .018, ey - .018));
    const n = fbm(u * 10, v * 10, seed, 5, 10), fine = noise(u * 90, v * 90, seed + 3.5, 90);
    const chip = smooth(.3 - wear * .18, .36 - wear * .16, n + (1 - smooth(0, .03, e)) * .24 + noise(u * 60, v * 60, 4.5, 60) * .1);
    const dust = smooth(-.1, .5, fbm(u * 5, v * 5, seed + 40, 4, 5));
    return {
      h: -seam * 3.2 + rivet * 2 - chip * .7 + c.t * .2 + fine * .06,
      c: (.78 + c.t * .14 + n * .1) * (1 - seam * .65) - chip * .42 + dust * .05,
      r: .5 + n * .22 + dust * .28 - chip * .16 + fine * .05,
      m: .25 + chip * .75,
    };
  }, 1.1);
};

/** Soft smoke puff: rg holds a normal for fake lighting, alpha holds density. */
export function puffTexture() {
  const S = 128, d = new Uint8Array(S * S * 4), den = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * 2 - 1, v = y / S * 2 - 1, l = Math.hypot(u, v), n = fbm(u * 2.2 + 5, v * 2.2 + 5, 50, 5);
    den[y * S + x] = smooth(1, .15, l + n * .75) * smooth(1, .8, l);
  }
  const at = (a, b) => den[clamp(b, 0, S - 1) * S + clamp(a, 0, S - 1)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * 2 - 1, v = y / S * 2 - 1;
    const nx = u * .6 + (at(x - 3, y) - at(x + 3, y)) * 1.6, ny = v * .6 + (at(x, y - 3) - at(x, y + 3)) * 1.6;
    d.set([clamp(nx * .5 + .5, 0, 1) * 255, clamp(ny * .5 + .5, 0, 1) * 255, 255, den[y * S + x] * 255], (y * S + x) * 4);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
