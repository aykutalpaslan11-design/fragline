// Settings panel, shared by the main menu and the in-game (Esc) menu. Every change applies at once.
import { settings, saveSettings, resetSettings, resetBinds, drawCrosshair, ACTIONS, setBind, keyName } from '../settings.js';
import * as audio from '../audio.js';

const get = (k) => k.split('.').reduce((o, p) => o[p], settings);
const setDeep = (k, v) => { const parts = k.split('.'); let o = settings; while (parts.length > 1) o = o[parts.shift()]; o[parts[0]] = v; };
const FMT = { volume: (v) => Math.round(v * 100) + '%', renderScale: (v) => Math.round(v * 100) + '%', sens: (v) => (+v).toFixed(2) };
const fmt = (k, v) => (FMT[k] ? FMT[k](v) : v);

// opts: { inGame, onChange(key), extraHtml }
export function renderSettingsPanel(el, opts = {}) {
  const range = (key, label, min, max, step) => `<div class="set-row"><span>${label}</span><span style="display:flex;align-items:center;gap:8px"><input type="range" min="${min}" max="${max}" step="${step}" value="${get(key)}" data-k="${key}"><span class="val" data-v="${key}">${fmt(key, get(key))}</span></span></div>`;
  const check = (key, label, hint = '') => `<div class="set-row"><span>${label}${hint ? `<small class="set-hint">${hint}</small>` : ''}</span><input type="checkbox" data-k="${key}" ${get(key) ? 'checked' : ''}></div>`;
  const tabs = [['general', 'General'], ['keys', 'Keybinds'], ['xh', 'Crosshair']];
  const tab = el.dataset.tab || 'general';
  let body = '';
  if (tab === 'general') {
    body = `<div class="set-grid"><div class="card"><div class="card-title">Mouse & view</div>
        ${range('sens', 'Sensitivity', 0.2, 6, 0.05)}
        ${check('invertY', 'Invert mouse')}
        ${check('rawInput', 'Raw mouse input', 'Ignores Windows mouse acceleration')}
        ${range('fov', 'Field of view', 60, 95, 1)}
        ${range('vmFov', 'Weapon field of view', 45, 75, 1)}
        ${check('bob', 'Weapon bobbing')}
        <div class="card-title" style="margin-top:18px">Audio</div>
        ${range('volume', 'Master volume', 0, 1, 0.05)}
      </div>
      <div class="card"><div class="card-title">Graphics</div>
        <div class="set-row"><span>Quality <small class="set-hint">applies to the next match</small></span><select data-k="quality">${['auto', 'low', 'medium', 'high'].map((q) => `<option ${settings.quality === q ? 'selected' : ''}>${q}</option>`).join('')}</select></div>
        ${range('renderScale', 'Render scale (lower = more FPS)', 0.5, 1, 0.05)}
        ${check('showFps', 'Show FPS')}
        <div class="card-title" style="margin-top:18px">Gameplay</div>
        ${check('fullscreen', 'Fullscreen while playing', 'Also stops Ctrl+W / Ctrl+R from closing or reloading the tab when you crouch')}
        ${check('console', 'Enable developer console', 'Open it with ~ (the key under Esc) or F2')}
        <button class="btn" id="set-reset" style="margin-top:14px">Reset all settings</button>
      </div></div>`;
  } else if (tab === 'keys') {
    body = `<div class="card"><div class="card-title">Keybinds <small class="set-hint" style="display:inline;margin-left:8px">Click a box, then press a key, mouse button or scroll the wheel. Backspace clears it, Esc cancels.</small></div>
      <div class="binds">${ACTIONS.map(([a, label]) => `<div class="bind-row"><span>${label}</span>${[0, 1].map((i) => `<button class="bind-btn${settings.binds[a][i] ? '' : ' unbound'}" data-a="${a}" data-i="${i}">${keyName(settings.binds[a][i])}</button>`).join('')}</div>`).join('')}</div>
      <div class="set-hint" style="margin-top:12px">Tip for bunny hopping: put Jump on <b>Wheel down</b> (it is by default) and scroll as you land.</div>
      <button class="btn" id="binds-reset" style="margin-top:12px">Reset keybinds</button></div>`;
  } else {
    body = `<div class="set-grid"><div class="card"><div class="card-title">Crosshair</div>
        <div style="display:flex;gap:18px;align-items:flex-start"><div class="xh-preview"><canvas id="xh-prev" width="120" height="120"></canvas></div>
        <div style="flex:1">
          <div class="set-row"><span>Color</span><input type="color" data-k="xh.color" value="${settings.xh.color}"></div>
          ${range('xh.size', 'Length', 1, 14, 0.5)}
          ${range('xh.gap', 'Gap', -2, 10, 0.5)}
          ${range('xh.thick', 'Thickness', 0.5, 5, 0.5)}
          ${check('xh.dot', 'Center dot')}
          ${check('xh.outline', 'Outline')}
          ${check('xh.dynamic', 'Expands when moving / shooting')}
        </div></div></div>${opts.extraHtml || ''}</div>`;
  }
  el.innerHTML = `<div class="set-tabs">${tabs.map(([id, l]) => `<button class="set-tab${id === tab ? ' active' : ''}" data-tab="${id}">${l}</button>`).join('')}</div>${body}`;
  el.querySelectorAll('.set-tab').forEach((b) => b.onclick = () => { el.dataset.tab = b.dataset.tab; renderSettingsPanel(el, opts); });
  const prev = el.querySelector('#xh-prev');
  const redraw = () => { if (prev) drawCrosshair(prev, settings.xh, 0); };
  el.querySelectorAll('[data-k]').forEach((inp) => {
    const k = inp.dataset.k;
    inp.oninput = inp.onchange = () => {
      const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value;
      setDeep(k, v); saveSettings();
      const lab = el.querySelector(`[data-v="${k}"]`); if (lab) lab.textContent = fmt(k, v);
      if (k === 'volume') { audio.setVolume(v); audio.play('click'); }
      redraw(); opts.onChange?.(k);
    };
  });
  el.querySelector('#set-reset')?.addEventListener('click', () => { resetSettings(); audio.setVolume(settings.volume); renderSettingsPanel(el, opts); opts.onChange?.('*'); });
  el.querySelector('#binds-reset')?.addEventListener('click', () => { resetBinds(); renderSettingsPanel(el, opts); });
  el.querySelectorAll('.bind-btn').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); captureBind(b, () => renderSettingsPanel(el, opts)); });
  redraw();
}

