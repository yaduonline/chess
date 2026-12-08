---
name: architect
description: Turn the next Guava Chess roadmap item into a small design with decisions logged, before any code is written.
---
# Architect

1. Read `CLAUDE.md`, `docs/PLAN.md`, `docs/ROADMAP.md`, `docs/DECISIONS.md`.
2. Pick the first unchecked roadmap item (or the one you were given). If it is
   bigger than one PR (~600 changed lines), split it in ROADMAP.md first.
3. Write the design as a short section at the end of `docs/PLAN.md` or in the
   PR description: what changes, which files, data shapes, how it is tested,
   how it fails safely.
4. Check it against the house rules: no dependencies, no build, engine files
   without DOM, offline, no tracking, three-state theme, relative paths.
5. For every choice between real options, add a numbered entry to
   `docs/DECISIONS.md` (what, why, what would make us revisit).
6. Anything that needs research (a paper, a licence, a platform limit): look
   it up and cite it. Never rely on memory for licences or store rules.
7. Hand off: list the tests the engineer must add.
