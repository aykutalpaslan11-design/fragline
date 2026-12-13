// Authoritative game simulation: players, weapons, rounds, economy, bomb, grenades.
// role: 'local' (offline vs bots), 'host' (runs the match for everyone), 'client' (mirrors the host).
import { WEAPONS, GEAR, MOVE, ECON, recoilAt } from '../data/weapons.js';
import { createMapData } from '../render/maps.js';
import { movePlayer, raycastMap, rayPlayer, hasLOS, forwardVec, raySphereT } from './physics.js';
import { BotBrain } from './bots.js';
import { DEG, clamp, rand, pick } from '../util.js';

export function matchConfig(o) {
  const size = o.teamSize || 1;
  const mode = o.mode || 'defuse';
  const cfg = {
    mode, mapId: o.mapId || 'dunebreak', teamSize: size, difficulty: o.difficulty || 'normal',
    freezeTime: o.online ? 8 : 6, roundTime: 115, bombTime: 40, plantTime: 3.2, defuseTime: 10, kitTime: 5, roundEndTime: 5,
    roundsToWin: size <= 2 ? 7 : 9, halfAt: size <= 2 ? 6 : 8,
    dmTime: 360, dmKills: 25, online: !!o.online,
  };
  cfg.maxRounds = cfg.halfAt * 2;
  return cfg;
}

const SLOTS = ['primary', 'secondary', 'melee', 'grenade', 'bomb'];

export class World {
  constructor(cfg, role = 'local') {
    this.cfg = cfg; this.role = role;
    this.map = createMapData(cfg.mapId);
    this.players = new Map();
    this.bots = new Map();
    this.time = 0; this.phase = 'waiting'; this.phaseEnd = 0; this.buyEnd = 0;
    this.round = 0; this.score = { T: 0, CT: 0 }; this.loss = { T: 0, CT: 0 };
    this.bomb = null; this.projectiles = []; this.smokes = []; this.events = []; this.outbox = [];
    this.history = []; this.winner = null; this.localId = null;
    this.nextProjId = 1;
  }
  emit(type, data = {}) { this.events.push({ type, ...data, t: this.time }); }

