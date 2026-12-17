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

## 2026-12-08 — teaching bait on vs off (`node tests/sim.js bait 24`)

Same synthetic player and seeds per row pair; a "focus chance" is a chance
(turn.js `opportunity`) whose concept is that game's focus.

| prior | true | wBait | focus chances | games with one | all chances | score |
|---|---|---|---|---|---|---|
| old | 800 | 0 | 71 | 11/24 | 386 | 0.58 |
| old | 800 | 1.2 | 85 | 16/24 | 361 | 0.60 |
| old | 1200 | 0 | 36 | 11/24 | 277 | 0.56 |
| old | 1200 | 1.2 | 52 | 12/24 | 264 | 0.48 |
| Maia-2 | 800 | 0 | 34 | 7/24 | 271 | 0.42 |
| Maia-2 | 800 | 1.2 | 70 | 14/24 | 303 | 0.48 |
| Maia-2 | 1200 | 0 | 47 | 12/24 | 225 | 0.50 |
| Maia-2 | 1200 | 1.2 | 29 | 13/24 | 233 | 0.54 |

wBait 1.2 with 6 candidates: more games reach their focus pattern in all
four pairs (+1 to +7 games of 24), the bait was picked 17–40 times in 24
games (about once or twice a game, so it stays subtle), and scores stay
within noise of the target. Chance counts swing because the focus draw
differs once the games diverge. wBait 2.0 with 10 candidates (old prior)
was not better (9/24 and 13/24 games), so 1.2 / 6 stays.

## 2026-12-08 — shortlist (D31), `node tests/sim.js bait 24` (old prior)

| true | wBait | distinct shortlist patterns met a game | games with 2+ | bait picks | score |
|---|---|---|---|---|---|
| 800 | 0 | 3.63 | 23/24 | 0 | 0.65 |
| 800 | 1.2 | 3.71 | 24/24 | 33 | 0.63 |
| 1200 | 0 | 3.04 | 21/24 | 0 | 0.50 |
| 1200 | 1.2 | 3.13 | 23/24 | 30 | 0.58 |

With today's 8 patterns a 10-pattern shortlist holds all of them, so
synthetic games already meet about 3 shortlist patterns each; the bait
nudges the remaining games to 2+ (21→23, 23→24) and stops after 3. The
shortlist starts to select once the catalogue grows (M9). Scores within
noise of target.

## Principles and defence (D34), 2026-12-08

`node tests/sim.js principles 6 --only=S` (synthetic players, no Maia, one
process per strength). Per game, White's moves only; "found" share:

| strength | blunder-check | threats | develop | centre | early-queen | defend-mate |
|---|---|---|---|---|---|---|
| 600 | 14.0, 40% | 6.5, 41% | 3.8, 35% | 2.7, 13% | 0.8, 60% | 0.8, 100% |
| 1200 | 11.7, 66% | 8.0, 65% | 3.0, 44% | 2.3, 29% | 1.2, 57% | – |
| 1800 | 7.8, 94% | 5.7, 82% | 4.2, 44% | 2.2, 23% | 1.8, 91% | 2.2, 100% |

First run (threat 150, minefield 0.25, misses at 30 cp) fired blunder-check
13–16 and threats 8–10 times a game, and a 30 cp "miss" was search noise
in the opening; raised to 200 / 0.4 / 60 cp, and threats must be a named
tactic. Defence now separates strengths cleanly (40% → 94%). Opening
"found" rates stay low at all strengths because the synthetic players have
no opening knowledge (Maia starts at ply 10); real players will show the
spread. Castling fires under once a game. Revisit with real records.

## 2026-12-10 — stronger engine (D49): recalibrated temperature

The trained evaluation judges losses more sharply, so the same synthetic
players measured a higher ACPL than the target curve (calibrate with
`tempA` 600: 600→174, 1200→102, 1500→85, 1800→63, 2100→39), and flow
underestimated them (true 1000 → estimate 465, edge +264; true 500 → 351;
true 1500 → 1180; scores 0.63-0.66 over 16 games).

`tempA` 600 → 450 (`node tests/sim.js calibrate`):

| true strength | 300 | 600 | 900 | 1200 | 1500 | 1800 | 2100 |
|---|---|---|---|---|---|---|---|
| measured ACPL | 169 | 147 | 105 | 92 | 64 | 47 | 28 |
| target ACPL | 189 | 133 | 100 | 77 | 59 | 44 | 32 |

