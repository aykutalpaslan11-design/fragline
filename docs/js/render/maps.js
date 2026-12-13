// Maps are built on a grid with "carve" operations, then turned into
// collision boxes, a nav grid for bots, a radar image and a textured 3D scene.
import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/addons/BufferGeometryUtils.js';
import { mapMaterial, makeTextTexture, MAP_SURFACE } from './textures.js';
import { mulberry32, hashStr } from '../util.js';

// cell codes
// '#' wall  '.' ground  ',' paved  'A'/'B' bombsite  'T'/'C' spawns  'u' tunnel (roofed ground)
// 'c' crate 1.1m  'k' crate stack 2.2m  'h' half wall 1.25m  'o' barrel  'x' low wall 3.2m
const SOLID = new Set(['#', 'c', 'k', 'h', 'o', 'x']);
const PROP_H = { c: 1.1, k: 2.2, h: 1.25, o: 1.05, x: 3.2 };

export const MAP_DEFS = {
  dunebreak: {
    name: 'Dunebreak', sub: 'Desert town · 2 sites', W: 56, H: 46, cell: 1.75, sky: ['#7fb2e6', '#f3d9b0'], sun: [0.55, 0.75, 0.35],
    build(g) {
      g.carve(23, 2, 32, 7, 'C');
      g.carve(3, 2, 15, 12, 'B');
      g.carve(16, 4, 22, 6, ',');
      g.carve(39, 2, 52, 12, 'A');
      g.carve(33, 4, 38, 6, ',');
      g.carve(26, 8, 29, 9, '.'); g.carve(27, 10, 28, 11, ','); g.carve(26, 12, 29, 35, '.');
      g.carve(24, 14, 31, 22, '.'); g.carve(26, 17, 29, 19, '#');
      g.carve(32, 14, 38, 15, ','); g.carve(37, 12, 38, 13, ',');
      g.carve(16, 16, 25, 17, ','); g.carve(14, 13, 17, 17, ',');
      g.carve(49, 13, 53, 27, '.'); g.carve(51, 28, 52, 29, ','); g.carve(49, 30, 53, 33, '.');
      g.carve(33, 32, 53, 35, '.');
      g.carve(3, 13, 7, 31, 'u'); g.carve(3, 32, 22, 35, 'u');
      g.carve(19, 36, 36, 43, 'T');
      // raised platform on A
      g.level(41, 2, 45, 4, 3); g.level(46, 2, 46, 4, 2); g.level(47, 2, 47, 4, 1);
      // B back platform
      g.level(3, 2, 6, 3, 2); g.level(7, 2, 7, 3, 1);
      // props
      g.put('k', [[9, 5], [12, 8], [12, 9], [31, 2], [20, 37], [49, 20], [40, 33], [24, 22], [44, 8]]);
      g.put('c', [[9, 6], [10, 5], [11, 9], [24, 2], [25, 2], [35, 42], [27, 40], [25, 21], [31, 22], [53, 24], [46, 35], [6, 20], [3, 26], [45, 8], [50, 6], [40, 10], [16, 5], [36, 4], [14, 34]]);
      g.put('h', [[42, 11], [43, 11], [5, 10], [6, 10], [28, 30], [27, 30], [50, 31], [38, 14]]);
      g.put('o', [[52, 16], [53, 17], [21, 42], [7, 13], [33, 5]]);
      g.put('x', [[29, 24], [29, 25]]);
      g.roof(3, 13, 7, 31); g.roof(3, 32, 22, 35);
      g.arch(26, 8, 29, 9); g.arch(51, 28, 52, 29); g.arch(16, 4, 16, 6); g.arch(38, 4, 38, 6); g.arch(14, 13, 17, 13);
      g.palm([[34, 40], [21, 39], [46, 5], [5, 7], [30, 4], [52, 32], [24, 14]]);
      g.siteLabel('A', 48, 2, 's'); g.siteLabel('B', 10, 2, 's');
    },
  },
  outpost: {
    name: 'Outpost', sub: 'Compact · best for 1v1/2v2', W: 36, H: 31, cell: 1.75, sky: ['#5e7fb0', '#e8b78a'], sun: [-0.5, 0.6, 0.45],
    build(g) {
      g.carve(15, 2, 20, 5, 'C');
      g.carve(25, 2, 33, 10, 'A'); g.carve(2, 2, 10, 10, 'B');
      g.carve(21, 3, 24, 4, ','); g.carve(11, 3, 14, 4, ',');
      g.carve(16, 6, 19, 22, '.'); g.carve(14, 12, 21, 16, '.'); g.carve(16, 13, 19, 15, '#');
      g.carve(22, 13, 26, 14, ','); g.carve(25, 11, 26, 14, ',');
      g.carve(9, 13, 13, 14, ','); g.carve(9, 11, 10, 14, ',');
      g.carve(29, 11, 33, 24, '.'); g.carve(2, 11, 6, 24, 'u');
      g.carve(10, 25, 25, 29, 'T');
      g.carve(16, 23, 19, 24, '.'); g.carve(26, 23, 33, 26, '.'); g.carve(2, 23, 9, 26, 'u');
      g.level(29, 2, 32, 3, 3); g.level(28, 2, 28, 3, 2); g.level(27, 2, 27, 3, 1);
      g.put('k', [[6, 5], [30, 7], [14, 26], [31, 18], [21, 16]]);
      g.put('c', [[7, 5], [6, 6], [29, 7], [17, 2], [24, 27], [4, 17], [32, 13], [14, 12], [21, 26], [12, 3]]);
      g.put('h', [[3, 9], [4, 9], [27, 9], [28, 9], [17, 19], [18, 19]]);
      g.put('o', [[33, 22], [2, 20], [11, 28]]);
      g.roof(2, 11, 6, 24); g.roof(2, 23, 9, 26);
      g.arch(16, 6, 19, 6); g.arch(9, 13, 9, 14); g.arch(26, 13, 26, 14);
      g.palm([[12, 27], [23, 26], [8, 8], [31, 5]]);
      g.siteLabel('A', 29, 10, 'n'); g.siteLabel('B', 6, 10, 'n');
    },
  },
};

