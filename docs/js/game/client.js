// The in-match client: input, fixed-step simulation, camera, characters, effects, HUD, sound.
import * as THREE from 'three';
import { buildMapScene, buildSky } from '../render/maps.js';
import { buildWeapon } from '../render/models.js';
import { buildCharacter, equipCharacter, poseCharacter } from '../render/agents.js';
import { ViewModel } from './viewmodel.js';
import { Effects } from './effects.js';
import { Hud } from './hud.js';
import { WEAPONS, MOVE, TEAM_NAMES, recoilAt } from '../data/weapons.js';
import { settings } from '../settings.js';
import * as audio from '../audio.js';
import { DEG, clamp, escapeHtml } from '../util.js';
import { forwardVec, raycastMap } from '../sim/physics.js';

const STEP = 1 / 64;
const $ = (id) => document.getElementById(id);

export class Game {
  constructor(o) {
    Object.assign(this, { renderer: o.renderer, world: o.world, role: o.role, localId: o.localId, net: o.net || null, quality: o.quality, onEnd: o.onEnd, onLeave: o.onLeave, ctx: o.ctx || {} });
    this.world.localId = this.localId;
    this.keys = {}; this.mouse = [false, false, false]; this.yaw = 0; this.pitch = 0; this.mdx = 0; this.mdy = 0;
    this.acc = 0; this.running = false; this.chars = new Map(); this.spotted = new Set(); this.spotT = 0;
    this.flash = 0; this.flashStrength = 0; this.hurt = 0; this.flinch = 0; this.specIdx = 0; this.viewTarget = null;
    this.stats = { kills: 0, hs: 0, deaths: 0 }; this.fpsT = 0; this.frames = 0; this.fps = 0; this.ended = false;
    this.setupScene(o.envMap);
    this.hud = new Hud(this);
    this.vm = new ViewModel(o.envMap);
    this.effects = new Effects(this.scene, this.quality);
    this.bindInput();
  }
  get me() { return this.world.players.get(this.localId); }