Flow, 24 games per player, target 0.55 (`node tests/sim.js flow 24 --only=S`):

| true strength | estimate after 24 games | edge | score, all | score, 2nd half |
|---|---|---|---|---|
| 500 | 463 | −24 | 0.54 | 0.50 |
| 1000 | 970 | −4 | 0.54 | 0.50 |
| 1500 | 1539 | +65 | 0.56 | 0.58 |

Estimates land within 40 points of the true strength and the edge stays
small, closer than the M1 run (where the opponent played far above its
nominal rating at 1500).

## 2026-12-10 — honest chance counting, 3-pattern shortlist, steadier strength (D50)

Flow, 48 games per player, `node tests/sim.js flow 48 --only=S --set=...`
(`--set` overrides learner DEFAULTS; flow now applies the per-game cap as
`records.apply` does). Old = cap off, first-move weight 0.15, decided 700.

| true strength | old: estimate, edge, score | new: estimate, edge, score |
|---|---|---|
| 500 | 449, −148, 0.53 | 408, −83, 0.54 |
| 1000 | 657, +199, 0.57 | 1136, −39, 0.54 |
| 1500 | 1433, −50, 0.54 | 1431, +44, 0.54 |

The new rules land as close or closer to the true strength, with a smaller
edge, and by construction no game moves the estimate more than 150. The
first-move weight made no difference once the cap is on (24-game runs at
1500 were identical for 0.05 and 0.15). Single runs vary by ±150.

Bait, 16 games (`node tests/sim.js bait 16 --only=S`, now passing the
recapture square as the game does):

| true strength | old: shortlist patterns met a game, games with 2+, bait picks | new (wBait 1.2) |
|---|---|---|
| 800 | 3.44, 15/16, 21 | 0.94, 4/16, 3 |
| 1200 | 3.63, 16/16, 22 | 0.56, 3/16, 5 |

The old numbers counted every chance, including recaptures and decided
positions, against a shortlist that was the whole catalogue. Counted
honestly, a game meets about one shortlist pattern, and bait adds little:
the next lever is stronger baiting (a bigger bait search and weight),
tuned against this run.

## 2026-12-10 — imported games (D51): `externalWeight`

