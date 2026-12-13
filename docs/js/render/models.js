// Procedural low-cost models: guns, knives, characters, C4.
// Guns are drawn as side profiles (x = toward muzzle, y = up), extruded with bevels,
// then merged per material so each gun is only a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/addons/BufferGeometryUtils.js';
import { skinTextures } from './textures.js';
import { ITEMS } from '../data/items.js';
import { makeNoise } from '../util.js';

// ---------------------------------------------------------------- materials
let woodTex = null;
function woodTexture() {
  if (woodTex) return woodTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d'); const N = makeNoise(11);
  const img = x.createImageData(256, 64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 256; i++) {
    const g = N.fbm(i / 256 * 3, j / 64 * 12, 4); const s = Math.sin((j / 64 * 30 + g * 10)) * 0.5 + 0.5;
    const k = 0.55 + s * 0.25 + g * 0.3, p = (j * 256 + i) * 4;
    img.data[p] = 150 * k; img.data[p + 1] = 78 * k; img.data[p + 2] = 36 * k; img.data[p + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  woodTex = new THREE.CanvasTexture(c); woodTex.colorSpace = THREE.SRGBColorSpace;
  return woodTex;
}
const M = {};
export function mats() {
  if (M.ready) return M;
  M.gunmetal = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.75, roughness: 0.42 });
  M.darkmetal = new THREE.MeshStandardMaterial({ color: 0x17181b, metalness: 0.6, roughness: 0.5 });
  M.steel = new THREE.MeshStandardMaterial({ color: 0xb9bec6, metalness: 1, roughness: 0.25 });
  M.polymer = new THREE.MeshStandardMaterial({ color: 0x1e1f22, metalness: 0.1, roughness: 0.72 });
  M.olive = new THREE.MeshStandardMaterial({ color: 0x5a6340, metalness: 0.15, roughness: 0.65 });
  M.tan = new THREE.MeshStandardMaterial({ color: 0x9c8a66, metalness: 0.1, roughness: 0.7 });
  M.wood = new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTexture(), metalness: 0.05, roughness: 0.55 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x1b3a6b, metalness: 1, roughness: 0.05, emissive: 0x0a1a33 });
  M.rubber = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0, roughness: 0.9 });
  M.ready = true;
  return M;
}

// ---------------------------------------------------------------- part builder
class Parts {
  constructor() { this.tags = {}; }
  add(tag, g) { g = g.index ? g.toNonIndexed() : g; if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); (this.tags[tag] ||= []).push(g); return g; }
  shape(pts, holes = []) {
    const s = new THREE.Shape();
    draw(s, pts);
    for (const h of holes) { const p = new THREE.Path(); draw(p, h); s.holes.push(p); }
    return s;
  }
  ext(tag, pts, depth, { bevel = 0.003, z = 0, holes = [], segs = 2, curve = 8 } = {}) {
    const g = new THREE.ExtrudeGeometry(this.shape(pts, holes), {
      depth: Math.max(0.0005, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: segs, curveSegments: curve,
    });
    g.translate(0, 0, -depth / 2 + bevel + z);
    return this.add(tag, g);
  }
  cyl(tag, x0, x1, r0, r1, y = 0, z = 0, seg = 14) {
    const g = new THREE.CylinderGeometry(r1, r0, Math.abs(x1 - x0), seg, 1, false);
    g.rotateZ(-Math.PI / 2); g.translate((x0 + x1) / 2, y, z);
    return this.add(tag, g);
  }
  vcyl(tag, x, y0, y1, r, z = 0, seg = 12) {
    const g = new THREE.CylinderGeometry(r, r, Math.abs(y1 - y0), seg); g.translate(x, (y0 + y1) / 2, z);
    return this.add(tag, g);
  }
  zcyl(tag, x, y, z0, z1, r, seg = 12) {
    const g = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), seg); g.rotateX(Math.PI / 2); g.translate(x, y, (z0 + z1) / 2);
    return this.add(tag, g);
  }
  box(tag, x0, y0, x1, y1, depth, z = 0, bevel = 0.0015) {
    return this.ext(tag, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], depth, { bevel, z, segs: 1 });
  }
  tube(tag, pts, r, z = 0, closed = false) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], z)), closed);
    return this.add(tag, new THREE.TubeGeometry(curve, 24, r, 6, closed));
  }
  sphere(tag, x, y, z, r, sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, 12, 8); g.scale(sx, sy, sz); g.translate(x, y, z);
    return this.add(tag, g);
  }
  torus(tag, x, y, z, R, r) {
    const g = new THREE.TorusGeometry(R, r, 8, 24); g.translate(x, y, z);
    return this.add(tag, g);
  }
}
function draw(s, pts) {
  // pts: [x,y] = line, ['q', cx, cy, x, y] = quadratic curve
  pts.forEach((p, i) => {
    if (p[0] === 'q') s.quadraticCurveTo(p[1], p[2], p[3], p[4]);
    else if (i === 0) s.moveTo(p[0], p[1]);
    else s.lineTo(p[0], p[1]);
  });
}
function projectUV(geoms, box) {
  const w = box.max.x - box.min.x, h = box.max.y - box.min.y;
  for (const g of geoms) {
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - box.min.x) / w, (p.getY(i) - box.min.y) / h);
    uv.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- gun profiles
