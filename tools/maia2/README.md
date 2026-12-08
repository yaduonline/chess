# Maia-2 weights for Guava Chess

`web/maia/maia2-rapid.q8.bin` (20.4 MiB) is the Maia-2 **rapid** model
(Tang et al., "Maia-2: A Unified Model for Human-AI Alignment in Chess",
NeurIPS 2024; code and weights MIT, © 2024 CSSLab, notice in
`web/maia/LICENSE.txt`) in our own int8 format, run by `web/maia.js`.

## Where the weights came from

The official checkpoint (`rapid_model.pt`, sha256 `65aae846…e997`) is on
Google Drive, which this build environment can't reach. We used the ONNX
export of the same model published on npm as `maia2-js@1.0.3` (MIT):

- `maia2-js-1.0.3.tgz` sha256 `8437993cd095fbced04111e1d83cc308c1a51a999e59232508fcd5a6d7ae2223`
- `models/maia2_rapid.onnx` sha256 `f2ded336c9574510468382345ae66e9c4b6de80d6b5c72efbf9610fa612475e8`

Checks that it is the real model: the graph is exactly Maia-2's
architecture (`maia2/main.py`: 18-plane input, 5 residual blocks of 256
channels, 8 tokens, 2 Elo-aware transformer layers of width 1024 with 16
heads, 1880 move logits, 21.2 M parameters, batch norm folded into the
convolutions), the move list matches `maia2.utils.get_all_possible_moves`
exactly (`moves.py`), and its predictions are human and rating-dependent
(after 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 it plays Re1 at 51%
for 900, 67% for 1500, 78% for 2100). To re-check against the official
`.pt`, export it with `torch.onnx.export` and compare `fixtures.py` output.

## Format (`guava-maia2-q8`)

`"GMQ8"`, a little-endian uint32 header length, a JSON header (`moves`: the
1880 UCI moves; `tensors`: name, kind, offsets), then the data. Matrices are
stored `[out][in]` as int8 with one float32 scale per output row
(symmetric, max-abs / 127); vectors are float32.

## Rebuild

```
pip install onnx onnxruntime numpy chess
python3 moves.py > moves.json
python3 export.py maia2_rapid.onnx moves.json ../../web/maia/maia2-rapid.q8.bin
python3 fixtures.py maia2_rapid.onnx moves.json ../../tests/maia2-ref.json
node ../../tests/run.js maia
```

All three outputs are byte-for-byte reproducible from the inputs above.
If the weights ever change, rename the `.bin` (the site caches it for a
year) and update `MAIA_URL` in `web/worker.js`.
