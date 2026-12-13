// First-person arms made in Blender (tools/blender_fp_arms.py): sleeve + glove with a bone per finger joint.
// Each frame the viewmodel tells an arm where the hand should grasp (a point + hand direction + palm
// direction); two-bone IK places the elbow, and the fingers curl around the grip.
// Rest pose of the model (glTF space): arm points -Z, palm faces -Y, thumb on the -X side (right hand).
// The left arm is the same model mirrored on X.
import * as THREE from 'three';
import { clone as cloneSkinned } from '../../vendor/addons/SkeletonUtils.js';

let SRC = null;
export function setFPArmsSource(scene) { SRC = scene; }
export const hasFPArms = () => !!SRC;

export const ARM_COLORS = {
  CT: { sleeve: 0x2b4361, cuff: 0x1e2f45, glove: 0x16181c, pad: 0x2b3038 },
  T: { sleeve: 0x6f5b3d, cuff: 0x4e3f2a, glove: 0x2a2018, pad: 0x3c3024 },
  FFA: { sleeve: 0x44484f, cuff: 0x2f3237, glove: 0x18191c, pad: 0x2c2f35 },
};
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
const ALL = ['upperarm', 'forearm', 'hand', ...FINGERS.flatMap((f) => [f + 1, f + 2, f + 3]), 'thumb1', 'thumb2', 'thumb3'];
// where the centre of a closed fist's grasp sits, relative to the wrist, in the rest hand frame
const GRASP = new THREE.Vector3(0, -0.031, -0.058);

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// quaternion for a frame whose -Z = fwd and -Y = palm (palm normal); fwd/palm need not be exactly orthogonal
export function handFrame(fwd, palm, out = new THREE.Quaternion()) {
  const zd = _v1.copy(fwd).normalize().negate();
  const yd = _v2.copy(palm).normalize().negate();
  yd.addScaledVector(zd, -yd.dot(zd)).normalize();
  const xd = _v3.crossVectors(yd, zd).normalize();
  _m.makeBasis(xd, yd, zd);
  return out.setFromRotationMatrix(_m);
}

