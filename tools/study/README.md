# Stage 0: do players learn a pattern by meeting it? (D49)

The first experiment of the learned-coaching plan
(https://claude.ai/artifact/1sEdAxUwpsA9mgmxvTn94S). Guava's bait bets that
meeting a pattern in your own games helps you find it later. This checks
that bet on public Lichess games (CC0) before anything bigger is built, and
the curves it produces calibrate the simulated student of stage 2.

Nothing here ships: `web/` does not change. Stockfish (GPL) is only an
offline grader run as a separate program (D3, D48).

## Run

```sh
brew install stockfish zstd     # once
tools/study/run.sh              # about a day on a Mac; resumes after a restart
```

`OUT` (default `~/chess-study`), `SINCE` (seed month start, default
2025-06-01), `PLAYERS` (300) and `CORES` (performance cores) can be set.

## Steps

1. `seed.js`: players rated 600-1199 who played rated rapid at least twice
   in a slice of the seed month's database.lichess.org dump.
2. `fetch.js`: their rated rapid games from the seed month on, oldest first,
   from the Lichess API, keeping players with 200+ (up to 400 each). One
   request at a time, a minute's pause on HTTP 429.
3. `grade.js`: every chance each player had, by the game's own rule
   (`GuavaTurn.opportunity`), re-checked by Stockfish at depth 12.
4. `analyse.js`: logistic regression, one intercept per player and per
   pattern: found ~ earlier chances of the same pattern + earlier chances
   of other patterns + games played + rating + size of the chance. A
   same-pattern coefficient above zero, with its 95% range clear of zero,
   supports the bait; it is compared with "other patterns" (general
   improvement). `--selftest` checks the fit recovers a known effect.

## Reading the result

The coefficient is on log(1 + earlier encounters), in log-odds. 0.2 means
going from 0 to 10 earlier encounters of a pattern raises the odds of
finding it by about 60% (e^(0.2 × ln 11)), for the same player at the same
rating and practice. Caveats: players who keep playing 200+ games are not
everyone (survivors); Lichess players also learn off the board; and the
encounters are not random, so this is evidence, not proof. Stage 4 (real
Guava players, randomised) is the proof.

## Result, 2026-12-15 (run on an M4 Mac mini, Dec 10; ~4.5 h fetch, ~16 h grading)

300 players, 348,180 Stockfish-confirmed chances (448,164 by Guava's rule).
Model-free check, found rate in the later half of a player's chances of a
pattern minus the earlier half: **+1.5 points (0.8 to 2.1)**, similar for
every pattern (fork +1.9, pin +2.8, loose piece +1.2, mate +0.2). Raw found
rates by earlier encounters (1-3 / 4-10 / 11-30 / 31+): fork 54/57/57/57%,
loose piece 79/79/79/80%, mate 60/60/60/59%. The regression's same-pattern
coefficient flips sign between Stockfish's and Guava's chance rules (+0.13,
-0.10): exposure and games played rise together within a player, so it is
not identified; trust the halves check. Reading: ordinary exposure without
feedback teaches little; see D49.
