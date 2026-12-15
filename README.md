# Slopzilla 🦖

Multiplayer first-person browser game: grab supplies across **3 cities**, **shoot Slopzilla** to slow him down, and **escape** before he flattens you. Works on desktop and mobile from the same URL.

**Live:** [slopzilla.vercel.app](https://slopzilla.vercel.app)

## How it works

1. Pick your name. Other players see it above your head.
2. Get matched into a city room with up to **8 players** (bots fill empty seats).
3. **Scavenge** for 60 seconds. Walk over crates to collect supplies, ammo and medkits.
4. **Slopzilla arrives.** Shoot him to fill his stagger bar. That slows him, and a full bar knocks him down for a few seconds. He cannot be killed. Damage earns bonus points.
5. **Escape.** Stand in an evac zone for 3 seconds to bank what you carry. Get knocked out and you drop it all.
6. It is free-for-all. Shooting another player knocks supplies out of their hands.
7. Survive **3 cities**. Most banked points wins the tour.

## Controls

| | Desktop | Touch |
|---|---|---|
| Move | WASD | Left stick |
| Look | Mouse (click the game first) or arrow keys | Drag anywhere |
| Fire | Hold click, or F | FIRE button |
| Sprint | Shift | Push the stick all the way |
| Jump | Space | JUMP button |

## Local dev

```bash
npm install
npm run dev:party      # PartyKit on :1999
npm run dev            # Vite on :5173
npm test               # game-logic tests
```

## Game server address

The site finds its game server on its own. `npm run dev` uses the local PartyKit on port 1999. A built site uses `DEPLOYED_HOST` in `src/multiplayer/host.ts`.

To point somewhere else, set `VITE_GAME_SERVER_HOST`. The old `VITE_PARTYKIT_HOST` setting is no longer read.

## Deploy

### 1. PartyKit (game server)

```bash
npx partykit login
npm run deploy:party
```

It lands at `<name in partykit.json>.<your-account>.partykit.dev`. If you rename the project or deploy from another account, update `DEPLOYED_HOST` in `src/multiplayer/host.ts`. A test fails if the name stops matching.

Vercel does not deploy the game server. **Run this again whenever `party/` or `src/sim/` changes.**

### 2. Vercel (frontend)

Pushing to `main` deploys the site. No settings needed.

## Key files

The game rules run on the server. The browser runs the same movement code so your own player feels instant.

| File | Purpose |
|------|---------|
| `src/sim/config.ts` | Every tuning number: timers, speeds, damage, loot, bots |
| `src/sim/match.ts` | The rules: rounds, crates, shooting, PvP, escaping, scoring |
| `src/sim/slopzilla.ts` | Slopzilla: hunting, stomps, slop spit, the stagger bar |
| `src/sim/bots.ts` | Bot players |
| `src/sim/world.ts` | Builds each city from a seed |
| `src/sim/*.test.ts` | Tests for all of the above |
| `party/index.ts` | Game server. Passes messages between players and the rules |
| `party/matchmaker.ts` | Sends new players to the busiest room with a free seat |
| `src/store/index.ts` | Client state + PartySocket connection |
| `src/client/GameView.ts` | The 3D view. Draws each frame and plays effects for what happened |
| `src/client/city.ts`, `sky.ts`, `actors.ts`, `weapon.ts`, `effects.ts` | The city, the sky and light, players and Slopzilla, the held gun, shot and slop effects |
| `src/client/palette.ts` | Colours and the time of day for each round |
| `src/client/textures.ts` | Every texture, painted in code. No image files |
| `src/index.css` | HUD colours, fonts and shared text styles |
| `src/ui/Hud.tsx` | Lays out the HUD and picks the screen for each phase |
| `src/ui/hud/` | HUD parts: compass, evac markers, vitals, pack and ammo, standings, full screens |
| `src/ui/mobile/` | Touch stick and buttons |
