// Procedural textures: weapon/knife skins (with wear) and map materials.
import * as THREE from 'three';
import { makeNoise, mulberry32, hexToRgb, mixRgb, clamp, hashStr } from '../util.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
const rgb = (a) => `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})`;
function ramp(stops, t) {
  // stops: array of rgb arrays evenly spaced
  t = clamp(t, 0, 0.9999) * (stops.length - 1);
  const i = Math.floor(t);
  return mixRgb(stops[i], stops[i + 1], t - i);
}
function fillPixels(ctx, W, H, fn) {
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = fn(x / W, y / H, x, y);
      const i = (y * W + x) * 4;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
function glowStroke(ctx, color, width, blur, path) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.shadowColor = color; ctx.shadowBlur = blur;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); path(); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- skin painters
const PAINTERS = {
  solid(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.base), b = hexToRgb(f.accent || f.base);
    fillPixels(ctx, W, H, (u, v) => {
      const n = N.fbm(u * 6, v * 3, 3);
      return mixRgb(a, b, n * 0.8);
    });
  },
  steel(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.base);
    fillPixels(ctx, W, H, (u, v) => {
      const s = N.noise(u * 2, v * 140) * 0.5 + N.noise(u * 9, v * 400) * 0.5;
      const k = 0.82 + s * 0.3;
      return [a[0] * k, a[1] * k, a[2] * k];
    });
  },
  camo(ctx, W, H, f, r, N) {
    const cols = f.colors.map(hexToRgb), sc = f.scale || 5;
    const ox = r() * 50, oy = r() * 50;
    fillPixels(ctx, W, H, (u, v) => {
      const n1 = N.fbm(ox + u * sc * 2, oy + v * sc, 4);
      const n2 = N.fbm(oy + u * sc * 2.6 + 9, ox + v * sc * 1.3, 3);
      let c = cols[0];
      if (n1 > 0.52) c = cols[1];
      if (n2 > 0.56) c = cols[2];
      if (n1 < 0.38 && n2 < 0.45) c = cols[3];
      const g = 0.92 + N.noise(u * 200, v * 100) * 0.12;
      return [c[0] * g, c[1] * g, c[2] * g];
    });
  },
  carbon(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.base), b = hexToRgb(f.weave);
    const cell = 6;
    fillPixels(ctx, W, H, (u, v, x, y) => {
      const cx = Math.floor((x + y) / cell), cy = Math.floor((x - y + 1000) / cell);
      const dir = (cx + cy) & 1;
      const t = dir ? ((x + y) % cell) / cell : ((x - y + 1000) % cell) / cell;
      const sh = Math.sin(t * Math.PI);
      return mixRgb(a, b, sh * 0.9);
    });
    if (f.accent) {
      ctx.fillStyle = f.accent;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(0, H * 0.62, W, H * 0.025);
      ctx.fillRect(0, H * 0.67, W, H * 0.008);
      ctx.globalAlpha = 1;
    }
  },
  fade(ctx, W, H, f, r, N) {
    const cols = f.colors.map(hexToRgb);
    const off = (r() - 0.5) * 0.25;
    fillPixels(ctx, W, H, (u, v) => {
      const t = clamp(u * 0.85 + v * 0.25 + off + (N.fbm(u * 3, v * 3, 2) - 0.5) * 0.15, 0, 1);
      return ramp(cols, t);
    });
  },
  gem(ctx, W, H, f, r, N) {
    const deep = hexToRgb(f.deep), mid = hexToRgb(f.mid), bright = hexToRgb(f.bright);
    const ox = r() * 100, oy = r() * 100;
    fillPixels(ctx, W, H, (u, v) => {
      const wx = N.fbm(ox + u * 3, oy + v * 2, 3), wy = N.fbm(oy + u * 3 + 5, ox + v * 2 + 7, 3);
      const n = N.fbm(ox + u * 4 + wx * 3.2, oy + v * 3 + wy * 3.2, 5);
      let c = n < 0.5 ? mixRgb(deep, mid, Math.pow(n / 0.5, 1.4)) : mixRgb(mid, bright, Math.pow((n - 0.5) / 0.5, 1.6));
      const sp = N.noise(u * 300, v * 150);
      if (sp > 0.93) c = mixRgb(c, [255, 255, 255], (sp - 0.93) * 8);
      return c;
    });
  },
  tiger(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.base), b = hexToRgb(f.stripe);
    const ph = r() * 10;
    fillPixels(ctx, W, H, (u, v) => {
      const w = N.fbm(u * 4 + ph, v * 3, 3);
      const s = Math.sin((u * 26 + w * 6 + v * 2) + ph);
      const k = clamp((s - 0.35) * 4, 0, 1);
      const g = 0.85 + N.noise(u * 80, v * 40) * 0.25;
      const c = mixRgb(a, b, k);
      return [c[0] * g, c[1] * g, c[2] * g];
    });
  },
  damascus(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.light), b = hexToRgb(f.dark);
    const ph = r() * 10;
    fillPixels(ctx, W, H, (u, v) => {
      const w = N.fbm(u * 3 + ph, v * 2, 4);
      const s = Math.sin((v * 34 + w * 14 + u * 3) + ph) * 0.5 + 0.5;
      return mixRgb(b, a, Math.pow(s, 0.7));
    });
  },
  hardened(ctx, W, H, f, r, N) {
    const cols = f.colors.map(hexToRgb);
    const ox = r() * 80, oy = r() * 80;
    fillPixels(ctx, W, H, (u, v) => {
      const n = N.fbm(ox + u * 3.5, oy + v * 2.5, 5);
      const m = N.fbm(oy + u * 7, ox + v * 5, 3);
      const t = clamp((n - 0.3) * 2.2, 0, 1);
      let c = ramp([cols[0], cols[3], cols[1]], t);
      if (m > 0.62) c = mixRgb(c, cols[2], (m - 0.62) * 3);
      return c;
    });
  },
  hex(ctx, W, H, f, r) {
    ctx.fillStyle = f.base; ctx.fillRect(0, 0, W, H);
    const s = 14, h = s * Math.sqrt(3);
    for (let row = -1; row < H / h * 2 + 2; row++) {
      for (let col = -1; col < W / (s * 1.5) + 2; col++) {
        const cx = col * s * 1.5, cy = row * h / 2 + ((col & 1) ? h / 4 : -h / 4) + (row % 2) * 0;
        if ((row + col) % 2) continue;
        const lit = r() < 0.12;
        glowStroke(ctx, lit ? f.glow : f.line, lit ? 2 : 1.2, lit ? 10 : 3, () => {
          for (let i = 0; i <= 6; i++) {
            const a = Math.PI / 3 * i;
            const x = cx + Math.cos(a) * s * 0.92, y = cy + Math.sin(a) * s * 0.92;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
        });
      }
    }
  },
  circuit(ctx, W, H, f, r) {
    ctx.fillStyle = f.base; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) {
      let x = r() * W, y = r() * H;
      const segs = 2 + Math.floor(r() * 4);
      const pts = [[x, y]];
      for (let s = 0; s < segs; s++) {
        const d = Math.floor(r() * 4);
        const len = 10 + r() * 50;
        if (d === 0) x += len; else if (d === 1) y += len * 0.6 * (r() < .5 ? -1 : 1); else if (d === 2) { x += len * .7; y += len * .7 * (r() < .5 ? -1 : 1); } else x -= len * 0.5;
        pts.push([x, y]);
      }
      const bright = r() < 0.3;
      glowStroke(ctx, bright ? f.glow : f.line, bright ? 2.2 : 1.4, bright ? 12 : 5, () => { pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); });
      ctx.fillStyle = f.glow;
      ctx.beginPath(); ctx.arc(pts[pts.length - 1][0], pts[pts.length - 1][1], 2.6, 0, Math.PI * 2); ctx.fill();
    }
  },
  scales(ctx, W, H, f, r, N) {
    const base = hexToRgb(f.base), edge = hexToRgb(f.edge), deep = hexToRgb(f.deep);
    const s = 22;
    fillPixels(ctx, W, H, (u, v, x, y) => {
      const row = Math.floor(y / (s * 0.6));
      const xo = x + (row & 1) * s * 0.5;
      const cx = Math.floor(xo / s) * s + s / 2, cy = row * s * 0.6;
      const dx = xo - cx, dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy) / (s * 0.62);
      let c = mixRgb(base, deep, clamp(d * 0.9, 0, 1));
      if (d > 0.82 && d < 1.0 && dy > -2) c = mixRgb(c, edge, 0.85);
      const n = N.fbm(u * 5, v * 3, 2);
      return mixRgb(c, deep, (1 - n) * 0.25);
    });
  },
  waves(ctx, W, H, f, r, N) {
    const deep = hexToRgb(f.deep), light = hexToRgb(f.light), foam = hexToRgb(f.foam);
    const ph = r() * 6;
    fillPixels(ctx, W, H, (u, v) => {
      const w = Math.sin(u * 18 + ph + N.fbm(u * 3, v * 2, 3) * 5) * 0.06;
      const band = (v + w) * 7;
      const t = band - Math.floor(band);
      let c = mixRgb(deep, light, t);
      if (t > 0.9) c = mixRgb(c, foam, (t - 0.9) * 10);
      return c;
    });
  },
  shards(ctx, W, H, f, r) {
    const cols = f.colors;
    ctx.fillStyle = cols[0]; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      const x = r() * W, y = r() * H, s = 20 + r() * 70;
      const g = ctx.createLinearGradient(x - s, y - s, x + s, y + s);
      g.addColorStop(0, cols[1 + Math.floor(r() * 3)]); g.addColorStop(1, cols[Math.floor(r() * 4)]);
      ctx.fillStyle = g; ctx.globalAlpha = 0.55 + r() * 0.45;
      ctx.beginPath();
      ctx.moveTo(x + (r() - .5) * s * 2, y + (r() - .5) * s);
      ctx.lineTo(x + (r() - .5) * s * 2, y + (r() - .5) * s);
      ctx.lineTo(x + (r() - .5) * s * 2, y + (r() - .5) * s);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.8; ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 0.8; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
  grid(ctx, W, H, f) {
    ctx.fillStyle = f.base; ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 16) glowStroke(ctx, x % 64 ? f.line2 : f.line, x % 64 ? 1 : 2, 8, () => { ctx.moveTo(x, 0); ctx.lineTo(x, H); });
    for (let y = 0; y < H; y += 16) glowStroke(ctx, y % 64 ? f.line2 : f.line, y % 64 ? 1 : 2, 8, () => { ctx.moveTo(0, y); ctx.lineTo(W, y); });
  },
  synth(ctx, W, H, f) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, f.top); g.addColorStop(0.55, f.mid); g.addColorStop(1, f.top);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const cx = W * 0.55, cy = H * 0.5, R = H * 0.32;
    const sg = ctx.createLinearGradient(0, cy - R, 0, cy + R);
    sg.addColorStop(0, f.sun); sg.addColorStop(1, f.mid);
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f.top;
    for (let i = 0; i < 6; i++) ctx.fillRect(cx - R, cy + i * R * 0.17, R * 2, 2 + i * 1.2);
    for (let i = 0; i < 12; i++) glowStroke(ctx, f.line, 1.5, 6, () => { const y = H * 0.62 + i * i * 1.2; ctx.moveTo(0, y); ctx.lineTo(W, y); });
    for (let i = -10; i < 20; i++) glowStroke(ctx, f.line, 1.2, 6, () => { ctx.moveTo(cx + i * 10, H * 0.62); ctx.lineTo(cx + i * 70, H); });
  },
  hazard(ctx, W, H, f) {
    ctx.fillStyle = f.base; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = f.stripe;
    for (let x = -H; x < W + H; x += 44) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 22, 0); ctx.lineTo(x + 22 - H, H); ctx.lineTo(x - H, H); ctx.closePath(); ctx.fill();
    }
  },
  storm(ctx, W, H, f, r, N) {
    const base = hexToRgb(f.base), cloud = hexToRgb(f.cloud);
    const ox = r() * 40;
    fillPixels(ctx, W, H, (u, v) => mixRgb(base, cloud, Math.pow(N.fbm(ox + u * 5, v * 3, 5), 1.6) * 1.4));
    for (let b = 0; b < 4; b++) {
      let x = r() * W, y = 0;
      const pts = [[x, y]];
      while (y < H) { x += (r() - 0.5) * 40; y += 10 + r() * 22; pts.push([x, y]); }
      glowStroke(ctx, f.bolt, 2.2, 16, () => pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      glowStroke(ctx, '#ffffff', 0.8, 4, () => pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    }
  },
  lava(ctx, W, H, f, r, N) {
    const base = hexToRgb(f.base), crack = hexToRgb(f.crack), dark = hexToRgb(f.dark);
    const ox = r() * 50;
    fillPixels(ctx, W, H, (u, v) => {
      const n = N.fbm(ox + u * 6, v * 3, 4);
      const ridge = 1 - Math.abs(n - 0.5) * 2;
      const k = Math.pow(clamp(ridge, 0, 1), 10);
      let c = mixRgb(base, dark, clamp((0.5 - Math.abs(n - 0.5)) * 0.6, 0, 1));
      c = mixRgb(c, crack, k);
      if (k > 0.6) c = mixRgb(c, [255, 230, 140], (k - 0.6) * 2);
      return c;
    });
  },
  flames(ctx, W, H, f, r, N) {
    const base = hexToRgb(f.base), c1 = hexToRgb(f.c1), c2 = hexToRgb(f.c2), c3 = hexToRgb(f.c3);
    const ox = r() * 30;
    fillPixels(ctx, W, H, (u, v) => {
      const n = N.fbm(ox + u * 7, v * 4 - u * 2, 4);
      const t = clamp((v * 1.25 - 0.25) + (n - 0.5) * 1.1 + Math.sin(u * 30 + n * 6) * 0.06, 0, 1);
      if (t < 0.35) return base;
      return ramp([c1, c2, c3], (t - 0.35) / 0.65);
    });
  },
  neon(ctx, W, H, f, r) {
    ctx.fillStyle = f.base; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 14; i++) {
      const col = f.colors[i % f.colors.length];
      const y0 = r() * H, amp = 20 + r() * 50, fr = 0.01 + r() * 0.02, ph = r() * 6;
      glowStroke(ctx, col, 2 + r() * 2, 14, () => { for (let x = 0; x <= W; x += 6) { const y = y0 + Math.sin(x * fr + ph) * amp; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } });
    }
  },
  gold(ctx, W, H, f, r, N) {
    const a = hexToRgb(f.base);
    fillPixels(ctx, W, H, (u, v) => {
      const k = 0.85 + N.noise(u * 3, v * 120) * 0.2 + N.fbm(u * 2, v * 2, 2) * 0.15;
      return [a[0] * k, a[1] * k, a[2] * k];
    });
    ctx.strokeStyle = 'rgba(90,60,10,.55)'; ctx.lineWidth = 1.4;
    for (let i = 0; i < 26; i++) {
      const x = r() * W, y = r() * H, s = 10 + r() * 22;
      ctx.beginPath();
      for (let t = 0; t < 12; t += 0.2) ctx.lineTo(x + Math.cos(t) * s * t / 12, y + Math.sin(t) * s * t / 12);
      ctx.stroke();
    }
  },
};