// Each returns anchor points in profile space. grip = right hand, support = left hand.
const GUNS = {
  ak47(P) {
    P.ext('body', [[-0.17, 0.03], [0.05, 0.03], [0.08, 0.036], [0.165, 0.036], [0.172, 0.026], [0.172, -0.03], [0.06, -0.036], [-0.17, -0.036]], 0.046);
    P.cyl('body', -0.15, 0.06, 0.02, 0.02, 0.03, 0, 16); // dust cover
    P.ext('furn', [[-0.17, 0.03], [-0.4, 0.002], [-0.408, -0.004], [-0.414, -0.112], [-0.4, -0.12], [-0.3, -0.092], [-0.17, -0.04]], 0.04, { bevel: 0.006 });
    P.ext('furn', [[-0.076, -0.034], [-0.034, -0.034], [-0.058, -0.136], [-0.066, -0.144], [-0.098, -0.142], [-0.101, -0.13]], 0.032, { bevel: 0.005 });
    P.tube('metal', [[-0.03, -0.036], [-0.026, -0.062], [0.012, -0.066], [0.032, -0.052], [0.035, -0.036]], 0.0035);
    P.ext('metal', [[-0.004, -0.036], [0.002, -0.036], [-0.002, -0.058], [-0.01, -0.056]], 0.006, { bevel: 0.001 });
    P.ext('mag', [[0.02, -0.034], [0.068, -0.034], ['q', 0.082, -0.13, 0.142, -0.21], [0.098, -0.234], ['q', 0.036, -0.15, 0.02, -0.034]], 0.03, { bevel: 0.004 });
    P.ext('furn', [[0.172, 0.012], [0.39, 0.012], [0.398, 0.0], [0.392, -0.027], [0.3, -0.031], [0.172, -0.03]], 0.044, { bevel: 0.006 });
    P.ext('furn', [[0.172, 0.019], [0.355, 0.019], [0.37, 0.036], [0.36, 0.047], [0.172, 0.046]], 0.034, { bevel: 0.005 });
    P.cyl('metal', 0.17, 0.585, 0.0105, 0.0105, 0.0);
    P.cyl('metal', 0.355, 0.475, 0.0085, 0.0085, 0.033);
    P.box('metal', 0.445, -0.012, 0.48, 0.042, 0.026);
    P.ext('metal', [[0.505, -0.012], [0.535, -0.012], [0.535, 0.03], [0.528, 0.072], [0.516, 0.072], [0.51, 0.03]], 0.022, { bevel: 0.002 });
    P.cyl('metal', 0.56, 0.61, 0.0135, 0.0135, 0.0);
    P.box('metal', 0.165, 0.035, 0.21, 0.052, 0.02);
    P.zcyl('bolt', 0.12, 0.024, 0.02, 0.045, 0.006);
    P.sphere('bolt', 0.12, 0.024, 0.047, 0.008, 1, 1, 0.6);
    return { grip: [-0.072, -0.07], support: [0.27, -0.015], muzzle: [0.61, 0.0], top: 0.07, bolt: [0.12, 0.024, 0.05], boltTravel: 0.07 };
  },
  m4a1(P) {
    P.ext('body', [[-0.13, 0.022], [0.15, 0.022], [0.155, 0.012], [0.155, -0.012], [-0.13, -0.012]], 0.04);
    P.ext('body', [[-0.1, -0.012], [0.105, -0.012], [0.1, -0.05], [0.04, -0.05], [0.032, -0.04], [-0.06, -0.04], [-0.1, -0.028]], 0.038);
    P.box('metal', -0.125, 0.022, 0.15, 0.031, 0.026);
    for (let i = 0; i < 13; i++) P.box('metal', -0.118 + i * 0.021, 0.031, -0.108 + i * 0.021, 0.037, 0.026, 0, 0.0008);
    P.ext('metal', [[-0.118, 0.037], [-0.08, 0.037], [-0.086, 0.066], [-0.108, 0.066]], 0.022, { bevel: 0.002 });
    P.cyl('metal', -0.29, -0.13, 0.016, 0.016, 0.004);
    P.box('bolt', -0.142, 0.012, -0.128, 0.022, 0.012); P.box('bolt', -0.15, 0.012, -0.142, 0.022, 0.044);
    P.ext('furn', [[-0.215, 0.03], [-0.36, 0.03], [-0.372, 0.018], [-0.376, -0.092], [-0.36, -0.098], [-0.3, -0.045], [-0.215, -0.012]], 0.042, { bevel: 0.006 });
    P.ext('furn', [[-0.062, -0.034], [-0.024, -0.034], [-0.05, -0.132], [-0.088, -0.132], [-0.092, -0.12]], 0.03, { bevel: 0.005 });
    P.tube('metal', [[-0.018, -0.04], [-0.014, -0.064], [0.02, -0.066], [0.034, -0.05]], 0.0035);
    P.ext('mag', [[0.04, -0.044], [0.092, -0.044], ['q', 0.096, -0.12, 0.112, -0.18], [0.068, -0.19], ['q', 0.052, -0.12, 0.04, -0.044]], 0.026, { bevel: 0.004 });
    P.cyl('furn', 0.155, 0.37, 0.028, 0.028, 0.004, 0, 10);
    for (let i = 0; i < 6; i++) P.cyl('metal', 0.18 + i * 0.033, 0.186 + i * 0.033, 0.0295, 0.0295, 0.004, 0, 10);
    P.cyl('metal', 0.37, 0.5, 0.0095, 0.0095, 0.004);
    P.ext('metal', [[0.385, 0.0], [0.42, 0.0], [0.408, 0.066], [0.397, 0.066]], 0.02, { bevel: 0.002 });
    P.cyl('metal', 0.48, 0.525, 0.012, 0.012, 0.004);
    return { grip: [-0.058, -0.07], support: [0.27, -0.02], muzzle: [0.525, 0.004], top: 0.066, bolt: [-0.146, 0.017, 0.024], boltTravel: 0.05 };
  },
  famas(P) {
    P.ext('body', [[-0.33, 0.032], [0.2, 0.032], [0.262, 0.004], [0.262, -0.038], [0.1, -0.046], [-0.05, -0.052], [-0.3, -0.062], [-0.335, -0.05]], 0.05, { bevel: 0.007 });
    P.ext('body', [[-0.19, 0.03], [-0.165, 0.098], [0.175, 0.098], [0.215, 0.03]], 0.026, { bevel: 0.004, holes: [[[-0.145, 0.042], [0.15, 0.042], [0.14, 0.078], [-0.135, 0.078]]] });
    P.ext('furn', [[0.03, -0.046], [0.076, -0.046], [0.062, -0.142], [0.026, -0.142], [0.02, -0.13]], 0.032, { bevel: 0.005 });
    P.tube('body', [[0.08, -0.046], [0.11, -0.1], [0.08, -0.15], [0.03, -0.15]], 0.005);
    P.ext('mag', [[-0.122, -0.055], [-0.072, -0.055], [-0.066, -0.168], [-0.112, -0.172]], 0.026, { bevel: 0.004 });
    P.cyl('metal', 0.262, 0.42, 0.0105, 0.0105, -0.01);
    P.cyl('metal', 0.4, 0.44, 0.014, 0.014, -0.01);
    P.box('rubber', -0.345, -0.055, -0.33, 0.03, 0.052);
    P.zcyl('bolt', 0.12, 0.05, -0.005, 0.02, 0.006); P.sphere('bolt', 0.12, 0.05, 0.022, 0.008, 1, 1, 0.6);
    return { grip: [0.05, -0.08], support: [0.215, -0.03], muzzle: [0.44, -0.01], top: 0.1, bolt: [0.12, 0.05, 0.026], boltTravel: 0.06 };
  },
  mp9(P) {
    P.ext('body', [[-0.1, 0.034], [0.15, 0.034], [0.162, 0.02], [0.162, -0.02], [0.06, -0.026], [-0.1, -0.026]], 0.042, { bevel: 0.005 });
    P.ext('body', [[-0.04, -0.026], [0.006, -0.026], [-0.006, -0.1], [-0.046, -0.1]], 0.034, { bevel: 0.005 });
    P.ext('mag', [[-0.039, -0.098], [-0.005, -0.098], [-0.012, -0.205], [-0.048, -0.205]], 0.026, { bevel: 0.003 });
    P.ext('furn', [[0.088, -0.024], [0.116, -0.024], [0.112, -0.088], [0.092, -0.09], [0.088, -0.07]], 0.03, { bevel: 0.005 });
    P.tube('metal', [[0.008, -0.026], [0.014, -0.05], [0.05, -0.052], [0.062, -0.026]], 0.0035);
    P.box('metal', -0.08, 0.034, 0.14, 0.042, 0.024);
    P.ext('furn', [[-0.125, 0.03], [-0.1, 0.03], [-0.1, -0.022], [-0.125, -0.022]], 0.036, { bevel: 0.004 });
    P.tube('metal', [[-0.125, 0.02], [-0.2, 0.02], [-0.215, -0.04], [-0.125, -0.02]], 0.004, 0.024);
    P.cyl('metal', 0.162, 0.215, 0.009, 0.009, 0.0);
    P.box('bolt', -0.11, 0.03, -0.098, 0.046, 0.05);
    return { grip: [-0.022, -0.06], support: [0.1, -0.055], muzzle: [0.215, 0.0], top: 0.042, bolt: [-0.104, 0.04, 0.026], boltTravel: 0.04 };
  },
  glock(P) {
    P.ext('slide', [[-0.09, 0.031], [0.093, 0.031], [0.1, 0.023], [0.1, 0.003], [-0.09, 0.003]], 0.024, { bevel: 0.003 });
    for (let i = 0; i < 6; i++) P.box('slidem', -0.083 + i * 0.006, 0.006, -0.081 + i * 0.006, 0.028, 0.0255, 0, 0.0003);
    P.ext('furn', [[-0.082, 0.003], [0.095, 0.003], [0.095, -0.01], [0.022, -0.012], [-0.018, -0.012], [-0.042, -0.106], [-0.082, -0.106], [-0.088, -0.096], [-0.072, -0.022], [-0.088, -0.004]], 0.026, { bevel: 0.004 });
    P.tube('furn', [[0.022, -0.012], [0.026, -0.034], [0.0, -0.036], [-0.016, -0.028]], 0.003);
    P.ext('mag', [[-0.078, -0.03], [-0.046, -0.03], [-0.04, -0.112], [-0.085, -0.112]], 0.022, { bevel: 0.002 });
    P.box('slidem', 0.082, 0.031, 0.09, 0.037, 0.006);
    P.box('slidem', -0.086, 0.031, -0.076, 0.037, 0.016);
    P.cyl('rubber', 0.099, 0.102, 0.006, 0.006, 0.016);
    return { grip: [-0.06, -0.05], support: [-0.055, -0.07], muzzle: [0.102, 0.016], top: 0.037, pistol: true, slideRear: [-0.075, 0.02] };
  },
  usp(P) {
    P.ext('slide', [[-0.095, 0.031], [0.098, 0.031], [0.104, 0.023], [0.104, 0.003], [-0.095, 0.003]], 0.026, { bevel: 0.003 });
    for (let i = 0; i < 6; i++) P.box('slidem', -0.088 + i * 0.006, 0.007, -0.086 + i * 0.006, 0.027, 0.0275, 0, 0.0003);
    P.ext('furn', [[-0.085, 0.003], [0.1, 0.003], [0.1, -0.011], [0.024, -0.013], [-0.016, -0.013], [-0.042, -0.108], [-0.084, -0.108], [-0.09, -0.098], [-0.074, -0.022], [-0.09, -0.004]], 0.028, { bevel: 0.004 });
    P.tube('furn', [[0.024, -0.013], [0.028, -0.036], [0.0, -0.038], [-0.016, -0.03]], 0.003);
    P.ext('mag', [[-0.08, -0.03], [-0.048, -0.03], [-0.042, -0.114], [-0.087, -0.114]], 0.022, { bevel: 0.002 });
    P.cyl('body', 0.104, 0.27, 0.0165, 0.0165, 0.016, 0, 16);
    P.cyl('metal', 0.104, 0.115, 0.012, 0.0165, 0.016, 0, 16);
    P.box('slidem', -0.09, 0.031, -0.078, 0.038, 0.018);
    P.ext('metal', [[-0.1, 0.02], [-0.094, 0.02], [-0.1, 0.034], [-0.106, 0.03]], 0.008, { bevel: 0.001 });
    return { grip: [-0.06, -0.05], support: [-0.055, -0.07], muzzle: [0.27, 0.016], top: 0.038, pistol: true, slideRear: [-0.08, 0.02] };
  },
  deagle(P) {
    P.ext('slide', [[-0.1, 0.036], [0.165, 0.036], [0.172, 0.028], [0.172, 0.0], [-0.1, 0.0]], 0.03, { bevel: 0.003 });
    P.ext('slide', [[0.0, 0.036], [0.165, 0.036], [0.165, 0.046], [0.0, 0.046]], 0.012, { bevel: 0.002 });
    for (let i = 0; i < 7; i++) P.box('slidem', -0.092 + i * 0.007, 0.004, -0.089 + i * 0.007, 0.032, 0.031, 0, 0.0004);
    P.ext('body', [[-0.09, 0.0], [0.11, 0.0], [0.11, -0.014], [0.03, -0.016], [-0.02, -0.016], [-0.09, -0.01]], 0.03, { bevel: 0.003 });
    P.ext('furn', [[-0.085, -0.01], [-0.022, -0.014], [-0.048, -0.118], [-0.096, -0.118], [-0.102, -0.104]], 0.032, { bevel: 0.006 });
    P.tube('body', [[0.03, -0.016], [0.034, -0.042], [0.0, -0.044], [-0.018, -0.032]], 0.0035);
    P.ext('mag', [[-0.086, -0.03], [-0.05, -0.03], [-0.046, -0.124], [-0.094, -0.124]], 0.024, { bevel: 0.002 });
    P.ext('metal', [[-0.106, 0.024], [-0.098, 0.024], [-0.104, 0.04], [-0.112, 0.036]], 0.01, { bevel: 0.001 });
    P.cyl('rubber', 0.171, 0.174, 0.008, 0.008, 0.02);
    return { grip: [-0.064, -0.055], support: [-0.06, -0.075], muzzle: [0.174, 0.02], top: 0.046, pistol: true, slideRear: [-0.085, 0.022] };
  },
  awm(P) {
    P.ext('body', [[-0.25, 0.032], [0.25, 0.032], [0.262, 0.016], [0.262, -0.034], [0.06, -0.04], [0.0, -0.05], [-0.25, -0.042]], 0.046, { bevel: 0.006 });
    P.ext('furn', [[-0.25, 0.036], [-0.5, 0.03], [-0.512, 0.018], [-0.518, -0.122], [-0.5, -0.132], [-0.38, -0.104], [-0.25, -0.042]], 0.042, { bevel: 0.007, holes: [[[-0.34, 0.0], [-0.28, 0.004], [-0.276, -0.046], [-0.33, -0.07]]] });
    P.ext('furn', [[-0.2, -0.04], [-0.156, -0.04], [-0.176, -0.142], [-0.214, -0.142], [-0.22, -0.126]], 0.032, { bevel: 0.006 });
    P.tube('metal', [[-0.148, -0.042], [-0.144, -0.068], [-0.11, -0.07], [-0.096, -0.046]], 0.0035);
    P.ext('mag', [[-0.065, -0.044], [0.0, -0.046], [0.0, -0.09], [-0.065, -0.09]], 0.032, { bevel: 0.003 });
    P.cyl('metal', 0.262, 0.64, 0.0125, 0.0095, 0.004);
    P.cyl('metal', 0.62, 0.68, 0.017, 0.017, 0.004, 0, 8);
    P.cyl('metal', -0.13, 0.17, 0.016, 0.016, 0.092, 0, 18);
    P.cyl('metal', 0.17, 0.23, 0.016, 0.028, 0.092, 0, 18);
    P.cyl('metal', 0.23, 0.29, 0.028, 0.028, 0.092, 0, 18);
    P.cyl('metal', -0.215, -0.13, 0.024, 0.016, 0.092, 0, 18);
    P.vcyl('metal', 0.02, 0.1, 0.13, 0.012);
    P.zcyl('metal', 0.02, 0.092, 0.01, 0.034, 0.011);
    P.box('metal', -0.07, 0.03, -0.045, 0.08, 0.03);
    P.box('metal', 0.1, 0.03, 0.125, 0.08, 0.03);
    P.add('glass', new THREE.CircleGeometry(0.026, 18).rotateY(Math.PI / 2).translate(0.2905, 0.092, 0));
    P.add('glass', new THREE.CircleGeometry(0.022, 18).rotateY(-Math.PI / 2).translate(-0.2155, 0.092, 0));
    P.zcyl('bolt', -0.12, 0.02, 0.02, 0.07, 0.005);
    P.sphere('bolt', -0.12, 0.02, 0.075, 0.011);
    return { grip: [-0.19, -0.075], support: [0.18, -0.03], muzzle: [0.68, 0.004], top: 0.12, scope: true, bolt: [-0.12, 0.02, 0.075], boltTravel: 0.09, boltAction: true };
  },
};

