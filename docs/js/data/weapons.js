// Weapon stats. Distances in meters, speeds in m/s, angles in degrees.
// Recoil patterns are cumulative view punch [pitchUp, yawRight] per shot.

function pattern(pitch, yaw) {
  return pitch.map((p, i) => [p, yaw[i] ?? 0]);
}

const AK_P = [0, .45, 1.05, 1.75, 2.5, 3.2, 3.85, 4.4, 4.85, 5.2, 5.45, 5.6, 5.7, 5.75, 5.8, 5.85, 5.9, 5.9, 5.95, 6, 6, 6.05, 6.05, 6.1, 6.1, 6.1, 6.15, 6.15, 6.2, 6.2];
const AK_Y = [0, .05, -.05, .1, .15, .05, -.2, -.55, -.9, -1.2, -1.35, -1.25, -.9, -.4, .2, .75, 1.15, 1.4, 1.5, 1.3, .9, .5, .2, .1, .3, .6, .9, 1, .8, .5];
const M4_P = [0, .35, .85, 1.45, 2.05, 2.6, 3.1, 3.5, 3.85, 4.1, 4.3, 4.45, 4.55, 4.6, 4.65, 4.7, 4.72, 4.75, 4.78, 4.8, 4.82, 4.84, 4.86, 4.88, 4.9];
const M4_Y = [0, -.05, .05, .1, 0, -.15, -.35, -.55, -.7, -.65, -.4, -.1, .25, .55, .8, .9, .75, .5, .25, .1, .2, .4, .55, .5, .35];
const FA_P = [0, .3, .7, 1.2, 1.7, 2.15, 2.55, 2.9, 3.15, 3.35, 3.5, 3.6, 3.68, 3.74, 3.8, 3.84, 3.88, 3.9, 3.92, 3.94, 3.96, 3.97, 3.98, 3.99, 4];
const FA_Y = [0, .05, .1, .05, -.1, -.3, -.45, -.5, -.35, -.1, .2, .45, .6, .55, .35, .1, -.1, -.25, -.2, 0, .2, .3, .25, .1, 0];
const MP_P = [0, .3, .65, 1.05, 1.45, 1.85, 2.2, 2.5, 2.75, 2.95, 3.1, 3.2, 3.28, 3.34, 3.4, 3.44, 3.48, 3.5, 3.52, 3.54, 3.56, 3.58, 3.6, 3.6, 3.62, 3.62, 3.64, 3.64, 3.66, 3.66];
const MP_Y = [0, .1, -.1, .15, -.05, .2, .35, .2, -.1, -.35, -.5, -.4, -.1, .25, .5, .6, .4, .1, -.2, -.4, -.3, 0, .3, .45, .35, .1, -.15, -.3, -.2, 0];
function pistolPattern(n, k, max, wobble) {
  const p = [], y = [];
  for (let i = 0; i < n; i++) { p.push(Math.min(i * k, max)); y.push(i === 0 ? 0 : Math.sin(i * 1.7) * wobble); }
  return pattern(p, y);
}

