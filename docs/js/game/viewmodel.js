// First-person weapon + arms, drawn in its own scene so it never clips into walls.
// Guns are the anchor: each hand grasps a marker on the gun (pistol grip, handguard, magazine).
// Knives and grenades sit in the right hand instead, so they can spin, flip and fly out of it.
// Arms are rigged (render/fparms.js): IK places the elbows, fingers curl around each grip.
import * as THREE from 'three';
import { buildWeapon, buildArms, makeArm } from '../render/models.js';
import { FPArm, HANDS, mixHands, hasFPArms, handFrame } from '../render/fparms.js';
import { WEAPONS } from '../data/weapons.js';
import { makeSpriteTexture } from '../render/textures.js';
import { clamp } from '../util.js';

// where the weapon (or the knife hand) sits in front of the camera
const POSE = {
  rifle: { pos: [0.15, -0.165, -0.48], rot: [0.03, 0.05, -0.04], s: 0.85, sh: { R: [0.24, -0.3, 0.1], L: [-0.12, -0.36, -0.14] } },
  smg: { pos: [0.13, -0.155, -0.43], rot: [0.03, 0.06, -0.035], s: 0.9, sh: { R: [0.23, -0.3, 0.1], L: [-0.14, -0.36, -0.06] } },
  sniper: { pos: [0.155, -0.17, -0.49], rot: [0.03, 0.045, -0.04], s: 0.83, sh: { R: [0.25, -0.3, 0.1], L: [-0.12, -0.36, -0.14] } },
  pistol: { pos: [0.1, -0.135, -0.46], rot: [0.03, 0.07, -0.02], s: 0.95, sh: { R: [0.22, -0.3, 0.1], L: [-0.18, -0.32, 0.08] } },
  knife: { pos: [0.14, -0.16, -0.38], rot: [-0.55, 0.3, 0.35], s: 1.0, sh: { R: [0.26, -0.3, 0.1], L: [-0.2, -0.4, 0.0] } },
  grenade: { pos: [0.13, -0.16, -0.37], rot: [-0.3, 0.2, 0.2], s: 1.0, sh: { R: [0.26, -0.3, 0.1], L: [-0.2, -0.4, 0.0] } },
  bomb: { pos: [0.0, -0.18, -0.38], rot: [0.45, 0.0, 0.0], s: 1.0, sh: { R: [0.22, -0.34, 0.06], L: [-0.22, -0.34, 0.06] } },
};
// pistol-grip lean (radians back from vertical) and where the grasp centre sits relative to the grip anchor
const GRIP = {
  ak47: [0.25, 0.004, -0.02], m4a1: [0.27, 0.002, -0.016], famas: [0.1, -0.002, -0.016], mp9: [0.2, 0.0, -0.012],
  glock: [0.21, 0.003, -0.012], usp: [0.21, 0.003, -0.012], deagle: [0.17, 0.001, -0.012], awm: [0.17, 0.003, -0.018],
};
// how each knife sits in the fist (in the hand-socket frame: -Z = knuckles, -Y = palm, +X = toward the little finger)
const KNIFE_HOLD = {
  // blade out of the thumb side, edge toward the knuckles
  tactical: { x: [-1, 0, 0], y: [0, 0, 1], off: [0.0, 0.0, 0.0] },
  bayonet: { x: [-1, 0, 0], y: [0, 0, 1], off: [0.0, 0.0, 0.0] },
  butterfly: { x: [-1, 0, 0], y: [0, 0, 1], off: [0.0, 0.0, 0.0] },
  // karambit: index finger through the ring, blade out of the little-finger side curving forward
  karambit: { x: [1, 0, 0], y: [0, 0, 1], off: [0.033, 0.0, 0.0], hand: 'ring' },
};
// socket orientation for knives/grenades: knuckles forward, palm facing left, little finger down
const SOCKET_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2));
const SOCKET_QI = SOCKET_Q.clone().invert();
const KNIFE_POSE = { karambit: { pos: [0.14, -0.1, -0.37], rot: [0.3, 0.45, 0.3], s: 1.0 } };
// gun inspects rotate around the middle of the gun, not the grip (holder space, before scaling)
const PIVOT = { rifle: [0, 0.035, -0.16], smg: [0, 0.035, -0.1], sniper: [0, 0.045, -0.2], pistol: [0, 0.04, -0.05] };
// knife inspect keys: [t, pos, knuckle dir, palm dir] in camera space; null = the idle pose
const KK = (t, p, f, n) => ({ t, p, f, n });
// gun inspect keys: [t, centre position, muzzle dir, gun-up dir, left hand on (0..1)] in camera space; null = idle
const GK = (t, c, m, u, l = 0) => ({ t, c, m, u, l });
const GUN_KEYS = {
  rifle: [GK(0, null, null, null, 1), GK(0.15, [0.0, -0.075, -0.5], [-0.82, 0.14, -0.55], [0.06, 1, -0.12], 1), GK(0.4, [0.0, -0.07, -0.5], [-0.76, 0.18, -0.62], [0.04, 1, -0.1], 1),
    GK(0.47, [0.01, -0.07, -0.5], [-0.3, 0.2, -0.93], [0.1, 1, 0.2], 0), GK(0.6, [0.02, -0.075, -0.5], [0.72, 0.12, -0.68], [-0.15, 0.7, 0.7], 0), GK(0.84, [0.02, -0.075, -0.5], [0.66, 0.16, -0.73], [-0.12, 0.72, 0.68], 0), GK(1, null, null, null, 1)],
  pistol: [GK(0, null, null, null, 1), GK(0.13, [0.02, -0.075, -0.36], [-0.8, 0.16, -0.58], [0.05, 1, -0.1], 0), GK(0.4, [0.02, -0.07, -0.36], [-0.74, 0.2, -0.64], [0.03, 1, -0.08], 0),
    GK(0.55, [0.03, -0.075, -0.36], [0.55, 0.1, -0.83], [-0.25, 0.6, 0.75], 0), GK(0.84, [0.03, -0.075, -0.36], [0.5, 0.14, -0.85], [-0.22, 0.62, 0.74], 0), GK(1, null, null, null, 1)],
};
GUN_KEYS.smg = GUN_KEYS.rifle; GUN_KEYS.sniper = GUN_KEYS.rifle;
const gunQ = (m, u) => { const z = V(m).normalize().negate(), y = V(u); y.addScaledVector(z, -y.dot(z)).normalize(); const x = new THREE.Vector3().crossVectors(y, z); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };
const BACK = (p, tilt = 0) => KK(0, p, [-0.25 + tilt, 1, -0.25], [0.15, 0, -1]);   // back of the hand toward you, blade to the left
const PALM = (p, tilt = 0) => KK(0, p, [0.25 + tilt, 1, -0.3], [-0.2, 0.0, 1]);     // palm toward you, blade to the right
const at = (t, k) => ({ ...k, t });
const KNIFE_KEYS = {
  tactical: [KK(0, null), at(0.16, BACK([0.06, -0.1, -0.33])), at(0.42, BACK([0.055, -0.095, -0.33], 0.12)), at(0.6, PALM([0.06, -0.1, -0.33])),
    at(0.84, PALM([0.065, -0.1, -0.33], -0.1)), KK(1, null)],
  // karambit (4.2 s): raise, three quick spins round the index finger, catch, show one side, then the other
  karambit: [KK(0, null), at(0.3 / 4.2, PALM([0.04, -0.045, -0.37], 0.05)), at(1.2 / 4.2, PALM([0.04, -0.045, -0.37], 0.1)),
    at(1.62 / 4.2, BACK([0.055, -0.085, -0.33])), at(2.6 / 4.2, BACK([0.057, -0.088, -0.33], 0.1)), at(3.0 / 4.2, PALM([0.06, -0.09, -0.33], -0.1)),
    at(3.55 / 4.2, PALM([0.062, -0.092, -0.33], -0.14)), KK(1, null)],
  // butterfly (4.6 s): raise, close-rollover-open, close-rollover-open, aerial, catch, show both sides
  butterfly: [KK(0, null), at(0.28 / 4.6, BACK([0.045, -0.075, -0.34])), at(2.08 / 4.6, BACK([0.045, -0.07, -0.34], 0.06)),
    at(2.5 / 4.6, PALM([0.06, -0.09, -0.33])), at(3.45 / 4.6, PALM([0.065, -0.092, -0.33], -0.1)), at(3.9 / 4.6, BACK([0.055, -0.09, -0.33], 0.12)), KK(1, null)],
  bayonet: [KK(0, null), at(0.15, BACK([0.06, -0.1, -0.33])), at(0.3, BACK([0.055, -0.1, -0.33], 0.1)), at(0.36, BACK([0.055, -0.115, -0.33], 0.1)),
    at(0.6, BACK([0.055, -0.1, -0.33], 0.05)), at(0.74, PALM([0.06, -0.1, -0.33])), at(0.9, PALM([0.065, -0.1, -0.33], -0.1)), KK(1, null)],
};

