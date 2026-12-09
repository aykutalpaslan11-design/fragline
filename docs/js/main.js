// App bootstrap: renderer, accounts, menus, starting matches (bots / online).
import * as THREE from 'three';
import { RoomEnvironment } from '../vendor/addons/RoomEnvironment.js';
import { createBackend } from './backend.js';
import { settings, effectiveQuality } from './settings.js';
import { MenuStage, Inspector, Thumbs } from './render/viewer.js';
import { World, matchConfig } from './sim/world.js';
import { botName } from './sim/bots.js';
import { Game } from './game/client.js';
import { Matchmaker, HostNet, ClientNet } from './net.js';
import { ITEMS } from './data/items.js';
import { WEAPONS } from './data/weapons.js';
import * as audio from './audio.js';
import { Menu } from './ui/menu.js';
import { Social } from './social.js';
import { loadAgents } from './render/agents.js';
import { CONFIG } from './config.js';
import { pick, uid } from './util.js';

const $ = (id) => document.getElementById(id);
const quality = effectiveQuality();

function setLoading(p, text) { $('loading-fill').style.width = Math.round(p * 100) + '%'; if (text) $('loading-text').textContent = text; }
export function showScreen(id) { document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id)); }
export function toast(msg, ms = 3500) { const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = msg; $('toasts').appendChild(d); setTimeout(() => d.remove(), ms); }

