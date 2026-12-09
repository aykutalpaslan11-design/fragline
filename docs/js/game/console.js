// CS-style developer console: ~ (or F2) opens it. Settings commands work everywhere; cheats only in
// your own bot matches after "sv_cheats 1" (like CS).
import { settings, saveSettings, setBind, codeFromName, keyName, resetBinds, ACTIONS } from '../settings.js';
import { WEAPONS } from '../data/weapons.js';
import * as audio from '../audio.js';
import { escapeHtml } from '../util.js';

const $ = (id) => document.getElementById(id);
const LOG = [];            // survives between matches
const HISTORY = [];
// CS command names -> our action names
const ALIAS = {
  '+forward': 'forward', '+back': 'back', '+moveleft': 'left', '+moveright': 'right', '+jump': 'jump', '+duck': 'crouch', '+speed': 'walk',
  '+attack': 'attack', '+attack2': 'attack2', '+reload': 'reload', '+use': 'use', '+lookatweapon': 'inspect', drop: 'drop', lastinv: 'last',
  slot1: 'slot1', slot2: 'slot2', slot3: 'slot3', slot4: 'slot4', slot5: 'slot5', invnext: 'nextweapon', invprev: 'prevweapon',
  buymenu: 'buy', '+showscores': 'scores', toggleconsole: 'console',
};
const actionName = (s) => { s = String(s || '').toLowerCase(); return ALIAS[s] || (ACTIONS.some((a) => a[0] === s) ? s : null); };

