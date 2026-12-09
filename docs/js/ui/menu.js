// Main menu UI: auth, play, inventory (+ case opening + inspect), career, settings.
import { ITEMS, CASES, RARITIES, caseOdds, caseItemList, wearName, itemDisplay, KNIFE_IDS, TRADE_NEXT, tradeNeed, tradeUpOutcomes, tradeUpCheck, tradeUpFloat } from '../data/items.js';
import { renderSettingsPanel } from './settingsui.js';
import { xpForLevel, TITLES, BADGES, MILESTONES, nextMilestone } from '../data/progression.js';
import { MAP_DEFS, createMapData, renderRadar } from '../render/maps.js';
import { settings, saveSettings, resetSettings, drawCrosshair } from '../settings.js';
import * as audio from '../audio.js';
import { escapeHtml, fmtTime } from '../util.js';
import { CONFIG } from '../config.js';

const $ = (id) => document.getElementById(id);
const showScreen = (id) => document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + id));
function toast(msg, ms = 3500) { const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = msg; $('toasts').appendChild(d); setTimeout(() => d.remove(), ms); }

const confirmFriendRemove = (name) => window.confirm(`Remove ${name} from your friends?`);

export class Menu {
  constructor(app) {
    this.app = app;
    this.playOpts = { kind: 'bots', mode: 'defuse', size: 1, mapId: 'dunebreak', difficulty: 'normal', team: 'CT', fillBots: true };
    try { Object.assign(this.playOpts, JSON.parse(localStorage.getItem('fragline.play') || '{}')); } catch { }
    this.invFilter = 'all';
    this.bindNav();
  }
  savePlay() { localStorage.setItem('fragline.play', JSON.stringify(this.playOpts)); }