// ---------------------------------------------------------------- data (no THREE needed)
export function createMapData(id) {
  const def = MAP_DEFS[id] || MAP_DEFS.dunebreak;
  const { W, H, cell } = def;
  const cells = new Array(W * H).fill('#');
  const lvl = new Float32Array(W * H);
  const deco = { roofs: [], arches: [], palms: [], labels: [] };
  const g = {
    carve(x0, y0, x1, y1, ch) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * W + x] = ch; },
    level(x0, y0, x1, y1, l) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) lvl[y * W + x] = l * 0.4; },
    put(ch, list) { for (const [x, y] of list) cells[y * W + x] = ch; },
    roof(x0, y0, x1, y1) { deco.roofs.push([x0, y0, x1, y1]); },
    arch(x0, y0, x1, y1) { deco.arches.push([x0, y0, x1, y1]); },
    palm(list) { deco.palms.push(...list); },
    siteLabel(t, x, y, face) { deco.labels.push({ t, x, y, face }); },
  };
  def.build(g);
  const ox = -W * cell / 2, oz = -H * cell / 2;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : cells[y * W + x]);
  const map = {
    id, def, W, H, cell, cells, lvl, deco, ox, oz,
    at,
    floorH: (x, y) => lvl[y * W + x] || 0,
    walkable: (x, y) => !SOLID.has(at(x, y)),
    cellOf(px, pz) { return [Math.floor((px - ox) / cell), Math.floor((pz - oz) / cell)]; },
    center(x, y) { return [ox + (x + 0.5) * cell, oz + (y + 0.5) * cell]; },
  };
  // ---- collision boxes
  const boxes = [];
  const rng = mulberry32(hashStr(id));
  const used = new Uint8Array(W * H);
  // walls: greedy rectangles, capped at 4 cells so heights can vary
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (used[y * W + x] || cells[y * W + x] !== '#') continue;
    let w = 1; while (x + w < W && w < 4 && cells[y * W + x + w] === '#' && !used[y * W + x + w]) w++;
    let h = 1;
    outer: while (y + h < H && h < 4) { for (let i = 0; i < w; i++) if (cells[(y + h) * W + x + i] !== '#' || used[(y + h) * W + x + i]) break outer; h++; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used[(y + j) * W + x + i] = 1;
    const border = x === 0 || y === 0 || x + w >= W || y + h >= H;
    const height = (border ? 9 : 5.5) + rng() * 4;
    boxes.push({ min: [ox + x * cell, 0, oz + y * cell], max: [ox + (x + w) * cell, height, oz + (y + h) * cell], kind: 'wall', tint: rng() });
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = cells[y * W + x];
    const base = lvl[y * W + x];
    if (PROP_H[ch]) {
      let x0 = ox + x * cell, z0 = oz + y * cell, x1 = x0 + cell, z1 = z0 + cell;
      if (ch === 'c' || ch === 'k') { const s = ch === 'k' ? 0.12 : 0.18; x0 += s; z0 += s; x1 -= s; z1 -= s; }
      if (ch === 'o') { x0 += 0.45; z0 += 0.45; x1 -= 0.45; z1 -= 0.45; }
      if (ch === 'h') { // thin wall along the longer neighbor direction
        const horiz = at(x - 1, y) === 'h' || at(x + 1, y) === 'h' || (at(x, y - 1) !== 'h' && at(x, y + 1) !== 'h');
        if (horiz) { z0 += cell * 0.3; z1 -= cell * 0.3; } else { x0 += cell * 0.3; x1 -= cell * 0.3; }
      }
      boxes.push({ min: [x0, base, z0], max: [x1, base + PROP_H[ch], z1], kind: ch, tint: rng() });
    } else if (base > 0) {
      boxes.push({ min: [ox + x * cell, 0, oz + y * cell], max: [ox + (x + 1) * cell, base, oz + (y + 1) * cell], kind: 'floor', tint: 0 });
    }
  }
  // outer bounds (invisible ceiling-high walls)
  const MW = W * cell, MH = H * cell;
  boxes.push({ min: [ox - 2, 0, oz - 2], max: [ox + MW + 2, 40, oz], kind: 'bound' }, { min: [ox - 2, 0, oz + MH], max: [ox + MW + 2, 40, oz + MH + 2], kind: 'bound' },
    { min: [ox - 2, 0, oz], max: [ox, 40, oz + MH], kind: 'bound' }, { min: [ox + MW, 0, oz], max: [ox + MW + 2, 40, oz + MH], kind: 'bound' });
  // roofs over tunnels block bullets + grenades too
  for (const [x0, y0, x1, y1] of deco.roofs) boxes.push({ min: [ox + x0 * cell, 3.3, oz + y0 * cell], max: [ox + (x1 + 1) * cell, 3.6, oz + (y1 + 1) * cell], kind: 'roof' });
  map.boxes = boxes;
  // spatial index (per cell)
  const idx = Array.from({ length: W * H }, () => []);
  boxes.forEach((b, i) => {
    const [cx0, cy0] = map.cellOf(b.min[0] + 0.001, b.min[2] + 0.001), [cx1, cy1] = map.cellOf(b.max[0] - 0.001, b.max[2] - 0.001);
    for (let y = Math.max(0, cy0); y <= Math.min(H - 1, cy1); y++) for (let x = Math.max(0, cx0); x <= Math.min(W - 1, cx1); x++) idx[y * W + x].push(i);
  });
  map.cellIndex = idx;
  map.queryBoxes = (minX, minZ, maxX, maxZ, out = []) => {
    out.length = 0;
    const [cx0, cy0] = map.cellOf(minX, minZ), [cx1, cy1] = map.cellOf(maxX, maxZ);
    const seen = map._seen || (map._seen = new Uint32Array(boxes.length));
    map._stamp = (map._stamp || 0) + 1;
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) { for (let k = boxes.length - 4; k < boxes.length; k++) if (seen[k] !== map._stamp) { seen[k] = map._stamp; out.push(boxes[k]); } continue; }
      for (const i of idx[y * W + x]) if (seen[i] !== map._stamp) { seen[i] = map._stamp; out.push(boxes[i]); }
    }
    return out;
  };
  // ---- spawns / zones
  const spawnCells = { T: [], CT: [] }, sites = { A: [], B: [] }, floorCells = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = cells[y * W + x];
    if (ch === 'T') spawnCells.T.push([x, y]);
    if (ch === 'C') spawnCells.CT.push([x, y]);
    if (ch === 'A' && !SOLID.has(ch)) sites.A.push([x, y]);
    if (ch === 'B') sites.B.push([x, y]);
    if (!SOLID.has(ch)) floorCells.push([x, y]);
  }
  const spread = (list, n) => { // pick n well-spread cells, avoiding cells next to walls
    const good = list.filter(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => map.walkable(x + dx, y + dy)));
    const pool = good.length >= n ? good : list;
    const out = [];
    const c = pool.reduce((a, p) => [a[0] + p[0] / pool.length, a[1] + p[1] / pool.length], [0, 0]);
    pool.sort((a, b) => Math.hypot(a[0] - c[0], a[1] - c[1]) - Math.hypot(b[0] - c[0], b[1] - c[1]));
    out.push(pool[0]);
    while (out.length < n && out.length < pool.length) {
      let best = null, bd = -1;
      for (const p of pool) { const d = Math.min(...out.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1]))); if (d > bd && d < 4.5) { bd = d; best = p; } }
      if (!best) for (const p of pool) { const d = Math.min(...out.map((o) => Math.hypot(o[0] - p[0], o[1] - p[1]))); if (d > bd) { bd = d; best = p; } }
      out.push(best);
    }
    return out;
  };
  map.spawns = { T: spread(spawnCells.T, 10), CT: spread(spawnCells.CT, 10) };
  map.spawnCells = spawnCells;
  map.sites = sites;
  map.floorCells = floorCells;
  const rect = (list) => { const xs = list.map((p) => p[0]), ys = list.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  map.siteRect = { A: rect(sites.A), B: rect(sites.B) };
  map.buyRect = { T: rect(spawnCells.T), CT: rect(spawnCells.CT) };
  map.inSite = (px, pz) => { const [x, y] = map.cellOf(px, pz); const ch = at(x, y); if (ch === 'A' || ch === 'B') return ch; for (const s of ['A', 'B']) { const r = map.siteRect[s]; if (x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]) return s; } return null; };
  map.inBuyZone = (team, px, pz) => { const [x, y] = map.cellOf(px, pz); const r = map.buyRect[team]; return r && x >= r[0] - 1 && x <= r[2] + 1 && y >= r[1] - 1 && y <= r[3] + 1; };
  map.findPath = (sx, sy, gx, gy) => astar(map, sx, sy, gx, gy);
  return map;
}

