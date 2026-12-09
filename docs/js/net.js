// Online play with zero server cost:
//  - Matchmaking + WebRTC signaling go through Supabase Realtime (free tier) or BroadcastChannel offline.
//  - The match itself runs peer-to-peer: one player hosts the authoritative World, others connect over WebRTC.
import { CONFIG } from './config.js';
import { uid } from './util.js';
import { MOVE } from './data/weapons.js';

export function queueSize(mode, size) { return mode === 'dm' ? 2 : size * 2; }

export class Matchmaker {
  constructor(backend, me, opts) {
    this.backend = backend; this.me = me; this.opts = opts; // opts: {mode, size, mapId, fillBots}
    this.peerId = uid(); this.joined = Date.now(); this.done = false; this.listeners = {};
  }
  on(ev, f) { (this.listeners[ev] ||= []).push(f); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => f(d)); }
  async start() {
    const { mode, size } = this.opts;
    this.need = mode === 'dm' ? 8 : size * 2;
    this.min = mode === 'dm' ? 2 : size * 2;
    this.ch = this.backend.realtime(`mm-${mode}-${size}`);
    this.ch.onPresence((list) => { this.list = list.filter(Boolean); this.evaluate(); });
    this.ch.on('match', (m) => this.onMatch(m));
    await this.ch.subscribe();
    // a party (lobby) queues as one entry: the leader carries the other members with it
    await this.ch.track({ peer: this.peerId, name: this.me.username, level: this.me.level, title: this.me.title, badge: this.me.badge, skins: this.me.skins, joined: this.joined, map: this.opts.mapId, party: this.opts.party || [] });
    this.timer = setInterval(() => this.evaluate(), 1000);
  }
  sorted() { return (this.list || []).slice().sort((a, b) => a.joined - b.joined || (a.peer < b.peer ? -1 : 1)); }
  evaluate() {
    if (this.done) return;
    const L = this.sorted();
    const units = L.map((e) => ({ e, n: 1 + (e.party?.length || 0) }));
    const total = units.reduce((a, u) => a + u.n, 0);
    this.emit('status', { players: total, need: this.need });
    const waited = (Date.now() - this.joined) / 1000;
    const iAmFirst = L[0] && L[0].peer === this.peerId;
    if (!iAmFirst) return;
    const dm = this.opts.mode === 'dm';
    // take whole parties in queue order while they fit (a party never gets split up)
    const per = dm ? this.need : this.opts.size;
    const out = []; let n = 0;
    for (const u of units) if (u.n <= per && n + u.n <= this.need) { out.push(u); n += u.n; }
    if (!out.length || out[0].e.peer !== this.peerId) return;
    let ok = false;
    if (n >= this.need) ok = true;
    else if (dm && n >= this.min && waited > 20) ok = true;
    else if (this.opts.fillBots && waited > 45 && out.length >= 2) ok = true;
    else if (this.opts.fillBots && waited > 45 && out.length === 1) { this.done = true; clearInterval(this.timer); this.ch.close(); this.emit('alone'); return; }
    if (!ok) return;
    // teams: biggest parties first, each into the team with more room
    const teams = {}, room = { CT: per, T: per };
    for (const u of out.slice().sort((a, b) => b.n - a.n)) {
      const t = dm ? 'FFA' : room.CT >= room.T ? 'CT' : 'T';
      if (!dm) room[t] -= u.n;
      for (const p of [u.e, ...(u.e.party || [])]) teams[p.peer] = t;
    }
    const players = out.flatMap((u) => [u.e, ...(u.e.party || []).map((p) => ({ ...p }))]);
    const m = { matchId: uid(), host: this.peerId, players, teams, mode: this.opts.mode, size: this.opts.size, mapId: this.opts.mapId };
    this.ch.send('match', m);
    this.onMatch(m);
  }
  onMatch(m) {
    if (this.done || !m.players.some((p) => p.peer === this.peerId)) return;
    this.done = true;
    clearInterval(this.timer);
    const isHost = m.host === this.peerId;
    if (isHost) {
      // repeat the announcement a few times in case someone missed it, then leave the queue
      let n = 0;
      const again = setInterval(() => { this.ch.send('match', m); if (++n >= 4) { clearInterval(again); this.ch.close(); } }, 1000);
    } else this.ch.close();
    this.emit('found', { ...m, isHost, peerId: this.peerId });
  }
  cancel() { this.done = true; clearInterval(this.timer); this.ch?.close(); }
}

const RTC_CFG = () => ({ iceServers: CONFIG.ICE_SERVERS });

