# FRAGLINE

**Play it:** https://fragline-game.pages.dev/ (Cloudflare) · also https://aykutalpaslan11-design.github.io/fragline/

> In this repository the website folder is `docs/`. Wherever this README says `site/`, use `docs/`.


A free, browser-based tactical shooter with CS-style core mechanics, accounts, XP, cases, skins and knives.
Everything runs on free services: static hosting + the Supabase free tier + peer-to-peer matches. **No paid servers.**

## What's in it

- **Core gameplay (CS-style):** Source-like movement (acceleration, friction, air strafing, crouch-jump, walk), weapon recoil spray patterns, first-shot accuracy, movement/jump inaccuracy, headshot/armor damage model, economy with loss bonus, buy menu, bomb plant/defuse (kit), halftime team swap, HE / flash / smoke grenades, radar, killfeed, scoreboard, spectating.
- **Modes:** Defuse (1v1, 2v2, 3v3, 5v5) and Deathmatch, on two original maps (Dunebreak, Outpost).
- **Versus bots:** 4 difficulties. Bots buy, push sites, plant, hold, retake, defuse, control recoil and react with human-like delay.
- **Online matchmaking:** queues for 1v1 / 2v2 / 3v3 / 5v5 / Deathmatch. One player hosts, others connect peer-to-peer (WebRTC). Optional "fill with bots after 45 s". If someone disconnects, a bot takes over.
- **Accounts:** sign up / sign in (email + password), CS2-style main menu with your agent and equipped weapon.
- **Progression:** 20 XP per kill (+5 headshot, +40 win; bot matches 50–120% by difficulty). Every level needs more XP than the last. **Every level-up drops a random case**; milestone levels (5, 10, 15, 20, 25, 30, 40, 50, 75, 100) also give titles, badges, an Elite Case (10% knife) or a Legend Knife Box (guaranteed knife).
- **Cases & skins:** 5 cases, 31 weapon skins across 5 rarities, wear values (float) and pattern seeds, CS-style spinning reel.
- **Trade Up contracts:** 10 skins of one rarity → 1 skin of the next rarity (from the case of one of your skins, wear = their average). 5 Legendary skins → a ★ knife. Runs on the server online, so it can't be faked.
- **Knives:** Karambit, Butterfly Knife, Bayonet in Vanilla, Night Ops, Damascus Steel, Case Hardened, Tiger Claw, Dusk Fade, Sapphire, Ruby, Black Pearl and **Emerald** — all obtainable from cases.
- **Inspect:** press **F** in game. Every knife has its own CS2-style inspect (karambit: three quick spins round your finger, catch, show both sides; butterfly: close-rollover-open twice, an aerial, catch; bayonet: tossed and caught; default knife turns in the hand), and the karambit and butterfly have trick draw animations too; guns turn to show both sides. Works while walking. There is also a 3D inspect view in the inventory (drag to rotate, scroll to zoom).
- **Graphics:** HDR rendering with bloom, filmic tone mapping and a warm CS2-style colour grade, anti-aliasing (MSAA on High, FXAA on Medium), sharp sun shadows that follow you, soft ambient occlusion in corners and along wall bases, drifting clouds and distant dunes and rooftops past the map edge. Your gun and hands are lit by the sun and darken in shade.
- **Effects:** star-shaped muzzle flashes that light up the walls and your hands, shell casings flying out of the ejection port, fast tracer streaks, sparks and dust on impacts, blood spray in the direction of the shot.
- **Characters & animation:** soldiers with faces, helmets/headsets, plate carriers with webbing and pouches (made in Blender, with baked ambient occlusion). They lean into runs, tuck their legs when jumping, kick back when firing, swap magazines when reloading, and crumple to the ground when killed (falling away from the shooter, harder on headshots).
- **Spectating (CS2-style):** when you die you briefly see your killer, then you watch a living teammate in first person, with their gun, aim, scope and ammo. Press Jump to switch between first and third person, click for the next player.
- **First-person arms:** rigged arms with jointed fingers (made in Blender). Fingers wrap each grip, the support hand grabs the magazine when reloading, and lets go when a gun is inspected.
- **Friends & lobbies:** add friends by username, see who is online, invite them to your lobby (up to 5) and play together — versus bots on one team, split teams, or queue for online matches as a group.
- **Settings in game:** press Esc → Settings to change sensitivity, crosshair, keybinds and more without leaving the match.
- **Keybinds:** two keys per action, including mouse buttons and the scroll wheel (Jump is on Space **and** Wheel down by default, for bunny hopping).
- **Developer console:** press **~** (or F2). Type `help` for the list.
- **Runs on school PCs:** models and textures are generated in code (tiny download, ~1 MB total), static geometry is merged into a few draw calls, and a "low" preset is picked automatically on weak machines (no shadows, lower render scale). You can also lower *Render scale* in Settings.
- **Sound:** all sounds are synthesized (no audio files), with positional footsteps and gunshots.

