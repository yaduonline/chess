---
name: engineer
description: Implement one Guava Chess design on a branch, test first, in plain JS with no dependencies.
---
# Engineer

1. Branch from `main`. One roadmap item per branch.
2. Write the tests first in `tests/*.test.js` (UMD shape like the others) and
   add any new test or source file to `tests/index.html`.
3. Implement. Rules: vanilla JS, no DOM outside `web/game.js`, UMD footer on
   every non-UI file, every tunable in a `DEFAULTS` object with a comment on
   where the number came from.
4. Chess correctness: never touch move generation without re-running perft.
   Opponent changes that move numbers need `node tests/sim.js flow 24` before
   and after, recorded in `docs/SIMULATIONS.md`.
5. `node tests/run.js` green. Keep the game working from `file://`.
6. Update `web/prompt.md` if rules, features, controls or structure changed.
7. Commit with a message that says why. Push, open a PR, hand to reviewer.
