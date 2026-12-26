import * as THREE from 'three';
import { makeMaterials, Sky } from './world.js';
import { FX } from './fx.js';
import { Post } from './post.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { clamp } from './util.js';

const $ = id => document.getElementById(id), qs = new URLSearchParams(location.search);
const wait = () => new Promise(r => setTimeout(r, 20));

async function boot() {
  const canvas = $('view'); let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { $('load').innerHTML = '<p>This game needs WebGL 2. Turn on hardware acceleration in your browser settings, or try another browser.</p>'; return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
  const step = async (t, p) => { $('loadText').textContent = t; $('loadBar').style.setProperty('--v', p); await wait(); };
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(25, 1, 4, 260);
  await step('Painting materials', .15); const M = makeMaterials();
  await step('Raising the crater', .45); const sky = new Sky(scene, renderer), post = new Post(renderer), audio = new Audio(), fx = new FX(scene, sky, M), ui = new UI(camera);
  const game = new Game({ scene, camera, M, fx, sky, audio, post, ui });
  await step('Setting the sun', .85);

  // --- quality: 0 low, 1 medium, 2 high. "Auto" steps down when frames are slow.
  let q = 1, auto = true; const names = ['Low', 'Medium', 'High'];
  // aim for a pixel count, so small phone screens stay sharp
  const resize = () => { const pr = Math.min(devicePixelRatio, Math.sqrt([.66, 1.4, 3][q] * 1e6 / (innerWidth * innerHeight))); renderer.setPixelRatio(1); const w = Math.round(innerWidth * pr), h = Math.round(innerHeight * pr); renderer.setSize(w, h, false); post.setSize(w, h); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  const quality = n => { q = n; post.setQuality(n); const s = sky.sun.shadow, z = [1536, 3072, 4096][n]; if (s.mapSize.x !== z) { s.mapSize.set(z, z); if (s.map) { s.map.dispose(); s.map = null; } } fx.lights.forEach((l, i) => { l.visible = i < [2, 4, 6][n]; }); resize(); $('quality').textContent = `Graphics: ${auto ? 'Auto' : names[n]}`; };
  let saved = null; try { saved = localStorage.sunbreakQ; } catch { /* storage may be blocked */ } const forced = qs.get('q') ?? saved; if (forced !== null && forced !== undefined && forced !== 'auto') { auto = false; quality(clamp(+forced || 0, 0, 2)); } else quality(1);
  $('quality').onclick = () => { if (auto) { auto = false; quality(2); } else if (q > 0) quality(q - 1); else { auto = true; quality(1); } try { localStorage.sunbreakQ = auto ? 'auto' : q; } catch { /* storage may be blocked */ } };
  addEventListener('resize', resize);

  for (const n of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, () => audio.wake(), { capture: true, passive: true });

  $('soundTest').onclick = async () => { $('soundInfo').textContent = 'You should hear two beeps.'; const r = await audio.test(); $('soundInfo').textContent = `You should have heard two beeps. (${r})`; };

  // --- input
  const keys = {}, I = game.input, mouse = { x: 0, y: 0, l: false, r: false }, ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), touch = { l: null, boost: false };
  const begin = () => { audio.start(); audio.play('ui'); ui.show(null); ui.hud(true); game.start(); };
  const pause = on => { if (on && game.state === 'play') { game.state = 'paused'; ui.show('pause'); } else if (!on && game.state === 'paused') { game.state = 'play'; ui.show(null); } };
  $('tPause').onclick = () => pause(true); $('play').onclick = begin; $('again').onclick = begin; $('restart').onclick = begin; $('resume').onclick = () => pause(false); $('sound').onclick = () => { $('sound').textContent = `Sound: ${audio.toggle() ? 'On' : 'Off'}`; };
  addEventListener('keydown', e => { if (e.repeat) return; keys[e.code] = true; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && game.playing) e.preventDefault(); if (e.code === 'Escape' || e.code === 'KeyP') pause(game.state === 'play'); if (e.code === 'KeyM') $('sound').click(); if (/^Digit[123]$/.test(e.code) && ui.pick) ui.pick(+e.code[5] - 1); });
  addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; pause(true); });
  canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.l = true; if (e.button === 2) mouse.r = true; }); addEventListener('mouseup', e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; }); addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; $('cross').style.transform = `translate(${e.clientX}px,${e.clientY}px)`; });
  // touch: the first finger is a stick wherever it lands, a second finger boosts
  const stick = $('stick'), R = 52;
  canvas.addEventListener('touchstart', e => { document.body.classList.add('touch'); for (const t of e.changedTouches) if (!touch.l) { touch.l = { id: t.identifier, x: t.clientX, y: t.clientY, dx: 0, dy: 0 }; stick.style.transform = `translate(${t.clientX}px,${t.clientY}px)`; stick.firstChild.style.transform = ''; stick.classList.add('on'); } else touch.boost = true; e.preventDefault(); }, { passive: false });
  canvas.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (touch.l?.id === t.identifier) { const s = touch.l; s.dx = t.clientX - s.x; s.dy = t.clientY - s.y; const l = Math.hypot(s.dx, s.dy); if (l > R) { s.x += s.dx * (1 - R / l); s.y += s.dy * (1 - R / l); s.dx *= R / l; s.dy *= R / l; } stick.style.transform = `translate(${s.x}px,${s.y}px)`; stick.firstChild.style.transform = `translate(${s.dx}px,${s.dy}px)`; } e.preventDefault(); }, { passive: false });
  for (const n of ['touchend', 'touchcancel']) canvas.addEventListener(n, e => { for (const t of e.changedTouches) if (touch.l?.id === t.identifier) { touch.l = null; stick.classList.remove('on'); } else touch.boost = false; });
  $('tBoost').ontouchstart = e => { touch.boost = true; e.preventDefault(); }; $('tBoost').ontouchend = $('tBoost').ontouchcancel = () => { touch.boost = false; };
  // screen right is world (1,0,-1), screen up is world (-1,0,-1)
  const toWorld = (sx, sy) => [(sx - sy) * .7071, (-sx - sy) * .7071];
  const readInput = () => {
    if (game.autoplay) return; const d = (a, b) => (keys[a] || keys[b] ? 1 : 0); let sx = d('KeyD', 'ArrowRight') - d('KeyA', 'ArrowLeft'), sy = d('KeyW', 'ArrowUp') - d('KeyS', 'ArrowDown'), boost = !!(keys.Space || keys.ShiftLeft || mouse.r), ax = 0, ay = 0;
    const pad = [...(navigator.getGamepads?.() || [])].find(Boolean); if (pad) { const z = n => (Math.abs(pad.axes[n]) > .18 ? pad.axes[n] : 0); if (z(0) || z(1)) { sx = z(0); sy = -z(1); } if (z(2) || z(3)) { ax = z(2); ay = -z(3); } boost ||= [0, 4, 5, 6, 7].some(b => pad.buttons[b]?.pressed); }
    if (touch.l) { sx = clamp(touch.l.dx / 38, -1, 1); sy = clamp(-touch.l.dy / 38, -1, 1); }
    [I.x, I.z] = toWorld(sx, sy); I.boost = boost || touch.boost; I.manual = !!(ax || ay || mouse.l && !document.body.classList.contains('touch'));
    if (ax || ay) { const l = Math.hypot(ax, ay), [wx, wz] = toWorld(ax / l, ay / l); I.aim.set(game.p.x + wx * 14, 0, game.p.z + wz * 14); }
    else if (I.manual) { ndc.set(mouse.x / innerWidth * 2 - 1, 1 - mouse.y / innerHeight * 2); ray.setFromCamera(ndc, camera); plane.constant = -(game.p.y + 1.5); ray.ray.intersectPlane(plane, I.aim); }
  };

  const frame = dt => { readInput(); game.update(dt); fx.end(camera); const u = post.finMat.uniforms; u.hurt.value = game.hurtFx; u.warm.value = game.sunT; u.fade.value = Math.min(1, u.fade.value + dt * 1.2); renderer.info.reset(); post.render(scene, camera, sky, game.focus, dt); };
  post.finMat.uniforms.fade.value = 0; frame(.016); await step('Ready', 1); $('load').classList.add('off'); ui.show('menu');
  if (qs.has('debug')) window.sb = { game, renderer, frame, begin, quality, scene, camera, post, THREE, manual: false };
  let last = performance.now(), slow = 0, n = 0;
  const loop = now => {
    requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; if (window.sb?.manual) return; frame(clamp(raw, .001, .04));
    if (auto && raw < .2 && document.visibilityState === 'visible') { slow += raw; if (++n === 90) { if (slow / n > 1 / 42 && q > 0) quality(q - 1); slow = n = 0; } }
  };
  requestAnimationFrame(loop);
}
boot().catch(e => { console.error(e); $('loadText').textContent = 'The game could not start. Reload the page, or try another browser.'; });
