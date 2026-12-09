// Bot AI: buys, follows team plans (push/hold/plant/defuse), spots enemies with
// line of sight + field of view, reacts with human-ish delay, aims with error and recoil control.
import { WEAPONS, recoilAt } from '../data/weapons.js';
import { DEG, clamp, rand, pick, wrapAngle } from '../util.js';
import { hasLOS } from './physics.js';

const DIFF = {
  easy: { react: 0.8, turn: 4, err: 5, head: 0.12, spray: 0.15, fov: 95, stop: false, hear: 0.3 },
  normal: { react: 0.5, turn: 6.5, err: 2.6, head: 0.28, spray: 0.45, fov: 110, stop: true, hear: 0.55 },
  hard: { react: 0.3, turn: 10, err: 1.3, head: 0.45, spray: 0.75, fov: 120, stop: true, hear: 0.8 },
  expert: { react: 0.19, turn: 15, err: 0.7, head: 0.62, spray: 0.92, fov: 135, stop: true, hear: 1 },
};
const BOT_NAMES = ['Viper', 'Ghost', 'Rook', 'Nova', 'Blitz', 'Echo', 'Talon', 'Havoc', 'Onyx', 'Sable', 'Jinx', 'Kestrel', 'Drift', 'Moss', 'Ash', 'Bolt', 'Cinder', 'Frost', 'Hex', 'Lynx'];
export function botName(i) { return BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? i : ''); }

export class BotBrain {
  constructor(world, p, diff) {
    this.w = world; this.p = p; this.d = DIFF[diff] || DIFF.normal; this.diff = diff;
    this.reset();
  }
  reset() {
    this.path = null; this.idx = 0; this.goalCell = null; this.repathAt = 0;
    this.target = null; this.visible = false; this.reactAt = 0; this.seenAt = 0; this.lastSeen = null; this.lastSeenT = -9;
    this.visionAt = 0; this.stuck = { t: 0, x: 0, z: 0, n: 0 };
    this.lookYaw = this.p.yaw; this.lookPitch = 0; this.errY = 0; this.errP = 0;
    this.strafe = 1; this.strafeT = 0; this.crouchFight = false; this.aimHead = false;
    this.mode = 'idle'; this.holdLook = null; this.holdLookT = 0; this.pushAt = 0; this.alert = null; this.bought = -1; this.scopeT = 0;
  }
  onRoundStart() {
    this.reset();
    const w = this.w;
    if (w.cfg.mode !== 'defuse') return;
    if (!w._plan || w._plan.round !== w.round) w._plan = { round: w.round, site: Math.random() < 0.5 ? 'A' : 'B', ctIdx: 0 };
    if (this.p.team === 'CT') { this.site = w._plan.ctIdx++ % 2 === 0 ? 'A' : 'B'; if (Math.random() < 0.25) this.site = this.site === 'A' ? 'B' : 'A'; }
    else this.site = Math.random() < 0.8 ? w._plan.site : (w._plan.site === 'A' ? 'B' : 'A');
    this.pushAt = w.time + w.cfg.freezeTime + (this.p.team === 'T' ? rand(0, 14) : 0);
  }
  onDamaged(att) {
    if (!att || this.target) return;
    this.alert = { pos: [att.pos.x, att.pos.y + 1.4, att.pos.z], t: this.w.time };
  }

  buy() {
    const p = this.p, w = this.w;
    const rifle = p.team === 'T' ? 'ak47' : 'm4a1';
    const m = () => p.money;
    if (!p.inv.primary) {
      if (m() >= 5750 && Math.random() < 0.18) w.buy(p, 'awm');
      else if (m() >= WEAPONS[rifle].price + 650) w.buy(p, rifle);
      else if (m() >= 2050 + 650 && Math.random() < 0.6) w.buy(p, 'famas');
      else if (m() >= 1250 + 650 && w.round > 1 && Math.random() < 0.5) w.buy(p, 'mp9');
    }
    if (m() >= 1000 && !p.helmet) w.buy(p, 'helmet');
    else if (m() >= 650 && p.armor < 100) w.buy(p, 'kevlar');
    if (!p.inv.primary && m() >= 700 && w.round > 1 && Math.random() < 0.5) w.buy(p, 'deagle');
    if (p.team === 'CT' && m() >= 400 && Math.random() < 0.5) w.buy(p, 'defuser');
    p.active = w.bestSlot(p);
  }

