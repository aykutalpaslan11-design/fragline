// Menu background stage, the 3D inspect viewer, and item thumbnails.
import * as THREE from 'three';
import { knifeMotion, applyKnifeParts, KNIFE_INSPECT_TIME } from '../game/viewmodel.js';
import { buildWeapon } from './models.js';
import { buildCharacter, equipCharacter, poseCharacter } from './agents.js';
import { ITEMS, CASES, RARITIES } from '../data/items.js';

// ---------------------------------------------------------------- menu stage
export class MenuStage {
  constructor(renderer, envMap) {
    this.R = renderer;
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color(0x0b0f15);
    S.environment = envMap; S.environmentIntensity = 0.5;
    S.fog = new THREE.Fog(0x0b0f15, 6, 16);
    this.cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 50);
    S.add(new THREE.HemisphereLight(0x8fb4ff, 0x2a1a10, 0.7));
    const key = new THREE.SpotLight(0xffd6a0, 60, 14, 0.5, 0.6); key.position.set(2.5, 4.5, 3); key.target.position.set(0, 1, 0); S.add(key, key.target);
    const rim = new THREE.SpotLight(0x5aa0ff, 40, 12, 0.6, 0.7); rim.position.set(-3, 3, -2.5); rim.target.position.set(0, 1.2, 0); S.add(rim, rim.target);
    // floor
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.35, metalness: 0.6 }));
    S.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.2, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.6 }));
    ring.position.y = 0.005; S.add(ring);
    // background panels for depth
    for (let i = 0; i < 9; i++) {
      const h = 2 + Math.random() * 4;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, h, 0.8), new THREE.MeshStandardMaterial({ color: 0x141a22, roughness: 0.8 }));
      m.position.set(-6 + i * 1.6 + Math.random(), h / 2, -6 - Math.random() * 3); S.add(m);
    }
    this.char = null; this.t = 0;
    this.particles = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 600 }, () => (Math.random() - 0.5) * 12), 3)), new THREE.PointsMaterial({ color: 0xffb347, size: 0.02, transparent: true, opacity: 0.5 }));
    S.add(this.particles);
  }
  setLoadout(team, weaponId, skin) {
    const key = team + weaponId + JSON.stringify(skin);
    if (key === this.key) return;
    this.key = key;
    if (this.char) this.scene.remove(this.char);
    this.char = buildCharacter(team);
    equipCharacter(this.char, weaponId, skin);
    this.char.position.set(0, 0, 0);
    this.scene.add(this.char);
  }
  resize() { this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix(); }
  render(dt) {
    this.t += dt;
    const narrow = innerWidth < 1100;
    this.cam.position.set(narrow ? 0 : -0.3, 1.25, 6.4);
    this.cam.lookAt(narrow ? 0 : -0.3, 0.98, 0);
    if (this.char) { this.char.rotation.y = Math.PI - 0.45 + Math.sin(this.t * 0.4) * 0.12; poseCharacter(this.char, { phase: 0, move: 0, crouch: 0, pitch: Math.sin(this.t * 0.7) * 0.05 - 0.05 }); this.char.position.x = 0; }
    this.particles.rotation.y += dt * 0.02;
    this.R.setRenderTarget(null);
    this.R.autoClear = true;
    this.R.render(this.scene, this.cam);
  }
}

