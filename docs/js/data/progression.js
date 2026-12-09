// XP curve and level rewards. Mirrored in supabase/schema.sql (keep in sync).
export const XP = { kill: 20, headshot: 5, win: 40, botMult: { easy: 0.5, normal: 0.75, hard: 1, expert: 1.2 } };

// XP needed to go from `level` to `level + 1` — grows every level.
export function xpForLevel(level) { return 100 + 30 * (level - 1); }

export const TITLES = {
  rookie: { name: 'Rookie', level: 1 },
  recruit: { name: 'Recruit', level: 5 },
  gunslinger: { name: 'Gunslinger', level: 10 },
  sharpshooter: { name: 'Sharpshooter', level: 15 },
  veteran: { name: 'Veteran', level: 20 },
  elite: { name: 'Elite Operator', level: 30 },
  master: { name: 'Master', level: 40 },
  legend: { name: 'Legend', level: 50 },
  mythic: { name: 'Mythic', level: 75 },
  immortal: { name: 'Immortal', level: 100 },
};

export const BADGES = {
  bronze: { name: 'Bronze Star', icon: '🥉', level: 5 },
  silver: { name: 'Silver Star', icon: '🥈', level: 10 },
  gold: { name: 'Gold Star', icon: '🥇', level: 20 },
  platinum: { name: 'Platinum Shield', icon: '🛡️', level: 30 },
  diamond: { name: 'Diamond', icon: '💎', level: 50 },
  crown: { name: 'Crown', icon: '👑', level: 100 },
};

// Extra rewards on top of the normal random case at milestone levels.
export const MILESTONES = {
  5: { title: 'recruit', badge: 'bronze' },
  10: { title: 'gunslinger', badge: 'silver', case: 'prism' },
  15: { title: 'sharpshooter' },
  20: { title: 'veteran', badge: 'gold' },
  25: { case: 'elite' },
  30: { title: 'elite', badge: 'platinum' },
  40: { title: 'master', case: 'elite' },
  50: { title: 'legend', badge: 'diamond', case: 'legend' },
  75: { title: 'mythic', case: 'legend' },
  100: { title: 'immortal', badge: 'crown', case: 'legend' },
};

export function nextMilestone(level) {
  const lv = Object.keys(MILESTONES).map(Number).sort((a, b) => a - b).find((l) => l > level);
  return lv ? { level: lv, ...MILESTONES[lv] } : null;
}
