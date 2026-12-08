# Plan: a chess opponent that teaches by playing

_Status: draft for Yadnyesh's review, 2026-12-08. Started from a design
sketched with Gemini; this plan keeps its core idea, checks its claims, and
fits it to how Strawberry Guava Labs builds games._

## 1. What we are making

You open the game and play. The opponent is a sparring partner who plays like
a person around your level and quietly shapes the games so that:

1. **You want another game.** Games are close and winnable. You never hit a
   wall of losses, and you never steamroll a pushover.
2. **You keep meeting things you nearly know.** The positions you get keep
   offering the patterns you are on the edge of seeing (a fork, a pin, a weak
   back rank) until you start seeing them, then it moves on.
3. **One small takeaway per game.** At the end, one moment: "here was your big
   chance" or "here the game turned", replayable in a few seconds. Then Play
   again.

No lessons, no puzzle list, no streak nagging, no eval bar by default.
Fast learners move on fast; slow learners stay on familiar ground. Several
people can share a device, each with their own profile.

## 2. What the research supports, and what it doesn't

| Gemini's claim | Verdict | What we do |
|---|---|---|
| Vygotsky's Zone of Proximal Development + Dynamic Difficulty Adjustment is the frame | **Sound as a frame.** ZPD is a concept, not a formula; DDA studies show adaptive challenge can raise immersion ([Denisova & Cairns, CHI PLAY 2015](https://www-users.york.ac.uk/~pc530/pubs/Denisova_CHIPLAY15.pdf)). | Keep it. Treat every number as a starting guess that we tune with simulation. |
| Target a 45–55% win rate | **A guess.** No chess study gives this number. The often-quoted "85% rule" ([Wilson et al., Nature Comms 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579)) is about per-trial error for gradient learners, not whole games. | Start at **55% wins (draws count half)**, per profile, and let it drift with the player: slightly higher after a rough patch, slightly lower when they are cruising. Make it a config value. |
| Rubber-band after a big blunder | **Works only if unnoticed.** Players in the DDA study did not notice the adaptation; the authors warn that noticed adaptation can feel unfair or patronising. | Help comes from choosing *complicated, playable* human moves, never from hanging pieces (above the beginner band). The How to play page says the opponent adapts, honestly. |
| Maia-2 for human-like candidate moves | **Good fit, with limits.** [Maia-2](https://github.com/CSSLab/maia2) code and weights are **MIT** (commercial use OK). ~23M parameters (≈90 MB fp32, ≈23 MB int8). Skill buckets run from "≤1000" to "2000+" in 100-point steps, so **everyone under 1000 is one bucket**: it can't tell a 400 from a 950 ([paper](https://arxiv.org/html/2409.20553v2)). Maia-1 is GPL and Maia-3 is AGPL, so those are out. | Milestone 3. Below 1000 we weaken further ourselves. Running it needs an ONNX runtime (a dependency) or our own small inference code; that is a decision for M3 (D6). |
| Stockfish (WASM/native) for ground-truth evals | **Licence problem for a paid App Store app.** Stockfish is GPLv3: shipping it means the whole app is GPL with source offered, and the FSF considers App Store terms incompatible with the GPL (VLC was pulled in 2011 over this). It is also an external dependency. | **We write our own engine** (D3). For ratings under ~1800 a modest alpha-beta search at shallow depth sees every 1–3 pawn tactic we care about. |
| Bayesian Knowledge Tracing per motif | **Poor fit for game telemetry.** BKT assumes clean, comparable practice opportunities; in real games the opportunities vary hugely in difficulty, are rare, and are shaped by our own opponent. | Use **Elo-style per-concept ratings** (Pelánek's Elo learner modelling; multidimensional Elo, [Park et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6450197)): each opportunity has a difficulty (how deep, how quiet), the player has a rating per concept, both update online. Simpler, handles difficulty, and uses every game, not only baited moments. |
| Track player Elo from results (Glicko-2) | **Circular.** Results against an opponent that adapts to you say little about your strength. | Estimate strength from **move quality** (centipawn loss and best-move rate against our engine, by phase), and use results only for the flow controller. |
| SQLite, Swift/CoreML, Rust core, Cloud Run, Antigravity `.agent/` folders | **Doesn't fit the house.** Strawberry Guava Labs games are vanilla JS folders; the apps wrap the same web code (Guava Merge). | One vanilla JS core in `web/`. JSON in `localStorage`. Thin iOS/Android shells later. Claude factory files instead of `.agent/`. |
| Concept detectors from bitboards, salience 0..1 | **Sound.** Static detectors plus a short search for "is it really winning" are standard. | Keep, in plain JS on 0x88/mailbox boards, ~8 concepts first. |
| Utility = human plausibility + flow fit + teaching bait, softmax pick | **Sound shape.** | Keep the shape (section 4) with guardrails and tests. Weights tuned by simulation, not asserted. |

## 3. Architecture

```
web/                    ← the game; copied to strawberryguavalabs/games/chess/
  index.html            page, theme tokens, .game-back, layout
  engine.js             chess rules: board, legal moves, SAN/UCI, FEN, draws  (no DOM)
  search.js             our engine: alpha-beta, quiescence, eval, multi-PV   (no DOM)
  concepts.js           motif detectors returning salience 0..1              (no DOM)
  learner.js            profile model: strength, per-concept ratings, flow   (no DOM)
  mentor.js             opponent move choice + DEFAULTS config               (no DOM)
  game.js               board UI, drag/tap, animations, storage, native bridge
  worker.js             runs search/mentor off the main thread (same files)
  prompt.md             the game's own prompt
tests/
  run.js                runs every *.test.js in Node; tests.html runs them in a browser
  engine.test.js        perft + rules
  search.test.js, concepts.test.js, learner.test.js, mentor.test.js
  sim.js                self-play simulation: synthetic players of set strength vs mentor
apps/ (later)           ios/ and android/ web-view shells, like Guava Merge
docs/                   PLAN, ROADMAP, DECISIONS
```

- **Web:** static files on strawberryguavalabs.com (Cloudflare-hosted today,
  like every other game). No server. Free to play on the web, like the other
  games (D7).
- **Apps:** paid once, offline, no network permission, same `web/` code.
- **Google Cloud:** none in v1. First likely need is hosting a Maia-2 model
  file bigger than Cloudflare's 25 MiB static-asset limit (Cloud Storage +
  CDN), only if the web build uses Maia (M3).
- **Storage:** `localStorage` key `chess.v1` holds `{ profiles: [...],
  current, games: [last N per profile, PGN + per-ply summary] }`. Small, JSON,
  versioned, migrated in code.

## 4. The opponent, v1 (no neural net)

On the opponent's turn at position S:

1. **Candidates.** Our search gives multi-PV scores for every legal move
   (shallow, time-boxed ~150 ms on a phone, in a worker).
2. **Human-like prior.** Until Maia-2 arrives, `P_human(m)` is a softmax over
   search scores at a *temperature that depends on the opponent's playing
   strength* (weaker = flatter), plus a small bonus for natural moves
   (captures, recaptures, development, checks) and a penalty for long
   backward/edge moves. Cheap, deterministic given a seed, and testable.
3. **Flow target.** `τ` = target eval from the player's side, from the
   learner's flow state: 0 normally, positive (complications for the player)
   after losses or a big blunder, negative when they are cruising. Moves are
   scored by how close the resulting eval is to `τ`.
4. **Teaching bait.** For the focus concept k*, `C_k*(S')` from `concepts.js`,
   counted only if exploiting it wins 0.8–3.5 pawns (big enough to matter,
   small enough not to end the game if missed).
5. **Utility and pick.** `U = w_h·log P_human + w_f·Flow + w_t·Bait`, softmax
   at temperature T, seeded RNG.
6. **Guardrails (hard, tested):** never a move that loses more than X pawns
   versus the best move unless the player is in the beginner band; always take
   mate-in-1 if `τ` is not strongly positive; never "unblunder" an obvious
   free capture the player just offered without a reason a human would have.

Focus concept selection: concepts the player is not yet good at, weighted by
readiness (prerequisites seen, rating gap not too large) and spacing (not the
same concept every game). Learner updates happen after each player move at
every detected opportunity, baited or not.

## 5. Milestones

See `docs/ROADMAP.md`.