// ---------------------------------------------------------------- inspect viewer
export class Inspector {
  constructor(renderer, envMap) {
    this.R = renderer;
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color(0x0d1117);
    S.environment = envMap; S.environmentIntensity = 0.9;
    this.cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 50);
    S.add(new THREE.HemisphereLight(0xdfe8ff, 0x332211, 0.9));
    const k = new THREE.DirectionalLight(0xffffff, 2.4); k.position.set(2, 3, 4); S.add(k);
    const r = new THREE.DirectionalLight(0x88aaff, 1.2); r.position.set(-3, 1, -2); S.add(r);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ map: radial(), transparent: true, depthWrite: false }));
    glow.position.z = -1.5; S.add(glow); this.glow = glow;
    this.pivot = new THREE.Group(); S.add(this.pivot);
    this.rotY = 0.35; this.rotX = 0.15; this.dist = 1.2; this.auto = true; this.anim = null; this.t = 0;
    this.dragging = false;
  }
  show(inv) {
    this.pivot.clear();
    const def = ITEMS[inv.def];
    let obj;
    if (def.kind === 'case') { obj = buildCaseMesh(CASES[def.caseId]); this.dist = 1.6; }
    else {
      obj = buildWeapon(def.kind === 'knife' ? 'knife' : def.weapon, { def: inv.def, float: inv.float, seed: inv.seed });
      const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      obj.position.sub(c);
      this.dist = Math.max(size.x, size.y, size.z) * (def.kind === 'knife' ? 2.0 : 1.55) + 0.1;
      obj.rotation.y = -Math.PI / 2; // muzzle to the right
      // re-center after rotation
      const b2 = new THREE.Box3().setFromObject(obj); obj.position.sub(b2.getCenter(new THREE.Vector3()));
    }
    this.pivot.add(obj); this.obj = obj;
    this.glow.material.color.set(RARITIES[def.rarity]?.color || '#ffffff');
    this.rotY = 0.35; this.rotX = 0.12; this.anim = null;
  }
  playKnifeAnim() { this.anim = { t0: this.t }; this.auto = false; }
  bind(el) {
    const down = (e) => { this.dragging = true; this.auto = false; this.lx = e.clientX; this.ly = e.clientY; };
    const move = (e) => { if (!this.dragging) return; this.rotY += (e.clientX - this.lx) * 0.01; this.rotX += (e.clientY - this.ly) * 0.01; this.rotX = Math.max(-1.2, Math.min(1.2, this.rotX)); this.lx = e.clientX; this.ly = e.clientY; };
    const up = () => { this.dragging = false; };
    const wheel = (e) => { this.dist = Math.max(0.25, Math.min(4, this.dist * (1 + Math.sign(e.deltaY) * 0.1))); };
    el.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); el.addEventListener('wheel', wheel, { passive: true });
    return () => { el.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); el.removeEventListener('wheel', wheel); };
  }
  render(dt) {
    this.t += dt;
    if (this.auto) this.rotY = 0.3 + Math.sin(this.t * 0.45) * 0.75;
    this.pivot.rotation.set(this.rotX, this.rotY, 0);
    const U = this.obj?.userData;
    if (U?.isKnife) {
      // same knife tricks as the first-person inspect (CS2-style flips / spins / toss)
      const kind = U.knifeKind, dur = KNIFE_INSPECT_TIME[kind] || 3.6;
      const t = this.anim ? this.t - this.anim.t0 : 0;
      if (this.anim && t >= dur) this.anim = null;
      const m = this.anim ? knifeMotion(kind, t) : { blade: 0, hB: 0, spin: 0, r: [0, 0, 0] };
      applyKnifeParts(U, m);
      let roll = m.r?.[1] || 0;
      if (this.anim && kind === 'tactical') roll = -Math.PI * 2 * Math.min(1, Math.max(0, (t - 0.6) / 1.6)) ** 2;
      this.obj.rotation.x = roll;
    }
    const narrow = innerWidth < 1100;
    this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix();
    this.cam.position.set(narrow ? 0 : -this.dist * 0.12, 0.02, this.dist);
    this.cam.lookAt(narrow ? 0 : -this.dist * 0.12, 0, 0);
    this.R.setRenderTarget(null); this.R.autoClear = true;
    this.R.render(this.scene, this.cam);
  }
}
function radial() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'); const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- case model + 2D icon
export function buildCaseMesh(c) {
  const g = new THREE.Group();
  const col = new THREE.Color(c.colors[0]), dark = new THREE.Color(c.colors[1]);
  const shell = new THREE.MeshStandardMaterial({ color: dark, roughness: 0.35, metalness: 0.6 });
  const trim = new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0.8, emissive: col, emissiveIntensity: 0.15 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.36, 0.22), shell); g.add(body);
  for (const y of [-0.13, 0.13]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.235), trim); b.position.y = y; g.add(b); }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 8, 20, Math.PI), trim); handle.position.y = 0.18; g.add(handle);
  const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.07, 6), trim); emblem.position.z = 0.112; g.add(emblem);
  for (const x of [-0.24, 0.24]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.02), trim); l.position.set(x, 0.0, 0.115); g.add(l); }
  return g;
}
export function caseIcon(c, w = 256, h = 160) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d');
  const bw = w * 0.62, bh = h * 0.5, bx = (w - bw) / 2, by = h * 0.3;
  x.save(); x.translate(w / 2, h / 2); x.rotate(-0.06); x.translate(-w / 2, -h / 2);
  x.shadowColor = c.colors[0]; x.shadowBlur = 24;
  const g = x.createLinearGradient(0, by, 0, by + bh); g.addColorStop(0, c.colors[1]); g.addColorStop(1, '#05070a');
  x.fillStyle = g; roundRect(x, bx, by, bw, bh, 10); x.fill();
  x.shadowBlur = 0;
  x.strokeStyle = c.colors[0]; x.lineWidth = 4; roundRect(x, bx, by, bw, bh, 10); x.stroke();
  x.fillStyle = c.colors[0];
  x.fillRect(bx, by + bh * 0.18, bw, 5); x.fillRect(bx, by + bh * 0.78, bw, 5);
  x.beginPath(); x.arc(w / 2, by, 18, Math.PI, 0); x.lineWidth = 6; x.strokeStyle = c.colors[0]; x.stroke();
  x.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const r = 16; x.lineTo(w / 2 + Math.cos(a) * r, by + bh / 2 + Math.sin(a) * r); } x.closePath(); x.fill();
  x.restore();
  return cv.toDataURL();
}
function roundRect(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }

