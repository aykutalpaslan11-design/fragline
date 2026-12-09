// Accounts, profile, inventory, XP, case opening.
// SupabaseBackend = real online accounts (free tier). LocalBackend = offline, saved in this browser.
import { CONFIG } from './config.js';
import { ITEMS, CASES, RANDOM_CASE_POOL, rollCase, rollTradeUp, tradeUpCheck } from './data/items.js';
import { XP, xpForLevel, MILESTONES } from './data/progression.js';
import { uid, pick } from './util.js';

const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

// ------------------------------------------------------------ shared XP logic (mirrors SQL)
export function computeXp(r) {
  const kills = Math.max(0, Math.min(60, r.kills | 0)), hs = Math.max(0, Math.min(kills, r.hs | 0));
  let xp = kills * XP.kill + hs * XP.headshot + (r.won ? XP.win : 0);
  if (r.vsBots) xp = Math.round(xp * (XP.botMult[r.difficulty] ?? 0.75));
  return xp;
}

// ------------------------------------------------------------ Local
class LocalBackend {
  constructor() { this.kind = 'local'; this.KEY = 'fragline.local.v1'; this.load(); }
  // users live in localStorage (shared by tabs); the signed-in account is per tab (sessionStorage),
  // so two tabs can be two different players when testing online play.
  read() { try { return JSON.parse(localStorage.getItem(this.KEY)) || { users: {} }; } catch { return { users: {} }; } }
  load() {
    const d = this.read();
    let session = null;
    try { session = sessionStorage.getItem(this.KEY + '.session'); } catch { }
    if (!session && d.lastSession) session = d.lastSession;
    this.db = { users: d.users || {}, session: session && d.users?.[session] ? session : null };
  }
  save() {
    const latest = this.read();
    latest.users ||= {};
    if (this.db.session && this.db.users[this.db.session]) latest.users[this.db.session] = this.db.users[this.db.session];
    for (const [k, v] of Object.entries(this.db.users)) if (!latest.users[k]) latest.users[k] = v;
    latest.lastSession = this.db.session;
    this.db.users = latest.users;
    localStorage.setItem(this.KEY, JSON.stringify(latest));
    try { if (this.db.session) sessionStorage.setItem(this.KEY + '.session', this.db.session); else sessionStorage.removeItem(this.KEY + '.session'); } catch { }
  }
  async hash(pw, salt) {
    const data = new TextEncoder().encode(salt + ':' + pw);
    if (crypto?.subtle) { const h = await crypto.subtle.digest('SHA-256', data); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
    let x = 0; for (const b of data) x = (x * 31 + b) >>> 0; return 'w' + x.toString(16);
  }
  async init() { return this.session(); }
  session() { const id = this.db.session; return id && this.db.users[id] ? { id, username: this.db.users[id].profile.username } : null; }
  async signUp(email, username, password) {
    if (!USERNAME_RE.test(username)) throw new Error('Username must be 3–16 letters, numbers or _');
    if ((password || '').length < 6) throw new Error('Password must be at least 6 characters');
    this.db.users = this.read().users || {};
    const lower = username.toLowerCase();
    if (Object.values(this.db.users).some((u) => u.profile.username.toLowerCase() === lower)) throw new Error('That username is taken');
    const id = uid(), salt = uid();
    this.db.users[id] = {
      email: (email || '').trim().toLowerCase(), salt, hash: await this.hash(password, salt),
      profile: { id, username, level: 1, xp: 0, title: 'rookie', badge: '', titles: ['rookie'], badges: [], stats: { kills: 0, deaths: 0, hs: 0, matches: 0, wins: 0 }, loadout: {} },
      inventory: [{ id: uid(), def: 'case_genesis', float: null, seed: 0, created: Date.now(), isNew: true }],
    };
    this.db.session = id; this.save();
    return this.session();
  }
  async signIn(login, password) {
    this.db.users = this.read().users || {};
    const l = (login || '').trim().toLowerCase();
    const entry = Object.entries(this.db.users).find(([, u]) => u.email === l || u.profile.username.toLowerCase() === l);
    if (!entry) throw new Error('No account with that email or username on this browser');
    const [id, u] = entry;
    if ((await this.hash(password, u.salt)) !== u.hash) throw new Error('Wrong password');
    this.db.session = id; this.save();
    return this.session();
  }
  async signOut() { this.db.session = null; this.save(); }
  me() { return this.db.users[this.db.session]; }
  async getProfile() { return structuredClone(this.me().profile); }
  async getInventory() { return structuredClone(this.me().inventory); }
  async setLoadout(slot, itemId) {
    const u = this.me();
    if (itemId) {
      const it = u.inventory.find((i) => i.id === itemId);
      const def = it && ITEMS[it.def];
      if (!def || (slot === 'knife' ? def.kind !== 'knife' : def.weapon !== slot)) throw new Error('Cannot equip that here');
      u.profile.loadout[slot] = itemId;
    } else delete u.profile.loadout[slot];
    this.save();
  }
  async setCosmetics(title, badge) {
    const p = this.me().profile;
    if (title != null) { if (!p.titles.includes(title)) throw new Error('Title locked'); p.title = title; }
    if (badge != null) { if (badge && !p.badges.includes(badge)) throw new Error('Badge locked'); p.badge = badge; }
    this.save();
  }
  async markSeen() { for (const i of this.me().inventory) delete i.isNew; this.save(); }
  async reportMatch(r) {
    const u = this.me(), p = u.profile;
    const xp = computeXp(r);
    p.stats.kills += r.kills | 0; p.stats.deaths += r.deaths | 0; p.stats.hs += r.hs | 0; p.stats.matches += r.abandoned ? 0 : 1; if (r.won) p.stats.wins++;
    p.xp += xp;
    const levelUps = [];
    while (p.xp >= xpForLevel(p.level)) {
      p.xp -= xpForLevel(p.level); p.level++;
      const rewards = [];
      const add = (def) => { const it = { id: uid(), def, float: null, seed: 0, created: Date.now(), isNew: true }; u.inventory.unshift(it); rewards.push({ type: 'case', def }); };
      add('case_' + pick(RANDOM_CASE_POOL));
      const m = MILESTONES[p.level];
      if (m) {
        if (m.case) add('case_' + m.case);
        if (m.title && !p.titles.includes(m.title)) { p.titles.push(m.title); rewards.push({ type: 'title', id: m.title }); }
        if (m.badge && !p.badges.includes(m.badge)) { p.badges.push(m.badge); rewards.push({ type: 'badge', id: m.badge }); }
      }
      levelUps.push({ level: p.level, rewards });
    }
    this.save();
    return { xp, levelUps, profile: structuredClone(p) };
  }
  async openCase(itemId) {
    const u = this.me();
    const idx = u.inventory.findIndex((i) => i.id === itemId);
    if (idx < 0) throw new Error('Case not found');
    const c = ITEMS[u.inventory[idx].def];
    if (!c || c.kind !== 'case') throw new Error('Not a case');
    const roll = rollCase(c.caseId);
    u.inventory.splice(idx, 1);
    const item = { id: uid(), def: roll.def, float: roll.float, seed: roll.seed, created: Date.now(), isNew: true };
    u.inventory.unshift(item);
    this.save();
    return structuredClone(item);
  }
  async tradeUp(ids) {
    const u = this.me();
    if (new Set(ids).size !== ids.length) throw new Error('The same item was added twice');
    const inputs = ids.map((id) => u.inventory.find((i) => i.id === id));
    if (inputs.some((i) => !i)) throw new Error('You do not own all of those items');
    const err = tradeUpCheck(inputs); if (err) throw new Error(err);
    const roll = rollTradeUp(inputs);
    u.inventory = u.inventory.filter((i) => !ids.includes(i.id));
    for (const [slot, id] of Object.entries(u.profile.loadout)) if (ids.includes(id)) delete u.profile.loadout[slot];
    const item = { id: uid(), def: roll.def, float: roll.float, seed: roll.seed, created: Date.now(), isNew: true };
    u.inventory.unshift(item);
    this.save();
    return structuredClone(item);
  }
  realtime(name) { return new LocalChannel(name); }
  get userId() { return this.db.session; }
  // friends (stored for every account of this browser, so two tabs can test it)
  readF() { try { return JSON.parse(localStorage.getItem(this.KEY + '.friends')) || []; } catch { return []; } }
  writeF(l) { localStorage.setItem(this.KEY + '.friends', JSON.stringify(l)); }
  async listFriends() {
    const me = this.db.session, users = this.read().users || {};
    return this.readF().filter((f) => f.a === me || f.b === me).map((f) => {
      const o = f.a === me ? f.b : f.a, p = users[o]?.profile;
      return p && { id: o, username: p.username, level: p.level, title: p.title, badge: p.badge, state: f.s === 'accepted' ? 'friend' : f.a === me ? 'outgoing' : 'incoming' };
    }).filter(Boolean).sort((x, y) => x.username.localeCompare(y.username));
  }
  async addFriend(name) {
    const me = this.db.session, users = this.read().users || {};
    const n = String(name || '').trim().toLowerCase();
    const other = Object.keys(users).find((id) => users[id].profile.username.toLowerCase() === n);
    if (!other) throw new Error(`No player called "${String(name).trim()}"`);
    if (other === me) throw new Error('That is you');
    const L = this.readF();
    const mine = L.find((f) => f.a === me && f.b === other), theirs = L.find((f) => f.a === other && f.b === me);
    if (mine?.s === 'accepted' || theirs?.s === 'accepted') return { result: 'already', id: other };
    if (mine) return { result: 'pending', id: other };
    if (theirs) { theirs.s = 'accepted'; this.writeF(L); return { result: 'accepted', id: other }; }
    L.push({ a: me, b: other, s: 'pending' }); this.writeF(L);
    return { result: 'sent', id: other };
  }
  async respondFriend(from, accept) {
    const me = this.db.session; let L = this.readF();
    if (accept) L.forEach((f) => { if (f.a === from && f.b === me) f.s = 'accepted'; });
    else L = L.filter((f) => !(f.a === from && f.b === me && f.s === 'pending'));
    this.writeF(L);
  }
  async removeFriend(other) { const me = this.db.session; this.writeF(this.readF().filter((f) => !((f.a === me && f.b === other) || (f.a === other && f.b === me)))); }
}

// BroadcastChannel stand-in for Supabase Realtime (lets two tabs test online play).
class LocalChannel {
  constructor(name) {
    this.bc = new BroadcastChannel('fragline-rt-' + name); this.handlers = {}; this.presence = new Map(); this.meta = null; this.key = uid();
    this.bc.onmessage = (e) => {
      const m = e.data;
      if (m.kind === 'pres') {
        const isNew = !this.presence.has(m.key);
        this.presence.set(m.key, { meta: m.meta, t: Date.now() }); this.firePresence();
        if (isNew && this.meta) this.bc.postMessage({ kind: 'pres', key: this.key, meta: this.meta }); // answer newcomers right away
      }
      else if (m.kind === 'leave') { this.presence.delete(m.key); this.firePresence(); }
      else if (m.kind === 'bc') (this.handlers[m.event] || []).forEach((f) => f(m.payload));
    };
    this.timer = setInterval(() => {
      if (this.meta) this.bc.postMessage({ kind: 'pres', key: this.key, meta: this.meta });
      const now = Date.now(); let changed = false;
      for (const [k, v] of this.presence) if (k !== this.key && now - v.t > 3500) { this.presence.delete(k); changed = true; }
      if (changed) this.firePresence();
    }, 1000);
  }
  firePresence() { (this.handlers.__presence || []).forEach((f) => f([...this.presence.values()].map((v) => v.meta))); }
  onPresence(cb) { (this.handlers.__presence ||= []).push(cb); }
  on(event, cb) { (this.handlers[event] ||= []).push(cb); }
  async subscribe() { return true; }
  async track(meta) { this.meta = meta; this.presence.set(this.key, { meta, t: Date.now() }); this.bc.postMessage({ kind: 'pres', key: this.key, meta }); this.firePresence(); }
  send(event, payload) { this.bc.postMessage({ kind: 'bc', event, payload }); }
  close() { clearInterval(this.timer); try { this.bc.postMessage({ kind: 'leave', key: this.key }); this.bc.close(); } catch { } }
}

// ------------------------------------------------------------ Supabase
class SupabaseBackend {
  constructor() {
    this.kind = 'supabase';
    this.sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: true }, realtime: { params: { eventsPerSecond: 20 } } });
  }
  async init() { const { data } = await this.sb.auth.getSession(); this.user = data.session?.user || null; return this.user ? await this.sessionInfo() : null; }
  async sessionInfo() { const p = await this.getProfile().catch(() => null); return { id: this.user.id, username: p?.username || 'Player' }; }
  async signUp(email, username, password) {
    if (!USERNAME_RE.test(username)) throw new Error('Username must be 3–16 letters, numbers or _');
    const { data: taken } = await this.sb.rpc('username_taken', { p_username: username });
    if (taken) throw new Error('That username is taken');
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { data: { username } } });
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error('Check your email to confirm the account, then sign in. (Tip: you can turn off email confirmation in Supabase → Authentication → Providers → Email.)');
    this.user = data.user;
    return this.sessionInfo();
  }
  async signIn(login, password) {
    let email = (login || '').trim();
    if (!email.includes('@')) throw new Error('Please sign in with your email address');
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message);
    this.user = data.user;
    return this.sessionInfo();
  }
  async signOut() { await this.sb.auth.signOut(); this.user = null; }
  async getProfile() {
    const { data, error } = await this.sb.from('profiles').select('*').eq('id', this.user.id).single();
    if (error) throw new Error(error.message);
    return { id: data.id, username: data.username, level: data.level, xp: data.xp, title: data.title, badge: data.badge || '', titles: data.titles || [], badges: data.badges || [], stats: data.stats || {}, loadout: data.loadout || {} };
  }
  async getInventory() {
    const { data, error } = await this.sb.from('inventory').select('*').eq('owner', this.user.id).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data.map((r) => ({ id: r.id, def: r.def_id, float: r.float_value, seed: r.seed, created: Date.parse(r.created_at), isNew: !r.seen }));
  }
  async markSeen() { await this.sb.rpc('mark_seen'); }
  async setLoadout(slot, itemId) { const { error } = await this.sb.rpc('set_loadout', { p_slot: slot, p_item: itemId || null }); if (error) throw new Error(error.message); }
  async setCosmetics(title, badge) { const { error } = await this.sb.rpc('set_cosmetics', { p_title: title, p_badge: badge }); if (error) throw new Error(error.message); }
  async reportMatch(r) {
    const { data, error } = await this.sb.rpc('report_match', { p_kills: r.kills | 0, p_hs: r.hs | 0, p_deaths: r.deaths | 0, p_won: !!r.won, p_vs_bots: !!r.vsBots, p_difficulty: r.difficulty || 'normal', p_finished: !r.abandoned });
    if (error) throw new Error(error.message);
    return { xp: data.xp, levelUps: data.level_ups || [], profile: await this.getProfile() };
  }
  async openCase(itemId) {
    const { data, error } = await this.sb.rpc('open_case', { p_item: itemId });
    if (error) throw new Error(error.message);
    return { id: data.id, def: data.def_id, float: data.float_value, seed: data.seed, created: Date.now(), isNew: true };
  }
  async tradeUp(ids) {
    const { data, error } = await this.sb.rpc('trade_up', { p_items: ids });
    if (error) {
      if (/function .* does not exist|Could not find the function|PGRST202|schema cache/i.test(error.message || '')) throw new Error('Trade ups need a one-time database update: run supabase/tradeup.sql in your Supabase SQL Editor.');
      throw new Error(error.message);
    }
    return { id: data.id, def: data.def_id, float: data.float_value, seed: data.seed, created: Date.now(), isNew: true };
  }
  realtime(name) { return new SupabaseChannel(this.sb, name); }
  get userId() { return this.user?.id; }
  friendErr(error) {
    const m = error?.message || String(error);
    if (/function .* does not exist|Could not find the function|PGRST202|schema cache/i.test(m) || error?.code === 'PGRST202') return new Error('Friends need a one-time database update: run supabase/friends.sql in your Supabase SQL Editor.');
    return new Error(m);
  }
  async listFriends() {
    const { data, error } = await this.sb.rpc('list_friends');
    if (error) throw this.friendErr(error);
    return (data || []).map((r) => ({ id: r.id, username: r.username, level: r.level, title: r.title, badge: r.badge, state: r.state }));
  }
  async addFriend(name) {
    const { data, error } = await this.sb.rpc('send_friend_request', { p_username: String(name || '').trim() });
    if (error) throw this.friendErr(error);
    const list = await this.listFriends().catch(() => []);
    const other = list.find((f) => f.username.toLowerCase() === String(name).trim().toLowerCase());
    return { result: data, id: other?.id };
  }
  async respondFriend(from, accept) { const { error } = await this.sb.rpc('respond_friend_request', { p_from: from, p_accept: !!accept }); if (error) throw this.friendErr(error); }
  async removeFriend(other) { const { error } = await this.sb.rpc('remove_friend', { p_other: other }); if (error) throw this.friendErr(error); }
}
class SupabaseChannel {
  constructor(sb, name) { this.sb = sb; this.key = uid(); this.ch = sb.channel('fragline-' + name, { config: { presence: { key: this.key }, broadcast: { self: false } } }); this.cbs = []; }
  onPresence(cb) { this.ch.on('presence', { event: 'sync' }, () => { const st = this.ch.presenceState(); cb(Object.values(st).map((arr) => arr[0])); }); }
  on(event, cb) { this.ch.on('broadcast', { event }, ({ payload }) => cb(payload)); }
  subscribe() { return new Promise((res, rej) => { this.ch.subscribe((s) => { if (s === 'SUBSCRIBED') res(true); else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') rej(new Error('Realtime connection failed')); }); }); }
  async track(meta) { await this.ch.track(meta); }
  send(event, payload) { this.ch.send({ type: 'broadcast', event, payload }); }
  close() { try { this.ch.untrack(); this.sb.removeChannel(this.ch); } catch { } }
}

export function createBackend() {
  // ?offline in the address forces local (browser-only) accounts
  if (new URLSearchParams(location.search).has('offline') || window.__FRAGLINE_OFFLINE) return new LocalBackend();
  if (CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY && window.supabase) return new SupabaseBackend();
  return new LocalBackend();
}