// ---------------------------------------------------------------- wear
function applyWear(ctx, octx, W, H, float, r, N) {
  if (float == null) return;
  const scratches = Math.floor(float * 140);
  ctx.save(); octx.save();
  for (let i = 0; i < scratches; i++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 0.8, len = 6 + r() * 40;
    ctx.strokeStyle = `rgba(190,195,202,${0.35 + r() * 0.5})`; ctx.lineWidth = 0.6 + r() * 0.8;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
    octx.strokeStyle = 'rgb(0,110,255)'; octx.lineWidth = ctx.lineWidth;
    octx.beginPath(); octx.moveTo(x, y); octx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); octx.stroke();
  }
  ctx.restore(); octx.restore();
  if (float > 0.12) {
    const img = ctx.getImageData(0, 0, W, H), om = octx.getImageData(0, 0, W, H);
    const th = 1 - (float - 0.1) * 0.75;
    for (let y = 0; y < H; y += 1) {
      const edge = Math.min(y, H - y) / H; // more wear near top/bottom edges
      for (let x = 0; x < W; x += 1) {
        const n = N.fbm(x / W * 14 + 31, y / H * 7, 3) + (0.12 - edge) * 1.2;
        if (n > th) {
          const i = (y * W + x) * 4;
          const k = clamp((n - th) * 8, 0, 1);
          img.data[i] = img.data[i] * (1 - k) + 168 * k; img.data[i + 1] = img.data[i + 1] * (1 - k) + 172 * k; img.data[i + 2] = img.data[i + 2] * (1 - k) + 178 * k;
          om.data[i + 1] = 120; om.data[i + 2] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0); octx.putImageData(om, 0, 0);
  }
  // grime overlay
  if (float > 0.3) {
    ctx.globalAlpha = (float - 0.3) * 0.5;
    ctx.fillStyle = '#3a3226';
    for (let i = 0; i < 60; i++) { ctx.beginPath(); ctx.arc(r() * W, r() * H, 4 + r() * 18, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
}

const skinCache = new Map();
export function skinTextures(item, float, seed, size = 512) {
  if (!item || !item.finish || item.finish.type === 'factory') return null;
  const fb = float == null ? 'x' : Math.round(float * 50);
  const key = `${item.id}|${fb}|${seed}|${size}`;
  if (skinCache.has(key)) return skinCache.get(key);
  const W = size, H = size / 2;
  const c = canvas(W, H), ctx = c.getContext('2d', { willReadFrequently: true });
  const o = canvas(W, H), octx = o.getContext('2d', { willReadFrequently: true });
  const f = item.finish;
  const r = mulberry32(hashStr(item.id) + (seed | 0) * 7919);
  const N = makeNoise(hashStr(item.id) ^ ((seed | 0) * 2654435761));
  (PAINTERS[f.type] || PAINTERS.solid)(ctx, W, H, f, r, N);
  octx.fillStyle = `rgb(0,${Math.round((f.rough ?? .4) * 255)},${Math.round((f.metal ?? .5) * 255)})`;
  octx.fillRect(0, 0, W, H);
  if (!item.noWear) applyWear(ctx, octx, W, H, float, r, N);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const orm = new THREE.CanvasTexture(o);
  orm.wrapS = orm.wrapT = THREE.RepeatWrapping;
  const res = { map, orm, finish: f };
  skinCache.set(key, res);
  return res;
}

// ---------------------------------------------------------------- map materials
function heightToNormal(hc, strength = 2) {
  const W = hc.width, H = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, W, H).data;
  const out = canvas(W, H), octx = out.getContext('2d');
  const img = octx.createImageData(W, H);
  const h = (x, y) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength, dy = (h(x, y - 1) - h(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * W + x) * 4;
    img.data[i] = (dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}
function toTex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

const MAT_PAINT = {
  plaster(S, N, r) { // light stucco with stains
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const n = N.fbm(u * 8, v * 8, 5), s = N.fbm(u * 3 + 9, v * 1.5, 3); const k = 0.86 + n * 0.18 - Math.max(0, s - 0.6) * 0.5; return [236 * k, 226 * k, 205 * k]; });
    fillPixels(hx, S, S, (u, v) => { const n = N.fbm(u * 16, v * 16, 4) * 255; return [n, n, n]; });
    return { c, hc, rough: 0.92, nScale: 1.2 };
  },
  sandstone(S, N, r) { // big blocks
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    hx.fillStyle = '#fff'; hx.fillRect(0, 0, S, S);
    const rows = 8, bh = S / rows;
    fillPixels(x, S, S, (u, v) => { const n = N.fbm(u * 10, v * 10, 4); const k = 0.8 + n * 0.3; return [214 * k, 182 * k, 133 * k]; });
    for (let row = 0; row < rows; row++) {
      const bw = S / 4, off = (row % 2) * bw / 2;
      for (let col = -1; col < 5; col++) {
        const bx = col * bw + off, tint = 0.86 + r() * 0.22;
        x.fillStyle = `rgba(${tint > 1 ? 255 : 120},${tint > 1 ? 240 : 90},${tint > 1 ? 200 : 50},${Math.abs(tint - 1) * 0.6})`;
        x.fillRect(bx + 2, row * bh + 2, bw - 4, bh - 4);
        x.strokeStyle = 'rgba(80,60,35,.75)'; x.lineWidth = 3; x.strokeRect(bx, row * bh, bw, bh);
        hx.strokeStyle = '#000'; hx.lineWidth = 5; hx.strokeRect(bx, row * bh, bw, bh);
      }
    }
    return { c, hc, rough: 0.9, nScale: 3 };
  },
  tiles(S, N, r) { // floor pavers
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const n = N.fbm(u * 12, v * 12, 4); const k = 0.78 + n * 0.3; return [198 * k, 176 * k, 140 * k]; });
    hx.fillStyle = '#fff'; hx.fillRect(0, 0, S, S);
    const n = 4, s = S / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const t = 0.85 + r() * 0.25;
      x.fillStyle = `rgba(${t > 1 ? 255 : 90},${t > 1 ? 245 : 70},${t > 1 ? 225 : 45},${Math.abs(t - 1) * 0.7})`;
      x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      x.strokeStyle = 'rgba(60,48,32,.85)'; x.lineWidth = 4; x.strokeRect(i * s, j * s, s, s);
      hx.strokeStyle = '#000'; hx.lineWidth = 6; hx.strokeRect(i * s, j * s, s, s);
    }
    // dirt
    x.globalAlpha = 0.25;
    for (let i = 0; i < 40; i++) { x.fillStyle = r() < .5 ? '#6b5434' : '#e8d6b0'; x.beginPath(); x.arc(r() * S, r() * S, 4 + r() * 30, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    return { c, hc, rough: 0.95, nScale: 2.5 };
  },
  sand(S, N) {
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const n = N.fbm(u * 6, v * 6, 5), g = N.noise(u * 300, v * 300); const k = 0.82 + n * 0.25 + g * 0.06; return [222 * k, 192 * k, 142 * k]; });
    fillPixels(hx, S, S, (u, v) => { const n = (Math.sin((u * 18 + N.fbm(u * 4, v * 4, 3) * 4) * 3.1) * 0.5 + 0.5) * 120 + N.noise(u * 200, v * 200) * 80; return [n, n, n]; });
    return { c, hc, rough: 1, nScale: 1.5 };
  },
  wood(S, N, r) { // crate face
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const g = N.fbm(u * 2, v * 30, 4); const k = 0.7 + g * 0.45; return [150 * k, 104 * k, 58 * k]; });
    hx.fillStyle = '#888'; hx.fillRect(0, 0, S, S);
    const planks = 5;
    for (let i = 1; i < planks; i++) { x.fillStyle = 'rgba(40,25,10,.8)'; x.fillRect(0, i * S / planks - 2, S, 4); hx.fillStyle = '#000'; hx.fillRect(0, i * S / planks - 2, S, 4); }
    const b = S * 0.11;
    x.fillStyle = 'rgba(110,72,36,1)';
    x.fillRect(0, 0, S, b); x.fillRect(0, S - b, S, b); x.fillRect(0, 0, b, S); x.fillRect(S - b, 0, b, S);
    hx.fillStyle = '#fff'; hx.fillRect(0, 0, S, b); hx.fillRect(0, S - b, S, b); hx.fillRect(0, 0, b, S); hx.fillRect(S - b, 0, b, S);
    x.save(); x.translate(S / 2, S / 2); x.rotate(Math.PI / 4); x.fillRect(-S * 0.7, -b / 2, S * 1.4, b); hx.save(); hx.translate(S / 2, S / 2); hx.rotate(Math.PI / 4); hx.fillRect(-S * 0.7, -b / 2, S * 1.4, b); hx.restore(); x.restore();
    x.strokeStyle = 'rgba(40,25,10,.7)'; x.lineWidth = 3; x.strokeRect(b, b, S - 2 * b, S - 2 * b); x.strokeRect(1, 1, S - 2, S - 2);
    x.fillStyle = '#3a3a3a'; for (const [px, py] of [[b / 2, b / 2], [S - b / 2, b / 2], [b / 2, S - b / 2], [S - b / 2, S - b / 2]]) { x.beginPath(); x.arc(px, py, 4, 0, 7); x.fill(); }
    return { c, hc, rough: 0.85, nScale: 2 };
  },
  metal(S, N) { // corrugated panels
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const k = 0.75 + Math.sin(u * Math.PI * 24) * 0.08 + N.fbm(u * 5, v * 5, 4) * 0.25; return [70 * k, 96 * k, 108 * k]; });
    fillPixels(hx, S, S, (u) => { const n = (Math.sin(u * Math.PI * 24) * 0.5 + 0.5) * 255; return [n, n, n]; });
    x.globalAlpha = 0.35;
    for (let i = 0; i < 30; i++) { x.fillStyle = '#7a4a22'; x.beginPath(); x.arc(Math.random() * S, Math.random() * S, 3 + Math.random() * 14, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    return { c, hc, rough: 0.6, metal: 0.4, nScale: 2 };
  },
  concrete(S, N) {
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const n = N.fbm(u * 9, v * 9, 5); const k = 0.75 + n * 0.3; return [168 * k, 166 * k, 160 * k]; });
    fillPixels(hx, S, S, (u, v) => { const n = N.fbm(u * 30, v * 30, 3) * 255; return [n, n, n]; });
    return { c, hc, rough: 0.95, nScale: 0.8 };
  },
  roof(S, N) {
    const c = canvas(S, S), x = c.getContext('2d'), hc = canvas(S, S), hx = hc.getContext('2d');
    fillPixels(x, S, S, (u, v) => { const t = (v * 8) % 1, k = 0.7 + t * 0.35 + N.fbm(u * 6, v * 6, 3) * 0.2; return [168 * k, 82 * k, 52 * k]; });
    fillPixels(hx, S, S, (u, v) => { const t = ((v * 8) % 1) * 255; return [t, t, t]; });
    return { c, hc, rough: 0.8, nScale: 2 };
  },
};