  // ------------------------------------------------------------ scene
  setupScene(envMap) {
    const w = this.world, def = w.map.def, q = this.quality;
    const S = this.scene = new THREE.Scene();
    S.add(buildSky(def));
    S.fog = new THREE.Fog(new THREE.Color(def.sky[1]).lerp(new THREE.Color(def.sky[0]), 0.25), q === 'low' ? 35 : 50, q === 'low' ? 120 : 180);
    S.environment = envMap || null; S.environmentIntensity = 0.3;
    S.add(new THREE.HemisphereLight(0xc4dcff, 0x8a6a45, 1.15));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d8, 2.7);
    const sd = new THREE.Vector3(...def.sun).normalize();
    sun.position.copy(sd).multiplyScalar(90);
    S.add(sun); S.add(sun.target);
    const R = this.renderer;
    R.shadowMap.enabled = q !== 'low';
    if (q !== 'low') {
      sun.castShadow = true;
      const size = q === 'high' ? 2048 : 1536;
      sun.shadow.mapSize.set(size, size);
      const sc = sun.shadow.camera, half = Math.max(w.map.W, w.map.H) * w.map.cell * 0.6;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 220;
      sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
      R.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      R.shadowMap.autoUpdate = q === 'high';
      R.shadowMap.needsUpdate = true;
    }
    this.mapMesh = buildMapScene(w.map, q);
    S.add(this.mapMesh);
    this.cam = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 600);
    this.blobGeo = new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2);
    this.blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
    this.resize();
  }
  resize() {
    const R = this.renderer;
    const scale = (this.quality === 'low' ? 0.75 : this.quality === 'high' ? Math.min(devicePixelRatio, 1.5) : 1) * (settings.renderScale || 1);
    R.setPixelRatio(scale);
    R.setSize(innerWidth, innerHeight);
    this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix();
    if (this.vm) { this.vm.cam.aspect = this.cam.aspect; this.vm.cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------ input
  bindInput() {
    const canvas = this.renderer.domElement;
    this.h = {
      kd: (e) => this.onKey(e, true), ku: (e) => this.onKey(e, false),
      mm: (e) => {
        if (document.pointerLockElement !== canvas) return;
        const me = this.me;
        // Chrome on Windows sometimes reports one huge bogus jump while the mouse is locked
        // (the "camera suddenly snaps right" bug). Drop samples far outside the recent motion.
        const ax = Math.abs(e.movementX), ay = Math.abs(e.movementY);
        const typical = this.mouseAvg || 8;
        if ((ax > 200 || ay > 200) && (ax > typical * 12 || ay > typical * 12)) { this.mouseAvg = typical * 1.5; return; }
        this.mouseAvg = typical * 0.9 + Math.max(ax, ay) * 0.1 + 0.2;
        let k = settings.sens * 0.022 * DEG;
        if (me && me.scoped) { const z = WEAPONS.awm.zoom[me.scoped - 1]; k *= z / settings.fov; }
        this.yaw -= e.movementX * k; this.pitch -= e.movementY * k * (settings.invertY ? -1 : 1);
        this.pitch = clamp(this.pitch, -89 * DEG, 89 * DEG);
        this.mdx += e.movementX; this.mdy += e.movementY;
      },
      md: (e) => {
        if (document.pointerLockElement !== canvas) return;
        this.mouse[e.button] = true;
        if (this.me && !this.me.alive && e.button === 0) this.cycleSpectate();
      },
      mu: (e) => { this.mouse[e.button] = false; },
      pl: () => this.onLockChange(),
      rs: () => this.resize(),
      cm: (e) => e.preventDefault(),
      blur: () => { this.keys = {}; this.mouse = [false, false, false]; },
      ctp: () => this.lock(),
    };
    addEventListener('keydown', this.h.kd); addEventListener('keyup', this.h.ku);
    addEventListener('mousemove', this.h.mm); addEventListener('mousedown', this.h.md); addEventListener('mouseup', this.h.mu);
    document.addEventListener('pointerlockchange', this.h.pl); addEventListener('resize', this.h.rs); addEventListener('contextmenu', this.h.cm); addEventListener('blur', this.h.blur);
    $('click-to-play').addEventListener('click', this.h.ctp);
    $('btn-resume').onclick = () => { $('pause-menu').classList.add('hidden'); this.lock(); };
    $('btn-leave').onclick = () => this.leave();
    $('btn-pause-settings').onclick = () => { this.ctx.openSettings?.(); };
  }
  unbindInput() {
    removeEventListener('keydown', this.h.kd); removeEventListener('keyup', this.h.ku);
    removeEventListener('mousemove', this.h.mm); removeEventListener('mousedown', this.h.md); removeEventListener('mouseup', this.h.mu);
    document.removeEventListener('pointerlockchange', this.h.pl); removeEventListener('resize', this.h.rs); removeEventListener('contextmenu', this.h.cm); removeEventListener('blur', this.h.blur);
    $('click-to-play').removeEventListener('click', this.h.ctp);
  }
  lock() {
    // Raw mouse input (no Windows acceleration, avoids Chrome's jump bug); falls back to normal lock.
    const c = this.renderer.domElement;
    try {
      const r = c.requestPointerLock({ unadjustedMovement: true });
      if (r && r.catch) r.catch(() => { try { const r2 = c.requestPointerLock(); if (r2 && r2.catch) r2.catch(() => { }); } catch { } });
    } catch { try { c.requestPointerLock(); } catch { } }
  }
  onLockChange() {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) { $('click-to-play').classList.add('hidden'); $('pause-menu').classList.add('hidden'); }
    else if (!this.ended && !this.buyOpen) { $('pause-menu').classList.remove('hidden'); this.keys = {}; this.mouse = [false, false, false]; }
  }
  onKey(e, down) {
    if (!this.running || this.ended) return;
    const c = e.code;
    if (c === 'Tab') { e.preventDefault(); this.hud.showScoreboard(down); return; }
    if (['Space', 'ControlLeft', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(c) && document.pointerLockElement) e.preventDefault();
    if (down && c === 'KeyB') { this.toggleBuy(); return; }
    if (down && c === 'Escape' && this.buyOpen) { this.toggleBuy(false); return; }
    this.keys[c] = down;
    if (!down || e.repeat) return;
    const me = this.me; if (!me || !me.alive) return;
    const slot = { Digit1: 'primary', Digit2: 'secondary', Digit3: 'melee', Digit4: 'grenade', Digit5: 'bomb' }[c];
    if (slot) this.world.action(this.localId, { type: 'slot', slot });
    if (c === 'KeyQ') this.world.action(this.localId, { type: 'last' });
    if (c === 'KeyG') { if (this.role === 'client') this.net.sendAction({ type: 'drop' }); else this.world.action(this.localId, { type: 'drop' }); }
    if (c === 'KeyF') this.vm.inspect();
  }
  toggleBuy(force) {
    this.buyOpen = this.hud.toggleBuy(force);
    if (this.buyOpen) document.exitPointerLock(); else this.lock();
  }
  buy(item) {
    const me = this.me; if (!me) return;
    if (this.role === 'client') this.net.sendAction({ type: 'buy', item });
    else this.world.buy(me, item);
  }
  buildCmd() {
    const k = this.keys, me = this.me;
    const blocked = this.buyOpen || !document.pointerLockElement;
    const cmd = me.cmd;
    cmd.fwd = blocked ? 0 : (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    cmd.side = blocked ? 0 : (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    cmd.jump = !blocked && !!k.Space; cmd.duck = !blocked && !!(k.ControlLeft || k.KeyC); cmd.walk = !!k.ShiftLeft;
    cmd.attack = !blocked && this.mouse[0]; cmd.attack2 = !blocked && this.mouse[2];
    cmd.reload = !!k.KeyR; cmd.use = !blocked && !!k.KeyE;
    cmd.yaw = this.yaw; cmd.pitch = this.pitch;
  }

  // ------------------------------------------------------------ lifecycle
  prewarm() {
    // build every player's weapon skins up front so nothing generates mid-fight (frame hitches)
    for (const p of this.world.players.values()) {
      for (const [slot, sk] of Object.entries(p.skins || {})) { try { buildWeapon(slot === 'knife' ? 'knife' : slot, sk); } catch { } }
    }
    try { this.renderer.compile(this.scene, this.cam); } catch { }
  }
  start() {
    this.prewarm();
    this.running = true;
    const me = this.me;
    if (me) { this.yaw = me.yaw; this.pitch = 0; }
    this.vm.setTeam(me?.team);
    this.last = performance.now();
    $('click-to-play').classList.remove('hidden');
    const loop = () => { if (!this.running) return; this.raf = requestAnimationFrame(loop); this.lastRaf = performance.now(); this.frame(); };
    loop();
    // Browsers pause requestAnimationFrame in background tabs. A worker timer keeps the
    // simulation (and the network host) running if the player alt-tabs.
    try {
      const src = 'setInterval(() => postMessage(0), 16);';
      this.ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      this.ticker.onmessage = () => { if (this.running && (document.hidden || performance.now() - (this.lastRaf || 0) > 120)) this.frame(true); };
    } catch { }
  }
  dispose() {
    this.running = false; cancelAnimationFrame(this.raf); this.ticker?.terminate();
    this.unbindInput();
    if (document.pointerLockElement) document.exitPointerLock();
    this.effects.dispose();
    this.scene.traverse((o) => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); });
    this.renderer.shadowMap.autoUpdate = true;
    ['pause-menu', 'click-to-play', 'buy-menu', 'scoreboard', 'match-end'].forEach((id) => $(id).classList.add('hidden'));
  }
  leave() {
    if (this.ended) return;
    this.ended = true;
    this.net?.close();
    this.onLeave?.({ ...this.stats, won: false, abandoned: true, mode: this.world.cfg.mode });
  }

  // ------------------------------------------------------------ frame
  frame(background = false) {
    const now = performance.now();
    let dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frames++; this.fpsT += dt; if (this.fpsT >= 0.5) { this.fps = Math.round(this.frames / this.fpsT); this.frames = 0; this.fpsT = 0; }
    const w = this.world, me = this.me;
    if (me) {
      if (me.alive) this.buildCmd();
      else { me.cmd.fwd = me.cmd.side = 0; me.cmd.attack = me.cmd.attack2 = false; }
    }
    // fixed-step simulation
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 8) {
      for (const p of w.players.values()) p._prev = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      w.step(STEP);
      this.acc -= STEP; steps++;
      const evs = w.events.splice(0);
      if (this.net) this.net.onLocalEvents(evs);
      this.handleEvents(evs, false);
    }
    if (steps === 8) this.acc = 0;
    this.alpha = this.acc / STEP;
    if (this.net) this.net.update(dt);
    if (!background) this.render(dt);
  }

  // ------------------------------------------------------------ events
  onNetEvents(evs) { this.handleEvents(evs, true); }
  handleEvents(evs, fromNet) {
    const w = this.world, me = this.me, myId = this.localId;
    for (const e of evs) {
      const mine = e.id === myId;
      if (fromNet && mine && ['fire', 'tracer', 'impact', 'reload', 'draw', 'knife', 'throw'].includes(e.type)) continue;
      if (fromNet && e.type === 'sound' && mine && ['step', 'jump', 'land'].includes(e.s)) continue;
      switch (e.type) {
        case 'fire': {
          const p = w.players.get(e.id);
          if (mine) { this.vm.fire(); audio.play('shot', { kind: audio.shotKind(e.weapon), silenced: e.silenced }); }
          else if (p) { const pos = this.charPos(p); audio.play('shot', { kind: audio.shotKind(e.weapon), silenced: e.silenced, pos: [pos.x, pos.y + 1.5, pos.z] }); this.muzzleFor(p); }
          break;
        }
        case 'tracer': { if (!mine || Math.random() < 0.35) this.effects.tracer(mine ? this.vmMuzzleWorld(e.from) : e.from, e.to, mine ? 0.4 : 0.75); break; }
        case 'impact': this.effects.impact(e.pos, e.normal); if (Math.random() < 0.3) audio.play('impact', { pos: e.pos }); break;
        case 'damage': {
          if (e.pos) this.effects.blood(e.pos);
          if (e.victim === myId) {
            audio.play('hurt'); this.hurt = Math.min(1, this.hurt + e.amount / 60); this.flinch = Math.min(1, this.flinch + e.amount / 40);
            const att = w.players.get(e.attacker);
            if (att && me) { const ang = Math.atan2(-(att.pos.x - me.pos.x), -(att.pos.z - me.pos.z)) - this.yaw; this.hud.hitDir(-ang); }
          } else if (e.attacker === myId) audio.play(e.part === 'head' ? 'headshot' : 'hit');
          break;
        }
        case 'kill': {
          this.hud.killfeed(e);
          if (e.killer === myId && e.victim !== myId) { this.stats.kills++; if (e.headshot) this.stats.hs++; }
          if (e.victim === myId) { this.stats.deaths++; this.deathAt = performance.now(); this.viewTarget = w.players.get(e.killer) || null; this.specIdx = 0; }
          const ch = this.chars.get(e.victim); if (ch) { ch.deadT = 0; ch.deadDir = Math.random() < 0.5 ? 1 : -1; }
          break;
        }
        case 'sound': {
          if (e.s === 'step') { if (!mine) audio.play('step', { pos: e.pos }); else audio.play('step', { self: true }); }
          else if (e.s === 'beep') audio.play('beep', { pos: e.pos });
          else if (e.s === 'dry' && mine) audio.play('dry');
          else if (e.s === 'zoom' && mine) audio.play('zoom');
          else audio.play(e.s, { pos: mine ? null : e.pos });
          break;
        }
        case 'reload': if (mine) { this.vm.reload(e.dur); audio.play('reload', { dur: e.dur }); } else { const p = w.players.get(e.id); if (p) audio.play('reload', { pos: [p.pos.x, p.pos.y + 1, p.pos.z], dur: e.dur }); } break;
        case 'draw': if (mine) audio.play('draw'); break;
        case 'knife': if (mine) this.vm.knife(e.stab); audio.play('knife', { pos: mine ? null : this.posArr(e.id) }); break;
        case 'throw': if (mine) { this.vm.throwG(); me._lastThrow = w.time; } break;
        case 'explode': {
          this.effects.explosion(e.pos, e.g);
          if (e.g === 'smoke') audio.play('smoke', { pos: e.pos });
          else if (e.g === 'flash') audio.play('flash', { pos: e.pos });
          else { audio.play('explode', { pos: e.pos, big: e.g === 'c4' }); const d = me ? Math.hypot(me.pos.x - e.pos[0], me.pos.z - e.pos[2]) : 99; this.effects.shake = Math.max(this.effects.shake, Math.max(0, 1 - d / (e.g === 'c4' ? 40 : 18))); }
          break;
        }
        case 'flash': if (e.id === myId) { this.flash = Math.max(this.flash, e.dur); this.flashStrength = e.strength; audio.play('ring', { dur: e.dur * 0.7, strength: e.strength }); } break;
        case 'round_start': {
          this.effects.clearDecals();
          for (const ch of this.chars.values()) ch.deadT = null;
          if (me && e.spawns && e.spawns[myId]) {
            const s = e.spawns[myId];
            me.pos = { x: s[0], y: s[1], z: s[2] }; me.vel = { x: 0, y: 0, z: 0 }; me.alive = true;
            this.yaw = s[3]; this.pitch = 0;
          }
          this.viewTarget = null; this.flash = 0; this.hurt = 0;
          this.vm.setTeam(me?.team);
          if (w.cfg.mode === 'dm') this.hud.message('DEATHMATCH', `First to ${w.cfg.dmKills} kills · ${Math.round(w.cfg.dmTime / 60)} minutes`, 4);
          else this.hud.message(`ROUND ${e.round}`, me ? `You are on ${TEAM_NAMES[me.team]} · ${me.team === 'T' ? 'Plant the bomb at A or B' : 'Defend both bomb sites'}` : '', 3.5);
          break;
        }
        case 'respawn': if (e.id === myId && me) { this.yaw = e.pos[3]; this.pitch = 0; this.viewTarget = null; me.pos = { x: e.pos[0], y: e.pos[1], z: e.pos[2] }; } { const ch = this.chars.get(e.id); if (ch) ch.deadT = null; } break;
        case 'live': audio.play('go'); this.hud.message('GO!', '', 1.2, '#7dff8f'); break;
        case 'round_end': {
          const win = me && e.winner === me.team;
          const reasons = { elim: 'enemy team eliminated', bomb: 'the bomb exploded', defuse: 'the bomb was defused', time: 'time ran out' };
          this.hud.message(`${TEAM_NAMES[e.winner].toUpperCase()} WIN`, reasons[e.reason] || '', 4.5, e.winner === 'T' ? '#e3a64b' : '#6aa7e8');
          audio.play(win ? 'roundwin' : 'roundlose');
          const mvp = w.players.get(e.mvp); if (mvp) this.hud.note(`★ MVP: ${mvp.name}`);
          break;
        }
        case 'halftime': this.hud.message('HALFTIME', 'Teams switch sides', 4); break;
        case 'bomb_planted': audio.play('plant', { pos: e.pos }); this.hud.message('THE BOMB HAS BEEN PLANTED', `Site ${e.site}`, 3, '#ff6b6b'); break;
        case 'bomb_defused': this.hud.message('BOMB DEFUSED', '', 3, '#6aa7e8'); break;
        case 'bomb_dropped': if (me && me.team === 'T') this.hud.note('The bomb was dropped'); break;
        case 'bomb_pickup': if (e.id === myId) this.hud.note('You picked up the bomb'); break;
        case 'buy': if (e.id === myId) audio.play('buy'); break;
        case 'left': this.hud.note(`${e.name} left the match`); break;
        case 'match_end': this.endMatch(e); break;
      }
    }
  }
  posArr(id) { const p = this.world.players.get(id); return p ? [p.pos.x, p.pos.y + 1.4, p.pos.z] : null; }
  charPos(p) { const ch = this.chars.get(p.id); return ch ? ch.model.position : p.pos; }
  muzzleFor(p) {
    const ch = this.chars.get(p.id); if (!ch) return;
    const w = ch.model.userData.weapon; if (!w) return;
    const a = w.userData.anchors; if (!a.muzzle) return;
    const v = new THREE.Vector3(0, a.muzzle[1], -a.muzzle[0]);
    w.localToWorld(v);
    this.effects.muzzle([v.x, v.y, v.z]);
  }
  vmMuzzleWorld(from) {
    // start the local tracer near where the gun is on screen
    const r = new THREE.Vector3(0.12, -0.1, -0.5).applyQuaternion(this.cam.quaternion);
    return [from[0] + r.x, from[1] + r.y, from[2] + r.z];
  }
  cycleSpectate() {
    const w = this.world, me = this.me;
    const list = [...w.players.values()].filter((p) => p.alive && p !== me && (w.cfg.mode === 'dm' || p.team === me.team || !w.players.size));
    const pool = list.length ? list : [...w.players.values()].filter((p) => p.alive && p !== me);
    if (!pool.length) { this.viewTarget = null; return; }
    this.specIdx = (this.specIdx + 1) % pool.length;
    this.viewTarget = pool[this.specIdx];
  }

  // ------------------------------------------------------------ characters
  updateChars(dt) {
    const w = this.world, me = this.me;
    const thirdPerson = !me || !me.alive;
    for (const p of w.players.values()) {
      let ch = this.chars.get(p.id);
      const look = w.cfg.mode === 'dm' ? (p.lookTeam ||= Math.random() < 0.5 ? 'T' : 'CT') : p.team;
      if (!ch || ch.look !== look) {
        if (ch) this.scene.remove(ch.model), this.scene.remove(ch.blob);
        const model = buildCharacter(look, { shadows: this.quality === 'high' });
        const blob = new THREE.Mesh(this.blobGeo, this.blobMat);
        this.scene.add(model); this.scene.add(blob);
        ch = { model, blob, look, phase: 0, deadT: null, tag: null };
        this.chars.set(p.id, ch);
        if (me && p !== me && w.cfg.mode !== 'dm' && p.team === me.team) ch.tag = this.nameTag(p.name, model);
      }
      const isMe = p === me;
      const show = (!isMe || thirdPerson) && (p.alive || ch.deadT != null);
      ch.model.visible = show && !(isMe && me.alive);
      ch.blob.visible = ch.model.visible && p.alive && this.quality !== 'high';
      if (!ch.model.visible) continue;
      // position
      let pos;
      if (this.role === 'client' && !isMe && p.net) {
        const n = p.net, age = Math.min(0.15, (performance.now() - n.t) / 1000);
        const tx = n.x + n.vx * age, tz = n.z + n.vz * age;
        p.rpos ||= { x: n.x, y: n.y, z: n.z };
        const k = Math.min(1, dt * 14);
        if (Math.hypot(tx - p.rpos.x, tz - p.rpos.z) > 4) { p.rpos.x = tx; p.rpos.z = tz; p.rpos.y = n.y; }
        p.rpos.x += (tx - p.rpos.x) * k; p.rpos.y += (n.y - p.rpos.y) * k; p.rpos.z += (tz - p.rpos.z) * k;
        p.yaw = n.yaw; p.pitch = n.pitch; p.pos.x = p.rpos.x; p.pos.y = p.rpos.y; p.pos.z = p.rpos.z;
        p.vel.x = n.vx; p.vel.z = n.vz;
        pos = p.rpos;
      } else {
        const a = this.alpha || 0, pr = p._prev || p.pos;
        pos = { x: pr.x + (p.pos.x - pr.x) * a, y: pr.y + (p.pos.y - pr.y) * a, z: pr.z + (p.pos.z - pr.z) * a };
      }
      ch.model.position.set(pos.x, pos.y, pos.z);
      ch.blob.position.set(pos.x, pos.y + 0.02, pos.z);
      ch.model.rotation.y = p.yaw;
      const wid = isMe ? w.weaponId(p) : (this.role === 'client' ? p.netWeapon || 'knife' : w.weaponId(p));
      equipCharacter(ch.model, wid, this.skinFor(p, wid));
      const speed = Math.hypot(p.vel.x, p.vel.z);
      ch.phase += dt * speed * 1.45;
      if (!p.alive && ch.deadT != null) ch.deadT += dt;
      poseCharacter(ch.model, { phase: ch.phase, move: clamp(speed / 5, 0, 1), crouch: p.ducked ? 1 : 0, pitch: p.pitch, dead: p.alive ? null : ch.deadT, deadDir: ch.deadDir });
      if (ch.tag) ch.tag.visible = p.alive;
    }
    for (const [id, ch] of this.chars) if (!w.players.has(id)) { this.scene.remove(ch.model); this.scene.remove(ch.blob); this.chars.delete(id); }
  }
  skinFor(p, wid) {
    if (!wid) return null;
    const s = p.skins || {};
    return wid === 'knife' ? s.knife || null : s[wid] || null;
  }
  nameTag(name, model) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 48;
    const x = c.getContext('2d'); x.font = 'bold 26px Segoe UI, Arial'; x.textAlign = 'center'; x.fillStyle = 'rgba(0,0,0,.5)'; x.fillText(name, 129, 33); x.fillStyle = '#e8edf3'; x.fillText(name, 128, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    s.scale.set(1.1, 0.2, 1); s.position.y = 2.15; s.renderOrder = 10;
    model.add(s); return s;
  }

  // ------------------------------------------------------------ render
  render(dt) {
    const w = this.world, me = this.me, R = this.renderer;
    this.updateChars(dt);
    this.effects.update(dt);
    this.effects.syncSmokes(w); this.effects.syncProjectiles(w); this.effects.syncBomb(w);
    this.flash = Math.max(0, this.flash - dt); this.hurt = Math.max(0, this.hurt - dt * 0.8); this.flinch = Math.max(0, this.flinch - dt * 6);
    // spotted enemies for the radar (10 Hz)
    this.spotT -= dt;
    if (this.spotT <= 0 && me) {
      this.spotT = 0.1; this.spotted.clear();
      for (const q of w.players.values()) {
        if (!q.alive || q === me || !w.enemies(me, q)) continue;
        if (me.alive && w.canSee(me, q)) this.spotted.add(q.id);
        for (const b of w.bots.values()) if (b.p.alive && !w.enemies(me, b.p) && b.target === q && b.visible) this.spotted.add(q.id);
      }
    }
    // camera
    const cam = this.cam;
    let scoped = false, hidden = false;
    if (me && me.alive) {
      this.viewTarget = null;
      const a = this.alpha || 0, pr = me._prev || me.pos;
      const px = pr.x + (me.pos.x - pr.x) * a, py = pr.y + (me.pos.y - pr.y) * a, pz = pr.z + (me.pos.z - pr.z) * a;
      const eye = MOVE.standEye - (MOVE.standEye - MOVE.crouchEye) * me.crouchAmt;
      cam.position.set(px, py + eye, pz);
      const wid = w.weaponId(me), W = WEAPONS[wid];
      let pp = 0, py2 = 0;
      if (W.recoil) { const r = recoilAt(W, me.recoilIdx); pp = r[0] * 0.45 * DEG; py2 = r[1] * 0.45 * DEG; }
      const fl = this.flinch * 0.04;
      const sh = this.effects.shake * 0.03;
      cam.rotation.set(0, 0, 0, 'YXZ');
      cam.rotation.order = 'YXZ';
      cam.rotation.y = this.yaw - py2 + (Math.random() - 0.5) * sh;
      cam.rotation.x = this.pitch + pp + fl + (Math.random() - 0.5) * sh;
      scoped = !!me.scoped;
      const fov = scoped ? W.zoom[me.scoped - 1] : settings.fov;
      if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      hidden = scoped;
      this.vm.setTeam(me.team);
      this.vm.setWeapon(wid, this.skinFor(me, wid));
    } else {
      // spectate: third person behind someone
      if (!this.viewTarget || !this.viewTarget.alive) {
        if (!this.deathAt || performance.now() - this.deathAt > 2500 || !this.viewTarget) { this.viewTarget = null; this.cycleSpectate(); }
      }
      const t = this.viewTarget || me;
      if (t) {
        const tp = this.chars.get(t.id)?.model.position || t.pos;
        const yaw = t.yaw, pitch = clamp(t.pitch, -0.5, 0.6);
        const f = forwardVec(yaw, pitch);
        const eye = [tp.x, tp.y + 1.7, tp.z];
        const back = [-f[0], -f[1] * 0.3 + 0.25, -f[2]];
        const bl = Math.hypot(...back);
        const r = raycastMap(w.map, eye[0], eye[1], eye[2], back[0] / bl, back[1] / bl, back[2] / bl, 3);
        const d = Math.max(0.5, Math.min(2.8, r.dist - 0.3));
        cam.position.set(eye[0] + back[0] / bl * d, eye[1] + back[1] / bl * d, eye[2] + back[2] / bl * d);
        cam.lookAt(eye[0] + f[0] * 4, eye[1] + f[1] * 4, eye[2] + f[2] * 4);
      }
      if (cam.fov !== settings.fov) { cam.fov = settings.fov; cam.updateProjectionMatrix(); }
      hidden = true;
    }
    audio.setListener(cam.position.x, cam.position.y, cam.position.z, cam.rotation.y);
    // viewmodel
    const speed = me ? Math.hypot(me.vel.x, me.vel.z) : 0;
    this.vm.cam.fov = settings.vmFov;
    this.vm.cam.updateProjectionMatrix();
    this.vm.update(dt, { hidden, speed, onGround: me?.onGround, mdx: this.mdx, mdy: this.mdy, crouch: me?.crouchAmt || 0, bobOn: settings.bob, moving: speed > 2 });
    this.mdx = 0; this.mdy = 0;
    // HUD
    const flashA = this.flash > 0 ? clamp(this.flash / 1.2, 0, 1) * (this.flashStrength > 0.3 ? 1 : 0.7) : 0;
    let spread = 0;
    if (me && me.alive) { const W = WEAPONS[w.weaponId(me)]; if (W.spread) spread = Math.min(30, w.inaccuracy(me, W) * 4.5); }
    this.hud.update(dt, { scoped: scoped && me?.alive, flash: flashA, hurt: this.hurt, spread, hidden, fps: this.fps });
    if (!document.pointerLockElement && !this.buyOpen && !this.ended && $('pause-menu').classList.contains('hidden')) $('click-to-play').classList.remove('hidden');
    // draw
    R.autoClear = false;
    R.clear();
    R.render(this.scene, cam);
    if (!hidden) { R.clearDepth(); R.render(this.vm.scene, this.vm.cam); }
  }

  // ------------------------------------------------------------ end of match
  endMatch(e) {
    if (this.ended) return;
    this.ended = true;
    document.exitPointerLock();
    audio.play('match');
    const w = this.world, me = this.me;
    let won = false, title = 'DRAW', cls = 'draw';
    if (w.cfg.mode === 'dm') { won = e.winner === this.localId; title = won ? 'YOU WIN' : 'MATCH OVER'; cls = won ? 'win' : 'loss'; }
    else if (e.winner && me) { won = e.winner === me.team; title = won ? 'VICTORY' : 'DEFEAT'; cls = won ? 'win' : 'loss'; }
    const el = $('match-end');
    const score = w.cfg.mode === 'dm' ? '' : `<div style="font-size:22px;margin-top:6px">${TEAM_NAMES.CT} ${e.score.CT} — ${e.score.T} ${TEAM_NAMES.T}</div>`;
    el.innerHTML = `<div class="end-box"><h1 class="${cls}">${title}</h1>${score}
      <div class="end-stats"><div><b>${this.stats.kills}</b>Kills</div><div><b>${this.stats.deaths}</b>Deaths</div><div><b>${this.stats.hs}</b>Headshots</div></div>
      <div class="xp-gain" id="end-xp">Saving XP…</div><button class="btn btn-go wide" id="end-continue">Continue</button></div>`;
    el.classList.remove('hidden');
    const result = { ...this.stats, won, mode: w.cfg.mode };
    const p = this.onEnd ? this.onEnd(result) : Promise.resolve(null);
    Promise.resolve(p).then((r) => { $('end-xp').textContent = r && r.xp != null ? `+${r.xp} XP` + (r.levelUps?.length ? ` · LEVEL UP!` : '') : ''; }).catch(() => { $('end-xp').textContent = 'Could not save XP (offline?)'; });
    $('end-continue').onclick = () => { this.net?.close(); this.ctx.exitToMenu?.(); };
  }
}