const FACTORY = { ak47: { body: 'gunmetal', furn: 'wood', mag: 'darkmetal' }, m4a1: { body: 'darkmetal', furn: 'polymer', mag: 'gunmetal' }, famas: { body: 'polymer', furn: 'polymer', mag: 'gunmetal' }, mp9: { body: 'polymer', furn: 'polymer', mag: 'darkmetal' }, glock: { body: 'darkmetal', furn: 'polymer', mag: 'polymer' }, usp: { body: 'darkmetal', furn: 'polymer', mag: 'polymer' }, deagle: { body: 'steel', furn: 'rubber', mag: 'steel' }, awm: { body: 'olive', furn: 'olive', mag: 'darkmetal' } };

function skinMaterial(item, float, seed) {
  const tx = skinTextures(item, float, seed);
  if (!tx) return null;
  return new THREE.MeshStandardMaterial({ map: tx.map, roughnessMap: tx.orm, metalnessMap: tx.orm, roughness: 1, metalness: 1, envMapIntensity: tx.finish.type === 'gem' ? 1.6 : 1 });
}

const gunGeoCache = {};
function gunGeometry(id) {
  if (gunGeoCache[id]) return gunGeoCache[id];
  const P = new Parts();
  const anchors = GUNS[id](P);
  const all = Object.values(P.tags).flat();
  const box = new THREE.Box3();
  for (const g of all) { g.computeBoundingBox(); box.union(g.boundingBox); }
  projectUV(all, box);
  const merged = {};
  for (const [tag, list] of Object.entries(P.tags)) {
    const g = mergeGeometries(list, false);
    // put grip at the origin
    g.translate(-anchors.grip[0], -anchors.grip[1], 0);
    g.computeVertexNormals();
    merged[tag] = g;
  }
  const off = (p) => [p[0] - anchors.grip[0], p[1] - anchors.grip[1]];
  const res = { merged, anchors: { ...anchors, grip: [0, 0], support: off(anchors.support), muzzle: off(anchors.muzzle), top: anchors.top - anchors.grip[1],
    bolt: anchors.bolt ? [...off(anchors.bolt), anchors.bolt[2]] : null, slideRear: anchors.slideRear ? off(anchors.slideRear) : null } };
  gunGeoCache[id] = res;
  return res;
}