`node tests/sim.js import 20` (after D50's per-game cap and chance filter):
a synthetic player imports 20 games played at one strength elsewhere, then
plays 8 games here at 1200. Estimates (learner strength) by weight:

| elsewhere → here | weight | after 20 imported | +2 here | +8 here |
|---|---|---|---|---|
| 900 → 1200 | 0.25 | 841 | 1106 | 1299 |
| 900 → 1200 | 0.5 | 845 | 1109 | 1299 |
| 900 → 1200 | 1 | 929 | 1160 | 1300 |
| 1200 → 1200 | 0.25 | 1222 | 1261 | 1301 |
| 1200 → 1200 | 0.5 | 1287 | 1276 | 1301 |
| 1200 → 1200 | 1 | 1306 | 1280 | 1301 |

Twenty imported games give a new player a real starting level at any
weight. With the per-game cap (150), games here take over in about eight
games whatever the weight, so a player who is weaker on the clock
elsewhere is not held down for long. The weight mostly sets how hard each
imported chance moves a pattern's rating; 0.5 keeps imports from
outvoting the chances Guava sets up. Kept at 0.5. (The ~1300 end point for
a true 1200 is the estimator's bias with these synthetic players,
unchanged by imports.)

## 2026-12-10 — stronger baiting (D54)

`node tests/sim.js bait 24 --only=S --bait-on --mset=...` (new `--mset`
overrides mentor DEFAULTS; new `--bait-on` skips the bait-off pass; the run
now reports bait cost and opponent move time). Old = wBait 1.2, 6
candidates, 6,000 nodes depth 2.

| strength | setting | shortlist chances (24 games) | distinct met a game | games with 2+ | bait moves | bait cost median / max (cp) | opponent move (ms, sim budget) |
|---|---|---|---|---|---|---|---|
| 800 | old | 52 | 0.88 | 4 | 13 | 81 / 447 | 30 |
| 800 | wBait 3, 12 cand, 30k d3 | 57 | 1.08 | 7 | 21 | 172 / 607 | 247 |
| 800 | **wBait 3, 24 cand, 30k d3** | 74 | 1.25 | 10 | 27 | 196 / 501 | 495 |
| 800 | wBait 3, 24 cand, 15k d3 | 65 | 1.33 | 12 | 29 | 201 / 574 | 400 |
| 1200 | old | 36 | 0.83 | 6 | 11 | 124 / 528 | 29 |
| 1200 | wBait 3, 12 cand, 30k d3 | 42 | 1.13 | 9 | 19 | 126 / 239 | 234 |
| 1200 | **wBait 3, 24 cand, 30k d3** | 59 | 1.21 | 10 | 27 | 182 / 380 | 400 |
| 1200 | wBait 3, 24 cand, 15k d3 | 43 | 1.00 | 9 | 24 | 220 / 426 | 368 |

16-game probes at 1200 first: wBait 3 alone did nothing (0.56 distinct);
the deeper check mattered most; wBait 5 and baitMax 500 did not help.
Single runs vary a lot; the chosen row is best or near best at both
strengths. Distinct patterns stay near 1.2 a game: one-move baits mostly
re-offer the pattern already met.
## 2026-12-10 — learning gain, steered vs plain bot (D56), baseline before stronger baiting

`node tests/gain.js 40 --only=S` (one process per strength). A synthetic
student with its own weak and strong patterns, 40 games per arm, same
seeds; the plain arm is the same opponent with `wBait` 0. "Weakest 3" are
the student's three lowest find chances at the start. Gain = rise in the
student's hidden find chance, under the assumed 30 Elo per chance met.

| true | arm | shortlist chances/game | weakest-3 chances/game | bait picks | gain on weakest 3 | gain all | score |
|---|---|---|---|---|---|---|---|
| 800 | plain | 1.07 | 0.25 | 0 | +5 pts | +20 | 0.55 |
| 800 | steered | 1.38 | 0.40 | 13 | +9 pts | +18 | 0.55 |
| 1200 | plain | 0.47 | 0.07 | 0 | +4 pts | +5 | 0.54 |
| 1200 | steered | 0.75 | 0.40 | 9 | +20 pts | +11 | 0.59 |
| 1600 | plain | 0.60 | 0.42 | 0 | +6 pts | +3 | 0.49 |
| 1600 | steered | 0.60 | 0.40 | 10 | +7 pts | +3 | 0.55 |

Today's bait fires about once every four games and gives the weakest
patterns more practice at 800 and 1200 but not at 1600. One seed per row,
so differences under ~0.2 chances a game are noise. Not yet good enough to
publish; rerun when stronger baiting lands.

## 2026-12-10 — learning gain after stronger baiting (D54, D56)

`node tests/gain.js 30 --only=S --seeds=4` (one process per strength,
baitMs 500 as in the game). Four synthetic students per strength, each
with its own weak patterns, 30 games per arm, paired by seed. Mean ± sd
across students.

| true | arm | weakest-3 chances/game | shortlist chances/game | all chances/game | found | bait picks (30 games) | gain on weakest 3 | score |
|---|---|---|---|---|---|---|---|---|
| 800 | plain | 0.22±0.15 | 0.96±0.35 | 3.04±0.47 | 80% | 0 | +2±2 pts | 0.52 |
| 800 | steered | 0.41±0.20 | 1.58±0.35 | 4.05±0.30 | 80% | 26±4 | +5±3 pts | 0.55 |
| 1200 | plain | 0.22±0.17 | 0.54±0.16 | 2.21±0.54 | 94% | 0 | +8±5 pts | 0.55 |
| 1200 | steered | 0.47±0.16 | 1.19±0.46 | 2.97±0.46 | 90% | 25±8 | +17±6 pts | 0.54 |
| 1600 | plain | 0.30±0.19 | 0.58±0.18 | 2.06±0.32 | 99% | 0 | +5±2 pts | 0.53 |
| 1600 | steered | 0.48±0.19 | 1.13±0.16 | 2.63±0.38 | 98% | 24±4 | +6±1 pts | 0.55 |

Paired difference in weakest-3 chances a game (steered − plain): 800
+0.19±0.07 (se 0.03), 1200 +0.24±0.17 (se 0.08), 1600 +0.18±0.04 (se 0.02).
Steered beat plain for all 12 students (4 per strength), so the
steering gives the weakest patterns about 1.6–2.1× the practice of the
same bot without it, and about twice the chances on the game's shortlist,
with scores unchanged (0.52–0.55). In absolute terms that is still about
one chance on the weakest three every two games. The "gain" column rests
on the assumed 30 Elo per chance and is not quoted on the site.

## Reachable shortlist and edge-weighted bait (D60, 2026-12-16)

`tests/sim.js bait 96 --bait-on` at 800, 1200 and 1600, 96 games per cell,
run on Yadnyesh's Mac mini. A = before D60, B = shortlist weighted by how
often a pattern comes up in real games (`reachGames` 3, shipped), C = B plus
bait pull scaled by the chance model's predicted find (floor 0.35, not
shipped).

