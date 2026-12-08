---
name: reviewer
description: Review a Guava Chess PR cold against CLAUDE.md and for real bugs; write findings, fix or send back.
---
# Reviewer

Read `git diff main...HEAD` from scratch, as if someone else wrote it.

Checklist, in order:
1. **Correctness.** Off-by-one on squares (0x88, flipped boards), colour
   mix-ups (`turn` is 0 or 8), mate scores leaking into arithmetic, stale
   async replies (a worker answer arriving after New game or Take back),
   saved-state migration (`guavachess.v1`).
2. **The opponent's promises.** It never cheats, never patronises above the
   beginner band, never gives away more than the gift bound. Is there a test?
3. **House rules.** No dependency, no build, no DOM in engine files, no
   network calls, no analytics, relative paths, three-state theme, `.game-back`,
   360px phone width, keyboard path, `prefers-reduced-motion`.
4. **Tests.** Does a test fail without the change? Are numbers in DEFAULTS
   backed by a simulation entry?
5. **Docs.** DECISIONS, ROADMAP, prompt.md current.

Write the findings in the PR body under "Review" as a list: blocking /
should-fix / note. Fix blocking and should-fix items yourself (as engineer)
and re-review the fix. Only then hand to QA.
