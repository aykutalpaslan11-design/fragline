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

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();

export class Effects {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.time = 0;
    // tracers: short bright streaks that fly down the bullet path (billboarded around their axis)
    this.tracers = [];
    const tmat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(1.0, 0.82, 0.5).multiplyScalar(3) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 color; uniform float alpha; varying vec2 vUv; void main(){ float w = 1.0 - abs(vUv.y - 0.5) * 2.0; float a = pow(w, 2.0) * smoothstep(0.0, 0.7, vUv.x); gl_FragColor = vec4(color * a * alpha, a * alpha); }',
    });
    for (let i = 0; i < 32; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const m = tmat.clone(); m.uniforms = { color: tmat.uniforms.color, alpha: { value: 1 } };
      const l = new THREE.Mesh(g, m); l.visible = false; l.frustumCulled = false; this.group.add(l);
      this.tracers.push({ l, from: new THREE.Vector3(), dir: new THREE.Vector3(), len: 0, t: 0, alpha: 1 });
    }
    this.ti = 0;
    // sparks + blood droplets: pooled particles
    this.sparks = this.makePool(160, makeSpriteTexture('spark'), THREE.AdditiveBlending, 0.05);
    this.drops = this.makePool(160, this.tex0 = makeSpriteTexture('soft'), THREE.NormalBlending, 0.07);
    // one dynamic muzzle light (high quality only) so shots light up walls and faces
    if (quality === 'high') { this.mLight = new THREE.PointLight(0xffa850, 0, 7, 2); this.group.add(this.mLight); this.mLightT = 0; }
    // decals
    this.holeMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.holeGeo = new THREE.PlaneGeometry(0.09, 0.09);
    this.holes = []; this.hi = 0;
    const maxHoles = quality === 'low' ? 30 : 80;
    for (let i = 0; i < maxHoles; i++) { const m = new THREE.Mesh(this.holeGeo, this.holeMat); m.visible = false; this.group.add(m); this.holes.push(m); }
    // sprites
    this.tex = { smoke: makeSpriteTexture('smoke'), flash: makeSpriteTexture('flash'), soft: makeSpriteTexture('soft'), muzzle: makeSpriteTexture('muzzle') };
    this.puffs = [];
    this.smokes = new Map();
    this.nades = new Map();
    this.bombMesh = buildBomb(); this.bombMesh.scale.setScalar(1.6); this.bombMesh.visible = false; this.group.add(this.bombMesh);
    this.shake = 0;
  }
  makePool(n, map, blending, size) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3).fill(1e5), col = new Float32Array(n * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, depthWrite: false, blending, sizeAttenuation: true }));
    pts.frustumCulled = false; this.group.add(pts);
    return { pts, n, i: 0, v: new Float32Array(n * 3), life: new Float32Array(n), t: new Float32Array(n), base: new Float32Array(n * 3), drag: 0 };
  }
  emit(P, pos, vel, life, rgb) {
    const k = P.i++ % P.n, a = P.pts.geometry.attributes.position.array;
    a[k * 3] = pos[0]; a[k * 3 + 1] = pos[1]; a[k * 3 + 2] = pos[2];
    P.v[k * 3] = vel[0]; P.v[k * 3 + 1] = vel[1]; P.v[k * 3 + 2] = vel[2];
    P.life[k] = life; P.t[k] = 0; P.base[k * 3] = rgb[0]; P.base[k * 3 + 1] = rgb[1]; P.base[k * 3 + 2] = rgb[2];
  }
  stepPool(P, dt, grav, fadeColor) {
    const a = P.pts.geometry.attributes.position.array, c = P.pts.geometry.attributes.color.array;
    for (let k = 0; k < P.n; k++) {
      if (P.life[k] <= 0) continue;
      P.t[k] += dt;
      if (P.t[k] >= P.life[k]) { P.life[k] = 0; a[k * 3 + 1] = 1e5; continue; }
      P.v[k * 3 + 1] -= grav * dt;
      a[k * 3] += P.v[k * 3] * dt; a[k * 3 + 1] += P.v[k * 3 + 1] * dt; a[k * 3 + 2] += P.v[k * 3 + 2] * dt;
      const f = 1 - P.t[k] / P.life[k], m = fadeColor ? f : 1;
      c[k * 3] = P.base[k * 3] * m; c[k * 3 + 1] = P.base[k * 3 + 1] * m * (fadeColor ? f : 1); c[k * 3 + 2] = P.base[k * 3 + 2] * m * (fadeColor ? f * f : 1);
    }
    P.pts.geometry.attributes.position.needsUpdate = true; P.pts.geometry.attributes.color.needsUpdate = true;
  }
  flashLight(pos, strength = 1) {
    if (!this.mLight) return;
    this.mLight.position.set(pos[0], pos[1], pos[2]); this.mLight.intensity = 9 * strength; this.mLightT = 0.05;
  }
  tracer(from, to, alpha = 0.7) {
    const tr = this.tracers[this.ti++ % this.tracers.length];
    tr.from.set(from[0], from[1] - 0.04, from[2]);
    tr.dir.set(to[0] - tr.from.x, to[1] - tr.from.y, to[2] - tr.from.z);
    tr.len = tr.dir.length() || 1; tr.dir.divideScalar(tr.len);
    tr.t = 0; tr.alpha = alpha; tr.l.visible = true;
  }
  _oldTracer(from, to, alpha = 0.7) {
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
    this.puff(pos, 0xb3a184, 0.22, 0.5, 0.55, 'smoke', 3);
    const n = normal || [0, 1, 0];
    const cnt = this.q === 'low' ? 3 : 7;
    for (let i = 0; i < cnt; i++) {
      const sp = 3 + Math.random() * 5;
      this.emit(this.sparks, pos, [(n[0] + (Math.random() - 0.5) * 1.4) * sp, (n[1] + Math.random() * 0.9) * sp, (n[2] + (Math.random() - 0.5) * 1.4) * sp], 0.12 + Math.random() * 0.2, [3, 2.2, 1.2]);
    }
    for (let i = 0; i < 3; i++) this.emit(this.drops, pos, [(n[0] + (Math.random() - 0.5)) * 1.5, (n[1] + Math.random()) * 1.6, (n[2] + (Math.random() - 0.5)) * 1.5], 0.5 + Math.random() * 0.4, [0.45, 0.38, 0.3]);
  }
  blood(pos, dir) {
    this.puff(pos, 0x7a0a0a, 0.3, 0.35, 0.9, 'smoke', 2.5);
    const d = dir || [0, 0, 0];
    for (let i = 0; i < (this.q === 'low' ? 5 : 14); i++) {
      const sp = 1.5 + Math.random() * 3.5;
      this.emit(this.drops, pos, [d[0] * sp + (Math.random() - 0.5) * 2.2, Math.random() * 2.2, d[2] * sp + (Math.random() - 0.5) * 2.2], 0.35 + Math.random() * 0.4, [0.42, 0.02, 0.02]);
    }
  }
  puff(pos, color, size, life, opacity = 0.6, tex = 'soft', grow = 2) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex[tex], color, transparent: true, opacity, depthWrite: false }));
    s.position.set(pos[0], pos[1], pos[2]); s.scale.setScalar(size);
    this.group.add(s);
    this.puffs.push({ s, t0: this.time, life, size, opacity, grow });
  }
  muzzle(pos, light = true) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.muzzle, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, rotation: Math.random() * 6, color: new THREE.Color(2.5, 2.5, 2.5) }));
    s.position.set(pos[0], pos[1], pos[2]); s.scale.setScalar(0.45);
    this.group.add(s); this.puffs.push({ s, t0: this.time, life: 0.05, size: 0.45, opacity: 1, grow: 0 });
    if (light) this.flashLight(pos, 1);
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
  update(dt, cam) {
    this.time += dt;
    // tracer streaks travel at ~380 m/s, 4 m long
    const cp = cam ? cam.position : null;
    for (const t of this.tracers) {
      if (!t.l.visible) continue;
      t.t += dt;
      const head = Math.min(t.len, t.t * 380), tail = Math.max(0, head - Math.min(4, t.len * 0.5));
      if (tail >= t.len - 0.01 || !cp) { t.l.visible = false; continue; }
      const a = t.l.geometry.attributes.position.array;
      const h = _v1.copy(t.dir).multiplyScalar(head).add(t.from), tl = _v2.copy(t.dir).multiplyScalar(tail).add(t.from);
      const mid = _v3.copy(h).add(tl).multiplyScalar(0.5);
      const side = _v4.subVectors(mid, cp).cross(t.dir).normalize().multiplyScalar(Math.max(0.012, mid.distanceTo(cp) * 0.0016));
      a[0] = tl.x - side.x; a[1] = tl.y - side.y; a[2] = tl.z - side.z; a[3] = h.x - side.x; a[4] = h.y - side.y; a[5] = h.z - side.z;
      a[6] = h.x + side.x; a[7] = h.y + side.y; a[8] = h.z + side.z; a[9] = tl.x + side.x; a[10] = tl.y + side.y; a[11] = tl.z + side.z;
      t.l.geometry.attributes.position.needsUpdate = true;
      t.l.material.uniforms.alpha.value = t.alpha;
    }
    this.stepPool(this.sparks, dt, 9.8, true);
    this.stepPool(this.drops, dt, 9.8, false);
    if (this.mLight) { this.mLightT -= dt; this.mLight.intensity = this.mLightT > 0 ? this.mLight.intensity * 0.6 : 0; }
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