const matCache = {};
export function mapMaterial(name, quality = 'medium') {
  if (matCache[name + quality]) return matCache[name + quality];
  const S = quality === 'low' ? 256 : 512;
  const N = makeNoise(hashStr(name)), r = mulberry32(hashStr(name) + 3);
  const p = MAT_PAINT[name](S, N, r);
  const params = { map: toTex(p.c), roughness: p.rough, metalness: p.metal || 0, vertexColors: true };
  if (quality !== 'low') {
    params.normalMap = toTex(heightToNormal(p.hc, p.nScale), false);
    params.normalScale = new THREE.Vector2(1, 1);
  }
  const m = new THREE.MeshStandardMaterial(params);
  if (quality !== 'low') patchSurface(m, name);
  matCache[name + quality] = m;
  return m;
}

// Per-map world-space surface data, filled in by buildMapScene: an occupancy/floor-height texture
// over the map's grid gives every surface cheap ambient occlusion (contact shadows at wall bases,
// darker inside corners and next to crates), plus ground grime and large-scale colour variation
// so the repeating textures don't read as tiles.
export const MAP_SURFACE = { tex: { value: null }, bounds: { value: new THREE.Vector4(0, 0, 1, 1) }, aoStr: { value: 1 } };
function patchSurface(m, name) {
  const floorish = name === 'sand' || name === 'tiles';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.flAOTex = MAP_SURFACE.tex; sh.uniforms.flAOB = MAP_SURFACE.bounds; sh.uniforms.flAOStr = MAP_SURFACE.aoStr;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFlW; varying vec3 vFlN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlW = (modelMatrix * vec4(transformed, 1.0)).xyz; vFlN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vFlW; varying vec3 vFlN; uniform sampler2D flAOTex; uniform vec4 flAOB; uniform float flAOStr;
float flH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float flN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(flH(i), flH(i + vec2(1.0, 0.0)), f.x), mix(flH(i + vec2(0.0, 1.0)), flH(i + vec2(1.0, 1.0)), f.x), f.y); }
float flAo = 1.0; float flAbove = 10.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 nrm = normalize(vFlN);
  vec2 off = nrm.xz * 0.4;
  vec4 a = texture2D(flAOTex, (vFlW.xz + off - flAOB.xy) / flAOB.zw);
  flAbove = max(vFlW.y - a.g * 8.0, 0.0);
  float up = smoothstep(0.6, 0.9, nrm.y);
  float floorAo = 1.0 - 0.62 * smoothstep(0.12, 0.62, a.r);
  float base = exp(-flAbove * 2.4), corner = smoothstep(0.48, 0.85, a.r) * exp(-flAbove * 0.35);
  float wallAo = (1.0 - 0.5 * base) * (1.0 - 0.45 * corner);
  flAo = mix(1.0, mix(wallAo, floorAo, up), flAOStr);
  // broad, low-frequency colour variation + a little sun-bleaching up high
  float mac = flN(vFlW.xz * 0.11 + vFlW.y * 0.07) * 0.6 + flN(vFlW.xz * 0.37 - vFlW.y * 0.21) * 0.4;
  diffuseColor.rgb *= 0.86 + mac * 0.26;
  // ground grime creeping up walls
  ${floorish ? '' : 'diffuseColor.rgb *= mix(vec3(0.66, 0.6, 0.52), vec3(1.0), smoothstep(0.0, 0.85, flAbove + (1.0 - up) * flN(vFlW.xz * 3.0 + vFlW.y) * 0.25) * (1.0 - up) + up);'}
}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= flAo; reflectedLight.indirectSpecular *= flAo; reflectedLight.directDiffuse *= mix(1.0, flAo, 0.4);`);
  };
  m.customProgramCacheKey = () => 'flsurf-' + name;
}

export function makeSpriteTexture(kind = 'smoke') {
  if (kind === 'muzzle') return muzzleTexture();
  if (kind === 'spark') return sparkTexture();
  const S = 128, c = canvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  if (kind === 'smoke') { g.addColorStop(0, 'rgba(210,210,210,1)'); g.addColorStop(0.5, 'rgba(190,190,190,.6)'); g.addColorStop(1, 'rgba(180,180,180,0)'); }
  else if (kind === 'flash') { g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.25, 'rgba(255,200,90,.9)'); g.addColorStop(1, 'rgba(255,120,0,0)'); }
  else { g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  if (kind === 'smoke') {
    const N = makeNoise(7);
    const img = x.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) { const n = N.fbm((i % S) / 20, Math.floor(i / S) / 20, 4); img.data[i * 4 + 3] *= 0.55 + n * 0.6; }
    x.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeTextTexture(text, color = '#fff', size = 256, font = '900 180px Segoe UI, Arial') {
  const c = canvas(size, size), x = c.getContext('2d');
  x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = color; x.globalAlpha = 0.85; x.fillText(text, size / 2, size / 2 + 8);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// star-shaped muzzle flash: hot white core, orange petals
function muzzleTexture() {
  const S = 256, c = canvas(S, S), x = c.getContext('2d'), r = mulberry32(42);
  x.translate(S / 2, S / 2);
  x.globalCompositeOperation = 'lighter';
  const petals = 7;
  for (let i = 0; i < petals; i++) {
    const a = i / petals * Math.PI * 2 + r() * 0.3, len = S * (0.3 + r() * 0.18), w = S * (0.05 + r() * 0.03);
    x.save(); x.rotate(a);
    const g = x.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255,240,200,0.95)'); g.addColorStop(0.35, 'rgba(255,170,60,0.75)'); g.addColorStop(1, 'rgba(255,90,10,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(0, -w); x.quadraticCurveTo(len * 0.5, -w * 0.6, len, 0); x.quadraticCurveTo(len * 0.5, w * 0.6, 0, w); x.closePath(); x.fill();
    x.restore();
  }
  const core = x.createRadialGradient(0, 0, 0, 0, 0, S * 0.2);
  core.addColorStop(0, 'rgba(255,255,245,1)'); core.addColorStop(0.4, 'rgba(255,220,140,0.8)'); core.addColorStop(1, 'rgba(255,140,30,0)');
  x.fillStyle = core; x.beginPath(); x.arc(0, 0, S * 0.2, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function sparkTexture() {
  const S = 64, c = canvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,230,1)'); g.addColorStop(0.2, 'rgba(255,210,120,.9)'); g.addColorStop(1, 'rgba(255,120,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
