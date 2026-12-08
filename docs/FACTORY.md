# The factory

How work moves through this repo. Each role is a skill in `.claude/skills/`
that any Claude session (or person) can run. Yadnyesh sets direction and
reads the morning summary; he does not review code. So the reviewer and QA
roles are the safety net, and they must be run, not skipped.

```
 ROADMAP item ──► architect ──► engineer ──► reviewer ──► qa ──► release
                  (design +     (branch,     (diff vs     (tests, sim,   (merge to main,
                   decision)     tests,       CLAUDE.md,   browser on     deploy, notes,
                                 code)        bugs)        phone sizes)   roadmap tick)
                     ▲                           │            │
                     └──────── findings ─────────┴────────────┘
```

Rules for the cycle:
- One roadmap item per cycle, one branch, one PR. PR body carries the
  reviewer's and QA's reports.
- A cycle ends merged and deployed, or abandoned with a note in ROADMAP.md.
- The reviewer may not be the same pass as the engineer: re-read the diff
  cold, from `git diff main...HEAD`, against the checklist.
- Anything that needs Yadnyesh (money, accounts, store listings, taste
  calls) goes in `docs/FOR-YADNYESH.md`, batched, with a recommendation.
- Every non-obvious choice goes in `docs/DECISIONS.md`.