  // ------------------------------------------------------------ auth
  initAuth() {
    const form = $('auth-form'), local = this.app.backend.kind === 'local';
    let mode = 'login';
    const setMode = (m) => {
      mode = m;
      document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.auth === m));
      form.classList.toggle('signup', m === 'signup');
      $('auth-submit').textContent = m === 'login' ? 'Sign in' : 'Create account';
      $('auth-id-label').textContent = m === 'login' && local ? 'Email or username' : 'Email';
      $('auth-password').autocomplete = m === 'login' ? 'current-password' : 'new-password';
      $('auth-error').textContent = '';
    };
    document.querySelectorAll('.auth-tab').forEach((t) => t.onclick = () => setMode(t.dataset.auth));
    setMode(local && !Object.keys(this.app.backend.db?.users || {}).length ? 'signup' : 'login');
    $('auth-mode-note').innerHTML = local
      ? '<b>Offline mode.</b> Your account and items are saved in this browser only. Add your free Supabase keys in <code>js/config.js</code> to get real online accounts (see README).'
      : 'Online accounts powered by Supabase. Your items and level are saved to your account.';
    form.onsubmit = async (e) => {
      e.preventDefault();
      audio.initAudio();
      $('auth-error').textContent = ''; $('auth-submit').disabled = true;
      try {
        const email = $('auth-email').value.trim(), pw = $('auth-password').value, user = $('auth-username').value.trim();
        if (mode === 'signup') {
          if (!local && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email');
          await this.app.backend.signUp(email, user, pw);
          toast('Account created — here is a free <b>Genesis Case</b> to start you off!');
        } else await this.app.backend.signIn(email, pw);
        await this.app.enterMenu();
      } catch (err) { $('auth-error').textContent = err.message || String(err); }
      $('auth-submit').disabled = false;
    };
  }

  // ------------------------------------------------------------ nav + chip
  bindNav() {
    document.querySelectorAll('.nav-btn').forEach((b) => b.onclick = () => { audio.play('click'); this.openTab(b.dataset.tab); });
    $('btn-logout').onclick = () => this.app.signOut();
    $('fr-add').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('fr-name').value.trim(); if (!name) return;
      const msg = $('fr-msg'); msg.className = 'fr-msg'; msg.textContent = 'Sending…';
      try {
        const r = await this.app.social.addFriend(name);
        msg.textContent = { sent: `Request sent to ${name}.`, accepted: `You and ${name} are now friends!`, already: `You are already friends with ${name}.`, pending: `You already sent ${name} a request.` }[r] || 'Done.';
        $('fr-name').value = '';
      } catch (err) { msg.className = 'fr-msg err'; msg.textContent = err.message || String(err); }
    };
    $('queue-cancel').onclick = () => { this.app.cancelQueue(); this.queueStop(); };
  }
  openTab(tab) {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + tab));
    this.tab = tab;
    if (tab === 'inventory') { this.renderInventory(); setTimeout(() => this.app.backend.markSeen?.().then(() => { this.app.inventory.forEach((i) => delete i.isNew); this.renderChip(); }), 1500); }
    if (tab === 'career') this.renderCareer();
    if (tab === 'settings') this.renderSettings();
    if (tab === 'friends') { this._frHtml = this._lobbyHtml = null; this.renderSocial(); this.app.social?.refreshFriends(); }
  }
  renderAll() { this.renderChip(); this.renderPlay(); this.openTab(this.tab || 'play'); }
  renderChip() {
    const p = this.app.profile;
    $('chip-name').textContent = p.username; $('chip-avatar').textContent = p.username[0].toUpperCase();
    $('chip-title').textContent = TITLES[p.title]?.name || '';
    $('chip-badge').textContent = BADGES[p.badge]?.icon || '';
    $('chip-level').textContent = p.level;
    $('chip-xp-fill').style.width = Math.min(100, (p.xp / xpForLevel(p.level)) * 100) + '%';
    $('profile-chip').title = `Level ${p.level} · ${p.xp} / ${xpForLevel(p.level)} XP`;
    const fresh = this.app.inventory.filter((i) => i.isNew).length;
    $('nav-inv-badge').textContent = fresh; $('nav-inv-badge').classList.toggle('hidden', !fresh);
    const nm = nextMilestone(p.level);
    $('next-milestone').innerHTML = nm ? `Next milestone: <b>Level ${nm.level}</b> — ${[nm.title && `title “${TITLES[nm.title].name}”`, nm.badge && `${BADGES[nm.badge].icon} badge`, nm.case && CASES[nm.case].name].filter(Boolean).join(', ')}` : 'You have unlocked every milestone. Legend.';
  }

  // ------------------------------------------------------------ play
  renderPlay() {
    const o = this.playOpts;
    const panel = document.querySelector('.play-panel');
    const seg = (id, key, cast = (v) => v) => {
      const el = $(id);
      el.querySelectorAll('.seg-btn').forEach((b) => {
        const v = b.dataset.v ?? b.dataset.kind;
        b.classList.toggle('active', String(o[key]) === String(cast(v)));
        b.onclick = () => { audio.play('click'); o[key] = cast(v); this.savePlay(); this.renderPlay(); if (key === 'team') this.app.updateStage(); };
      });
    };
    seg('play-kind', 'kind'); seg('opt-mode', 'mode'); seg('opt-size', 'size', Number); seg('opt-diff', 'difficulty'); seg('opt-team', 'team');
    panel.classList.toggle('kind-bots', o.kind === 'bots'); panel.classList.toggle('kind-online', o.kind === 'online');
    $('opt-size').parentElement.style.display = o.mode === 'dm' && o.kind === 'online' ? 'none' : '';
    $('opt-team').parentElement.style.display = o.mode === 'dm' ? 'none' : '';
    // map cards with radar previews
    const maps = $('opt-map');
    if (!this.mapPreviews) {
      this.mapPreviews = {};
      for (const id of Object.keys(MAP_DEFS)) { const r = renderRadar(createMapData(id), 220); this.mapPreviews[id] = r.canvas.toDataURL(); }
    }
    maps.innerHTML = Object.entries(MAP_DEFS).map(([id, d]) => `<div class="map-card ${o.mapId === id ? 'active' : ''}" data-map="${id}" style="background-image:linear-gradient(0deg,rgba(0,0,0,.6),rgba(0,0,0,.1)),url(${this.mapPreviews[id]}),linear-gradient(135deg,${d.sky[1]},${d.sky[0]})"><div class="mname">${d.name}</div><div class="msub">${d.sub}</div></div>`).join('');
    maps.querySelectorAll('.map-card').forEach((c) => c.onclick = () => { audio.play('click'); o.mapId = c.dataset.map; this.savePlay(); this.renderPlay(); });
    $('opt-fillbots').checked = o.fillBots;
    $('opt-fillbots').onchange = (e) => { o.fillBots = e.target.checked; this.savePlay(); };
    $('online-hint').innerHTML = this.app.backend.kind === 'local'
      ? 'Offline mode: the queue only finds players in <b>other tabs of this browser</b> (great for testing). Add Supabase keys to play with friends across the internet.'
      : 'Matches are hosted by one of the players (peer-to-peer), so there are no server costs.';
    const so = this.app.social, party = so?.inParty, member = so?.lobby && !so.isLeader;
    $('btn-go').textContent = member ? (so.lobby.queue?.searching ? 'LEADER IS SEARCHING…' : `WAITING FOR ${escapeHtml(so.lobby.leaderName || 'LEADER').toUpperCase()}`) : this.app.mm ? 'SEARCHING…' : party ? (o.kind === 'bots' ? 'PLAY WITH LOBBY' : 'QUEUE WITH LOBBY') : 'GO';
    $('btn-go').disabled = !!member;
    if (party && so.isLeader) so.shareOpts({ kind: o.kind, mode: o.mode, size: o.size, mapId: o.mapId, difficulty: o.difficulty, team: o.team, split: !!so.lobby.opts?.split });
    this.renderLobbyStrip();
    $('btn-go').onclick = () => {
      audio.initAudio(); audio.play('click');
      if (o.kind === 'bots') this.app.startBots({ mode: o.mode, size: o.size, mapId: o.mapId, difficulty: o.difficulty, team: o.team });
      else if (!this.app.mm) { this.queueStart(); this.app.queue({ mode: o.mode, size: o.size, mapId: o.mapId, fillBots: o.fillBots }); }
    };
  }
  // ------------------------------------------------------------ friends + lobby
  renderSocial() {
    const so = this.app.social;
    const incoming = so ? so.friends.filter((f) => f.state === 'incoming').length + so.invites.length : 0;
    $('nav-fr-badge').textContent = incoming; $('nav-fr-badge').classList.toggle('hidden', !incoming);
    this.renderLobbyStrip();
    if (this.tab === 'play') { const b = $('btn-go'); if (so?.lobby && !so.isLeader) { b.disabled = true; b.textContent = so.lobby.queue?.searching ? 'LEADER IS SEARCHING…' : `WAITING FOR ${(so.lobby.leaderName || 'LEADER').toUpperCase()}`; } else if (b.disabled) { b.disabled = false; this.renderPlay(); } }
    if (this.tab !== 'friends' || !so) return;
    const av = (name, st) => `<div class="av">${escapeHtml(name[0].toUpperCase())}<span class="dot ${st === 'offline' ? '' : st === 'game' ? 'game' : st === 'lobby' ? 'lobby' : 'on'}"></span></div>`;
    const stTxt = { menu: 'Online', lobby: 'In a lobby', queue: 'Searching', game: 'In a match', offline: 'Offline' };
    // lobby
    const L = so.lobby;
    const lobbyHtml = L
      ? `<div class="lobby-members">${L.members.map((m) => `<div class="fr-row">${av(m.username, 'menu')}<div class="nm"><b>${escapeHtml(m.username)}${m.leader ? ' <span style="color:var(--accent)">★ leader</span>' : ''}</b><small>Level ${m.level}${m.uid === so.myId ? ' · you' : ''}</small></div>${so.isLeader && m.uid !== so.myId ? `<button class="btn btn-ghost" data-kick="${m.uid}">Remove</button>` : ''}</div>`).join('')}</div>
         <div style="display:flex;gap:8px;margin-top:10px"><button class="btn" id="lobby-play">Go to Play</button><button class="btn btn-danger" id="lobby-leave">${so.isLeader ? 'Close lobby' : 'Leave lobby'}</button></div>
         <div class="fr-empty">${so.isLeader ? 'You lead: pick a mode on the Play tab and press GO. Everyone here joins the same match.' : `Waiting for ${escapeHtml(L.leaderName || 'the leader')} to start.`}</div>`
      : `<div class="fr-empty">You are not in a lobby. Invite an online friend to start one — up to 5 players.</div>`;
    // only touch the DOM when something changed (presence updates arrive every second)
    if (this._lobbyHtml !== lobbyHtml) {
      this._lobbyHtml = lobbyHtml; $('fr-lobby').innerHTML = lobbyHtml;
      $('lobby-leave')?.addEventListener('click', () => so.leaveLobby(true));
      $('lobby-play')?.addEventListener('click', () => this.openTab('play'));
      $('fr-lobby').querySelectorAll('[data-kick]').forEach((b) => b.onclick = () => so.kick(b.dataset.kick));
    }
    // list
    const fr = so.friends;
    const friends = fr.filter((f) => f.state === 'friend').sort((a, b) => (so.isOnline(b.id) - so.isOnline(a.id)) || a.username.localeCompare(b.username));
    const inc = fr.filter((f) => f.state === 'incoming'), out = fr.filter((f) => f.state === 'outgoing');
    const inLobby = new Set((L?.members || []).map((m) => m.uid));
    let html = '';
    if (so.friendErr) html += `<div class="fr-msg err">${escapeHtml(so.friendErr)}</div>`;
    if (so.invites.length) html += `<div class="fr-sec">Lobby invites</div>` + so.invites.map((m, i) => `<div class="fr-row">${av(m.from.username, 'lobby')}<div class="nm"><b>${escapeHtml(m.from.username)}</b><small>invited you to their lobby</small></div><button class="btn btn-go" data-inv-acc="${i}">Join</button><button class="btn btn-ghost" data-inv-dec="${i}">✕</button></div>`).join('');
    if (inc.length) html += `<div class="fr-sec">Friend requests</div>` + inc.map((f) => `<div class="fr-row">${av(f.username, so.statusOf(f.id))}<div class="nm"><b>${escapeHtml(f.username)}</b><small>Level ${f.level} · wants to be friends</small></div><button class="btn btn-go" data-acc="${f.id}">Accept</button><button class="btn btn-ghost" data-dec="${f.id}">Decline</button></div>`).join('');
    html += `<div class="fr-sec">Friends · ${friends.filter((f) => so.isOnline(f.id)).length} online</div>`;
    html += friends.length ? friends.map((f) => {
      const st = so.statusOf(f.id), on = st !== 'offline';
      const canInvite = on && !inLobby.has(f.id) && st !== 'game' && (!L || so.isLeader);
      return `<div class="fr-row">${av(f.username, st)}<div class="nm"><b>${escapeHtml(f.username)}</b><small>Level ${f.level} · ${inLobby.has(f.id) ? 'In your lobby' : stTxt[st] || 'Online'}</small></div>${canInvite ? `<button class="btn btn-go" data-invite="${f.id}">Invite</button>` : ''}<button class="btn btn-ghost" data-rm="${f.id}" title="Remove friend">✕</button></div>`;
    }).join('') : `<div class="fr-empty">No friends yet. Add someone by their username.</div>`;
    if (out.length) html += `<div class="fr-sec">Sent requests</div>` + out.map((f) => `<div class="fr-row">${av(f.username, 'offline')}<div class="nm"><b>${escapeHtml(f.username)}</b><small>Waiting for them to accept</small></div><button class="btn btn-ghost" data-rm="${f.id}">Cancel</button></div>`).join('');
    if (this._frHtml === html) return;
    this._frHtml = html;
    $('fr-list').innerHTML = html;
    $('fr-count').textContent = friends.length ? `${friends.length}` : '';
    const L2 = $('fr-list');
    const act = (sel, f) => L2.querySelectorAll(sel).forEach((b) => b.onclick = async () => { b.disabled = true; try { await f(b); } catch (e) { toast(e.message || String(e)); } b.disabled = false; });
    act('[data-acc]', (b) => so.respond(b.dataset.acc, true));
    act('[data-dec]', (b) => so.respond(b.dataset.dec, false));
    act('[data-rm]', async (b) => { const f = fr.find((x) => x.id === b.dataset.rm); if (f?.state === 'friend' && !confirmFriendRemove(f.username)) return; await so.remove(b.dataset.rm); });
    act('[data-invite]', async (b) => { await so.invite(b.dataset.invite); b.textContent = 'Invited'; toast('Invite sent.'); });
    act('[data-inv-acc]', async (b) => { const m = so.invites[+b.dataset.invAcc]; if (m) { await so.acceptInvite(m); this.openTab('play'); } });
    act('[data-inv-dec]', (b) => { const m = so.invites[+b.dataset.invDec]; if (m) so.declineInvite(m); });
  }
  renderLobbyStrip() {
    const so = this.app.social, el = $('lobby-strip'); if (!el) return;
    if (!so?.lobby) { el.classList.add('hidden'); this._stripHtml = ''; return; }
    const L = so.lobby;
    el.classList.remove('hidden');
    const html = `<span>Lobby</span>${L.members.map((m) => `<span class="mem${m.leader ? ' lead' : ''}"><b>${escapeHtml(m.username)}</b><small>${m.level}</small></span>`).join('')}<span class="grow"></span>`
      + (so.isLeader && L.members.length > 1 && this.playOpts.kind === 'bots' && this.playOpts.mode !== 'dm' ? `<label><input type="checkbox" id="lobby-split" ${L.opts?.split ? 'checked' : ''}> Split teams</label>` : '')
      + `<button class="btn btn-ghost" id="lobby-strip-leave">${so.isLeader ? 'Close' : 'Leave'}</button>`;
    if (this._stripHtml === html) return;
    this._stripHtml = html; el.innerHTML = html;
    $('lobby-strip-leave').onclick = () => so.leaveLobby(true);
    const sp = $('lobby-split'); if (sp) sp.onchange = () => { L.opts = { ...(L.opts || {}), split: sp.checked }; so.shareOpts(L.opts); };
  }
  showInvite(m) {
    const so = this.app.social;
    const card = document.createElement('div'); card.className = 'invite-card';
    card.innerHTML = `<div><b>${escapeHtml(m.from.username)}</b> invited you to their lobby.</div><div class="row"><button class="btn btn-go">Join</button><button class="btn btn-ghost">Not now</button></div>`;
    const [yes, no] = card.querySelectorAll('button');
    const close = () => card.remove();
    yes.onclick = async () => { close(); try { await so.acceptInvite(m); this.openTab('play'); toast(`Joined ${escapeHtml(m.from.username)}'s lobby.`); } catch (e) { toast(e.message); } };
    no.onclick = () => { close(); so.declineInvite(m); };
    $('invites').appendChild(card);
    audio.play('click');
    setTimeout(close, 60000);
  }
  queueStart() {
    this.qStart = Date.now(); $('queue-bar').classList.remove('hidden');
    const o = this.playOpts;
    $('queue-title').textContent = `Searching · ${o.mode === 'dm' ? 'Deathmatch' : `${o.size}v${o.size} Defuse`}`;
    clearInterval(this.qTimer);
    this.qTimer = setInterval(() => { $('queue-time').textContent = fmtTime((Date.now() - this.qStart) / 1000).padStart(5, '0'); }, 250);
    this.renderPlay();
  }
  queueStatus(s) { $('queue-sub').textContent = `${s.players} in queue · need ${s.need}${this.playOpts.fillBots ? ' · bots fill after 45 s' : ''}`; }
  queueStop() { clearInterval(this.qTimer); $('queue-bar').classList.add('hidden'); this.app.mm = null; this.renderPlay(); }

  // ------------------------------------------------------------ inventory
  renderInventory() {
    const app = this.app, inv = app.inventory, lo = app.profile.loadout || {};
    $('btn-tradeup').onclick = () => { audio.play('click'); this.openTradeUp(); };
    const equipped = new Set(Object.values(lo));
    $('inv-filter').querySelectorAll('.seg-btn').forEach((b) => { b.classList.toggle('active', b.dataset.v === this.invFilter); b.onclick = () => { this.invFilter = b.dataset.v; this.renderInventory(); }; });
    const list = inv.filter((i) => {
      const d = ITEMS[i.def]; if (!d) return false;
      return this.invFilter === 'all' || (this.invFilter === 'case' && d.kind === 'case') || (this.invFilter === 'knife' && d.kind === 'knife') || (this.invFilter === 'weapon' && d.kind === 'skin');
    }).sort((a, b) => {
      const da = ITEMS[a.def], db = ITEMS[b.def];
      if ((da.kind === 'case') !== (db.kind === 'case')) return da.kind === 'case' ? -1 : 1;
      return (RARITIES[db.rarity].order - RARITIES[da.rarity].order) || (b.created - a.created);
    });
    const cases = inv.filter((i) => ITEMS[i.def]?.kind === 'case').length;
    $('inv-count').textContent = `${inv.length} items · ${cases} case${cases === 1 ? '' : 's'} to open`;
    const grid = $('inv-grid');
    if (!list.length) { grid.innerHTML = '<div class="empty">Nothing here yet. Level up by getting kills — every level drops a case.</div>'; return; }
    grid.innerHTML = list.map((i) => {
      const d = itemDisplay(i);
      return `<div class="item" data-id="${i.id}"><img data-thumb="${i.id}" alt=""><div class="rbar" style="background:${d.color}"></div><div class="iname">${escapeHtml(d.name)}</div><div class="isub">${d.kind === 'case' ? 'Case · click to open' : `${RARITIES[d.rarity].name}${d.wear ? ' · ' + d.wear : ''}`}</div>${equipped.has(i.id) ? '<div class="equipped">EQUIPPED</div>' : ''}${i.isNew ? '<div class="newtag">NEW</div>' : ''}</div>`;
    }).join('');
    grid.querySelectorAll('img[data-thumb]').forEach((img) => { const it = inv.find((x) => x.id === img.dataset.thumb); app.thumbs.get(it, (url) => { img.src = url; }); });
    grid.querySelectorAll('.item').forEach((el) => el.onclick = () => {
      audio.play('click');
      const it = inv.find((x) => x.id === el.dataset.id);
      if (ITEMS[it.def].kind === 'case') this.openCaseModal(it); else this.openInspect(it);
    });
  }

  // ------------------------------------------------------------ trade up contract
  openTradeUp() {
    const app = this.app, root = $('modal-root');
    const wrap = document.createElement('div'); wrap.className = 'modal tu-modal';
    wrap.innerHTML = `<div class="modal-box"><div class="tu-head"><h2>Trade Up Contract</h2><div class="seg small" id="tu-filter"></div><span class="grow"></span><button class="btn btn-ghost" id="tu-close">✕ Close</button></div>
      <div class="tu-body"><div class="tu-left"><div class="tu-msg" style="margin-bottom:8px">Pick <b>10</b> skins of the same rarity to get one of the next rarity (5 Legendary skins → a ★ knife). The new skin comes from the case of one of your skins; its wear is the average of theirs.</div><div class="tu-pick" id="tu-pick"></div></div>
      <div class="tu-right" id="tu-right"></div></div></div>`;
    root.appendChild(wrap);
    const sel = [];
    let filter = 'blue';
    const eligible = () => app.inventory.filter((i) => ITEMS[i.def]?.kind === 'skin' && TRADE_NEXT[ITEMS[i.def].rarity]);
    const equipped = () => new Set(Object.values(app.profile.loadout || {}));
    const close = () => { wrap.remove(); removeEventListener('keydown', esc); this.renderChip(); if (this.tab === 'inventory') this.renderInventory(); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', esc);
    $('tu-close').onclick = close;
    const thumb = (img, it) => app.thumbs.get(it, (u) => { img.src = u; });
    const renderFilter = () => {
      const counts = {}; for (const i of eligible()) counts[ITEMS[i.def].rarity] = (counts[ITEMS[i.def].rarity] || 0) + 1;
      $('tu-filter').innerHTML = ['blue', 'purple', 'pink', 'red'].map((r) => `<button class="seg-btn${filter === r ? ' active' : ''}" data-r="${r}" style="color:${RARITIES[r].color}">${RARITIES[r].name} ${counts[r] || 0}</button>`).join('');
      $('tu-filter').querySelectorAll('[data-r]').forEach((b) => b.onclick = () => { filter = b.dataset.r; if (sel.length && ITEMS[sel[0].def].rarity !== filter) sel.length = 0; render(); });
    };
    const render = () => {
      renderFilter();
      const eq = equipped();
      const list = eligible().filter((i) => ITEMS[i.def].rarity === filter).sort((a, b) => (a.float ?? 1) - (b.float ?? 1));
      const need = tradeNeed(filter), full = sel.length >= need;
      $('tu-pick').innerHTML = list.length ? list.map((i) => { const d = itemDisplay(i), on = sel.includes(i); return `<div class="tu-item${on ? ' sel' : full ? ' off' : ''}" data-id="${i.id}"><img data-t="${i.id}"><div class="rb" style="background:${d.color}"></div><div class="nm">${escapeHtml(d.name)}</div><div class="sb">${d.wear || ''}${i.float != null ? ' · ' + i.float.toFixed(3) : ''}</div>${eq.has(i.id) ? '<span class="eq">EQUIPPED</span>' : ''}</div>`; }).join('')
        : `<div class="empty">You have no ${RARITIES[filter].name} skins. Open cases to get more.</div>`;
      $('tu-pick').querySelectorAll('img[data-t]').forEach((img) => thumb(img, list.find((x) => x.id === img.dataset.t)));
      $('tu-pick').querySelectorAll('.tu-item').forEach((el) => el.onclick = () => {
        const it = list.find((x) => x.id === el.dataset.id); const k = sel.indexOf(it);
        if (k >= 0) sel.splice(k, 1); else if (sel.length < need) sel.push(it); else return;
        audio.play('click'); render();
      });
      const outs = tradeUpOutcomes(sel), err = tradeUpCheck(sel);
      const next = TRADE_NEXT[filter];
      const fl = sel.length ? tradeUpFloat(sel, outs[0]?.def || sel[0].def) : null;
      $('tu-right').innerHTML = `<div class="tu-sub">Your skins · ${sel.length} / ${need}</div>
        <div class="tu-slots">${Array.from({ length: need }, (_, k) => { const it = sel[k]; return `<div class="tu-slot" data-k="${k}">${it ? `<img data-s="${k}"><div class="rb" style="background:${RARITIES[filter].color}"></div>` : '<span style="color:#3a4658;font-size:20px">+</span>'}</div>`; }).join('')}</div>
        <div class="tu-sub">Possible results · ${RARITIES[next].name}</div>
        <div class="tu-out">${sel.length ? outs.map((o) => { const d = ITEMS[o.def]; return `<div style="border-color:${RARITIES[d.rarity].color}"><span>${escapeHtml(d.name)}</span><b>${(o.chance * 100).toFixed(o.chance < 0.1 ? 1 : 0)}%</b></div>`; }).join('') : '<span class="tu-msg">Add skins to see what you can get.</span>'}</div>
        ${fl != null && next !== 'gold' ? `<div class="tu-msg">Wear of the result: about <b>${wearName(fl)}</b> (${fl.toFixed(3)})</div>` : ''}
        <div class="tu-msg" id="tu-err">${err && sel.length ? escapeHtml(err) : ''}</div>
        <button class="btn btn-go big" id="tu-go" ${err ? 'disabled' : ''}>Sign contract</button>`;
      $('tu-right').querySelectorAll('img[data-s]').forEach((img) => thumb(img, sel[+img.dataset.s]));
      $('tu-right').querySelectorAll('.tu-slot').forEach((el) => el.onclick = () => { const k = +el.dataset.k; if (sel[k]) { sel.splice(k, 1); render(); } });
      $('tu-go').onclick = async () => {
        $('tu-go').disabled = true; $('tu-go').textContent = 'Signing…';
        let item;
        try { item = await app.backend.tradeUp(sel.map((i) => i.id)); }
        catch (e) { toast(e.message || String(e)); $('tu-go').disabled = false; $('tu-go').textContent = 'Sign contract'; return; }
        await app.refresh();
        const d = itemDisplay(item);
        audio.play('reveal', { rare: d.rarity === 'red' || d.rarity === 'gold' });
        $('tu-right').innerHTML = `<div class="tu-result"><div class="tu-sub">Contract complete</div><img id="tu-res-img"><div style="color:${d.color};font-weight:800;letter-spacing:.1em;text-transform:uppercase;font-size:12px">${RARITIES[d.rarity].name}</div>
          <div style="font-size:22px;font-weight:900">${escapeHtml(d.name)}</div><div class="tu-msg">${d.wear || ''}${item.float != null ? ' · float ' + item.float.toFixed(4) : ''}</div>
          <div style="display:flex;gap:8px"><button class="btn btn-go" id="tu-insp">Inspect</button><button class="btn" id="tu-again">Another contract</button></div></div>`;
        thumb($('tu-res-img'), item);
        sel.length = 0; renderFilter();
        const fresh = app.inventory.filter((i) => ITEMS[i.def]?.kind === 'skin' && ITEMS[i.def].rarity === filter);
        $('tu-pick').querySelectorAll('.tu-item').forEach((el) => { if (!fresh.some((i) => i.id === el.dataset.id)) el.remove(); });
        $('tu-insp').onclick = () => { close(); this.openInspect(app.inventory.find((i) => i.id === item.id) || item); };
        $('tu-again').onclick = () => render();
      };
    };
    // start on the lowest rarity you can actually fill
    const counts = {}; for (const i of eligible()) counts[ITEMS[i.def].rarity] = (counts[ITEMS[i.def].rarity] || 0) + 1;
    filter = ['blue', 'purple', 'pink', 'red'].find((r) => (counts[r] || 0) >= tradeNeed(r)) || ['blue', 'purple', 'pink', 'red'].find((r) => counts[r]) || 'blue';
    render();
  }

  // ------------------------------------------------------------ inspect
  openInspect(inv, opts = {}) {
    const app = this.app, d = itemDisplay(inv);
    app.inspector.show(inv);
    app.inspecting = true; document.body.classList.add('inspecting');
    const slot = d.kind === 'knife' ? 'knife' : d.weapon;
    const isEq = app.profile.loadout?.[slot] === inv.id;
    const root = $('modal-root');
    const wrap = document.createElement('div'); wrap.className = 'modal inspect-modal';
    const floatTxt = inv.float == null ? '' : `<div>Wear: <b>${wearName(inv.float)}</b> · Float ${inv.float.toFixed(6)}</div><div class="floatbar"><i style="left:${(inv.float * 100).toFixed(2)}%"></i></div>`;
    wrap.innerHTML = `<div class="inspect-ui" id="inspect-ui">
      <div class="inspect-title"><div class="rarity" style="color:${d.color}">${RARITIES[d.rarity].name} ${d.kind === 'knife' ? 'Knife' : 'Skin'}</div><h2>${escapeHtml(d.name)}</h2>
        <div class="meta">${floatTxt}${inv.seed != null ? `<div>Pattern seed: <b>${inv.seed}</b></div>` : ''}</div></div>
      <button class="btn btn-ghost inspect-close" id="insp-close">✕ Close</button>
      <div class="inspect-actions">${d.kind === 'knife' ? '<button class="btn" id="insp-anim">▶ Inspect animation</button>' : ''}<button class="btn ${isEq ? 'btn-danger' : 'btn-go'}" id="insp-equip">${isEq ? 'Unequip' : 'Equip'}</button></div>
      <div class="inspect-hint">Drag to rotate · scroll to zoom</div></div>`;
    root.appendChild(wrap);
    const unbind = app.inspector.bind(wrap);
    const close = () => { unbind(); wrap.remove(); app.inspecting = false; document.body.classList.remove('inspecting'); opts.onClose?.(); };
    $('insp-close').onclick = close;
    if ($('insp-anim')) $('insp-anim').onclick = () => app.inspector.playKnifeAnim();
    $('insp-equip').onclick = async () => {
      try {
        await app.backend.setLoadout(slot, isEq ? null : inv.id);
        await app.refresh(); this.renderChip(); if (this.tab === 'inventory') this.renderInventory();
        toast(isEq ? 'Unequipped' : `Equipped <b>${escapeHtml(d.name)}</b>`);
        audio.play('buy'); close();
      } catch (e) { toast(e.message); }
    };
    const esc = (e) => { if (e.key === 'Escape') { removeEventListener('keydown', esc); close(); } };
    addEventListener('keydown', esc);
  }

  // ------------------------------------------------------------ case opening
  openCaseModal(caseInv) {
    const app = this.app, c = CASES[ITEMS[caseInv.def].caseId];
    const odds = caseOdds(c);
    const contents = caseItemList(c);
    const root = $('modal-root');
    const wrap = document.createElement('div'); wrap.className = 'modal case-modal';
    const knifeLine = c.items.gold ? `<div class="ci" style="border-bottom:3px solid ${RARITIES.gold.color}"><img data-k="karambit_emerald"><div>★ Rare Special Item</div></div>` : '';
    wrap.innerHTML = `<div class="modal-box"><div class="case-title" style="color:${c.colors[0]}">${c.name}</div>
      <div class="reel-wrap"><div class="reel-marker"></div><div class="reel" id="reel"></div></div>
      <div id="case-result"></div>
      <div class="odds">${Object.entries(odds).map(([r, w]) => `<span><b style="background:${RARITIES[r].color}"></b>${RARITIES[r].name} ${w}%</span>`).join('')}</div>
      <div class="case-contents">${contents.map((id) => `<div class="ci" style="border-bottom:3px solid ${RARITIES[ITEMS[id].rarity].color}"><img data-k="${id}"><div>${escapeHtml(ITEMS[id].name)}</div></div>`).join('')}${knifeLine}</div>
      <div style="display:flex;gap:10px;justify-content:center;margin-top:14px"><button class="btn btn-ghost" id="case-close">Close</button><button class="btn btn-go" id="case-open" style="min-width:200px">Open case</button></div></div>`;
    root.appendChild(wrap);
    wrap.querySelectorAll('img[data-k]').forEach((img) => app.thumbs.get({ def: img.dataset.k, float: 0.05, seed: 1 }, (u) => img.src = u));
    // idle reel preview
    const reel = $('reel');
    const sampleIds = () => { const pool = []; for (const [r, w] of Object.entries(odds)) { const list = c.items[r] === 'knives' ? ['__knife'] : c.items[r]; for (let i = 0; i < Math.ceil(w * 2); i++) pool.push(list[Math.floor(Math.random() * list.length)]); } return pool; };
    const fill = (ids) => {
      reel.innerHTML = ids.map((id, k) => {
        const knife = id === '__knife';
        const d = knife ? { name: '★ Rare Special Item', rarity: 'gold' } : ITEMS[id];
        return `<div class="ritem" data-i="${k}"><img data-k="${knife ? 'karambit_vanilla' : id}"><div class="rn">${escapeHtml(d.name)}</div><div class="rb" style="background:${RARITIES[d.rarity].color}"></div></div>`;
      }).join('');
      reel.querySelectorAll('img[data-k]').forEach((img) => app.thumbs.get({ def: img.dataset.k, float: 0.05, seed: 1 }, (u) => img.src = u));
    };
    const pool = sampleIds();
    fill(Array.from({ length: 12 }, () => pool[Math.floor(Math.random() * pool.length)]));
    reel.style.transform = 'translateX(0px)';
    const close = () => { wrap.remove(); this.renderChip(); if (this.tab === 'inventory') this.renderInventory(); };
    $('case-close').onclick = close;
    $('case-open').onclick = async () => {
      $('case-open').disabled = true; $('case-close').disabled = true;
      audio.initAudio();
      let item;
      try { item = await app.backend.openCase(caseInv.id); } catch (e) { toast(e.message); $('case-open').disabled = false; $('case-close').disabled = false; return; }
      const N = 56, WIN = 48;
      const ids = Array.from({ length: N }, () => pool[Math.floor(Math.random() * pool.length)]);
      ids[WIN] = item.def;
      fill(ids);
      // the winning slot shows the real item (knives too)
      const slot = reel.querySelector(`[data-i="${WIN}"]`);
      const wd = itemDisplay(item);
      slot.querySelector('.rn').textContent = wd.name; slot.querySelector('.rb').style.background = wd.color;
      app.thumbs.get(item, (u) => slot.querySelector('img').src = u);
      const itemW = 156, wrapW = reel.parentElement.clientWidth;
      const target = WIN * itemW - wrapW / 2 + itemW / 2 + (Math.random() - 0.5) * (itemW * 0.7);
      reel.style.transition = 'none'; reel.style.transform = 'translateX(0px)';
      reel.getBoundingClientRect();
      const dur = 6200;
      reel.style.transition = `transform ${dur}ms cubic-bezier(0.12, 0.72, 0.12, 1)`;
      reel.style.transform = `translateX(${-target}px)`;
      // ticks as items pass the marker
      let lastIdx = -1; const t0 = performance.now();
      const tick = () => {
        const m = new DOMMatrixReadOnly(getComputedStyle(reel).transform);
        const idx = Math.floor((-m.m41 + wrapW / 2) / itemW);
        if (idx !== lastIdx) { lastIdx = idx; audio.play('tick'); }
        if (performance.now() - t0 < dur) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      setTimeout(async () => {
        const rare = ['red', 'gold', 'pink'].includes(wd.rarity);
        audio.play('reveal', { rare });
        slot.style.boxShadow = `0 0 30px ${wd.color}`;
        $('case-result').innerHTML = `<div class="drop-reveal" style="margin:-6px 0 8px"><div style="color:${wd.color};font-weight:800;letter-spacing:.1em;text-transform:uppercase;font-size:12px">${RARITIES[wd.rarity].name}</div><div style="font-size:26px;font-weight:900">${escapeHtml(wd.name)}</div><div style="color:#8b97a8;font-size:13px">${wd.wear || ''}${item.float != null ? ' · float ' + item.float.toFixed(4) : ''}</div></div>`;
        await app.refresh();
        $('case-close').disabled = false;
        const btn = $('case-open'); btn.disabled = false; btn.textContent = 'Inspect';
        btn.onclick = () => { wrap.remove(); this.openInspect(app.inventory.find((i) => i.id === item.id) || item, { onClose: () => { if (this.tab === 'inventory') this.renderInventory(); } }); };
        this.renderChip();
      }, dur + 150);
    };
  }

  // ------------------------------------------------------------ level-ups
  showLevelUps(list) {
    audio.play('levelup');
    const last = list[list.length - 1];
    const rewards = list.flatMap((l) => l.rewards);
    const root = $('modal-root');
    const wrap = document.createElement('div'); wrap.className = 'modal levelup';
    const txt = (r) => r.type === 'case' ? `📦 ${CASES[(r.def || '').replace('case_', '')]?.name || ITEMS[r.def]?.name || 'Case'}` : r.type === 'title' ? `🏷️ New title: <b>${TITLES[r.id]?.name}</b>` : `${BADGES[r.id]?.icon} New badge: <b>${BADGES[r.id]?.name}</b>`;
    wrap.innerHTML = `<div class="modal-box"><div style="color:#8b97a8;letter-spacing:.2em;font-size:12px">LEVEL UP</div><h1>LEVEL ${last.level}</h1>
      <div class="reward-list">${rewards.map((r) => `<div class="reward">${txt(r)}</div>`).join('')}</div>
      <div style="display:flex;gap:10px"><button class="btn wide" id="lu-close">Later</button><button class="btn btn-go wide" id="lu-open">Open cases</button></div></div>`;
    root.appendChild(wrap);
    $('lu-close').onclick = () => wrap.remove();
    $('lu-open').onclick = () => { wrap.remove(); this.invFilter = 'case'; this.openTab('inventory'); };
  }

  // ------------------------------------------------------------ career
  renderCareer() {
    const p = this.app.profile, s = p.stats || {};
    const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : (s.kills || 0).toFixed(2);
    const hsp = s.kills ? Math.round((s.hs / s.kills) * 100) : 0;
    const need = xpForLevel(p.level);
    const road = Object.entries(MILESTONES).map(([lv, m]) => `<div class="road-step ${p.level >= lv ? 'done' : ''}"><b>Lv ${lv}</b>${[m.title && TITLES[m.title].name, m.badge && BADGES[m.badge].icon + ' ' + BADGES[m.badge].name, m.case && CASES[m.case].name].filter(Boolean).join('<br>')}</div>`).join('');
    $('career').innerHTML = `
      <div class="card"><div class="big-level"><div class="level-hex">${p.level}</div><div><div style="font-size:22px;font-weight:900">${escapeHtml(p.username)} ${BADGES[p.badge]?.icon || ''}</div><div style="color:var(--accent);text-transform:uppercase;letter-spacing:.08em;font-size:12px">${TITLES[p.title]?.name || ''}</div>
        <div class="xpbar" style="width:200px;height:6px;margin-top:8px"><div style="height:100%;width:${(p.xp / need) * 100}%;background:linear-gradient(90deg,#ffb347,#ffe08a)"></div></div><div style="font-size:12px;color:#8b97a8;margin-top:4px">${p.xp} / ${need} XP to level ${p.level + 1}</div></div></div>
        <div class="stat-grid" style="margin-top:14px"><div class="stat"><b>${s.kills || 0}</b><span>Kills</span></div><div class="stat"><b>${kd}</b><span>K/D</span></div><div class="stat"><b>${hsp}%</b><span>Headshots</span></div><div class="stat"><b>${s.matches || 0}</b><span>Matches</span></div><div class="stat"><b>${s.wins || 0}</b><span>Wins</span></div><div class="stat"><b>${this.app.inventory.length}</b><span>Items</span></div></div>
        <p style="font-size:12px;color:#8b97a8;margin-top:12px">XP: ${20} per kill, +5 per headshot, +40 for a win. Bot matches give 50–120% depending on difficulty. Each level needs a bit more XP than the last.</p></div>
      <div style="display:flex;flex-direction:column;gap:18px">
        <div class="card"><div class="card-title">Titles</div><div class="chips" id="titles">${Object.entries(TITLES).map(([id, t]) => `<button class="chipsel ${p.title === id ? 'active' : ''} ${p.titles.includes(id) ? '' : 'locked'}" data-t="${id}" title="Unlocks at level ${t.level}">${t.name}${p.titles.includes(id) ? '' : ' 🔒'}</button>`).join('')}</div></div>
        <div class="card"><div class="card-title">Badges</div><div class="chips" id="badges"><button class="chipsel ${!p.badge ? 'active' : ''}" data-b="">None</button>${Object.entries(BADGES).map(([id, b]) => `<button class="chipsel ${p.badge === id ? 'active' : ''} ${p.badges.includes(id) ? '' : 'locked'}" data-b="${id}" title="Unlocks at level ${b.level}">${b.icon} ${b.name}${p.badges.includes(id) ? '' : ' 🔒'}</button>`).join('')}</div></div>
        <div class="card"><div class="card-title">Level rewards</div><div class="road">${road}</div></div>
      </div>`;
    $('titles').querySelectorAll('[data-t]').forEach((b) => b.onclick = async () => { if (b.classList.contains('locked')) return; await this.app.backend.setCosmetics(b.dataset.t, null).catch((e) => toast(e.message)); await this.app.refresh(); this.renderChip(); this.renderCareer(); });
    $('badges').querySelectorAll('[data-b]').forEach((b) => b.onclick = async () => { if (b.classList.contains('locked')) return; await this.app.backend.setCosmetics(null, b.dataset.b).catch((e) => toast(e.message)); await this.app.refresh(); this.renderChip(); this.renderCareer(); });
  }

  // ------------------------------------------------------------ settings
  renderSettings() {
    renderSettingsPanel($('settings'), {});
  }
}
