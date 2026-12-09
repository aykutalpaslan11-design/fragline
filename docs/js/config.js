// ---------------------------------------------------------------------------
// FRAGLINE configuration
// 1) Create a free project at https://supabase.com
// 2) Run supabase/schema.sql in the SQL editor
// 3) Paste your Project URL and anon public key below (these are safe to publish:
//    the database is protected by row-level security and server-side functions).
// Leave them empty to run in offline mode (accounts saved in this browser only).
// ---------------------------------------------------------------------------
export const CONFIG = {
  GAME_NAME: 'FRAGLINE',
  SUPABASE_URL: 'https://svbysdncthfvbbyqcjab.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_l2cGsUa04XaXmbTmZkRZtw_2G9G-U8s', // publishable key (public by design)
  // Extra ICE servers for players behind strict networks (optional TURN, e.g. a free metered.ca relay).
  ICE_SERVERS: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};
