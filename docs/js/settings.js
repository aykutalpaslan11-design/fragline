const KEY = 'fragline.settings.v1';

// Every action can have two keys (keyboard codes, Mouse0-4, WheelUp/WheelDown).
// "held" actions are true while a key is down; a mouse-wheel tick on one counts as a quick tap.
export const ACTIONS = [
  ['forward', 'Move forward', 'held'], ['back', 'Move back', 'held'], ['left', 'Strafe left', 'held'], ['right', 'Strafe right', 'held'],
  ['jump', 'Jump', 'held'], ['crouch', 'Crouch', 'held'], ['walk', 'Walk (quiet)', 'held'],
  ['attack', 'Fire', 'held'], ['attack2', 'Scope / alt attack', 'held'], ['reload', 'Reload', 'held'], ['use', 'Use · plant · defuse', 'held'],
  ['inspect', 'Inspect weapon', 'press'], ['drop', 'Drop weapon', 'press'], ['last', 'Last weapon', 'press'],
  ['slot1', 'Primary weapon', 'press'], ['slot2', 'Pistol', 'press'], ['slot3', 'Knife', 'press'], ['slot4', 'Grenades', 'press'], ['slot5', 'Bomb', 'press'],
  ['nextweapon', 'Next weapon', 'press'], ['prevweapon', 'Previous weapon', 'press'],
  ['buy', 'Buy menu', 'press'], ['scores', 'Scoreboard', 'held'], ['console', 'Developer console', 'press'],
];
export const ACTION_KIND = Object.fromEntries(ACTIONS.map((a) => [a[0], a[2]]));
export const DEFAULT_BINDS = {
  forward: ['KeyW', ''], back: ['KeyS', ''], left: ['KeyA', ''], right: ['KeyD', ''],
  jump: ['Space', 'WheelDown'], crouch: ['ControlLeft', 'KeyC'], walk: ['ShiftLeft', ''],
  attack: ['Mouse0', ''], attack2: ['Mouse2', ''], reload: ['KeyR', ''], use: ['KeyE', ''],
  inspect: ['KeyF', ''], drop: ['KeyG', ''], last: ['KeyQ', ''],
  slot1: ['Digit1', ''], slot2: ['Digit2', ''], slot3: ['Digit3', ''], slot4: ['Digit4', ''], slot5: ['Digit5', ''],
  nextweapon: ['WheelUp', ''], prevweapon: ['', ''],
  buy: ['KeyB', ''], scores: ['Tab', ''], console: ['Backquote', 'F2'],
};
const DEFAULTS = {
  sens: 1.6, invertY: false, fov: 74, vmFov: 58, volume: 0.6, quality: 'auto', renderScale: 1, showFps: false, bob: true,
  fullscreen: true, console: true, rawInput: true,
  xh: { color: '#5cff5c', size: 5, gap: 3, thick: 1.5, dot: false, outline: true, dynamic: true },
  binds: DEFAULT_BINDS,
};
const copyBinds = (b) => Object.fromEntries(Object.keys(DEFAULT_BINDS).map((k) => [k, [...(b?.[k] || DEFAULT_BINDS[k])]]));
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...DEFAULTS, ...s, xh: { ...DEFAULTS.xh, ...(s.xh || {}) }, binds: copyBinds(s.binds) }; }
  catch { return { ...DEFAULTS, xh: { ...DEFAULTS.xh }, binds: copyBinds() }; }
}
export const settings = load();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { } }
export function resetSettings() { Object.assign(settings, JSON.parse(JSON.stringify(DEFAULTS))); saveSettings(); }
export function resetBinds() { settings.binds = copyBinds(); saveSettings(); }

// code -> actions bound to it
export function actionsFor(code) {
  const out = [];
  for (const [a, keys] of Object.entries(settings.binds)) if (keys[0] === code || keys[1] === code) out.push(a);
  return out;
}
// bind `code` to action slot i (0/1); the key is removed from every other action first
export function setBind(action, i, code) {
  if (code) for (const keys of Object.values(settings.binds)) for (let j = 0; j < 2; j++) if (keys[j] === code) keys[j] = '';
  settings.binds[action][i] = code || '';
  saveSettings();
}
const NAMES = { Space: 'Space', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  Backquote: '` (~)', Tab: 'Tab', CapsLock: 'Caps Lock', Enter: 'Enter', Backspace: 'Backspace', Escape: 'Esc', Mouse0: 'Mouse 1 (left)', Mouse1: 'Mouse 3 (middle)',
  Mouse2: 'Mouse 2 (right)', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backslash: '\\', Comma: ',', Period: '.', Slash: '/' };
export function keyName(code) {
  if (!code) return '—';
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
// friendly code for a console "bind" argument (space, mouse1, mwheeldown, ctrl, a, 1, f2...)
export function codeFromName(n) {
  n = String(n || '').toLowerCase();
  const map = { space: 'Space', ctrl: 'ControlLeft', lctrl: 'ControlLeft', rctrl: 'ControlRight', shift: 'ShiftLeft', lshift: 'ShiftLeft', rshift: 'ShiftRight', alt: 'AltLeft', tab: 'Tab',
    mouse1: 'Mouse0', mouse2: 'Mouse2', mouse3: 'Mouse1', mouse4: 'Mouse3', mouse5: 'Mouse4', mwheelup: 'WheelUp', mwheeldown: 'WheelDown', wheelup: 'WheelUp', wheeldown: 'WheelDown',
    enter: 'Enter', capslock: 'CapsLock', '`': 'Backquote', '~': 'Backquote', backspace: 'Backspace', uparrow: 'ArrowUp', downarrow: 'ArrowDown', leftarrow: 'ArrowLeft', rightarrow: 'ArrowRight' };
  if (map[n]) return map[n];
  if (/^[a-z]$/.test(n)) return 'Key' + n.toUpperCase();
  if (/^[0-9]$/.test(n)) return 'Digit' + n;
  if (/^f([1-9]|1[0-2])$/.test(n)) return n.toUpperCase();
  return null;
}

// Pick a sensible preset for weak machines (school PCs) the first time.
export function effectiveQuality() {
  if (settings.quality !== 'auto') return settings.quality;
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  if (cores <= 4 || mem <= 4) return 'low';
  return 'medium';
}

export function drawCrosshair(canvas, xh, spread = 0) {
  const c = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height, cx = W / 2, cy = H / 2;
  c.clearRect(0, 0, W, H);
  const gap = xh.gap + (xh.dynamic ? spread : 0), len = xh.size, t = xh.thick;
  const bars = [[cx - t / 2, cy - gap - len, t, len], [cx - t / 2, cy + gap, t, len], [cx - gap - len, cy - t / 2, len, t], [cx + gap, cy - t / 2, len, t]];
  if (xh.outline) { c.fillStyle = 'rgba(0,0,0,.85)'; for (const b of bars) c.fillRect(b[0] - 1, b[1] - 1, b[2] + 2, b[3] + 2); if (xh.dot) c.fillRect(cx - t / 2 - 1, cy - t / 2 - 1, t + 2, t + 2); }
  c.fillStyle = xh.color;
  for (const b of bars) c.fillRect(b[0], b[1], b[2], b[3]);
  if (xh.dot) c.fillRect(cx - t / 2, cy - t / 2, t, t);
}