## 1. Try it on your computer

ES modules need a web server (opening `index.html` directly will not work). Pick one:

```bash
# Python (already on most PCs)
cd site
python -m http.server 8080
# then open http://localhost:8080
```

or `npx serve site`, or the "Live Server" extension in VS Code.

Without Supabase keys the game runs in **offline mode**: accounts and items are saved in that browser only, and the online queue only finds players in *other tabs of the same browser* (handy for testing online play: open two tabs, sign into two different accounts, queue in both).

## 2. Put it online for free

### a) Host the website — Cloudflare Pages (free)
Easiest with GitHub (every push updates the site by itself):
1. Put the project in a GitHub repository.
2. <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pick the repository.
3. Build command: *(none)*. Build output directory: the folder that holds `index.html` (`site`, or `docs` in the GitHub copy of this project). Deploy.

Without GitHub: **Pages → Upload assets**, name the project (this becomes `your-name.pages.dev`) and drag in the **`site`** folder. Re-upload it whenever you change something.

### b) Real accounts, inventory and matchmaking — Supabase (free)
1. Create a free project at <https://supabase.com>.
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, click **Run**. (Safe to run again later.)
   If your database was set up before friends / trade ups were added, also run `supabase/friends.sql` and `supabase/tradeup.sql` once.
3. **Authentication → Sign In / Providers → Email:** turn **Confirm email** off if you want players to log in straight away (otherwise they must click the email link first).
4. **Authentication → URL Configuration:** set *Site URL* to your Pages URL.
5. **Project Settings → API:** copy the **Project URL** and the **anon public** key into `site/js/config.js`:
   ```js
   SUPABASE_URL: 'https://xxxx.supabase.co',
   SUPABASE_ANON_KEY: 'eyJhbGciOi...',
   ```
   The anon key is meant to be public. The database is locked down with row-level security; players can only change their data through server functions, and **case opening and XP happen on the server**, so they can't be faked from the browser console.
6. Re-upload `site/` to Cloudflare Pages. Done.

### Free-tier notes
- Supabase pauses a free project after about a week with no activity; un-pause it from the dashboard.
- Supabase Realtime (used only for the matchmaking queue and connection setup) allows 200 simultaneous connections on the free plan. Gameplay traffic goes directly between players, so it costs nothing.
- Some school or office networks block peer-to-peer connections. If players can't connect, add a free TURN relay (for example the free tier at metered.ca) to `ICE_SERVERS` in `site/js/config.js`.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| WASD | move | Shift | walk (silent) |
| Ctrl / C | crouch | Space | jump |
| Mouse 1 / 2 | fire / scope, knife stab, lob grenade | R | reload |
| 1 / 2 / 3 / 4 / 5 | primary / pistol / knife / grenades / bomb | Q | last weapon |
| B | buy menu | E | plant / defuse |
| F | inspect | G | drop bomb |
| Tab | scoreboard | Esc | menu & settings |
| ~ or F2 | developer console | Wheel down | jump (bunny hop) |

