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
  upgrades(title, sub, list, pick) {
    this.show('upgrade'); $('upTitle').textContent = title; $('upText').textContent = sub; const box = $('cards'); box.innerHTML = ''; this.pick = null; const at = performance.now();
    const go = u => { if (performance.now() - at < 350) return; this.pick = null; this.show(null); pick(u); };
    list.forEach((u, i) => { const b = document.createElement('button'); b.className = 'card' + (u.tag === 'New' ? ' new' : ''); b.innerHTML = `<em>${u.tag}</em><strong>${u.name}</strong><span>${u.text}</span>`; b.onclick = () => go(u); b.style.animationDelay = `${i * 60}ms`; box.append(b); }); this.pick = i => list[i] && go(list[i]);
  }
  call(t) { const e = $('call'); e.textContent = t; e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); }
  end(won, g) {
    this.hud(false); this.cine(false); let best = 0, isBest = false; try { best = +localStorage.sunbreakScore || 0; if (g.score > best) { best = g.score; isBest = true; localStorage.sunbreakScore = best; } } catch { /* storage may be blocked */ }
    $('endTitle').textContent = won ? 'You made it off-world' : 'Rover destroyed'; $('endText').textContent = won ? 'All five cores are aboard and the Colossus is scrap.' : `You freed ${g.delivered} of 5 cores.`;
    $('stats').innerHTML = [[g.score.toLocaleString(), 'score'], [g.kills, 'machines destroyed'], [g.bestCombo, 'best combo'], [g.level, 'level'], [time(g.clock), 'time']].map(q => `<div><b>${q[0]}</b>${q[1]}</div>`).join('');
    $('best').textContent = isBest ? 'New best score!' : `Best score ${best.toLocaleString()}`; this.show('end');
  }
  set(id, prop, val) { const k = id + prop; if (this.last[k] === val) return; this.last[k] = val; prop === 'text' ? $(id).textContent = val : $(id).style.setProperty(prop, val); }
  update(g) {
    const p = g.p; this.set('shield', '--v', (p.shield / p.maxShield).toFixed(3)); this.set('hull', '--v', (p.hull / p.maxHull).toFixed(3)); this.set('hullN', 'text', String(Math.ceil(p.hull)));
    this.set('boost', '--v', clamp(1 - p.bcd / p.boostCd, 0, 1).toFixed(2)); this.set('xp', '--v', clamp(g.xp / g.need, 0, 1).toFixed(3)); this.set('lvl', 'text', `Level ${g.level}`); this.set('score', 'text', g.score.toLocaleString()); this.set('combo', 'text', g.combo > 4 ? String(g.combo) : ''); this.set('combo', '--k', (1 + Math.min(g.combo, 150) / 150).toFixed(2)); $('hud').classList.toggle('surge', p.surge > 0); $('hud').classList.toggle('low', p.hull < 30);
    this.set('goal', 'text', g.phase === 'boss' ? 'Destroy the Colossus' : g.phase === 'board' ? 'Board the ship' : g.cores.some(c => c.inside) ? 'Stay in the ring' : 'Reach a power core'); this.set('count', 'text', `${g.delivered} / 5 cores`);
    const b = g.foes.list.find(e => e.type === 'boss'); $('boss').classList.toggle('on', !!b); if (b) this.set('bossBar', '--v', (b.hp / b.max).toFixed(3));
    const W = innerWidth, H = innerHeight, m = 46, my = 104;
    // point at the nearest core only
    let near = -1, nd = 1e9; g.cores.forEach((c, i) => { const d = Math.hypot(SITES[i].x - p.x, SITES[i].z - p.z); if (c.at === 'site' && d < nd) { nd = d; near = i; } });
    this.marks.forEach((el, i) => {
      const ship = i === 5, on = g.playing && (ship ? g.phase === 'board' : g.cores[i].at === 'site' && i === near); el.style.display = on ? '' : 'none'; if (!on) return;
      const x = ship ? 0 : SITES[i].x, z = ship ? 0 : SITES[i].z, d = Math.hypot(x - p.x, z - p.z); v.set(x, ship ? 11 : 6, z).project(this.camera); let sx = v.x, sy = v.y; const k = Math.max(Math.abs(sx) / (1 - 2 * m / W), Math.abs(sy) / (1 - 2 * my / H)), off = k > 1; if (off) { sx /= k; sy /= k; }
      el.style.transform = `translate(${(sx * .5 + .5) * W}px,${(-sy * .5 + .5) * H}px)`; el.firstChild.style.transform = off ? `rotate(${Math.atan2(-v.y * H, v.x * W)}rad)` : 'rotate(1.5708rad)'; el.lastChild.textContent = `${Math.round(d)} m`; el.style.opacity = d < 14 ? 0 : 1;
    });
  }
}
