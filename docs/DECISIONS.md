# Decisions log

Newest last. Each: what, why, what would make us revisit. "Assumed" means
made without asking, to keep moving; Yadnyesh can overturn any of them.

**D1. Follow Strawberry Guava Labs `games/prompt.md` over the Gemini design.**
Vanilla JS folder, no deps, no build, engine without DOM, tests in Node and
browser, site theme, `.game-back`. Gemini's Swift/Rust/SQLite/CoreML stack is
dropped. _Revisit:_ never for the web build; only if a native-only feature
is ever needed in the apps.

**D2. One codebase for web and apps; apps are web-view shells.** Same as
Guava Merge (`window.webkit.messageHandlers.haptic`, `window.AndroidBridge`).
_Revisit:_ if search speed in the web view is too slow on old phones.

**D3. Write our own chess engine; no Stockfish.** Stockfish is GPLv3; a paid
App Store app shipping it must be GPL with source, and App Store terms are
widely held (FSF) to conflict with the GPL. It is also an external
dependency. Our users are mostly under ~1800, where a shallow alpha-beta
search sees the tactics that matter. _Revisit:_ if we need >2000 strength or
we decide to open-source the whole app under GPL.

**D4. Learner model is Elo-style per concept, not BKT.** See PLAN §2.
_Revisit:_ if simulations show per-concept ratings don't converge.

**D5. Player strength comes from move quality, not results.** Results are
shaped by our own adaptation. _Revisit:_ never; results still drive flow.

**D6. Maia-2 is the human-move model, from M3; runtime undecided.** MIT
licence (Maia-1 GPL, Maia-3 AGPL excluded). Running it needs onnxruntime-web
(MIT, a vendored dependency) or our own inference code (no dependency, more
work). Decide at M3 with a size/latency spike.

**D7. Web is free to play; apps are paid once.** (Assumed.) Matches the other
games on the site. _Revisit:_ if the web version should be a demo instead.

**D8. No cloud in v1; Google Cloud when a server or large file host is
needed.** The site itself is static on Cloudflare today; we don't move it.
First likely GCP use: hosting a Maia-2 model file over Cloudflare's 25 MiB
asset limit. Yadnyesh has authorised creating whatever Google Cloud
projects and services are needed (2026-12-08). _Revisit:_ at M3.

**D9. Initial target score 55% (draws half), adaptive per player.** No chess
research gives a number; 55% leans toward "winnable" for motivation. Tuned by
simulation and the player's own streaks. _Revisit:_ after real play.

**D10. Development repo is `yaduonline/chess`.** Superseded for hosting by
D12; a copy in `strawberryguavalabs/games/chess/` stays optional.

**D11. Name: Guava Chess.** Follows the domain Yadnyesh bought
(guavachess.com) and the Guava Merge / Guava Grove family.

**D12. Home is guavachess.com, served like strawberryguavalabs.com.**
Yadnyesh bought guavachess.com on Cloudflare (2026-12-08). We serve `web/` as
static assets with Cloudflare Workers (a `wrangler.jsonc` with an assets
directory, no Worker script, no build), the same setup as the main site, with
the same security headers. strawberryguavalabs.com/games lists it and links
there. Google Cloud stays for anything that needs a server or large files
(D8). _Revisit:_ if a backend is ever needed on the same origin.

**D13. The opponent's human prior is calibrated to rough ACPL-by-rating
figures; the flow dial is checked by simulation.** See docs/SIMULATIONS.md.
The pool keeps the long tail of unlikely moves, because those are the
blunders that make weak play weak; trimming it made the opponent much
stronger than its nominal rating.

**D14. iOS app is a SwiftUI + WKWebView shell that bundles `web/` at build
time and serves it from a private `guava://` scheme.** Same approach as Guava
Merge (one codebase, D2). We use a custom scheme instead of `file://` so that
the web worker and `localStorage` behave as they do on the website. The
project uses Xcode 16 synchronised folders, so adding a Swift file needs no
project edits. _Revisit:_ if a worker under the custom scheme turns out
unreliable on some iOS version (the game already falls back to the main
thread).

**D15. Push to main and deploy without asking.** Yadnyesh authorised this
on 2026-12-08 and won't review code. The factory's reviewer and QA roles
(docs/FACTORY.md) are therefore mandatory before every merge.

**D16. The `guavachess.com` domain is attached in the Cloudflare dashboard,
not in `wrangler.jsonc`.** The Workers Builds token failed the build when
routes were in the config. The main site does the same. The Worker is named
`chess`, which is what the Cloudflare import created.

**D17. A "chance" is when the best move beats the fourth-best by 150 cp or
more and a detector can explain it. The player "found" it if they lost
less than 60 cp against it.** These are guessed thresholds, kept in
`web/turn.js`. Every chance updates that concept's rating, whether or not
the opponent set it up. _Revisit:_ when there is real play data.
