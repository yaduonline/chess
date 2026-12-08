# Deploying

## Web: guavachess.com

Cloudflare Workers static assets, same as strawberryguavalabs.com.

- `wrangler.jsonc` at the repo root serves `./web` and attaches
  `guavachess.com` and `www.guavachess.com` as custom domains.
- `web/_headers` carries the same security headers as the main site
  (strict CSP: `script-src 'self'`, so no inline scripts; the worker is a
  same-origin file, which the CSP allows).
- `web/.assetsignore` keeps `*.md` out of the upload.
- One-time setup (Yadnyesh, in the Cloudflare dashboard): Workers & Pages →
  Create → Import a repository → `yaduonline/chess`, build command empty,
  deploy command `npx wrangler deploy`, production branch `main`. After that
  every push to `main` deploys.
- Check after a deploy: https://guavachess.com loads, plays a move, and
  `https://guavachess.com/prompt.md` is 404 (ignored file).

## iOS app

See `apps/ios/README.md`. Built on a Mac with Xcode; the shell bundles a copy
of `web/`.
