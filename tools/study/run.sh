#!/bin/sh
# Stage 0 of the learned-coaching plan (D49), end to end, on a developer Mac.
# Needs node 18+, stockfish and zstd (brew install stockfish zstd).
# Data goes to $OUT (default ~/chess-study), never into the repo.
# Every step resumes where it stopped; rerun the script after a restart.
set -e
cd "$(dirname "$0")/../.."
OUT=${OUT:-$HOME/chess-study}
SINCE=${SINCE:-2025-06-01}
MONTH=$(echo "$SINCE" | cut -c1-7)
mkdir -p "$OUT"
if [ ! -s "$OUT/candidates.txt" ]; then
  curl -sS "https://database.lichess.org/standard/lichess_db_standard_rated_$MONTH.pgn.zst" \
    | zstd -dc 2>/dev/null | head -c 800000000 | node tools/study/seed.js > "$OUT/candidates.txt"
fi
node tools/study/fetch.js "$OUT/candidates.txt" "$OUT/users" --since="$SINCE" --players="${PLAYERS:-300}"
N=${CORES:-$(sysctl -n hw.perflevel0.physicalcpu 2>/dev/null || nproc)}
i=0
while [ $i -lt "$N" ]; do
  node tools/study/grade.js "$OUT/users" "$OUT/chances" --shard=$i/$N --sf --depth=12 2>>"$OUT/grade.log" &
  i=$((i + 1))
done
wait
echo "== Stockfish-confirmed chances ==" | tee "$OUT/summary.txt"
node tools/study/analyse.js "$OUT/chances" "$OUT/results-sf.json" --sf | tee -a "$OUT/summary.txt"
echo "== Guava's own chance rule ==" | tee -a "$OUT/summary.txt"
node tools/study/analyse.js "$OUT/chances" "$OUT/results-guava.json" | tee -a "$OUT/summary.txt"