// ---------------------------------------------------------------- thumbnails
export class Thumbs {
  constructor(renderer, envMap) {
    this.R = renderer; this.cache = new Map(); this.queue = []; this.busy = false;
    this.W = 256; this.H = 160;
    this.rt = new THREE.WebGLRenderTarget(this.W, this.H, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
    const S = this.scene = new THREE.Scene();
    S.environment = envMap; S.environmentIntensity = 0.55;
    S.add(new THREE.HemisphereLight(0xffffff, 0x333333, 0.55));
    const k = new THREE.DirectionalLight(0xffffff, 1.7); k.position.set(1, 2, 3); S.add(k);
    this.cam = new THREE.PerspectiveCamera(24, this.W / this.H, 0.01, 20);
    this.buf = new Uint8Array(this.W * this.H * 4);
    this.cv = document.createElement('canvas'); this.cv.width = this.W; this.cv.height = this.H;
  }
  key(inv) { return ITEMS[inv.def]?.kind === 'case' ? inv.def : `${inv.def}|${inv.float == null ? 'x' : Math.round(inv.float * 10)}|${inv.seed % 7}`; }
  get(inv, cb) {
    const k = this.key(inv);
    if (this.cache.has(k)) { cb(this.cache.get(k)); return this.cache.get(k); }
    const def = ITEMS[inv.def];
    if (def?.kind === 'case') { const url = caseIcon(CASES[def.caseId], this.W, this.H); this.cache.set(k, url); cb(url); return url; }
    this.queue.push({ inv, k, cb });
    this.pump();
    return null;
  }
  pump() {
    if (this.busy || !this.queue.length) return;
    this.busy = true;
    requestAnimationFrame(() => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 25) {
        const job = this.queue.shift();
        if (this.cache.has(job.k)) { job.cb(this.cache.get(job.k)); continue; }
        const url = this.render(job.inv);
        this.cache.set(job.k, url); job.cb(url);
      }
      this.busy = false; this.pump();
    });
  }
  render(inv) {
    const def = ITEMS[inv.def];
    const obj = buildWeapon(def.kind === 'knife' ? 'knife' : def.weapon, { def: inv.def, float: inv.float, seed: inv.seed });
    obj.rotation.y = -Math.PI / 2;
    obj.rotation.z = def.kind === 'knife' ? 0.35 : 0.08;
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    obj.position.sub(c);
    this.scene.add(obj);
    const fit = Math.max(size.x / this.cam.aspect, size.y) / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
    this.cam.position.set(0, 0, fit * 1.15 + size.z); this.cam.lookAt(0, 0, 0);
    const R = this.R;
    const prevPR = R.getPixelRatio();
    R.setRenderTarget(this.rt); R.setClearColor(0x000000, 0); R.clear(); R.render(this.scene, this.cam);
    R.readRenderTargetPixels(this.rt, 0, 0, this.W, this.H, this.buf);
    R.setRenderTarget(null); R.setClearColor(0x000000, 1); R.setPixelRatio(prevPR);
    this.scene.remove(obj);
    const x = this.cv.getContext('2d'), img = x.createImageData(this.W, this.H);
    for (let y = 0; y < this.H; y++) img.data.set(this.buf.subarray((this.H - 1 - y) * this.W * 4, (this.H - y) * this.W * 4), y * this.W * 4);
    x.putImageData(img, 0, 0);
    return this.cv.toDataURL('image/png');
  }
}
