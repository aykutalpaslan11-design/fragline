// Friends, online status and lobbies.
//  - Friend list: database (Supabase RPCs, or this browser's storage offline).
//  - Who is online: one Realtime presence channel everyone joins ("online").
//  - Invites: a Realtime broadcast to the friend's own channel ("user-<id>").
//  - Lobby: a presence channel per lobby; the leader picks the mode and starts, everyone follows.
import { uid } from './util.js';

export const LOBBY_MAX = 5;

export class Social {
  constructor(app) {
    this.app = app; this.backend = app.backend;
    this.online = new Map(); this.friends = []; this.invites = []; this.lobby = null;
    this.status = 'menu'; this.peer = uid(); this.listeners = {}; this.friendErr = null;
  }
  get myId() { return this.backend.userId; }
  on(ev, f) { (this.listeners[ev] ||= []).push(f); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => { try { f(d); } catch (e) { console.warn(e); } }); }

  async start() {
    this.stopped = false;
    try {
      this.presence = this.backend.realtime('online');
      this.presence.onPresence((list) => {
        this.online = new Map(list.filter((m) => m && m.uid).map((m) => [m.uid, m]));
        this.emit('change');
      });
      await this.presence.subscribe();
      await this.track();
    } catch (e) { console.warn('presence failed', e); }
    try {
      this.inbox = this.backend.realtime('user-' + this.myId);
      this.inbox.on('invite', (m) => this.onInvite(m));
      this.inbox.on('friend', () => this.refreshFriends());
      await this.inbox.subscribe();
    } catch (e) { console.warn('inbox failed', e); }
    await this.refreshFriends();
    this.poll = setInterval(() => { if (this.status !== 'game') this.refreshFriends(); }, 30000);
    // presence keep-alive (re-track so the status stays fresh)
    this.beat = setInterval(() => this.track(), 25000);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.poll); clearInterval(this.beat);
    this.leaveLobby(true);
    try { this.presence?.close(); } catch { }
    try { this.inbox?.close(); } catch { }
    this.presence = this.inbox = null;
  }
  async track() {
    const p = this.app.profile; if (!p || !this.presence) return;
    try {
      await this.presence.track({ uid: this.myId, username: p.username, level: p.level, status: this.status, lobby: this.lobby?.id || null, size: this.lobby?.members.length || 1, t: Date.now() });
    } catch { }
  }
  setStatus(s) { if (s !== this.status) { this.status = s; this.track(); this.emit('change'); } }

  // ------------------------------------------------------------ friends
  async refreshFriends() {
    try { this.friends = await this.backend.listFriends(); this.friendErr = null; }
    catch (e) { this.friendErr = e.message || String(e); }
    this.emit('change');
  }
  async addFriend(name) {
    const r = await this.backend.addFriend(name);
    await this.refreshFriends();
    if (r?.id && (r.result === 'sent' || r.result === 'accepted')) this.ping(r.id, 'friend', { from: this.myId });
    return r?.result || r;
  }
  async respond(id, accept) { await this.backend.respondFriend(id, accept); await this.refreshFriends(); if (accept) this.ping(id, 'friend', { from: this.myId }); }
  async remove(id) { await this.backend.removeFriend(id); await this.refreshFriends(); this.ping(id, 'friend', { from: this.myId }); }
  isOnline(id) { return this.online.has(id); }
  statusOf(id) { return this.online.get(id)?.status || 'offline'; }
  // one-off message to another player's personal channel
  ping(userId, event, payload) {
    const ch = this.backend.realtime('user-' + userId);
    ch.subscribe().then(() => { ch.send(event, payload); setTimeout(() => ch.send(event, payload), 600); setTimeout(() => ch.close(), 2500); }).catch(() => ch.close());
  }

  // ------------------------------------------------------------ invites
  async invite(friendId) {
    if (!this.lobby) await this.createLobby();
    if (this.lobby.members.length >= LOBBY_MAX) throw new Error('The lobby is full');
    const p = this.app.profile;
    this.ping(friendId, 'invite', { lobby: this.lobby.id, from: { uid: this.myId, username: p.username, level: p.level }, t: Date.now() });
  }
  onInvite(m) {
    if (!m?.lobby || this.lobby?.id === m.lobby) return;
    if (this.invites.some((i) => i.lobby === m.lobby)) return;
    this.invites = this.invites.filter((i) => i.from.uid !== m.from.uid);
    this.invites.push(m);
    setTimeout(() => { this.invites = this.invites.filter((i) => i !== m); this.emit('change'); }, 90000);
    this.emit('invite', m); this.emit('change');
  }
  async acceptInvite(m) {
    this.invites = this.invites.filter((i) => i !== m);
    if (this.app.game) throw new Error('Finish your match first');
    this.app.cancelQueue?.();
    await this.joinLobby(m.lobby, false);
  }
  declineInvite(m) { this.invites = this.invites.filter((i) => i !== m); this.emit('change'); }

  // ------------------------------------------------------------ lobby
  get inParty() { return !!this.lobby && this.lobby.members.length > 1; }
  get isLeader() { return !!this.lobby?.leader; }
  async createLobby() { await this.joinLobby(uid(), true); }
  async joinLobby(id, leader) {
    await this.leaveLobby(true);
    const ch = this.backend.realtime('lobby-' + id);
    const L = this.lobby = { id, leader, ch, members: [], leaderName: '', joinedAt: Date.now() };
    ch.onPresence((list) => {
      if (this.lobby !== L) return;
      L.members = list.filter((m) => m && m.uid).sort((a, b) => (b.leader - a.leader) || (a.joined - b.joined));
      const lead = L.members.find((m) => m.leader);
      if (lead) { L.seenLeader = true; L.leaderName = lead.username; }
      if (!leader && L.seenLeader && !lead) { this.leaveLobby(true); this.emit('notice', 'The lobby leader left, so the lobby closed.'); return; }
      if (!leader && !lead && Date.now() - L.joinedAt > 8000) { this.leaveLobby(true); this.emit('notice', 'That lobby is gone.'); return; }
      if (!leader && L.members.length > LOBBY_MAX && L.members[L.members.length - 1].uid === this.myId) { this.leaveLobby(true); this.emit('notice', 'That lobby is full.'); return; }
      this.track();
      this.emit('change');
    });
    ch.on('start', (m) => this.onLobbyStart(m));
    ch.on('disband', () => { if (!L.leader && this.lobby === L) { this.leaveLobby(true); this.emit('notice', 'The leader closed the lobby.'); } });
    ch.on('kick', (m) => { if (m.uid === this.myId && this.lobby === L) { this.leaveLobby(true); this.emit('notice', 'You were removed from the lobby.'); } });
    ch.on('opts', (o) => { if (this.lobby === L) { L.opts = o; this.emit('change'); } });
    ch.on('queue', (q) => { if (this.lobby === L && !L.leader) { L.queue = q; this.emit('change'); } });
    await ch.subscribe();
    const p = this.app.profile;
    await ch.track({ uid: this.myId, username: p.username, level: p.level, title: p.title, badge: p.badge, skins: this.app.loadoutSkins(), peer: this.peer, leader: !!leader, joined: Date.now() });
    this.status = 'lobby'; this.track(); this.emit('change');
  }
  async leaveLobby(quiet) {
    const L = this.lobby; if (!L) return;
    this.lobby = null;
    try { if (L.leader) L.ch.send('disband', {}); } catch { }
    setTimeout(() => { try { L.ch.close(); } catch { } }, L.leader ? 300 : 0);
    if (this.status === 'lobby') this.status = 'menu';
    this.track(); this.emit('change');
    if (!quiet) this.emit('notice', 'You left the lobby.');
  }
  kick(userId) { if (this.isLeader) this.lobby.ch.send('kick', { uid: userId }); }
  // leader shares what is selected so members can see it
  shareOpts(o) { if (this.isLeader) { this.lobby.opts = o; this.lobby.ch.send('opts', o); } }
  shareQueue(q) { if (this.isLeader) this.lobby.ch.send('queue', q); }
  // the other lobby members, as match players
  partyPlayers() {
    return (this.lobby?.members || []).filter((m) => m.uid !== this.myId).map((m) => ({ peer: m.peer, name: m.username, level: m.level, title: m.title, badge: m.badge, skins: m.skins }));
  }
  // leader -> members: join this match
  startTogether(m) {
    const L = this.lobby; if (!L) return;
    const send = () => { try { L.ch.send('start', m); } catch { } };
    send(); let n = 0;
    const t = setInterval(() => { if (this.lobby !== L || ++n > 4) return clearInterval(t); send(); }, 700);
  }
  onLobbyStart(m) {
    if (!this.lobby || this.lobby.leader || this.lastStart === m.matchId) return;
    if (!m.players?.some((p) => p.peer === this.peer)) return;
    if (this.app.game) return;
    this.lastStart = m.matchId;
    this.lobby.queue = null;
    this.app.joinMatch({ ...m, isHost: m.host === this.peer, peerId: this.peer }, { mode: m.mode, size: m.size, mapId: m.mapId });
  }
}