// Build a weapon (gun or knife) group pointing toward -Z, grip at origin.
// skin: { def, float, seed } or null for factory.
export function buildWeapon(weaponId, skin = null, opts = {}) {
  mats();
  if (weaponId === 'knife') return buildKnife(skin?.def ? ITEMS[skin.def] : ITEMS.knife_default, skin, opts);
  if (['he', 'flash', 'smoke'].includes(weaponId)) return buildGrenade(weaponId);
  if (weaponId === 'c4') { const g = buildBomb(); g.scale.setScalar(0.8); const w = new THREE.Group(); g.rotation.y = Math.PI / 2; w.add(g); w.userData = { anchors: { support: [0.05, -0.02], muzzle: [0.1, 0] }, parts: {} }; return w; }
  const geo = gunGeometry(weaponId);
  const item = skin?.def ? ITEMS[skin.def] : null;
  const sm = item && !item.isDefault ? skinMaterial(item, skin.float, skin.seed) : null;
  const fac = FACTORY[weaponId];
  const inner = new THREE.Group();
  const parts = {};
  for (const [tag, g] of Object.entries(geo.merged)) {
    let m;
    if (tag === 'metal' || tag === 'bolt' || tag === 'slidem') m = M.gunmetal;
    else if (tag === 'glass') m = M.glass;
    else if (tag === 'rubber') m = M.rubber;
    else m = sm || M[fac[tag === 'slide' ? 'body' : tag]] || M.gunmetal;
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = !!opts.shadows;
    inner.add(mesh);
    parts[tag] = mesh;
  }
  inner.rotation.y = Math.PI / 2; // +X (muzzle) -> -Z
  const root = new THREE.Group();
  root.add(inner);
  root.userData = { anchors: geo.anchors, parts, inner, weaponId };
  return root;
}

