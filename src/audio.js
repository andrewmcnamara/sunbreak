import { clamp } from './util.js';

/** A silent looping media element. While it plays, iPhones treat the page as media and ignore the silent switch. */
function silentLoop() {
  const n = 8000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
  const a = document.createElement('audio'); a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); a.loop = true; a.setAttribute('playsinline', ''); return a;
}

const BPM = 126, S16 = 60 / BPM / 4;
const hz = n => 440 * 2 ** ((n - 69) / 12);
// eight bars in D minor: root of each bar and the chord above it
const ROOT = [38, 38, 34, 36, 38, 41, 31, 33];
const CHORD = [[62, 65, 69], [62, 65, 69], [62, 65, 70], [60, 64, 67], [62, 65, 69], [60, 65, 69], [58, 62, 67], [61, 64, 69]];
const BASS = [0, 0, 12, 0, 0, 7, 0, 10, 0, 0, 12, 0, 3, 0, 7, 10];
const LEAD = [[0, 74, 6], [6, 77, 2], [8, 76, 4], [12, 72, 4], [16, 74, 10], [28, 69, 4], [32, 70, 6], [38, 74, 2], [40, 77, 8], [48, 76, 6], [54, 79, 2], [56, 76, 8],
  [64, 81, 6], [70, 79, 2], [72, 77, 4], [76, 76, 4], [80, 77, 10], [92, 72, 4], [96, 74, 6], [102, 70, 2], [104, 74, 8], [112, 73, 6], [118, 76, 2], [120, 81, 8]];

