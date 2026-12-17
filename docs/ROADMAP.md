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
- [x] `concepts.js` detectors: loose piece, winning trade, fork, pin,
      skewer, discovered attack, back-rank mate, mate. (Trapped piece: later.)
- [x] Per-concept Elo learner, fed by every chance the player had.
- [x] Turning-point picker names the pattern ("a fork was waiting").
- [x] Focus concept choice and the bait term in the mentor, with a
      simulation showing synthetic players meet weak concepts more often
      without the score drifting from target (D26).
- Optional "tension pulse" when a big chance is on the board (off by default).

## M3 — Human-like opponent with Maia-2
- [x] Decide runtime (D6): our own inference code, `web/maia.js` (D24).
- [x] Quantised model: int8, 20.4 MiB, one static file; ~240 ms a move in
      V8 on a cloud CPU. Real mid-range phone timing still to check.
- [x] Below-1100 weakening on top of Maia's lowest bucket (D25, simulated).
- [x] Opponent uses Maia-2 from ply 10, search prior before (D24).

## M4 — Apps (iOS shell written 2026-12-08, awaiting first Xcode build)
- iOS and Android web-view shells (like Guava Merge), haptics bridge,
  paid once, no network permission. Store listings, privacy page on the site.

## M6 — Game records (PLAN §6.2, D28)
- [x] Every finished game stored as an immutable record (moves, per-move
      quality, chances, focus and its reason, bait moves, result, device).
- [x] Profile recomputed from records; migration from `guavachess.v1`.
- Later: move records from localStorage (~3 KB a game, ~1,500 games in
  5 MB) to IndexedDB or the server copy when M7 lands.

## M7 — Accounts and sync (D27, D29)
- [x] Worker + D1 on `guavachess.com/api/*`; passkey sign-in; sync of game
  records and the game in progress on the web (PR: M7 web, D33).
- [ ] iOS: native passkey sign-in (AuthenticationServices) and the
  `webcredentials:guavachess.com` associated domain, once the Apple team
  exists. Until then the app says to sign in at guavachess.com.

## M8 — Report card and "why this game" (PLAN §6.3, D30)
- Rating estimate with range (two methods), phase scores 0–10, pattern
  record, why each game's focus was chosen, past games with replay.

- [x] v1 (D36): Your progress card: rating with a range, phases 0–10, patterns
  and principles, what the game is working on and why, past games with
  replay. Next: Maia-2 match as the second rating method.

## M9 — Principles, not only tactics (catalogue doc, 2026-12-08)
- Split the evaluation into named terms (centre, development, king safety,
  pawn structure, piece activity, passed pawns, endgame king).
- Name every move by the term it gained or lost against the best move;
  per-principle ratings; principles join the shortlist. Opening principles
  first. Defensive side of tactics ("you walked into a fork") too.
- [x] Part 1 (D34): opening principles (centre, develop, castle, early
  queen, tempo) and defence (threats, double attacks, pins, mate threats,
  walking into tactics) are judged on every move and rated.
- Bring the remaining M9 entries of the settled curriculum (docs/CURRICULUM.md,
  D32) live: each needs a detector, then it joins the shortlist through
  `ChessCurriculum.live()`. Order: opening principles, defence, split
  tactics, basic endings, strategy terms.

## Engine strength (D49, 2026-12-10)
- [x] Modern search: transposition table, PVS, null move, LMR, SEE, multi-PV.
- [x] Our own trained evaluation network (Lichess CC0 evaluations).
- [x] Separate, deeper budget for judging moves; benchmark rerun.
- Next, if wanted: a bigger network on more of the 400 M positions, measured
  against phone speed.

## Import games from other sites (D51, 2026-12-10)
- [x] Lichess and Chess.com by username, PGN paste or file; judged on the
  device in a worker; records marked external, half weight, out of the
  flow dial; deduplicated by site id; synced like other records.
- Next, if wanted: import more than the newest 30 (paging), weight by time
  control from real records, Lichess OAuth for private games.

## M10 — Learned coaching (D59, D60)
- [x] Stage 0: Lichess study, does meeting a pattern predict finding it
  later? Result (2026-12-15): barely (+1.5 points), so feedback after a miss
  (D58) is the lever.
- [ ] Stage 1: chance model (will this player find this chance) weights the
  bait toward the player's edge; shortlist weighs how often a pattern can
  arise (D60).
- [ ] Stage 2: simulated-student bench comparing coaches.
- [ ] Stage 3 (optional): learned focus choice; distil planner to one net.
- [ ] Stage 4: real-player check against matched Lichess players.

## M11 — A visible coach at the player's own pace (D67, vision doc 2026-12-17)
Vision: https://claude.ai/artifact/AiC3SL26LFQ727T8FUoKAq. Approved by
Yadnyesh 2026-12-17 with one change: no weeks, players go at their pace.
- [x] Phase 1a: coach.js (leaks by cost × learnability, focus stages, recap
  picker), the coach page as home, focus on the plan line, why-sentences.
- [x] Phase 1b: game recap: 5-7 moments, animated board, captions, voice (D68).
- [x] Phase 1c: randomised feedback per key moment (reveal / retry / silent, D69).
- [x] Phase 2: Replays from your own positions, spaced by games; hint
  ladder; stars; Replay queue on the coach page (D70).
- [x] Phase 3a: next skills live by cost (careless moves, converting won
  positions, basic endgames) (D71).
- [x] Phase 3b: skill map, milestones, focus recap (D72).
- [x] Phase 3c: save the recap as a video (D73).
- [x] Phase 3d: rating calibrated with imported site ratings (D74; the
  Maia-2 population fit waits for phase 4 numbers).
- [x] Phase 4: product numbers from synced records; real-player check
  defined (D75). Running it needs real players (owner).

## M5 — Polish and ship
- Sounds, animations, accessibility pass, site listing, sitemap.
- [x] Findable (D44): static pages for search and AI assistants, Open Graph
  cards, JSON-LD, sitemap.xml, robots.txt, llms.txt, icons.
- [x] Coach searches (D46): ai-chess-coach, personal-chess-coach and faq
  pages, one JSON-LD source for every page, richer llms.txt, IndexNow.
- [x] Share a game (D45): a link that replays it on guavachess.com/replay and
  a picture of the board, the result and the move ratings.