// ---------------------------------------------------------------- knives
const knifeGeoCache = {};
const KNIFE_SHAPES = {
  tactical(P) {
    P.ext('handle', [[-0.11, 0.011], [-0.005, 0.012], [-0.005, -0.012], [-0.11, -0.012], ['q', -0.118, 0, -0.11, 0.011]], 0.022, { bevel: 0.005 });
    for (let i = 0; i < 5; i++) P.box('handle2', -0.1 + i * 0.019, -0.0125, -0.094 + i * 0.019, 0.0125, 0.0235, 0, 0.001);
    P.box('guard', -0.006, -0.02, 0.004, 0.019, 0.016);
    P.ext('blade', [[0.004, 0.012], [0.13, 0.012], [0.19, -0.001], ['q', 0.16, -0.016, 0.12, -0.016], [0.004, -0.013]], 0.0045, { bevel: 0.0016 });
    return { grip: [-0.055, 0], tip: [0.19, 0] };
  },
  karambit(P) {
    P.ext('handle', [[-0.105, 0.0], ['q', -0.06, 0.026, 0.004, 0.014], [0.004, -0.013], ['q', -0.05, -0.008, -0.098, -0.022]], 0.02, { bevel: 0.005 });
    P.torus('guard', -0.122, -0.014, 0, 0.019, 0.0058);
    P.ext('blade', [[0.0, 0.014], ['q', 0.085, 0.032, 0.108, -0.048], ['q', 0.064, -0.002, 0.0, -0.012]], 0.0045, { bevel: 0.0016, curve: 16 });
    P.box('guard', -0.004, -0.016, 0.005, 0.017, 0.022);
    return { grip: [-0.055, 0], tip: [0.108, -0.048], ring: [-0.122, -0.014] };
  },
  bayonet(P) {
    const grooves = [[-0.125, 0.013], [-0.006, 0.014], [-0.006, -0.014]];
    for (let i = 0; i < 4; i++) { const x = -0.02 - i * 0.026; grooves.push([x, -0.014], ['q', x - 0.007, -0.02, x - 0.013, -0.014]); }
    grooves.push([-0.125, -0.014]);
    P.ext('handle', grooves, 0.024, { bevel: 0.005 });
    P.box('guard', -0.14, -0.017, -0.124, 0.017, 0.026);
    P.box('guard', -0.008, -0.026, 0.004, 0.024, 0.02);
    const blade = [[0.004, 0.015]];
    for (let i = 0; i < 8; i++) { const x = 0.05 + i * 0.008; blade.push([x, 0.015], [x + 0.004, 0.021]); }
    blade.push([0.14, 0.016], [0.205, -0.001], ['q', 0.17, -0.022, 0.12, -0.02], [0.004, -0.016]);
    P.ext('blade', blade, 0.005, { bevel: 0.0016 });
    return { grip: [-0.06, 0], tip: [0.205, 0] };
  },
  butterfly(P) {
    P.ext('blade', [[0.0, 0.011], [0.105, 0.011], [0.15, -0.0005], [0.108, -0.011], [0.0, -0.011], [-0.012, 0]], 0.004, { bevel: 0.0014 });
    const handle = (tag, z) => {
      P.ext(tag, [[-0.135, 0.01], [-0.002, 0.01], [-0.002, -0.01], [-0.135, -0.01], ['q', -0.142, 0, -0.135, 0.01]], 0.008, { bevel: 0.002, z, holes: [[[-0.12, 0.004], [-0.09, 0.004], [-0.09, -0.004], [-0.12, -0.004]], [[-0.075, 0.004], [-0.045, 0.004], [-0.045, -0.004], [-0.075, -0.004]]] });
      P.zcyl('pin', -0.004, 0, z - 0.006, z + 0.006, 0.0035);
    };
    handle('handleA', 0.0075);
    handle('handleB', -0.0075);
    return { grip: [-0.07, 0], tip: [0.15, 0] };
  },
};
function knifeGeometry(kind) {
  if (knifeGeoCache[kind]) return knifeGeoCache[kind];
  const P = new Parts();
  const anchors = KNIFE_SHAPES[kind](P);
  const bladeBox = new THREE.Box3();
  for (const g of P.tags.blade) { g.computeBoundingBox(); bladeBox.union(g.boundingBox); }
  const all = Object.values(P.tags).flat();
  const fullBox = new THREE.Box3(); for (const g of all) { g.computeBoundingBox(); fullBox.union(g.boundingBox); }
  projectUV(P.tags.blade, bladeBox);
  for (const [t, l] of Object.entries(P.tags)) if (t !== 'blade') projectUV(l, fullBox);
  const merged = {};
  for (const [tag, list] of Object.entries(P.tags)) {
    const g = mergeGeometries(list, false);
    g.computeVertexNormals();
    merged[tag] = g;
  }
  return (knifeGeoCache[kind] = { merged, anchors });
}