export class DevConsole {
  constructor(game) {
    this.g = game; this.open = false; this.hi = HISTORY.length;
    this.el = $('dev-console'); this.logEl = $('con-log'); this.input = $('con-input');
    this.onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const line = this.input.value.trim(); this.input.value = ''; if (line) { HISTORY.push(line); this.hi = HISTORY.length; this.run(line); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (this.hi > 0) this.input.value = HISTORY[--this.hi] || ''; }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.hi = Math.min(HISTORY.length, this.hi + 1); this.input.value = HISTORY[this.hi] || ''; }
      else if (e.key === 'Tab') { e.preventDefault(); this.complete(); }
      else if (e.key === 'Escape' || e.code === 'Backquote' || e.code === 'F2') { e.preventDefault(); this.toggle(false); }
    };
    this.input.addEventListener('keydown', this.onKey);
    this.redraw();
    if (!LOG.length) this.print('FRAGLINE developer console. Type <b>help</b> for commands.', 'sys');
  }
  detach() { this.input.removeEventListener('keydown', this.onKey); }
  toggle(on, quiet) {
    if (on === this.open) return;
    this.open = on;
    this.el.classList.toggle('hidden', !on);
    if (on) {
      this.g.releaseAll(); document.exitPointerLock();
      $('pause-menu').classList.add('hidden'); $('click-to-play').classList.add('hidden');
      setTimeout(() => this.input.focus(), 0);
      this.redraw();
    } else {
      this.input.blur();
      if (!quiet && this.g.running && !this.g.ended) this.g.lock();
    }
  }
  print(html, cls = '') { LOG.push({ html, cls }); if (LOG.length > 300) LOG.splice(0, LOG.length - 300); this.redraw(); }
  redraw() { if (!this.logEl) return; this.logEl.innerHTML = LOG.map((l) => `<div class="${l.cls}">${l.html}</div>`).join(''); this.logEl.scrollTop = this.logEl.scrollHeight; }
  complete() {
    const v = this.input.value.trim().toLowerCase(); if (!v) return;
    const names = Object.keys(this.commands()).filter((n) => n.startsWith(v));
    if (names.length === 1) this.input.value = names[0] + ' ';
    else if (names.length) this.print(names.join('  '), 'dim');
  }
  run(line) {
    this.print(`] ${escapeHtml(line)}`, 'cmd');
    for (const part of line.split(';')) {
      const args = part.trim().match(/"[^"]*"|\S+/g)?.map((a) => a.replace(/^"|"$/g, '')) || [];
      if (!args.length) continue;
      const name = args.shift().toLowerCase();
      const c = this.commands()[name];
      if (!c) { this.print(`Unknown command "${escapeHtml(name)}". Type help.`, 'err'); continue; }
      const g = this.g;
      if (c.cheat && !(g.role === 'local' && g.cheats)) { this.print(g.role === 'local' ? `${name} needs sv_cheats 1` : `${name} only works in bot matches (sv_cheats)`, 'err'); continue; }
      try { const out = c.run(args); if (out != null) this.print(escapeHtml(String(out))); } catch (e) { this.print(escapeHtml(e.message || String(e)), 'err'); }
    }
  }
  setting(key, args, min, max, fmt = (v) => v, after) {
    if (!args.length) return `${key} = ${fmt(settings[key])}`;
    const v = Math.min(max, Math.max(min, parseFloat(args[0])));
    if (!isFinite(v)) throw new Error('needs a number');
    settings[key] = v; saveSettings(); after?.(v); this.g.settingsChanged?.(key);
    return `${key} = ${fmt(v)}`;
  }
  commands() {
    const g = this.g, w = g.world, me = () => g.me;
    const bool = (a) => a[0] === '1' || a[0] === 'true' || a[0] === 'on';
    const xh = (k, a, min, max) => { if (!a.length) return `${k} = ${settings.xh[k]}`; settings.xh[k] = Math.min(max, Math.max(min, parseFloat(a[0]))); saveSettings(); g.settingsChanged?.('xh'); return `${k} = ${settings.xh[k]}`; };
    return {
      help: { help: 'list commands', run: () => { const c = this.commands(); this.print(Object.entries(c).map(([n, x]) => `<b>${n}</b>${x.cheat ? ' <span class="cheat">cheat</span>' : ''} — ${escapeHtml(x.help)}`).join('<br>'), 'dim'); } },
      cmdlist: { help: 'same as help', run: () => this.commands().help.run([]) },
      clear: { help: 'clear the console', run: () => { LOG.length = 0; this.redraw(); } },
      echo: { help: 'print text', run: (a) => a.join(' ') },
      sensitivity: { help: 'mouse sensitivity (0.2-6)', run: (a) => this.setting('sens', a, 0.2, 6, (v) => (+v).toFixed(2)) },
      fov_desired: { help: 'field of view (60-95)', run: (a) => this.setting('fov', a, 60, 95) },
      viewmodel_fov: { help: 'weapon field of view (45-75)', run: (a) => this.setting('vmFov', a, 45, 75) },
      volume: { help: 'master volume (0-1)', run: (a) => this.setting('volume', a, 0, 1, (v) => v, (v) => audio.setVolume(v)) },
      r_renderscale: { help: 'render scale (0.5-1), lower = more FPS', run: (a) => this.setting('renderScale', a, 0.5, 1) },
      cl_bob: { help: 'weapon bobbing 0/1', run: (a) => { if (a.length) { settings.bob = bool(a); saveSettings(); } return `cl_bob = ${settings.bob ? 1 : 0}`; } },
      cl_showfps: { help: 'show FPS 0/1', run: (a) => { if (a.length) { settings.showFps = bool(a); saveSettings(); g.settingsChanged?.('showFps'); } return `cl_showfps = ${settings.showFps ? 1 : 0}`; } },
      net_graph: { help: 'show FPS + ping 0/1', run: (a) => this.commands().cl_showfps.run(a) },
      cl_showpos: { help: 'show position and speed 0/1', run: (a) => { g.showPos = bool(a); if (g.showPos && !settings.showFps) { settings.showFps = true; g.settingsChanged?.('showFps'); } return `cl_showpos = ${g.showPos ? 1 : 0}`; } },
      cl_crosshairsize: { help: 'crosshair length', run: (a) => xh('size', a, 1, 14) },
      cl_crosshairgap: { help: 'crosshair gap', run: (a) => xh('gap', a, -2, 10) },
      cl_crosshairthickness: { help: 'crosshair thickness', run: (a) => xh('thick', a, 0.5, 5) },
      cl_crosshairdot: { help: 'crosshair dot 0/1', run: (a) => { if (a.length) { settings.xh.dot = bool(a); saveSettings(); g.settingsChanged?.('xh'); } return `cl_crosshairdot = ${settings.xh.dot ? 1 : 0}`; } },
      cl_crosshaircolor: { help: 'crosshair colour, e.g. #00ff00', run: (a) => { if (a.length) { if (!/^#?[0-9a-f]{6}$/i.test(a[0])) throw new Error('use a hex colour like #00ff00'); settings.xh.color = a[0].startsWith('#') ? a[0] : '#' + a[0]; saveSettings(); g.settingsChanged?.('xh'); } return `cl_crosshaircolor = ${settings.xh.color}`; } },
      bind: {
        help: 'bind <key> <action>, e.g. bind mwheeldown +jump', run: (a) => {
          if (!a.length) throw new Error('usage: bind <key> <action>');
          const code = codeFromName(a[0]); if (!code) throw new Error(`unknown key "${a[0]}"`);
          if (a.length === 1) { const acts = Object.entries(settings.binds).filter(([, k]) => k.includes(code)).map(([n]) => n); return `${a[0]} = ${acts.join(', ') || '(nothing)'}`; }
          const act = actionName(a[1]); if (!act) throw new Error(`unknown action "${a[1]}" (try +jump, +attack, slot1, invnext…)`);
          const keys = settings.binds[act];
          setBind(act, keys[0] && keys[1] ? 1 : keys[0] ? 1 : 0, code);
          return `${keyName(code)} -> ${act}`;
        },
      },
      unbind: { help: 'unbind <key>', run: (a) => { const code = codeFromName(a[0]); if (!code) throw new Error('usage: unbind <key>'); for (const k of Object.values(settings.binds)) for (let i = 0; i < 2; i++) if (k[i] === code) k[i] = ''; saveSettings(); return `${keyName(code)} unbound`; } },
      unbindall: { help: 'reset every key to the defaults', run: () => { resetBinds(); return 'keybinds reset to defaults'; } },
      binds: { help: 'list keybinds', run: () => { this.print(ACTIONS.map(([n, l]) => `${escapeHtml(l)}: <b>${escapeHtml(keyName(settings.binds[n][0]))}</b>${settings.binds[n][1] ? ' / <b>' + escapeHtml(keyName(settings.binds[n][1])) + '</b>' : ''}`).join('<br>'), 'dim'); } },
      status: { help: 'players in the match', run: () => { this.print([...w.players.values()].map((p) => `${escapeHtml(p.name)} · ${p.team} · ${p.alive ? p.health + ' hp' : 'dead'}${p.isBot ? ' · bot' : ''}`).join('<br>'), 'dim'); return `map ${w.map.def.name} · round ${w.round || 1} · ${g.role === 'local' ? 'offline' : g.role}`; } },
      disconnect: { help: 'leave the match', run: () => { this.toggle(false, true); g.leave(); } },
      quit: { help: 'leave the match', run: () => this.commands().disconnect.run([]) },
      sv_cheats: { help: 'allow cheats in your bot match 0/1', run: (a) => { if (g.role !== 'local') throw new Error('sv_cheats only works in bot matches'); if (a.length) g.cheats = bool(a); return `sv_cheats = ${g.cheats ? 1 : 0}`; } },
      god: { help: 'you take no damage', cheat: true, run: () => { const m = me(); m.god = !m.god; return `god mode ${m.god ? 'ON' : 'OFF'}`; } },
      give: { help: 'give <weapon> (ak47, m4a1, awm, deagle, he, flash, smoke…)', cheat: true, run: (a) => { const id = (a[0] || '').replace(/^weapon_/, ''); if (!WEAPONS[id] || ['knife', 'c4', 'kevlar', 'helmet', 'defuser'].includes(id)) throw new Error('unknown weapon: ' + Object.keys(WEAPONS).filter((k) => WEAPONS[k].slot && k !== 'knife' && k !== 'c4').join(', ')); w.give(me(), id); w.switchSlot(me(), WEAPONS[id].slot); return `gave ${WEAPONS[id].name}`; } },
      impulse: { help: 'impulse 101 = $16000', cheat: true, run: (a) => { if (a[0] !== '101') throw new Error('only impulse 101'); me().money = 16000; return '$16000'; } },
      sv_infinite_ammo: { help: 'never run out of ammo 0/1', cheat: true, run: (a) => { g.infiniteAmmo = bool(a); return `sv_infinite_ammo = ${g.infiniteAmmo ? 1 : 0}`; } },
      kill: { help: 'kill yourself', run: () => { const m = me(); if (g.role === 'client') throw new Error('not in online matches'); if (m?.alive) w.damage(m, null, 999, { part: 'chest', weapon: 'suicide', pen: 1 }); } },
      bot_kick: { help: 'remove all bots', cheat: true, run: () => { const ids = [...w.players.values()].filter((p) => p.isBot).map((p) => p.id); ids.forEach((id) => w.removePlayer(id)); return `kicked ${ids.length} bots`; } },
      bot_add_t: { help: 'add a bot to the attackers', cheat: true, run: () => this.addBot('T') },
      bot_add_ct: { help: 'add a bot to the defenders', cheat: true, run: () => this.addBot('CT') },
      bot_add: { help: 'add a bot to the smaller team', cheat: true, run: () => { const n = { T: 0, CT: 0 }; for (const p of w.players.values()) n[p.team] = (n[p.team] || 0) + 1; return this.addBot(w.cfg.mode === 'dm' ? 'FFA' : n.T <= n.CT ? 'T' : 'CT'); } },
      bot_stop: { help: 'freeze the bots 0/1', cheat: true, run: (a) => { w.botsStopped = bool(a); return `bot_stop = ${w.botsStopped ? 1 : 0}`; } },
      mp_restartgame: { help: 'restart the match', cheat: true, run: () => { w.score = { T: 0, CT: 0 }; w.round = 0; w.loss = { T: 0, CT: 0 }; for (const p of w.players.values()) { p.money = 800; p.inv = { primary: null, secondary: null, grenades: [], bomb: false }; } w.start(); return 'match restarted'; } },
    };
  }
  addBot(team) {
    const w = this.g.world;
    const id = 'cbot' + Math.random().toString(36).slice(2, 7);
    const names = ['Viper', 'Nomad', 'Rook', 'Saber', 'Jinx', 'Talon', 'Moss', 'Echo', 'Drift', 'Brick'];
    w.addPlayer({ id, name: names[Math.floor(Math.random() * names.length)] + ' (bot)', team, isBot: true, level: 1, skins: {} });
    return `added a bot to ${team} (spawns next round)`;
  }
}
