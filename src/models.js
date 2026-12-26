import * as THREE from 'three';
import { Builder, box, cyl, plate, TAU } from './util.js';

// Every model faces +x. Outlines are side views: x is length, y is height, z is width.
const Z90 = [0, 0, Math.PI / 2], X90 = [Math.PI / 2, 0, 0];

export function makeRover(M) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const B = new Builder(.42);
  B.add(M.dark, plate([[-1.8, .5], [1.5, .5], [1.9, .72], [1.7, .92], [-1.85, .92]], 1.25, .05));
  B.add(M.hull, plate([[-1.85, .82], [1.62, .82], [2.02, .98], [1.62, 1.24], [-1.7, 1.3], [-2, 1.05]], 1.62, .07));
  B.add(M.hull, plate([[-.55, 1.2], [1.25, 1.2], [.72, 1.62], [-.45, 1.66]], 1.18, .06));
  B.add(M.glass, plate([[.72, 1.3], [1.17, 1.3], [.8, 1.6], [.62, 1.6]], 1.02, .02), [.05, 0, 0]);
  for (const s of [-1, 1]) {
    B.add(M.accent, plate([[-1.75, 1.02], [1.45, 1.02], [1.7, 1.14], [1.4, 1.3], [-1.6, 1.34], [-1.85, 1.2]], .5, .05), [0, 0, s * 1.04]);
    B.add(M.dark, box(.7, .3, .26, .04), [-.1, 1.42, s * .82]);
    B.add(M.dark, box(.5, .22, .22, .04), [.62, 1.4, s * .84]);
    B.add(M.glowWarm, box(.05, .1, .34, .01), [1.72, 1.13, s * .58]);
    B.add(M.glowRed, box(.05, .07, .5, .01), [-1.93, 1.18, s * .5]);
    B.add(M.dark, cyl(.17, .23, .5, 14), [-1.98, .92, s * .36], Z90);
    B.add(M.dark, cyl(.03, .03, 1.5, 6), [-1.05, 1.62, s * .62], Z90);
    for (const x of [-1.7, -1.05, -.45]) B.add(M.dark, cyl(.03, .03, .34, 6), [x, 1.45, s * .62]);
  }
  B.add(M.dark, box(1.1, .12, 1.0, .03), [-1.15, 1.32, 0]);
  B.add(M.accent, box(.12, .16, 1.5, .03), [1.72, .8, 0]);
  B.add(M.dark, cyl(.012, .03, 1.5, 5), [-1.6, 2.05, -.62]);
  body.add(B.build());

  const wb = new Builder(.6);
  wb.add(M.rubber, cyl(.5, .5, .36, 26), [0, 0, 0], X90).add(M.rubber, cyl(.43, .43, .46, 26), [0, 0, 0], X90);
  for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; for (const s of [-1, 1]) wb.add(M.rubber, box(.07, .1, .22, .01), [Math.cos(a + s * .08) * .5, Math.sin(a + s * .08) * .5, s * .1], [0, 0, a + Math.PI / 2]); }
  wb.add(M.dark, cyl(.27, .27, .49, 14), [0, 0, 0], X90).add(M.accent, cyl(.11, .11, .53, 8), [0, 0, 0], X90);
  const wheelSrc = wb.build(), wheels = [];
  for (const x of [1.32, 0, -1.32]) for (const s of [-1, 1]) {
    const steer = new THREE.Group(), spin = wheelSrc.clone();
    steer.add(spin); steer.position.set(x, .5, s * 1.06); root.add(steer);
    wheels.push({ steer, spin, x, z: s * 1.06, y: .5 });
  }

  const turret = new THREE.Group(); turret.position.set(-.05, 1.66, 0); body.add(turret);
  const T = new Builder(.6);
  T.add(M.dark, cyl(.44, .5, .16, 20), [0, .04, 0]);
  T.add(M.hull, plate([[-.6, .1], [.42, .1], [.62, .26], [.4, .5], [-.42, .56], [-.7, .36]], .66, .05));
  for (const s of [-1, 1]) T.add(M.accent, plate([[-.5, .14], [.25, .14], [.36, .28], [.2, .44], [-.45, .46]], .18, .03), [0, 0, s * .42]);
  T.add(M.glowCyan, box(.03, .06, .26, .005), [.55, .34, 0]).add(M.dark, cyl(.09, .11, .16, 10), [-.3, .62, 0]);
  turret.add(T.build());
  const guns = new THREE.Group(); turret.add(guns);
  const G = new Builder(.6);
  for (const s of [-1, 1]) G.add(M.dark, cyl(.055, .07, 1.05, 12), [.95, .3, s * .3], Z90).add(M.dark, cyl(.09, .09, .26, 12), [1.42, .3, s * .3], Z90).add(M.hull, box(.42, .2, .18, .03), [.48, .3, s * .3]);
  guns.add(G.build());
  // seen through rocks when something blocks the view
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x4fdcff, transparent: true, opacity: 0, depthFunc: THREE.GreaterDepth, depthWrite: false });
  // compare as if 2.6 m nearer the camera, so the rover's own parts do not count as cover
  ghostMat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvec4 np = projectionMatrix * (mvPosition + vec4(0., 0., 2.6, 0.)); gl_Position.z = np.z / np.w * gl_Position.w;'); };
  const ghosts = [];
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isMesh) ghosts.push(o); });
  for (const o of ghosts) { const g = new THREE.Mesh(o.geometry, ghostMat); g.renderOrder = 5; o.add(g); }
  const lamp = new THREE.SpotLight(0xffd2a0, 0, 40, .42, .7, 1.6);
  lamp.position.set(1.8, 1.3, 0); lamp.target.position.set(14, -1.2, 0); body.add(lamp, lamp.target);
  return { root, body, wheels, turret, guns, ghostMat, lamp };
}

