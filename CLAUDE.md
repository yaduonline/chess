# Guava Chess — Strawberry Guava Labs

A chess game you just play. The opponent adapts to you, game by game and move
by move, so that you keep wanting to play and keep running into things you are
nearly ready to learn. No lessons, no puzzle drills, no menus of concepts.

Read `docs/PLAN.md` for the why and the design, `docs/ROADMAP.md` for what is
being built now, and `docs/DECISIONS.md` before changing anything it records.

## House rules (from Strawberry Guava Labs `games/prompt.md` — they win)

- **Copy the folder and open it.** `web/` is the game. It is plain HTML, CSS
  and vanilla JavaScript loaded with `<script>` tags. No frameworks, no
  bundler, no build step, no npm dependencies, no CDN.
- **Engine has no DOM.** Rules live in `web/engine.js`, the search in
  `web/search.js`, the adaptive opponent in `web/mentor.js`, concept detectors
  in `web/concepts.js`, the learner model in `web/learner.js`. Only
  `web/game.js` touches the page (and `web/viewer.js`, the shared-game
  page's own small UI, D45, and `web/admin.js`, the owner's admin page, D55). Every non-UI file works in Node and in the
  browser through the same UMD footer (`module.exports` or `window.X`).
- **Tests run in Node and the browser** against the same files the game runs:
  `node tests/run.js`. No test framework. Add a test with every rule or
  behaviour change. Perft numbers are the contract for move generation.
- **Plays offline, no ads, no tracking, no analytics.** All chess runs on
  the device. A signed-in player's games sync to their own account so
  progress follows them across devices (DECISIONS D27). Every install
  sends each game's small technical log with only a random install id, so
  problems are found without anyone reporting them (D37, D39; the player
  can stop it); the iOS app sends it only after the player agrees (D77). When the player asks to import their games, the browser
  asks Lichess or Chess.com for that username's public games directly
  (D51). A tip goes from the player's own tap on a plain link to Stripe's page (D57). Nothing else leaves the device. On guavachess.com every player has an
  account with a unique username after one free game (D42, D44; optional in the iOS app, D77); copies opened from disk or on
  another site still play without one.
- **Site look and feel.** Three-state theme tokens (`:root`, the dark media
  query, `[data-theme="dark"]`), canvas or SVG colours read from CSS custom
  properties and re-read on theme change, a Light / Dark / Auto choice
  with Auto following the device (D40), text at the device's size, no
  `.game-back` link (guavachess.com stands alone, D40), full screen, soothing desaturated colours, keyboard + mouse + touch, works on a
  phone at 360px wide, respects `prefers-reduced-motion`.
- **Apps are thin shells.** iOS and Android wrap `web/` in a web view, like
  Guava Merge. The iOS app is free at launch and may become paid once later (D78): no subscriptions, no ads; network
  only for account sync (D27). Native code only for haptics, storage and passkey sign-in (D29).
- **Cloud only when needed, and then Cloudflare.** The game is static files
  on guavachess.com. The only backend is accounts and sync: a Worker + D1
  on the same Cloudflare account (DECISIONS D22, D27). No chess on servers.

## Chess-specific rules

- **The opponent never lies about the rules and never cheats.** It may choose
  a weaker or more instructive move; it never sees anything the player can't.
- **Never patronise.** Above the beginner band the opponent does not hang a
  piece for free. Its help comes from choosing playable, complicated, human
  moves, not gifts. Guardrails live in `mentor.js` and have tests.
- **Be honest.** The How to play page says plainly that the opponent adapts.
- **Every tunable is in one config object** (`mentor.js` `DEFAULTS`) with a
  comment saying where the number came from (paper, simulation, or guess).
  Change numbers only with a simulation run in `tests/` showing the effect.
- **No engine or model whose licence conflicts with a paid App Store app.**
  No Stockfish or other GPL code (see DECISIONS D3). Maia-2 (MIT) is allowed
  with its notice kept; Maia-1 (GPL) and Maia-3 (AGPL) are not.

## Shipping

`web/` is served at guavachess.com by Cloudflare Workers static assets
(`wrangler.jsonc`, no build). strawberryguavalabs.com/games links to it; add
the listing and sitemap entry in that repo. `web/` must also work when opened
from disk or copied under `/games/chess/` on the main site, so use relative
paths for the game's own files.

## Working in this repo

- Branch per change, small PRs, tests green before review.
- Record a decision in `docs/DECISIONS.md` when you choose between real
  options, with the reason and what would make us revisit it.
- `web/prompt.md` is the game's own prompt (rules, features, feel, controls,
  structure), kept current like every other game's `prompt.md`.
