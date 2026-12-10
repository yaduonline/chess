# Coaching benchmark results (D48, D49)

## 2026-12-10 rerun after the stronger engine (D49)

Same 200 Lichess games and Stockfish 16 depth-14 verdicts as the first run
below (the baseline reproduced exactly). Guava at the new judging budget
(`mentor.js` `analysisNodes`: 200,000 nodes, best 4 moves exact, untimed).
"Stockfish d8" is Stockfish itself at depth 8 put in Guava's place
(`tools/bench/ceiling.js`), to show how much of the gap is just fine label
margins: even a ~2500-strength engine disagrees with depth 14 that often.

| Measure | Before | Step 1: search | Step 2: + trained eval | Stockfish d8 |
|---|---|---|---|---|
| Inaccuracy precision / recall | 22% / 17% | 28% / 20% | 30% / 32% | 42% / 49% |
| Mistake precision / recall | 16% / 8% | 17% / 10% | 21% / 20% | 32% / 38% |
| Blunder precision / recall | 66% / 44% | 70% / 55% | 71% / 62% | 80% / 77% |
| Any error precision / recall | 62% / 42% | 71% / 50% | 67% / 67% | 72% / 80% |
| Mistake or blunder precision / recall | 67% / 40% | 71% / 51% | 69% / 62% | 74% / 78% |
| Missed chance precision / recall | 35% / 16% | 40% / 24% | 40% / 36% | 53% / 59% |
| Costly move (150 cp) precision / recall | 67% / 44% | 68% / 58% | 63% / 66% | 73% / 74% |
| Blunders Stockfish calls fine | 12% | 10% | 7% | 4% |
| Best move = Stockfish's best | 41% | 50% | 54% | 59% |
| Best move in Stockfish's top 4 | 74% | 82% | 87% | 92% |
| Blunder recall, 2000+ games | 28% | 44% | 52% | |
| "You missed it" confirmed | 64% | 73% | 68% | |
| Named chances confirmed | 80% | 82% | 81% | |
| Puzzle first move found, all / 2000-2399 / 2400+ | 93% / 74% / 56% | | 99% / 96% / 88% | |


Engine against engine (`tools/bench/match.js`, 60 openings from these
games, both colours, 60,000 nodes a move): the new engine scored 105 of
120 against the old one (94 wins, 22 draws, 4 losses), about +340 Elo
(95% range roughly +270 to +450).

