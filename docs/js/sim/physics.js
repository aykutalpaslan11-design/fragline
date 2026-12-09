// Source-style player movement against axis-aligned boxes, plus ray casts.
import { MOVE } from '../data/weapons.js';

const EPS = 0.001;
const tmp = [];

export function forwardVec(yaw, pitch = 0) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

function overlaps(map, x, y, z, r, h, out = tmp) {
  map.queryBoxes(x - r, z - r, x + r, z + r, out);
  for (const b of out) {
    if (x + r > b.min[0] + EPS && x - r < b.max[0] - EPS && z + r > b.min[2] + EPS && z - r < b.max[2] - EPS && y + h > b.min[1] + EPS && y < b.max[1] - EPS) return b;
  }
  return null;
}
export function boxFree(map, x, y, z, r, h) { return !overlaps(map, x, y, z, r, h, []); }

function groundBelow(map, x, y, z, r, maxDrop) {
  // highest surface top in [y - maxDrop, y + small]
  let best = y <= maxDrop ? 0 : -Infinity;
  const list = map.queryBoxes(x - r, z - r, x + r, z + r, []);
  for (const b of list) {
    if (x + r > b.min[0] + EPS && x - r < b.max[0] - EPS && z + r > b.min[2] + EPS && z - r < b.max[2] - EPS) {
      if (b.max[1] <= y + 0.02 && b.max[1] >= y - maxDrop && b.max[1] > best) best = b.max[1];
    }
  }
  if (y - maxDrop <= 0 && best < 0) best = 0;
  return best;
}

function accelerate(v, wx, wz, wishSpeed, accel, dt) {
  const cur = v.x * wx + v.z * wz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  let as = accel * dt * wishSpeed;
  if (as > add) as = add;
  v.x += as * wx; v.z += as * wz;
}

// p: { pos, vel, yaw, onGround, ducked, crouchAmt, jumpHeld }
// cmd: { fwd, side, jump, duck, walk }
export function movePlayer(p, cmd, dt, map, maxSpeed, frozen = false) {
  const r = MOVE.radius;
  const v = p.vel;
  // --- ducking
  const wantDuck = !!cmd.duck;
  if (wantDuck && !p.ducked) {
    p.ducked = true;
    if (!p.onGround && boxFree(map, p.pos.x, p.pos.y + (MOVE.standHeight - MOVE.crouchHeight), p.pos.z, r, MOVE.crouchHeight)) p.pos.y += MOVE.standHeight - MOVE.crouchHeight; // crouch-jump tuck
  } else if (!wantDuck && p.ducked) {
    if (p.onGround) { if (boxFree(map, p.pos.x, p.pos.y, p.pos.z, r, MOVE.standHeight)) p.ducked = false; }
    else {
      const dy = MOVE.standHeight - MOVE.crouchHeight;
      if (boxFree(map, p.pos.x, p.pos.y - dy, p.pos.z, r, MOVE.standHeight) && p.pos.y - dy > 0.0) { p.pos.y -= dy; p.ducked = false; }
      else if (boxFree(map, p.pos.x, p.pos.y, p.pos.z, r, MOVE.standHeight)) p.ducked = false;
    }
  }
  const target = p.ducked ? 1 : 0;
  p.crouchAmt += Math.sign(target - p.crouchAmt) * Math.min(Math.abs(target - p.crouchAmt), MOVE.crouchSpeed * dt);
  const height = p.ducked ? MOVE.crouchHeight : MOVE.standHeight;
  p.height = height;

  // --- wish direction
  let fx = 0, fz = 0;
  if (!frozen) {
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    fx = -sy * (cmd.fwd || 0) + cy * (cmd.side || 0);
    fz = -cy * (cmd.fwd || 0) - sy * (cmd.side || 0);
  }
  const len = Math.hypot(fx, fz);
  if (len > 0) { fx /= len; fz /= len; }
  let wishSpeed = len > 0 ? maxSpeed : 0;
  if (cmd.walk) wishSpeed *= MOVE.walkMult;
  if (p.ducked && p.onGround) wishSpeed *= MOVE.crouchMult;

  if (p.onGround) {
    if (cmd.jump && !p.jumpHeld && !frozen) {
      v.y = MOVE.jumpSpeed; p.onGround = false; p.jumped = true;
    } else {
      const sp = Math.hypot(v.x, v.z);
      if (sp > 0) {
        const control = Math.max(sp, MOVE.stopSpeed);
        const ns = Math.max(0, sp - control * MOVE.friction * dt) / sp;
        v.x *= ns; v.z *= ns;
      }
      accelerate(v, fx, fz, wishSpeed, MOVE.accel, dt);
      v.y = 0;
    }
  }
  if (!p.onGround) {
    const cur = v.x * fx + v.z * fz;
    const capped = Math.min(wishSpeed, MOVE.airCap);
    const add = capped - cur;
    if (add > 0 && len > 0) { const as = Math.min(MOVE.airAccel * wishSpeed * dt, add); v.x += as * fx; v.z += as * fz; }
    v.y -= MOVE.gravity * dt;
  }
  p.jumpHeld = !!cmd.jump;
  // clamp horizontal speed (no crazy bhop)
  const hs = Math.hypot(v.x, v.z), cap = 9;
  if (hs > cap) { v.x *= cap / hs; v.z *= cap / hs; }

  // --- move X, Z with step-up
  const wasGround = p.onGround;
  for (const axis of [0, 2]) {
    const d = (axis === 0 ? v.x : v.z) * dt;
    if (!d) continue;
    const nx = p.pos.x + (axis === 0 ? d : 0), nz = p.pos.z + (axis === 2 ? d : 0);
    const hit = overlaps(map, nx, p.pos.y, nz, r, height);
    if (!hit) { p.pos.x = nx; p.pos.z = nz; continue; }
    // step up?
    const stepTop = hit.max[1];
    if ((wasGround || p.pos.y - stepTop > -0.15) && stepTop - p.pos.y <= MOVE.stepHeight && stepTop - p.pos.y > 0 && !overlaps(map, nx, stepTop + EPS, nz, r, height)) {
      p.pos.x = nx; p.pos.z = nz; p.pos.y = stepTop + EPS; continue;
    }
    // slide: snap to the face
    if (axis === 0) { p.pos.x = d > 0 ? hit.min[0] - r - EPS : hit.max[0] + r + EPS; v.x = 0; }
    else { p.pos.z = d > 0 ? hit.min[2] - r - EPS : hit.max[2] + r + EPS; v.z = 0; }
    if (overlaps(map, p.pos.x, p.pos.y, p.pos.z, r, height)) { // still stuck (corner) -> revert
      if (axis === 0) p.pos.x -= d * 0; else p.pos.z -= d * 0;
    }
  }
  // --- move Y
  const dy = v.y * dt;
  if (dy !== 0 || !p.onGround) {
    const ny = p.pos.y + dy;
    const hit = overlaps(map, p.pos.x, ny, p.pos.z, r, height);
    if (hit) {
      if (dy < 0) { p.pos.y = hit.max[1] + EPS; v.y = 0; p.onGround = true; }
      else { p.pos.y = hit.min[1] - height - EPS; v.y = 0; }
    } else p.pos.y = ny;
  }
  if (p.pos.y <= 0) { p.pos.y = 0; if (v.y < 0) v.y = 0; p.onGround = true; }
  // --- ground check / step down
  if (v.y <= 0) {
    const g = groundBelow(map, p.pos.x, p.pos.y, p.pos.z, r - 0.02, wasGround ? MOVE.stepHeight : 0.03);
    if (g > -Infinity && p.pos.y - g <= (wasGround ? MOVE.stepHeight : 0.03)) {
      if (!p.onGround && v.y < -1) p.landed = -v.y;
      p.pos.y = g; p.onGround = true; v.y = 0;
    } else p.onGround = false;
  } else p.onGround = false;
  return p;
}

