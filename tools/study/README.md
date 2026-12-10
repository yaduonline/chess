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