  addPlayer(o) {
    const p = {
      id: o.id, name: o.name || 'Player', team: o.team, isBot: !!o.isBot, remote: !!o.remote,
      level: o.level || 1, title: o.title || '', badge: o.badge || '', skins: o.skins || {},
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, onGround: true, ducked: false, crouchAmt: 0, height: MOVE.standHeight, jumpHeld: false,
      alive: false, health: 100, armor: 0, helmet: false, defuser: false, money: ECON.start,
      inv: { primary: null, secondary: null, grenades: [], bomb: false }, active: 'secondary', lastSlot: 'melee',
      drawEnd: 0, reloadEnd: 0, nextFire: 0, recoilIdx: 0, lastShot: -9, inaccAdd: 0, scoped: 0, rezoomAt: 0, rezoomLvl: 0,
      attackHeld: false, attack2Held: false, useHeld: false, planting: 0, defusing: 0,
      kills: 0, deaths: 0, assists: 0, hs: 0, dmgTo: {}, roundKills: 0, mvps: 0, damage: 0,
      cmd: { fwd: 0, side: 0, yaw: 0, pitch: 0 }, respawnAt: 0, protectUntil: 0, stepDist: 0, diedAt: 0, killedBy: null,
      flashUntil: 0, flashDur: 0, lastNet: 0, rtt: 0.1, prefPrimary: o.prefPrimary || null,
    };
    this.players.set(p.id, p);
    if (p.isBot && this.role !== 'client') this.bots.set(p.id, new BotBrain(this, p, this.cfg.difficulty));
    return p;
  }
  convertToBot(p) {
    p.remote = false; p.isBot = true; p.name = p.name.replace(/ \(bot\)$/, '') + ' (bot)';
    this.bots.set(p.id, new BotBrain(this, p, this.cfg.difficulty || 'normal'));
  }
  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.bomb && this.bomb.state === 'carried' && this.bomb.carrier === id) this.dropBomb(p);
    this.players.delete(id); this.bots.delete(id);
    this.emit('left', { id, name: p.name });
    this.checkElimination();
  }

  // ------------------------------------------------------------ helpers
  weaponId(p) {
    if (p.active === 'primary') return p.inv.primary?.id || 'knife';
    if (p.active === 'secondary') return p.inv.secondary?.id || 'knife';
    if (p.active === 'grenade') return p.inv.grenades[0] || 'knife';
    if (p.active === 'bomb') return p.inv.bomb ? 'c4' : 'knife';
    return 'knife';
  }
  ammo(p) { return p.active === 'primary' ? p.inv.primary : p.active === 'secondary' ? p.inv.secondary : null; }
  speedOf(p) {
    const w = WEAPONS[this.weaponId(p)];
    return p.scoped && w.scopedSpeed ? w.scopedSpeed : w.speed || 6;
  }
  eye(p) { return [p.pos.x, p.pos.y + (p.ducked ? MOVE.crouchEye : MOVE.standEye) + (MOVE.standEye - MOVE.crouchEye) * 0 , p.pos.z]; }
  enemies(p, q) { return q !== p && (this.cfg.mode === 'dm' || q.team !== p.team); }
  aliveCount(team) { let n = 0; for (const p of this.players.values()) if (p.alive && p.team === team) n++; return n; }
  canBuy(p) {
    if (!p.alive) return false;
    if (this.cfg.mode === 'dm') return true;
    if (!(this.phase === 'freeze' || (this.phase === 'live' && this.time < this.buyEnd))) return false;
    return this.map.inBuyZone(p.team, p.pos.x, p.pos.z);
  }
  give(p, id) {
    const w = WEAPONS[id];
    const entry = { id, mag: w.mag, reserve: w.reserve };
    if (w.slot === 'primary') p.inv.primary = entry;
    else if (w.slot === 'secondary') p.inv.secondary = entry;
    else if (w.slot === 'grenade') { if (!p.inv.grenades.includes(id) && p.inv.grenades.length < 3) p.inv.grenades.push(id); }
  }
  switchSlot(p, slot) {
    if (!p.alive || slot === p.active) return;
    if (slot === 'primary' && !p.inv.primary) return;
    if (slot === 'secondary' && !p.inv.secondary) return;
    if (slot === 'grenade' && !p.inv.grenades.length) return;
    if (slot === 'bomb' && !p.inv.bomb) return;
    p.lastSlot = p.active; p.active = slot;
    p.reloadEnd = 0; p.scoped = 0; p.rezoomAt = 0; p.planting = 0;
    const w = WEAPONS[this.weaponId(p)];
    p.drawEnd = this.time + (w.draw || 0.5);
    p.nextFire = Math.max(p.nextFire, p.drawEnd);
    this.emit('draw', { id: p.id, weapon: w.id });
  }
  bestSlot(p) { return p.inv.primary ? 'primary' : p.inv.secondary ? 'secondary' : 'melee'; }

  // ------------------------------------------------------------ match flow
  start() {
    if (this.cfg.mode === 'dm') {
      this.phase = 'live'; this.phaseEnd = this.time + this.cfg.dmTime;
      for (const p of this.players.values()) this.spawnDM(p, true);
      this.emit('round_start', { round: 1, spawns: this.spawnData() });
    } else this.newRound();
  }
  spawnData() { const s = {}; for (const p of this.players.values()) s[p.id] = [p.pos.x, p.pos.y, p.pos.z, p.yaw]; return s; }

  resetPlayer(p, keep) {
    if (!keep) {
      p.inv = { primary: null, secondary: null, grenades: [], bomb: false };
      p.armor = 0; p.helmet = false; p.defuser = false;
    }
    if (!p.inv.secondary) this.give(p, p.team === 'T' ? 'glock' : 'usp');
    for (const s of ['primary', 'secondary']) if (p.inv[s]) { const w = WEAPONS[p.inv[s].id]; p.inv[s].mag = w.mag; p.inv[s].reserve = w.reserve; }
    p.alive = true; p.health = 100; p.vel = { x: 0, y: 0, z: 0 }; p.ducked = false; p.crouchAmt = 0;
    p.recoilIdx = 0; p.inaccAdd = 0; p.scoped = 0; p.reloadEnd = 0; p.planting = 0; p.defusing = 0; p.flashUntil = 0;
    p.active = this.bestSlot(p); p.lastSlot = 'melee'; p.drawEnd = this.time + 0.3; p.nextFire = 0;
    p.dmgTo = {}; p.roundKills = 0; p.killedBy = null;
  }
  newRound() {
    this.round++;
    this.projectiles = []; this.smokes = [];
    const order = { T: 0, CT: 0 };
    for (const p of this.players.values()) {
      this.resetPlayer(p, p.alive && this.round > 1);
      const list = this.map.spawns[p.team];
      const [cx, cy] = list[order[p.team]++ % list.length];
      const [x, z] = this.map.center(cx, cy);
      p.pos = { x: x + rand(-0.2, 0.2), y: this.map.floorH(cx, cy), z: z + rand(-0.2, 0.2) };
      // face the middle of the map
      p.yaw = Math.atan2(-(0 - p.pos.x), -(0 - p.pos.z)) ; p.pitch = 0;
      p.cmd.yaw = p.yaw; p.cmd.pitch = 0;
    }
    // bomb to a random raider
    const ts = [...this.players.values()].filter((p) => p.team === 'T');
    if (ts.length) { const c = pick(ts); c.inv.bomb = true; this.bomb = { state: 'carried', carrier: c.id }; } else this.bomb = null;
    this.phase = 'freeze'; this.phaseEnd = this.time + this.cfg.freezeTime;
    this.emit('round_start', { round: this.round, spawns: this.spawnData() });
    for (const b of this.bots.values()) b.onRoundStart();
  }
  endRound(winner, reason) {
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd') return;
    this.phase = 'roundEnd'; this.phaseEnd = this.time + this.cfg.roundEndTime;
    this.score[winner]++;
    const loser = winner === 'T' ? 'CT' : 'T';
    const winMoney = reason === 'bomb' ? ECON.winBomb : reason === 'defuse' ? ECON.winDefuse : ECON.winElim;
    const lossMoney = Math.min(ECON.lossMax, ECON.lossBase + ECON.lossStep * this.loss[loser]);
    this.loss[loser] = Math.min(4, this.loss[loser] + 1); this.loss[winner] = Math.max(0, this.loss[winner] - 1);
    const planted = this.bomb && (this.bomb.state === 'planted' || this.bomb.state === 'exploded' || this.bomb.state === 'defused');
    let mvp = null;
    for (const p of this.players.values()) {
      if (p.team === winner) p.money += winMoney;
      else p.money += lossMoney + (p.team === 'T' && planted ? ECON.plantBonus : 0);
      p.money = Math.min(ECON.max, p.money);
      if (p.team === winner && (!mvp || p.roundKills > mvp.roundKills)) mvp = p;
    }
    if (mvp) mvp.mvps++;
    const over = this.score[winner] >= this.cfg.roundsToWin || this.round >= this.cfg.maxRounds;
    this.emit('round_end', { winner, reason, score: { ...this.score }, mvp: mvp?.id, over });
    if (over) this._pendingEnd = true;
  }
  endMatch(winner) {
    this.phase = 'matchEnd'; this.winner = winner;
    this.emit('match_end', { winner, score: { ...this.score } });
  }
  swapTeams() {
    for (const p of this.players.values()) {
      p.team = p.team === 'T' ? 'CT' : 'T';
      p.money = ECON.start; p.alive = false;
      p.inv = { primary: null, secondary: null, grenades: [], bomb: false }; p.armor = 0; p.helmet = false; p.defuser = false;
    }
    this.score = { T: this.score.CT, CT: this.score.T };
    this.loss = { T: 0, CT: 0 };
    this.emit('halftime', { score: { ...this.score } });
  }
  checkElimination() {
    if (this.cfg.mode !== 'defuse' || this.role === 'client') return;
    if (!['live', 'freeze', 'planted'].includes(this.phase)) return;
    const t = this.aliveCount('T'), ct = this.aliveCount('CT');
    const hasT = [...this.players.values()].some((p) => p.team === 'T'), hasCT = [...this.players.values()].some((p) => p.team === 'CT');
    if (this.phase === 'planted') { if (ct === 0 && hasCT) this.endRound('T', 'elim'); return; }
    if (t === 0 && hasT) this.endRound('CT', 'elim');
    else if (ct === 0 && hasCT) this.endRound('T', 'elim');
  }

  // ------------------------------------------------------------ deathmatch
  spawnDM(p, first) {
    const cands = [];
    for (let i = 0; i < 14; i++) cands.push(pick(this.map.floorCells));
    let best = cands[0], bd = -1;
    for (const c of cands) {
      if (!this.map.walkable(c[0], c[1]) || this.map.at(c[0], c[1]) === 'u' && Math.random() < 0.5) continue;
      const [x, z] = this.map.center(c[0], c[1]);
      let d = 999;
      for (const q of this.players.values()) if (q !== p && q.alive) d = Math.min(d, Math.hypot(q.pos.x - x, q.pos.z - z));
      if (d > bd) { bd = d; best = c; }
    }
    p.inv = { primary: null, secondary: null, grenades: [], bomb: false };
    const pref = p.prefPrimary || (p.isBot ? pick(['ak47', 'ak47', 'm4a1', 'm4a1', 'famas', 'mp9', 'awm']) : 'ak47');
    this.give(p, pref); this.give(p, 'deagle');
    this.resetPlayer(p, true);
    p.armor = 100; p.helmet = true;
    const [x, z] = this.map.center(best[0], best[1]);
    p.pos = { x, y: this.map.floorH(best[0], best[1]), z };
    p.yaw = Math.random() * Math.PI * 2; p.cmd.yaw = p.yaw; p.pitch = 0;
    p.protectUntil = this.time + 1.5;
    if (!first) this.emit('respawn', { id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z, p.yaw] });
  }

  // ------------------------------------------------------------ actions (UI / network)
  action(pid, a) {
    const p = this.players.get(pid);
    if (!p) return;
    switch (a.type) {
      case 'slot': if (a.slot === 'grenade' && p.active === 'grenade' && p.inv.grenades.length > 1) { p.inv.grenades.push(p.inv.grenades.shift()); this.emit('draw', { id: p.id, weapon: p.inv.grenades[0] }); } else this.switchSlot(p, a.slot); break;
      case 'last': this.switchSlot(p, p.lastSlot === p.active ? this.bestSlot(p) : p.lastSlot); break;
      case 'buy': this.buy(p, a.item); break;
      case 'drop': if (p.active === 'bomb' && p.inv.bomb) { this.dropBomb(p, true); } break;
      case 'shot': if (this.role === 'host') this.remoteShot(p, a); break;
      case 'knife': if (this.role === 'host' && p.alive) { this.emit('knife', { id: p.id, stab: a.stab, remote: true }); this.resolveKnife(p, !!a.stab); } break;
      case 'throw': if (this.role === 'host') { const i = p.inv.grenades.indexOf(a.g); if (i >= 0) p.inv.grenades.splice(i, 1); this.spawnProjectile(a.g, a.o, a.v, p.id); } break;
    }
  }
  buy(p, item) {
    if (this.role === 'client') { this.outbox.push({ type: 'buy', item }); return; }
    if (!this.canBuy(p)) return;
    const dm = this.cfg.mode === 'dm';
    const w = WEAPONS[item], g = GEAR[item];
    if (w) {
      if (w.team && w.team !== p.team && !dm) return;
      const price = dm ? 0 : w.price;
      if (p.money < price) return;
      if (w.slot === 'grenade') { if (dm || p.inv.grenades.includes(item) || p.inv.grenades.length >= 3) return; }
      if ((w.slot === 'primary' && p.inv.primary?.id === item) || (w.slot === 'secondary' && p.inv.secondary?.id === item)) return;
      p.money -= price;
      this.give(p, item);
      if (dm && w.slot === 'primary') p.prefPrimary = item;
      if (w.slot !== 'grenade') this.switchSlot(p, w.slot);
      this.emit('buy', { id: p.id, item });
    } else if (g && !dm) {
      if (item === 'kevlar') { if (p.armor >= 100 || p.money < g.price) return; p.money -= g.price; p.armor = 100; }
      else if (item === 'helmet') {
        const price = p.armor >= 100 && !p.helmet ? 350 : g.price;
        if (p.helmet && p.armor >= 100) return;
        if (p.money < price) return; p.money -= price; p.armor = 100; p.helmet = true;
      } else if (item === 'defuser') { if (p.team !== 'CT' || p.defuser || p.money < g.price) return; p.money -= g.price; p.defuser = true; }
      this.emit('buy', { id: p.id, item });
    }
  }

  // ------------------------------------------------------------ main step
  step(dt) {
    this.time += dt;
    const t = this.time;
    if (this.role !== 'client') this.stepPhase();
    // bots think
    if (!this.botsStopped) for (const b of this.bots.values()) b.think(dt);
    else for (const b of this.bots.values()) { const c = b.p.cmd; c.fwd = c.side = 0; c.attack = c.attack2 = c.jump = false; }
    for (const p of this.players.values()) {
      if (!p.alive) {
        if (this.cfg.mode === 'dm' && this.role !== 'client' && p.respawnAt && t >= p.respawnAt && this.phase === 'live') { p.respawnAt = 0; this.spawnDM(p); }
        continue;
      }
      const controlled = this.role === 'local' || (this.role === 'host' && !p.remote) || (this.role === 'client' && p.id === this.localId);
      if (controlled) {
        const cmd = p.cmd;
        p.yaw = cmd.yaw; p.pitch = clamp(cmd.pitch, -1.55, 1.55);
        const frozen = this.phase === 'freeze' || p.planting > 0 || p.defusing > 0 || this.phase === 'matchEnd';
        const wasGround = p.onGround;
        movePlayer(p, cmd, dt, this.map, this.speedOf(p), frozen);
        if (p.landed && p.landed > 4) this.emit('sound', { s: 'land', id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z] });
        p.landed = 0;
        if (p.jumped) { p.jumped = false; this.emit('sound', { s: 'jump', id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z] }); }
        const sp = Math.hypot(p.vel.x, p.vel.z);
        if (p.onGround && wasGround && sp > this.speedOf(p) * 0.55 && !cmd.walk && !p.ducked) {
          p.stepDist += sp * dt;
          if (p.stepDist > 2.3) { p.stepDist = 0; this.emit('sound', { s: 'step', id: p.id, pos: [p.pos.x, p.pos.y, p.pos.z] }); }
        }
        p.useHeld = !!cmd.use;
        this.weaponTick(p, cmd, dt);
      }
      if (this.role !== 'client') this.objectiveTick(p, dt);
    }
    if (this.role !== 'client') {
      this.stepProjectiles(dt);
      this.stepBomb(dt);
      if (this.role === 'host') {
        const snap = {}; for (const p of this.players.values()) snap[p.id] = [p.pos.x, p.pos.y, p.pos.z, p.ducked ? 1 : 0, p.alive ? 1 : 0];
        this.history.push({ t, snap }); while (this.history.length && this.history[0].t < t - 1) this.history.shift();
      }
    }
    // smokes expire
    this.smokes = this.smokes.filter((s) => t < s.t0 + s.dur);
  }

  stepPhase() {
    const t = this.time;
    if (this.cfg.mode === 'dm') {
      if (this.phase === 'live') {
        const top = [...this.players.values()].sort((a, b) => b.kills - a.kills)[0];
        if (t >= this.phaseEnd || (top && top.kills >= this.cfg.dmKills)) this.endMatch(top?.id);
      }
      return;
    }
    if (this.phase === 'freeze' && t >= this.phaseEnd) {
      this.phase = 'live'; this.phaseEnd = t + this.cfg.roundTime; this.buyEnd = t + 20;
      this.emit('live');
    } else if (this.phase === 'live' && t >= this.phaseEnd) {
      this.endRound('CT', 'time');
    } else if (this.phase === 'roundEnd' && t >= this.phaseEnd) {
      if (this._pendingEnd) {
        this._pendingEnd = false;
        const w = this.score.T > this.score.CT ? 'T' : this.score.CT > this.score.T ? 'CT' : null;
        this.endMatch(w);
      } else {
        if (this.round === this.cfg.halfAt) this.swapTeams();
        this.newRound();
      }
    }
  }

  // ------------------------------------------------------------ weapons
  inaccuracy(p, w) {
    const sp = w.spread;
    let base = p.scoped && sp.scoped != null ? sp.scoped : p.ducked ? sp.crouch : sp.stand;
    const max = this.speedOf(p);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const mv = clamp((speed - max * 0.34) / (max * 0.66), 0, 1);
    base += sp.move * mv;
    if (!p.onGround) base += sp.air;
    return base + p.inaccAdd;
  }
  weaponTick(p, cmd, dt) {
    const now = this.time;
    const wid = this.weaponId(p), w = WEAPONS[wid];
    const pressed = cmd.attack && !p.attackHeld, pressed2 = cmd.attack2 && !p.attack2Held;
    p.attackHeld = !!cmd.attack; p.attack2Held = !!cmd.attack2;
    if (w.spread) {
      p.inaccAdd = Math.max(0, p.inaccAdd - w.spread.recover * dt);
      if (now - p.lastShot > (60 / w.rpm) * 1.25) p.recoilIdx = Math.max(0, p.recoilIdx - dt * (w.rpm / 60) * 1.1 - dt * 2);
    }
    if (p.rezoomAt && now >= p.rezoomAt) { p.rezoomAt = 0; if (wid === 'awm') p.scoped = p.rezoomLvl; }
    if (p.reloadEnd && now >= p.reloadEnd) {
      p.reloadEnd = 0;
      const a = this.ammo(p);
      if (a) { const need = w.mag - a.mag, take = Math.min(need, a.reserve); a.mag += take; a.reserve -= take; }
    }
    if (cmd.reload && !p.reloadEnd) this.startReload(p);
    if (now < p.drawEnd) return;
    if (w.type === 'knife') {
      if (cmd.attack && now >= p.nextFire) this.knifeAttack(p, false);
      else if (cmd.attack2 && now >= p.nextFire) this.knifeAttack(p, true);
      return;
    }
    if (w.type === 'grenade') { if (pressed || pressed2) this.throwGrenade(p, !pressed); return; }
    if (w.type === 'bomb') { if (cmd.attack) p.useHeld = true; return; }
    if (pressed2 && w.sniper) { p.scoped = (p.scoped + 1) % 3; p.rezoomAt = 0; this.emit('sound', { s: 'zoom', id: p.id }); }
    const want = w.auto ? cmd.attack : pressed;
    if (want && now >= p.nextFire && !p.reloadEnd) {
      const a = this.ammo(p);
      if (!a) return;
      if (a.mag <= 0) {
        if (pressed) this.emit('sound', { s: 'dry', id: p.id });
        if (a.reserve > 0) this.startReload(p);
        p.nextFire = now + 0.25;
        return;
      }
      this.fireGun(p, w, a);
    }
  }
  startReload(p) {
    const a = this.ammo(p), w = WEAPONS[this.weaponId(p)];
    if (!a || a.mag >= w.mag || a.reserve <= 0 || p.reloadEnd) return;
    p.reloadEnd = this.time + w.reload; p.scoped = 0; p.rezoomAt = 0;
    this.emit('reload', { id: p.id, weapon: w.id, dur: w.reload });
  }
  fireGun(p, w, a) {
    const now = this.time;
    a.mag--; p.nextFire = now + 60 / w.rpm; p.lastShot = now;
    const [pp, py] = recoilAt(w, p.recoilIdx);
    p.recoilIdx += 1;
    const inacc = this.inaccuracy(p, w);
    p.inaccAdd += w.spread.add;
    const r = inacc * DEG * Math.sqrt(Math.random()) * 0.7, th = Math.random() * Math.PI * 2;
    const dir = forwardVec(p.yaw - py * DEG + r * Math.cos(th), p.pitch + pp * DEG + r * Math.sin(th));
    const o = this.eye(p);
    if (w.sniper && p.scoped) { p.rezoomLvl = p.scoped; p.scoped = 0; p.rezoomAt = now + 60 / w.rpm * 0.95; }
    this.emit('fire', { id: p.id, weapon: w.id, silenced: !!w.silenced });
    if (this.role === 'client') {
      // show the tracer/impact locally right away; the host decides damage
      const wall = raycastMap(this.map, o[0], o[1], o[2], dir[0], dir[1], dir[2], 200);
      let hitT = Infinity;
      for (const q of this.players.values()) { if (!q.alive || !this.enemies(p, q)) continue; const h = rayPlayer(o, dir, q.pos, q.height || MOVE.standHeight, wall.dist); if (h && h.t < hitT) hitT = h.t; }
      const d = Math.min(hitT, wall.dist);
      this.emit('tracer', { id: p.id, from: o, to: [o[0] + dir[0] * d, o[1] + dir[1] * d, o[2] + dir[2] * d], weapon: w.id });
      if (hitT === Infinity && wall.dist < 200) this.emit('impact', { pos: [o[0] + dir[0] * d, o[1] + dir[1] * d, o[2] + dir[2] * d], normal: wall.normal });
      this.outbox.push({ type: 'shot', o, d: dir, w: w.id });
    } else this.resolveShot(p, o, dir, w);
  }
  remoteShot(p, a) {
    const w = WEAPONS[a.w];
    if (!w || !p.alive || !w.dmg) return;
    // light validation: fire rate
    if (this.time - (p._lastRemoteShot || -9) < (60 / w.rpm) * 0.6) return;
    p._lastRemoteShot = this.time; p.lastShot = this.time;
    const d = a.d, len = Math.hypot(d[0], d[1], d[2]) || 1;
    const dir = [d[0] / len, d[1] / len, d[2] / len];
    const o = [p.pos.x, a.o[1], p.pos.z];
    this.emit('fire', { id: p.id, weapon: w.id, silenced: !!w.silenced, remote: true });
    this.resolveShot(p, o, dir, w, this.time - Math.min(0.25, (p.rtt || 0.1) / 2 + 0.1));
  }
  posAt(q, t) {
    if (t == null || !this.history.length) return { pos: q.pos, h: q.height || MOVE.standHeight, alive: q.alive };
    let best = this.history[this.history.length - 1];
    for (let i = this.history.length - 1; i >= 0; i--) { if (this.history[i].t <= t) { best = this.history[i]; break; } best = this.history[i]; }
    const s = best.snap[q.id];
    if (!s) return { pos: q.pos, h: q.height, alive: q.alive };
    return { pos: { x: s[0], y: s[1], z: s[2] }, h: s[3] ? MOVE.crouchHeight : MOVE.standHeight, alive: q.alive };
  }
  resolveShot(p, o, dir, w, rewindT = null) {
    const wall = raycastMap(this.map, o[0], o[1], o[2], dir[0], dir[1], dir[2], 200);
    let hit = null;
    for (const q of this.players.values()) {
      if (!q.alive || !this.enemies(p, q)) continue;
      const st = this.posAt(q, rewindT);
      const r = rayPlayer(o, dir, st.pos, st.h, wall.dist);
      if (r && (!hit || r.t < hit.t)) hit = { q, ...r };
    }
    const d = hit ? hit.t : wall.dist;
    const end = [o[0] + dir[0] * d, o[1] + dir[1] * d, o[2] + dir[2] * d];
    this.emit('tracer', { id: p.id, from: o, to: end, weapon: w.id });
    if (!hit && wall.dist < 200) this.emit('impact', { pos: end, normal: wall.normal });
    if (hit) {
      let dmg = w.dmg * Math.pow(w.rangeMod, hit.t / 12.7);
      dmg *= hit.part === 'head' ? w.headMult : hit.part === 'stomach' ? 1.25 : hit.part === 'legs' ? 0.75 : 1;
      this.damage(hit.q, p, dmg, { part: hit.part, weapon: w.id, pen: w.armorPen, dir, pos: end });
    }
  }
  damage(q, att, dmg, info) {
    if (!q.alive || this.phase === 'matchEnd') return;
    if (q.god && info.weapon !== 'suicide') return;
    if (q.protectUntil > this.time) return;
    const armored = info.part === 'head' ? q.helmet : info.part !== 'legs' && q.armor > 0;
    if (armored && q.armor > 0 && info.pen != null) {
      let hp = dmg * info.pen;
      let ap = (dmg - hp) * 0.5;
      if (ap > q.armor) { ap = q.armor; hp = dmg - ap * 2; }
      q.armor = Math.max(0, Math.round(q.armor - ap));
      dmg = hp;
    }
    dmg = Math.max(1, Math.round(dmg));
    // CS-style tagging: getting shot bleeds off ground speed
    if (q.onGround && info.weapon !== 'suicide' && info.weapon !== 'fall' && q.vel) { const k = info.weapon === 'he' || info.weapon === 'c4' ? 0.8 : 0.45; q.vel.x *= k; q.vel.z *= k; }
    const before = q.health;
    q.health -= dmg;
    if (att) { att.dmgTo[q.id] = (att.dmgTo[q.id] || 0) + Math.min(dmg, before); att.damage += Math.min(dmg, before); }
    this.emit('damage', { victim: q.id, attacker: att?.id, amount: dmg, part: info.part, dir: info.dir, pos: info.pos, hp: Math.max(0, q.health) });
    for (const b of this.bots.values()) if (b.p === q) b.onDamaged(att);
    if (q.health <= 0) this.kill(q, att, info);
  }
  kill(q, att, info) {
    q.alive = false; q.health = 0; q.deaths++; q.diedAt = this.time; q.killedBy = att?.id; q.planting = 0; q.defusing = 0;
    if (this.bomb && this.bomb.state === 'carried' && this.bomb.carrier === q.id) this.dropBomb(q);
    if (this.bomb && this.bomb.defuser === q.id) this.bomb.defuser = null;
    const hs = info.part === 'head';
    if (att && att !== q) {
      att.kills++; att.roundKills++; if (hs) att.hs++;
      if (this.cfg.mode === 'defuse') att.money = Math.min(ECON.max, att.money + (WEAPONS[info.weapon]?.killReward ?? 300));
    }
    let assister = null;
    for (const x of this.players.values()) if (x !== att && x !== q && (x.dmgTo[q.id] || 0) >= 41 && (!att || x.team === att.team || this.cfg.mode === 'dm')) { x.assists++; assister = x.id; break; }
    q.inv = { primary: null, secondary: null, grenades: [], bomb: false }; q.armor = 0; q.helmet = false; q.defuser = false;
    if (this.cfg.mode === 'dm') q.respawnAt = this.time + 2.5;
    this.emit('kill', { killer: att?.id, victim: q.id, weapon: info.weapon, headshot: hs, assister, pos: [q.pos.x, q.pos.y, q.pos.z], dir: info.dir });
    this.checkElimination();
  }
  knifeAttack(p, stab) {
    const w = WEAPONS.knife;
    p.nextFire = this.time + (stab ? w.rate2 : w.rate);
    this.emit('knife', { id: p.id, stab });
    if (this.role === 'client') { this.outbox.push({ type: 'knife', stab }); return; }
    this.resolveKnife(p, stab);
  }
  resolveKnife(p, stab) {
    const w = WEAPONS.knife;
    const o = this.eye(p), dir = forwardVec(p.yaw, p.pitch);
    let best = null;
    for (const q of this.players.values()) {
      if (!q.alive || !this.enemies(p, q)) continue;
      const r = rayPlayer(o, dir, q.pos, q.height || MOVE.standHeight, w.range);
      if (r && (!best || r.t < best.t)) best = { q, ...r };
    }
    const wall = raycastMap(this.map, o[0], o[1], o[2], dir[0], dir[1], dir[2], w.range);
    if (best && best.t < wall.dist) {
      const f = forwardVec(best.q.yaw, 0), toV = [best.q.pos.x - p.pos.x, 0, best.q.pos.z - p.pos.z];
      const l = Math.hypot(toV[0], toV[2]) || 1;
      const back = (f[0] * toV[0] + f[2] * toV[2]) / l > 0.4;
      const dmg = stab ? (back ? w.dmg2Back : w.dmg2) : (back ? w.dmgBack : w.dmg);
      this.damage(best.q, p, dmg, { part: 'chest', weapon: 'knife', pen: 0.85, dir });
      this.emit('sound', { s: 'knifehit', id: p.id, pos: [best.q.pos.x, best.q.pos.y + 1, best.q.pos.z] });
    } else if (wall.dist < w.range) this.emit('sound', { s: 'knifewall', id: p.id, pos: [o[0] + dir[0] * wall.dist, o[1] + dir[1] * wall.dist, o[2] + dir[2] * wall.dist] });
  }
  throwGrenade(p, lob) {
    const g = p.inv.grenades.shift();
    if (!g) return;
    const f = forwardVec(p.yaw, p.pitch + 0.08);
    const e = this.eye(p);
    const o = [e[0] + f[0] * 0.4, e[1] + f[1] * 0.4 - 0.1, e[2] + f[2] * 0.4];
    const sp = lob ? 8 : 17;
    const v = [f[0] * sp + p.vel.x, f[1] * sp + (lob ? 1.5 : 2.2) + Math.max(0, p.vel.y) * 0.5, f[2] * sp + p.vel.z];
    this.emit('throw', { id: p.id, g });
    if (this.role === 'client') this.outbox.push({ type: 'throw', g, o, v });
    else this.spawnProjectile(g, o, v, p.id);
    p.active = p.inv.grenades.length ? 'grenade' : this.bestSlot(p);
    p.drawEnd = this.time + 0.6;
  }
  spawnProjectile(type, o, v, owner) {
    this.projectiles.push({ id: this.nextProjId++, type, pos: [...o], vel: [...v], t: 0, owner, rest: 0 });
  }
  pointInBox(x, y, z) {
    const list = this.map.queryBoxes(x - 0.05, z - 0.05, x + 0.05, z + 0.05, []);
    for (const b of list) if (x > b.min[0] && x < b.max[0] && y > b.min[1] && y < b.max[1] && z > b.min[2] && z < b.max[2]) return b;
    return null;
  }
  stepProjectiles(dt) {
    const keep = [];
    for (const g of this.projectiles) {
      g.t += dt;
      const v = g.vel, p = g.pos;
      v[1] -= MOVE.gravity * dt;
      for (const a of [0, 2, 1]) {
        const np = p[a] + v[a] * dt;
        const test = [...p]; test[a] = np;
        const hit = this.pointInBox(test[0], test[1], test[2]) || (a === 1 && np < 0.05);
        if (hit) {
          v[a] = -v[a] * (a === 1 ? 0.35 : 0.45);
          if (a === 1) { v[0] *= 0.75; v[2] *= 0.75; } else { v[1] *= 0.8; }
          if (Math.abs(v[a]) > 1.5) this.emit('sound', { s: 'bounce', pos: [...p] });
        } else p[a] = np;
      }
      const speed = Math.hypot(v[0], v[1], v[2]);
      const fuse = WEAPONS[g.type].fuse;
      if (g.type === 'smoke') {
        if ((speed < 0.6 && g.t > 0.5) || g.t > 3) { this.detonate(g); continue; }
      } else if (g.t >= fuse) { this.detonate(g); continue; }
      keep.push(g);
    }
    this.projectiles = keep;
  }
  detonate(g) {
    const pos = g.pos;
    const owner = this.players.get(g.owner);
    this.emit('explode', { g: g.type, pos: [...pos] });
    if (g.type === 'he') {
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        if (owner && q !== owner && !this.enemies(owner, q)) continue;
        const c = [q.pos.x, q.pos.y + 1, q.pos.z];
        const d = Math.hypot(c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]);
        if (d > 9 || !hasLOS(this.map, [pos[0], pos[1] + 0.2, pos[2]], c)) continue;
        const dmg = 98 * Math.pow(1 - d / 9, 1.4);
        if (dmg > 1) this.damage(q, owner, dmg, { part: 'chest', weapon: 'he', pen: 0.5, dir: [c[0] - pos[0], 0, c[2] - pos[2]] });
      }
    } else if (g.type === 'flash') {
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const e = this.eye(q);
        const d = Math.hypot(e[0] - pos[0], e[1] - pos[1], e[2] - pos[2]);
        if (d > 32 || !hasLOS(this.map, [pos[0], pos[1] + 0.1, pos[2]], e) || this.smokeBlocks(e, pos)) continue;
        const f = forwardVec(q.yaw, q.pitch);
        const dot = (f[0] * (pos[0] - e[0]) + f[1] * (pos[1] - e[1]) + f[2] * (pos[2] - e[2])) / Math.max(0.01, d);
        const facing = dot > 0.5 ? 1 : dot > 0 ? 0.55 : 0.2;
        const strength = clamp((1 - d / 32) * 1.4, 0, 1) * facing;
        if (strength < 0.05) continue;
        const dur = 0.4 + strength * 4.2;
        q.flashUntil = this.time + dur; q.flashDur = dur;
        this.emit('flash', { id: q.id, dur, strength });
      }
    } else if (g.type === 'smoke') {
      this.smokes.push({ pos: [pos[0], Math.max(0, pos[1]), pos[2]], t0: this.time, dur: 18 });
    }
  }
  smokeRadius(s) {
    const a = this.time - s.t0;
    if (a < 0) return 0;
    const grow = Math.min(1, a / 1.3);
    const fade = Math.min(1, (s.t0 + s.dur - this.time) / 2);
    return 3.4 * grow * Math.max(0, fade);
  }
  smokeBlocks(a, b) {
    if (!this.smokes.length) return false;
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    const n = [d[0] / len, d[1] / len, d[2] / len];
    for (const s of this.smokes) {
      const r = this.smokeRadius(s);
      if (r < 0.5) continue;
      const c = [s.pos[0], s.pos[1] + 1.2, s.pos[2]];
      const inside = (p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < r;
      if (inside(a) || inside(b)) return true;
      const t = raySphereT(a, n, c, r);
      if (t < len) return true;
    }
    return false;
  }
  canSee(p, q) {
    const a = this.eye(p);
    if (this.time < p.flashUntil - p.flashDur * 0.25) return false;
    for (const off of [q.height ? q.height - 0.15 : 1.65, 1.1]) {
      const b = [q.pos.x, q.pos.y + off, q.pos.z];
      if (hasLOS(this.map, a, b) && !this.smokeBlocks(a, b)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ bomb
  dropBomb(p, thrown = false) {
    if (!this.bomb || this.bomb.state !== 'carried') return;
    p.inv.bomb = false;
    if (p.active === 'bomb') p.active = this.bestSlot(p);
    const f = thrown ? forwardVec(p.yaw, 0) : [0, 0, 0];
    this.bomb = { state: 'dropped', pos: [p.pos.x + f[0] * 1.5, p.pos.y, p.pos.z + f[2] * 1.5], droppedAt: this.time };
    this.emit('bomb_dropped', { pos: this.bomb.pos });
  }
  objectiveTick(p, dt) {
    if (this.cfg.mode !== 'defuse' || !p.alive || !this.bomb) return;
    const b = this.bomb;
    if (b.state === 'dropped' && p.team === 'T' && this.time - (b.droppedAt || 0) > 0.6) {
      if (Math.hypot(p.pos.x - b.pos[0], p.pos.z - b.pos[2]) < 1.1 && Math.abs(p.pos.y - b.pos[1]) < 1.5) {
        this.bomb = { state: 'carried', carrier: p.id }; p.inv.bomb = true; this.emit('bomb_pickup', { id: p.id });
      }
    }
    if (b.state === 'carried' && b.carrier === p.id) {
      const site = this.map.inSite(p.pos.x, p.pos.z);
      const want = p.useHeld || (p.active === 'bomb' && p.cmd.attack);
      if (this.phase === 'live' && want && site && p.onGround) {
        if (p.planting === 0) { this.emit('plant_start', { id: p.id }); if (p.active !== 'bomb') { p.lastSlot = p.active; p.active = 'bomb'; } }
        p.planting += dt;
        if (p.planting >= this.cfg.plantTime) {
          p.planting = 0; p.inv.bomb = false; p.active = p.lastSlot && p.lastSlot !== 'bomb' ? p.lastSlot : this.bestSlot(p);
          if (p.active === 'bomb') p.active = this.bestSlot(p);
          this.bomb = { state: 'planted', pos: [p.pos.x, p.pos.y, p.pos.z], site, explodeAt: this.time + this.cfg.bombTime, defuser: null, nextBeep: this.time };
          p.money = Math.min(ECON.max, p.money + ECON.plantReward);
          this.phase = 'planted';
          this.emit('bomb_planted', { id: p.id, site, pos: this.bomb.pos });
        }
      } else p.planting = 0;
    }
    if (b.state === 'planted' && p.team === 'CT' && this.phase === 'planted') {
      const near = Math.hypot(p.pos.x - b.pos[0], p.pos.z - b.pos[2]) < 1.6 && Math.abs(p.pos.y - b.pos[1]) < 1.5;
      if (near && p.useHeld && p.onGround && (!b.defuser || b.defuser === p.id)) {
        if (!b.defuser) this.emit('defuse_start', { id: p.id, kit: p.defuser });
        b.defuser = p.id; p.defusing += dt;
        const need = p.defuser ? this.cfg.kitTime : this.cfg.defuseTime;
        if (p.defusing >= need) {
          b.state = 'defused'; p.defusing = 0; p.money = Math.min(ECON.max, p.money + ECON.defuseReward);
          this.emit('bomb_defused', { id: p.id });
          this.endRound('CT', 'defuse');
        }
      } else if (b.defuser === p.id) { b.defuser = null; p.defusing = 0; }
    }
  }
  stepBomb() {
    const b = this.bomb;
    if (!b || b.state !== 'planted' || this.phase !== 'planted') return;
    const left = b.explodeAt - this.time;
    if (this.time >= b.nextBeep) {
      this.emit('sound', { s: 'beep', pos: b.pos });
      b.nextBeep = this.time + clamp(left / 40, 0.12, 1.0);
    }
    if (left <= 0) {
      b.state = 'exploded';
      this.emit('explode', { g: 'c4', pos: b.pos });
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const d = Math.hypot(q.pos.x - b.pos[0], q.pos.z - b.pos[2]);
        const dmg = 520 * Math.max(0, 1 - d / 20);
        if (dmg > 1) this.damage(q, null, dmg, { part: 'chest', weapon: 'c4', pen: 1 });
      }
      this.endRound('T', 'bomb');
    }
  }

  // ------------------------------------------------------------ network snapshots
  snapshot() {
    const P = [];
    for (const p of this.players.values()) {
      P.push([p.id, +p.pos.x.toFixed(3), +p.pos.y.toFixed(3), +p.pos.z.toFixed(3), +p.yaw.toFixed(3), +p.pitch.toFixed(3), p.ducked ? 1 : 0, p.alive ? 1 : 0, p.health, p.armor, p.helmet ? 1 : 0, p.money,
        this.weaponId(p), p.inv.primary?.id || '', p.inv.secondary?.id || '', p.inv.grenades.join('.'), p.inv.bomb ? 1 : 0, p.kills, p.deaths, p.assists, p.team, p.defuser ? 1 : 0, +(p.planting || p.defusing).toFixed(2), +p.vel.x.toFixed(2), +p.vel.z.toFixed(2), p.mvps, p.hs]);
    }
    return {
      t: +this.time.toFixed(3), ph: this.phase, pe: +(this.phaseEnd - this.time).toFixed(2), be: +(this.buyEnd - this.time).toFixed(2), r: this.round, s: [this.score.T, this.score.CT],
      b: this.bomb ? [this.bomb.state, this.bomb.carrier || '', ...(this.bomb.pos || []), this.bomb.explodeAt ? +(this.bomb.explodeAt - this.time).toFixed(2) : 0, this.bomb.defuser || ''] : null,
      p: P, g: this.projectiles.map((g) => [g.id, g.type, +g.pos[0].toFixed(2), +g.pos[1].toFixed(2), +g.pos[2].toFixed(2)]),
      sm: this.smokes.map((s) => [s.pos[0], s.pos[1], s.pos[2], +(this.time - s.t0).toFixed(2), s.dur]),
    };
  }
  applySnapshot(s) {
    // client only
    this.phase = s.ph; this.phaseEnd = this.time + s.pe; this.buyEnd = this.time + s.be; this.round = s.r;
    this.score = { T: s.s[0], CT: s.s[1] };
    if (s.b) {
      const [state, carrier, x, y, z, left, defuser] = s.b;
      this.bomb = { state, carrier, pos: x != null && state !== 'carried' ? [x, y, z] : null, explodeAt: this.time + (left || 0), defuser };
      if (state === 'carried') this.bomb = { state, carrier, defuser };
      else this.bomb.pos = [x, y, z];
    } else this.bomb = null;
    for (const a of s.p) {
      const p = this.players.get(a[0]);
      if (!p) continue;
      const me = a[0] === this.localId;
      const wasAlive = p.alive;
      p.alive = !!a[7]; p.health = a[8]; p.armor = a[9]; p.helmet = !!a[10]; p.money = a[11];
      p.kills = a[17]; p.deaths = a[18]; p.assists = a[19]; p.team = a[20]; p.defuser = !!a[21]; p.mvps = a[25]; p.hs = a[26];
      p.inv.bomb = !!a[16];
      if (me) {
        // sync inventory (host decides what we own)
        for (const [slot, id] of [['primary', a[13]], ['secondary', a[14]]]) {
          if (!id) p.inv[slot] = null;
          else if (!p.inv[slot] || p.inv[slot].id !== id) { const w = WEAPONS[id]; p.inv[slot] = { id, mag: w.mag, reserve: w.reserve }; }
        }
        const gs = a[15] ? a[15].split('.') : [];
        if (gs.join('.') !== p.inv.grenades.join('.') && (gs.length > p.inv.grenades.length || this.time - (p._lastThrow || 0) > 1)) p.inv.grenades = gs;
        if (!p.alive && wasAlive) { p.planting = 0; }
        if (p.alive && !wasAlive) { p.active = this.bestSlot(p); }
        if ((p.active === 'primary' && !p.inv.primary) || (p.active === 'secondary' && !p.inv.secondary) || (p.active === 'grenade' && !p.inv.grenades.length) || (p.active === 'bomb' && !p.inv.bomb)) p.active = this.bestSlot(p);
        p.progress = a[22];
      } else {
        p.net = { x: a[1], y: a[2], z: a[3], yaw: a[4], pitch: a[5], ducked: !!a[6], vx: a[23], vz: a[24], t: performance.now() };
        p.ducked = !!a[6]; p.height = p.ducked ? MOVE.crouchHeight : MOVE.standHeight;
        p.netWeapon = a[12]; p.progress = a[22];
        p.inv.primary = a[13] ? { id: a[13] } : null; p.inv.secondary = a[14] ? { id: a[14] } : null;
      }
    }
    this.projectiles = s.g.map((g) => ({ id: g[0], type: g[1], pos: [g[2], g[3], g[4]], vel: [0, 0, 0] }));
    this.smokes = s.sm.map((m) => ({ pos: [m[0], m[1], m[2]], t0: this.time - m[3], dur: m[4] }));
  }
}
