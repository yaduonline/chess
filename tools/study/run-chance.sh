#!/bin/sh
# Stage 1: build the chance model's training rows from stage 0's data and
# fit it. About 30-60 minutes on 4 cores. Data stays in $OUT.
set -e
cd "$(dirname "$0")/../.."
OUT=${OUT:-$HOME/chess-study}
N=${CORES:-4}
i=0
while [ $i -lt "$N" ]; do
  node tools/study/chance-data.js "$OUT" "$OUT/chance-rows-$i.jsonl" --shard=$i/$N 2>>"$OUT/chance-data.log" &
  i=$((i + 1))
done
wait
cat "$OUT"/chance-rows-*.jsonl > "$OUT/chance-rows.jsonl"
node tools/study/chance-fit.js "$OUT/chance-rows.jsonl" "$OUT/chance-model.json" | tee "$OUT/chance-fit.txt"