// ---------------------------------------------------------------- rays
// returns distance to the first box hit (or Infinity) and the face normal
export function raycastMap(map, ox, oy, oz, dx, dy, dz, maxDist = 200, skipKinds = null) {
  let best = maxDist, normal = null, box = null;
  const inv = [1 / dx, 1 / dy, 1 / dz];
  const o = [ox, oy, oz];
  for (const b of map.boxes) {
    if (skipKinds && skipKinds.has(b.kind)) continue;
    let tmin = 0, tmax = best, nAxis = -1, nSign = 0;
    let ok = true;
    for (let a = 0; a < 3; a++) {
      let t1 = (b.min[a] - o[a]) * inv[a], t2 = (b.max[a] - o[a]) * inv[a];
      let s = -1;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
      if (t1 > tmin) { tmin = t1; nAxis = a; nSign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) { ok = false; break; }
    }
    if (ok && tmin < best && tmin >= 0) { best = tmin; normal = [0, 0, 0]; if (nAxis >= 0) normal[nAxis] = nSign; box = b; }
  }
  // ground plane
  if (dy < 0) { const t = -oy / dy; if (t >= 0 && t < best) { best = t; normal = [0, 1, 0]; box = null; } }
  return { dist: best, normal, box };
}

export function hasLOS(map, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 0.01) return true;
  const r = raycastMap(map, a[0], a[1], a[2], dx / d, dy / d, dz / d, d);
  return r.dist >= d - 0.05;
}

// ray vs sphere / vertical capsule-ish cylinder; returns t or Infinity
function raySphere(o, d, c, rad) {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - rad * rad;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}
function rayCyl(o, d, cx, cz, rad, y0, y1) {
  const ox = o[0] - cx, oz = o[2] - cz;
  const a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-8) return Infinity;
  const b = ox * d[0] + oz * d[2];
  const c = ox * ox + oz * oz - rad * rad;
  const disc = b * b - a * c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / a, (-b + sq) / a]) {
    if (t < 0) continue;
    const y = o[1] + d[1] * t;
    if (y >= y0 && y <= y1) return t;
  }
  return Infinity;
}

// hitboxes for a player at pos with height h
export function rayPlayer(o, d, pos, h, maxDist = Infinity) {
  const x = pos.x, y = pos.y, z = pos.z;
  const headC = [x, y + h - 0.13, z];
  let best = Infinity, part = null;
  const th = raySphere(o, d, headC, 0.13);
  if (th < best) { best = th; part = 'head'; }
  const tc = rayCyl(o, d, x, z, 0.24, y + h * 0.56, y + h - 0.24);
  if (tc < best) { best = tc; part = 'chest'; }
  const ts = rayCyl(o, d, x, z, 0.22, y + h * 0.42, y + h * 0.56);
  if (ts < best) { best = ts; part = 'stomach'; }
  const tl = rayCyl(o, d, x, z, 0.2, y, y + h * 0.42);
  if (tl < best) { best = tl; part = 'legs'; }
  return best <= maxDist ? { t: best, part } : null;
}

export function raySphereT(o, d, c, r) { return raySphere(o, d, c, r); }