const KNIFE_MAT = {};
function knifeMats() {
  if (KNIFE_MAT.ready) return KNIFE_MAT;
  KNIFE_MAT.handle = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.75, metalness: 0.1 });
  KNIFE_MAT.handle2 = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.6, metalness: 0.3 });
  KNIFE_MAT.guard = new THREE.MeshStandardMaterial({ color: 0x3a3d43, roughness: 0.35, metalness: 0.9 });
  KNIFE_MAT.pin = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.25, metalness: 1 });
  KNIFE_MAT.butterflyHandle = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.3, metalness: 1 });
  KNIFE_MAT.ready = true;
  return KNIFE_MAT;
}

export function buildKnife(item, skin, opts = {}) {
  mats(); knifeMats();
  const kind = item.knife || 'tactical';
  const geo = knifeGeometry(kind);
  const bladeMat = skinMaterial(item, skin?.float ?? 0.02, skin?.seed ?? 1) || M.steel;
  const inner = new THREE.Group();
  const parts = {};
  const mk = (tag, mat) => { const m = new THREE.Mesh(geo.merged[tag], mat); m.castShadow = !!opts.shadows; parts[tag] = m; return m; };
  if (kind === 'butterfly') {
    // blade pivots with handles: handles are separate groups so the inspect can flip them.
    const bladeG = new THREE.Group(); bladeG.add(mk('blade', bladeMat));
    const hA = new THREE.Group(), hB = new THREE.Group();
    const hm = item.finish?.type === 'gem' || item.finish?.type === 'fade' ? KNIFE_MAT.butterflyHandle : KNIFE_MAT.handle2;
    hA.add(mk('handleA', hm)); hB.add(mk('handleB', hm));
    const pin = mk('pin', KNIFE_MAT.pin);
    inner.add(bladeG, hA, hB, pin);
    parts.handleAGroup = hA; parts.handleBGroup = hB; parts.bladeGroup = bladeG;
  } else {
    for (const tag of Object.keys(geo.merged)) inner.add(mk(tag, tag === 'blade' ? bladeMat : KNIFE_MAT[tag] || KNIFE_MAT.handle));
  }
  // move grip to origin
  const pivot = new THREE.Group();
  inner.position.set(-geo.anchors.grip[0], -geo.anchors.grip[1], 0);
  pivot.add(inner);
  pivot.rotation.y = Math.PI / 2;
  const root = new THREE.Group();
  root.add(pivot);
  root.userData = { anchors: { grip: [0, 0], support: [0, -0.05], muzzle: [geo.anchors.tip[0] - geo.anchors.grip[0], 0], ring: geo.anchors.ring && [geo.anchors.ring[0] - geo.anchors.grip[0], geo.anchors.ring[1]] }, parts, inner: pivot, knifeKind: kind, isKnife: true };
  return root;
}

// ---------------------------------------------------------------- grenades / bomb
function buildGrenade(id) {
  mats();
  const g = new THREE.Group();
  const col = id === 'he' ? 0x4a5a2e : id === 'flash' ? 0x6b7078 : 0x5f6b77;
  const bodyM = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.3 });
  const body = id === 'he' ? new THREE.SphereGeometry(0.034, 16, 12) : new THREE.CylinderGeometry(0.026, 0.026, 0.1, 16);
  const b = new THREE.Mesh(body, bodyM); g.add(b);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.025, 10), M.gunmetal); top.position.y = id === 'he' ? 0.04 : 0.06; g.add(top);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.07, 0.012), M.steel); lever.position.set(0.02, id === 'he' ? 0.02 : 0.03, 0); lever.rotation.z = -0.25; g.add(lever);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.002, 6, 16), M.steel); ring.position.set(-0.015, id === 'he' ? 0.05 : 0.07, 0); g.add(ring);
  if (id !== 'he') { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0265, 0.0265, 0.012, 16), new THREE.MeshStandardMaterial({ color: id === 'flash' ? 0xe8e8e8 : 0x8fa8c0, roughness: 0.5 })); band.position.y = 0.02; g.add(band); }
  const root = new THREE.Group(); root.add(g);
  root.userData = { anchors: { grip: [0, 0], support: [0, -0.05], muzzle: [0.05, 0] }, parts: {}, inner: g, grenade: id };
  return root;
}

export function buildBomb() {
  mats();
  const g = new THREE.Group();
  const tanM = new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 0.85 });
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.06), tanM); b.position.set(0, 0.0225, -0.062 + i * 0.062); g.add(b); }
  const tape = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
  for (const x of [-0.09, 0.09]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.195), tape); t.position.set(x, 0.0225, 0); g.add(t); }
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.1), M.polymer); pad.position.set(0, 0.055, 0); g.add(pad);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.025), new THREE.MeshBasicMaterial({ color: 0x5cff6a })); scr.rotation.x = -Math.PI / 2; scr.position.set(0, 0.0655, -0.025); g.add(scr);
  for (let i = 0; i < 9; i++) { const k = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.006, 0.012), M.gunmetal); k.position.set(-0.02 + (i % 3) * 0.02, 0.066, 0.005 + Math.floor(i / 3) * 0.017); g.add(k); }
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020 })); led.position.set(0.035, 0.068, -0.03); g.add(led);
  const wireM = new THREE.MeshStandardMaterial({ color: 0xd02020, roughness: 0.5 });
  const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.04, 0.06, 0.04), new THREE.Vector3(-0.1, 0.07, 0.06), new THREE.Vector3(-0.12, 0.045, 0.0)]), 12, 0.003, 5), wireM); g.add(wire);
  g.userData.led = led;
  return g;
}