const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const inOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const win = (t, a, b) => inOut((t - a) / (b - a)); // 0 before a, eased 0..1 inside, 1 after b
const hump = (t, a, b) => (t < a || t > b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));
// Knife trick timelines (seconds), CS2 style. Returns the knife's own motion in the hand:
// blade / hB = butterfly blade + loose handle around the pin, spin = karambit round the ring,
// p / r = the whole knife (toss, aerial), loose = fingers relaxing 0..1, open = fingers open 0..1.
// pose the knife's moving parts: karambit turns round its ring, butterfly blade + loose handle round the pin
export function applyKnifeParts(U, m) {
  if (!U?.knifeKind) return;
  if (U.knifeKind === 'karambit' && U.anchors.ring) {
    const ring = U.anchors.ring, inner = U.inner.children[0];
    if (!inner.userData.base) inner.userData.base = inner.position.clone();
    const b = inner.userData.base, c = Math.cos(m.spin || 0), sn = Math.sin(m.spin || 0), vx = b.x - ring[0], vy = b.y - ring[1];
    inner.position.set(ring[0] + vx * c - vy * sn, ring[1] + vx * sn + vy * c, b.z);
    inner.rotation.z = m.spin || 0;
  }
  if (U.parts?.bladeGroup) { U.parts.bladeGroup.rotation.z = m.blade || 0; U.parts.handleBGroup.rotation.z = m.hB || 0; }
}
export const KNIFE_INSPECT_TIME = { karambit: 4.2, butterfly: 4.6, bayonet: 3.9, tactical: 3.6 };
export function knifeMotion(kind, t, draw = false) {
  const m = { blade: 0, hB: 0, spin: 0, p: [0, 0, 0], r: [0, 0, 0], loose: 0, open: 0 };
  if (draw) {
    // draw: butterfly flips open, karambit spins once
    if (kind === 'butterfly') { m.blade = Math.PI + Math.PI * win(t, 0.05, 0.4); m.loose = hump(t, 0, 0.45) * 0.5; }
    else if (kind === 'karambit') { m.spin = Math.PI * 2 * win(t, 0.05, 0.45); m.open = hump(t, 0.02, 0.48) * 0.8; }
    else if (kind === 'bayonet') { m.r = [0, -Math.PI * 2 * win(t, 0.04, 0.4), 0]; m.loose = hump(t, 0, 0.44) * 0.7; }
    else { m.r = [Math.PI * 2 * win(t, 0.05, 0.42), 0, 0]; m.loose = hump(t, 0, 0.46) * 0.6; } // twirl round the blade
    return m;
  }
  if (kind === 'karambit') {
    const spins = [[0.3, 0.62], [0.62, 0.92], [0.92, 1.2]];
    for (const [a, b] of spins) m.spin += Math.PI * 2 * win(t, a, b);
    if (t > 1.2 && t < 1.45) m.spin += 0.35 * Math.sin(((t - 1.2) / 0.25) * Math.PI) * (1 - (t - 1.2) / 0.25); // catch overshoot
    m.open = Math.min(0.7, hump(t, 0.24, 1.26) * 1.4);
  } else if (kind === 'butterfly') {
    const F = [[0.3, 0.52], [0.74, 0.96], [0.98, 1.18], [1.4, 1.62]];
    for (const [a, b] of F) m.blade += Math.PI * win(t, a, b);
    m.hB = Math.PI * 2 * (win(t, 0.52, 0.74) - win(t, 1.18, 1.4));
    // aerial: let go, the knife turns once over the hand, catch
    const air = clamp((t - 1.66) / 0.42, 0, 1);
    if (air > 0 && air < 1) { m.r = [0, -Math.PI * 2 * inOut(air), 0]; m.p = [0, 0, -0.05 * Math.sin(air * Math.PI)]; }
    m.loose = 0.45 * hump(t, 0.25, 1.66);
    m.open = Math.min(1, hump(t, 1.6, 2.12) * 1.6);
  } else if (kind === 'tactical') {
    // a twirl in the fingers between showing the two sides
    m.r = [Math.PI * 2 * win(t, 1.3, 1.78), 0, 0];
    m.loose = 0.6 * hump(t, 1.22, 1.86);
  } else if (kind === 'bayonet') {
    const air = clamp((t - 1.4) / 0.86, 0, 1);
    if (air > 0 && air < 1) { const h = Math.sin(air * Math.PI) * 0.15; m.p = [0, 0, -h]; m.r = [0, -Math.PI * 2 * ease(air), 0]; }
    m.open = clamp(hump(t, 1.17, 2.42) * 1.8, 0, 1);
  }
  return m;
}
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const bell = (t, a, b) => (t < a || t > b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI));
const seg = (r, a, b) => smooth((r - a) / (b - a)); // 0 before a, 1 after b
// keyframe track: rows [t, v0, v1, ...] -> interpolated values (smoothstep between keys)
function track(K, r) {
  let i = 0; while (i < K.length - 2 && r > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], f = smooth((r - a[0]) / Math.max(1e-6, b[0] - a[0]));
  return a.slice(1).map((v, j) => v + (b[j + 1] - v) * f);
}
const V = (a) => new THREE.Vector3(...a);
function marker(parent, p, f, n) { const m = new THREE.Object3D(); m.position.set(...p); handFrame(V(f), V(n), m.quaternion); parent.add(m); return m; }