// wait for the next key / mouse button / wheel tick and bind it
let capturing = null;
function captureBind(btn, done) {
  if (capturing) capturing.cancel();
  btn.classList.add('listening'); btn.textContent = 'Press a key…';
  const a = btn.dataset.a, i = +btn.dataset.i;
  const finish = (code) => { cleanup(); if (code !== undefined) setBind(a, i, code); done(); };
  const kd = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape') return finish(undefined);
    if (e.code === 'Backspace' || e.code === 'Delete') return finish('');
    finish(e.code);
  };
  const md = (e) => { e.preventDefault(); e.stopPropagation(); finish('Mouse' + e.button); };
  const wh = (e) => { e.preventDefault(); e.stopPropagation(); finish(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); };
  const cm = (e) => e.preventDefault();
  const cleanup = () => {
    removeEventListener('keydown', kd, true); removeEventListener('mousedown', md, true); removeEventListener('wheel', wh, true); removeEventListener('contextmenu', cm, true);
    capturing = null;
  };
  // the click that started this must not be captured
  setTimeout(() => {
    addEventListener('keydown', kd, true); addEventListener('mousedown', md, true); addEventListener('wheel', wh, { capture: true, passive: false }); addEventListener('contextmenu', cm, true);
  }, 0);
  capturing = { cancel: () => { cleanup(); done(); } };
}
export const isCapturingBind = () => !!capturing;
