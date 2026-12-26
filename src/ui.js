import * as THREE from 'three';
import { SITES } from './world.js';
import { clamp } from './util.js';
const $ = id => document.getElementById(id), v = new THREE.Vector3();
const time = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class UI {
  constructor(camera) { this.camera = camera; this.marks = [...Array(6)].map((_, i) => { const d = document.createElement('div'); d.className = 'mark' + (i === 5 ? ' ship' : ''); d.innerHTML = '<i></i><b></b>'; $('marks').append(d); return d; }); this.last = {}; }
  show(id) { for (const s of ['menu', 'pause', 'upgrade', 'end']) $(s).classList.toggle('on', s === id); }
  hud(on) { $('hud').classList.toggle('on', on); }
  toast(a, b) { const t = $('toast'); t.innerHTML = ''; const h = document.createElement('strong'), p = document.createElement('span'); h.textContent = a; p.textContent = b; t.append(h, p); t.classList.remove('go'); void t.offsetWidth; t.classList.add('go'); }
  hit(kill) { const c = $('cross'), n = kill ? 'kill' : 'hit'; if (!kill && c.classList.contains('kill') && performance.now() - this.killAt < 220) return; if (kill) this.killAt = performance.now(); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add(n); }
  cine(on) { document.body.classList.toggle('cine', on); }
  title(t) { const e = $('title'); e.textContent = t; e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); }
  upgrades(list, pick) {
    this.show('upgrade'); const box = $('cards'); box.innerHTML = ''; this.pick = null; const at = performance.now();
    const go = u => { if (performance.now() - at < 350) return; this.pick = null; this.show(null); pick(u); };
    list.forEach((u, i) => { const b = document.createElement('button'); b.className = 'card'; b.innerHTML = `<em>${i + 1}</em><strong>${u.name}</strong><span>${u.text}</span>`; b.onclick = () => go(u); box.append(b); }); this.pick = i => list[i] && go(list[i]);
  }
  end(won, g) { this.hud(false); this.cine(false); $('endTitle').textContent = won ? 'You made it off-world' : 'Rover destroyed'; $('endText').textContent = won ? 'All five cores are aboard and the sun is down.' : `You delivered ${g.delivered} of 5 cores.`; $('stats').innerHTML = `<div><b>${time(g.clock)}</b>time</div><div><b>${g.kills}</b>machines destroyed</div><div><b>${g.delivered}/5</b>cores</div>`; let best = 0; try { best = +localStorage.sunbreakBest || 0; if (won && (!best || g.clock < best)) { best = g.clock; localStorage.sunbreakBest = best; } } catch { /* storage may be blocked */ } $('best').textContent = best ? `Best escape ${time(best)}` : ''; this.show('end'); }
  set(id, prop, val) { const k = id + prop; if (this.last[k] === val) return; this.last[k] = val; prop === 'text' ? $(id).textContent = val : $(id).style.setProperty(prop, val); }
  update(g) {
    const p = g.p; this.set('shield', '--v', (p.shield / p.maxShield).toFixed(3)); this.set('hull', '--v', (p.hull / p.maxHull).toFixed(3)); this.set('hullN', 'text', String(Math.ceil(p.hull)));
    this.set('boost', '--v', clamp(1 - p.bcd / p.boostCd, 0, 1).toFixed(2)); this.set('miss', '--v', clamp(1 - p.mcd / 6.5, 0, 1).toFixed(2)); $('hud').classList.toggle('low', p.hull < 30);
    this.set('goal', 'text', g.phase === 'boss' ? 'Destroy the Colossus' : g.phase === 'board' ? 'Board the ship' : g.carry >= 0 ? 'Bring the core to the ship' : (g.cores.some(c => c.at === 'site' && c.lock > 0) ? 'Hold the ring until the core unlocks' : 'Recover a power core')); this.set('count', 'text', `${g.delivered} / 5 cores`);
    const b = g.foes.list.find(e => e.type === 'boss'); $('boss').classList.toggle('on', !!b); if (b) this.set('bossBar', '--v', (b.hp / b.max).toFixed(3));
    const W = innerWidth, H = innerHeight, m = 46, my = 104;
    this.marks.forEach((el, i) => {
      const ship = i === 5, on = g.playing && (ship ? g.carry >= 0 || g.phase === 'board' : g.cores[i].at === 'site' && g.carry < 0 && g.phase === 'cores'); el.style.display = on ? '' : 'none'; if (!on) return;
      const x = ship ? 0 : SITES[i].x, z = ship ? 0 : SITES[i].z, d = Math.hypot(x - p.x, z - p.z); v.set(x, ship ? 11 : 6, z).project(this.camera); let sx = v.x, sy = v.y; const k = Math.max(Math.abs(sx) / (1 - 2 * m / W), Math.abs(sy) / (1 - 2 * my / H)), off = k > 1; if (off) { sx /= k; sy /= k; }
      el.style.transform = `translate(${(sx * .5 + .5) * W}px,${(-sy * .5 + .5) * H}px)`; el.firstChild.style.transform = off ? `rotate(${Math.atan2(-v.y * H, v.x * W)}rad)` : 'rotate(1.5708rad)'; el.lastChild.textContent = `${Math.round(d)} m`; el.style.opacity = d < 14 ? 0 : 1;
    });
  }
}