/** All sound is synthesised; there are no audio files. The score has levels: 0 title, 1 explore, 2 combat, 3 boss, 4 none. */
export class Audio {
  constructor() { this.on = true; this.ctx = null; this.last = {}; this.level = 0; this.want = 0; }
  start() {
    if (this.ctx) { this.wake(); return; }
    // iPhone: play like media, so the silent switch does not mute the game
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(), sr = c.sampleRate; this.wake();
    const gain = (v, out) => { const g = c.createGain(); g.gain.value = v; if (out) g.connect(out); return g; };
    const limit = this.comp = c.createDynamicsCompressor(); limit.threshold.value = -5; limit.knee.value = 3; limit.ratio.value = 18; limit.attack.value = .002; limit.release.value = .12; limit.connect(gain(.8, c.destination));
    this.master = gain(this.on ? .95 : 0, limit); this.sfx = gain(1, this.master);
    // music: ducked by the kick, muffled by pause menus, glued by its own compressor
    const glue = c.createDynamicsCompressor(); glue.threshold.value = -20; glue.ratio.value = 4; glue.attack.value = .012; glue.release.value = .16;
    this.tone_ = c.createBiquadFilter(); this.tone_.type = 'lowpass'; this.tone_.frequency.value = 18000; this.music = gain(.82, this.master); // tilt the balance towards what a phone speaker can play
    const eq = (type, f, db) => { const q = c.createBiquadFilter(); q.type = type; q.frequency.value = f; q.gain.value = db; return q; };
    glue.connect(eq('lowshelf', 130, -7)).connect(eq('peaking', 900, 5)).connect(eq('highshelf', 2200, 8)).connect(this.tone_).connect(this.music);
    this.drums = gain(1, glue); this.duck = gain(1, glue);
    const ir = c.createBuffer(2, sr * 2.4, sr); for (let k = 0; k < 2; k++) { const a = ir.getChannelData(k); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length) ** 3.4; }
    this.verb = c.createConvolver(); this.verb.buffer = ir; this.verb.connect(gain(.32, this.master));
    this.echo = c.createDelay(1); this.echo.delayTime.value = S16 * 3; const fb = gain(.38, this.echo); this.echo.connect(fb); this.echo.connect(gain(.4, this.duck));
    const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 512 - 1) * 3.2);
    this.dirt = c.createWaveShaper(); this.dirt.curve = curve; this.dirt.connect(gain(.42, this.duck));
    this.makeSamples(sr);
    const w = this.loop(), wf = c.createBiquadFilter(), lfo = c.createOscillator(), lg = gain(190); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = .8; lfo.frequency.value = .11; lfo.connect(lg).connect(wf.frequency); lfo.start(); w.connect(wf).connect(gain(.05, this.sfx));
    this.eg = gain(0, this.sfx); this.ef = c.createBiquadFilter(); this.ef.type = 'lowpass'; this.ef.frequency.value = 300; this.eo = [1, 1.503, .5].map((m, i) => { const o = c.createOscillator(); o.type = i ? 'sawtooth' : 'square'; o.frequency.value = 40 * m; o.connect(this.ef); o.start(); return [o, m]; }); this.ef.connect(this.eg);
    this.next = c.currentTime + .1; this.step = 0;
  }
  /** Call from a tap. Safari starts audio suspended, suspends it after calls, and can report "running" while stuck. */
  wake() {
    const c = this.ctx; if (!c) return;
    this.media ||= silentLoop(); this.media.play().catch(() => {});
    if (c.state !== 'running') c.resume().catch(() => {});
    const now = performance.now(), m = this.mark;
    if (m && c.state === 'running' && now - m.at > 1000 && c.currentTime === m.t) { this.mark = null; this.ctx = null; c.close().catch(() => {}); this.start(); return; }
    if (!m || now - m.at > 1000) this.mark = { at: now, t: c.currentTime };
  }
  /** One beep straight to the speaker, then one through the game mix. Resolves to a status line. */
  async test() {
    this.start(); const c = this.ctx; if (!c) return 'This browser has no Web Audio.';
    const beep = (f, out, at) => { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.4, t + .02); g.gain.setValueAtTime(.4, t + .35); g.gain.linearRampToValueAtTime(0, t + .4); o.connect(g).connect(out); o.start(t); o.stop(t + .45); };
    const an = c.createAnalyser(), d = new Uint8Array(an.fftSize), t0 = c.currentTime; let peak = 0; this.comp.connect(an);
    beep(660, c.destination, .1); beep(990, this.master, .8);
    for (let i = 0; i < 28; i++) { await new Promise(r => setTimeout(r, 50)); an.getByteTimeDomainData(d); for (const v of d) peak = Math.max(peak, Math.abs(v - 128)); }
    this.comp.disconnect(an);
    return `${c.state}, clock ${c.currentTime > t0 ? 'moving' : 'stuck'}, level ${peak}, ${c.sampleRate} Hz, session ${navigator.audioSession?.type ?? 'none'}, media ${this.media?.paused ? 'paused' : 'playing'}`;
  }
  /** Drums and impacts are drawn once as samples, so they hit hard and cost nothing to play. */
  makeSamples(sr) {
    const c = this.ctx, R = () => Math.random() * 2 - 1, X = Math.exp, T = Math.tanh, TA = Math.PI * 2;
    const make = (dur, setup) => { const n = Math.ceil(dur * sr), b = c.createBuffer(1, n, sr), d = b.getChannelData(0), f = setup(); for (let i = 0; i < n; i++) d[i] = f(i / sr) * Math.min(1, (n - i) / 200); return b; };
    const hp = k => { let x = 0, y = 0; return v => { y = k * (y + v - x); x = v; return y; }; }, lp = k => { let y = 0; return (v, q = k) => (y += (v - y) * q); };
    const drop = (lo, hi, rate) => { let p = 0; return t => { p += TA * (lo + hi * X(-t * rate)) / sr; return Math.sin(p); }; };
    this.noise = make(2, () => R);
    this.S = {
      kick: make(.42, () => { const o = drop(47, 210, 34), h = hp(.6); return t => T((o(t) * X(-t * 8.5) * 1.5 + h(R()) * X(-t * 260) * .8) * 2.1) * .95; }),
      snare: make(.34, () => { const o = drop(178, 150, 40), h = hp(.82), l = lp(.6); return t => T((o(t) * X(-t * 21) * .9 + l(h(R())) * (X(-t * 15) * 1.1 + X(-t * 90))) * 1.7) * .8; }),
      clap: make(.3, () => { const h = hp(.75), l = lp(.45); return t => l(h(R())) * (X(-(t % .011) * 190) * (t < .033 ? 1 : 0) + X(-Math.max(0, t - .033) * 20) * (t >= .033 ? 1 : 0)) * 1.7; }),
      hat: make(.06, () => { const h = hp(.35); return t => h(R()) * X(-t * 95) * 1.2; }),
      open: make(.3, () => { const h = hp(.4); return t => h(R()) * X(-t * 15); }),
      crash: make(2.2, () => { const h = hp(.55); return t => h(R()) * (X(-t * 2.6) * .7 + X(-t * 20) * .5); }),
      tom: make(.5, () => { const o = drop(82, 120, 18); return t => T((o(t) * X(-t * 7) + R() * X(-t * 120) * .3) * 2) * .8; }),
      riser: make(S16 * 16, () => { const l = lp(.02), h = hp(.9), D = S16 * 16; return t => h(l(R(), .02 + .7 * (t / D) ** 2)) * (t / D) ** 2 * 1.4; }),
      braam: make(2.8, () => { const l = lp(.05), ph = [0, 0, 0, 0, 0], f = [36.7, 36.95, 73.2, 73.7, 110.3]; return t => { let s = 0; for (let i = 0; i < 5; i++) { ph[i] = (ph[i] + f[i] / sr) % 1; s += ph[i] * 2 - 1; } return T(l(s * .7, .03 + .2 * X(-t * 1.5) * Math.min(1, t * 9)) * 2.4) * Math.min(1, t * 40) * X(-t * 1.15); }; }),
      gun: make(.26, () => { const o = drop(62, 330, 55), h = hp(.7), l = lp(.5); return t => T((o(t) * X(-t * 26) * 1.3 + l(h(R()), .12 + .8 * X(-t * 60)) * (X(-t * 34) + X(-t * 240) * 1.6)) * 2.3) * .8; }),
      boom: make(1.9, () => { const o = drop(31, 105, 7), l = lp(.3), h = hp(.5); return t => T((o(t) * X(-t * 2.7) * 1.4 + l(R(), .025 + .6 * X(-t * 9)) * X(-t * 3.1) * 2.6 + h(R()) * X(-t * 70)) * 1.8) * .9; }),
      metal: make(.7, () => { const f = [523, 847, 1319, 1741, 2389, 3307]; return t => f.reduce((a, q, i) => a + Math.sin(TA * q * t) * X(-t * (7 + i * 5)), 0) * .16 + R() * X(-t * 150) * .4; }),
    };
  }
  loop() { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(); return s; }
  toggle() { this.on = !this.on; if (this.ctx) this.master.gain.setTargetAtTime(this.on ? .95 : 0, this.ctx.currentTime, .05); return this.on; }
  env(v, a, d, wet = .3, out) { const g = this.ctx.createGain(), t = this.ctx.currentTime; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(out || this.sfx); if (wet) { const s = this.ctx.createGain(); s.gain.value = wet; g.connect(s).connect(this.verb); } return g; }
  tone(type, f0, f1, dur, v, wet, delay = 0) { if (!this.ctx) return; if (delay) { setTimeout(() => this.tone(type, f0, f1, dur, v, wet), delay * 1000); return; } const o = this.ctx.createOscillator(), t = this.ctx.currentTime; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); o.connect(this.env(v, .004, dur, wet)); o.start(); o.stop(t + dur + .1); }
  hiss(f0, f1, dur, v, wet, type = 'lowpass', q = .7) { if (!this.ctx) return; const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), t = this.ctx.currentTime; s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); s.connect(f).connect(this.env(v, .003, dur, wet)); s.start(0, Math.random()); s.stop(t + dur + .1); }
  /** Play a drawn sample now, or at `at`, with volume, speed and left/right position. */
  hit(n, v = 1, rate = 1, pan = 0, wet = .15, at = 0, out = this.sfx) {
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = this.S[n]; s.playbackRate.value = rate; g.gain.value = v; s.connect(g);
    let e = g; if (pan && c.createStereoPanner) { e = c.createStereoPanner(); e.pan.value = clamp(pan, -.85, .85); g.connect(e); }
    e.connect(out); if (wet) { const w = c.createGain(); w.gain.value = wet; e.connect(w).connect(this.verb); } s.start(at || c.currentTime);
  }
  play(n, k = 1, pan = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime; if (t - (this.last[n] || 0) < .035) return; this.last[n] = t;
    const r = .94 + Math.random() * .12;
    switch (n) {
      case 'shot': this.hit('gun', .36, r, pan, .1); break;
      case 'plasma': this.tone('sawtooth', 1100 * r, 210, .2, .07, .4); this.hit('hat', .2, .6, pan); break;
      case 'hit': this.hit('metal', .13, 1.5 * r, pan, .05); break;
      case 'kill': this.hit('metal', .4, .8 * r, pan, .3); break;
      case 'boom': this.hit('boom', Math.min(1.1, .62 * k + .12), r * (1.25 - Math.min(.5, k * .25)), pan, .4); break;
      case 'hurt': this.hit('snare', .5, .5, 0, .2); this.hit('metal', .4, .45, 0, .3); break;
      case 'boost': this.hiss(300, 4200, .5, .34, .4, 'bandpass', 1.1); this.hit('kick', .5, .7); break;
      case 'missile': this.hiss(700, 4200, .5, .17, .4, 'bandpass', 1); break;
      case 'charge': this.tone('sawtooth', 110, 880, 1 * k, .08, .5); break;
      case 'stomp': this.hit('boom', .6 * k, .7, pan, .3); this.hit('metal', .25 * k, .35, pan, .4); break;
      case 'pick': [62, 69, 74, 81].forEach((f, i) => this.tone('triangle', hz(f), hz(f), .5, .16, .7, i * .06)); break;
      case 'deliver': [62, 69, 74, 77, 81, 86].forEach((f, i) => this.tone('triangle', hz(f), hz(f), 1, .16, .9, i * .07)); this.hit('crash', .3); break;
      case 'scrap': { const f = hz(74 + [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 24, 24, 24, 24][Math.min(14, k | 0)]); this.tone('triangle', f, f, .1, .09, .25); break; }
      case 'level': [62, 66, 69, 74, 78, 81].forEach((f, i) => this.tone('square', hz(f), hz(f), .3, .06, .6, i * .045)); this.hit('crash', .3); this.hit('kick', .8, .9); break;
      case 'surge': this.hit('braam', .7, 1.5, 0, .5); this.tone('sawtooth', 180, 1500, .5, .12, .5); this.hit('crash', .5); break;
      case 'zap': this.hiss(7000, 1800, .16, .2, .3, 'bandpass', 3); this.tone('sawtooth', 1900 * r, 130, .13, .08, .3); break;
      case 'lance': this.hit('boom', .9, .85, pan, .5); this.tone('sawtooth', 2200, 90, .5, .13, .6); break;
      case 'nova': this.hit('kick', .9, .6, 0, .4); this.hiss(200, 5000, .35, .22, .4, 'bandpass', 1); break;
      case 'crush': this.hit('metal', .3, .6 * r, 0, .1); this.hit('kick', .55, 1.1 * r); break;
      case 'ui': this.tone('triangle', 620, 930, .09, .12, .3); break;
      case 'roar': this.hit('braam', 1, .92, 0, .8); this.hit('boom', .7, .6, 0, .5); break;
      case 'low': this.tone('square', 520, 520, .08, .07, .2); this.tone('square', 520, 520, .08, .07, .2, .16); break;
      case 'win': this.level = 4; [50, 57, 62, 66, 69, 74].forEach((f, i) => this.voice('sawtooth', hz(f), t + i * .09, 6, .075, 2600, this.duck, .5)); this.hit('crash', .6, 1, 0, .5); this.hit('kick', 1, .8); break;
      case 'lose': this.level = 4; this.hit('braam', .9, .75, 0, .7); this.tone('sawtooth', 220, 36, 2.4, .16, .8); break;
    }
  }
  /** `want` picks the score level. The change lands on the next bar. */
  update(speed, thrust, active, want, muffled) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = clamp(speed / 16, 0, 1.8);
    for (const [o, m] of this.eo) o.frequency.setTargetAtTime((36 + s * 58) * m, t, .08);
    this.ef.frequency.setTargetAtTime(170 + s * 520 + thrust * 260, t, .08); this.eg.gain.setTargetAtTime(active ? .03 + s * .035 + thrust * .03 : 0, t, .1);
    this.tone_.frequency.setTargetAtTime(muffled ? 420 : 18000, t, muffled ? .08 : .2); this.want = want;
    if (this.next < t - .5) this.next = t + .05;
    while (this.next < t + .16) { this.beat(this.step++, this.next); this.next += S16; }
  }
  voice(type, f, t, dur, v, cut, out, attack = .004, sweep = 1) {
    const c = this.ctx, g = c.createGain(), fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 3; fl.frequency.setValueAtTime(Math.min(18000, cut * sweep), t); fl.frequency.exponentialRampToValueAtTime(cut, t + Math.min(dur, .16));
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.setValueAtTime(v, t + Math.max(attack, dur * .6)); g.gain.linearRampToValueAtTime(0, t + dur); fl.connect(g).connect(out);
    for (const d of [.9955, 1.0045]) { const o = c.createOscillator(); o.type = type; o.frequency.value = f * d; o.connect(fl); o.start(t); o.stop(t + dur + .02); } return g;
  }
  beat(i, t) {
    const s = i & 15;
    if (s === 0 && this.level !== this.want) { const up = this.want > this.level && this.level !== 4; this.level = this.want; if (this.want < 4) { this.step = 1; i = 0; if (up) { this.hit('crash', .5, 1, 0, .3, t, this.drums); this.hit('boom', .5, 1, 0, .3, t, this.drums); } } }
    const L = this.level; if (L === 4) return;
    const bar = (i >> 4) & 7, pos = i & 127, root = ROOT[bar], ch = CHORD[bar], D = (n, v, r = 1, p = 0, w = .05) => this.hit(n, v, r, p, w, t, this.drums), fill = bar === 7 && s >= 12;
    // chords
    if (s === 0) for (const n of ch) this.voice('sawtooth', hz(n - (L ? 12 : 0)), t, S16 * 15.5, L ? .026 : .042, L ? 700 + L * 350 : 900, this.duck, .35);
    if (L === 0) { if (s % 4 === 0) this.voice('triangle', hz(ch[(i >> 2) % 3] + 12), t, .5, .09, 3000, this.echo); if (s === 0) { this.voice('sine', hz(root), t, S16 * 14, .26, 400, this.duck, .1); if (!(bar & 3)) D('tom', .5, .6, 0, .5); } if (s === 6 && bar % 4 === 3) D('tom', .35, .7, 0, .5); return; }
    // drums
    const kick = L === 1 ? s % 8 === 0 || s === 14 : L === 2 ? s % 4 === 0 || s === 14 : s % 4 === 0 || s === 7 || s === 10;
    if (kick && !fill) { D('kick', L === 1 ? .72 : 1, 1, 0, 0); const g = this.duck.gain; g.setValueAtTime(L === 1 ? .55 : .28, t); g.linearRampToValueAtTime(1, t + S16 * 2.6); }
    if (s === 4 || s === 12) { D('snare', L === 1 ? .3 : .8, 1, 0, .14); if (L > 1) D('clap', .45, 1, 0, .2); } if (L > 1 && (s === 15 || (L === 3 && s === 9))) D('snare', .2, 1.12);
    if (L > 1 || s % 2 === 0) D('hat', (s % 4 === 2 ? .34 : .17) * (L === 1 ? .7 : 1), 1, s % 2 ? .35 : -.25, 0); if (L > 1 && s % 4 === 2) D('open', .17, 1, .15, 0);
    if (fill) D(L > 1 ? 'snare' : 'tom', .4 + (s - 12) * .13, 1 - (s - 12) * .07, (s - 13.5) * .3); if (L === 3 && [3, 6, 11].includes(s)) D('tom', .5, [1.2, 1, .8][s % 3], s % 2 ? -.5 : .5);
    if (pos === 0 && L > 1) D('crash', .36, 1, 0, .2); if (bar === 7 && s === 0) D('riser', .28, 1, 0, .1); if (L === 3 && s === 0 && !(bar & 1)) this.hit('braam', .5, 2 ** ((root - 38) / 12), 0, .3, t, this.duck);
    // bass
    const note = root + (L === 1 ? (s % 8 === 6 ? 7 : 0) : BASS[s]);
    if (L === 1 ? s % 2 === 0 : s % 4 !== 0 || s === 0) { this.voice('sawtooth', hz(note), t, S16 * (L === 1 ? 1.6 : .92), L === 1 ? .2 : .3, L === 1 ? 420 : 620 + L * 160, L === 1 ? this.duck : this.dirt, .003, L === 1 ? 2.5 : 4); if (L > 1 && s % 2 === 0) this.voice('square', hz(note - 12), t, S16 * .9, .1, 200, this.duck); }
    // stabs, arpeggio and the theme
    if (L > 1 && [0, 3, 6, 11].includes(s) && bar % 2 === 0) for (const n of ch) this.voice('sawtooth', hz(n), t, S16 * 1.3, .085, 2600, this.duck, .003, 3);
    if (L < 3 && (L === 2 || s % 2 === 0)) this.voice('square', hz(ch[(s * 5) % 3] + (s % 8 > 4 ? 24 : 12)), t, S16 * .8, L === 1 ? .034 : .045, 3000, this.echo, .003, 2);
    if (L === 3 || (L === 2 && (i >> 7) & 1)) for (const [p, n, d] of LEAD) if (p === pos) { this.voice('sawtooth', hz(n), t, S16 * d, .12, 4200, this.duck, .012, 1.8); this.voice('square', hz(n - 12), t, S16 * d, .03, 2200, this.echo, .012); }
  }
}
