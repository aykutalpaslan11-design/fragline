// Tracers, bullet holes, blood, smoke clouds, explosions, grenades in flight, the bomb.
import * as THREE from 'three';
import { makeSpriteTexture } from '../render/textures.js';
import { buildWeapon, buildBomb } from '../render/models.js';

function holeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(10,8,6,1)'); g.addColorStop(0.35, 'rgba(30,24,18,.9)'); g.addColorStop(0.6, 'rgba(60,50,40,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Effects {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.time = 0;
    // tracers
    this.tracers = [];
    const tm = new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 24; i++) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
      const l = new THREE.Line(g, tm.clone()); l.visible = false; l.frustumCulled = false; this.group.add(l);
      this.tracers.push({ l, until: 0 });
    }
    this.ti = 0;
    // decals
    this.holeMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.holeGeo = new THREE.PlaneGeometry(0.09, 0.09);
    this.holes = []; this.hi = 0;
    const maxHoles = quality === 'low' ? 30 : 80;
    for (let i = 0; i < maxHoles; i++) { const m = new THREE.Mesh(this.holeGeo, this.holeMat); m.visible = false; this.group.add(m); this.holes.push(m); }
    // sprites
    this.tex = { smoke: makeSpriteTexture('smoke'), flash: makeSpriteTexture('flash'), soft: makeSpriteTexture('soft') };
    this.puffs = [];
    this.smokes = new Map();
    this.nades = new Map();
    this.bombMesh = buildBomb(); this.bombMesh.scale.setScalar(1.6); this.bombMesh.visible = false; this.group.add(this.bombMesh);
    this.shake = 0;
  }
  tracer(from, to, alpha = 0.7) {
    const tr = this.tracers[this.ti++ % this.tracers.length];
    // start the line a bit in front of the shooter
    const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], d = Math.hypot(dx, dy, dz) || 1;
    const s = Math.min(1.2, d * 0.3) / d;
    const a = tr.l.geometry.attributes.position.array;
    a[0] = from[0] + dx * s; a[1] = from[1] + dy * s - 0.06; a[2] = from[2] + dz * s; a[3] = to[0]; a[4] = to[1]; a[5] = to[2];
    tr.l.geometry.attributes.position.needsUpdate = true;
    tr.l.material.opacity = alpha; tr.l.visible = true; tr.until = this.time + 0.05;
  }
  impact(pos, normal) {
    if (normal) {
      const m = this.holes[this.hi++ % this.holes.length];
      m.position.set(pos[0] + normal[0] * 0.006, pos[1] + normal[1] * 0.006, pos[2] + normal[2] * 0.006);
      m.lookAt(pos[0] + normal[0], pos[1] + normal[1], pos[2] + normal[2]);
      m.rotateZ(Math.random() * 6); m.visible = true;
    }
    this.puff(pos, 0x9a8a70, 0.25, 0.35, 0.5);
  }
  blood(pos) { this.puff(pos, 0x8a0f0f, 0.35, 0.3, 0.85); }
  puff(pos, color, size, life, opacity = 0.6, tex = 'soft', grow = 2) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex[tex], color, transparent: true, opacity, depthWrite: false }));
    s.position.set(pos[0], pos[1], pos[2]); s.scale.setScalar(size);
    this.group.add(s);
    this.puffs.push({ s, t0: this.time, life, size, opacity, grow });
  }
  muzzle(pos) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.flash, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    s.position.set(pos[0], pos[1], pos[2]); s.scale.setScalar(0.35);
    this.group.add(s); this.puffs.push({ s, t0: this.time, life: 0.05, size: 0.35, opacity: 1, grow: 0 });
  }
  explosion(pos, type) {
    if (type === 'smoke') return;
    if (type === 'flash') { this.puff([pos[0], pos[1] + 0.2, pos[2]], 0xffffff, 1.5, 0.25, 1, 'flash', 3); return; }
    const big = type === 'c4';
    this.puff([pos[0], pos[1] + 0.6, pos[2]], 0xffaa44, big ? 5 : 2.2, 0.45, 1, 'flash', big ? 3 : 2);
    for (let i = 0; i < (big ? 10 : 5); i++) this.puff([pos[0] + (Math.random() - 0.5) * (big ? 5 : 2), pos[1] + 0.3 + Math.random() * (big ? 3 : 1.2), pos[2] + (Math.random() - 0.5) * (big ? 5 : 2)], 0x55504a, big ? 3.5 : 1.6, big ? 2.2 : 1.2, 0.7, 'smoke', 1.8);
  }
  syncSmokes(world) {
    const alive = new Set();
    for (const sm of world.smokes) {
      const key = sm.pos.map((v) => v.toFixed(1)).join(',');
      alive.add(key);
      let e = this.smokes.get(key);
      if (!e) {
        const g = new THREE.Group();
        const n = this.q === 'low' ? 10 : 18;
        const parts = [];
        for (let i = 0; i < n; i++) {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: new THREE.Color().setHSL(0, 0, 0.62 + Math.random() * 0.15), transparent: true, depthWrite: false, opacity: 0.95 }));
          const u = Math.random() * Math.PI * 2, v = Math.random() * 0.9, r = 0.35 + Math.random() * 0.6;
          s.userData.off = [Math.cos(u) * Math.cos(v) * r, Math.sin(v) * r * 0.7 + 0.25, Math.sin(u) * Math.cos(v) * r];
          s.material.rotation = Math.random() * 6;
          g.add(s); parts.push(s);
        }
        g.position.set(sm.pos[0], sm.pos[1], sm.pos[2]);
        this.group.add(g);
        e = { g, parts }; this.smokes.set(key, e);
      }
      const r = world.smokeRadius(sm);
      for (const s of e.parts) {
        const o = s.userData.off;
        s.position.set(o[0] * r * 1.1, o[1] * r * 1.2 + 0.6, o[2] * r * 1.1);
        s.scale.setScalar(Math.max(0.01, r * 1.25));
        s.material.rotation += 0.0015;
      }
    }
    for (const [k, e] of this.smokes) if (!alive.has(k)) { this.group.remove(e.g); e.parts.forEach((s) => s.material.dispose()); this.smokes.delete(k); }
  }
  syncProjectiles(world) {
    const seen = new Set();
    for (const g of world.projectiles) {
      seen.add(g.id);
      let m = this.nades.get(g.id);
      if (!m) { m = buildWeapon(g.type); m.scale.setScalar(1.3); this.group.add(m); this.nades.set(g.id, m); }
      m.position.set(g.pos[0], g.pos[1], g.pos[2]); m.rotation.x += 0.2; m.rotation.z += 0.13;
    }
    for (const [id, m] of this.nades) if (!seen.has(id)) { this.group.remove(m); this.nades.delete(id); }
  }
  syncBomb(world) {
    const b = world.bomb;
    if (b && (b.state === 'dropped' || b.state === 'planted' || b.state === 'defused') && b.pos) {
      this.bombMesh.visible = true;
      this.bombMesh.position.set(b.pos[0], b.pos[1] + 0.01, b.pos[2]);
      const led = this.bombMesh.children.find((c) => c.userData && c.geometry && c.geometry.type === 'SphereGeometry');
      if (led) led.visible = b.state === 'planted' ? (this.time * (1 + Math.max(0, 40 - (b.explodeAt - world.time)) / 6)) % 1 < 0.5 : false;
    } else this.bombMesh.visible = false;
  }
  clearDecals() { for (const h of this.holes) h.visible = false; }
  update(dt) {
    this.time += dt;
    for (const t of this.tracers) if (t.l.visible && this.time > t.until) t.l.visible = false;
    const keep = [];
    for (const p of this.puffs) {
      const a = (this.time - p.t0) / p.life;
      if (a >= 1) { this.group.remove(p.s); p.s.material.dispose(); continue; }
      p.s.scale.setScalar(p.size * (1 + a * p.grow));
      p.s.material.opacity = p.opacity * (1 - a);
      keep.push(p);
    }
    this.puffs = keep;
    this.shake = Math.max(0, this.shake - dt * 2);
  }
  dispose() { this.scene.remove(this.group); }
}