// ---------------------------------------------------------------- A* on the grid
function astar(map, sx, sy, gx, gy) {
  const { W, H } = map;
  if (!map.walkable(gx, gy) || !map.walkable(sx, sy)) return null;
  const N = W * H, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const open = [[0, sy * W + sx]];
  g[sy * W + sx] = 0;
  const hfn = (i) => Math.hypot((i % W) - gx, Math.floor(i / W) - gy);
  const goal = gy * W + gx;
  let iter = 0;
  while (open.length && iter++ < 6000) {
    // pop min
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, cur] = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (closed[cur]) continue; closed[cur] = 1;
    if (cur === goal) break;
    const cx = cur % W, cy = Math.floor(cur / W), ch = map.floorH(cx, cy);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (!map.walkable(nx, ny)) continue;
      if (dx && dy && (!map.walkable(cx + dx, cy) || !map.walkable(cx, cy + dy))) continue;
      if (Math.abs(map.floorH(nx, ny) - ch) > 0.45) continue;
      const ni = ny * W + nx;
      // prefer staying away from walls a little
      let pen = 0; if (!map.walkable(nx + 1, ny) || !map.walkable(nx - 1, ny) || !map.walkable(nx, ny + 1) || !map.walkable(nx, ny - 1)) pen = 0.35;
      const ng = g[cur] + (dx && dy ? 1.414 : 1) + pen;
      if (ng < g[ni]) { g[ni] = ng; from[ni] = cur; open.push([ng + hfn(ni), ni]); }
    }
  }
  if (from[goal] === -1 && goal !== sy * W + sx) return null;
  const path = [];
  for (let c = goal; c !== -1; c = from[c]) path.push([c % W, Math.floor(c / W)]);
  return path.reverse();
}