export class FPArm {
  constructor(side = 'R', team = 'CT') {
    this.side = side;
    this.root = new THREE.Group();
    this.model = cloneSkinned(SRC);
    this.root.add(this.model);
    this.bones = {}; this.mats = {};
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isMesh) {
        o.frustumCulled = false;
        const list = Array.isArray(o.material) ? o.material : [o.material];
        const cl = list.map((m) => { const c = m.clone(); this.mats[m.name] = c; return c; });
        o.material = Array.isArray(o.material) ? cl : cl[0];
      }
    });
    this.setTeam(team);
    // rest data (model space = root's local space)
    this.rest = {}; this.restMQ = {};
    for (const n of ALL) { const b = this.bones[n]; if (b) { this.rest[n] = b.quaternion.clone(); } }
    for (const n of ALL) if (this.bones[n]) this.restMQ[n] = this.modelQuat(this.bones[n]).clone();
    const S = this.modelPos(this.bones.upperarm), E = this.modelPos(this.bones.forearm), W = this.modelPos(this.bones.hand);
    this.la = S.distanceTo(E); this.lb = E.distanceTo(W);
    // finger flex axes: rotate each finger toward the palm (-Y). axis = dir x palm, kept in each bone's local frame
    const palm = new THREE.Vector3(0, -1, 0);
    this.flex = {};
    for (const f of FINGERS) {
      for (let i = 1; i <= 3; i++) {
        const b = this.bones[f + i]; if (!b) continue;
        const head = this.modelPos(b);
        const next = this.bones[f + (i + 1)] ? this.modelPos(this.bones[f + (i + 1)]) : null;
        const dir = next ? next.sub(head).normalize() : head.clone().sub(this.modelPos(this.bones[f + (i - 1)])).normalize();
        const ax = new THREE.Vector3().crossVectors(dir, palm).normalize();
        this.flex[f + i] = ax.applyQuaternion(this.restMQ[f + i].clone().invert());
      }
      // sideways spread axis (around the palm normal) for the first joint
      this.flex[f + 'S'] = palm.clone().applyQuaternion(this.restMQ[f + 1].clone().invert());
    }
    // thumb: flex curls it across the palm toward the little finger; "opp" swings it under the palm
    const t1 = this.modelPos(this.bones.thumb1), t2 = this.modelPos(this.bones.thumb2), t3 = this.modelPos(this.bones.thumb3);
    const td = t2.clone().sub(t1).normalize();
    const across = new THREE.Vector3(0.75, -0.65, 0).normalize();
    const tax = new THREE.Vector3().crossVectors(td, across).normalize();
    for (let i = 1; i <= 3; i++) this.flex['thumb' + i] = tax.clone().applyQuaternion(this.restMQ['thumb' + i].clone().invert());
    this.flex.thumbO = new THREE.Vector3(0, 0, -1).applyQuaternion(this.restMQ.thumb1.clone().invert());
    void t3;
    if (side === 'L') this.root.scale.x = -1;
    this.pose = null;
  }
  setTeam(team) {
    const c = ARM_COLORS[team] || ARM_COLORS.CT;
    for (const [k, v] of Object.entries(c)) if (this.mats[k]) this.mats[k].color.setHex(v);
    if (this.mats.glove) { this.mats.glove.roughness = 0.75; }
  }
  modelMatrix(o, out = new THREE.Matrix4()) {
    out.identity();
    for (let p = o; p && p !== this.root; p = p.parent) { p.updateMatrix(); out.premultiply(p.matrix); }
    return out;
  }
  modelPos(o) { return new THREE.Vector3().setFromMatrixPosition(this.modelMatrix(o, _m2)); }
  modelQuat(o, out = new THREE.Quaternion()) {
    out.identity();
    for (let p = o; p && p !== this.root; p = p.parent) out.premultiply(p.quaternion);
    return out;
  }
  // Set a bone's model-space orientation.
  setModelQuat(bone, q) {
    this.modelQuat(bone.parent, _q3).invert();
    bone.quaternion.copy(_q3.multiply(q));
  }

  // grasp: world (viewmodel scene) position of the grasp centre; fwd/palm: world directions.
  // shoulder: world position of the shoulder. pole: world direction the elbow should point to.
  solve(grasp, fwd, palm, shoulder, pole, opts = {}) {
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    const inv = _m2.copy(this.root.matrixWorld).invert();
    const G = _v4.copy(grasp).applyMatrix4(inv);
    const f = new THREE.Vector3().copy(fwd).transformDirection(inv);
    const n = new THREE.Vector3().copy(palm).transformDirection(inv);
    const S = new THREE.Vector3().copy(shoulder).applyMatrix4(inv);
    const P = new THREE.Vector3().copy(pole).transformDirection(inv);
    // hand orientation (rest frame -> target frame) and wrist position
    const R = handFrame(f, n, new THREE.Quaternion());
    const gripOff = (opts.grasp || GRASP).clone().applyQuaternion(R);
    const T = G.clone().sub(gripOff);
    // two-bone IK
    const la = this.la, lb = this.lb;
    const st = T.clone().sub(S);
    let d = st.length();
    d = Math.min(Math.max(d, Math.abs(la - lb) + 1e-3), la + lb - 1e-3);
    const dir = st.normalize();
    const cosA = (la * la + d * d - lb * lb) / (2 * la * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const pp = P.clone().addScaledVector(dir, -P.dot(dir)).normalize();
    const E = S.clone().addScaledVector(dir, la * cosA).addScaledVector(pp, la * sinA);
    const Tr = S.clone().addScaledVector(dir, d);
    // shoulder position
    const parentM = this.modelMatrix(B.upperarm.parent, new THREE.Matrix4()).invert();
    B.upperarm.position.copy(S).applyMatrix4(parentM);
    // upper arm: rest forward (-Z) -> elbow, rest up (+Y) -> away from the pole
    const ua = handFrame(E.clone().sub(S), pp.clone().negate(), _q1);
    this.setModelQuat(B.upperarm, _q2.copy(ua).multiply(this.restMQ.upperarm));
    // forearm: point at the wrist, twist half-way toward the hand
    const handUp = new THREE.Vector3(0, 1, 0).applyQuaternion(R);
    const fdir = Tr.clone().sub(E).normalize();
    const twistRef = new THREE.Vector3().copy(pp).lerp(handUp, 0.75);
    const fa = handFrame(fdir, twistRef.negate(), new THREE.Quaternion());
    this.setModelQuat(B.forearm, fa.multiply(this.restMQ.forearm));
    // hand
    this.setModelQuat(B.hand, R.clone().multiply(this.restMQ.hand));
  }

  // pose: { index:[a,b,c], middle, ring, pinky, thumb:[a,b,c], opp, spread }
  setFingers(pose) {
    const B = this.bones;
    for (const f of FINGERS) {
      const a = pose[f] || [0, 0, 0];
      const sp = (pose.spread || 0) * ({ index: -0.12, middle: -0.03, ring: 0.06, pinky: 0.15 }[f]);
      for (let i = 1; i <= 3; i++) {
        const b = B[f + i]; if (!b) continue;
        _q1.setFromAxisAngle(this.flex[f + i], a[i - 1] || 0);
        b.quaternion.copy(this.rest[f + i]).multiply(_q1);
        if (i === 1 && sp) { _q2.setFromAxisAngle(this.flex[f + 'S'], sp); b.quaternion.multiply(_q2); }
      }
    }
    const t = pose.thumb || [0, 0, 0];
    for (let i = 1; i <= 3; i++) {
      const b = B['thumb' + i]; if (!b) continue;
      _q1.setFromAxisAngle(this.flex['thumb' + i], t[i - 1] || 0);
      b.quaternion.copy(this.rest['thumb' + i]);
      if (i === 1 && pose.opp) { _q2.setFromAxisAngle(this.flex.thumbO, pose.opp); b.quaternion.multiply(_q2); }
      b.quaternion.multiply(_q1);
    }
  }
}

