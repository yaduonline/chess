---
name: release
description: Merge a reviewed and QA'd Guava Chess PR, deploy guavachess.com, and record what shipped.
---
# Release

Yadnyesh has authorised merging to main and deploying without asking
(2026-12-08). That makes this step yours to get right.

1. The PR has a Review and a QA section, CI is green, no conflicts.
2. Squash-merge into `main`.
3. Deploy: Cloudflare Workers Builds deploys `main` on push (see
   `docs/DEPLOY.md`). Confirm https://guavachess.com serves the new
   `web/index.html` (check a string you changed) and the tests page passes.
4. If the change touches the site listing, update
   `strawberryguavalabs/games/index.html` and `sitemap.xml` in that repo.
5. Tick the item in `docs/ROADMAP.md`, add a line to `docs/CHANGELOG.md`.
6. Add to the morning summary: what shipped, the link, anything for
   Yadnyesh in `docs/FOR-YADNYESH.md`.
7. Something broke in production: revert the merge commit on main first,
   then fix forward on a branch.
