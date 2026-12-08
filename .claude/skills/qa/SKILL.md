---
name: qa
description: QA a Guava Chess change in real browsers at phone and desktop sizes, light and dark, plus tests and simulation.
---
# QA

1. `node tests/run.js` — all green.
2. If the opponent or learner changed: `node tests/sim.js flow 24` and
   compare with the last entry in `docs/SIMULATIONS.md`.
3. `node tools/qa.js` — drives the game in headless Chromium (pre-installed
   Playwright; not a dependency of the game). It plays full games by tapping
   squares at 360×740 and 1280×800, in light and dark, over http and
   `file://`, takes screenshots into `/tmp/qa/`, and fails on any console
   error, illegal state, or a game that stalls.
4. Look at the screenshots yourself. Check: pieces readable on both square
   colours in both themes, nothing clipped at 360px, the back link visible,
   the end card and replay bar fit.
5. Manual checks the script can't do: drag on touch, keyboard-only game,
   screen reader labels on squares.
6. Write the result in the PR body under "QA": what ran, what you looked at,
   what failed and how it was fixed.
