const KEY = 'fragline.settings.v1';
const DEFAULTS = {
  sens: 1.6, invertY: false, fov: 74, vmFov: 58, volume: 0.6, quality: 'auto', renderScale: 1, showFps: false, bob: true,
  xh: { color: '#5cff5c', size: 5, gap: 3, thick: 1.5, dot: false, outline: true, dynamic: true },
};
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...DEFAULTS, ...s, xh: { ...DEFAULTS.xh, ...(s.xh || {}) } }; }
  catch { return { ...DEFAULTS, xh: { ...DEFAULTS.xh } }; }
}
export const settings = load();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { } }
export function resetSettings() { Object.assign(settings, JSON.parse(JSON.stringify(DEFAULTS))); saveSettings(); }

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
