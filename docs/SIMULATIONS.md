# Simulation log

`node tests/sim.js calibrate` and `node tests/sim.js flow N`. Synthetic
players use the same human prior as the opponent at a fixed true strength,
so these check that the dials move the right way and settle; they do not
prove anything about real people.

## 2026-12-08 — calibration (search depth 3, 25k nodes, 4 games per row)

Target ACPL curve (learner): strength = 3100 · exp(-ACPL / 81), from rough
public ACPL-by-rating figures (≈110 at 800, ≈60 at 1500, ≈32 at 2100).
Human prior temperature T = 600 · exp(-s / 850).

| true strength | 300 | 600 | 900 | 1200 | 1500 | 1800 | 2100 |
|---|---|---|---|---|---|---|---|
| measured ACPL | 185 | 164 | 119 | 79 | 74 | 50 | 33 |
| target ACPL | 189 | 133 | 100 | 77 | 59 | 44 | 32 |

Close enough for M1; noisy at 4 games a row.

## 2026-12-08 — flow, 24 games per player, target 0.55

First run, candidate pool trimmed to top 10 with p ≥ 1% and a tight gift
table: the opponent was far stronger than its nominal rating. Scores 0.13,
0.17, 0.17 and the edge pinned at −450.

After keeping the long tail (40 candidates, p ≥ 0.2%) and making the gift
table a sanity bound only:

| true strength | estimate after 24 games | edge | score, all | score, 2nd half |
|---|---|---|---|---|
| 500 | 400 | −72 | 0.54 | 0.58 |
| 1000 | 1066 | −10 | 0.54 | 0.58 |
| 1500 | 1440 | −364 | 0.48 | 0.42 |

Scores settle near target. At 1500 the opponent still plays stronger than
its nominal rating (edge −364); the edge absorbs it, but the flow cap and
gift bound deserve another look when Maia-2 arrives.

## 2026-12-08 — Maia-2 prior (`--maia`), maiaFlatten 700

Both the synthetic players and the opponent use Maia-2 from ply 10
(`node tests/sim.js calibrate --maia --only=S`, one process per strength;
search depth 3, 25k nodes; 4 games per row).

| true strength | 300 | 600 | 900 | 1200 | 1500 | 1800 | 2100 |
|---|---|---|---|---|---|---|---|
| measured ACPL, Maia-2 | 177 | 137 | 91 | 93 | 68 | 39 | 53 |
| measured ACPL, old prior | 185 | 164 | 119 | 79 | 74 | 50 | 33 |
| target ACPL | 189 | 133 | 100 | 77 | 59 | 44 | 32 |

Below 1100 the flattening (τ = 1 + (1100 − s)/700) tracks the target curve
as well as the old prior did. From 1200 up Maia-2 is a little looser than
the target curve on our engine's centipawns (rows of ~200 moves are noisy:
2100 measured looser than 1800). The learner and the edge absorb this.

Flow, 24 games per player, target 0.55 (`flow 24 --maia --only=S`):

| true strength | estimate after 24 games | edge | score, all | score, 2nd half |
|---|---|---|---|---|
| 500 | 339 | −401 | 0.31 | 0.58 |
| 1000 | 950 | −106 | 0.54 | 0.71 |
| 1500 | 908 | −292 | 0.50 | 0.46 |

Scores still settle around the target (12-game halves have a standard error
of ~0.14). Two things to watch with real players: the 500 lost most of its
first 10 games before the edge caught up (the opponent starts too strong for
true beginners), and the learner under-rates a Maia-2 1500 (908), so the
opponent's nominal strength reads low for strong players. Neither breaks a
promise: the gift bound and mate rules are unchanged.
