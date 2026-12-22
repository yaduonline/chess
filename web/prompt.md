# Guava Chess — game prompt

_In development; see `docs/ROADMAP.md`. This file describes the
game as it will ship and is kept current as pieces land._

A game of chess against an opponent who adapts to you. It plays like a person
around your level, keeps games close and winnable, and keeps steering into
positions with something you are nearly ready to see. No lessons, no puzzles,
no ratings to chase.

## Rules
- Standard chess: castling, en passant, promotion (you pick the piece),
  check, checkmate, stalemate, fifty-move rule, threefold repetition,
  insufficient material.
- You play White or Black (alternating by default).

## The opponent
- Plays human-like moves at a strength set from how well you have been
  playing, not from wins and losses. It opens from a book of how often
  people at its strength play each move (`book.js`, counted from public
  Lichess games, CC0; D66), with their variety. From the tenth ply on, or
  as soon as the game leaves the book, "human-like" means Maia-2 (MIT), a
  model of what people at each rating play, running on the device; when
  the model isn't loaded, a search-based prior plays.
- Keeps your score near a target (55% to start, draws count half), easing off
  after a rough patch and pushing harder when you are cruising.
- Never hangs a piece for free once you are past the beginner stage; it helps
  by choosing messier, fightable positions instead.
- The How to play page says plainly that the opponent adapts to you.

## Features
- Profiles on this device, by name only. No accounts.
- One takeback per move pair.
- At the end: one turning point, replayable on the board in a few seconds,
  named when a pattern explains it ("a fork was waiting for you").
- Quietly tracks, per player, which patterns they find and which they miss.
- Game saved after every move and restored on launch. Every finished game is kept as a record with its highlights and key moments, the game's focus pattern and why it was chosen.

- Import your games (D51): menu → Import your games. Lichess or Chess.com username (the browser asks the site directly), or a PGN pasted or chosen as a file. Your moves are judged on the device like a game here, in a background worker; the games join your records marked as imported, teach your profile at half weight, never change how hard Guava plays, show in Your progress with the opponent's name and site, and sync. Bullet, variants and very short games are skipped; the same game is never added twice.
- The plan (D52): a muted line under the board names the game's shortlist ("This game, Guava steers toward a fork, a pin or a skewer. Watch for them."). The end card lists only the patterns that came up, one short row each ("Fork · Found, move 14 ›"); a row opens the review at that move. Its buttons (Play again, Review game, then Your progress and Share) stay pinned in view, and on a phone the card uses the whole screen (D65).
- Key moments (D58, `keys.js`): when the opponent's move leaves a chance on the shortlist, the plan line turns into "Key moment. Your next move matters for your progress. Take your time." It never names the pattern or the square. After the move, a deeper check decides: found ("You found it: a fork. Well spotted!"), missed (the player's own move graded honestly first, e.g. "Good move. There was an even stronger idea here, though." then Reveal, which opens the review of the game so far at that move), or no real chance after all ("Good move."). At most 4 alerts a game. The alert is a filled accent banner (✦, two soft pulses, none with reduced motion), the board wears an accent ring and the status reads "Your move · key moment"; a soft two-note chime plays when it appears and a three-note rise when you find it (Web Audio, no files; D62). Menu → Sound On/Off (`guavachess.sound`), on by default; turning it on plays the chime once. Records keep each key move (pattern, outcome, revealed, retried after a take-back), and the admin page counts whether the next chance of the same pattern was found after a find, a reveal, or a miss left alone.
- Your coach (D67, `coach.js`): between games the game opens on the coach page (also the toolbar's Coach button, menu → Your coach, the end card's Your coach, and the Coach link in the plan line). It shows one focus at a time, chosen as what costs the player the most in their last 20 games (drop in winning chances per game) times how learnable it is now, with the stage the player is at: See it (two moments from their own games, each opening the review there), Practise (find it 3 times anywhere), Prove it (3 of the last 4 chances in games without hints, starting 3 games after practice). No dates: a focus ends when the games show it. Swap focus picks the next one. Below: what costs you the most (top 3, with a bar), what you do well, finished focuses. The plan line under the board leads with "Focus: …". A found key moment says why ("You found it: a fork, knight fork on f7 hitting queen and rook. Well spotted!").
- Feedback test (D69): each new key moment gets an arm at random (keys.js CFG.arms): silent 20% (no alert, no word after), reveal 40% (as above), retry 40% (after a miss, Try again takes the move back with the chance still there; Reveal after a second miss). A coach focus in Prove it gets no alert (arm prove). Records keep key.arm; the admin line compares the next find after each.
- Replays (D70): a missed chance of the focus (or a top leak) comes back on the coach page as a short game from that position, due after 2, 5 and 10 more games (counted in games, not days); four player moves, then a card (Got it / Not this time, See it, Your coach, Play a game, Next replay). Replays never count as games. Hints at a key moment or a Replay's first move: piece, then square, then the move with an arrow; hinted finds count as practice only. Stars: one per unhinted find, two per Replay passed.
- Skill map and milestones (D72): the coach page lists every tracked skill by family (finished, focus now, strong, costs you, met; not met yet in one line), milestones earned (games, stars, finds, replays, focuses) and the next one; a finished focus is told back once at the top (before, during, your finds; On to the next). The end card adds one line for a new milestone or a finished focus.
- Recap video (D73): Save video on the recap bar draws the recap on a 1080×1350 canvas (board, arrows, captions) and records it with MediaRecorder (MP4 or WebM) in real time, then Save (share sheet on phones, download elsewhere). Silent: device voices cannot be recorded. Nothing is uploaded.
- Site terms (D74): Your progress adds "About N on Lichess blitz" (or Chess.com, by speed) when 5+ imported games from that site and speed exist: the player's own site rating against our estimate for the same moves, the gap added to the current estimate, explained in words.
- Game recap (D68): the end card's Watch recap opens the review and plays it like a short video: an intro (result, length, how many moments), then each of the game's 3-7 moments (coach.js recap: key moments and the focus first, then the costliest, then good finds) with the board playing forward to it a beat per move, the moment's arrows and words as the caption, and the device's voice (Web Speech API) reading it when Sound is on; then an outro on the focus. Bar: count, Pause/Play, Next, Full review, Done. Reduced motion jumps straight to each moment.
- Share (D45): the end card and the review offer Share. It draws a 1080×1350 picture (board from your side, the result, your moves by rating, guavachess.com) and makes a link, guavachess.com/replay#…, that holds the whole game in the part after `#`, so nothing is uploaded; the replay page (`replay.html`, `viewer.js`) steps through it with the ratings. Share uses the device's share sheet where there is one; Copy link and Save picture everywhere.

