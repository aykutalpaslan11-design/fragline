// First-person weapon + arms, drawn in its own scene so it never clips into walls.
import * as THREE from 'three';
import { buildWeapon, buildArms, makeArm } from '../render/models.js';
import { WEAPONS } from '../data/weapons.js';
import { makeSpriteTexture } from '../render/textures.js';
import { clamp } from '../util.js';

const POSE = {
  rifle: { pos: [0.125, -0.15, -0.37], rot: [0.02, 0.07, -0.04], s: 0.82 },
  smg: { pos: [0.12, -0.14, -0.33], rot: [0.02, 0.07, -0.04], s: 0.9 },
  sniper: { pos: [0.13, -0.155, -0.4], rot: [0.02, 0.06, -0.04], s: 0.8 },
  pistol: { pos: [0.1, -0.12, -0.3], rot: [0.02, 0.08, 0.0], s: 0.95 },
  knife: { pos: [0.12, -0.13, -0.22], rot: [0.3, 0.25, -0.25], s: 1.15 },
  grenade: { pos: [0.11, -0.13, -0.23], rot: [0.1, 0.0, 0.0] },
  bomb: { pos: [0.04, -0.16, -0.27], rot: [0.5, 0.0, 0.0] },
};
const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const bell = (t, a, b) => (t < a || t > b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));

