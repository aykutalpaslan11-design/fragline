// The in-match client: input, fixed-step simulation, camera, characters, effects, HUD, sound.
import * as THREE from 'three';
import { buildMapScene, buildSky, buildBackdrop } from '../render/maps.js';
import { buildWeapon } from '../render/models.js';
import { buildCharacter, equipCharacter, poseCharacter } from '../render/agents.js';
import { ViewModel } from './viewmodel.js';
import { Post } from '../render/post.js';
import { Effects } from './effects.js';
import { Hud } from './hud.js';
import { WEAPONS, MOVE, TEAM_NAMES, recoilAt } from '../data/weapons.js';
import { settings, actionsFor, ACTION_KIND } from '../settings.js';
import { DevConsole } from './console.js';
import { renderSettingsPanel, isCapturingBind } from '../ui/settingsui.js';
import * as audio from '../audio.js';
import { DEG, clamp, escapeHtml } from '../util.js';
import { forwardVec, raycastMap } from '../sim/physics.js';

const STEP = 1 / 64;
const $ = (id) => document.getElementById(id);

export class Game {
  constructor(o) {
    Object.assign(this, { renderer: o.renderer, world: o.world, role: o.role, localId: o.localId, net: o.net || null, quality: o.quality, onEnd: o.onEnd, onLeave: o.onLeave, ctx: o.ctx || {} });
    this.world.localId = this.localId;
    this.held = {}; this.codes = new Set(); this.pulses = {}; this.yaw = 0; this.pitch = 0; this.mdx = 0; this.mdy = 0;
    this.acc = 0; this.running = false; this.chars = new Map(); this.spotted = new Set(); this.spotT = 0;
    this.flash = 0; this.flashStrength = 0; this.hurt = 0; this.flinch = 0; this.specIdx = 0; this.viewTarget = null; this.specFirst = true; this.specYaw = 0; this.specPitch = 0; this.specId = null;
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
    this.sky = buildSky(def); S.add(this.sky);
    S.add(buildBackdrop(w.map, def));
    S.fog = new THREE.Fog(new THREE.Color(def.sky[1]).lerp(new THREE.Color(def.sky[0]), 0.35), q === 'low' ? 40 : 70, q === 'low' ? 140 : 260);
    S.environment = envMap || null; S.environmentIntensity = q === 'low' ? 0.3 : 0.42;
    // CS2-like daylight: a strong warm sun, cool sky fill from above and warm sand bounce from below
    this.hemi = new THREE.HemisphereLight(new THREE.Color(def.sky[0]).lerp(new THREE.Color(0xffffff), 0.45), 0xa88458, q === 'low' ? 1.15 : 0.95);
    S.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffe7c8, q === 'low' ? 2.7 : 3.5);
    const sd = this.sunDir = new THREE.Vector3(...def.sun).normalize();
    sun.position.copy(sd).multiplyScalar(90);
    S.add(sun); S.add(sun.target);
    const R = this.renderer;
    R.shadowMap.enabled = q !== 'low';
    this.shadowFollow = q === 'high';
    if (q !== 'low') {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera, half = this.shadowFollow ? 34 : Math.max(w.map.W, w.map.H) * w.map.cell * 0.6;
      sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 220;
      sun.shadow.bias = this.shadowFollow ? -0.0003 : -0.0006; sun.shadow.normalBias = this.shadowFollow ? 0.025 : 0.04;
      sun.shadow.radius = 2;
      R.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
      R.shadowMap.autoUpdate = q === 'high';
      R.shadowMap.needsUpdate = true;
    }
    this.mapMesh = buildMapScene(w.map, q);
    S.add(this.mapMesh);
    this.post = q === 'low' ? null : new Post(R, q, def.look || {});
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
    if (this.post) this.post.setSize();
    if (this.vm) { this.vm.cam.aspect = this.cam.aspect; this.vm.cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------ input
  // Keys go through the keybinds (settings.binds): two keys per action, mouse buttons and the wheel too.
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
        e.preventDefault();
        if (this.me && !this.me.alive && e.button === 0) this.cycleSpectate();
        this.onCode('Mouse' + e.button, true);
      },
      mu: (e) => this.onCode('Mouse' + e.button, false),
      wh: (e) => {
        if (document.pointerLockElement !== canvas || !this.running || this.ended) return;
        e.preventDefault();
        if (e.deltaY) this.onWheel(e.deltaY > 0 ? 'WheelDown' : 'WheelUp');
      },
      pl: () => this.onLockChange(),
      rs: () => this.resize(),
      cm: (e) => e.preventDefault(),
      blur: () => this.releaseAll(),
      ctp: () => this.lock(),
      // Ctrl+W can't be blocked in a normal window: ask before the tab closes mid-match
      bu: (e) => { if (this.running && !this.ended) { e.preventDefault(); e.returnValue = ''; return ''; } },
      fs: () => {
        if (document.fullscreenElement) { try { navigator.keyboard?.lock?.().catch(() => { }); } catch { } }
        else { try { navigator.keyboard?.unlock?.(); } catch { } }
      },
    };
    addEventListener('keydown', this.h.kd); addEventListener('keyup', this.h.ku);
    addEventListener('mousemove', this.h.mm); addEventListener('mousedown', this.h.md); addEventListener('mouseup', this.h.mu);
    addEventListener('wheel', this.h.wh, { passive: false });
    document.addEventListener('pointerlockchange', this.h.pl); addEventListener('resize', this.h.rs); addEventListener('contextmenu', this.h.cm); addEventListener('blur', this.h.blur);
    addEventListener('beforeunload', this.h.bu); document.addEventListener('fullscreenchange', this.h.fs);
    $('click-to-play').addEventListener('click', this.h.ctp);
    $('btn-resume').onclick = () => { $('pause-menu').classList.add('hidden'); this.lock(); };
    $('btn-leave').onclick = () => this.leave();
    $('btn-pause-settings').onclick = () => this.openSettings();
    $('ig-close').onclick = () => this.closeSettings();
    this.console = new DevConsole(this);
  }
  unbindInput() {
    removeEventListener('keydown', this.h.kd); removeEventListener('keyup', this.h.ku);
    removeEventListener('mousemove', this.h.mm); removeEventListener('mousedown', this.h.md); removeEventListener('mouseup', this.h.mu);
    removeEventListener('wheel', this.h.wh);
    document.removeEventListener('pointerlockchange', this.h.pl); removeEventListener('resize', this.h.rs); removeEventListener('contextmenu', this.h.cm); removeEventListener('blur', this.h.blur);
    removeEventListener('beforeunload', this.h.bu); document.removeEventListener('fullscreenchange', this.h.fs);
    $('click-to-play').removeEventListener('click', this.h.ctp);
    this.console?.detach();
  }
  lock() {
    const c = this.renderer.domElement;
    const req = (raw) => { try { const r = raw ? c.requestPointerLock({ unadjustedMovement: true }) : c.requestPointerLock(); if (r && r.catch) r.catch(() => { if (raw) req(false); }); } catch { if (raw) req(false); } };
    // raw mouse input (no Windows acceleration, avoids Chrome's jump bug); falls back to normal lock
    req(settings.rawInput !== false);
    // fullscreen + keyboard lock: Ctrl+W / Ctrl+T / Ctrl+N then reach the game instead of closing the tab
    if (settings.fullscreen && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
        try { navigator.keyboard?.lock?.().catch(() => { }); } catch { }
        if (!document.pointerLockElement && this.running && !this.ended) req(settings.rawInput !== false);
      }).catch(() => { });
    }
  }
  onLockChange() {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) { $('click-to-play').classList.add('hidden'); $('pause-menu').classList.add('hidden'); }
    else {
      this.releaseAll();
      if (!this.ended && !this.buyOpen && !this.console?.open && $('ingame-settings').classList.contains('hidden')) $('pause-menu').classList.remove('hidden');
    }
  }
  releaseAll() {
    if (this.held.scores) this.hud.showScoreboard(false);
    this.held = {}; this.codes.clear(); this.pulses = {};
  }
  onKey(e, down) {
    if (!this.running || isCapturingBind()) return;
    const c = e.code;
    const canvas = this.renderer.domElement, locked = document.pointerLockElement === canvas;
    const isConsoleKey = actionsFor(c).includes('console');
    if (this.console.open) {
      if (down && (isConsoleKey || c === 'Escape')) { e.preventDefault(); this.console.toggle(false); }
      return;
    }
    if (this.ended) return;
    if (down && isConsoleKey && settings.console && !e.repeat) { e.preventDefault(); this.console.toggle(true); return; }
    if (!$('ingame-settings').classList.contains('hidden')) { if (down && c === 'Escape') { e.preventDefault(); this.closeSettings(); } return; }
    // while playing, eat browser shortcuts (Ctrl+R reload, Ctrl+D bookmark, Ctrl+F find, Ctrl+1-9 tab switch…)
    if ((locked || this.buyOpen) && !['F5', 'F11', 'F12'].includes(c)) e.preventDefault();
    if (down && c === 'Escape') {
      if (this.buyOpen) this.toggleBuy(false);
      else if (locked) document.exitPointerLock();
      return;
    }
    if (!locked && !this.buyOpen) return;
    if (this.buyOpen && down && !actionsFor(c).includes('buy')) return;
    this.onCode(c, down);
  }
  onCode(code, down) {
    if (down) { if (this.codes.has(code)) return; this.codes.add(code); }
    else { if (!this.codes.has(code)) return; this.codes.delete(code); }
    // dead: jump switches between first- and third-person spectating
    if (down && this.me && !this.me.alive && !this.ended && actionsFor(code).includes('jump')) { this.specFirst = !this.specFirst; this.specId = null; return; }
    for (const a of actionsFor(code)) {
      if (ACTION_KIND[a] === 'held') {
        if (down) { this.held[a] = true; if (a === 'scores') this.hud.showScoreboard(true); }
        else if (!settings.binds[a].some((k) => k && this.codes.has(k))) { this.held[a] = false; if (a === 'scores') this.hud.showScoreboard(false); }
      } else if (down) this.press(a);
    }
  }
  // a wheel tick is a quick tap: held actions get a one-tick press (then one tick released, so
  // scrolling jump re-jumps the moment you land = bunny hop); others fire once
  onWheel(code) {
    const now = performance.now();
    for (const a of actionsFor(code)) {
      if (ACTION_KIND[a] === 'held') { const p = this.pulses[a] ||= { state: 0, queued: 0 }; p.queued = Math.min(3, p.queued + 1); }
      else { this._wheelT ||= {}; if (now - (this._wheelT[a] || 0) < 70) continue; this._wheelT[a] = now; this.press(a); }
    }
  }
  tickPulses(cmd) {
    const FIELD = { jump: 'jump', crouch: 'duck', attack: 'attack', attack2: 'attack2', reload: 'reload', use: 'use', walk: 'walk' };
    for (const [a, p] of Object.entries(this.pulses)) {
      if (p.state === 0) { if (p.queued > 0) { p.queued--; p.state = 1; } }
      else if (p.state === 1) p.state = 2;
      else p.state = p.queued > 0 ? (p.queued--, 1) : 0;
      const f = FIELD[a];
      if (f && cmd && document.pointerLockElement) {
        if (p.state === 1) cmd[f] = true;
        else if (p.state === 2 && !this.held[a]) cmd[f] = false;
      }
    }
  }
  press(a) {
    if (a === 'buy') { this.toggleBuy(); return; }
    if (this.buyOpen || a === 'console') return;
    const me = this.me; if (!me || !me.alive) return;
    const slot = { slot1: 'primary', slot2: 'secondary', slot3: 'melee', slot4: 'grenade', slot5: 'bomb' }[a];
    if (slot) this.world.action(this.localId, { type: 'slot', slot });
    else if (a === 'last') this.world.action(this.localId, { type: 'last' });
    else if (a === 'drop') { if (this.role === 'client') this.net.sendAction({ type: 'drop' }); else this.world.action(this.localId, { type: 'drop' }); }
    else if (a === 'inspect') this.vm.inspect();
    else if (a === 'nextweapon' || a === 'prevweapon') this.cycleWeapon(a === 'nextweapon' ? -1 : 1);
  }
  cycleWeapon(dir) {
    const me = this.me, inv = me.inv;
    const order = ['primary', 'secondary', 'melee', 'grenade', 'bomb'].filter((s) => s === 'melee' || (s === 'primary' && inv.primary) || (s === 'secondary' && inv.secondary) || (s === 'grenade' && inv.grenades.length) || (s === 'bomb' && inv.bomb));
    const i = order.indexOf(me.active);
    const next = order[(i + dir + order.length) % order.length];
    if (next && next !== me.active) this.world.action(this.localId, { type: 'slot', slot: next });
  }
  toggleBuy(force) {
    this.buyOpen = this.hud.toggleBuy(force);
    if (this.buyOpen) { this.releaseAll(); document.exitPointerLock(); } else this.lock();
  }
  openSettings() {
    $('pause-menu').classList.add('hidden');
    $('ingame-settings').classList.remove('hidden');
    renderSettingsPanel($('ig-body'), { inGame: true, onChange: (k) => this.settingsChanged(k) });
  }
  closeSettings() {
    $('ingame-settings').classList.add('hidden');
    if (!this.ended) $('pause-menu').classList.remove('hidden');
  }
  settingsChanged(k) {
    if (k === 'renderScale' || k === '*') this.resize();
    this.hud.settingsChanged?.();
  }
  buy(item) {
    const me = this.me; if (!me) return;
    if (this.role === 'client') this.net.sendAction({ type: 'buy', item });
    else this.world.buy(me, item);
  }
  buildCmd() {
    const h = this.held, me = this.me;
    const blocked = this.buyOpen || !document.pointerLockElement;
    const cmd = me.cmd;
    cmd.fwd = blocked ? 0 : (h.forward ? 1 : 0) - (h.back ? 1 : 0);
    cmd.side = blocked ? 0 : (h.right ? 1 : 0) - (h.left ? 1 : 0);
    cmd.jump = !blocked && !!h.jump; cmd.duck = !blocked && !!h.crouch; cmd.walk = !!h.walk;
    cmd.attack = !blocked && !!h.attack; cmd.attack2 = !blocked && !!h.attack2;
    cmd.reload = !!h.reload; cmd.use = !blocked && !!h.use;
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
    this.post?.dispose(); this.post = null; this.renderer.setRenderTarget(null);
    this.scene.traverse((o) => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); });
    this.renderer.shadowMap.autoUpdate = true;
    ['pause-menu', 'click-to-play', 'buy-menu', 'scoreboard', 'match-end', 'ingame-settings'].forEach((id) => $(id).classList.add('hidden'));
    this.console?.toggle(false, true);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => { });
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
      if (me && me.alive) this.tickPulses(me.cmd);
      if (this.infiniteAmmo && me) for (const it of [me.inv.primary, me.inv.secondary]) if (it) it.mag = WEAPONS[it.id].mag;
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
    if (!background) {
      // render with its own clock: on slow machines the background ticker can eat the frame time
      const rdt = this.lastRender ? Math.min(0.1, (now - this.lastRender) / 1000) : dt; this.lastRender = now;
      this.render(rdt);
    }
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
          { const ch = this.chars.get(e.id); if (ch) ch.fireT = 0; }
          if (this.specTarget && e.id === this.specTarget.id) this.vm.fire(this.ammoEmpty(p));
          if (mine) { this.vm.fire(this.ammoEmpty(me)); audio.play('shot', { kind: audio.shotKind(e.weapon), silenced: e.silenced }); if (!e.silenced && e.weapon !== 'knife') this.effects.flashLight(this.vmMuzzleWorld([this.cam.position.x, this.cam.position.y, this.cam.position.z]), 0.8); }
          else if (p) { const pos = this.charPos(p); audio.play('shot', { kind: audio.shotKind(e.weapon), silenced: e.silenced, pos: [pos.x, pos.y + 1.5, pos.z] }); this.muzzleFor(p); }
          break;
        }
        case 'tracer': { if (!mine || Math.random() < 0.35) this.effects.tracer(mine ? this.vmMuzzleWorld(e.from) : e.from, e.to, mine ? 0.4 : 0.75); break; }
        case 'impact': this.effects.impact(e.pos, e.normal); if (Math.random() < 0.3) audio.play('impact', { pos: e.pos }); break;
        case 'damage': {
          if (e.pos) { const att = w.players.get(e.attacker), vic = w.players.get(e.victim); let d = null;
            if (att && vic) { const dx = vic.pos.x - att.pos.x, dz = vic.pos.z - att.pos.z, l = Math.hypot(dx, dz) || 1; d = [dx / l, 0, dz / l]; }
            this.effects.blood(e.pos, d); }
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
          const ch = this.chars.get(e.victim); if (ch) {
            ch.deadT = 0; ch.deadSide = (Math.random() - 0.5) * 2; ch.deadHead = !!e.headshot;
            // fall away from the shooter: +1 = onto the back, -1 = forward onto the face
            const k = w.players.get(e.killer), v = w.players.get(e.victim);
            if (k && v && k !== v) { const dx = v.pos.x - k.pos.x, dz = v.pos.z - k.pos.z; const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw); ch.deadDir = (dx * fx + dz * fz) > 0 ? -1 : 1; }
            else ch.deadDir = Math.random() < 0.5 ? 1 : -1;
          }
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
        case 'reload': { const ch = this.chars.get(e.id); if (ch) { ch.reloadT = 0; ch.reloadDur = e.dur || 2.5; } }
          if (this.specTarget && e.id === this.specTarget.id) this.vm.reload(e.dur); if (mine) { this.vm.reload(e.dur); audio.play('reload', { dur: e.dur }); } else { const p = w.players.get(e.id); if (p) audio.play('reload', { pos: [p.pos.x, p.pos.y + 1, p.pos.z], dur: e.dur }); } break;
        case 'draw': if (mine) audio.play('draw'); break;
        case 'knife': if (mine || (this.specTarget && e.id === this.specTarget.id)) this.vm.knife(e.stab); audio.play('knife', { pos: mine ? null : this.posArr(e.id) }); break;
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
  ammoEmpty(p) {
    if (!p) return false;
    const it = p.active === 'primary' ? p.inv.primary : p.active === 'secondary' ? p.inv.secondary : null;
    return !!it && it.mag === 0;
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
      ch.fireT = (ch.fireT ?? 9) + dt; if (ch.reloadT != null) { ch.reloadT += dt; if (ch.reloadT > ch.reloadDur) ch.reloadT = null; }
      ch.crouchS = (ch.crouchS ?? 0) + ((p.ducked ? 1 : 0) - (ch.crouchS ?? 0)) * Math.min(1, dt * 12);
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const fwdV = p.vel.x * fx + p.vel.z * fz, sideV = p.vel.x * -fz + p.vel.z * fx;
      poseCharacter(ch.model, { phase: ch.phase, move: clamp(speed / 5, 0, 1), crouch: ch.crouchS, pitch: p.pitch, dead: p.alive ? null : ch.deadT, deadDir: ch.deadDir, deadSide: ch.deadSide, deadHead: ch.deadHead,
        air: p.alive && p.onGround === false ? 1 : 0, fwd: fwdV / 5.5, side: sideV / 5.5, fireT: ch.fireT, reload: ch.reloadT != null ? ch.reloadT / ch.reloadDur : null, t: performance.now() / 1000 });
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
    this.effects.update(dt, this.cam);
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
      this.viewTarget = null; this.specTarget = null; this.specId = null;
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
      // spectate. CS2 flow: ~2s death cam looking at your killer from where you died, then first person through a living teammate
      const sinceDeath = this.deathAt ? performance.now() - this.deathAt : 1e9;
      const mate = (p) => p && p.alive && p !== me && (w.cfg.mode === 'dm' || p.team === me.team);
      const deathCam = sinceDeath < 2200 && this.viewTarget && this.viewTarget.alive && !mate(this.viewTarget) && me;
      if (!deathCam) {
        if (!this.viewTarget || !this.viewTarget.alive) { this.viewTarget = null; this.cycleSpectate(); }
        else if (!mate(this.viewTarget) && [...w.players.values()].some(mate)) { this.viewTarget = null; this.cycleSpectate(); }
      }
      const t = this.viewTarget || me;
      const firstP = !deathCam && this.specFirst && t && t !== me && t.alive;
      if (deathCam) {
        // freeze-cam: rise a little from the body and turn to face the killer
        const kp = this.chars.get(t.id)?.model.position || t.pos;
        const k = Math.min(1, sinceDeath / 900), ease = k * k * (3 - 2 * k);
        const ex = me.pos.x, ey = me.pos.y + 1.1 + 0.9 * ease, ez = me.pos.z;
        const dx = kp.x - ex, dz = kp.z - ez, dist = Math.hypot(dx, dz) || 1;
        const pull = Math.min(1.2, dist * 0.25) * ease;
        cam.position.set(ex - dx / dist * pull, ey, ez - dz / dist * pull);
        if (!this._dcLook) this._dcLook = new THREE.Vector3(kp.x, kp.y + 1.5, kp.z);
        this._dcLook.lerp(new THREE.Vector3(kp.x, kp.y + 1.4, kp.z), Math.min(1, dt * 6));
        cam.lookAt(this._dcLook);
        this.specId = null; this.specTarget = null;
      } else if (firstP) {
        this._dcLook = null;
        // first person through their eyes: their weapon in hand, their view, scope and all
        const ch = this.chars.get(t.id);
        const tp = ch?.model.position || t.pos;
        if (this.specId !== t.id) { this.specId = t.id; this.specYaw = t.yaw; this.specPitch = t.pitch; this.vm.key = ''; }
        let dy = t.yaw - this.specYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const k = Math.min(1, dt * 22);
        this.specYaw += dy * k; this.specPitch += (t.pitch - this.specPitch) * k;
        const eye = MOVE.standEye - (MOVE.standEye - MOVE.crouchEye) * (t.crouchAmt || 0);
        cam.position.set(tp.x, tp.y + eye, tp.z);
        cam.rotation.order = 'YXZ';
        cam.rotation.set(this.specPitch, this.specYaw, 0, 'YXZ');
        if (ch) { ch.model.visible = false; ch.blob.visible = false; }
        const wid = w.weaponId(t), W = WEAPONS[wid];
        scoped = !!t.scoped && !!W.zoom;
        const fov = scoped ? W.zoom[t.scoped - 1] : settings.fov;
        if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
        this.vm.setTeam(t.team);
        this.vm.setWeapon(wid, this.skinFor(t, wid));
        this.specTarget = t;
      } else if (t) {
        this._dcLook = null;
        this.specId = null; this.specTarget = null;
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
      if (firstP) hidden = scoped;
      else {
        this.specTarget = null;
        if (cam.fov !== settings.fov) { cam.fov = settings.fov; cam.updateProjectionMatrix(); }
        hidden = true;
      }
    }
    audio.setListener(cam.position.x, cam.position.y, cam.position.z, cam.rotation.y);
    // viewmodel
    const vp = me?.alive ? me : this.specTarget || me;
    const speed = vp ? Math.hypot(vp.vel.x, vp.vel.z) : 0;
    const side = vp ? vp.vel.x * Math.cos(cam.rotation.y) - vp.vel.z * Math.sin(cam.rotation.y) : 0;
    this.vm.cam.fov = settings.vmFov;
    this.vm.cam.updateProjectionMatrix();
    const look = me?.alive ? { x: this.mdx, y: this.mdy } : { x: 0, y: 0 };
    this.vm.update(dt, { hidden, speed, side, vy: vp?.vel.y || 0, onGround: vp?.onGround, mdx: look.x, mdy: look.y, crouch: vp?.crouchAmt || 0, bobOn: settings.bob, moving: speed > 2 });
    this.mdx = 0; this.mdy = 0;
    // HUD
    const flashA = this.flash > 0 ? clamp(this.flash / 1.2, 0, 1) * (this.flashStrength > 0.3 ? 1 : 0.7) : 0;
    let spread = 0;
    if (me && me.alive) { const W = WEAPONS[w.weaponId(me)]; if (W.spread) spread = Math.min(30, w.inaccuracy(me, W) * 4.5); }
    this.hud.update(dt, { scoped: scoped && (me?.alive || !!this.specTarget), flash: flashA, hurt: this.hurt, spread, hidden, fps: this.fps });
    if (!document.pointerLockElement && !this.buyOpen && !this.ended && !this.console.open && $('pause-menu').classList.contains('hidden') && $('ingame-settings').classList.contains('hidden')) $('click-to-play').classList.remove('hidden');
    // draw
    // viewmodel lighting follows the sun, and dims when you stand in shadow
    if (this.sky) this.sky.userData.skyMat.uniforms.time.value += dt;
    if (!hidden && this.sunDir) {
      this._sunT = (this._sunT || 0) - dt;
      if (this._sunT <= 0) {
        this._sunT = 0.08;
        const sd = this.sunDir, p = cam.position;
        this._inSun = raycastMap(w.map, p.x, p.y, p.z, sd.x, sd.y, sd.z, 60).dist >= 59.5;
      }
      const sv = (this._sv ||= new THREE.Vector3()).copy(this.sunDir).applyQuaternion((this._iq ||= new THREE.Quaternion()).copy(cam.quaternion).invert());
      this.vm.setLighting(sv, this._inSun, dt, this.sun.color, this.hemi?.color, this.hemi?.groundColor);
    }
    if (this.shadowFollow) {
      // keep a tight, sharp shadow map centred on the camera; snap to shadow texels so edges don't crawl
      const sc = this.sun.shadow.camera, texel = (sc.right - sc.left) / this.sun.shadow.mapSize.x;
      const fx = cam.position.x + Math.sin(cam.rotation.y) * -12, fz = cam.position.z + Math.cos(cam.rotation.y) * -12;
      const tx = Math.round(fx / texel) * texel, tz = Math.round(fz / texel) * texel;
      this.sun.target.position.set(tx, 0, tz); this.sun.position.set(tx + this.sunDir.x * 90, this.sunDir.y * 90, tz + this.sunDir.z * 90);
      this.sun.target.updateMatrixWorld();
    }
    if (this.post) { this.post.render(this.scene, cam, this.vm.scene, this.vm.cam, !hidden, dt); return; }
    R.autoClear = false;
    R.setRenderTarget(null);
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