class App {
  async boot() {
    setLoading(0.1, 'Starting renderer…');
    const canvas = $('gl');
    let R;
    try { R = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance' }); }
    catch (e) { setLoading(1, 'WebGL is not available on this device/browser. Try Chrome, Edge or Firefox with hardware acceleration on.'); return; }
    R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    R.outputColorSpace = THREE.SRGBColorSpace;
    R.setPixelRatio(quality === 'low' ? 0.85 : Math.min(devicePixelRatio, 1.5));
    R.setSize(innerWidth, innerHeight);
    this.R = R;
    setLoading(0.25, 'Loading agents…');
    await loadAgents();
    setLoading(0.4, 'Lighting…');
    const pm = new THREE.PMREMGenerator(R);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.stage = new MenuStage(R, this.env);
    this.inspector = new Inspector(R, this.env);
    this.thumbs = new Thumbs(R, this.env);
    setLoading(0.55, 'Connecting…');
    this.backend = createBackend();
    let session = null;
    try { session = await this.backend.init(); } catch (e) { console.warn(e); }
    this.menu = new Menu(this);
    setLoading(1, 'Ready');
    addEventListener('resize', () => { if (!this.game) { R.setSize(innerWidth, innerHeight); this.stage.resize(); } });
    addEventListener('pointerdown', () => audio.initAudio(), { once: false });
    audio.setVolume(settings.volume);
    if (session) await this.enterMenu(); else this.showAuth();
    this.loop();
  }
  loop() {
    let last = performance.now();
    const tick = () => {
      requestAnimationFrame(tick);
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (this.game) return;
      if (this.inspecting) this.inspector.render(dt); else this.stage.render(dt);
    };
    tick();
  }
  showAuth() { showScreen('auth'); this.menu.initAuth(); }
  async enterMenu() {
    await this.refresh();
    showScreen('menu');
    this.menu.renderAll();
    if (!this.social) {
      const so = this.social = new Social(this);
      so.on('change', () => this.menu.renderSocial());
      so.on('invite', (m) => this.menu.showInvite(m));
      so.on('notice', (t) => toast(t));
      so.start().then(() => this.menu.renderSocial());
    } else this.social.setStatus(this.social.lobby ? 'lobby' : 'menu');
  }
  async signOut() {
    this.cancelQueue();
    this.social?.stop(); this.social = null;
    await this.backend.signOut();
    this.showAuth();
  }
  async refresh() {
    this.profile = await this.backend.getProfile();
    this.inventory = await this.backend.getInventory();
    this.updateStage();
  }
  loadoutSkins(profile = this.profile, inventory = this.inventory) {
    const out = {};
    for (const [slot, id] of Object.entries(profile.loadout || {})) {
      const it = inventory.find((i) => i.id === id);
      if (it && ITEMS[it.def]) out[slot] = { def: it.def, float: it.float, seed: it.seed };
    }
    return out;
  }
  updateStage() {
    const skins = this.loadoutSkins();
    const team = this.menu?.playOpts?.team === 'T' ? 'T' : 'CT';
    const wid = team === 'T' ? 'ak47' : 'm4a1';
    this.stage.setLoadout(team, skins.knife && !skins[wid] ? 'knife' : wid, skins.knife && !skins[wid] ? skins.knife : skins[wid] || null);
  }

  // ------------------------------------------------------------ matches
  botSkins() {
    const out = {};
    const all = Object.values(ITEMS).filter((i) => i.kind === 'skin' && !i.isDefault);
    for (const w of ['glock', 'usp', 'deagle', 'mp9', 'famas', 'ak47', 'm4a1', 'awm']) {
      if (Math.random() < 0.3) { const list = all.filter((i) => i.weapon === w); if (list.length) out[w] = { def: pick(list).id, float: Math.random() * 0.5, seed: Math.floor(Math.random() * 1000) }; }
    }
    if (Math.random() < 0.15) { const ks = Object.values(ITEMS).filter((i) => i.kind === 'knife' && !i.isDefault); out.knife = { def: pick(ks).id, float: Math.random() * 0.08, seed: Math.floor(Math.random() * 1000) }; }
    return out;
  }
  myPlayerInfo(id) {
    const p = this.profile;
    return { id, name: p.username, level: p.level, title: p.title, badge: p.badge, skins: this.loadoutSkins() };
  }
  startBots(o) {
    if (this.social?.inParty && this.social.isLeader) return this.startParty(o);
    const cfg = matchConfig({ mode: o.mode, teamSize: o.size, mapId: o.mapId, difficulty: o.difficulty });
    const world = new World(cfg, 'local');
    const myTeam = o.mode === 'dm' ? 'FFA' : o.team === 'auto' ? (Math.random() < 0.5 ? 'T' : 'CT') : o.team;
    const myId = 'me';
    world.addPlayer({ ...this.myPlayerInfo(myId), team: myTeam });
    let n = 0;
    if (o.mode === 'dm') { const count = Math.max(3, o.size * 2 - 1); for (let i = 0; i < count; i++) world.addPlayer({ id: 'bot' + i, name: botName(n++), team: 'FFA', isBot: true, level: 1 + Math.floor(Math.random() * 30), skins: this.botSkins() }); }
    else for (const team of ['T', 'CT']) { const count = o.size - (team === myTeam ? 1 : 0); for (let i = 0; i < count; i++) world.addPlayer({ id: 'bot' + n, name: botName(n++), team, isBot: true, level: 1 + Math.floor(Math.random() * 30), skins: this.botSkins() }); }
    world.start();
    this.launch(world, 'local', myId, null, { vsBots: true, difficulty: o.difficulty });
  }
  // lobby leader: everyone in the lobby joins one match the leader hosts; bots fill the rest
  startParty(o) {
    const so = this.social, myPeer = uid();
    const p = this.profile;
    const players = [{ peer: myPeer, name: p.username, level: p.level, title: p.title, badge: p.badge, skins: this.loadoutSkins() }, ...so.partyPlayers()];
    const split = !!so.lobby.opts?.split && o.mode !== 'dm';
    const team = o.team === 'auto' ? (Math.random() < 0.5 ? 'T' : 'CT') : o.team;
    const teams = {};
    players.forEach((pl, i) => { teams[pl.peer] = o.mode === 'dm' ? 'FFA' : split ? (i % 2 === 0 ? team : team === 'T' ? 'CT' : 'T') : team; });
    const per = { CT: 0, T: 0 }; Object.values(teams).forEach((t) => per[t] = (per[t] || 0) + 1);
    const size = Math.max(o.size, per.CT || 0, per.T || 0);
    const m = { matchId: uid(), host: myPeer, players, teams, mode: o.mode, size, mapId: o.mapId, difficulty: o.difficulty, party: true, split };
    so.startTogether(m);
    this.joinMatch({ ...m, isHost: true, peerId: myPeer }, o);
  }
  launch(world, role, localId, net, xpCtx) {
    this.social?.setStatus('game');
    audio.initAudio();
    this.inspecting = false;
    showScreen('game');
    const game = new Game({
      renderer: this.R, envMap: this.env, world, role, localId, net, quality,
      onEnd: (r) => this.finishMatch({ ...r, ...xpCtx }),
      onLeave: (r) => { this.finishMatch({ ...r, ...xpCtx }).finally(() => this.exitToMenu()); },
      ctx: { exitToMenu: () => this.exitToMenu(), openSettings: () => toast('Open Settings from the main menu (leave the match first). Sensitivity can also be changed there.') },
    });
    this.game = game;
    net?.attach(world, game);
    game.start();
  }
  async finishMatch(r) {
    if (this._reported) return this._reported;
    const res = this.backend.reportMatch(r).then((out) => { this.pendingLevelUps = out.levelUps; return out; });
    this._reported = res;
    return res;
  }
  async exitToMenu() {
    if (this.game) { this.game.dispose(); this.game = null; }
    this._reported = null;
    this.R.setPixelRatio(quality === 'low' ? 0.85 : Math.min(devicePixelRatio, 1.5));
    this.R.setSize(innerWidth, innerHeight); this.stage.resize();
    this.R.shadowMap.enabled = false;
    await this.enterMenu();
    if (this.pendingLevelUps?.length) { this.menu.showLevelUps(this.pendingLevelUps); this.pendingLevelUps = null; }
  }

  // ------------------------------------------------------------ online
  async queue(o) {
    const so = this.social;
    if (so?.lobby && !so.isLeader && so.inParty) { toast('Only the lobby leader can start the queue.'); this.menu.queueStop(); return; }
    if (so?.inParty) {
      o = { ...o, party: so.partyPlayers() };
      const n = o.party.length + 1;
      if (o.mode !== 'dm' && n > o.size) { toast(`Your lobby has ${n} players — pick ${n}v${n} or bigger.`); this.menu.queueStop(); return; }
      so.shareQueue({ searching: true, mode: o.mode, size: o.size });
    }
    const me = { username: this.profile.username, level: this.profile.level, title: this.profile.title, badge: this.profile.badge, skins: this.loadoutSkins() };
    const mm = new Matchmaker(this.backend, me, o);
    this.mm = mm;
    so?.setStatus('queue');
    mm.on('status', (s) => this.menu.queueStatus(s));
    mm.on('alone', () => { this.menu.queueStop(); toast('Nobody else is queuing right now — starting a match with bots.'); this.startBots({ ...o, difficulty: 'normal', team: 'auto' }); });
    mm.on('found', (m) => {
      this.menu.queueStop();
      // bring the lobby along: members connect to the same match with their own ids
      if (so?.inParty && so.isLeader) so.startTogether({ ...m, isHost: undefined, peerId: undefined });
      this.joinMatch(m, o);
    });
    try { await mm.start(); } catch (e) { this.menu.queueStop(); toast('Matchmaking failed: ' + e.message); }
  }
  cancelQueue() {
    if (this.mm && this.social?.isLeader) this.social.shareQueue({ searching: false });
    if (this.mm && this.social?.status === 'queue') this.social.setStatus(this.social.lobby ? 'lobby' : 'menu');
    this.mm?.cancel(); this.mm = null;
  }
  joinMatch(m, o) {
    toast(m.isHost ? 'Match found! You are hosting — connecting players…' : 'Match found! Connecting to host…');
    if (m.isHost) {
      const net = new HostNet(this.backend, m, (missing) => {
        const cfg = matchConfig({ mode: m.mode, teamSize: m.size, mapId: m.mapId, difficulty: m.difficulty || 'normal', online: true });
        const world = new World(cfg, 'host');
        const humans = m.players.filter((p) => !missing.includes(p.peer));
        // assign teams alternately in queue order
        let n = 0; const teams = { T: 0, CT: 0 };
        humans.forEach((p, i) => {
          const team = m.mode === 'dm' ? 'FFA' : m.teams?.[p.peer] || (i % 2 === 0 ? 'CT' : 'T');
          teams[team] = (teams[team] || 0) + 1;
          world.addPlayer({ id: p.peer, name: p.name, team, level: p.level, title: p.title, badge: p.badge, skins: p.skins, remote: p.peer !== m.peerId });
        });
        if (m.mode === 'dm') { for (let i = humans.length; i < Math.max(4, humans.length); i++) world.addPlayer({ id: 'bot' + i, name: botName(n++), team: 'FFA', isBot: true, skins: this.botSkins() }); }
        else for (const t of ['T', 'CT']) for (let i = teams[t] || 0; i < m.size; i++) world.addPlayer({ id: 'bot' + t + i, name: botName(n++), team: t, isBot: true, skins: this.botSkins() });
        world.start();
        this.launch(world, 'host', m.peerId, net, m.party && !m.split ? { vsBots: true, difficulty: m.difficulty || 'normal' } : { vsBots: false });
        if (missing.length) toast(`${missing.length} player(s) could not connect — bots filled in.`);
      });
      net.start().catch((e) => toast('Could not host: ' + e.message));
    } else {
      const net = new ClientNet(this.backend, m, (init) => {
        const world = new World(init.cfg, 'client');
        for (const p of init.players) world.addPlayer({ ...p, remote: true, isBot: p.isBot });
        world.phase = 'waiting';
        this.launch(world, 'client', init.you, net, m.party && !m.split ? { vsBots: true, difficulty: m.difficulty || 'normal' } : { vsBots: false });
      }, (err) => { toast(err); net.close(); });
      net.start().catch((e) => toast('Could not join: ' + e.message));
    }
  }
}

const app = new App();
window.__fragline = app;
app.boot();
