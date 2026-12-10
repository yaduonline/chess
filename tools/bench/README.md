# Coaching benchmark (D48)

Checks Guava's coaching against outside ground truth before launch. Nothing
here is shipped: `web/` does not change, and the grader runs only on a
developer machine. Results and what they mean: `docs/BENCHMARK.md`.

1. **Move ratings vs Stockfish.** Public Lichess games, every position rated
   by Guava's review engine (`web/analysis.js`, the game's search budget)
   and by Stockfish 16 at fixed depth. Same thresholds on both sides
   (Lichess's winning-chances curve, 5 / 10 / 15 points), so any difference
   is our engine's judgement, not the rules.
2. **Pattern names vs Lichess puzzle themes.** Lichess puzzles (CC0) are
   tagged fork, pin, skewer and so on by Lichess's own tagger and checked by
   millions of solvers. We ask `web/concepts.js` to name each puzzle.

Stockfish is GPL. It is only the grader, run as a separate program; no
Stockfish code or data is in this repo or the apps (DECISIONS D3, D48).

## Run it

Needs `stockfish` (e.g. `apt install stockfish`, `brew install stockfish`)
and `zstd`. Data is not committed; fetch a slice:

```sh
mkdir -p /tmp/bench && cd /tmp/bench
curl -sS https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst \
  | zstd -dc | head -c 120000000 > games-head.pgn
curl -sS https://database.lichess.org/lichess_db_puzzle.csv.zst \
  | zstd -dc | head -200001 > puzzles-head.csv
cd -   # back to the repo
node tools/bench/sample-games.js /tmp/bench/games-head.pgn 50 > /tmp/bench/games.jsonl
for i in 0 1 2 3; do   # one process per core; about 25 minutes on 4 cores
  STOCKFISH=$(which stockfish) node tools/bench/games.js /tmp/bench/games.jsonl /tmp/bench/out --depth=14 --shard=$i/4 &
done; wait
for i in 0 1 2 3; do   # about 30 minutes on 4 cores at the D49 budget
  node tools/bench/puzzles.js /tmp/bench/puzzles-head.csv /tmp/bench/puz$i.json --shard=$i/4 &
done; wait
node tools/bench/merge-puzzles.js /tmp/bench/puzzles-out.json /tmp/bench/puz?.json
node tools/bench/report.js /tmp/bench/out /tmp/bench/puzzles-out.json tools/bench/results.json
```

`games.js` resumes where it stopped. `results.json` holds the numbers of the
last run that `docs/BENCHMARK.md` reports.

## Files

- `uci.js` drives Stockfish over UCI (no dependencies).
- `sample-games.js` picks 50 finished blitz, rapid or classical games per
  rating band (<1200, 1200-1599, 1600-1999, 2000+).
- `games.js` saves both engines' view of every position.
- `puzzles.js` samples up to 300 puzzles per theme plus 600 others and
  records what Guava calls them.
- `report.js` turns the runs into the tables in `docs/BENCHMARK.md`.
- `rerate.js` reruns only Guava's side with another search budget, reusing
  Stockfish's saved verdicts (`--multipv=4` matches the game; `--hce=1`
  uses the hand-written evaluation).
- `ceiling.js` puts Stockfish at a low depth in Guava's place: a reference
  for how far any phone-sized engine can agree with depth 14.
- `match.js` plays two versions of the engine against each other (Elo).
- `merge-puzzles.js` joins sharded `puzzles.js` runs.