## Controls
- Tap a piece, tap a square; or drag. Keyboard: arrows move a cursor, Enter
  picks up and drops, Esc cancels, U takes back, N new game (twice), F flips.
- Game review: four equal buttons, first, previous, next, last. On All moves they
  step through moves; on Highlights, through the game's notable moves (chances, slips, costly moves). A coaching key moment (D58) is marked ✦ there. Keys: left/right a move,
  up/down a moment, Home/End first and last (highlight on the Highlights tab).
  A button fades only when it can't go further.
- What if (D64): in review, move any piece to play your own line from that
  position, for both sides. On the other side's turn its best reply is a
  green arrow, never played for you; each move is rated and the eval bar
  follows. The strip shows the line; steps and arrow keys move along it;
  Back to game or Esc returns. With a board square focused, arrows and
  Enter move pieces instead of stepping.
- Why (D76): a rated slip or a costly move in review says why: the
  principle (a fork it allowed, a piece left unprotected, a missed mate,
  castling given up, pieces left at home, a pawn weakness), or plainly that
  no single idea explains it. "See what happens" and "See <better move>"
  open that line on the board to step through, ending with what changed
  hands; other replies that punish it and the other good moves are named.
- Your games (D64): menu → Your games, every past game newest first; a tap
  opens its review and Done comes back to the list.

## Visual design
- Site theme tokens in the three-state shape; Theme in the menu: Auto (follows the device), Light, Dark (D40). Sound On/Off in the menu (D62). Text at the device's own size. No back link: the game stands alone. Full screen. Menu button top left: Your coach, Your progress (a full page), Your games (a full page, D64), Import your games (a full page), Players and account, How to play, Buy us a coffee (D57, only once the tip link is set, never in the apps), Theme.
- Board in muted sage and cream; pieces are the Celtic SVG set (Maurizio Monge, MIT) with a soft shadow for a slight 3D lift.