// ---------------------------------------------------------------- radar image
export function renderRadar(map, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d');
  const s = size / Math.max(map.W, map.H);
  const offX = (size - map.W * s) / 2, offY = (size - map.H * s) / 2;
  x.fillStyle = 'rgba(0,0,0,0)'; x.clearRect(0, 0, size, size);
  for (let r = 0; r < map.H; r++) for (let q = 0; q < map.W; q++) {
    const ch = map.at(q, r);
    if (ch === '#') continue;
    x.fillStyle = ch === 'A' || ch === 'B' ? 'rgba(230,120,90,.55)' : ch === 'T' ? 'rgba(227,166,75,.35)' : ch === 'C' ? 'rgba(106,167,232,.35)' : ch === 'u' ? 'rgba(150,150,150,.45)' : 'rgba(210,200,180,.5)';
    if (['c', 'k', 'h', 'o', 'x'].includes(ch)) x.fillStyle = 'rgba(80,70,60,.8)';
    x.fillRect(offX + q * s, offY + r * s, s + 0.5, s + 0.5);
  }
  x.font = `bold ${Math.round(s * 4)}px sans-serif`; x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const k of ['A', 'B']) { const rc = map.siteRect[k]; x.fillText(k, offX + (rc[0] + rc[2] + 1) / 2 * s, offY + (rc[1] + rc[3] + 1) / 2 * s); }
  return { canvas: c, scale: s, offX, offY };
}

// ---------------------------------------------------------------- 3D scene
const PLASTER_TINTS = [[1, 0.97, 0.9], [0.98, 0.9, 0.78], [0.93, 0.86, 0.74], [1, 0.94, 0.84], [0.86, 0.82, 0.76], [0.97, 0.88, 0.8]];
class GeoBatch {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  quad(a, b, c, d, n, uvs, cols) {
    for (const [i, p] of [[0, a], [1, b], [2, c], [0, a], [2, c], [3, d]]) {
      this.pos.push(...p); this.nor.push(...n); this.uv.push(...uvs[i]); this.col.push(...cols[i]);
    }
  }
  // axis-aligned box with world-scaled UVs + height-based ambient occlusion
  box(mn, mx, { scale = 2.5, tint = [1, 1, 1], ao = true, skip = {}, topTint = null, aoH = 1.6 } = {}) {
    const [x0, y0, z0] = mn, [x1, y1, z1] = mx;
    const shade = (y) => { if (!ao) return 1; const t = Math.min(1, Math.max(0, y / aoH)); return 0.5 + 0.5 * Math.sqrt(t); };
    const C = (y, k = 1) => [tint[0] * shade(y) * k, tint[1] * shade(y) * k, tint[2] * shade(y) * k];
    const s = scale;
    if (!skip.nz) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [[x1 / s, y0 / s], [x0 / s, y0 / s], [x0 / s, y1 / s], [x1 / s, y1 / s]], [C(y0), C(y0), C(y1), C(y1)]);
    if (!skip.pz) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [[x0 / s, y0 / s], [x1 / s, y0 / s], [x1 / s, y1 / s], [x0 / s, y1 / s]], [C(y0), C(y0), C(y1), C(y1)]);
    if (!skip.nx) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [[z0 / s, y0 / s], [z1 / s, y0 / s], [z1 / s, y1 / s], [z0 / s, y1 / s]], [C(y0), C(y0), C(y1), C(y1)]);
    if (!skip.px) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [[z1 / s, y0 / s], [z0 / s, y0 / s], [z0 / s, y1 / s], [z1 / s, y1 / s]], [C(y0), C(y0), C(y1), C(y1)]);
    if (!skip.py) { const t = topTint || C(y1); this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [[x0 / s, z1 / s], [x1 / s, z1 / s], [x1 / s, z0 / s], [x0 / s, z0 / s]], [t, t, t, t]); }
    if (skip.ny === false) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [[x0 / s, z0 / s], [x1 / s, z0 / s], [x1 / s, z1 / s], [x0 / s, z1 / s]], [C(y0, .7), C(y0, .7), C(y0, .7), C(y0, .7)]);
  }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

