# Changelog

## 2026-12-08
- M1 kickoff merged (PR 1): rules engine, search, learner, adaptive opponent,
  playable web game with profiles and an end-of-game turning point.
- Factory: role skills (architect, engineer, reviewer, QA, release),
  `tools/qa.js` browser QA driver.
- QA fixes: game no longer hangs if the web worker fails to load (falls back
  to the main thread); title no longer wraps on a 360px phone; the replay's
  first frame highlights the move that set up the chance; the back link is
  hidden inside the apps.
- guavachess.com is live from `main` through Cloudflare Workers Builds.
- iOS app shell (`apps/ios`), not yet built on a Mac.
- M2 part 1: concept detectors, per-concept ratings, named turning points.
- Pieces: Unicode glyphs replaced by the Celtic SVG set (MIT) with a soft
  shadow, for smoother, slightly 3D pieces (D23).
- M3: the opponent plays Maia-2's human moves from ply 10, on the device in
  plain JS with 20 MiB int8 weights (PR 7).
- M2 part 2: each game has a focus pattern the player is nearly ready for,
  and the opponent quietly prefers human moves that leave one on the board.
- Curriculum v1 settled (D32): 74 skills from the Steps Method, Yusupov and
  Lichess themes in `web/curriculum.js`, coverage review in docs/CURRICULUM.md.
- M7 web: accounts with passkeys and sync across devices (records and the
  game in progress), Worker + D1 at /api, `tools/qa-sync.js` two-device QA.
- Accounts: names (PR 15), extra passkeys per account (PR 16), recovery codes (D35).
- M9 part 1 (D34): opening principles and defence judged per move and rated.
- M8 v1 (D36): Your progress report card.
- 2026-12-09 iPhone feedback: worker stall watchdog, no full-board redraw, per-game diagnostics (D37), game review with arrows for any game (D38), Progress opens at top, cleaner buttons and cards.
- 2026-12-09: game logs reach us from every player, signed in or not, with a random install id only (D39); How to play can stop it.
- 2026-12-09: menu replaces the back link and `?` button; Progress is a full page; text at device size; Theme Auto/Light/Dark (D40).
- 2026-12-09: game review rates every move (our own tiers and symbols), eval bar, All moves / Key moments tabs, steady board (D41).
- 2026-12-09: card buttons (Play on How to play) stay pinned while the text scrolls.
- 2026-12-09: account first with unique usernames, no local players (D42); game-over art and layout, big review step buttons (D43).
- 2026-12-09: guavachess.com is findable (D44): six static pages (humanlike bot, free game review, learn by playing, beginners, rating estimate, about), link-preview cards, structured data, sitemap, robots.txt, llms.txt, icons.
- 2026-12-09: share a game (D45): Share on the end card and in review makes a picture (board, result, your move ratings) and a link that replays the game on guavachess.com/replay; the game is in the link, not on a server.
- 2026-12-09: first game without an account, then sign up (D44).
- 2026-12-10: coaching benchmark (D48): `tools/bench/` checks move ratings against Stockfish on Lichess games and pattern names against Lichess puzzle themes; results in `docs/BENCHMARK.md`.
- 2026-12-10: stronger engine (D49): modern search (hash table, PVS, null move, LMR, SEE, multi-PV) and our own small neural evaluation trained on Lichess CC0 evaluations; deeper budget for judging moves; about +340 Elo over the old engine; blunder recall 44% → 62%, error recall 42% → 67% against Stockfish (`docs/BENCHMARK.md`); opponent temperature recalibrated.
- 2026-12-10: honest coaching counts (D50): chances in decided positions and plain recaptures no longer count, each game focuses on 3 patterns, new patterns start between your strength and their difficulty, and one game moves your strength estimate at most 150.

## 2026-12-10
- Import your games (D51, PR 38): Lichess or Chess.com by username, or PGN
  pasted or from a file; judged on the device, half weight, out of the flow
  dial, deduplicated and synced.
- The plan, visible (D52, PR 40): a line under the board names the patterns
  this game steers toward; the end card shows where each came up, whether
  Guava set it up, and whether you found it.
- Site leads with the steering (D53): new homepage title and card, pages
  "A chess bot that plays into your weak spots" and "Learn chess without
  puzzles", import and chance-count claims corrected.
