// Skins, knives, cases. Every name here is original to this game.
import { WEAPONS } from './weapons.js';

export const RARITIES = {
  default: { name: 'Default', color: '#b0c3d9', order: 0 },
  blue: { name: 'Standard', color: '#4b69ff', order: 1 },
  purple: { name: 'Rare', color: '#8847ff', order: 2 },
  pink: { name: 'Epic', color: '#d32ce6', order: 3 },
  red: { name: 'Legendary', color: '#eb4b4b', order: 4 },
  gold: { name: '★ Exotic', color: '#e4ae39', order: 5 },
};
export const DEFAULT_ODDS = { blue: 75.5, purple: 18, pink: 4.4, red: 1.6, gold: 0.5 };

export const WEARS = [
  { max: 0.07, name: 'Factory New', short: 'FN' },
  { max: 0.15, name: 'Minimal Wear', short: 'MW' },
  { max: 0.38, name: 'Field-Tested', short: 'FT' },
  { max: 0.45, name: 'Well-Worn', short: 'WW' },
  { max: 1.01, name: 'Battle-Scarred', short: 'BS' },
];
export function wearName(f, short = false) {
  if (f == null) return '';
  const w = WEARS.find((w) => f < w.max) || WEARS[4];
  return short ? w.short : w.name;
}

// Finish = how the procedural texture is painted (see render/textures.js)
export const KNIFE_FINISHES = {
  vanilla: { name: 'Vanilla', weight: 10, noWear: true, finish: { type: 'steel', base: '#c9ced6', metal: 1, rough: .28 } },
  night: { name: 'Night Ops', weight: 10, float: [0.06, 0.8], finish: { type: 'solid', base: '#24262b', accent: '#3a3d44', metal: .4, rough: .55 } },
  damascus: { name: 'Damascus Steel', weight: 10, float: [0.01, 0.5], finish: { type: 'damascus', light: '#d7dde6', dark: '#59616e', metal: 1, rough: .32 } },
  hardened: { name: 'Case Hardened', weight: 10, float: [0, 1], finish: { type: 'hardened', colors: ['#1f4fa8', '#c9a447', '#7a5b9e', '#8fa3b8'], metal: 1, rough: .3 } },
  tiger: { name: 'Tiger Claw', weight: 8, float: [0, 0.08], finish: { type: 'tiger', base: '#e2a72e', stripe: '#3a1f08', metal: .85, rough: .22 } },
  fade: { name: 'Dusk Fade', weight: 8, float: [0, 0.08], finish: { type: 'fade', colors: ['#f2d14a', '#ef5aa0', '#7b4fe0'], metal: .9, rough: .18 } },
  sapphire: { name: 'Sapphire', weight: 3, float: [0, 0.08], finish: { type: 'gem', deep: '#05103a', mid: '#1438c8', bright: '#6fb4ff', metal: .95, rough: .1 } },
  ruby: { name: 'Ruby', weight: 3, float: [0, 0.08], finish: { type: 'gem', deep: '#2b0207', mid: '#b3101f', bright: '#ff5d6c', metal: .95, rough: .1 } },
  pearl: { name: 'Black Pearl', weight: 2, float: [0, 0.08], finish: { type: 'gem', deep: '#07060f', mid: '#3c2f6b', bright: '#b48dff', metal: .95, rough: .1 } },
  emerald: { name: 'Emerald', weight: 2, float: [0, 0.08], finish: { type: 'gem', deep: '#011a0c', mid: '#0b8f45', bright: '#5dffa8', metal: .95, rough: .08 } },
};

export const KNIVES = {
  karambit: { name: 'Karambit' },
  butterfly: { name: 'Butterfly Knife' },
  bayonet: { name: 'Bayonet' },
};