  // ------------------------------------------------------------ senses
  scan() {
    const p = this.p, w = this.w, now = w.time;
    let best = null, bd = Infinity;
    for (const q of w.players.values()) {
      if (!q.alive || !w.enemies(p, q)) continue;
      const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > 58) continue;
      const ang = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - p.yaw));
      const alerted = this.target === q || (this.alert && now - this.alert.t < 2);
      if (ang > (this.d.fov / 2) * DEG && !alerted && d > 3) {
        // hearing
        if (!this.target && Math.random() < this.d.hear * 0.3) {
          const loud = (now - q.lastShot < 0.35 && d < 35) || (Math.hypot(q.vel.x, q.vel.z) > 4.5 && d < 13 && q.onGround);
          if (loud) this.alert = { pos: [q.pos.x, q.pos.y + 1.4, q.pos.z], t: now };
        }
        continue;
      }
      if (!w.canSee(p, q)) continue;
      if (d < bd) { bd = d; best = q; }
    }
    if (best) {
      if (best !== this.target) {
        const first = !this.target || now - this.lastSeenT > 1.2;
        this.target = best; this.seenAt = now;
        if (first) this.reactAt = now + this.d.react * rand(0.8, 1.35) * (p.flashUntil > now ? 2 : 1);
        this.errY = rand(-1, 1) * this.d.err * DEG * 2.2; this.errP = rand(-0.6, 0.6) * this.d.err * DEG * 1.6;
        this.aimHead = Math.random() < this.d.head;
        this.crouchFight = bd > 18 && Math.random() < 0.35;
      }
      this.visible = true; this.lastSeen = [best.pos.x, best.pos.y, best.pos.z]; this.lastSeenT = now;
      const e = w.eye(p), h = best.height || 1.8;
      this.chestVis = hasLOS(w.map, e, [best.pos.x, best.pos.y + h * 0.68, best.pos.z]) && !w.smokeBlocks(e, [best.pos.x, best.pos.y + h * 0.68, best.pos.z]);
    } else {
      this.visible = false;
      if (this.target && (!this.target.alive || now - this.lastSeenT > 3)) this.target = null;
    }
  }

  // ------------------------------------------------------------ main
  think(dt) {
    const p = this.p, w = this.w, now = w.time;
    const c = p.cmd;
    c.fwd = 0; c.side = 0; c.attack = false; c.attack2 = false; c.jump = false; c.duck = false; c.walk = false; c.use = false; c.reload = false;
    if (!p.alive || w.phase === 'matchEnd') return;
    if (w.cfg.mode === 'defuse' && w.phase === 'freeze' && this.bought !== w.round) { this.bought = w.round; this.buy(); }
    if (now >= this.visionAt) { this.visionAt = now + (this.diff === 'easy' ? 0.18 : 0.1); this.scan(); }
    // make sure a gun is out
    if (!this.target && p.active !== 'bomb' && (p.active === 'melee' || p.active === 'grenade') && (p.inv.primary || p.inv.secondary)) w.switchSlot(p, w.bestSlot(p));
    if (this.target && p.active !== w.bestSlot(p) && p.active !== 'bomb' && p.planting === 0) w.switchSlot(p, w.bestSlot(p));
    let wantYaw = this.lookYaw, wantPitch = 0, moving = true;
    const wtype = WEAPONS[w.weaponId(p)].type;
    const range = wtype === 'pistol' ? 30 : wtype === 'smg' ? 38 : wtype === 'knife' ? 12 : 58;
    const tdist = this.target ? Math.hypot(this.target.pos.x - p.pos.x, this.target.pos.z - p.pos.z) : 0;
    const fighting = this.target && this.target.alive && this.visible && tdist <= range;
    if (fighting) {
      moving = this.fight(c, dt);
      [wantYaw, wantPitch] = this.aimAngles;
    } else {
      const a = this.ammoLow();
      if (a) c.reload = true;
      if (this.alert && now - this.alert.t < 2.5) {
        const e = w.eye(p);
        wantYaw = Math.atan2(-(this.alert.pos[0] - e[0]), -(this.alert.pos[2] - e[2]));
      }
    }
    if (!fighting) {
      const nav = this.navigate(c, dt);
      if (nav != null && !(this.alert && now - this.alert.t < 1.2)) wantYaw = nav;
      wantPitch = 0;
    }
    // turn with limited speed
    const rate = this.d.turn * (fighting ? 1 : 0.6);
    const dy = wrapAngle(wantYaw - this.lookYaw);
    this.lookYaw = wrapAngle(this.lookYaw + clamp(dy, -rate * dt, rate * dt) * (fighting ? 1 : 1));
    if (fighting) this.lookYaw += dy * Math.min(1, dt * 4);
    this.lookPitch += clamp(wantPitch - this.lookPitch, -rate * dt, rate * dt);
    c.yaw = this.lookYaw; c.pitch = this.lookPitch;
  }

  ammoLow() {
    const a = this.w.ammo(this.p);
    if (!a) return false;
    const wpn = WEAPONS[a.id];
    return a.mag < wpn.mag * 0.35 && a.reserve > 0;
  }

  fight(c, dt) {
    const p = this.p, w = this.w, now = w.time, t = this.target;
    const e = w.eye(p);
    const ty = t.pos.y + (this.aimHead || !this.chestVis ? (t.height || 1.8) - 0.13 : (t.height || 1.8) * 0.68);
    const dx = t.pos.x - e[0], dy = ty - e[1], dz = t.pos.z - e[2];
    const hd = Math.hypot(dx, dz), dist = Math.hypot(hd, dy);
    let yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, hd);
    const wid = w.weaponId(p), wpn = WEAPONS[wid];
    if (wpn.recoil) { const [rp, ry] = recoilAt(wpn, p.recoilIdx); pitch -= rp * DEG * this.d.spray; yaw += ry * DEG * this.d.spray; }
    const errK = Math.max(0.12, 1 - (now - this.seenAt) / 1.1);
    yaw += this.errY * errK; pitch += this.errP * errK;
    this.aimAngles = [yaw, pitch];
    const angErr = Math.hypot(wrapAngle(yaw - this.lookYaw), pitch - this.lookPitch);
    const tol = Math.atan2(0.28, dist) * 1.6 + 0.01;
    let moving = true;
    if (now >= this.reactAt) {
      if (this.d.stop || dist > 25) { c.fwd = 0; c.side = 0; moving = false; }
      else { if (now > this.strafeT) { this.strafe = -this.strafe; this.strafeT = now + rand(0.35, 0.8); } c.side = this.strafe; }
      if (this.crouchFight) c.duck = true;
      if (wpn.type === 'knife') { c.fwd = 1; if (dist < 1.8) c.attack = true; return true; }
      if (wpn.sniper && !p.scoped && dist > 6) { if (now > this.scopeT) { c.attack2 = true; this.scopeT = now + 0.4; } return moving; }
      if (angErr < tol) {
        const speed = Math.hypot(p.vel.x, p.vel.z);
        const steady = speed < w.speedOf(p) * 0.4 || !this.d.stop;
        if (wpn.auto) {
          const burst = dist > 22 ? 3 : dist > 12 ? 7 : 30;
          if (p.recoilIdx < burst && steady) c.attack = true;
        } else if (steady && !p.attackHeld && now >= p.nextFire && (p.inaccAdd < 0.35 || dist < 8 || wpn.sniper)) c.attack = true;
      }
    }
    return moving;
  }

  pickCell(list, avoidWalls = true) {
    const m = this.w.map;
    for (let i = 0; i < 20; i++) {
      const cc = pick(list);
      if (!m.walkable(cc[0], cc[1])) continue;
      if (!avoidWalls || [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => m.walkable(cc[0] + a, cc[1] + b))) return cc;
    }
    return pick(list);
  }

  chooseGoal() {
    const p = this.p, w = this.w, m = w.map, now = w.time;
    if (w.cfg.mode === 'dm') {
      // deathmatch: mostly hunt a random enemy's area, sometimes roam
      if (!this.goalCell || this.reached || now > (this.goalT || 0)) {
        const foes = [...w.players.values()].filter((q) => q.alive && q !== p);
        const f = foes.length && Math.random() < 0.7 ? pick(foes) : null;
        this.goalCell = f ? m.cellOf(f.pos.x, f.pos.z) : this.pickCell(m.floorCells);
        if (!m.walkable(this.goalCell[0], this.goalCell[1])) this.goalCell = this.pickCell(m.floorCells);
        this.reached = false; this.goalT = now + rand(4, 8);
      }
      return;
    }
    const b = w.bomb;
    if (this.target && !this.visible && this.lastSeen && now - this.lastSeenT < 3) { this.goalCell = m.cellOf(this.lastSeen[0], this.lastSeen[2]); this.mode = 'chase'; return; }
    if (p.team === 'T') {
      if (b && b.state === 'planted') { if (this.mode !== 'guard') { this.mode = 'guard'; this.goalCell = this.pickCell(m.sites[b.site] || m.sites.A); } return; }
      if (b && b.state === 'dropped') {
        let closest = null, cd = Infinity;
        for (const q of w.players.values()) if (q.alive && q.team === 'T') { const d = Math.hypot(q.pos.x - b.pos[0], q.pos.z - b.pos[2]); if (d < cd) { cd = d; closest = q; } }
        if (closest === p) { this.goalCell = m.cellOf(b.pos[0], b.pos[2]); this.mode = 'fetch'; return; }
      }
      if (now < this.pushAt) {
        // lurk partway, then push
        if (this.mode !== 'lurk') { this.mode = 'lurk'; const site = this.pickCell(m.sites[this.site]); const path = m.findPath(...m.cellOf(p.pos.x, p.pos.z), ...site); this.goalCell = path ? path[Math.floor(path.length * rand(0.35, 0.6))] : site; }
        return;
      }
      if (this.mode !== 'push' && this.mode !== 'plant') { this.mode = 'push'; this.goalCell = this.pickCell(m.sites[this.site]); }
      if (b && b.state === 'carried' && b.carrier === p.id) this.mode = 'plant';
      return;
    }
    // CT
    if (b && b.state === 'planted') { if (this.mode !== 'retake') { this.mode = 'retake'; this.goalCell = m.cellOf(b.pos[0], b.pos[2]); } return; }
    if (this.mode !== 'hold') { this.mode = 'hold'; this.goalCell = this.pickCell(m.sites[this.site]); }
  }

  navigate(c, dt) {
    const p = this.p, w = this.w, m = w.map, now = w.time;
    if (w.phase === 'freeze') { if (now > this.holdLookT) { this.holdLookT = now + rand(1, 2.5); this.holdLook = this.lookYaw + rand(-0.8, 0.8); } return this.holdLook; }
    if (w.phase === 'roundEnd') { return null; }
    const prevGoal = this.goalCell && this.goalCell.join();
    this.chooseGoal();
    const goal = this.goalCell;
    if (!goal) return null;
    const cur = m.cellOf(p.pos.x, p.pos.z);
    const [gx, gz] = m.center(goal[0], goal[1]);
    const dGoal = Math.hypot(gx - p.pos.x, gz - p.pos.z);
    // objectives at the goal
    const b = w.bomb;
    if (this.mode === 'plant' && b && b.state === 'carried' && b.carrier === p.id && m.inSite(p.pos.x, p.pos.z) && (dGoal < 1.2 || !this.visible)) {
      if (dGoal < 1.5 || this.path && this.idx >= this.path.length) { c.use = true; return null; }
    }
    if (this.mode === 'retake' && b && b.state === 'planted') {
      const db = Math.hypot(b.pos[0] - p.pos.x, b.pos[2] - p.pos.z);
      if (db < 1.1) { c.use = true; c.duck = Math.random() < 0.02 ? true : c.duck; return Math.atan2(-(b.pos[0] - p.pos.x), -(b.pos[2] - p.pos.z)); }
    }
    if (dGoal < 0.7 || (this.path && this.idx >= this.path.length)) {
      this.reached = true;
      if (this.mode === 'chase') { this.mode = 'idle'; this.target = null; }
      if (w.cfg.mode === 'dm') { this.chooseGoal(); return null; }
      // hold and look around toward likely enemy direction
      if (now > this.holdLookT) {
        this.holdLookT = now + rand(1.5, 3.5);
        const enemySpawn = m.buyRect[p.team === 'T' ? 'CT' : 'T'];
        const [ex, ez] = m.center((enemySpawn[0] + enemySpawn[2]) / 2, (enemySpawn[1] + enemySpawn[3]) / 2);
        this.holdLook = Math.atan2(-(ex - p.pos.x), -(ez - p.pos.z)) + rand(-0.9, 0.9);
      }
      if (this.mode === 'hold' || this.mode === 'guard') c.duck = false;
      return this.holdLook;
    }
    if (!this.path || now > this.repathAt || prevGoal !== goal.join()) {
      this.path = m.findPath(cur[0], cur[1], goal[0], goal[1]);
      this.idx = 1; this.repathAt = now + 4;
      if (!this.path) { this.goalCell = this.pickCell(m.floorCells); this.mode = 'idle'; return null; }
    }
    // skip waypoints we've passed
    let wp = this.path[Math.min(this.idx, this.path.length - 1)];
    let [wx, wz] = m.center(wp[0], wp[1]);
    if (Math.hypot(wx - p.pos.x, wz - p.pos.z) < 0.55) { this.idx++; if (this.idx < this.path.length) { wp = this.path[this.idx];[wx, wz] = m.center(wp[0], wp[1]); } }
    // look ahead a couple of nodes for smoother turning
    const la = this.path[Math.min(this.idx + 2, this.path.length - 1)];
    const [lx, lz] = m.center(la[0], la[1]);
    const mx = wx - p.pos.x, mz = wz - p.pos.z, ml = Math.hypot(mx, mz) || 1;
    const yaw = p.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    c.fwd = (mx * fx + mz * fz) / ml; c.side = (mx * rx + mz * rz) / ml;
    if (this.mode === 'lurk' || (this.mode === 'push' && dGoal < 10 && this.diff !== 'easy')) c.walk = Math.random() < 0.97;
    if (this.mode === 'retake' || this.mode === 'fetch' || this.mode === 'chase') c.walk = false;
    // stuck detection
    if (now > this.stuck.t) {
      const moved = Math.hypot(p.pos.x - this.stuck.x, p.pos.z - this.stuck.z);
      if (moved < 0.25) { this.stuck.n++; c.jump = true; if (this.stuck.n > 2) { this.path = null; this.stuck.n = 0; this.idx++; } }
      else this.stuck.n = 0;
      this.stuck = { t: now + 0.8, x: p.pos.x, z: p.pos.z, n: this.stuck.n };
    }
    return Math.atan2(-(lx - p.pos.x), -(lz - p.pos.z));
  }
}