// occupancy (R) + floor height (G) over the grid, 4 texels per cell, blurred so it reads as soft AO
function buildSurfaceTexture(map) {
  const R = 4, w = map.W * R, h = map.H * R;
  const occ = new Float32Array(w * h), fh = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = Math.floor(x / R), cy = Math.floor(y / R);
    const walk = map.walkable(cx, cy);
    occ[y * w + x] = walk ? 0 : 1;
    fh[y * w + x] = Math.round(Math.min(8, walk ? map.floorH(cx, cy) : 0) / 8 * 255);
  }
  const blur = (src, rad) => {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = rad * 2 + 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -rad; k <= rad; k++) s += src[y * w + Math.min(w - 1, Math.max(0, x + k))]; tmp[y * w + x] = s / n; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -rad; k <= rad; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x]; out[y * w + x] = s / n; }
    return out;
  };
  const b = blur(blur(occ, 2), 2);
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = Math.round(b[i] * 255); data[i * 4 + 1] = fh[i]; data[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export function buildMapScene(map, quality = 'medium') {
  const group = new THREE.Group();
  if (quality !== 'low') {
    MAP_SURFACE.tex.value?.dispose?.();
    MAP_SURFACE.tex.value = buildSurfaceTexture(map);
    // texture row y maps to world z: x = ox + u*W*cell, z = oz + v*H*cell
    MAP_SURFACE.bounds.value.set(map.ox, map.oz, map.W * map.cell, map.H * map.cell);
  }
  const B = { plaster: new GeoBatch(), sandstone: new GeoBatch(), tiles: new GeoBatch(), sand: new GeoBatch(), wood: new GeoBatch(), metal: new GeoBatch(), concrete: new GeoBatch(), roof: new GeoBatch() };
  const { W, H, cell, ox, oz } = map;
  const rng = mulberry32(hashStr(map.id) + 99);
  // floors
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = map.at(x, y);
    if (ch === '#') continue;
    const h = map.floorH(x, y);
    const x0 = ox + x * cell, z0 = oz + y * cell;
    const mat = ch === 'A' || ch === 'B' || ch === ',' ? 'tiles' : ch === 'C' || ch === 'u' ? 'concrete' : h > 0 ? 'sandstone' : 'sand';
    const tint = ch === 'T' ? [1, 0.96, 0.9] : [1, 1, 1];
    // floor top (with AO darkening near walls)
    const wallN = (dx, dy) => (map.walkable(x + dx, y + dy) ? 0 : 1);
    const aoC = (cx, cy) => { const k = 1 - 0.18 * (wallN(cx, 0) + wallN(0, cy) + wallN(cx, cy)); return [tint[0] * k, tint[1] * k, tint[2] * k]; };
    const s = mat === 'tiles' ? 3.5 : 6;
    B[mat].quad([x0, h, z0 + cell], [x0 + cell, h, z0 + cell], [x0 + cell, h, z0], [x0, h, z0], [0, 1, 0], [[x0 / s, (z0 + cell) / s], [(x0 + cell) / s, (z0 + cell) / s], [(x0 + cell) / s, z0 / s], [x0 / s, z0 / s]], [aoC(-1, 1), aoC(1, 1), aoC(1, -1), aoC(-1, -1)]);
    if (h > 0) { // raised floor sides
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nh = map.at(x + dx, y + dy) === '#' ? 99 : map.floorH(x + dx, y + dy);
        if (nh >= h) continue;
        const mn = [x0 + (dx === 1 ? cell : 0), nh, z0 + (dy === 1 ? cell : 0)], mx = [x0 + (dx === -1 ? 0 : cell), h, z0 + (dy === -1 ? 0 : cell)];
        if (dx) { mn[0] = mx[0] = x0 + (dx === 1 ? cell : 0); mn[2] = z0; mx[2] = z0 + cell; } else { mn[2] = mx[2] = z0 + (dy === 1 ? cell : 0); mn[0] = x0; mx[0] = x0 + cell; }
        const n = [dx, 0, dy];
        const a = [mn[0], nh, mn[2]], b = [mx[0], nh, mx[2]], c = [mx[0], h, mx[2]], d = [mn[0], h, mn[2]];
        const flip = dx === -1 || dy === 1;
        const col = [[0.7, 0.7, 0.7], [0.7, 0.7, 0.7], [0.95, 0.95, 0.95], [0.95, 0.95, 0.95]];
        const uv = [[0, 0], [cell / 2.5, 0], [cell / 2.5, (h - nh) / 2.5], [0, (h - nh) / 2.5]];
        if (flip) B.sandstone.quad(b, a, d, c, n, uv, col); else B.sandstone.quad(a, b, c, d, n, uv, col);
      }
    }
  }
  // walls, props
  for (const b of map.boxes) {
    if (b.kind === 'bound' || b.kind === 'floor' || b.kind === 'roof') continue;
    if (b.kind === 'wall') {
      const useStone = b.tint > 0.72;
      const tint = useStone ? [1, 0.95, 0.88] : PLASTER_TINTS[Math.floor(b.tint * PLASTER_TINTS.length) % PLASTER_TINTS.length];
      B[useStone ? 'sandstone' : 'plaster'].box(b.min, b.max, { tint, scale: useStone ? 3 : 3.2, aoH: 2.2 });
      // stone skirting + cornice for detail
      const sk = 0.08;
      B.sandstone.box([b.min[0] - sk, 0, b.min[2] - sk], [b.max[0] + sk, 0.55, b.max[2] + sk], { tint: [0.92, 0.86, 0.78], scale: 2.2, aoH: 0.6, skip: { py: false } });
      B.sandstone.box([b.min[0] - 0.12, b.max[1] - 0.25, b.min[2] - 0.12], [b.max[0] + 0.12, b.max[1], b.max[2] + 0.12], { tint: [1, 0.96, 0.9], scale: 2, ao: false, skip: { ny: false } });
      // windows on faces that look onto walkable space
      if (!useStone && b.max[1] > 6) addWindows(B, map, b, rng);
    } else if (b.kind === 'c' || b.kind === 'k') {
      const t = 0.85 + b.tint * 0.25;
      if (b.kind === 'k') {
        const mid = (b.min[1] + b.max[1]) / 2;
        B.wood.box(b.min, [b.max[0], mid, b.max[2]], { scale: b.max[0] - b.min[0], tint: [t, t, t], ao: false });
        const inset = 0.08;
        B.wood.box([b.min[0] + inset, mid, b.min[2] + inset], [b.max[0] - inset, b.max[1], b.max[2] - inset], { scale: b.max[0] - b.min[0] - inset * 2, tint: [t * 0.95, t * 0.95, t * 0.95], ao: false });
      } else B.wood.box(b.min, b.max, { scale: b.max[0] - b.min[0], tint: [t, t, t], ao: false });
    } else if (b.kind === 'h') {
      B.sandstone.box(b.min, b.max, { scale: 2, tint: [0.95, 0.9, 0.82], aoH: 1 });
      B.sandstone.box([b.min[0] - 0.06, b.max[1] - 0.12, b.min[2] - 0.06], [b.max[0] + 0.06, b.max[1], b.max[2] + 0.06], { scale: 2, tint: [1, 0.97, 0.9], ao: false });
    } else if (b.kind === 'x') {
      B.concrete.box(b.min, b.max, { scale: 2.5, aoH: 1.4 });
    }
  }
  // tunnel roofs
  for (const [x0, y0, x1, y1] of map.deco.roofs) {
    B.concrete.box([ox + x0 * cell, 3.3, oz + y0 * cell], [ox + (x1 + 1) * cell, 3.6, oz + (y1 + 1) * cell], { scale: 3, ao: false, skip: { ny: false } });
    for (let y = y0; y <= y1; y += 3) for (const x of [x0, x1]) {
      const px = ox + (x + (x === x0 ? 0.08 : 0.92)) * cell, pz = oz + (y + 0.5) * cell;
      if (map.walkable(x, y)) B.metal.box([px - 0.1, 0, pz - 0.1], [px + 0.1, 3.3, pz + 0.1], { scale: 1, ao: false });
    }
  }
  // arches (beams over passages)
  for (const [x0, y0, x1, y1] of map.deco.arches) {
    B.sandstone.box([ox + x0 * cell - 0.15, 2.9, oz + y0 * cell], [ox + (x1 + 1) * cell + 0.15, 4.4, oz + (y1 + 1) * cell], { scale: 2.2, tint: [1, 0.94, 0.86], ao: false, skip: { ny: false } });
  }
  const meshes = [];
  for (const [name, batch] of Object.entries(B)) {
    if (name.startsWith('__')) continue;
    const g = batch.geometry(); if (!g) continue;
    const m = new THREE.Mesh(g, mapMaterial(name, quality));
    m.receiveShadow = quality !== 'low'; m.castShadow = quality !== 'low' && name !== 'sand' && name !== 'tiles';
    m.matrixAutoUpdate = false; m.updateMatrix();
    group.add(m); meshes.push(m);
  }
  // barrels
  const barrelGeo = [], barrelM = new THREE.MeshStandardMaterial({ color: 0x8a2f22, roughness: 0.55, metalness: 0.4 });
  for (const b of map.boxes) if (b.kind === 'o') {
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    const g = new THREE.CylinderGeometry(0.42, 0.42, 1.05, 16); g.translate(cx, b.min[1] + 0.525, cz); barrelGeo.push(g);
    for (const yy of [0.25, 0.8]) { const r = new THREE.TorusGeometry(0.425, 0.025, 4, 16); r.rotateX(Math.PI / 2); r.translate(cx, b.min[1] + yy, cz); barrelGeo.push(r); }
  }
  if (barrelGeo.length) { const m = new THREE.Mesh(mergeGeometries(barrelGeo.map((g) => g.toNonIndexed())), barrelM); m.castShadow = m.receiveShadow = quality !== 'low'; group.add(m); }
  // window glass
  if (B.__glass) group.add(B.__glass);
  // palms
  group.add(buildPalms(map, quality));
  // site labels
  for (const l of map.deco.labels) {
    const tex = makeTextTexture(l.t, '#c0392b');
    const p = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    const [cx, cz] = map.center(l.x, l.y);
    // find the wall in the facing direction and stick the decal on it
    const dir = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[l.face === 's' ? 'n' : 's'];
    let yy = l.y; while (map.walkable(l.x, yy) && yy > 0 && yy < map.H - 1) yy += dir[1];
    const wz = oz + (dir[1] < 0 ? (yy + 1) * cell + 0.02 : yy * cell - 0.02);
    p.position.set(cx, 3.2, wz); p.rotation.y = dir[1] < 0 ? 0 : Math.PI;
    group.add(p);
  }
  return group;
}