// Weapon skins: [weapon, id, name, rarity, finish]
const SKIN_LIST = [
  // Genesis
  ['glock', 'bubblegum', 'Bubblegum', 'blue', { type: 'camo', colors: ['#ff9ecf', '#8fd8ff', '#fff1a8', '#c79bff'], scale: 5, metal: .1, rough: .55 }],
  ['usp', 'arctic', 'Arctic Camo', 'blue', { type: 'camo', colors: ['#e9eef3', '#aab6c2', '#6f7d8c', '#d2dae2'], scale: 6, metal: .1, rough: .6 }],
  ['mp9', 'toxic', 'Toxic Hazard', 'blue', { type: 'hazard', base: '#f2c218', stripe: '#141414', metal: .15, rough: .5 }],
  ['famas', 'sanddune', 'Sand Dune', 'blue', { type: 'camo', colors: ['#d7b98a', '#b8925c', '#e8d3a8', '#9b7a4a'], scale: 4, metal: .05, rough: .7 }],
  ['deagle', 'carbon', 'Carbon Weave', 'purple', { type: 'carbon', base: '#1c1d21', weave: '#3a3d45', accent: '#c9a447', metal: .5, rough: .35 }],
  ['m4a1', 'polarwave', 'Polar Wave', 'purple', { type: 'waves', deep: '#0d2d55', light: '#4fa3e0', foam: '#e8f6ff', metal: .3, rough: .35 }],
  ['ak47', 'jungle', 'Jungle Stalker', 'purple', { type: 'camo', colors: ['#2f4a22', '#5d7a37', '#1b2614', '#8a9a55'], scale: 4.5, metal: .05, rough: .7 }],
  ['ak47', 'blazecircuit', 'Blaze Circuit', 'pink', { type: 'circuit', base: '#16110d', line: '#ff7a1a', glow: '#ffd38a', metal: .4, rough: .35 }],
  ['awm', 'thunderhead', 'Thunderhead', 'pink', { type: 'storm', base: '#1a1f2e', cloud: '#4a5570', bolt: '#a8e1ff', metal: .3, rough: .4 }],
  ['ak47', 'jadedragon', 'Jade Dragon', 'red', { type: 'scales', base: '#0b5e3a', edge: '#e2c25a', deep: '#03261a', metal: .6, rough: .25 }],
  ['m4a1', 'hyperion', 'Hyperion', 'red', { type: 'shards', colors: ['#f4f7fb', '#7fa8ff', '#2c3e8f', '#ffd36b'], metal: .55, rough: .25 }],
  // Viper
  ['glock', 'neongrid', 'Neon Grid', 'blue', { type: 'grid', base: '#0d0a1f', line: '#ff3cac', line2: '#2bd2ff', metal: .3, rough: .4 }],
  ['mp9', 'midnight', 'Midnight', 'blue', { type: 'solid', base: '#18223d', accent: '#2a3a66', metal: .5, rough: .4 }],
  ['famas', 'retrowave', 'Retro Wave', 'blue', { type: 'synth', top: '#2b0b4f', mid: '#ff3c8a', sun: '#ffd36b', line: '#2bd2ff', metal: .2, rough: .45 }],
  ['usp', 'cobalt', 'Cobalt Anodized', 'blue', { type: 'solid', base: '#1f4fd1', accent: '#1a3c9e', metal: .85, rough: .25 }],
  ['ak47', 'midnightcarbon', 'Midnight Carbon', 'purple', { type: 'carbon', base: '#121216', weave: '#2a2c36', accent: '#e23b3b', metal: .5, rough: .3 }],
  ['deagle', 'cobalthex', 'Cobalt Hex', 'purple', { type: 'hex', base: '#0e1b3a', line: '#3b7bff', glow: '#9cc4ff', metal: .6, rough: .3 }],
  ['mp9', 'venom', 'Venom', 'purple', { type: 'camo', colors: ['#0e130e', '#3cff6e', '#0b2b12', '#1b3d1f'], scale: 7, metal: .25, rough: .45 }],
  ['m4a1', 'cyberlime', 'Cyber Lime', 'pink', { type: 'circuit', base: '#0c120a', line: '#a6ff2b', glow: '#eaffc0', metal: .4, rough: .35 }],
  ['deagle', 'moltengold', 'Molten Gold', 'pink', { type: 'lava', base: '#d9a73a', crack: '#ff4d0a', dark: '#3a1a05', metal: 1, rough: .22 }],
  ['awm', 'wyvern', 'Wyvern', 'red', { type: 'scales', base: '#7a0d12', edge: '#ffb347', deep: '#1a0204', metal: .6, rough: .25 }],
  ['ak47', 'inferno', 'Inferno', 'red', { type: 'flames', base: '#140806', c1: '#ff3d00', c2: '#ffb300', c3: '#fff1a8', metal: .3, rough: .35 }],
  // Prism
  ['glock', 'prism', 'Prism', 'blue', { type: 'shards', colors: ['#fbe7ff', '#a7e8ff', '#ffd1e8', '#c9b8ff'], metal: .3, rough: .35 }],
  ['famas', 'arctic', 'Glacier', 'blue', { type: 'camo', colors: ['#dff4ff', '#8ec9e8', '#4d86a8', '#f6fbff'], scale: 5, metal: .1, rough: .5 }],
  ['mp9', 'neon', 'Neon Pulse', 'blue', { type: 'neon', base: '#0a0a12', colors: ['#2bd2ff', '#ff3cac', '#a6ff2b'], metal: .3, rough: .4 }],
  ['usp', 'neonnoir', 'Neon Noir', 'purple', { type: 'neon', base: '#09090d', colors: ['#ff2d55', '#ffcc00', '#5ac8fa'], metal: .3, rough: .35 }],
  ['awm', 'dune', 'Desert Hydra', 'purple', { type: 'scales', base: '#b8925c', edge: '#ecd9a8', deep: '#5d4426', metal: .2, rough: .55 }],
  ['ak47', 'synthwave', 'Synthwave', 'pink', { type: 'synth', top: '#12052b', mid: '#ff2d95', sun: '#ffb347', line: '#7a5cff', metal: .2, rough: .4 }],
  ['m4a1', 'goldrush', 'Gold Rush', 'pink', { type: 'gold', base: '#e0b44a', metal: 1, rough: .18 }],
  ['deagle', 'blaze', 'Blaze', 'red', { type: 'flames', base: '#1c0d04', c1: '#ff6a00', c2: '#ffd000', c3: '#ffffff', metal: .4, rough: .3 }],
  ['m4a1', 'aurora', 'Aurora', 'red', { type: 'fade', colors: ['#2bffd1', '#4f7bff', '#c04fff'], metal: .8, rough: .18 }],
];