const SHOULDER = { R: new THREE.Vector3(), L: new THREE.Vector3() };
const POLE = { R: new THREE.Vector3(0.55, -1, 0.15), L: new THREE.Vector3(-0.55, -1, 0.15) };
// left hand resting just below the screen when it isn't on the weapon
const L_REST = { p: new THREE.Vector3(-0.17, -0.46, -0.2), f: new THREE.Vector3(0.25, 0.35, -0.9), n: new THREE.Vector3(0.9, 0.1, 0.2) };

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _f = new THREE.Vector3(), _n = new THREE.Vector3();
// recoil kick per shot (peak offsets: metres / radians) by weapon, then by type
const KICK = {
  ak47: { z: 0.026, y: 0.004, rx: 0.05, ry: 0.016, rz: 0.03 }, m4a1: { z: 0.02, y: 0.003, rx: 0.04, ry: 0.012, rz: 0.022 },
  famas: { z: 0.02, y: 0.003, rx: 0.038, ry: 0.012, rz: 0.02 }, mp9: { z: 0.016, y: 0.002, rx: 0.03, ry: 0.014, rz: 0.03 },
  glock: { z: 0.024, y: 0.006, rx: 0.08, ry: 0.012, rz: 0.03 }, usp: { z: 0.022, y: 0.005, rx: 0.075, ry: 0.01, rz: 0.025 },
  deagle: { z: 0.05, y: 0.012, rx: 0.2, ry: 0.025, rz: 0.06 }, awm: { z: 0.07, y: 0.01, rx: 0.12, ry: 0.02, rz: 0.05 },
};
const OMEGA = 16, DAMP = 2 * 0.62 * OMEGA; // spring: snappy, settles with a slight overshoot
const env4 = (r, a, b, c, d) => (r <= a || r >= d ? 0 : r < b ? smooth((r - a) / (b - a)) : r <= c ? 1 : 1 - smooth((r - c) / (d - c)));
const _p2 = new THREE.Vector3(), _f2 = new THREE.Vector3(), _n2 = new THREE.Vector3();

