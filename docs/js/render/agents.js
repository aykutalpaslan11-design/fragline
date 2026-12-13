// Player models made in Blender (tools/blender_agents.py): one skinned mesh per team.
// Bones are animated here, procedurally: walk cycle + leg IK (feet stay planted when crouching),
// spine/head aim, and two-bone arm IK so both hands always sit on the held weapon.
// Falls back to the simple code-built characters if the .glb files can't load.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/addons/GLTFLoader.js';
import { clone as cloneSkinned } from '../../vendor/addons/SkeletonUtils.js';
import { setFPArmsSource } from './fparms.js';
import { buildWeapon, buildCharacter as buildSimple, equipCharacter as equipSimple, poseCharacter as poseSimple, setGloveSource } from './models.js';

const SRC = {};
let loading = null;
export function loadAgents() {
  if (!loading) {
    const loader = new GLTFLoader();
    // .glb normally; some hosts can't serve .glb, so a base64 copy in .json is tried as a fallback
    const fromJson = async (name) => {
      const r = await fetch(`assets/${name}.json`);
      if (!r.ok) throw new Error(`assets/${name}.json ${r.status}`);
      const bin = Uint8Array.from(atob((await r.json()).glb), (c) => c.charCodeAt(0));
      return loader.parseAsync(bin.buffer, 'assets/');
    };
    const load = async (name) => {
      if (window.__FRAGLINE_JSON_ASSETS) return fromJson(name);
      try { return await loader.loadAsync(`assets/${name}.glb`); }
      catch (e) { return fromJson(name).catch(() => { throw e; }); }
    };
    loading = Promise.all([
      ...['ct', 't'].map((t) => load(`agent_${t}`).then((g) => { SRC[t] = g.scene; addCamo(g.scene, t); }).catch((e) => console.warn('agent model failed to load, using simple models', e))),
      load('glove').then((g) => setGloveSource(g.scene)).catch((e) => console.warn('glove failed to load', e)),
      load('fp_arms').then((g) => setFPArmsSource(g.scene)).catch((e) => console.warn('first-person arms failed to load', e)),
    ]);
  }
  return loading;
}