Pattern names on the puzzles are unchanged (fork 81%, skewer 95%,
discovered 90% precision; pin recall still 16%): they depend on the
detectors in `concepts.js`, not on the engine. Numbers in
`tools/bench/results.json` (the first run's are in `results-d48.json`).

Every "checkmate was there" is a real mate: the 6 of 281 that depth-14
Stockfish did not confirm are mates in 5 to 9 that Stockfish finds at
depth 30.

What this means: blunder labels and "you missed it" are now usable at every
level; inaccuracy and mistake labels remain the weakest, but the ceiling
shows no phone-sized engine will match depth-14 Stockfish on those 5-10
point margins. A next step that would move them: a larger network on more
of the database's 400 million positions (D49 _Revisit_).

## First run (D48)

Run 2026-12-10 with `tools/bench/` (see its README to rerun): Guava's
review engine at the game's budget (120,000 nodes, depth 4) against
Stockfish 16 at depth 14 on 200 Lichess games from 2026-11, and Guava's
pattern detectors against 2,807 Lichess puzzles (CC0). Numbers in
`tools/bench/results-d48.json`. The plain-language write-up is the
"Guava Chess coaching benchmark" doc in the project.

## Summary

- Holds up: named chances (80% confirmed; every "checkmate was there" is a
  forced mate), pattern names on puzzles (76-100% precision), "you found
  it" (95%), puzzle-move finding (97%+ under 1600).
- Use with care: blunder calls (66% precision, 77% counting mistakes;
  44% recall, 28% above 2000).
- Not good enough to show: inaccuracy and mistake labels (16-22%
  precision), "you missed it" (64%), pin naming (16% recall).

## Fix first

1. Show only Blunder and Costly move until inaccuracy/mistake reach 60%
   precision on a rerun.
2. Before "you missed it", check the played move; within ~80 cp, say a
   stronger move existed instead.
3. Detector for exploiting an existing pin (attack the pinned piece, win
   the piece that can't move).
4. Back-rank mate: require Lichess's definition; otherwise "checkmate".
5. More names: discovered attacks with a second threat, skewers after a
   check, attraction and deflection.
6. Better review evaluation. A 5x bigger search (600,000 nodes, depth 6,
   `tools/bench/rerate.js`, 40 games) moved blunder recall 51% → 53% and
   error recall 45% → 48% only; the misses are mostly 1.5-3 pawn drops
   the evaluation doesn't see.
7. Above ~1800, consider hiding move labels and showing only named chances.

## Benchmark 1: move ratings against Stockfish

200 games, 13554 moves.

| Class | Stockfish says | Guava says | Precision | Recall |
|---|---|---|---|---|
| inaccuracy | 1431 | 1083 | 22% | 17% |
| mistake | 551 | 277 | 16% | 8% |
| blunder | 863 | 570 | 66% | 44% |
| any error (inaccuracy or worse) | 2845 | 1930 | 62% | 42% |
| mistake or blunder | 1414 | 847 | 67% | 40% |
| missed chance | 357 | 162 | 35% | 16% |
| costly move, 150 cp (review moments) | 1552 | 1022 | 67% | 44% |

Of the moves Guava calls blunders, Stockfish calls 77% a mistake or blunder and 12% fine.

Confusion (rows Stockfish, columns Guava):

| | ok | inaccuracy | mistake | blunder |
|---|---|---|---|---|
| ok | 9976 | 574 | 88 | 71 |
| inaccuracy | 1067 | 240 | 64 | 60 |
| mistake | 306 | 140 | 45 | 60 |
| blunder | 275 | 129 | 80 | 379 |

Guava's best move is Stockfish's best in 41% of positions and in Stockfish's top four in 74%.

By rating band (average of both players):

| Band | Moves | Error precision | Error recall | Mistake+ precision | Mistake+ recall | Blunder precision | Blunder recall |
|---|---|---|---|---|---|---|---|
| <1200 | 3073 | 69% | 54% | 71% | 50% | 73% | 55% |
| 1200-1599 | 3417 | 65% | 44% | 67% | 40% | 64% | 40% |
| 1600-1999 | 3331 | 62% | 40% | 68% | 36% | 69% | 42% |
| 2000+ | 3733 | 46% | 27% | 53% | 25% | 49% | 28% |

Chances the game names ("a fork was waiting"): Guava flagged 1468; Stockfish agrees a clear best move existed in 80%. Stockfish found 3465 such positions; Guava flagged 34% of them (it only names ones its detectors can explain).
When Guava says "you missed it", Stockfish agrees 64% of the time; when it says "you found it", 95%.

| Named chance | Times | Stockfish confirms a clear best move | Stockfish sees a forced mate |
|---|---|---|---|
| hanging | 811 | 88% | 2% |
| mate | 231 | 52% | 100% |
| trade | 175 | 87% | 1% |
| fork | 141 | 82% | 5% |
| discovered | 49 | 69% | 4% |
| pin | 36 | 81% | 8% |
| skewer | 17 | 59% | 24% |
| backrank | 8 | 88% | 100% |

## Benchmark 2: pattern names against Lichess puzzle themes

2807 puzzles. Guava's search budget: 120000 nodes, depth 4.

Puzzle first move found by Guava's search (the game's budget):

| Puzzle rating | Puzzles | Solved |
|---|---|---|
| <1200 | 1349 | 99% |
| 1200-1599 | 639 | 97% |
| 1600-1999 | 438 | 90% |
| 2000-2399 | 268 | 74% |
| 2400+ | 113 | 56% |
| all | 2807 | 93% |

Pattern names. "First move" is the name Guava gives the puzzle's first move; "anywhere in line" counts a name given to any of the solver's moves; "game names it" is the game's own rule for naming a chance.

| Guava pattern | Lichess theme | Puzzles with theme | Recall, first move | Recall, anywhere in line | Game names it | Precision, first move |
|---|---|---|---|---|---|---|
| fork | fork | 409 | 66% | 90% | 61% | 81% (333) |
| pin | pin | 346 | 16% | 35% | 13% | 76% (75) |
| skewer | skewer | 316 | 53% | 84% | 52% | 95% (176) |
| hanging | hangingPiece | 322 | 61% | 63% | 57% | 83% (236) |
| discovered | discoveredAttack | 332 | 43% | 62% | 38% | 90% (157) |
| backrank | backRankMate | 324 | 18% | 99% | 18% | 51% (113) |
| mate | mate | 1132 | 89% | 90% | 89% | 100% (1011) |

What Guava calls each theme's puzzles when it gets the name wrong (first move, top 3):

- fork: nothing 86, mate 39, pin 5
- pin: nothing 176, mate 45, fork 35
- skewer: nothing 120, hanging 10, fork 7
- hanging: mate 61, backrank 50, fork 10
- discovered: nothing 103, fork 45, mate 26
- backrank: mate 264, nothing 2
- mate: backrank 113, nothing 9

Guava gives no name to 24% of puzzle first moves, and calls 1% "a winning trade" (no Lichess theme matches that).