// ---------------------------------------------------------------- characters
const TEAM_LOOK = {
  T: { cloth: 0x8a7350, cloth2: 0x5e4c33, vest: 0x3f3a2c, skin: 0xc48f6a, head: 0x1d1d1f, accent: 0xb5452e, boots: 0x2a2219 },
  CT: { cloth: 0x2d3e57, cloth2: 0x1f2a3b, vest: 0x3a4250, skin: 0xd9a988, head: 0x262c35, accent: 0x6aa7e8, boots: 0x15171b },
  FFA: { cloth: 0x4d5560, cloth2: 0x353b44, vest: 0x2f343b, skin: 0xc8977a, head: 0x202226, accent: 0xffb347, boots: 0x18191c },
};
function capsuleBetween(mat, a, b, r) {
  const len = a.distanceTo(b);
  const geo = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, 8);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
function rbox(w, h, d, mat, r = 0.03) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - r, bevelEnabled: true, bevelThickness: r / 2, bevelSize: r / 2, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(d - r) / 2);
  return new THREE.Mesh(g, mat);
}

export function buildCharacter(team = 'CT', opts = {}) {
  mats();
  const L = TEAM_LOOK[team] || TEAM_LOOK.FFA;
  const mk = (c, rough = 0.8, metal = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  const cloth = mk(L.cloth), cloth2 = mk(L.cloth2), vest = mk(L.vest, 0.7), skin = mk(L.skin, 0.7), headM = mk(L.head, 0.6, 0.1), boots = mk(L.boots, 0.9), accent = mk(L.accent, 0.5);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); // body yaw
  const pelvis = new THREE.Group(); pelvis.position.y = 0.95; body.add(pelvis);
  const hips = rbox(0.34, 0.18, 0.22, cloth2, 0.05); pelvis.add(hips);
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.1, -0.05, 0); pelvis.add(hip);
    hip.add(capsuleBetween(cloth, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.38, 0), 0.085));
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), vest); pad.scale.set(1, 1, 0.6); pad.position.set(0, -0.42, -0.06);
    const knee = new THREE.Group(); knee.position.y = -0.42; hip.add(knee); knee.add(pad); pad.position.set(0, 0, -0.06);
    knee.add(capsuleBetween(cloth, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.4, 0), 0.07));
    const boot = rbox(0.12, 0.1, 0.26, boots, 0.035); boot.position.set(0, -0.46, -0.04); knee.add(boot);
    legs.push({ hip, knee });
  }
  const spine = new THREE.Group(); spine.position.y = 0.06; pelvis.add(spine);
  const torso = rbox(0.4, 0.5, 0.24, cloth, 0.08); torso.position.y = 0.26; spine.add(torso);
  const vestM = rbox(0.44, 0.38, 0.28, vest, 0.05); vestM.position.y = 0.3; spine.add(vestM);
  for (let i = 0; i < 3; i++) { const p = rbox(0.09, 0.1, 0.05, cloth2, 0.015); p.position.set(-0.12 + i * 0.12, 0.2, -0.16); spine.add(p); }
  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.01), accent); patch.position.set(0.15, 0.42, -0.145); spine.add(patch);
  const neck = new THREE.Group(); neck.position.y = 0.56; spine.add(neck);
  neck.add(capsuleBetween(skin, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.08, 0), 0.055));
  const head = new THREE.Group(); head.position.y = 0.17; neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), team === 'T' ? headM : skin); skull.scale.set(0.95, 1.08, 1); head.add(skull);
  if (team === 'CT') {
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mk(0x2f3742, 0.5, 0.2)); helmet.position.y = 0.025; head.add(helmet);
    const visor = rbox(0.2, 0.05, 0.04, new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.1, metalness: 0.9 }), 0.012); visor.position.set(0, 0.02, -0.105); head.add(visor);
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.4), headM); mask.position.set(0, -0.0, -0.02); head.add(mask);
  } else {
    const goggles = rbox(0.19, 0.05, 0.05, new THREE.MeshStandardMaterial({ color: 0x3b2a16, roughness: 0.2, metalness: 0.6 }), 0.015); goggles.position.set(0, 0.02, -0.1); head.add(goggles);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.01), new THREE.MeshStandardMaterial({ color: 0xe0902a, roughness: 0.05, metalness: 0.9, emissive: 0x301500 })); lens.position.set(0, 0.02, -0.126); head.add(lens);
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 6, 16), accent); wrap.rotation.x = Math.PI / 2; wrap.position.y = 0.06; head.add(wrap);
  }
  // arms + weapon socket (attached to the spine so aiming pitch moves them)
  const aim = new THREE.Group(); aim.position.y = 0.42; spine.add(aim);
  const socket = new THREE.Group(); socket.position.set(0.11, -0.05, -0.28); aim.add(socket);
  const arms = new THREE.Group(); aim.add(arms);
  root.userData = { body, pelvis, spine, head, legs, aim, socket, arms, mats: { cloth, skin, vest, glove: boots }, team, weapon: null };
  root.traverse((o) => { if (o.isMesh) { o.castShadow = !!opts.shadows; } });
  return root;
}

