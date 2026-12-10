# Training Guava's evaluation network (D49)

`web/nnue.js` evaluates positions with a small network we train here.
Nothing here ships except the exported weights, `web/nnue-weights.js`.

Data: the Lichess evaluation database (`lichess_db_eval.jsonl.zst`,
https://database.lichess.org/), released by Lichess under CC0 ("use them
for research, commercial purpose, publication, anything you like"). Each
line is a position with evaluations made by Lichess users' browsers. We
use the deepest evaluation of each position (depth 20 or more), skip
positions whose best move is a capture or promotion (not quiet), and clamp
scores to ±3000 cp. These are numbers about positions, not engine code:
no Stockfish code, network or weights are in this repo (D3, D20, D49).

Network: 768 inputs (piece × colour × square, from each side's view), one
hidden layer of 128 shared by both sides, squared clipped ReLU, one output.
Loss: squared error of win probability, sigmoid(cp / 400).

## Run it

Needs Python 3 with numpy and PyTorch (CPU is enough: about 40 minutes on
4 cores for 12 epochs over 6.4 million positions).

```sh
mkdir -p /tmp/nnue
curl -sS https://database.lichess.org/lichess_db_eval.jsonl.zst \
  | zstd -dc | head -n 12000000 > /tmp/nnue/evals.jsonl
python3 -I tools/nnue/prep.py /tmp/nnue/evals.jsonl /tmp/nnue/data.npz
python3 -I tools/nnue/train.py /tmp/nnue/data.npz /tmp/nnue/net128 128 12
node tools/nnue/to-js.js /tmp/nnue/net128 web/nnue-weights.js
node tests/run.js
```

Then rerun the coaching benchmark (`tools/bench/README.md`, `rerate.js`)
and an engine match (`tools/bench/match.js`) before shipping new weights.
