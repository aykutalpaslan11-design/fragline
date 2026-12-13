// HUD: health/armor/ammo/money, timer + score, killfeed, radar, scoreboard, buy menu, messages.
import { WEAPONS, GEAR, BUY_LAYOUT, TEAM_NAMES } from '../data/weapons.js';
import { renderRadar } from '../render/maps.js';
import { fmtTime, escapeHtml } from '../util.js';
import { settings, drawCrosshair, keyName } from '../settings.js';
import { BADGES, TITLES } from '../data/progression.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(game) {
    this.g = game;
    this.el = {
      money: $('hud-money').querySelector('span'), hp: $('hud-hp'), ar: $('hud-armor'), mag: $('hud-mag'), res: $('hud-reserve'), wname: $('hud-weapon-name'),
      slots: $('hud-slots'), timer: $('hud-timer'), sT: $('score-T'), sCT: $('score-CT'), aT: $('alive-T'), aCT: $('alive-CT'), kf: $('killfeed'),
      msg: $('hud-center-msg'), sub: $('hud-sub-msg'), prog: $('hud-progress'), progLbl: $('hud-progress-lbl'), progFill: $('hud-progress-fill'),
      bomb: $('hud-bomb'), scope: $('scope-overlay'), flash: $('flash-overlay'), vign: $('damage-vignette'), spec: $('spectate-info'), fps: $('fps'), net: $('net-info'),
      xh: $('crosshair'), radar: $('radar'), hitdirs: $('hit-dirs'), buy: $('buy-menu'), sb: $('scoreboard'),
    };
    this.radar = renderRadar(game.world.map, 200);
    this.msgUntil = 0; this.subUntil = 0; this.last = {};
    this.xhSpread = -1;
    this.el.fps.classList.toggle('hidden', !settings.showFps);
    this.el.kf.innerHTML = '';
    this.el.msg.textContent = ''; this.el.sub.textContent = '';
    this.el.buy.classList.add('hidden'); this.el.sb.classList.add('hidden');
    this.radarT = 0;
  }
  settingsChanged() { this.el.fps.classList.toggle('hidden', !settings.showFps); this.xhSpread = -1; }
  set(k, el, v) { if (this.last[k] !== v) { this.last[k] = v; el.textContent = v; } }
  message(text, sub = '', dur = 3, color = '#fff') {
    this.el.msg.textContent = text; this.el.msg.style.color = color; this.msgUntil = performance.now() + dur * 1000;
    this.el.sub.textContent = sub; this.subUntil = this.msgUntil;
  }
  killfeed(e) {
    const w = this.g.world;
    const k = w.players.get(e.killer), v = w.players.get(e.victim);
    const cls = (p) => (w.cfg.mode === 'dm' ? 'ffa' : p?.team === 'T' ? 't' : 'ct');
    const div = document.createElement('div');
    div.className = 'kf' + ((e.killer === this.g.localId || e.victim === this.g.localId) ? ' me' : '');
    const wname = e.weapon === 'c4' ? 'bomb' : WEAPONS[e.weapon]?.name || e.weapon;
    div.innerHTML = (k && k !== v ? `<span class="${cls(k)}">${escapeHtml(k.name)}</span>` : '') +
      `<span class="w">[${escapeHtml(wname)}]</span>${e.headshot ? '<span class="hs">◉</span>' : ''}<span class="${cls(v)}">${escapeHtml(v?.name || '?')}</span>`;
    this.el.kf.prepend(div);
    while (this.el.kf.children.length > 6) this.el.kf.lastChild.remove();
    setTimeout(() => div.remove(), 7000);
  }
  note(text) {
    const div = document.createElement('div'); div.className = 'kf'; div.innerHTML = `<span class="w">${escapeHtml(text)}</span>`;
    this.el.kf.prepend(div); setTimeout(() => div.remove(), 5000);
  }
  hitDir(angle) {
    const d = document.createElement('div'); d.className = 'hitdir'; d.style.transform = `rotate(${angle}rad)`;
    this.el.hitdirs.appendChild(d); setTimeout(() => d.remove(), 1000);
  }
  update(dt, st) {
    const g = this.g, w = g.world, me = g.me, E = this.el;
    const now = performance.now();
    if (now > this.msgUntil && E.msg.textContent) { E.msg.textContent = ''; E.sub.textContent = ''; }
    // spectating / alive
    const target = g.viewTarget;
    const p = target || me;
    if (p) {
      this.set('hp', E.hp, p.alive ? p.health : 0);
      E.hp.parentElement.classList.toggle('low', p.health <= 25);
      this.set('ar', E.ar, p.armor + (p.helmet ? '⛑' : ''));
      const wid = p === me ? w.weaponId(p) : (p.netWeapon || w.weaponId(p));
      this.set('wn', E.wname, WEAPONS[wid]?.name || '');
      const a0 = p.inv ? w.ammo(p) : null, a = a0 && a0.mag != null ? a0 : null;
      this.set('mag', E.mag, a ? a.mag : wid === 'knife' ? '' : wid ? '1' : '');
      this.set('res', E.res, a ? a.reserve : '');
      E.res.parentElement.style.display = a ? '' : 'none';
    }
    if (me) this.set('money', E.money, w.cfg.mode === 'dm' ? '∞' : me.money);
    const slots = me ? ['primary', 'secondary', 'melee', 'grenade', 'bomb'].map((s, i) => {
      const has = s === 'melee' || (s === 'primary' && me.inv.primary) || (s === 'secondary' && me.inv.secondary) || (s === 'grenade' && me.inv.grenades.length) || (s === 'bomb' && me.inv.bomb);
      return has ? `<span class="${me.active === s ? 'on' : ''}">${i + 1}</span>` : '';
    }).join('') : '';
    if (this.last.slots !== slots) { this.last.slots = slots; E.slots.innerHTML = slots; }
    // timer / score
    let tleft = w.phaseEnd - w.time;
    const bombLive = w.bomb && w.bomb.state === 'planted' && w.phase === 'planted';
    if (bombLive) tleft = w.bomb.explodeAt - w.time;
    E.timer.classList.toggle('bomb', !!bombLive);
    this.set('timer', E.timer, w.phase === 'waiting' ? '--:--' : bombLive ? '💣' + Math.ceil(Math.max(0, tleft)) : fmtTime(tleft));
    if (w.cfg.mode === 'dm') {
      const sorted = [...w.players.values()].sort((a, b) => b.kills - a.kills);
      this.set('sT', E.sT, me ? me.kills : 0); this.set('sCT', E.sCT, sorted[0] ? sorted[0].kills : 0);
      E.sT.title = 'You'; E.sCT.title = 'Leader';
    } else { this.set('sT', E.sT, w.score.T); this.set('sCT', E.sCT, w.score.CT); }
    if (w.cfg.mode !== 'dm') {
      const icons = (team) => [...w.players.values()].filter((q) => q.team === team).map((q) => `<i class="${q.alive ? '' : 'dead'}"></i>`).join('');
      const iT = icons('T'), iC = icons('CT');
      if (this.last.iT !== iT) { this.last.iT = iT; E.aT.innerHTML = iT; }
      if (this.last.iC !== iC) { this.last.iC = iC; E.aCT.innerHTML = iC; }
    }
    // progress (plant / defuse)
    const prog = me && me.alive ? (me.planting ? [me.planting / w.cfg.plantTime, 'Planting bomb…'] : me.defusing ? [me.defusing / (me.defuser ? w.cfg.kitTime : w.cfg.defuseTime), 'Defusing bomb…'] : me.progress ? [me.progress / (me.team === 'T' ? w.cfg.plantTime : me.defuser ? w.cfg.kitTime : w.cfg.defuseTime), me.team === 'T' ? 'Planting bomb…' : 'Defusing bomb…'] : null) : null;
    E.prog.classList.toggle('hidden', !prog);
    if (prog) { E.progFill.style.width = Math.min(100, prog[0] * 100) + '%'; this.set('progl', E.progLbl, prog[1]); }
    E.bomb.classList.toggle('hidden', !(me && me.inv.bomb));
    // hint to plant
    if (me && me.alive && me.inv.bomb && w.phase === 'live' && w.map.inSite(me.pos.x, me.pos.z) && !prog && now > this.msgUntil) { E.sub.textContent = 'Hold E to plant the bomb'; }
    if (me && me.alive && me.team === 'CT' && w.bomb?.state === 'planted' && w.bomb.pos && Math.hypot(me.pos.x - w.bomb.pos[0], me.pos.z - w.bomb.pos[2]) < 1.6 && !prog && now > this.msgUntil) { E.sub.textContent = me.defuser ? 'Hold E to defuse (kit: 5s)' : 'Hold E to defuse (10s)'; }
    // scope / flash / vignette
    E.scope.classList.toggle('hidden', !(st.scoped && p === me));
    E.flash.style.opacity = st.flash.toFixed(3);
    E.vign.style.boxShadow = `inset 0 0 160px rgba(200,0,0,${(st.hurt * 0.7).toFixed(2)})`;
    // crosshair
    const spread = st.spread;
    const show = !st.scoped && !st.hidden && me && me.alive;
    E.xh.style.display = show ? '' : 'none';
    if (show && Math.abs(spread - this.xhSpread) > 0.4) { this.xhSpread = spread; drawCrosshair(E.xh, settings.xh, spread); }
    // spectate
    if (!me || !me.alive) {
      E.spec.classList.remove('hidden');
      const k = me && me.killedBy ? w.players.get(me.killedBy) : null;
      const left = w.cfg.mode === 'dm' && me?.respawnAt ? `Respawning in ${Math.max(0, Math.ceil(me.respawnAt - w.time))}…` : '';
      const html = `${target ? `Spectating <b>${escapeHtml(target.name)}</b>` : ''}${k ? `<br><small>Killed by ${escapeHtml(k.name)}${k.health != null ? ` (${k.health} HP left)` : ''}</small>` : ''}${left ? '<br>' + left : ''}${target ? `<br><small>Click: next player · ${escapeHtml(keyName(settings.binds.jump[0]))}: ${g.specFirst ? 'third' : 'first'} person</small>` : ''}`;
      if (this.last.spec !== html) { this.last.spec = html; E.spec.innerHTML = html; }
    } else E.spec.classList.add('hidden');
    if (settings.showFps) this.set('fps', E.fps, `${st.fps} fps` + (g.showPos && me ? `  pos ${me.pos.x.toFixed(1)} ${me.pos.y.toFixed(1)} ${me.pos.z.toFixed(1)}  speed ${Math.hypot(me.vel.x, me.vel.z).toFixed(1)}` : ''));
    if (g.net) { E.net.classList.remove('hidden'); this.set('net', E.net, g.net.statusText()); }
    // radar at 15 Hz
    this.radarT -= dt;
    if (this.radarT <= 0) { this.radarT = 1 / 15; this.drawRadar(); }
    if (!E.sb.classList.contains('hidden')) this.renderScoreboard();
  }
  drawRadar() {
    const g = this.g, w = g.world, c = this.el.radar.getContext('2d'), R = this.radar;
    const me = g.me, center = g.viewTarget || me;
    c.clearRect(0, 0, 200, 200);
    c.save();
    // rotate so the player always faces up
    c.translate(100, 100);
    if (center) {
      const yaw = center === me ? me.yaw : center.yaw;
      c.rotate(yaw);
      const [cx, cy] = this.toRadar(center.pos.x, center.pos.z);
      c.scale(1.6, 1.6);
      c.translate(-cx, -cy);
    } else c.translate(-100, -100);
    c.globalAlpha = 0.9; c.drawImage(R.canvas, 0, 0); c.globalAlpha = 1;
    // players
    for (const p of w.players.values()) {
      if (!p.alive) continue;
      const friendly = me && w.cfg.mode !== 'dm' && p.team === me.team;
      const spotted = p === me || friendly || (me && me.alive && g.spotted.has(p.id));
      if (!spotted) continue;
      const pos = p === me || g.role !== 'client' ? p.pos : (p.rpos || p.pos);
      const [x, y] = this.toRadar(pos.x, pos.z);
      c.fillStyle = p === me ? '#fff' : friendly ? (p.team === 'T' ? '#e3a64b' : '#6aa7e8') : '#ff4040';
      c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill();
      c.strokeStyle = c.fillStyle; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x, y); c.lineTo(x - Math.sin(p.yaw) * 6, y - Math.cos(p.yaw) * 6); c.stroke();
    }
    const b = w.bomb;
    if (b && b.pos && (b.state !== 'dropped' || !me || me.team === 'T')) { const [x, y] = this.toRadar(b.pos[0], b.pos[2]); c.fillStyle = b.state === 'planted' ? '#ff3030' : '#ffb347'; c.fillRect(x - 3, y - 3, 6, 6); }
    c.restore();
  }
  toRadar(x, z) {
    const m = this.g.world.map, R = this.radar;
    return [R.offX + ((x - m.ox) / m.cell) * R.scale, R.offY + ((z - m.oz) / m.cell) * R.scale];
  }
  // ------------------------------------------------------------ scoreboard
  showScoreboard(on) { this.el.sb.classList.toggle('hidden', !on); if (on) this.renderScoreboard(); }
  renderScoreboard() {
    const g = this.g, w = g.world;
    const row = (p) => {
      const hsp = p.kills ? Math.round((p.hs / p.kills) * 100) : 0;
      const badge = BADGES[p.badge]?.icon || '';
      const money = w.cfg.mode === 'defuse' && g.me && (p.team === g.me.team) ? `$${p.money}` : '';
      return `<tr class="${p.alive ? '' : 'dead'} ${p.id === g.localId ? 'me' : ''}"><td><span class="lvl">${p.level}</span>${escapeHtml(p.name)} ${badge}<span class="ttl">${escapeHtml(TITLES[p.title]?.name || '')}</span>${p.isBot ? ' <small style="color:#8b97a8">BOT</small>' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.assists}</td><td>${hsp}%</td><td>${p.mvps ? '★' + p.mvps : ''}</td><td>${money}</td></tr>`;
    };
    const head = '<tr><th>Player</th><th>K</th><th>D</th><th>A</th><th>HS%</th><th>MVP</th><th></th></tr>';
    let html = '<div class="sb">';
    if (w.cfg.mode === 'dm') {
      html += `<div class="team-h">Deathmatch</div><table>${head}${[...w.players.values()].sort((a, b) => b.kills - a.kills).map(row).join('')}</table>`;
    } else {
      for (const t of ['CT', 'T']) {
        const list = [...w.players.values()].filter((p) => p.team === t).sort((a, b) => b.kills - a.kills);
        html += `<div class="team-h ${t}">${TEAM_NAMES[t]} — ${w.score[t]}</div><table>${head}${list.map(row).join('')}</table>`;
      }
    }
    html += '</div>';
    if (this.last.sbhtml !== html) { this.last.sbhtml = html; this.el.sb.innerHTML = html; }
  }
  // ------------------------------------------------------------ buy menu
  toggleBuy(force) {
    const open = force ?? this.el.buy.classList.contains('hidden');
    this.el.buy.classList.toggle('hidden', !open);
    if (open) this.renderBuy();
    return open;
  }
  renderBuy() {
    const g = this.g, w = g.world, me = g.me;
    if (!me) return;
    const dm = w.cfg.mode === 'dm';
    const can = w.canBuy(me) || g.role === 'client';
    let html = `<div class="buy-box"><div class="buy-head"><div><b style="font-size:20px;letter-spacing:.1em">BUY MENU</b><div class="hint">${dm ? 'Deathmatch: everything is free.' : can ? 'Buy time is running.' : 'You can only buy in your spawn during buy time.'}</div></div><div class="money">${dm ? 'FREE' : '$' + me.money}</div></div><div class="buy-cols">`;
    for (const col of BUY_LAYOUT) {
      html += `<div class="buy-col"><h4>${col.title}</h4>`;
      for (const id of col.items) {
        const it = WEAPONS[id] || GEAR[id];
        if (dm && (GEAR[id] || it.slot === 'grenade')) continue;
        const team = it.team;
        if (team && team !== me.team && !dm) continue;
        let price = dm ? 0 : it.price;
        if (id === 'helmet' && me.armor >= 100 && !me.helmet) price = 350;
        const owned = me.inv.primary?.id === id || me.inv.secondary?.id === id || me.inv.grenades.includes(id) || (id === 'kevlar' && me.armor >= 100) || (id === 'helmet' && me.helmet) || (id === 'defuser' && me.defuser);
        const afford = dm || me.money >= price;
        html += `<button class="buy-item ${afford ? '' : 'no'} ${owned ? 'owned' : ''}" data-buy="${id}"><b>${it.name}</b><span>${dm ? 'Free' : '$' + price}</span>${it.dmg ? `<i>${it.dmg} dmg · ${it.mag} rds</i>` : ''}</button>`;
      }
      html += '</div>';
    }
    html += '</div><div class="hint" style="margin-top:8px">Press B or Esc to close.</div></div>';
    this.el.buy.innerHTML = html;
    this.el.buy.querySelectorAll('[data-buy]').forEach((b) => b.onclick = () => { g.buy(b.dataset.buy); setTimeout(() => this.renderBuy(), 60); });
  }
}