export class ViewModel {
  constructor(envMap) {
    this.scene = new THREE.Scene();
    this.scene.environment = envMap || null;
    this.scene.environmentIntensity = 0.6;
    this.cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x6b5a44, 1.3); this.scene.add(this.hemi);
    const key = this.keyLight = new THREE.DirectionalLight(0xfff1dd, 2.2); key.position.set(0.6, 1, 0.4); this.scene.add(key);
    const rim = this.rimLight = new THREE.DirectionalLight(0x9ec2ff, 0.8); rim.position.set(-1, 0.3, -0.5); this.scene.add(rim);
    this.lit = 1;
    // muzzle light: lights up the hands and gun for a frame when firing
    this.mLight = new THREE.PointLight(0xffb060, 0, 1.2, 2); this.mLight.position.set(0.1, -0.05, -0.75); this.scene.add(this.mLight);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.holder = new THREE.Group(); this.root.add(this.holder);
    this.weapon = null; this.key = '';
    this.anim = {}; this.time = 0; this.kick = 0; this.sway = { x: 0, y: 0 }; this.bob = 0;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeSpriteTexture('muzzle'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffffff }));
    this.flash.visible = false; this.flash.scale.setScalar(0.12);
    // brass: spent casings flick out of the ejection port
    const brass = new THREE.MeshStandardMaterial({ color: 0xd4a94e, metalness: 1, roughness: 0.3 });
    this.casings = [];
    for (let i = 0; i < 8; i++) {
      const g = new THREE.CylinderGeometry(0.0042, 0.0045, 0.03, 8); g.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(g, brass); m.visible = false; m.frustumCulled = false; this.scene.add(m);
      this.casings.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), t: 0, life: 0 });
    }
    this.ci = 0; this.ejectM = new THREE.Object3D();
    this.flashUntil = 0;
    this.rigged = hasFPArms();
    if (this.rigged) {
      this.armR = new FPArm('R', 'CT'); this.armL = new FPArm('L', 'CT');
      this.root.add(this.armR.root, this.armL.root);
    }
    this.arms = buildArms('CT');
    this.lOn = 1; // how much the left hand is on the weapon (smoothed)
    this.sp = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }; this.sv = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }; // recoil / landing springs
    this.tilt = 0; this.wasGround = true; this.airVy = 0;
  }
  // match the world: the key light comes from the sun's direction in view space and dims in shade
  setLighting(sunView, inSun, dt, sunCol, skyCol, groundCol) {
    this.lit += ((inSun ? 1 : 0) - this.lit) * Math.min(1, dt * 6);
    this.keyLight.position.copy(sunView).multiplyScalar(2);
    this.keyLight.intensity = 0.35 + this.lit * 2.9;
    if (sunCol) this.keyLight.color.copy(sunCol);
    this.hemi.intensity = 0.75 + (1 - this.lit) * 0.25;
    if (skyCol) this.hemi.color.copy(skyCol);
    if (groundCol) this.hemi.groundColor.copy(groundCol);
    this.rimLight.intensity = 0.45 + (1 - this.lit) * 0.35;
  }
  setTeam(team) {
    if (team === this.team) return;
    this.team = team;
    if (this.rigged) { this.armR.setTeam(team || 'CT'); this.armL.setTeam(team || 'CT'); }
    else { this.arms = buildArms(team === 'T' ? 'T' : 'CT'); this.key = ''; }
  }
  setWeapon(id, skin) {
    const key = id + '|' + JSON.stringify(skin || null) + (this.rigged ? '' : '|' + this.team);
    if (key === this.key) return false;
    this.key = key; this.weaponId = id;
    if (this.weapon) this.holder.remove(this.weapon);
    if (this.socket) this.holder.remove(this.socket);
    const w = buildWeapon(id, skin);
    const W = WEAPONS[id];
    const type = W.type === 'grenade' ? 'grenade' : W.type === 'bomb' ? 'bomb' : W.type;
    this.type = type; this.pose = POSE[type] || POSE.rifle;
    const U = w.userData;
    if (U.knifeKind && KNIFE_POSE[U.knifeKind]) this.pose = { ...this.pose, ...KNIFE_POSE[U.knifeKind] };
    this.U = U; this.parts = U.parts || {};
    this.mR = this.mL = this.mMag = null; this.socket = null; this.knifeKind = U.knifeKind || null;
    this.handR = HANDS.trigger; this.handL = HANDS.handguard;
    w.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    if (this.rigged) this.rig(w, id, type, U);
    else this.legacyArms(w, type, U);
    if (U.anchors?.muzzle && type !== 'knife' && U.inner) { this.flash.position.set(U.anchors.muzzle[0] + 0.02, U.anchors.muzzle[1], 0); U.inner.add(this.flash); }
    if (U.inner && !['knife', 'grenade', 'bomb'].includes(type)) {
      const A = U.anchors || {};
      const ex = A.bolt ? A.bolt[0] + 0.02 : A.slideRear ? A.slideRear[0] + 0.06 : (A.muzzle ? A.muzzle[0] * 0.25 : 0.05);
      const ey = A.bolt ? A.bolt[1] : A.slideRear ? A.slideRear[1] + 0.004 : 0.03;
      this.ejectM.position.set(ex, ey, 0.02); U.inner.add(this.ejectM);
      this.caseScale = type === 'pistol' ? 0.7 : type === 'sniper' ? 1.4 : 1;
    }
    this.weapon = w;
    if (!this.socket) this.holder.add(w);
    this.anim = { draw: this.time, drawDur: W.draw || 0.6 };
    this.pivotBase = U.inner ? U.inner.quaternion.clone() : null;
    if (this.parts.mag) this.magBase = this.parts.mag.position.clone();
    this.slideLocked = false;
    if (this.knifeKind) { this.knifeBase = { p: w.position.clone(), q: w.quaternion.clone() }; }
    return true;
  }
  rig(w, id, type, U) {
    const a = U.anchors || {};
    if (type === 'knife' || type === 'grenade') {
      // the hand is the anchor; the weapon sits in the fist
      this.socket = new THREE.Group(); this.socket.quaternion.copy(SOCKET_Q); this.holder.add(this.socket);
      this.mR = new THREE.Object3D(); this.socket.add(this.mR);
      this.socket.add(w);
      if (type === 'knife') {
        const h = KNIFE_HOLD[this.knifeKind] || KNIFE_HOLD.tactical;
        const x = V(h.x), y = V(h.y), z = new THREE.Vector3().crossVectors(x, y);
        w.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
        // undo the pivot's own +90° turn so profile axes map straight onto the socket
        w.quaternion.multiply(U.inner.quaternion.clone().invert());
        w.position.set(...h.off);
        this.handR = HANDS[h.hand || 'knife'];
      } else {
        w.position.set(0.0, -0.012, 0.0); w.rotation.set(0, 0, Math.PI / 2);
        this.handR = HANDS.grenade; this.graspR = new THREE.Vector3(0, -0.04, -0.06);
      }
      this.mL = null;
      return;
    }
    if (type === 'bomb') {
      const b = w;
      this.mR = marker(b, [0.085, -0.01, 0.02], [0.1, -0.2, -1], [-1, 0, 0]);
      this.mL = marker(b, [-0.085, -0.01, 0.02], [-0.1, -0.2, -1], [1, 0, 0]);
      this.handR = HANDS.box; this.handL = HANDS.box;
      return;
    }
    const inner = U.inner;
    const g = GRIP[id] || [0.25, 0, -0.015];
    const t = g[0];
    this.mR = marker(inner, [g[1], g[2], 0.0], [Math.cos(t), -Math.sin(t), 0], [0, -0.12, -1]);
    const s = a.support;
    if (a.pistol) {
      // support hand wraps over the shooting hand's fingers, thumb forward
      this.mL = marker(inner, [g[1] + 0.022, g[2] - 0.012, -0.03], [Math.cos(t) * 0.9, -Math.sin(t) - 0.25, 0.25], [0.05, 0.25, 1]);
      this.handL = HANDS.cup;
    } else {
      // support hand under the handguard, fingers around its far side
      this.mL = marker(inner, [s[0], s[1] + 0.002, -0.004], [0.3, -0.05, 0.95], [0.0, 1, 0.12]);
      this.handL = HANDS.handguard;
    }
    if (this.parts.mag) {
      const bb = new THREE.Box3().setFromBufferAttribute(this.parts.mag.geometry.attributes.position);
      const c = bb.getCenter(new THREE.Vector3());
      this.magCenter = c;
      this.mMag = marker(this.parts.mag, [c.x, Math.max(bb.min.y + 0.03, c.y - 0.02), -0.035], [0.2, -0.3, 0.9], [0, 0.3, 1]);
    }
    // charging handle / bolt knob and pistol slide: hands grab these during draws and reloads
    this.mBolt = this.mSlide = null;
    if (a.bolt && this.parts.bolt) {
      const [bx, by, bz] = a.bolt;
      const side = id === 'ak47' || id === 'famas' || a.boltAction;
      this.mBolt = side
        ? marker(this.parts.bolt, [bx - 0.005, by - 0.012, bz + 0.012], [0.3, 0.95, 0.05], [0, 0.05, -1])   // from below, pinching the knob on the right side
        : marker(this.parts.bolt, [bx - 0.01, by + 0.016, 0.005], [-0.15, 0.05, 1], [0.1, -1, 0]);           // over the top, hooking the rear handle
    }
    if (a.slideRear && this.parts.slide) this.mSlide = marker(this.parts.slide, [a.slideRear[0] + 0.012, a.slideRear[1] + 0.024, 0.004], [0.05, -0.3, 1], [0, -1, 0.05]);
  }
  legacyArms(w, type, U) {
    const inner = U.inner, a = U.anchors;
    if (type === 'knife') w.add(makeArm(this.arms, [0, -0.004, 0], [0.13, -0.2, 0.26], { grip: [0, 0, 1] }));
    else if (type === 'grenade') inner.add(makeArm(this.arms, [0, -0.02, 0], [-0.2, -0.22, 0.12], { grip: [0, 1, 0] }));
    else if (type !== 'bomb') {
      inner.add(makeArm(this.arms, [0, 0, 0.004], [-0.26, -0.21, 0.14], { grip: [0.3, 1, 0] }));
      const s = a.support;
      inner.add(makeArm(this.arms, [s[0], s[1] - 0.005, -0.012], [s[0] - 0.3, s[1] - 0.18, -0.17], { side: 'L', grip: [1, 0, 0] }));
    }
  }
  fire(empty = false) {
    this.flashUntil = this.time + 0.04; this.flash.material.rotation = Math.random() * 6; this.flash.scale.setScalar(0.12 + Math.random() * 0.08); this.flash.material.color.setScalar(2.2 + Math.random());
    this.anim.inspect = null;
    if (this.type === 'knife' || this.type === 'grenade' || this.type === 'bomb') return;
    // spring impulse = peak * omega
    const K = KICK[this.weaponId] || KICK.m4a1, w = OMEGA, r = Math.random;
    this.sv.z += K.z * w * (0.9 + 0.2 * r()); this.sv.y += K.y * w; this.sv.rx += K.rx * w * (0.85 + 0.3 * r());
    this.sv.ry += (r() - 0.5) * 2 * K.ry * w; this.sv.rz += (r() - 0.5) * 2 * K.rz * w;
    if (this.parts.slide) { this.anim.slide = this.time; if (empty) this.slideLocked = true; }
    if (this.weaponId === 'ak47') this.anim.boltKick = this.time;
    if (this.U.anchors?.boltAction && !empty) this.anim.bolt = { t0: this.time + 0.14, dur: 0.95 };
    if (!this.U.anchors?.boltAction) this.eject();
  }
  eject() {
    if (!this.ejectM.parent) return;
    const c = this.casings[this.ci++ % this.casings.length];
    this.holder.updateWorldMatrix(true, true);
    this.ejectM.getWorldPosition(c.m.position);
    c.m.quaternion.setFromEuler(new THREE.Euler(Math.random(), Math.random() * 0.5, Math.random() * 0.4));
    c.m.scale.setScalar(this.caseScale || 1);
    const r = Math.random;
    c.v.set(0.7 + r() * 0.35, 0.55 + r() * 0.35, 0.1 + r() * 0.2);
    c.w.set((r() - 0.5) * 30, (r() - 0.5) * 20, 18 + r() * 14);
    c.t = 0; c.life = 0.55; c.m.visible = true;
  }
  reload(dur) { this.anim.reload = { t0: this.time, dur }; this.anim.inspect = null; this.anim.bolt = null; }
  inspect() {
    if (this.anim.reload || this.time - this.anim.draw < this.anim.drawDur * 0.7) return;
    if (this.anim.inspect && this.time - this.anim.inspect.t0 < 0.4) return;
    const dur = this.type === 'knife' ? ({ karambit: 4.2, butterfly: 4.6, bayonet: 3.9 }[this.knifeKind] || 3.6) : this.type === 'grenade' || this.type === 'bomb' ? 2.6 : this.type === 'pistol' ? 3.8 : 4.6;
    this.anim.inspect = { t0: this.time, dur };
  }
  knife(stab) { if (!stab) this.swingSide = -(this.swingSide || -1); this.anim.knife = { t0: this.time, stab, side: this.swingSide || 1 }; this.anim.inspect = null; }
  throwG() { this.anim.throw = { t0: this.time }; }
  get inspecting() { return !!this.anim.inspect; }

  update(dt, st) {
    this.time += dt;
    const t = this.time, A = this.anim, P = this.pose || POSE.rifle;
    this.root.visible = !st.hidden;
    if (!this.weapon) return;
    let px = P.pos[0], py = P.pos[1], pz = P.pos[2], rx = P.rot[0], ry = P.rot[1], rz = P.rot[2];
    const isGun = !['knife', 'grenade', 'bomb'].includes(this.type);
    // ---- movement: figure-eight bob that rolls with each step, lean into strafes, breathing
    const speed = st.onGround ? st.speed : 0;
    this.bob += dt * speed * 1.45;
    const bk = st.bobOn ? clamp(speed / 5.5, 0, 1) : 0;
    px += Math.sin(this.bob) * 0.008 * bk; py += -Math.abs(Math.cos(this.bob)) * 0.01 * bk;
    rz += Math.sin(this.bob) * 0.016 * bk; ry += Math.sin(this.bob) * 0.008 * bk;
    py += Math.sin(t * 1.6) * 0.0016; rx += Math.sin(t * 1.15) * 0.004; ry += Math.sin(t * 0.8) * 0.003;
    this.tilt += (clamp(-(st.side || 0) * 0.011, -0.065, 0.065) - this.tilt) * Math.min(1, dt * 6);
    rz += this.tilt; px += this.tilt * 0.12;
    this.sway.x += (clamp(-st.mdx * 0.00028, -0.03, 0.03) - this.sway.x) * Math.min(1, dt * 9);
    this.sway.y += (clamp(st.mdy * 0.00028, -0.03, 0.03) - this.sway.y) * Math.min(1, dt * 9);
    px += this.sway.x; py += this.sway.y; ry += this.sway.x * 1.5; rx += this.sway.y * 1.2; rz += this.sway.x * 0.6;
    // jump / land: gun floats up in the air, dips on landing (harder fall = bigger dip)
    if (!st.onGround) { py += 0.01; rx -= 0.03; this.airVy = Math.min(this.airVy, st.vy || 0); }
    else if (!this.wasGround) { const k = clamp(-this.airVy / 9, 0.15, 1); this.sv.y -= 0.028 * k * OMEGA; this.sv.rx -= 0.05 * k * OMEGA; this.airVy = 0; }
    this.wasGround = !!st.onGround;
    py -= st.crouch * 0.01; rz += st.crouch * 0.05; px -= st.crouch * 0.006;
    // ---- springs (recoil, landing)
    const step = Math.min(dt, 1 / 30);
    for (const k of ['x', 'y', 'z', 'rx', 'ry', 'rz']) { this.sv[k] += (-OMEGA * OMEGA * this.sp[k] - DAMP * this.sv[k]) * step; this.sp[k] += this.sv[k] * step; }
    px += this.sp.x; py += this.sp.y; pz += this.sp.z; rx += this.sp.rx; ry += this.sp.ry; rz += this.sp.rz;
    // ---- moving parts + hand overrides
    let lOn = 1, handR = this.handR, handL = this.handL;
    let overL = null, overR = null;       // { m: marker, w: weight, hand }
    let boltX = 0, boltRot = 0, slideX = 0;
    const travel = this.U.anchors?.boltTravel || 0.05;
    // pistol slide: blowback on every shot, locked back when empty
    if (this.parts.slide && A.slide != null) { const u = (t - A.slide) / 0.09; if (u < 1) slideX = -0.024 * (u < 0.3 ? u / 0.3 : 1 - smooth((u - 0.3) / 0.7)); }
    if (this.slideLocked) slideX = -0.024;
    if (A.boltKick != null) { const u = (t - A.boltKick) / 0.07; if (u < 1) boltX = -travel * 0.9 * (u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65); }
    // ---- draw: up from below; rifles pull the charging handle, pistols rack the slide
    const dp = (t - A.draw) / A.drawDur;
    if (dp < 1) {
      const e = 1 - ease(Math.min(1, dp / 0.6));
      rx -= 1.0 * e; py -= 0.13 * e; rz += 0.4 * e; px += 0.02 * e; ry -= 0.15 * e;
      if (isGun) {
        lOn = seg(dp, 0.25, 0.5);
        if (this.mBolt && !this.U.anchors.boltAction) {
          const g = env4(dp, 0.42, 0.52, 0.74, 0.86); overL = { m: this.mBolt, w: g, hand: HANDS.pinch };
          boltX = -travel * (seg(dp, 0.53, 0.64) - seg(dp, 0.66, 0.7));
          const snap = bell(dp, 0.66, 0.74); rz -= 0.05 * snap; py += 0.006 * snap;
        } else if (this.mSlide) {
          const g = env4(dp, 0.38, 0.5, 0.7, 0.82); overL = { m: this.mSlide, w: g, hand: HANDS.rack };
          slideX = -0.026 * (seg(dp, 0.5, 0.6) - seg(dp, 0.63, 0.66));
          rz += 0.12 * env4(dp, 0.4, 0.5, 0.7, 0.85); rx += 0.06 * bell(dp, 0.5, 0.62);
        }
        if (this.U.anchors.boltAction && dp > 0.35) A.bolt = A.bolt || { t0: A.draw + A.drawDur * 0.35, dur: A.drawDur * 0.65 };
      }
    }
    // ---- reload
    if (A.reload) {
      const r = (t - A.reload.t0) / A.reload.dur, dur = A.reload.dur;
      if (r >= 1) { A.reload = null; this.slideLocked = false; if (this.parts.mag) { this.parts.mag.position.copy(this.magBase); this.parts.mag.rotation.z = 0; this.parts.mag.visible = true; } }
      else if (this.type === 'pistol') this.reloadPistol(r, dur, (o) => { px += o.px || 0; py += o.py || 0; rx += o.rx || 0; ry += o.ry || 0; rz += o.rz || 0; lOn = o.lOn; overL = o.overL; if (o.slideX != null) slideX = o.slideX; });
      else this.reloadRifle(r, dur, travel, (o) => { px += o.px || 0; py += o.py || 0; rx += o.rx || 0; ry += o.ry || 0; rz += o.rz || 0; lOn = o.lOn; overL = o.overL; if (o.boltX != null) boltX = o.boltX; if (o.bolt) A.bolt = A.bolt || o.bolt; });
    }
    // ---- bolt action (AWM): right hand works the bolt after each shot
    if (A.bolt) {
      const u = (t - A.bolt.t0) / A.bolt.dur;
      if (u >= 1) A.bolt = null;
      else if (u > 0 && this.mBolt) {
        overR = { m: this.mBolt, w: env4(u, 0, 0.16, 0.8, 1), hand: HANDS.pinch };
        const lift = seg(u, 0.16, 0.3) - seg(u, 0.64, 0.78);
        boltRot = -1.15 * lift;
        boltX = -travel * (seg(u, 0.3, 0.45) - seg(u, 0.48, 0.62));
        if (u > 0.43 && !A.bolt.ejected && !A.reload) { A.bolt.ejected = true; this.eject(); }
        const e = env4(u, 0, 0.15, 0.8, 1);
        rz += 0.16 * e; ry -= 0.05 * e; rx += 0.03 * e + 0.03 * bell(u, 0.3, 0.45); py -= 0.01 * e;
      }
    }
    // ---- knife: alternating slashes, wind-up stab
    if (A.knife) {
      const K = A.knife, r = (t - K.t0) / (K.stab ? 0.62 : 0.42);
      if (r >= 1) A.knife = null;
      else if (K.stab) {
        const wind = env4(r, 0, 0.22, 0.26, 0.34), thrust = env4(r, 0.24, 0.38, 0.5, 0.95);
        pz += 0.04 * wind - 0.17 * thrust; rx += 0.18 * wind - 0.38 * thrust; py += 0.012 * wind + 0.02 * thrust; ry += 0.1 * thrust;
        handR = mixHands(handR, HANDS.fist, thrust);
      } else {
        const sd = K.side, wind = env4(r, 0, 0.18, 0.2, 0.32), arc = r < 0.18 ? 0 : smooth((r - 0.18) / 0.32), back = env4(r, 0.18, 0.4, 0.55, 1);
        ry += sd * (0.35 * wind + (0.6 - 1.5 * arc) * back); rz += sd * (0.3 * wind - 0.9 * back * Math.sin(arc * Math.PI)); px += sd * (0.03 * wind + (0.02 - 0.08 * arc) * back);
        py += 0.03 * back * Math.sin(arc * Math.PI); pz -= 0.05 * back; rx -= 0.2 * back * Math.sin(arc * Math.PI);
      }
    }
    if (A.throw) {
      const r = (t - A.throw.t0) / 0.4;
      if (r >= 1) A.throw = null; else { pz -= 0.25 * ease(r); py += 0.1 * Math.sin(r * Math.PI); rx += 0.6 * r; handR = mixHands(handR, HANDS.open, seg(r, 0.25, 0.45)); }
    }
    this._parts = { boltX, boltRot, slideX }; this._overL = overL; this._overR = overR;
    // inspect
    const kn = { p: [0, 0, 0], r: [0, 0, 0], blade: 0, hB: 0, spin: 0 };
    if (this.knifeKind && dp < 1 && !A.inspect) {
      const m = knifeMotion(this.knifeKind, (t - A.draw), true);
      Object.assign(kn, { blade: m.blade, hB: m.hB, spin: m.spin, r: m.r });
      if (m.open) handR = mixHands(handR, { ...HANDS.open, index: HANDS.ring.index }, m.open);
      if (m.loose) handR = mixHands(handR, HANDS.relaxed, m.loose);
    }
    let absQ = null, absP = null;
    if (A.inspect) {
      const r = (t - A.inspect.t0) / A.inspect.dur;
      if (r >= 1) A.inspect = null;
      else if (this.type === 'knife') {
        const o = this.knifeInspect(r, kn);
        // absolute hand pose from the key frames (blended with the idle pose at both ends)
        const keys = KNIFE_KEYS[this.knifeKind] || KNIFE_KEYS.tactical;
        let i = 0; while (i < keys.length - 2 && r > keys[i + 1].t) i++;
        const a = keys[i], b = keys[i + 1], f = smooth((r - a.t) / (b.t - a.t));
        const idleQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(P.rot[0], P.rot[1], P.rot[2]));
        const idleP = new THREE.Vector3(P.pos[0], P.pos[1], P.pos[2]);
        const qa = a.f ? handFrame(V(a.f), V(a.n), new THREE.Quaternion()).multiply(SOCKET_QI) : idleQ;
        const qb = b.f ? handFrame(V(b.f), V(b.n), new THREE.Quaternion()).multiply(SOCKET_QI) : idleQ;
        absQ = qa.clone().slerp(qb, f);
        absP = (a.p ? V(a.p) : idleP.clone()).lerp(b.p ? V(b.p) : idleP, f);
        absQ.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(o[3], o[4], o[5])));
        absP.add(new THREE.Vector3(o[0], o[1], o[2]));
        if (o.hand) handR = o.hand;
      } else if (GUN_KEYS[this.type]) {
        // the gun turns about its own middle: keys give the centre's position and the gun's facing
        const keys = GUN_KEYS[this.type];
        let i = 0; while (i < keys.length - 2 && r > keys[i + 1].t) i++;
        const a = keys[i], b = keys[i + 1], f = smooth((r - a.t) / (b.t - a.t));
        const C = new THREE.Vector3(...PIVOT[this.type]).multiplyScalar(P.s || 1);
        const idleQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(P.rot[0], P.rot[1], P.rot[2]));
        const idleC = C.clone().applyQuaternion(idleQ).add(new THREE.Vector3(...P.pos));
        const qa = a.m ? gunQ(a.m, a.u) : idleQ, qb = b.m ? gunQ(b.m, b.u) : idleQ;
        absQ = qa.clone().slerp(qb, f);
        const cen = (a.c ? V(a.c) : idleC.clone()).lerp(b.c ? V(b.c) : idleC, f);
        absP = cen.sub(C.clone().applyQuaternion(absQ));
        lOn = a.l + (b.l - a.l) * f;
      } else {
        const o = this.gunInspect(r);
        px += o[0]; py += o[1]; pz += o[2]; rx += o[3]; ry += o[4]; rz += o[5];
        if (o.lOn != null) lOn = o.lOn;
      }
    }
    // knife pieces: offset/rotate the knife in the fist, butterfly blade + handle
    if (this.knifeKind && this.knifeBase) {
      const w = this.weapon;
      w.position.copy(this.knifeBase.p).add(_p.set(kn.p[0], kn.p[1], kn.p[2]));
      w.quaternion.setFromEuler(new THREE.Euler(kn.r[0], kn.r[1], kn.r[2], 'XYZ')).multiply(this.knifeBase.q);
      applyKnifeParts(this.U, kn);
    }
    if (absQ) {
      // keep bob/sway/kick on top of the inspect pose
      this.holder.position.copy(absP).add(_p.set(px - P.pos[0], py - P.pos[1], pz - P.pos[2]));
      this.holder.quaternion.copy(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx - P.rot[0], ry - P.rot[1], rz - P.rot[2]))).multiply(absQ);
    } else {
      this.holder.position.set(px, py, pz);
      this.holder.rotation.set(rx, ry, rz);
    }
    this.holder.scale.setScalar(P.s || 1);
    for (const c of this.casings) {
      if (!c.m.visible) continue;
      c.t += dt; if (c.t > c.life) { c.m.visible = false; continue; }
      c.v.y -= 4.2 * dt; c.m.position.addScaledVector(c.v, dt);
      c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt; c.m.rotation.z += c.w.z * dt;
    }
    this.flash.visible = t < this.flashUntil;
    this.mLight.intensity = this.flash.visible && this.type !== 'knife' ? 4 : 0;
    if (this.flash.visible) this.flash.getWorldPosition(this.mLight.position);
    const PP = this._parts;
    if (this.parts.slide) { this.parts.slide.position.x = PP.slideX; if (this.parts.slidem) this.parts.slidem.position.x = PP.slideX; }
    if (this.parts.bolt) {
      const by = this.U.anchors.bolt?.[1] || 0, a = PP.boltRot;
      this.parts.bolt.rotation.x = a;
      this.parts.bolt.position.set(PP.boltX, by - by * Math.cos(a), -by * Math.sin(a));
    }
    if (this.rigged) this.solveArms(dt, lOn, handR, handL, this._overL || null, this._overR || null);
  }

  solveArms(dt, lOnTarget, handR, handL, overL, overR) {
    this.root.updateMatrixWorld(true);
    const sh = (this.pose || POSE.rifle).sh;
    SHOULDER.R.set(...sh.R); SHOULDER.L.set(...sh.L);
    const R = this.armR, L = this.armL;
    const blendTo = (m, w) => {
      m.getWorldPosition(_p2); m.getWorldQuaternion(_q);
      _f2.set(0, 0, -1).applyQuaternion(_q); _n2.set(0, -1, 0).applyQuaternion(_q);
      _p.lerp(_p2, w); _f.lerp(_f2, w).normalize(); _n.lerp(_n2, w).normalize();
    };
    // right hand: on the grip, or working the bolt
    if (this.mR) {
      R.root.visible = true;
      this.mR.getWorldPosition(_p); this.mR.getWorldQuaternion(_q);
      _f.set(0, 0, -1).applyQuaternion(_q); _n.set(0, -1, 0).applyQuaternion(_q);
      let hand = handR;
      if (overR?.w > 0) { blendTo(overR.m, overR.w); hand = mixHands(handR, overR.hand, overR.w); }
      R.solve(_p, _f, _n, SHOULDER.R, POLE.R, this.graspR && !(overR?.w > 0) ? { grasp: this.graspR } : {});
      R.setFingers(hand);
    } else R.root.visible = false;
    // left hand: its grip on the weapon / resting below the screen, or a magazine, slide or charging handle
    const want = this.mL ? lOnTarget : 0;
    this.lOn += (want - this.lOn) * Math.min(1, dt * 10);
    if (Math.abs(want - this.lOn) < 0.002 || dt === 0.0001) this.lOn = want;
    const on = this.lOn, ow = overL?.w || 0;
    if (on < 0.02 && ow < 0.02) { L.root.visible = false; return; }
    L.root.visible = true;
    _p.copy(L_REST.p); _f.copy(L_REST.f); _n.copy(L_REST.n);
    if (this.mL && on > 0) blendTo(this.mL, on);
    let hand = mixHands(HANDS.relaxed, handL, on);
    if (ow > 0) { blendTo(overL.m, ow); hand = mixHands(hand, overL.hand, ow); }
    L.solve(_p, _f, _n, SHOULDER.L, POLE.L);
    L.setFingers(hand);
  }

  // ---------------------------------------------------------------- reloads
  // magazine: the old one is pulled (or dropped) and falls away tumbling, a new one comes up in the left hand
  magPose(pos, rotZ, visible) { const m = this.parts.mag; if (!m) return; m.position.set(this.magBase.x + pos[0], this.magBase.y + pos[1], this.magBase.z + (pos[2] || 0)); m.rotation.z = rotZ; m.visible = visible; }
  reloadRifle(r, dur, travel, out) {
    const o = {};
    const env = env4(r, 0, 0.12, 0.86, 1);
    // cant the gun so the magazine well turns toward you, muzzle up and in
    o.rz = -0.55 * env; o.rx = 0.2 * env; o.ry = 0.22 * env; o.py = -0.005 * env; o.px = -0.05 * env; o.pz = 0;
    o.lOn = 1 - env4(r, 0.05, 0.12, 0.9, 0.97);
    const ak = this.weaponId === 'ak47';
    if (this.parts.mag && this.mMag) {
      let grab = 0;
      if (r < 0.3) {
        grab = env4(r, 0.07, 0.15, 0.27, 0.31);
        const pull = seg(r, 0.16, 0.28);
        this.magPose([-0.015 * pull, -0.07 * pull], (ak ? -0.25 : -0.08) * pull, true);
      } else if (r < 0.42) {
        const tau = (r - 0.28) * dur; // seconds since let go
        this.magPose([-0.015 - 0.05 * tau, -0.07 - 4.9 * tau * tau], (ak ? -0.25 : -0.08) - 3.5 * tau, tau < 0.32);
      } else {
        grab = env4(r, 0.42, 0.48, 0.66, 0.72);
        const up = seg(r, 0.42, 0.56), ins = seg(r, 0.56, 0.66);
        this.magPose([-0.012 * (1 - ins), -0.24 + 0.17 * up + 0.07 * ins], (ak ? -0.22 : -0.06) * (1 - ins), true);
        const slap = bell(r, 0.65, 0.72); o.py += 0.012 * slap; o.rx -= 0.04 * slap;
      }
      o.overL = grab > 0 ? { m: this.mMag, w: grab, hand: HANDS.mag } : null;
    }
    if (this.mBolt && !this.U.anchors.boltAction) {
      // charge the gun: left hand to the handle, pull, let it snap forward
      const g = env4(r, 0.72, 0.78, 0.87, 0.92);
      if (g > 0) o.overL = { m: this.mBolt, w: g, hand: HANDS.pinch };
      o.boltX = -travel * (seg(r, 0.79, 0.84) - seg(r, 0.855, 0.875));
      const snap = bell(r, 0.855, 0.9); o.rz -= 0.06 * snap; o.py += 0.006 * snap;
    }
    if (this.U.anchors.boltAction && r > 0.72) o.bolt = { t0: this.time - (r - 0.72) * dur, dur: 0.26 * dur };
    out(o);
  }
  reloadPistol(r, dur, out) {
    const o = {};
    const env = env4(r, 0, 0.1, 0.86, 1);
    o.rz = -0.45 * env; o.rx = 0.18 * env; o.ry = 0.2 * env; o.py = 0.005 * env; o.px = -0.03 * env;
    o.lOn = 1 - env4(r, 0.03, 0.1, 0.88, 0.96);
    if (this.parts.mag && this.mMag) {
      let grab = 0;
      if (r < 0.36) {
        // mag release: it drops straight out of the grip
        const tau = Math.max(0, (r - 0.1) * dur);
        this.magPose([-0.01 * tau, -0.01 * Math.min(1, tau * 20) - 4.9 * tau * tau], -2.5 * tau, r < 0.1 || tau < 0.35);
      } else {
        grab = env4(r, 0.36, 0.44, 0.6, 0.66);
        const up = seg(r, 0.36, 0.5), ins = seg(r, 0.5, 0.6);
        this.magPose([0, -0.2 + 0.15 * up + 0.05 * ins], 0, true);
        const bump = bell(r, 0.59, 0.66); o.py += 0.01 * bump; o.rx -= 0.05 * bump;
      }
      o.overL = grab > 0 ? { m: this.mMag, w: grab, hand: HANDS.mag } : null;
    }
    if (this.mSlide && this.slideLocked) {
      // slide was locked back: rack it forward over the top
      const g = env4(r, 0.66, 0.72, 0.82, 0.88);
      if (g > 0) o.overL = { m: this.mSlide, w: g, hand: HANDS.rack };
      o.slideX = -0.024 - 0.006 * seg(r, 0.72, 0.77) + 0.03 * seg(r, 0.78, 0.8);
      const snap = bell(r, 0.78, 0.86); o.rz += 0.05 * snap; o.rx += 0.04 * snap;
    }
    out(o);
  }

  // ---------------------------------------------------------------- inspects
  gunInspect(r) {
    let K, lt;
    if (this.type === 'pistol') {
      // let go with the support hand, turn the pistol to show its right side, then roll it to show the left
      K = [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.035, 0.045, 0.02, 0.15, -0.95, 0.15], [0.4, -0.03, 0.05, 0.02, 0.1, -1.05, 0.1],
        [0.55, -0.025, 0.055, 0.0, 0.25, -0.55, -1.45], [0.8, -0.025, 0.05, 0.0, 0.2, -0.6, -1.55], [1, 0, 0, 0, 0, 0, 0]];
      lt = [[0, 1], [0.1, 0], [0.88, 0], [1, 1]];
    } else if (this.type === 'grenade' || this.type === 'bomb') {
      K = [[0, 0, 0, 0, 0, 0, 0], [0.3, -0.05, 0.05, 0.03, 0.3, -0.6, 0.4], [0.7, -0.05, 0.05, 0.03, 0.2, 0.6, -0.4], [1, 0, 0, 0, 0, 0, 0]];
      lt = [[0, 1], [1, 1]];
    } else {
      // rifles: lift and turn to the right side, tilt the top toward you, roll to the left side, settle
      K = [[0, 0, 0, 0, 0, 0, 0], [0.13, -0.06, 0.045, -0.06, 0.12, -0.8, 0.2], [0.36, -0.055, 0.05, -0.06, 0.06, -0.92, 0.12],
        [0.47, -0.05, 0.06, -0.05, 0.45, -0.4, -0.25], [0.62, -0.05, 0.06, -0.05, -0.05, -0.5, -1.3], [0.82, -0.05, 0.055, -0.05, -0.02, -0.58, -1.38], [1, 0, 0, 0, 0, 0, 0]];
      lt = [[0, 1], [0.42, 1], [0.5, 0], [0.86, 0], [0.96, 1], [1, 1]];
    }
    const o = track(K, r);
    o.lOn = track(lt, r)[0];
    return o;
  }

  // knife inspects: wrist accents (returned) + the knife's motion in the fist (written to kn)
  knifeInspect(r, kn) {
    const kind = this.knifeKind, t = r * (this.anim.inspect?.dur || 4);
    const m = knifeMotion(kind, t);
    Object.assign(kn, { blade: m.blade, hB: m.hB, spin: m.spin, p: m.p, r: m.r });
    const o = [0, 0, 0, 0, 0, 0];
    let hand = kind === 'karambit' ? HANDS.ring : HANDS.knife;
    if (kind === 'karambit') {
      // the hand pumps down with each spin, wrist rolls with the momentum
      for (const [a, b] of [[0.3, 0.62], [0.62, 0.92], [0.92, 1.2]]) { const h = hump(t, a, b); o[1] -= 0.012 * h; o[3] += 0.12 * h; }
      o[5] += 0.08 * hump(t, 1.2, 1.5);
      hand = mixHands(HANDS.ring, { ...HANDS.open, index: HANDS.ring.index, thumb: [0.3, 0.2, 0.1] }, m.open);
    } else if (kind === 'butterfly') {
      // a wrist snap on every flip
      o[5] += 0.24 * (hump(t, 0.3, 0.52) - hump(t, 0.74, 0.96) + hump(t, 0.98, 1.18) - hump(t, 1.4, 1.62));
      o[3] += 0.1 * (hump(t, 0.52, 0.74) - hump(t, 1.18, 1.4));
      o[1] += 0.015 * hump(t, 1.62, 1.75) - 0.02 * hump(t, 2.02, 2.2); // flick up for the aerial, give on the catch
      hand = mixHands(mixHands(HANDS.knife, HANDS.relaxed, m.loose), HANDS.open, m.open);
    } else if (kind === 'bayonet') {
      o[1] -= 0.02 * hump(t, 1.17, 1.48) - 0.015 * hump(t, 2.18, 2.5);
      hand = mixHands(HANDS.knife, HANDS.open, m.open);
    } else { o[5] += 0.08 * Math.sin(r * Math.PI * 2) * hump(r, 0.15, 0.85); hand = mixHands(HANDS.knife, HANDS.relaxed, m.loose); }
    o.hand = hand;
    return o;
  }
}