// attach a weapon model to a character and pose the arms to hold it
export function equipCharacter(ch, weaponId, skin) {
  const U = ch.userData;
  if (U.weaponId === weaponId && U.skinKey === JSON.stringify(skin)) return;
  U.weaponId = weaponId; U.skinKey = JSON.stringify(skin);
  if (U.weapon) U.socket.remove(U.weapon);
  U.arms.clear();
  const w = buildWeapon(weaponId, skin);
  U.weapon = w; U.socket.add(w);
  w.updateMatrixWorld(true);
  const a = w.userData.anchors;
  const toAim = (p) => { // profile point (x along gun, y up) -> aim space (gun points -Z)
    const v = new THREE.Vector3(0, p[1], -p[0]);
    return v.add(U.socket.position);
  };
  const hand = toAim([0, 0]), sup = toAim(a.support || [0.1, -0.02]);
  const shR = new THREE.Vector3(0.2, -0.02, 0), shL = new THREE.Vector3(-0.2, -0.02, 0);
  const elR = shR.clone().lerp(hand, 0.5).add(new THREE.Vector3(0.1, -0.12, 0.05));
  const elL = shL.clone().lerp(sup, 0.5).add(new THREE.Vector3(-0.08, -0.12, 0.02));
  const m = U.mats;
  U.arms.add(capsuleBetween(m.cloth, shR, elR, 0.06), capsuleBetween(m.cloth, elR, hand, 0.05));
  U.arms.add(capsuleBetween(m.cloth, shL, elL, 0.06), capsuleBetween(m.cloth, elL, sup, 0.05));
  for (const p of [hand, sup]) { const g = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), m.glove); g.position.copy(p); U.arms.add(g); }
}

// pose a character: { moving speed 0..1, phase, crouch 0..1, pitch, dead t }
export function poseCharacter(ch, st) {
  const U = ch.userData;
  const sw = Math.sin(st.phase) * 0.6 * st.move;
  const cr = st.crouch || 0;
  U.pelvis.position.y = 0.95 - cr * 0.4;
  U.legs[0].hip.rotation.x = sw - cr * 1.0; U.legs[1].hip.rotation.x = -sw - cr * 1.0;
  U.legs[0].knee.rotation.x = Math.max(0, -sw) * 0.9 + cr * 1.9; U.legs[1].knee.rotation.x = Math.max(0, sw) * 0.9 + cr * 1.9;
  U.spine.rotation.x = cr * 0.25;
  U.aim.rotation.x = (st.pitch || 0) - cr * 0.25;
  U.head.rotation.x = (st.pitch || 0) * 0.5;
  if (st.dead != null) {
    const t = Math.min(1, st.dead / 0.45);
    U.body.rotation.x = t * t * (Math.PI / 2) * (st.deadDir || 1);
    U.body.position.y = -t * 0.15;
  } else { U.body.rotation.x = 0; U.body.position.y = 0; }
}

// ---------------------------------------------------------------- first-person arms
export function buildArms(team = 'CT') {
  const L = TEAM_LOOK[team] || TEAM_LOOK.FFA;
  const sleeve = new THREE.MeshStandardMaterial({ color: L.cloth, roughness: 0.85 });
  const cuff = new THREE.MeshStandardMaterial({ color: L.cloth2, roughness: 0.85 });
  const glove = new THREE.MeshStandardMaterial({ color: team === 'T' ? 0x3b2e22 : 0x1c1f24, roughness: 0.7 });
  const knuckle = new THREE.MeshStandardMaterial({ color: team === 'T' ? 0x2b2219 : 0x30353d, roughness: 0.5, metalness: 0.2 });
  return { sleeve, cuff, glove, knuckle };
}
// Make a forearm + glove that ends at `hand` (in the weapon's profile space unless noted).
// With the Blender glove loaded, the hand wraps the grip; otherwise a simple blob hand is used.
let GLOVE = null;
export function setGloveSource(scene) { GLOVE = scene; }
const SLEEVE_GEO = (() => {
  const pts = [];
  const prof = [[0.0, 0.05], [0.15, 0.052], [0.3, 0.049], [0.45, 0.051], [0.6, 0.047], [0.75, 0.046], [0.86, 0.043], [0.9, 0.045], [0.97, 0.044], [1.0, 0.035]];
  for (const [y, r] of prof) pts.push(new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 14);
  return g;
})();
export function makeArm(am, hand, from, opts = {}) {
  const g = new THREE.Group();
  const H = new THREE.Vector3(...hand), F = new THREE.Vector3(...from);
  const fwd = H.clone().sub(F).normalize();
  if (!GLOVE) {
    const dir = H.clone().sub(F);
    const wrist = F.clone().add(dir.clone().multiplyScalar(0.86));
    g.add(capsuleBetween(am.sleeve, F, wrist.clone().lerp(F, 0.25), 0.042));
    g.add(capsuleBetween(am.cuff, wrist.clone().lerp(F, 0.25), wrist, 0.036));
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), am.glove);
    palm.scale.set(1.0, 0.8, 1.25); palm.position.copy(H); palm.lookAt(F); g.add(palm);
    return g;
  }
  // glove basis: local -Z = arm forward, local X = grip axis, local Y = back of the hand
  const left = opts.side === 'L';
  let gx = new THREE.Vector3(...(opts.grip || [0.25, 1, 0]));
  gx.sub(fwd.clone().multiplyScalar(gx.dot(fwd))).normalize();
  const z = fwd.clone().negate();
  let y = new THREE.Vector3().crossVectors(z, gx).normalize();
  if (opts.flip) { gx.negate(); y.negate(); }
  const basis = new THREE.Matrix4().makeBasis(gx, y, z);
  const glove = GLOVE.clone(true);
  glove.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; } });
  const holder = new THREE.Group();
  holder.quaternion.setFromRotationMatrix(basis);
  if (left) glove.scale.x = -1;
  // put the glove's grip centre (0,-0.03,-0.065 in its own frame) on the hand point
  glove.position.set(0, 0.03, 0.065);
  holder.add(glove);
  holder.position.copy(H);
  g.add(holder);
  // sleeve from `from` to the wrist
  const wrist = new THREE.Vector3(0, 0.03, 0.065).applyQuaternion(holder.quaternion).add(H);
  const len = wrist.distanceTo(F);
  const sleeve = new THREE.Mesh(SLEEVE_GEO, am.sleeve);
  sleeve.scale.set(1, len, 1);
  sleeve.position.copy(F);
  sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), wrist.clone().sub(F).normalize());
  g.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 8, 16), am.cuff);
  cuff.position.copy(F.clone().lerp(wrist, 0.93));
  cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), wrist.clone().sub(F).normalize());
  g.add(cuff);
  return g;
}