/** A power cell in its cage. */
export function makeCore(M) {
  const g = new THREE.Group(), B = new Builder(.8);
  const glow = M.glowCyan;
  B.add(glow, new THREE.IcosahedronGeometry(.36, 1)).add(M.relicPale, cyl(.34, .42, .14, 8), [0, -.56, 0]).add(M.relicPale, cyl(.42, .34, .14, 8), [0, .56, 0]);
  for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; B.add(M.dark, box(.07, 1.1, .07, .01), [Math.cos(a) * .4, 0, Math.sin(a) * .4]); }
  g.add(B.build());
  return g;
}

/** Vertical beam of light that marks something from far away. */
export function makeBeacon(color) {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true); geo.translate(0, .5, 0);
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, k: { value: 1 } },
    vertexShader: 'varying float h; varying float f; void main(){ h=position.y; vec3 n=normalize(normalMatrix*normal); f=abs(n.z); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying float h; varying float f; uniform vec3 c; uniform float k; void main(){ gl_FragColor=vec4(c*pow(1.-h,2.2)*pow(f,2.5)*k,1.); }' });
  const m = new THREE.Mesh(geo, mat); m.scale.set(.75, 26, .75); m.frustumCulled = false;
  return m;
}

export function makeLander(M) {
  const g = new THREE.Group(), B = new Builder(.3), sockets = [];
  B.add(M.hull, cyl(1.5, 2.5, 3.4, 12), [0, 5.2, 0]).add(M.accent, cyl(2.52, 2.62, .5, 12), [0, 3.4, 0]).add(M.hull, cyl(2.6, 1.9, 1, 12), [0, 2.7, 0]);
  B.add(M.hull, cyl(.75, 1.48, 1.5, 12), [0, 7.6, 0]).add(M.dark, cyl(.78, .78, .3, 12), [0, 8.4, 0]).add(M.glass, new THREE.SphereGeometry(.74, 20, 12, 0, TAU, 0, Math.PI / 2), [0, 8.5, 0]);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    B.add(M.dark, plate([[0, 0], [2.5, -2.35], [2.8, -2.3], [.5, .55]], .34, .05), [c * 1.9, 3.1, s * 1.9], [0, -a, 0]);
    B.add(M.dark, cyl(.55, .75, .24, 10), [c * 4.5, .75, s * 4.5]);
    B.add(M.accent, plate([[0, 0], [1.5, -.6], [1.5, .4], [0, 2.4]], .16, .04), [c * 1.7, 4.3, s * 1.7], [0, -a, 0]);
    B.add(M.dark, new THREE.CylinderGeometry(.34, .72, 1, 16, 1, true), [c * 1.1, 1.75, s * 1.1]);
    B.add(M.dark, cyl(.44, .5, 2.6, 10), [Math.cos(a + .785) * 2.1, 5, Math.sin(a + .785) * 2.1]);
  }
  B.add(M.dark, plate([[1.7, 2.4], [5, 0], [5.15, .1], [1.8, 2.65]], 1.7, .04), [0, .55, 0], [0, -.785, 0]);
  B.add(M.glowWarm, box(.05, 1.1, 1.1, .01), [1.72, 3.35, 1.72], [0, -.785, 0]);
  const body = B.build(); g.add(body);
  for (let i = 0; i < 5; i++) {
    const a = .785 + (i - 2) * .36, mat = M.glowCyan.clone(); mat.color.setRGB(.02, .03, .04);
    const m = new THREE.Mesh(box(.12, .9, .3, .03), mat); m.position.set(Math.cos(a) * 2.18, 5.1, Math.sin(a) * 2.18); m.rotation.y = -a; g.add(m); sockets.push(mat);
  }
  return { root: g, sockets };
}

