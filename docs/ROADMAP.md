# Roadmap

Each milestone ends with something playable on the web and green tests.

## M1 — Play a real game against an opponent that adapts (web)

Scope:
- [x] Factory: CLAUDE.md, PLAN, ROADMAP, DECISIONS, test runner, CI.
- [x] `engine.js`: full rules (castling, en passant, promotion, check, mate,
      stalemate, 50-move, threefold, insufficient material), FEN, UCI, SAN.
      Perft-tested.
- [x] `search.js`: alpha-beta + quiescence, material + piece-square eval,
      iterative deepening with a time/node budget, multi-PV scores.
- [x] `mentor.js`: strength dial + flow controller + guardrails (no concept
      bait yet). Simulation shows win rate converging near target for
      synthetic players of several strengths.
- [x] `learner.js`: profile, strength from move quality, flow state.
- [x] `game.js` + `index.html`: board, tap-tap and drag moves, promotion
      picker, last-move and check highlights, flip, undo of one move pair
      (counts as a "takeback" in the learner), resign, new game, profiles
      (name only), site theme + `.game-back`, phone layout.
- [x] End of game: one turning point, replay the three moves on the board.
- [x] How to play page that says the opponent adapts.

Left for M1: real-device check on a mid-range phone (search time), SVG
pieces instead of Unicode glyphs, deploy to guavachess.com.

Out of scope for M1: concept bait, Maia-2, apps, sounds.

## M2 — Invisible teaching
- `concepts.js` detectors: hanging piece, knight fork, pawn fork, pin,
  skewer, back-rank mate, mate in 1/2, trapped piece.
- Per-concept Elo learner; focus concept choice; bait term in mentor.
- Turning-point picker uses concepts ("here a fork was waiting").
- Optional "tension pulse" when a big chance is on the board (off by default).

## M3 — Human-like opponent with Maia-2
- Decide runtime (D6): vendored onnxruntime-web vs our own inference code.
- Quantised model, size and latency budget on a mid-range phone.
- Below-1000 weakening on top of Maia's lowest bucket.

## M4 — Apps (iOS shell written 2026-12-08, awaiting first Xcode build)
- iOS and Android web-view shells (like Guava Merge), haptics bridge,
  paid once, no network permission. Store listings, privacy page on the site.

## M5 — Polish and ship
- Sounds, animations, accessibility pass, site listing, sitemap.
