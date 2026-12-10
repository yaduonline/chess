# Deploying

## Web: guavachess.com

Cloudflare Workers static assets, same as strawberryguavalabs.com.

- `wrangler.jsonc` at the repo root serves `./web` and attaches
  `guavachess.com` and `www.guavachess.com` as custom domains.
- `web/_headers` carries the same security headers as the main site
  (strict CSP: `script-src 'self'`, so no inline scripts; the worker is a
  same-origin file, which the CSP allows).
- `web/.assetsignore` keeps `*.md` out of the upload.
- Accounts and sync (M7): `api/worker.mjs` runs only for `/api/*`
  (`run_worker_first`); D1 database `guavachess` (binding `DB`). Schema
  changes: apply `api/schema.sql` (all `IF NOT EXISTS`) with the Cloudflare
  D1 query tool or `wrangler d1 execute guavachess --remote --file
  api/schema.sql` before merging code that needs them.
  Changes to existing tables go in `api/migrations/NNN-*.sql`, applied
  to production before the code that needs them is merged.
  Diagnostics (D37): find games with problems in the last day with the
  D1 query tool:
  `SELECT account, id, json_extract(body,'$.diag.ua') ua, json_extract(body,'$.diag.flags') flags FROM records WHERE json_extract(body,'$.diag.flags') IS NOT NULL AND ended > (strftime('%s','now')-86400)*1000;`
  Anonymous logs from every install (D39), problems in the last day:
  `SELECT install, game, flags, json_extract(body,'$.ua') ua FROM diag WHERE flags != '' AND at > (strftime('%s','now')-86400)*1000;`
  Table added by `api/migrations/002-diag.sql`.
  Local two-device check: `node tools/qa-sync.js`.
  Admin page (D55): guavachess.com/admin.html, for the account ids in
  `ADMINS` (wrangler.jsonc vars) only. No schema change: levels come
  from the records. QA: `node tools/qa-admin.js`.
- One-time setup (Yadnyesh, in the Cloudflare dashboard): Workers & Pages →
  Create → Import a repository → `yaduonline/chess`, build command empty,
  deploy command `npx wrangler deploy`, production branch `main`. After that
  every push to `main` deploys.
- Check after a deploy: https://guavachess.com loads, plays a move, and
  `https://guavachess.com/prompt.md` is 404 (ignored file).

## iOS app

See `apps/ios/README.md`. Built on a Mac with Xcode; the shell bundles a copy
of `web/`.