export function skitterParts(M) {
  const B = new Builder(.6);
  B.add(M.enemy, plate([[-.95, .02], [.5, -.12], [.95, .08], [.6, .36], [-.3, .5], [-1.05, .28]], .8, .08));
  for (const s of [-1, 1]) B.add(M.enemy, plate([[-.75, .1], [.3, .05], [.55, .2], [-.1, .42], [-.8, .34]], .26, .06), [0, 0, s * .5], [s * .3, 0, 0]).add(M.enemyTrim, plate([[.5, -.1], [1.35, -.2], [1.4, -.12], [.6, .1]], .1, .02), [0, 0, s * .26], [0, -s * .12, 0]);
  B.add(M.enemyTrim, plate([[-.8, .42], [-.1, .5], [-.3, .74], [-1, .62]], .12, .03)).add(M.glowRed, box(.06, .1, .42, .02), [.86, .16, 0]).add(M.glowRed, box(.5, .04, .1, .01), [-.2, .52, .2]).add(M.glowRed, box(.5, .04, .1, .01), [-.2, .52, -.2]);
  const L = new Builder(.8), S = new Builder(.8);
  L.add(M.enemy, plate([[0, -.07], [1, -.05], [1, .06], [.5, .13], [0, .1]], .15, .03));
  S.add(M.enemyTrim, plate([[0, -.07], [1, -.015], [1, .015], [.35, .1], [0, .07]], .1, .02));
  return { body: [M.enemy, M.enemyTrim, M.glowRed].map(m => [B.geometry(m), m]), upper: [L.geometry(M.enemy), M.enemy], lower: [S.geometry(M.enemyTrim), M.enemyTrim] };
}

export function makeWasp(M) {
  const g = new THREE.Group(), B = new Builder(.6), R = new Builder(.6);
  B.add(M.enemy, plate([[-1, 0], [.4, -.25], [1.1, 0], [.4, .3], [-.5, .32]], .5, .07)).add(M.glowRed, new THREE.SphereGeometry(.15, 12, 8), [.92, .0, 0]).add(M.enemyTrim, cyl(.04, .06, .9, 8), [.75, -.25, 0], Z90);
  for (const s of [-1, 1]) B.add(M.enemyTrim, plate([[-.3, 0], [.35, 0], [-.25, 1.35], [-.6, 1.3]], .07, .02), [0, .1, s * .2], [s * 1.25, 0, 0]);
  R.add(M.enemyTrim, new THREE.TorusGeometry(.72, .05, 6, 28), [0, 0, 0], X90).add(M.glowAmber, new THREE.TorusGeometry(.64, .018, 6, 28), [0, 0, 0], X90);
  const ring = R.build(); ring.position.set(-.15, .06, 0); g.add(B.build(), ring);
  return { root: g, ring };
}