export const ITEMS = {};

// Default "Factory" skins (always owned, not in inventory)
for (const w of Object.values(WEAPONS)) {
  if (['pistol', 'smg', 'rifle', 'sniper'].includes(w.type)) {
    ITEMS[`${w.id}_factory`] = {
      id: `${w.id}_factory`, kind: 'skin', weapon: w.id, name: `${w.name}`, skinName: 'Factory', rarity: 'default', isDefault: true,
      finish: { type: 'factory', metal: .55, rough: .45 },
    };
  }
}
ITEMS.knife_default = { id: 'knife_default', kind: 'knife', knife: 'tactical', name: 'Standard Knife', skinName: 'Standard', rarity: 'default', isDefault: true, finish: { type: 'steel', base: '#9aa1ab', metal: 1, rough: .4 }, noWear: true };

for (const [weapon, sid, name, rarity, finish] of SKIN_LIST) {
  const id = `${weapon}_${sid}`;
  ITEMS[id] = { id, kind: 'skin', weapon, name: `${WEAPONS[weapon].name} | ${name}`, skinName: name, rarity, finish, float: [0, 1] };
}
for (const [kid, k] of Object.entries(KNIVES)) {
  for (const [fid, f] of Object.entries(KNIFE_FINISHES)) {
    const id = `${kid}_${fid}`;
    ITEMS[id] = {
      id, kind: 'knife', knife: kid, name: `★ ${k.name} | ${f.name}`, skinName: f.name, rarity: 'gold',
      finish: f.finish, float: f.float || [0, 0], noWear: !!f.noWear, weight: f.weight,
    };
  }
}