function addWindows(B, map, b, rng) {
  const { cell } = map;
  const faces = [
    { n: [0, 0, -1], z: b.min[2] - 0.01, along: 'x', test: (x, z) => map.walkable(...map.cellOf(x, z - 0.5)) },
    { n: [0, 0, 1], z: b.max[2] + 0.01, along: 'x', test: (x, z) => map.walkable(...map.cellOf(x, z + 0.5)) },
    { n: [-1, 0, 0], x: b.min[0] - 0.01, along: 'z', test: (x, z) => map.walkable(...map.cellOf(x - 0.5, z)) },
    { n: [1, 0, 0], x: b.max[0] + 0.01, along: 'z', test: (x, z) => map.walkable(...map.cellOf(x + 0.5, z)) },
  ];
  if (!B.__winBatch) B.__winBatch = new GeoBatch();
  const W = B.__winBatch;
  for (const f of faces) {
    const len = f.along === 'x' ? b.max[0] - b.min[0] : b.max[2] - b.min[2];
    const n = Math.floor(len / 2.6);
    for (let i = 0; i < n; i++) {
      if (rng() < 0.35) continue;
      const t = (i + 0.5) / n;
      const a = f.along === 'x' ? b.min[0] + t * len : b.min[2] + t * len;
      const px = f.along === 'x' ? a : f.x, pz = f.along === 'x' ? f.z : a;
      if (!f.test(px, pz)) continue;
      const y0 = 3.2 + rng() * 0.4, y1 = y0 + 1.3, hw = 0.5;
      const col = rng() < 0.15 ? [1.3, 1.1, 0.7] : [0.35, 0.42, 0.5];
      const cols = [col, col, col, col];
      if (f.along === 'x') {
        const z = pz + f.n[2] * 0.0;
        const A = [px - hw, y0, z], Bq = [px + hw, y0, z], C = [px + hw, y1, z], D = [px - hw, y1, z];
        if (f.n[2] < 0) W.quad(Bq, A, D, C, f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], cols); else W.quad(A, Bq, C, D, f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], cols);
        B.sandstone.box([px - hw - 0.12, y0 - 0.15, z - 0.12 * Math.abs(f.n[2])], [px + hw + 0.12, y0, z + 0.12 * Math.abs(f.n[2])], { scale: 2, ao: false, tint: [1, .96, .9] });
      } else {
        const x = px;
        const A = [x, y0, pz + hw], Bq = [x, y0, pz - hw], C = [x, y1, pz - hw], D = [x, y1, pz + hw];
        if (f.n[0] > 0) W.quad(Bq, A, D, C, f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], cols); else W.quad(A, Bq, C, D, f.n, [[0, 0], [1, 0], [1, 1], [0, 1]], cols);
        B.sandstone.box([x - 0.12, y0 - 0.15, pz - hw - 0.12], [x + 0.12, y0, pz + hw + 0.12], { scale: 2, ao: false, tint: [1, .96, .9] });
      }
    }
  }
  if (!B.__glass) {
    B.__glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0.6, color: 0x7a8a9a });
  }
  B.__glass = new THREE.Mesh(W.geometry(), B.__glassMat);
}