## Structure
- `share.js`: the link code for a shared game (no DOM). `replay.html` + `viewer.js`: the page a shared link opens.
- Plain pages around the game (D44): `about.html`, `humanlike-chess-bot.html`, `free-chess-game-review.html`, `learn-chess-by-playing.html`, `chess-for-beginners.html`, `chess-rating-estimate.html`, `chess-bot-that-plays-your-weaknesses.html` and `learn-chess-without-puzzles.html` (D53), styled by `site.css`, written by `tools/site/build.js` from `tools/site/pages.js` with `sitemap.xml` and `llms.txt`; `robots.txt`, `404.html`, icons, `og/` cards and `img/` screenshots (`tools/site/images.js`).
- `engine.js`: rules, FEN, UCI, SAN, perft. No DOM.
- `search.js`, `mentor.js`, `learner.js`, `concepts.js`: no DOM. `search.js` is PVS alpha-beta with a hash table, null move, LMR and SEE; it evaluates with `nnue.js`, a small network we trained on Lichess's CC0 evaluations (weights in `nnue-weights.js`), and falls back to piece-square tables (D49). `concepts.js` explains why a move is strong (fork, pin, skewer, discovered attack, back rank, loose piece, winning trade, mate).
- `book.js`: the opening book (D66): how often people of each rating band play each move in the first 14 plies, data in `book-data.js` (built by `tools/book/` from Lichess's CC0 games; no DOM).
- `maia.js`: Maia-2 forward pass in plain JS (no DOM); weights in `maia/maia2-rapid.q8.bin` (20 MiB, int8, MIT notice in `maia/LICENSE.txt`), loaded by the worker in the background.
- `curriculum.js`: every skill the brain teaches (74, from standard courses; D32); the shortlist draws from its live entries (no DOM).
- `coach.js`: the coach (D67): leaks ranked by cost and learnability, strengths, the focus path and its stages folded from records (`rec.coach`), the next focus, and the 5-7 moments for a game recap (no DOM).
- `keys.js`: key moments (D58): the alert, the honest outcome text, and the next-chance stats (no DOM).
- `principles.js`: judges each player move on opening principles, defence (threats, walking into tactics), converting a winning position and basic endings (D71) against the engine's scores, for the per-concept ratings (D34; no DOM).
- `report.js`: the Your progress report card computed from game records: rating with a range, a graph of the level after each game, phase scores, patterns and principles, the brain's reasons, past games, and the Your games list (D36, D55, D64; no DOM).
- `review.js`: game review: every position of a finished game, with the moments (chances, slips, costly moves, principles) and green/orange analysis arrows, and what-if lines (D38, D64; no DOM).
- `why.js`: why a move gained or lost points: the principle, the line that follows, the better line, other punishing replies and good moves (D76; no DOM).
- `analysis.js`: move ratings for game review (brilliant to blunder, by the drop in winning chances) and the eval bar's numbers (D41; no DOM).
- `sync.js`: accounts and sync on the device side: links a profile to a passkey account, sends and merges records and the game in progress (D27-D29, D33; no DOM), and posts each game's anonymous technical log to /api/diag (D39).
- `records.js`: every finished game becomes an immutable record; a profile is rebuilt by folding its records (no DOM). Basis for sync and the report card.
- `import.js`: reads PGN (Lichess, Chess.com, hand-written), picks your side, skips bullet/variants/duplicates, and judges a game into an `external` record (D51; no DOM). `import-worker.js` runs it off the main thread.
- `turn.js`: one opponent turn (score the player's move, choose a reply); run by `worker.js`, or on the main thread from `file://`.
- `native.js`: the bridge to the iOS app: passkeys, clipboard and share sheet in the shape a browser gives (D77; no DOM). In the app the account is optional and logs are sent only after a yes.
- `tip.js`: the optional tip link (a Stripe Payment Link URL) and when to show it: menu, About page, a quiet line on the 3rd end card and every 5th after, never in the apps (D57; no DOM).
- `game.js`: drawing, input, storage, profiles, the end-of-game moment, native bridge.
- `admin.js` + `admin.html`: the owner's admin page (players, games per player, each player's level and level graph, key-moment and product numbers over all players, D58, D75); the API answers only for the account in `ADMINS` (D55).
- `pieces/`: the twelve piece SVGs and their MIT licence.
- `tests/run.js` in Node; `tests/index.html` in a browser.