export function makeSentinel(M) {
  const g = new THREE.Group(), B = new Builder(.4), H = new Builder(.4);
  for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; B.add(M.relic, plate([[.2, 1.2], [1.6, -.4], [2, -.4], [.4, 1.9]], .34, .06), [0, 0, 0], [0, -a, 0]); }
  B.add(M.relicPale, cyl(.42, .6, 1.5, 10), [0, 1.3, 0]);
  H.add(M.enemy, plate([[-1.1, -.2], [.7, -.35], [1.1, 0], [.6, .5], [-.8, .7]], .95, .1)).add(M.enemyTrim, cyl(.13, .19, 1.7, 12), [1.5, .05, 0], Z90).add(M.glowRed, box(.7, .05, .97, .01), [.0, .25, 0]).add(M.glowRed, cyl(.07, .07, .06, 10), [2.36, .05, 0], Z90);
  for (const s of [-1, 1]) H.add(M.enemyTrim, plate([[-.9, -.3], [.4, -.3], [.1, .9], [-1.2, 1.3]], .14, .04), [0, 0, s * .62]);
  const head = H.build(); head.position.y = 2.4; g.add(B.build(), head);
  return { root: g, head };
}

export function makeColossus(M) {
  const g = new THREE.Group(), body = new THREE.Group(), B = new Builder(.2), H = new Builder(.25); g.add(body);
  B.add(M.enemy, plate([[-3.4, -.4], [1.8, -1.1], [3.2, -.2], [2.2, 1.3], [-1.4, 2], [-3.8, 1.1]], 3, .22)).add(M.relic, plate([[-2.6, 1.3], [1.2, 1.2], [.4, 2.5], [-2, 2.8]], 1.7, .16));
  for (const s of [-1, 1]) B.add(M.enemyTrim, plate([[-2.6, -.2], [1.6, -.5], [2.3, .4], [.6, 1.5], [-2.8, 1.4]], .5, .12), [0, 0, s * 1.85]).add(M.relic, cyl(.75, .75, 1.2, 14), [1.7, 0, s * 2], X90).add(M.relic, cyl(.75, .75, 1.2, 14), [-2.1, .1, s * 2], X90).add(M.glowRed, box(2.4, .1, .08, .01), [-.6, .62, s * 2.12]);
  for (let i = 0; i < 4; i++) B.add(M.enemyTrim, plate([[0, 0], [.7, 0], [-.3, 1.9 - i * .28]], .22, .04), [.2 - i * .85, 2.3, 0]);
  B.add(M.glowRed, new THREE.IcosahedronGeometry(.75, 1), [-.4, -1.05, 0]);
  body.add(B.build());
  const head = new THREE.Group(); head.position.set(3, .1, 0); body.add(head);
  H.add(M.enemy, plate([[-.7, -.7], [1.6, -.55], [2.3, -.1], [1.5, .5], [-.4, .9]], 1.4, .14)).add(M.enemyTrim, plate([[.2, .6], [1.6, .45], [-.6, 1.8]], .3, .05), [0, 0, .5], [.25, 0, 0]).add(M.enemyTrim, plate([[.2, .6], [1.6, .45], [-.6, 1.8]], .3, .05), [0, 0, -.5], [-.25, 0, 0]).add(M.glowRed, box(.12, .34, .8, .04), [2.1, -.08, 0]);
  head.add(H.build());
  const U = new Builder(.25), L = new Builder(.25);
  U.add(M.enemy, plate([[0, -.6], [.85, -.42], [1, 0], [.85, .5], [.2, .75], [-.1, .2]].map(p => [p[0] * 5, p[1]]), 1, .12)).add(M.enemyTrim, plate([[.6, .5], [4.2, .42], [3.6, .95], [1.2, 1.05]], .6, .08));
  L.add(M.enemyTrim, plate([[0, -.5], [6, -.16], [6.5, 0], [6, .16], [1.6, .6], [-.2, .4]], .7, .1)).add(M.enemy, plate([[.4, .3], [3.8, .2], [1.6, 1]], .86, .08)).add(M.glowRed, box(2, .08, .74, .01), [2.4, -.1, 0]);
  const legs = [[1.7, 1], [1.7, -1], [-2.1, 1], [-2.1, -1]].map(([x, s]) => { const up = U.build(), lo = L.build(); g.add(up, lo); return { x, s, up, lo }; });
  return { root: g, body, head, legs };
}