const byCase = (ids) => ids.map((s) => s);
export const CASES = {
  genesis: {
    id: 'genesis', name: 'Genesis Case', colors: ['#ffb347', '#7a3b0c'],
    items: {
      blue: byCase(['glock_bubblegum', 'usp_arctic', 'mp9_toxic', 'famas_sanddune']),
      purple: ['deagle_carbon', 'm4a1_polarwave', 'ak47_jungle'],
      pink: ['ak47_blazecircuit', 'awm_thunderhead'],
      red: ['ak47_jadedragon', 'm4a1_hyperion'],
      gold: 'knives',
    },
  },
  viper: {
    id: 'viper', name: 'Viper Case', colors: ['#5dff8a', '#0c3a1b'],
    items: {
      blue: ['glock_neongrid', 'mp9_midnight', 'famas_retrowave', 'usp_cobalt'],
      purple: ['ak47_midnightcarbon', 'deagle_cobalthex', 'mp9_venom'],
      pink: ['m4a1_cyberlime', 'deagle_moltengold'],
      red: ['awm_wyvern', 'ak47_inferno'],
      gold: 'knives',
    },
  },
  prism: {
    id: 'prism', name: 'Prism Case', colors: ['#c9a2ff', '#2b1460'],
    items: {
      blue: ['glock_prism', 'famas_arctic', 'mp9_neon'],
      purple: ['usp_neonnoir', 'awm_dune'],
      pink: ['ak47_synthwave', 'm4a1_goldrush'],
      red: ['deagle_blaze', 'm4a1_aurora'],
      gold: 'knives',
    },
  },
  elite: {
    id: 'elite', name: 'Elite Case', colors: ['#ff5d6c', '#3a0610'], special: true,
    odds: { purple: 58, pink: 22, red: 10, gold: 10 },
    items: { purple: [], pink: [], red: [], gold: 'knives' },
  },
  legend: {
    id: 'legend', name: 'Legend Knife Box', colors: ['#e4ae39', '#2a1c02'], special: true,
    odds: { gold: 100 },
    items: { gold: 'knives' },
  },
};
// Elite case = every purple+ item from the normal cases
for (const c of ['genesis', 'viper', 'prism']) {
  for (const r of ['purple', 'pink', 'red']) CASES.elite.items[r].push(...CASES[c].items[r]);
}
for (const c of Object.values(CASES)) {
  ITEMS[`case_${c.id}`] = { id: `case_${c.id}`, kind: 'case', caseId: c.id, name: c.name, rarity: c.special ? 'red' : 'blue' };
}
export const RANDOM_CASE_POOL = ['genesis', 'viper', 'prism'];

export const KNIFE_IDS = Object.keys(ITEMS).filter((id) => ITEMS[id].kind === 'knife' && !ITEMS[id].isDefault);

export function caseOdds(c) { return c.odds || DEFAULT_ODDS; }

export function caseItemList(c) {
  const out = [];
  for (const [r, list] of Object.entries(c.items)) {
    if (list === 'knives') continue;
    for (const id of list) out.push(id);
  }
  return out;
}

// Local (offline) roll. The online version of this runs inside Postgres (see supabase/schema.sql).
export function rollCase(caseId, rnd = Math.random) {
  const c = CASES[caseId];
  const odds = caseOdds(c);
  let x = rnd() * Object.values(odds).reduce((a, b) => a + b, 0);
  let rarity = 'blue';
  for (const [r, w] of Object.entries(odds)) { if ((x -= w) <= 0) { rarity = r; break; } }
  let defId;
  if (c.items[rarity] === 'knives') {
    const total = KNIFE_IDS.reduce((s, id) => s + ITEMS[id].weight, 0);
    let y = rnd() * total;
    defId = KNIFE_IDS[KNIFE_IDS.length - 1];
    for (const id of KNIFE_IDS) { if ((y -= ITEMS[id].weight) <= 0) { defId = id; break; } }
  } else {
    const list = c.items[rarity];
    defId = list[Math.floor(rnd() * list.length)];
  }
  const it = ITEMS[defId];
  const [f0, f1] = it.float || [0, 1];
  const float = it.noWear ? null : +(f0 + rnd() * (f1 - f0)).toFixed(6);
  const seed = Math.floor(rnd() * 1000);
  return { def: defId, float, seed };
}