Every key can be changed in **Settings → Keybinds** (two keys per action).

While you play, the game goes fullscreen and locks the keyboard, so crouch + W (Ctrl+W) or crouch + R (Ctrl+R) can't close or reload the tab. Hold **Esc** to leave fullscreen. You can switch this off in Settings.

### Console commands
`help`, `sensitivity`, `fov_desired`, `viewmodel_fov`, `volume`, `r_renderscale`, `cl_showfps`, `cl_showpos`, `cl_bob`, `cl_crosshairsize/gap/thickness/dot/color`, `bind <key> <action>` (e.g. `bind mwheeldown +jump`), `unbind`, `unbindall`, `binds`, `status`, `kill`, `disconnect`.
In your own bot matches, after `sv_cheats 1`: `god`, `give <weapon>`, `impulse 101`, `sv_infinite_ammo 1`, `bot_add`, `bot_add_t`, `bot_add_ct`, `bot_kick`, `bot_stop 1`, `mp_restartgame`.

## Customising

- **Rename the game:** change `FRAG<span>LINE</span>` in `site/index.html` (logo spots), the `<title>`, and `GAME_NAME` in `site/js/config.js`.
- **Weapons:** `site/js/data/weapons.js` (damage, fire rate, recoil patterns, prices, speeds).
- **Skins, cases, knives, drop odds:** `site/js/data/items.js`. Each skin's look is a procedural "finish" (camo, gem, fade, scales, circuit, flames…) — copy one and change the colors.
- **XP & rewards:** `site/js/data/progression.js`.
- After changing items or progression, regenerate the database file and run it again in Supabase:
  ```bash
  node tools/gen-sql.mjs     # rewrites supabase/schema.sql (needs Node.js 18+)
  ```
- **Player models:** made in Blender by `tools/blender_agents.py` (soldiers, rigged), `tools/blender_fp_arms.py` (first-person arms with finger bones) and `tools/blender_glove.py` (fallback glove). Edit and re-run with Blender 4.2+: `blender -b -P tools/blender_agents.py -- site/assets`. The game animates the bones itself (walk cycle, crouch, aim, hands locked to the weapon with IK).
- **Play offline without Supabase:** add `?offline` to the address (e.g. `http://localhost:8080/?offline`).
- **Maps:** `site/js/render/maps.js`. Maps are built on a grid with `carve()` (open space), `level()` (raised floor), `put()` (crates, half walls, barrels), `roof()`, `arch()`, `palm()`. Bots path-find on the same grid automatically.

## Project layout

```
site/                 ← upload this folder
  index.html, css/style.css
  js/main.js          app start, match launching
  js/backend.js       accounts/inventory (Supabase or offline)
  js/net.js           matchmaking + peer-to-peer netcode
  js/sim/             world rules, movement physics, bots
  js/game/            first-person client, HUD, viewmodel, effects
  js/render/          procedural models, skin textures, maps, menu/inspect viewers
  js/ui/menu.js       menus, inventory, case opening, career, friends
  js/ui/settingsui.js settings panel (main menu + in game), keybinds
  js/social.js        friends, online status, lobbies, invites
  js/game/console.js  developer console
  js/data/            weapons, items, progression
  vendor/             three.js + supabase-js (bundled, no CDN needed)
supabase/schema.sql   database: tables, security, case/XP/friends functions
supabase/friends.sql  friends only (for databases made before friends existed)
supabase/tradeup.sql  trade up contracts only (same idea)
tools/gen-sql.mjs     regenerates schema.sql from the item data
```

## Known limits / ideas for next steps
- The match host is trusted (as in any peer-to-peer game), and XP reports are rate-limited and capped rather than fully verified.
- No bullet penetration through walls, no weapon drops on the ground, bots don't throw grenades yet.
- All names, maps and skins are original. If you publish the game, don't add real CS2 names, logos, maps or skin artwork.