// ---------------------------------------------------------------- finger poses
const F = (idx, mid, ring, pinky, thumb, opp = 0, spread = 0) => ({ index: idx, middle: mid, ring, pinky, thumb, opp, spread });
export const HANDS = {
  relaxed: F([0.25, 0.35, 0.2], [0.3, 0.4, 0.25], [0.35, 0.45, 0.25], [0.4, 0.5, 0.3], [0.15, 0.2, 0.1], 0.2),
  open: F([0.05, 0.08, 0.05], [0.05, 0.08, 0.05], [0.06, 0.1, 0.06], [0.08, 0.1, 0.06], [0, 0.05, 0], 0.05, 0.6),
  fist: F([1.45, 1.6, 0.9], [1.5, 1.65, 0.9], [1.5, 1.65, 0.9], [1.5, 1.6, 0.9], [0.6, 0.5, 0.4], 0.6),
  // pistol grip with the index finger along the trigger
  trigger: F([0.75, 0.95, 0.45], [1.5, 1.7, 1.0], [1.55, 1.7, 1.0], [1.55, 1.65, 0.95], [0.55, 0.35, 0.3], 0.75),
  // support hand under a handguard
  handguard: F([1.0, 1.15, 0.6], [1.1, 1.2, 0.65], [1.15, 1.25, 0.65], [1.2, 1.25, 0.6], [0.2, 0.15, 0.1], 0.25, 0.1),
  // support hand wrapped over the shooting hand (pistols)
  cup: F([1.0, 1.15, 0.6], [1.05, 1.2, 0.6], [1.1, 1.2, 0.6], [1.15, 1.2, 0.6], [0.05, 0.05, 0.0], 0.1),
  knife: F([1.35, 1.55, 0.85], [1.5, 1.6, 0.9], [1.5, 1.6, 0.9], [1.45, 1.55, 0.85], [0.75, 0.55, 0.35], 0.7),
  ring: F([1.3, 1.65, 1.0], [1.5, 1.6, 0.9], [1.5, 1.6, 0.9], [1.45, 1.55, 0.85], [0.65, 0.5, 0.35], 0.65),
  grenade: F([0.95, 0.9, 0.5], [1.0, 0.95, 0.5], [1.05, 1.0, 0.5], [1.1, 1.0, 0.5], [0.45, 0.35, 0.3], 0.6, 0.15),
  box: F([0.35, 0.4, 0.2], [0.35, 0.4, 0.2], [0.35, 0.4, 0.2], [0.4, 0.4, 0.2], [0.1, 0.1, 0.05], 0.1, 0.1),
  mag: F([0.9, 1.0, 0.5], [0.95, 1.05, 0.5], [1.0, 1.05, 0.5], [1.05, 1.05, 0.5], [0.6, 0.3, 0.2], 0.6),
  // index + thumb pinch (charging handles, bolt knobs)
  pinch: F([1.0, 1.05, 0.6], [1.45, 1.6, 0.95], [1.5, 1.6, 0.95], [1.5, 1.55, 0.9], [0.75, 0.55, 0.45], 0.85),
  // overhand grab on a pistol slide
  rack: F([1.05, 1.0, 0.45], [1.1, 1.05, 0.5], [1.15, 1.05, 0.5], [1.2, 1.0, 0.45], [0.45, 0.3, 0.2], 0.55, 0.05),
};
export function mixHands(a, b, t) {
  if (t <= 0) return a; if (t >= 1) return b;
  const L = (x, y) => x.map((v, i) => v + (y[i] - v) * t);
  return { index: L(a.index, b.index), middle: L(a.middle, b.middle), ring: L(a.ring, b.ring), pinky: L(a.pinky, b.pinky), thumb: L(a.thumb, b.thumb), opp: a.opp + (b.opp - a.opp) * t, spread: (a.spread || 0) + ((b.spread || 0) - (a.spread || 0)) * t };
}