- 2026-12-10: stronger baiting (D54): the opponent checks more of its natural moves, more deeply, for ones that set up your focus patterns, and prefers them more; about 2.5–3 focus chances a game in simulation, up from 1.5–2.
- 2026-12-10: Your progress has a graph of your level after each game, rebuilt from all your past games (D56). New owner-only admin page (guavachess.com/admin.html): players, games per player, each player's level and their level graph.
- Steering measured (D56): tests/gain.js, steered vs plain bot; weakest
  patterns come up 1.6-2x as often in simulation; stated on the steering page.
- 2026-12-11: optional tips (D57): "Buy us a coffee" in the menu, on the About page and rarely on the end card, linking to a Stripe Payment Link. Hidden until the link is set, and never in the apps.
- 2026-12-16: key moments (D58): when Guava's move leaves one of the game's patterns on the board, the line under the board says the next move matters (without saying where). After the move: "You found it", or an honest word on the move played and a Reveal button that shows the idea in the review. Records log the outcome so we can measure whether a reveal helps the next time.
- 2026-12-16: louder key moments (D62): the alert is a filled banner, the board glows with an accent ring, and a soft chime plays when it appears and when you find it. Sound On/Off in the menu.
- 2026-12-16: a pin that was already on the board is no longer called a missed chance, in new games and old ones (D63). Game review's "Key moments" tab is now "Highlights"; moves that were coaching key moments are marked ✦ there.
- 2026-12-16: a discovered attack in the review now names the piece that was uncovered and what it hits, with a red arrow along the opened line.
- 2026-12-16: Your games (D64): menu → Your games lists every past game, newest first, with the result, opponent, length and chances found; tap one to review it. Game review gets "what if": move any piece to play your own line for both sides, with the other side's best reply shown as an arrow (never played for you), every move rated, the eval bar following, and Back to game.
- 2026-12-17: Your coach (D67): between games the game opens on your coach: your one focus (what costs you the most and you can learn next), where you are in it (See it, Practise, Prove it) at your own pace, moments from your own games, what costs you the most and what you do well. Swap focus any time. A found key moment now says why it works.
- 2026-12-17: game recap (D68): the end card's Watch recap plays the game's 5-7 moments that mattered: the board moves to each one, arrows show the idea, a caption explains it and your device reads it aloud when Sound is on. Pause, Next, Full review, Done.
- 2026-12-17: feedback test (D69): key moments now come in three kinds at random (no alert at all, Reveal, or Try again from the same position), so we can measure which helps you find the idea next time. While you prove a focus, its chances come without an alert.
- 2026-12-17: Replays, hints and stars (D70): a chance you missed comes back on your coach page as a Replay, a short game from that exact position, after 2, then 5, then 10 more games until it sticks. At a key moment or a Replay you can ask for a hint: the piece, then the square, then the move (a hinted find counts as practice). Stars count what you found on your own.
- 2026-12-17: four more skills tracked (D71): converting a winning position (keep the win, trade down when ahead), mating with king and queen, mating with king and rook, and an active king in the endgame. A win you let slip comes back as a Replay to win again.
- 2026-12-17: skill map and milestones (D72): your coach page shows every skill the game tracks and where you are with each, milestones you have earned and the next one, and when you finish a focus it tells the story back once: how you did before, while you worked on it, and your own finds. The end card notes a new milestone in one line.
- 2026-12-17: save the recap as a video (D73): Save video on the recap bar makes a short captioned video of your game's key moments on your device, ready to keep or share.
- 2026-12-17: Your progress translates your level into Lichess or Chess.com terms (D74) once you import at least 5 games from that site and speed: "About 1720 on Lichess blitz", with how it was worked out.
- 2026-12-17: the admin page counts the coach's product numbers over all players (D75): return funnel, focuses finished, Replays, hints, and whether a finished focus's pattern is found more often afterwards. The real-player check and its pass marks are in DECISIONS D75.
- 2026-12-18: the review says why (D76): every slip and costly move now gives the reason, a principle like a fork it allowed, a piece left unprotected, castling given up or pieces left at home, plus "See what happens" to step through the next few moves on the board, "See" the better move's line, other replies that punish it too, and the other good moves you had.