function buildPalms(map, quality) {
  const g = new THREE.Group();
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x7a5c3a, roughness: 0.9 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0x4f7a2e, roughness: 0.8, side: THREE.DoubleSide });
  const tg = [], lg = [];
  const rng = mulberry32(5);
  for (const [x, y] of map.deco.palms) {
    const [cx, cz] = map.center(x, y);
    const h = 5 + rng() * 2.5, lean = (rng() - 0.5) * 0.5;
    let px = cx, pz = cz;
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.CylinderGeometry(0.16 - i * 0.012, 0.19 - i * 0.012, h / 6 + 0.05, 7);
      seg.translate(px, (i + 0.5) * h / 6, pz); tg.push(seg);
      px += lean * 0.12; pz += lean * 0.06;
    }
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 + rng() * 0.3;
      const leaf = new THREE.PlaneGeometry(0.55, 2.4, 1, 4);
      const pos = leaf.attributes.position;
      for (let i = 0; i < pos.count; i++) { const v = pos.getY(i) + 1.2; pos.setZ(i, -v * v * 0.18); pos.setX(i, pos.getX(i) * (1 - v / 2.6)); }
      leaf.translate(0, 1.2, 0); leaf.rotateX(-1.15); leaf.rotateY(a); leaf.translate(px, h, pz);
      lg.push(leaf);
    }
  }
  if (tg.length) {
    const t = new THREE.Mesh(mergeGeometries(tg.map((x) => x.toNonIndexed())), trunkM); t.castShadow = quality !== 'low'; g.add(t);
    const l = new THREE.Mesh(mergeGeometries(lg.map((x) => x.toNonIndexed())), leafM); l.castShadow = quality !== 'low'; g.add(l);
  }
  return g;
}