export function itemDisplay(inv) {
  const it = ITEMS[inv.def];
  if (!it) return { name: inv.def, rarity: 'default', color: '#888' };
  return { ...it, color: RARITIES[it.rarity].color, wear: it.kind === 'case' || it.noWear ? '' : wearName(inv.float) };
}

// ------------------------------------------------------------ trade up contracts
// 10 skins of one rarity -> 1 skin of the next rarity, from the collection (case) of one of the inputs
// (picked at random, so 7 Viper + 3 Prism inputs = 70% Viper). 5 Legendary skins -> 1 ★ knife.
// The new item's wear is the average wear of the inputs, mapped onto its own wear range.
export const TRADE_NEXT = { blue: 'purple', purple: 'pink', pink: 'red', red: 'gold' };
export const tradeNeed = (rarity) => (rarity === 'red' ? 5 : 10);
export const COLLECTIONS = ['genesis', 'viper', 'prism'];
export function collectionOf(defId) {
  const r = ITEMS[defId]?.rarity;
  return COLLECTIONS.find((c) => Array.isArray(CASES[c].items[r]) && CASES[c].items[r].includes(defId)) || null;
}
// possible results with their chance (0..1), for the contract screen
export function tradeUpOutcomes(inputs) {
  if (!inputs.length) return [];
  const rarity = ITEMS[inputs[0].def]?.rarity, next = TRADE_NEXT[rarity];
  if (!next) return [];
  if (next === 'gold') {
    const total = KNIFE_IDS.reduce((s, id) => s + ITEMS[id].weight, 0);
    return KNIFE_IDS.map((id) => ({ def: id, chance: ITEMS[id].weight / total })).sort((a, b) => b.chance - a.chance);
  }
  const out = new Map();
  const per = {};
  for (const i of inputs) { const c = collectionOf(i.def); if (c && CASES[c].items[next]?.length) per[c] = (per[c] || 0) + 1; }
  const n = Object.values(per).reduce((a, b) => a + b, 0);
  for (const [c, k] of Object.entries(per)) {
    const list = CASES[c].items[next];
    for (const id of list) out.set(id, (out.get(id) || 0) + (k / n) / list.length);
  }
  return [...out.entries()].map(([def, chance]) => ({ def, chance })).sort((a, b) => b.chance - a.chance);
}
export function tradeUpFloat(inputs, outDef) {
  const it = ITEMS[outDef];
  if (it.noWear) return null;
  const norm = inputs.map((i) => { const d = ITEMS[i.def], [a, b] = d.float || [0, 1]; return b > a && i.float != null ? (i.float - a) / (b - a) : 0; });
  const avg = norm.reduce((s, v) => s + v, 0) / Math.max(1, norm.length);
  const [f0, f1] = it.float || [0, 1];
  return +(f0 + avg * (f1 - f0)).toFixed(6);
}
// offline roll (the online version runs in Postgres: supabase/tradeup.sql)
export function rollTradeUp(inputs, rnd = Math.random) {
  const outs = tradeUpOutcomes(inputs);
  if (!outs.length) throw new Error('These items cannot be traded up');
  let x = rnd(), def = outs[outs.length - 1].def;
  for (const o of outs) { if ((x -= o.chance) <= 0) { def = o.def; break; } }
  return { def, float: tradeUpFloat(inputs, def), seed: Math.floor(rnd() * 1000) };
}
export function tradeUpCheck(inputs) {
  if (!inputs.length) return 'Add skins to the contract';
  const r = ITEMS[inputs[0].def]?.rarity;
  if (inputs.some((i) => ITEMS[i.def]?.kind !== 'skin')) return 'Only weapon skins can be traded up';
  if (inputs.some((i) => ITEMS[i.def].rarity !== r)) return 'All skins must be the same rarity';
  if (!TRADE_NEXT[r]) return 'That rarity cannot be traded up';
  const need = tradeNeed(r);
  if (inputs.length !== need) return `Add ${need - inputs.length} more ${RARITIES[r].name} skin${need - inputs.length === 1 ? '' : 's'}`;
  if (!tradeUpOutcomes(inputs).length) return 'None of these collections has a higher rarity';
  return null;
}