// Procedural camouflage on the uniform (no textures to download): 3-tone noise pattern in the
// model's own space, so it sticks to the cloth while the bones move.
const CAMO = {
  ct: { top: ['#3b4a5e', '#2b3646', '#56667c'], bottom: ['#2c3644', '#222a35', '#3d4a5b'], scale: 9 },
  t: { top: ['#8c7552', '#6d5a3c', '#a89068'], bottom: ['#5a4831', '#473826', '#715c40'], scale: 7 },
};
function addCamo(scene, team) {
  const C = CAMO[team];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const tones = C[m.name]; if (!tones) continue;
      const cols = tones.map((h) => new THREE.Color(h));
      m.color.set(0xffffff);
      m.onBeforeCompile = (sh) => {
        sh.uniforms.camoA = { value: cols[0] }; sh.uniforms.camoB = { value: cols[1] }; sh.uniforms.camoC = { value: cols[2] }; sh.uniforms.camoS = { value: C.scale };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCamo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamo = position;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vCamo; uniform vec3 camoA; uniform vec3 camoB; uniform vec3 camoC; uniform float camoS;
float chash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(chash(i), chash(i + vec3(1,0,0)), f.x), mix(chash(i + vec3(0,1,0)), chash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(chash(i + vec3(0,0,1)), chash(i + vec3(1,0,1)), f.x), mix(chash(i + vec3(0,1,1)), chash(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 q = vCamo * camoS; float n1 = cnoise(q) * 0.65 + cnoise(q * 2.3) * 0.35; float n2 = cnoise(q * 1.7 + 11.0) * 0.6 + cnoise(q * 4.1 + 3.0) * 0.4;
  vec3 c = camoA; c = mix(c, camoB, smoothstep(0.55, 0.6, n1)); c = mix(c, camoC, smoothstep(0.6, 0.64, n2));
  float weave = 0.94 + 0.06 * sin(vCamo.y * 900.0) * sin(vCamo.x * 900.0 + vCamo.z * 900.0);
  diffuseColor.rgb *= c * weave; }`);
      };
      m.customProgramCacheKey = () => 'camo-' + team + '-' + m.name;
      m.needsUpdate = true;
    }
  });
}

const BONES = ['root', 'pelvis', 'spine', 'chest', 'neck', 'head', 'clavicleR', 'upperarmR', 'forearmR', 'handR', 'clavicleL', 'upperarmL', 'forearmL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

export function buildCharacter(team = 'CT', opts = {}) {
  const key = team === 'T' ? 't' : 'ct';
  if (!SRC[key]) return buildSimple(team, opts);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body); // body tilts when dying
  const model = cloneSkinned(SRC[key]);
  body.add(model);
  const bones = {};
  model.traverse((o) => {
    if (o.isBone) bones[o.name.replace(/[.\s]/g, '')] = o;
    if (o.isMesh) { o.castShadow = !!opts.shadows; o.receiveShadow = false; o.frustumCulled = false; }
  });
  const rest = {};
  for (const n of BONES) if (bones[n]) rest[n] = { q: bones[n].quaternion.clone(), p: bones[n].position.clone() };
  const aim = new THREE.Group(); root.add(aim);
  const socket = new THREE.Group(); aim.add(socket);
  root.userData = { agent: true, team, body, model, bones, rest, aim, socket, weapon: null, weaponId: null };
  // rest-pose foot orientation relative to the model (keeps feet flat while the legs move)
  model.updateMatrixWorld(true);
  const mq = model.getWorldQuaternion(new THREE.Quaternion()).invert();
  root.userData.footRest = {};
  for (const s of ['R', 'L']) { const f = bones['foot' + s]; if (f) root.userData.footRest[s] = mq.clone().multiply(f.getWorldQuaternion(new THREE.Quaternion())); }
  const handQ = {};
  for (const s of ['R', 'L']) { const h = bones['hand' + s]; if (h) handQ[s] = mq.clone().multiply(h.getWorldQuaternion(new THREE.Quaternion())); }
  root.userData.handRest = handQ;
  return root;
}

// where each weapon sits in "aim" space (aim group sits at shoulder height and pitches with the view)
const HOLD = {
  rifle: { pos: [0.13, -0.09, -0.25] },
  smg: { pos: [0.12, -0.1, -0.27] },
  sniper: { pos: [0.13, -0.08, -0.24] },
  pistol: { pos: [0.05, -0.06, -0.44], pistol: true },
  knife: { pos: [0.2, -0.3, -0.28], oneHand: true, rot: [0.6, 0, 0] },
  grenade: { pos: [0.2, -0.25, -0.25], oneHand: true },
  bomb: { pos: [0.02, -0.42, -0.28] },
};
function holdOf(id, w) {
  const a = w?.userData?.anchors;
  if (id === 'knife') return HOLD.knife;
  if (['he', 'flash', 'smoke'].includes(id)) return HOLD.grenade;
  if (id === 'c4') return HOLD.bomb;
  if (['glock', 'usp', 'deagle'].includes(id)) return HOLD.pistol;
  if (id === 'mp9') return HOLD.smg;
  if (id === 'awm') return HOLD.sniper;
  return HOLD.rifle;
}

export function equipCharacter(ch, weaponId, skin) {
  const U = ch.userData;
  if (!U.agent) return equipSimple(ch, weaponId, skin);
  const key = weaponId + '|' + JSON.stringify(skin || null);
  if (U.weaponKey === key) return;
  U.weaponKey = key; U.weaponId = weaponId;
  if (U.weapon) U.socket.remove(U.weapon);
  const w = buildWeapon(weaponId, skin);
  w.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  const h = holdOf(weaponId, w);
  U.hold = h;
  U.socket.position.set(...h.pos);
  U.socket.rotation.set(...(h.rot || [0, 0, 0]));
  U.weapon = w; U.socket.add(w);
}

// ---------------------------------------------------------------- IK helpers
function aimBone(bone, childPos, desiredDir) {
  // rotate `bone` (in world space) so the direction bone->child points along desiredDir
  bone.getWorldPosition(_v4);
  _v5.copy(childPos).sub(_v4).normalize();
  _q1.setFromUnitVectors(_v5, desiredDir);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q2));
  bone.updateMatrixWorld(true);
}
function twoBoneIK(upper, lower, end, target, pole) {
  const a = upper.getWorldPosition(new THREE.Vector3());
  const b = lower.getWorldPosition(new THREE.Vector3());
  const c = end.getWorldPosition(new THREE.Vector3());
  const la = a.distanceTo(b), lb = b.distanceTo(c);
  const toT = target.clone().sub(a);
  const d = Math.min(Math.max(toT.length(), 0.02), la + lb - 0.002);
  const dir = toT.normalize();
  const x = (la * la - lb * lb + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, la * la - x * x));
  const pd = pole.clone().sub(a);
  pd.sub(dir.clone().multiplyScalar(pd.dot(dir)));
  if (pd.lengthSq() < 1e-6) pd.set(0, -1, 0);
  pd.normalize();
  const elbow = a.clone().add(dir.clone().multiplyScalar(x)).add(pd.multiplyScalar(h));
  aimBone(upper, b, elbow.clone().sub(a).normalize());
  const b2 = lower.getWorldPosition(new THREE.Vector3());
  const c2 = end.getWorldPosition(new THREE.Vector3());
  const goal = a.clone().add(dir.multiplyScalar(d));
  aimBone(lower, c2, goal.sub(b2).normalize());
}
function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(q));
  bone.updateMatrixWorld(true);
}

// st: { phase, move 0..1, crouch 0..1, pitch, dead (seconds), deadDir ±1, deadSide -1..1, deadHead, air, fwd, side, fireT, reload 0..1, t }
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function poseCharacter(ch, st) {
  const U = ch.userData;
  if (!U.agent) return poseSimple(ch, st);
  const B = U.bones, R = U.rest;
  for (const n in R) { B[n].quaternion.copy(R[n].q); B[n].position.copy(R[n].p); }
  const dead = st.dead;
  // death timeline: hit jolt → knees buckle → topple with gravity → small bounce/settle
  const dT = dead ?? 0;
  const buckle = dead != null ? sm(0.02, 0.32, dT) : 0;
  const fallU = dead != null ? Math.min(1, Math.max(0, (dT - 0.1) / 0.5)) : 0;
  const fall = fallU * fallU; // accelerates like gravity
  const bounce = dead != null ? Math.sin(Math.min(1, Math.max(0, (dT - 0.6) / 0.22)) * Math.PI) * 0.08 * (1 - Math.min(1, Math.max(0, (dT - 0.6) / 0.22))) : 0;
  const cr = Math.max(st.crouch || 0, buckle * 0.85), mv = dead != null ? 0 : st.move || 0;
  const air = st.air || 0;
  // crouch: drop the hips (the bone's local axes are arbitrary, so move it in model space)
  const drop = cr * 0.4 + Math.abs(Math.sin(st.phase * 2)) * 0.03 * mv - air * 0.05;
  ch.updateMatrixWorld(true);
  if (B.pelvis) {
    const parentInv = new THREE.Matrix4().copy(B.pelvis.parent.matrixWorld).invert();
    const wp = B.pelvis.getWorldPosition(new THREE.Vector3());
    wp.y -= drop;
    const lp = wp.applyMatrix4(parentInv);
    B.pelvis.position.copy(lp);
  }
  ch.updateMatrixWorld(true);
  const rootQ = ch.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(rootQ);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rootQ);
  const up = new THREE.Vector3(0, 1, 0);
  const base = ch.getWorldPosition(new THREE.Vector3());
  // torso: aim pitch spread over spine/chest/head, lean into the run, sway when strafing, breathe when idle
  const pitch = dead != null ? 0 : st.pitch || 0;
  const t = st.t || 0;
  const lean = (st.fwd || 0) * 0.12 + air * -0.05, roll = -(st.side || 0) * 0.07;
  const breathe = Math.sin(t * 1.7) * 0.012 * (1 - mv);
  const kick = st.fireT != null ? Math.exp(-st.fireT * 18) * 0.09 : 0;
  const jolt = dead != null ? Math.sin(sm(0, 0.12, dT) * Math.PI) * 0.35 * (st.deadHead ? 1.4 : 1) * -(st.deadDir || 1) : 0;
  if (B.spine) { B.spine.rotateOnWorldAxis(right, pitch * 0.25 + cr * 0.18 + lean * 0.5 + breathe + jolt * 0.4); B.spine.rotateOnWorldAxis(fwd, roll); B.spine.updateMatrixWorld(true); }
  if (B.chest) { B.chest.rotateOnWorldAxis(right, pitch * 0.25 + lean * 0.5 - kick * 0.6 + breathe + jolt * 0.6 - buckle * 0.25 * (st.deadDir || 1)); B.chest.updateMatrixWorld(true); }
  if (B.head) {
    B.head.rotateOnWorldAxis(right, pitch * 0.35 - cr * 0.1 - lean * 0.5 + jolt * (st.deadHead ? 1.2 : 0.5));
    if (dead != null) B.head.rotateOnWorldAxis(fwd, (st.deadSide || 0) * 0.5 * fall);
    B.head.updateMatrixWorld(true);
  }
  // legs: planted feet + stride (feet tuck up while airborne, stay planted while crumpling)
  for (const [s, side, ph] of [['R', 1, st.phase], ['L', -1, st.phase + Math.PI]]) {
    const th = B['thigh' + s], sh = B['shin' + s], ft = B['foot' + s];
    if (!th || !sh || !ft) continue;
    const stride = (cr ? 0.16 : 0.32) * mv;
    const along = Math.sin(ph) * stride;
    const lift = Math.max(0, Math.cos(ph)) * (cr ? 0.06 : 0.14) * mv + air * (side > 0 ? 0.28 : 0.2);
    const spread = 0.11 + cr * 0.06 + (dead != null ? 0.05 * buckle * side * (st.deadSide || 0.5) : 0);
    const target = base.clone().add(right.clone().multiplyScalar(spread * side)).add(fwd.clone().multiplyScalar(along + cr * 0.05 + air * 0.08 * side)).add(up.clone().multiplyScalar(0.1 + lift));
    const pole = th.getWorldPosition(new THREE.Vector3()).add(fwd.clone().multiplyScalar(1.5)).add(right.clone().multiplyScalar(0.15 * side));
    twoBoneIK(th, sh, ft, target, pole);
    if (U.footRest[s]) setWorldQuat(ft, rootQ.clone().multiply(U.footRest[s]));
  }
  // weapon: aim group at shoulder height, pitched with the view; recoil kick, lowered for reloads
  const chestP = (B.chest || B.spine).getWorldPosition(new THREE.Vector3());
  const local = ch.worldToLocal(chestP.clone());
  const rl = st.reload != null ? Math.sin(Math.min(1, st.reload) * Math.PI) : 0;
  U.aim.position.set(0, local.y + 0.13 - rl * 0.08, kick * 0.6);
  U.aim.rotation.set(pitch + kick * 1.2 - rl * 0.5, rl * 0.25, -rl * 0.45);
  ch.updateMatrixWorld(true);
  // arms reach for the weapon
  const reach = (s, target, poleSide) => {
    const ua = B['upperarm' + s], fa = B['forearm' + s], hd = B['hand' + s];
    if (!ua || !fa || !hd || !target) return;
    const shoulder = ua.getWorldPosition(new THREE.Vector3());
    // aim the wrist a little short of the grip point so the glove wraps the gun
    const wrist = target.clone().add(shoulder.clone().sub(target).normalize().multiplyScalar(0.06));
    const pole = shoulder.clone().add(right.clone().multiplyScalar(0.5 * poleSide)).add(up.clone().multiplyScalar(-0.8)).add(fwd.clone().multiplyScalar(-0.2));
    twoBoneIK(ua, fa, hd, wrist, pole);
  };
  if (U.weapon && dead == null) {
    const a = U.weapon.userData.anchors || {};
    const grip = new THREE.Vector3(0, -0.015, 0.0);
    U.weapon.localToWorld(grip);
    const h = U.hold || HOLD.rifle;
    let sup = h.oneHand ? null : (() => { const s = a.support || [0.1, -0.02]; const v = new THREE.Vector3(0, s[1] - 0.01, -s[0]); U.weapon.localToWorld(v); return v; })();
    // reload: support hand drops to the belt for a fresh mag, then back up to the mag well
    if (sup && rl > 0.05) {
      const magP = new THREE.Vector3(0, -0.09, -(a.mag ? a.mag[0] : 0.06)); U.weapon.localToWorld(magP);
      const belt = base.clone().add(up.clone().multiplyScalar(0.98 - cr * 0.35)).add(right.clone().multiplyScalar(-0.16)).add(fwd.clone().multiplyScalar(0.12));
      const u = st.reload;
      sup = u < 0.45 ? sup.clone().lerp(belt, sm(0.05, 0.3, u)) : belt.clone().lerp(magP, sm(0.45, 0.7, u)).lerp(sup, sm(0.8, 0.95, u));
    }
    reach('R', grip, 1);
    if (sup) reach('L', sup, -1);
    else if (B.upperarmL) { // free arm hangs relaxed
      const sh = B.upperarmL.getWorldPosition(new THREE.Vector3());
      reach('L', sh.clone().add(up.clone().multiplyScalar(-0.5)).add(right.clone().multiplyScalar(-0.12)).add(fwd.clone().multiplyScalar(0.12 + mv * Math.sin(st.phase) * 0.15)), -1);
    }
  } else if (dead != null) {
    // limp arms flung out to the sides; they end up splayed on the ground
    for (const [s, sd] of [['R', 1], ['L', -1]]) {
      const ua = B['upperarm' + s]; if (!ua) continue;
      const sh = ua.getWorldPosition(new THREE.Vector3());
      const out = 0.2 + 0.25 * buckle + 0.1 * sd * (st.deadSide || 0);
      reach(s, sh.clone().add(right.clone().multiplyScalar(out * sd)).add(up.clone().multiplyScalar(-0.42 + 0.22 * fall)).add(fwd.clone().multiplyScalar(-0.3 * (st.deadDir || 1) * fall)), sd);
    }
  }
  // death: topple about the feet, twist a little, settle on the ground (lifted so the body lies on, not in, the floor)
  if (dead != null) {
    const ang = (fall * (Math.PI / 2 - 0.1) - bounce) * (st.deadDir || 1);
    U.body.rotation.set(ang, (st.deadSide || 0) * 0.35 * fall, (st.deadSide || 0) * 0.22 * fall);
    U.body.position.set(0, Math.sin(Math.abs(ang)) * 0.16 * (1 - cr * 0.3), -Math.sin(ang) * 0.12 * buckle);
    U.aim.visible = dT < 0.12;
  } else { U.body.rotation.set(0, 0, 0); U.body.position.set(0, 0, 0); U.aim.visible = true; }
}