// sky dome: gradient, sun disc + glow, drifting procedural clouds; plus a ring of distant dunes and
// rooftops outside the playable area so the town doesn't float in an empty void
export function buildSky(def) {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(def.sky[0]) }, bottom: { value: new THREE.Color(def.sky[1]) }, sunDir: { value: new THREE.Vector3(...def.sun).normalize() }, time: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform float time; varying vec3 vP;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vP);
        float h = clamp(d.y * 1.3 + 0.08, 0.0, 1.0);
        vec3 c = mix(bottom, top, pow(h, 0.55));
        c = mix(c, bottom * 1.08, exp(-max(d.y, 0.0) * 14.0) * 0.6); // horizon haze
        float s = max(dot(d, sunDir), 0.0);
        c += vec3(1.0, 0.86, 0.62) * (pow(s, 900.0) * 30.0 + pow(s, 60.0) * 0.5 + pow(s, 6.0) * 0.18);
        if (d.y > 0.0) {
          vec2 uv = d.xz / (d.y + 0.12) * 0.9 + vec2(time * 0.004, time * 0.002);
          float cl = smoothstep(0.52, 0.85, fbm(uv * 1.3));
          float shade = fbm(uv * 1.3 + sunDir.xz * 0.06);
          vec3 cc = mix(vec3(1.0, 0.98, 0.95) * 1.25, vec3(0.78, 0.8, 0.86), smoothstep(0.45, 0.8, shade)) + vec3(1.0, 0.8, 0.55) * pow(s, 8.0) * 0.6;
          c = mix(c, cc, cl * smoothstep(0.0, 0.25, d.y) * 0.85);
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat); sky.frustumCulled = false; sky.renderOrder = -10;
  g.add(sky); g.userData.skyMat = mat;
  return g;
}

export function buildBackdrop(map, def) {
  const g = new THREE.Group();
  const R0 = Math.max(map.W, map.H) * map.cell * 0.5;
  const rng = mulberry32(hashStr(map.id) + 7);
  const sandM = new THREE.MeshStandardMaterial({ color: new THREE.Color(def.sky[1]).lerp(new THREE.Color(0xc9a46c), 0.7), roughness: 1 });
  // dunes: a wide ring of rolling hills
  const seg = 96, rings = 6, pos = [], idx = [];
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, r = R0 + 25 + j * 38;
    const hgt = j === 0 ? -1 : (Math.sin(a * 3 + j) * 0.5 + 0.5) * (6 + j * 5) + (Math.sin(a * 11 + j * 2.3) * 0.5 + 0.5) * 5 + rng() * 2;
    pos.push(Math.cos(a) * r, hgt, Math.sin(a) * r);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dg.setIndex(idx); dg.computeVertexNormals();
  const dunes = new THREE.Mesh(dg, sandM); g.add(dunes);
  // flat sand apron under the outer edge of the map
  const apron = new THREE.Mesh(new THREE.RingGeometry(R0 * 0.6, R0 + 40, 64, 1).rotateX(-Math.PI / 2), sandM); apron.position.y = -0.02; g.add(apron);
  // distant rooftops just past the walls
  const boxes = [];
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, r = R0 + 8 + rng() * 30;
    const w = 4 + rng() * 9, d = 4 + rng() * 9, h = 5 + rng() * 9;
    const b = new THREE.BoxGeometry(w, h, d); b.rotateY(a + rng() * 0.4); b.translate(Math.cos(a) * r, h / 2 - 0.5, Math.sin(a) * r);
    boxes.push(b.toNonIndexed());
  }
  const houseM = new THREE.MeshStandardMaterial({ color: 0xcdb48c, roughness: 0.95 });
  const town = new THREE.Mesh(mergeGeometries(boxes), houseM); g.add(town);
  g.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return g;
}