export class ViewModel {
  constructor(envMap) {
    this.scene = new THREE.Scene();
    this.scene.environment = envMap || null;
    this.scene.environmentIntensity = 0.6;
    this.cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x6b5a44, 1.3));
    const key = new THREE.DirectionalLight(0xfff1dd, 2.2); key.position.set(0.6, 1, 0.4); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9ec2ff, 0.8); rim.position.set(-1, 0.3, -0.5); this.scene.add(rim);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.holder = new THREE.Group(); this.root.add(this.holder);
    this.weapon = null; this.key = '';
    this.anim = {}; this.time = 0; this.kick = 0; this.sway = { x: 0, y: 0 }; this.bob = 0;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeSpriteTexture('flash'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false; this.flash.scale.setScalar(0.12);
    this.flashUntil = 0;
    this.arms = buildArms('CT');
  }
  setTeam(team) { if (team !== this.team) { this.team = team; this.arms = buildArms(team === 'T' ? 'T' : 'CT'); this.key = ''; } }
  setWeapon(id, skin) {
    const key = id + '|' + JSON.stringify(skin || null) + '|' + this.team;
    if (key === this.key) return false;
    this.key = key; this.weaponId = id;
    if (this.weapon) this.holder.remove(this.weapon);
    const w = buildWeapon(id, skin);
    const W = WEAPONS[id];
    const type = W.type === 'grenade' ? 'grenade' : W.type === 'bomb' ? 'bomb' : W.type;
    this.type = type; this.pose = POSE[type] || POSE.rifle;
    const U = w.userData, inner = U.inner, a = U.anchors;
    this.armL = null;
    // arms (in the weapon's profile space: x forward, y up, z right)
    // knife: arm on the weapon root (profile p -> root (p.z, p.y, -p.x)) so the knife can spin in the hand
    if (type === 'knife') w.add(makeArm(this.arms, [0, -0.004, 0], [0.13, -0.2, 0.26], { grip: [0, 0, 1] }));
    else if (type === 'grenade') inner.add(makeArm(this.arms, [0, -0.02, 0], [-0.2, -0.22, 0.12], { grip: [0, 1, 0] }));
    else if (type === 'bomb') { inner.add(makeArm(this.arms, [-0.02, 0.0, 0.08], [-0.25, -0.2, 0.2])); inner.add(makeArm(this.arms, [-0.02, 0.0, -0.08], [-0.25, -0.2, -0.2], { side: 'L' })); }
    else {
      inner.add(makeArm(this.arms, [0, 0, 0.004], [-0.26, -0.21, 0.14], { grip: [0.3, 1, 0] }));
      const s = a.support;
      this.armL = type === 'pistol' ? makeArm(this.arms, [s[0] + 0.01, s[1] + 0.005, -0.025], [s[0] - 0.24, s[1] - 0.2, -0.2], { side: 'L', grip: [0.3, 1, 0] }) : makeArm(this.arms, [s[0], s[1] - 0.005, -0.012], [s[0] - 0.3, s[1] - 0.18, -0.17], { side: 'L', grip: [1, 0, 0] });
      inner.add(this.armL);
    }
    if (a.muzzle && type !== 'knife') { this.flash.position.set(a.muzzle[0] + 0.02, a.muzzle[1], 0); inner.add(this.flash); }
    w.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; } });
    this.weapon = w; this.holder.add(w);
    this.parts = U.parts; this.U = U;
    this.anim = { draw: this.time, drawDur: W.draw || 0.6 };
    this.pivotBase = U.inner.quaternion.clone();
    if (U.parts?.mag) this.magBase = U.parts.mag.position.clone();
    return true;
  }
  fire() { this.kick = 1; this.flashUntil = this.time + 0.045; this.flash.material.rotation = Math.random() * 6; this.flash.scale.setScalar(0.09 + Math.random() * 0.06); this.anim.inspect = null; }
  reload(dur) { this.anim.reload = { t0: this.time, dur }; this.anim.inspect = null; }
  inspect() {
    if (this.anim.reload || this.time - this.anim.draw < this.anim.drawDur * 0.7) return;
    if (this.anim.inspect && this.time - this.anim.inspect.t0 < 0.4) return;
    this.anim.inspect = { t0: this.time, dur: this.type === 'knife' ? 3.8 : this.type === 'grenade' || this.type === 'bomb' ? 2.6 : 4.6 };
  }
  knife(stab) { this.anim.knife = { t0: this.time, stab }; this.anim.inspect = null; }
  throwG() { this.anim.throw = { t0: this.time }; }

  update(dt, st) {
    this.time += dt;
    const t = this.time, A = this.anim, P = this.pose || POSE.rifle;
    this.root.visible = !st.hidden;
    if (!this.weapon) return;
    const h = this.holder;
    let px = P.pos[0], py = P.pos[1], pz = P.pos[2], rx = P.rot[0], ry = P.rot[1], rz = P.rot[2];
    // bob + sway
    const speed = st.onGround ? st.speed : 0;
    this.bob += dt * speed * 1.45;
    const bk = st.bobOn ? clamp(speed / 5.5, 0, 1) : 0;
    px += Math.sin(this.bob) * 0.007 * bk; py += -Math.abs(Math.cos(this.bob)) * 0.009 * bk + Math.sin(t * 1.6) * 0.0015;
    this.sway.x += (clamp(-st.mdx * 0.00028, -0.03, 0.03) - this.sway.x) * Math.min(1, dt * 9);
    this.sway.y += (clamp(st.mdy * 0.00028, -0.03, 0.03) - this.sway.y) * Math.min(1, dt * 9);
    px += this.sway.x; py += this.sway.y; ry += this.sway.x * 1.5; rx += this.sway.y * 1.2;
    if (!st.onGround) py += 0.012;
    py -= st.crouch * 0.008;
    // recoil kick
    this.kick = Math.max(0, this.kick - dt * 9);
    const k = this.kick * this.kick;
    const kickAmt = this.type === 'sniper' ? 2 : this.type === 'pistol' ? 1.3 : 1;
    pz += 0.03 * k * kickAmt; rx += 0.06 * k * kickAmt;
    // draw
    const dp = (t - A.draw) / A.drawDur;
    if (dp < 1) { const e = 1 - ease(dp); rx -= 1.1 * e; py -= 0.12 * e; rz += 0.3 * e; }
    // reload
    if (A.reload) {
      const r = (t - A.reload.t0) / A.reload.dur;
      if (r >= 1) { A.reload = null; if (this.parts?.mag) this.parts.mag.position.copy(this.magBase); }
      else {
        const tilt = bell(r, 0, 1) ** 0.5;
        rz += 0.45 * tilt; rx += 0.15 * tilt; py -= 0.03 * tilt; px -= 0.02 * tilt;
        if (this.parts?.mag) {
          const out = r < 0.15 ? 0 : r < 0.35 ? (r - 0.15) / 0.2 : r < 0.55 ? 1 : r < 0.75 ? 1 - (r - 0.55) / 0.2 : 0;
          this.parts.mag.position.set(this.magBase.x - out * 0.04, this.magBase.y - out * 0.22, this.magBase.z);
          this.parts.mag.visible = !(r > 0.33 && r < 0.42);
        }
      }
    }
    // knife swing
    if (A.knife) {
      const r = (t - A.knife.t0) / (A.knife.stab ? 0.55 : 0.38);
      if (r >= 1) A.knife = null;
      else if (A.knife.stab) { const b = bell(r, 0, 1); pz -= 0.12 * b; py += 0.03 * b; rx -= 0.3 * b; }
      else { const e = Math.sin(r * Math.PI); ry += (0.7 - 1.8 * r) * e; rz += -0.9 * e; px -= 0.05 * e; py += 0.03 * e; }
    }
    if (A.throw) {
      const r = (t - A.throw.t0) / 0.4;
      if (r >= 1) A.throw = null; else { pz -= 0.25 * ease(r); py += 0.1 * Math.sin(r * Math.PI); rx += 0.6 * r; }
    }
    // inspect (CS2-style keyframed sequences)
    let knifeQ = null, spin = 0, hA = 0, hB = 0;
    if (A.inspect) {
      const r = (t - A.inspect.t0) / A.inspect.dur;
      if (r >= 1) A.inspect = null;
      else if (this.type === 'knife') {
        const e = ease(r * 5) * (1 - ease((r - 0.82) * 5.5));
        px -= 0.075 * e; py += 0.07 * e; pz += 0.02 * e; rx -= 0.25 * e; rz += 0.25 * e;
        const kind = this.U.knifeKind;
        let roll = 0;
        if (kind === 'karambit') spin = r > 0.22 && r < 0.7 ? ease((r - 0.22) / 0.48) * Math.PI * 4 : 0;
        else if (kind === 'butterfly') {
          const k = (r - 0.18) / 0.62;
          if (k > 0 && k < 1) { const seg = Math.floor(k * 4), f = (k * 4) % 1; if (seg % 2 === 0) hB = ease(f) * Math.PI * 2; else hA = -ease(f) * Math.PI * 2; }
        } else roll = r > 0.28 && r < 0.72 ? ease((r - 0.28) / 0.44) * Math.PI * 2 : 0;
        // turn the blade to face the camera, tip to the right
        knifeQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12 * e, -1.45 * e, 0.5 * e + roll, 'XYZ'));
      } else {
        // keyframes: [t, dx, dy, dz, rx, ry, rz]
        const K = this.type === 'pistol'
          ? [[0, 0, 0, 0, 0, 0, 0], [0.16, -0.05, 0.05, 0.0, 0.1, -0.95, 0.3], [0.42, -0.045, 0.055, 0.0, 0.05, -1.05, 0.2], [0.6, -0.04, 0.06, -0.02, -0.1, -0.6, -1.3], [0.82, -0.04, 0.05, -0.02, -0.05, -0.65, -1.4], [1, 0, 0, 0, 0, 0, 0]]
          : this.type === 'grenade' || this.type === 'bomb'
            ? [[0, 0, 0, 0, 0, 0, 0], [0.3, -0.05, 0.05, 0.03, 0.3, -0.6, 0.4], [0.7, -0.05, 0.05, 0.03, 0.2, 0.6, -0.4], [1, 0, 0, 0, 0, 0, 0]]
            : [[0, 0, 0, 0, 0, 0, 0], [0.15, -0.06, 0.05, -0.07, 0.1, -0.85, 0.25], [0.42, -0.055, 0.055, -0.07, 0.05, -0.95, 0.15], [0.6, -0.05, 0.06, -0.05, -0.1, -0.55, -1.25], [0.82, -0.05, 0.055, -0.05, -0.05, -0.6, -1.35], [1, 0, 0, 0, 0, 0, 0]];
        let i = 0; while (i < K.length - 2 && r > K[i + 1][0]) i++;
        const a = K[i], b = K[i + 1], f = (r - a[0]) / (b[0] - a[0]);
        const sm = f * f * (3 - 2 * f);
        const L = (j) => a[j] + (b[j] - a[j]) * sm;
        px += L(1); py += L(2); pz += L(3); rx += L(4); ry += L(5); rz += L(6);
        if (this.armL) this.armL.visible = Math.abs(L(6)) < 0.55; // support hand lets go while the gun rolls
      }
    }
    // knife pivots: spin in the hand, karambit around its ring, butterfly handles
    if (this.U?.knifeKind) {
      const pivot = this.U.inner, inner = pivot.children[0];
      pivot.quaternion.copy(knifeQ ? knifeQ.multiply(this.pivotBase) : this.pivotBase);
      const ring = this.U.anchors.ring;
      if (inner) {
        if (!inner.userData.base) inner.userData.base = [inner.position.x, inner.position.y];
        const [bx, by] = inner.userData.base;
        if (ring) {
          const c = Math.cos(spin), sn = Math.sin(spin), vx = bx - ring[0], vy = by - ring[1];
          inner.position.set(ring[0] + vx * c - vy * sn, ring[1] + vx * sn + vy * c, 0);
          inner.rotation.z = spin;
        }
      }
      if (this.parts.handleAGroup) { this.parts.handleAGroup.rotation.z = hA; this.parts.handleBGroup.rotation.z = hB; }
    }
    if (this.armL && !A.inspect) this.armL.visible = true;
    h.position.set(px, py, pz);
    h.rotation.set(rx, ry, rz);
    h.scale.setScalar(P.s || 1);
    this.flash.visible = t < this.flashUntil;
  }
}