export const WEAPONS = {
  knife: {
    id: 'knife', name: 'Knife', slot: 'melee', type: 'knife', price: 0, speed: 6.35,
    dmg: 40, dmgBack: 90, dmg2: 65, dmg2Back: 180, rate: 0.5, rate2: 1.0, range: 1.7, killReward: 1500,
  },
  glock: {
    id: 'glock', name: 'Glock-18', slot: 'secondary', type: 'pistol', team: 'T', price: 200,
    dmg: 30, armorPen: .47, rangeMod: .85, headMult: 4, rpm: 400, auto: false, mag: 20, reserve: 120, reload: 2.2, draw: .6,
    speed: 6.1, spread: { stand: .22, crouch: .17, move: 2.6, air: 9, add: .55, recover: 5 },
    recoil: pistolPattern(20, .75, 4, .25), killReward: 300,
  },
  usp: {
    id: 'usp', name: 'USP-S', slot: 'secondary', type: 'pistol', team: 'CT', price: 200,
    dmg: 35, armorPen: .505, rangeMod: .99, headMult: 4, rpm: 352, auto: false, mag: 12, reserve: 24, reload: 2.2, draw: .6,
    speed: 6.1, spread: { stand: .1, crouch: .08, move: 2.4, air: 9, add: .7, recover: 5 }, silenced: true,
    recoil: pistolPattern(12, 1.0, 5, .25), killReward: 300,
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', slot: 'secondary', type: 'pistol', price: 700,
    dmg: 53, armorPen: .932, rangeMod: .81, headMult: 4, rpm: 267, auto: false, mag: 7, reserve: 35, reload: 2.2, draw: .7,
    speed: 5.9, spread: { stand: .18, crouch: .14, move: 4.5, air: 12, add: 2.2, recover: 3.2 },
    recoil: pistolPattern(7, 2.8, 8, .6), killReward: 300,
  },
  mp9: {
    id: 'mp9', name: 'MP9', slot: 'primary', type: 'smg', price: 1250,
    dmg: 26, armorPen: .6, rangeMod: .87, headMult: 4, rpm: 857, auto: true, mag: 30, reserve: 120, reload: 2.1, draw: .7,
    speed: 6.1, spread: { stand: .45, crouch: .35, move: 1.9, air: 7, add: .3, recover: 6 },
    recoil: pattern(MP_P, MP_Y), killReward: 600,
  },
  famas: {
    id: 'famas', name: 'FAMAS', slot: 'primary', type: 'rifle', price: 2050,
    dmg: 30, armorPen: .7, rangeMod: .96, headMult: 4, rpm: 666, auto: true, mag: 25, reserve: 90, reload: 3.3, draw: .8,
    speed: 5.7, spread: { stand: .26, crouch: .2, move: 4.5, air: 10, add: .32, recover: 4.5 },
    recoil: pattern(FA_P, FA_Y), killReward: 300,
  },
  ak47: {
    id: 'ak47', name: 'AK-47', slot: 'primary', type: 'rifle', team: 'T', price: 2700,
    dmg: 36, armorPen: .775, rangeMod: .98, headMult: 4, rpm: 600, auto: true, mag: 30, reserve: 90, reload: 2.5, draw: .9,
    speed: 5.5, spread: { stand: .22, crouch: .16, move: 5.5, air: 11, add: .38, recover: 4 },
    recoil: pattern(AK_P, AK_Y), killReward: 300,
  },
  m4a1: {
    id: 'm4a1', name: 'M4A1', slot: 'primary', type: 'rifle', team: 'CT', price: 2900,
    dmg: 33, armorPen: .7, rangeMod: .97, headMult: 4, rpm: 666, auto: true, mag: 30, reserve: 90, reload: 3.1, draw: .9,
    speed: 5.7, spread: { stand: .2, crouch: .15, move: 5, air: 11, add: .34, recover: 4.2 },
    recoil: pattern(M4_P, M4_Y), killReward: 300,
  },
  awm: {
    id: 'awm', name: 'AWM', slot: 'primary', type: 'sniper', price: 4750,
    dmg: 115, armorPen: .975, rangeMod: .99, headMult: 4, rpm: 41, auto: false, mag: 5, reserve: 30, reload: 3.6, draw: 1.1,
    speed: 5.08, scopedSpeed: 2.5, zoom: [40, 15], spread: { stand: 3.5, scoped: .02, crouch: 3.2, move: 9, air: 14, add: 0, recover: 3 },
    recoil: pistolPattern(5, 3.5, 3.5, 0), killReward: 100, sniper: true,
  },
  he: { id: 'he', name: 'HE Grenade', slot: 'grenade', type: 'grenade', price: 300, speed: 6.1, killReward: 300, fuse: 1.6 },
  flash: { id: 'flash', name: 'Flashbang', slot: 'grenade', type: 'grenade', price: 200, speed: 6.1, killReward: 0, fuse: 1.5 },
  smoke: { id: 'smoke', name: 'Smoke Grenade', slot: 'grenade', type: 'grenade', price: 300, speed: 6.1, killReward: 0, fuse: 1.4 },
  c4: { id: 'c4', name: 'C4 Explosive', slot: 'bomb', type: 'bomb', price: 0, speed: 6.1 },
};

export const GEAR = {
  kevlar: { id: 'kevlar', name: 'Kevlar Vest', price: 650 },
  helmet: { id: 'helmet', name: 'Kevlar + Helmet', price: 1000 },
  defuser: { id: 'defuser', name: 'Defuse Kit', price: 400, team: 'CT' },
};

export const BUY_LAYOUT = [
  { title: 'Pistols', items: ['glock', 'usp', 'deagle'] },
  { title: 'SMG', items: ['mp9'] },
  { title: 'Rifles', items: ['famas', 'ak47', 'm4a1', 'awm'] },
  { title: 'Gear', items: ['kevlar', 'helmet', 'defuser'] },
  { title: 'Grenades', items: ['he', 'flash', 'smoke'] },
];

// Movement constants (Source-like, in meters)
export const MOVE = {
  gravity: 20.3, jumpSpeed: 6.85, friction: 5.2, accel: 5.5, airAccel: 12, airCap: 0.76, stopSpeed: 2.54,
  walkMult: 0.52, crouchMult: 0.34, standHeight: 1.8, crouchHeight: 1.3, standEye: 1.64, crouchEye: 1.18,
  radius: 0.4, stepHeight: 0.46, crouchSpeed: 8,
};

export const ECON = {
  start: 800, max: 16000, winElim: 3250, winBomb: 3500, winDefuse: 3500, winTime: 3250,
  lossBase: 1400, lossStep: 500, lossMax: 3400, plantBonus: 800, plantReward: 300, defuseReward: 300,
};

export const TEAM_NAMES = { T: 'Raiders', CT: 'Defenders' };

export function recoilAt(w, idx) {
  const r = w.recoil; if (!r) return [0, 0];
  const n = r.length;
  let i = idx;
  if (i >= n - 1) i = (n - 10) + ((i - (n - 10)) % 9);
  const i0 = Math.floor(i), f = i - i0;
  const a = r[Math.max(0, Math.min(n - 1, i0))], b = r[Math.max(0, Math.min(n - 1, i0 + 1))];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