| strength | arm | distinct patterns met a game | games meeting none (of 96) | found |
|---|---|---|---|---|
| 800 | A | 1.16 | 28 | — |
| 800 | B | 1.65 | 5 | 32% |
| 800 | C | 1.48 | 13 | 37% |
| 1200 | A | 1.14 | 22 | — |
| 1200 | B | 1.46 | 11 | 50% |
| 1200 | C | 1.47 | 12 | 49% |
| 1600 | A | 1.10 | 27 | — |
| 1600 | B | 1.40 | 16 | 72% |
| 1600 | C | 1.20 | 25 | 75% |

Scores stayed 0.54–0.57 in every cell and B's median bait cost was 220 /
182 / 101 cp. B ships; C weakened the bait without moving find rates, so
`baitEdgeFloor` is 1.

## Shortlist size, bait pull and bait time (D61, 2026-12-16)

`SIM_OPTS=... node tests/sim.js bait 96 --bait-on --only=S`, on the Mac mini.
Distinct patterns met a game | games with 2+ (of 96) | score | median bait cost (cp) | opponent move (ms).

| strength | shortlist 3 | shortlist 4 | shortlist 5 | wBait 4.5 | 3 s, 60 candidates |
|---|---|---|---|---|---|
| 800 | 1.55 · 48 · 0.56 · 183 · 311 | 1.91 · 67 · 0.56 · 195 · 295 | **2.23 · 71 · 0.56 · 205 · 259** | 1.57 · 52 · 0.55 · 233 · 308 | 1.68 · 56 · 0.55 · 238 · 475 |
| 1200 | 1.40 · 49 · 0.54 · 182 · 310 | 1.75 · 61 · 0.55 · 146 · 276 | **2.08 · 69 · 0.55 · 170 · 261** | 1.55 · 54 · 0.57 · 197 · 291 | 1.67 · 59 · 0.58 · 226 · 463 |
| 1600 | 1.22 · 37 · 0.55 · 119 · 291 | 1.63 · 53 · 0.55 · 105 · 262 | **1.98 · 65 · 0.55 · 99 · 253** | 1.45 · 44 · 0.55 · 116 · 262 | 1.39 · 43 · 0.53 · 155 · 408 |

Shortlist chances (found) with 5: 490 (181), 361 (173), 294 (204), against
336 (131), 235 (113), 179 (134) with 3. Shipped: 5 (D61).

## Opening book (D66, 2026-12-17)

Does opening from the book (and baiting among book moves with
`wBaitBook` 1) change how often the player meets shortlist patterns?
`node tests/sim.js bait N --bait-on --only=S [--book]`, no Maia (cloud,
4 cores). With `--book` both sides play from the book while in it.

| strength | games | distinct patterns a game (no book → book) | games with 2+ | shortlist chances |
|---|---|---|---|---|
| 800  | 24 | 2.04 → 2.25 | 18 → 19 | 118 → 113 |
| 1200 | 24 | 1.75 → 1.75 | 14 → 12 | 72 → 84 |
| 1600 | 24 | 1.54 → 1.38 | 12 → 10 | 58 → 45 |
| 1600 | 48 | 1.94 → 1.85 | 31 → 31 | 142 → 131 |

No clear change: the differences are inside run-to-run noise (the two
1600 runs without the book differ by 0.4). Chances come after the opening,
and the book only touches the first moves. `wBaitBook` 1 stays a guess
chosen for naturalness, not for this number.
