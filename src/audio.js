import { clamp } from './util.js';

/** A silent looping media element. While it plays, iPhones treat the page as media and ignore the silent switch. */
function silentLoop() {
  const n = 8000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
  const a = document.createElement('audio'); a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); a.loop = true; a.setAttribute('playsinline', ''); return a;
}

/** All sound is synthesised; there are no audio files. */
export class Audio {
  constructor() { this.on = true; this.ctx = null; this.level = 0; this.last = {}; }
  start() {
    if (this.ctx) { this.wake(); return; }
    // iPhone: play like media, so the silent switch does not mute the game
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(), sr = c.sampleRate; this.wake();
    this.master = c.createGain(); this.master.gain.value = this.on ? 1.8 : 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; this.comp = comp; this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, sr * 2, sr); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ir = c.createBuffer(2, sr * 2.6, sr); for (let k = 0; k < 2; k++) { const a = ir.getChannelData(k); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length) ** 3.2; }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const vg = c.createGain(); vg.gain.value = .34; this.verb.connect(vg).connect(this.master);
    this.music = c.createGain(); this.music.gain.value = .5; this.music.connect(this.master); this.music.connect(this.verb);
    // wind
    const w = this.loop(), wf = c.createBiquadFilter(), wg = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(); wf.type = 'bandpass'; wf.frequency.value = 420; wf.Q.value = .8; wg.gain.value = .05; lfo.frequency.value = .11; lg.gain.value = 190; lfo.connect(lg).connect(wf.frequency); lfo.start(); w.connect(wf).connect(wg).connect(this.master);
    // engine
    this.eg = c.createGain(); this.eg.gain.value = 0; this.ef = c.createBiquadFilter(); this.ef.type = 'lowpass'; this.ef.frequency.value = 300; this.eo = [1, 1.503, .5].map((m, i) => { const o = c.createOscillator(); o.type = i ? 'sawtooth' : 'square'; o.frequency.value = 40 * m; o.connect(this.ef); o.start(); return [o, m]; }); this.ef.connect(this.eg).connect(this.master);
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
  loop() { const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(); return s; }
  toggle() { this.on = !this.on; if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 1.8 : 0, this.ctx.currentTime, .05); return this.on; }
  env(v, a, d, wet = .3, out) { const g = this.ctx.createGain(), t = this.ctx.currentTime; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(out || this.master); if (wet) { const s = this.ctx.createGain(); s.gain.value = wet; g.connect(s).connect(this.verb); } return g; }
  tone(type, f0, f1, dur, v, wet, delay = 0) { if (!this.ctx) return; if (delay) { setTimeout(() => this.tone(type, f0, f1, dur, v, wet), delay * 1000); return; } const o = this.ctx.createOscillator(), t = this.ctx.currentTime; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); o.connect(this.env(v, .004, dur, wet)); o.start(); o.stop(t + dur + .1); }
  hiss(f0, f1, dur, v, wet, type = 'lowpass', q = .7) { if (!this.ctx) return; const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), t = this.ctx.currentTime; s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); s.connect(f).connect(this.env(v, .003, dur, wet)); s.start(0, Math.random()); s.stop(t + dur + .1); }
  play(n, k = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime; if (t - (this.last[n] || 0) < .035) return; this.last[n] = t;
    const r = .94 + Math.random() * .12;
    switch (n) {
      case 'shot': this.hiss(5200, 500, .13, .2, .25); this.tone('sawtooth', 420 * r, 70, .11, .13, .2); this.tone('sine', 150, 45, .12, .28, 0); break;
      case 'plasma': this.tone('sawtooth', 900 * r, 240, .2, .06, .4); break;
      case 'hit': this.hiss(3200, 900, .07, .12, .1, 'bandpass', 2); this.tone('square', 700 * r, 280, .05, .04, .1); break;
      case 'boom': this.hiss(1500, 60, 1.1 * k, .5 * k, .6); this.tone('sine', 120, 26, .8 * k, .6 * k, .2); break;
      case 'hurt': this.hiss(900, 120, .3, .4, .2); this.tone('square', 180, 60, .25, .13, .2); break;
      case 'boost': this.hiss(300, 3400, .45, .26, .4, 'bandpass', 1.2); break;
      case 'missile': this.hiss(700, 3800, .5, .13, .4, 'bandpass', 1); break;
      case 'charge': this.tone('sawtooth', 130, 760, 1 * k, .06, .5); break;
      case 'stomp': this.tone('sine', 80, 22, .55, .7 * k, .3); this.hiss(500, 60, .5, .28 * k, .4); break;
      case 'pick': [392, 587, 784, 1175].forEach((f, i) => this.tone('triangle', f, f, .5, .13, .7, i * .07)); break;
      case 'deliver': [294, 440, 587, 740, 880].forEach((f, i) => this.tone('triangle', f, f, 1, .14, .9, i * .09)); break;
      case 'ui': this.tone('triangle', 620, 930, .09, .1, .3); break;
      case 'roar': this.tone('sawtooth', 92, 38, 2.2, .32, .9); this.tone('sawtooth', 139, 52, 2, .2, .9); this.hiss(700, 90, 1.9, .3, .8); break;
      case 'low': this.tone('square', 520, 520, .08, .06, .2); this.tone('square', 520, 520, .08, .06, .2, .16); break;
    }
  }
  update(speed, thrust, active, intensity) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, s = clamp(speed / 16, 0, 1.8);
    for (const [o, m] of this.eo) o.frequency.setTargetAtTime((36 + s * 58) * m, t, .08);
    this.ef.frequency.setTargetAtTime(170 + s * 520 + thrust * 260, t, .08); this.eg.gain.setTargetAtTime(active ? .035 + s * .045 + thrust * .03 : 0, t, .1);
    this.level += (intensity - this.level) * .01;
    if (this.next < t - .5) this.next = t + .05;
    while (this.next < t + .15) { this.beat(this.step++, this.next); this.next += 60 / 92 / 4; }
  }
  beat(i, t) {
    const c = this.ctx, bar = (i >> 4) % 8, root = [38, 38, 34, 34, 41, 41, 36, 33][bar], hz = n => 440 * 2 ** ((n - 69) / 12), L = this.level, s = i & 15;
    const v = (type, f, dur, g, cut) => { const o = c.createOscillator(), q = c.createGain(), fl = c.createBiquadFilter(); o.type = type; o.frequency.value = f; fl.frequency.value = cut; q.gain.setValueAtTime(.0001, t); q.gain.linearRampToValueAtTime(g, t + Math.min(.6, dur * .3)); q.gain.linearRampToValueAtTime(.0001, t + dur); o.connect(fl).connect(q).connect(this.music); o.start(t); o.stop(t + dur + .05); };
    if (s === 0) for (const n of [root + 12, root + 19, root + 24, root + 27]) { v('sawtooth', hz(n) * 1.003, 3, .024, 500 + L * 900); v('sawtooth', hz(n) * .997, 3, .024, 500 + L * 700); }
    if (L > .22 && s % 2 === 0) v('sawtooth', hz(root + (s === 14 ? 12 : s === 6 ? 7 : 0)), .17, .12 * L + .02, 200 + L * 700);
    if (L > .4 && [0, 6, 10].includes(s)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(125, t); o.frequency.exponentialRampToValueAtTime(34, t + .18); g.gain.setValueAtTime(.42 * L, t); g.gain.exponentialRampToValueAtTime(.001, t + .28); o.connect(g).connect(this.music); o.start(t); o.stop(t + .3); }
    if (L > .5 && (s === 4 || s === 12 || (L > .75 && s % 2))) { const b = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), big = s === 4 || s === 12; b.buffer = this.noise; f.type = 'highpass'; f.frequency.value = big ? 1300 : 6500; g.gain.setValueAtTime(big ? .16 * L : .035, t); g.gain.exponentialRampToValueAtTime(.001, t + (big ? .2 : .05)); b.connect(f).connect(g).connect(this.music); b.start(t, Math.random()); b.stop(t + .25); }
    if (s % 8 === 4 && (i >> 4) % 2) v('triangle', hz(root + 36 + [0, 3, 7, 10][(i >> 3) % 4]), 1.1, .03, 3000);
  }
}