// one WebRTC link (host <-> one client)
class Link {
  constructor(sig, me, other, isOfferer, onMsg, onState) {
    this.sig = sig; this.me = me; this.other = other; this.onMsg = onMsg; this.onState = onState;
    this.pc = new RTCPeerConnection(RTC_CFG());
    this.open = 0; this.pending = []; this.created = performance.now();
    this.pc.onicecandidate = (e) => { if (e.candidate) this.sig.send('signal', { from: me, to: other, ice: e.candidate.toJSON() }); };
    this.pc.onconnectionstatechange = () => { const s = this.pc.connectionState; if (s === 'failed' || s === 'closed' || s === 'disconnected') this.onState('down'); };
    const setup = (dc) => {
      dc.onopen = () => { this.open++; if (this.open === 2) this.onState('up'); };
      dc.onclose = () => this.onState('down');
      dc.onmessage = (e) => { try { this.onMsg(JSON.parse(e.data)); } catch { } };
      if (dc.label === 'u') this.u = dc; else this.r = dc;
    };
    if (isOfferer) {
      setup(this.pc.createDataChannel('r', { ordered: true }));
      setup(this.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
      this.pc.createOffer().then((o) => this.pc.setLocalDescription(o)).then(() => this.sig.send('signal', { from: me, to: other, sdp: this.pc.localDescription.toJSON() }));
    } else this.pc.ondatachannel = (e) => setup(e.channel);
  }
  async signal(m) {
    if (m.sdp) {
      await this.pc.setRemoteDescription(m.sdp);
      for (const c of this.pending) await this.pc.addIceCandidate(c).catch(() => { });
      this.pending = [];
      if (m.sdp.type === 'offer') { const a = await this.pc.createAnswer(); await this.pc.setLocalDescription(a); this.sig.send('signal', { from: this.me, to: this.other, sdp: this.pc.localDescription.toJSON() }); }
    } else if (m.ice) {
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(m.ice).catch(() => { }); else this.pending.push(m.ice);
    }
  }
  send(obj, reliable = true) {
    const dc = reliable ? this.r : this.u;
    if (dc && dc.readyState === 'open') { try { dc.send(JSON.stringify(obj)); } catch { } }
  }
  close() { try { this.pc.close(); } catch { } }
}

// ------------------------------------------------------------ HOST
export class HostNet {
  constructor(backend, match, onReady) {
    this.match = match; this.links = new Map(); this.ready = new Set(); this.onReady = onReady;
    this.sig = backend.realtime('match-' + match.matchId);
    this.sig.on('signal', (m) => { if (m.to === match.peerId) this.links.get(m.from)?.signal(m); });
    // a client says it is listening: (re)send our offer if we are not connected yet
    this.sig.on('hello', (m) => {
      if (!this.expected.has(m.from) || this.ready.has(m.from) || this.started) return;
      const l = this.links.get(m.from);
      if (l && performance.now() - l.created < 2500) return;
      l?.close(); this.connect(m.from);
    });
    this.expected = new Set(match.players.map((p) => p.peer).filter((p) => p !== match.peerId));
    this.snapT = 0; this.evBuf = []; this.pingT = 0; this.world = null; this.game = null;
  }
  async start() {
    await this.sig.subscribe();
    for (const peer of this.expected) this.connect(peer);
    // give everyone 15 s to connect, then start with whoever made it
    this.deadline = setTimeout(() => this.finishConnecting(), 15000);
  }
  connect(peer) {
    const link = new Link(this.sig, this.match.peerId, peer, true, (m) => this.onMsg(peer, m), (s) => this.onLinkState(peer, s));
    this.links.set(peer, link);
  }
  onLinkState(peer, s) {
    if (s === 'up') { this.ready.add(peer); if (this.ready.size === this.expected.size) this.finishConnecting(); }
    if (s === 'down' && this.world) {
      const p = this.world.players.get(peer);
      if (p && p.remote) { this.links.delete(peer); this.world.botify?.(p); this.game?.hud.note(`${p.name} disconnected — a bot takes over`); }
    }
  }
  finishConnecting() {
    if (this.started) return;
    this.started = true; clearTimeout(this.deadline);
    const missing = [...this.expected].filter((p) => !this.ready.has(p));
    for (const m of missing) { this.links.get(m)?.close(); this.links.delete(m); }
    this.onReady(missing);
  }
  // called by main after the world is created
  attach(world, game) {
    this.world = world; this.game = game;
    world.botify = (p) => world.convertToBot(p);
    const init = { t: 'init', cfg: world.cfg, players: [...world.players.values()].map((p) => ({ id: p.id, name: p.name, team: p.team, isBot: p.isBot, level: p.level, title: p.title, badge: p.badge, skins: p.skins })) };
    for (const [peer, l] of this.links) l.send({ ...init, you: peer });
  }
  onMsg(peer, m) {
    const w = this.world; if (!w) return;
    const p = w.players.get(peer); if (!p) return;
    if (m.t === 'st') {
      p.pos.x = m.p[0]; p.pos.y = m.p[1]; p.pos.z = m.p[2]; p.vel.x = m.v[0]; p.vel.y = m.v[1]; p.vel.z = m.v[2];
      p.yaw = m.a[0]; p.pitch = m.a[1]; p.ducked = !!m.d; p.height = p.ducked ? MOVE.crouchHeight : MOVE.standHeight; p.onGround = !!m.g;
      if (m.s && m.s !== p.active) p.active = m.s;
      p.useHeld = !!m.u; p.cmd.attack = !!m.at && p.active === 'bomb';
      p.scoped = m.sc | 0;
    } else if (m.t === 'act') w.action(peer, m.a);
    else if (m.t === 'ping') this.links.get(peer)?.send({ t: 'pong', c: m.c }, false);
    else if (m.t === 'rtt') p.rtt = m.v;
  }
  onLocalEvents(evs) {
    for (const e of evs) if (!['draw'].includes(e.type)) this.evBuf.push(e);
  }
  update(dt) {
    if (!this.world) return;
    if (this.evBuf.length) { const msg = { t: 'ev', e: this.evBuf }; for (const l of this.links.values()) l.send(msg); this.evBuf = []; }
    this.snapT -= dt;
    if (this.snapT <= 0) { this.snapT = 1 / 20; const s = { t: 's', s: this.world.snapshot() }; for (const l of this.links.values()) l.send(s, false); }
  }
  sendAction(a) { this.world.action(this.world.localId, a); }
  statusText() { return `Hosting · ${this.links.size} peer${this.links.size === 1 ? '' : 's'}`; }
  close() { for (const l of this.links.values()) l.close(); this.sig.close(); clearTimeout(this.deadline); }
}

// ------------------------------------------------------------ CLIENT
export class ClientNet {
  constructor(backend, match, onInit, onFail) {
    this.match = match; this.onInit = onInit; this.onFail = onFail;
    this.sig = backend.realtime('match-' + match.matchId);
    this.sig.on('signal', (m) => {
      if (m.to !== match.peerId || m.from !== match.host) return;
      // a new offer means the host restarted the connection
      if (m.sdp && m.sdp.type === 'offer' && this.link) { this.link.close(); this.link = null; }
      if (!this.link) this.link = new Link(this.sig, match.peerId, match.host, false, (x) => this.onMsg(x), (s) => this.onState(s));
      this.link.signal(m);
    });
    this.stT = 0; this.pingT = 0; this.rtt = 0.1; this.world = null; this.game = null; this.lastSnap = 0;
  }
  async start() {
    await this.sig.subscribe();
    this.sig.send('hello', { from: this.match.peerId });
    this.helloT = setInterval(() => { if (this.inited || this.closed) clearInterval(this.helloT); else if (!this.link || this.link.open < 2) this.sig.send('hello', { from: this.match.peerId }); }, 3000);
    this.failT = setTimeout(() => { if (!this.inited) this.onFail('Could not connect to the host (their network may block peer-to-peer). Try again.'); }, 20000);
  }
  onState(s) { if (s === 'down' && this.inited && !this.closed) { this.game?.hud.message('HOST LEFT', 'The match has ended', 5); setTimeout(() => this.game?.endMatch({ winner: null, score: this.world.score }), 1500); } }
  attach(world, game) { this.world = world; this.game = game; }
  onMsg(m) {
    if (m.t === 'init') { this.inited = true; clearTimeout(this.failT); this.onInit(m); return; }
    if (!this.world) return;
    if (m.t === 's') { this.world.applySnapshot(m.s); this.lastSnap = performance.now(); }
    else if (m.t === 'ev') {
      const evs = m.e;
      for (const e of evs) if (e.type === 'round_start' && e.spawns) {/* handled by game */ }
      this.game?.onNetEvents(evs);
    } else if (m.t === 'pong') { this.rtt = this.rtt * 0.7 + ((performance.now() - m.c) / 1000) * 0.3; }
  }
  onLocalEvents() { }
  update(dt) {
    const w = this.world; if (!w || !this.link) return;
    const me = w.players.get(w.localId);
    // forward queued actions (shots, buys, throws)
    for (const a of w.outbox.splice(0)) this.link.send({ t: 'act', a });
    this.stT -= dt;
    if (me && this.stT <= 0) {
      this.stT = 1 / 30;
      this.link.send({ t: 'st', p: [+me.pos.x.toFixed(3), +me.pos.y.toFixed(3), +me.pos.z.toFixed(3)], v: [+me.vel.x.toFixed(2), +me.vel.y.toFixed(2), +me.vel.z.toFixed(2)], a: [+me.yaw.toFixed(3), +me.pitch.toFixed(3)], d: me.ducked ? 1 : 0, g: me.onGround ? 1 : 0, s: me.active, u: me.cmd.use ? 1 : 0, at: me.cmd.attack ? 1 : 0, sc: me.scoped | 0 }, false);
    }
    this.pingT -= dt;
    if (this.pingT <= 0) { this.pingT = 1; this.link.send({ t: 'ping', c: performance.now() }, false); this.link.send({ t: 'rtt', v: this.rtt }); }
  }
  sendAction(a) { this.link?.send({ t: 'act', a }); }
  statusText() { return `Ping ${Math.round(this.rtt * 1000)} ms`; }
  close() { this.closed = true; this.link?.close(); this.sig.close(); clearTimeout(this.failT); clearInterval(this.helloT); }
}
