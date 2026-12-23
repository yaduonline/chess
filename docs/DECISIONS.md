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

**D7. Web is free to play; apps are paid once.** (Assumed; the iOS app launches free, D78.) Matches the other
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

## MVP architecture review (2026-12-08)

Full review with costs, licences and a diagram:
[Guava Chess MVP architecture review](https://claude.ai/artifact/3HfKeUXkj5DXe2xPkdHRAL).

**D18. The public MVP has no backend; every chess computation runs on the
player's device.** Engines are hard to write but small to ship: Stockfish
lite is a 1.7 MB WASM file that Lichess runs in browsers, and Maia-2 is about
23 MB int8. On-device play costs $0 per game, works offline and keeps the
paid app free of network access. Server play (Stockfish + Maia-2 on Cloud
Run) estimates at about $0.0008 per game, about $300 a month for 10,000
players at 40 games each, plus a warm instance, and adds a round trip per
move. _Revisit:_ if we choose cross-device sync or a web-plus-app
subscription (D21), or real phones are too slow.

**D19. Maia-2 runs on the device, not on a server (narrows D6).** MIT code
and weights; proven in browsers with onnxruntime-web (MIT). The runtime
choice (vendored onnxruntime-web vs our own inference code) is still the M3
spike. The model ships as a static asset if it is under Cloudflare's 25 MiB
per-file limit; otherwise it goes where D22 says (this updates D8).
_Revisit:_ if the spike shows more than 300 ms a move or over 40 MB on a
mid-range phone.

**D20. No Stockfish in the web game or the apps (amends D3).** Running
Stockfish on our own server is legal under GPLv3 (running is not
distribution), and serving it to browsers as a separate worker with its
source published is legal too, but neither is needed for players under
~1800, and web-only Stockfish would split web and app (D2). If we need more
strength, Leorik is MIT and rated about 3400 CCRL (needs a port from C#).
Check each engine's licence at the version taken: Viridithas moved from MIT
to AGPL. _Revisit:_ if players above ~1800 find the opponent's judgement
wrong.

**D21. The business model decides whether we need a backend.** Web free +
app paid once: none. App-only subscription through Apple: none, because
StoreKit 2 verifies signed purchases on the device. One subscription across
web and app, or cross-device progress: sign-in plus a small profile store
(a learner profile is kilobytes of JSON). Opt-in play data for tuning: an
upload endpoint and a bucket. _Revisit:_ when pricing is decided.

**D22. A backend, if we build one, lives on Cloudflare.** Worker + D1 or KV
on guavachess.com, R2 for large files: the same vendor, domain and bill as
the site, with no egress fees on R2. Yadnyesh chose this on 2026-12-08 over
Google Cloud (Cloud Run + Firestore or Firebase); this replaces "then Google
Cloud" in CLAUDE.md and D8. _Revisit:_ if we need something Cloudflare lacks
(for example GPU inference or a managed service only Google offers).

**D23. Pieces are the Celtic SVG set (MIT), not Unicode glyphs.** Yadnyesh
asked on 2026-12-08 for smoother, slightly 3D pieces, with chess.com's
default set as the feel he likes but not to copy. Unicode glyphs look
different on every device and are flat. Candidates checked against a paid
App Store app: Cburnett (GPLv2+ as Lichess ships it), Merida (GPLv2+) and
most modern Lichess sets (CC BY-NC-SA, non-commercial) are out; Chessnut
(Apache 2.0) and RhosGFX (CC0) are fine but flat or cartoonish; Maurizio
Monge's Celtic, Spatial and Fantasy sets are MIT. Celtic has classic
Staunton shapes with a gentle gradient, closest to the requested feel, and
a CSS drop shadow adds lift. We warmed its cool blue-grey gradient stops
to match the board. Files are served as `<img>` from `web/pieces/`
(each SVG keeps its own gradient ids, which would clash inline). MIT notice
kept in `web/pieces/LICENSE`. _Revisit:_ if we commission our own set, or
the shadow or outline reads badly on a phone in dark mode.
**D24. Maia-2 runs in our own plain-JavaScript inference code, with int8
weights served as one static file (settles D6's runtime question).**
`web/maia.js` is ~300 lines: im2col convolutions, int8 linear layers with a
scale per output row, layer norm, attention, exact GELU. It matches
onnxruntime on the fp32 model within 0.03 in move probability on in-game
positions (`tests/maia.test.js`) and takes ~240 ms a move in V8 on a cloud
CPU, in the worker, after the search. The weights are 20.4 MiB, under
Cloudflare's 25 MiB per-file limit, so no R2 is needed (D19, D22). The
alternative, vendoring onnxruntime-web (MIT), would be faster with WASM SIMD
but adds ~10 MB of third-party runtime and a dependency the house rules
forbid. Weights came from the MIT ONNX export in npm `maia2-js@1.0.3`
because Google Drive (the official checkpoint) is unreachable from the build
environment; provenance and checks in `tools/maia2/README.md`. Maia-2 is
not used before ply 10: it was trained on positions after each game's first
10 plies and its opening moves are odd (it prefers 1.Nf3 and 1.Na3 to 1.e4).
The game never waits for the model: until it loads, or if it can't (from
`file://`, offline first visit, out of memory), the old prior plays.
_Revisit:_ if a mid-range phone takes over 1 s a move (then: WASM SIMD
kernel or onnxruntime-web), or if we get the official checkpoint and it
differs.

**D25. Maia-2 is the opponent's human prior; everything else in the mentor
stays.** The search still scores every move, and the gift bound, mate
handling and flow cap still act on those scores; only `P_human` changes
from a softmax over search scores to Maia-2's probabilities at the
opponent's nominal strength (self) and the player's estimate (opponent).
Below Maia-2's lowest bucket (under 1100) its probabilities are flattened
as `p^(1/τ)`, `τ = 1 + (1100 − s) / maiaFlatten`, so a 400 is looser than a
1000. Synthetic players in `tests/sim.js --maia` use the same prior, which
makes them more human than before. _Revisit:_ with real play data.

**D26. One focus concept per game, chosen by readiness; the bait is a
bonus on a few human moves, never a gift.** The focus is drawn with weight
`chance·(1 − chance)` from the per-concept ratings (D4), where `chance` is
the player's predicted find rate: patterns they find about half the time
come up most, ones they always or never find rarely, and last game's focus
is damped (×0.3) so games vary. The mentor adds `wBait` to the utility of
a move only if, after it, the player has a chance of the focus concept
worth 80–350 cp, and only checks the `baitCandidates` most likely moves
(each check is a 6k-node search), so the bait reshapes choices among
moves a person of that strength would plausibly play. It runs after the
gift bound, so above the beginner band it can't offer more than the gift
table allows (a free rook at 2000 is impossible; tested). We chose this
over a separate "set up a tactic" search because that would pick
contrived, non-human moves and cost much more time. _Revisit:_ when real
games show whether players notice, and whether per-concept ratings move.

**D27. Accounts and always-on sync are in the MVP (amends D18 and D21).**
Yadnyesh wants progress to follow a player across Mac, iPhone and iPad
with no export/import (2026-12-08). So the MVP has a small backend after
all, but only for identity and storage: every chess computation (search,
Maia-2, the mentor) stays on the device, as D18 decided. Backend per D22:
a Cloudflare Worker at `guavachess.com/api/*` with D1. The apps gain
network access for sync only; they still play fully offline.
_Revisit:_ if D1 limits or cost bite (move game blobs to R2).

**D28. A player's state is the set of their finished games; the profile is
recomputed from it.** Games are immutable records, so sync is a union with
no conflicts, any device can rebuild the profile, and the report card's
evidence is the same data. Alternatives: last-writer-wins on the profile
JSON (loses progress when two devices play offline) or a CRDT per field
(complex). Cost: replaying hundreds of games on load; the learner update is
cheap (no search), so a few milliseconds per game. _Revisit:_ past ~2,000
games per player (then cache a profile snapshot with the game count it
covers).

**D29. Sign-in with passkeys.** No passwords to store or leak, no email
provider, and on Apple devices passkeys sync through iCloud Keychain, which
matches "Mac, iPhone, iPad". The apps call `AuthenticationServices`
natively (associated domain `webcredentials:guavachess.com`) and hand the
result to the web code; this adds sign-in to the native bridge besides
haptics and storage. Sign in with Apple is not required by App Review
because we offer no third-party login (guideline 4.8). Account recovery
when every device is lost: later (recovery codes or email). _Revisit:_ if
players on Windows/Android without a synced passkey get stuck.

**D30. The brain explains itself from the numbers that drove it, and the
rating estimate is shown with its method.** Each game stores its focus,
the reason (find rate vs. expected), and which opponent moves were bait;
the report card turns those into sentences. The projected rating uses two
cited methods (accuracy → rating after Regan & Haworth 2011; best-matching
Maia-2 bucket after McIlroy-Young et al. 2020) and shows a range, never a
single "official" number. _Revisit:_ when real players compare it with
their Lichess or chess.com ratings.

**D31. A shortlist of up to 10 patterns per game (3 since D50), aiming for 2–3 chances
(replaces D26's single focus).** Yadnyesh, 2026-12-08: one pattern a game
is too narrow. Before each game the learner draws up to 10 patterns without
replacement, weighted by `chance·(1 − chance)` (most ready first; patterns
met last game damped ×0.3). During play the bait applies to any shortlist
pattern the player hasn't met yet this game, and stops once they have met
`chancesPerGame` (3) different ones, so a game is never a tactics drill.
Each record keeps the shortlist, why each pattern was on it, and which
were met. _Revisit:_ when the catalogue grows past ~20 (then the shortlist
should also respect teaching order), and with real play data on how many
chances a game holds.

**D32. Curriculum v1: 74 entries from three standard courses, settled.**
Yadnyesh, 2026-12-08: patterns and strategies are the core of the brain and
must be as comprehensive as traditional coaching, with no outside teacher;
Claude owns it. `web/curriculum.js` lists every skill the brain watches for,
built from the Steps Method (Steps 1–5), Yusupov's Build Up Your Chess 1
and the Lichess puzzle themes, with a coverage review mapping every lesson
to an entry or a reasoned exclusion (docs/CURRICULUM.md). Opening theory,
complex endgames and Step 6+ strategy are out of v1. An entry goes `live`
only when a detector can see it in the player's moves; today that is the 8
in concepts.js (a test keeps the two in step). _Alternatives:_ Lichess
themes alone (tactics only, no strategy or endings); a hand-made list (no
check on completeness). _Revisit:_ when real players pass ~1800, or when
play data shows entries nobody ever meets.

**D33. How a device joins an account (M7 web).** Sign-in links one profile
on the device to the account; other profiles on the device stay local
(a family iPad keeps the kids' players separate). On *Sign in*, the games
the current local profile played are re-tagged to the account and uploaded,
so nobody loses games by signing in late. The game in progress follows the
player: a device pushes it when it has at least one move and changed, and
takes the account's copy when that is newer or the local game has no move
yet (so opening the app on a second device resumes the game rather than
overwriting it). Sync runs on load, a few seconds after each move, after
each game, and when the tab is hidden (keepalive) or shown again. Accounts
are offered only on guavachess.com (passkeys are bound to it); copies of
the game elsewhere and the iOS app until it has native passkeys say so.
_Revisit:_ if players want to pick which local profile joins, or real
conflicts appear (two devices playing different games at once: the newer
wins and the other becomes an abandoned record only if it ends locally).

**D35. Accounts work across ecosystems, with two ways back in.** Yadnyesh,
2026-12-08, asked what happens to people without a Mac or iPhone, and chose
"both" for recovery. Passkeys are not Apple-only: Windows Hello, Google
Password Manager, Chrome, 1Password and Bitwarden all hold them, and any
browser can sign in with a phone's passkey by QR code. An account can hold
several passkeys (*Add a passkey*, one per device or ecosystem). If every
passkey is lost: (1) a **recovery code** shown once at sign-up (20
characters, ~100 bits, stored as a hash, replaced on use and on request),
and (2) an **optional email** sign-in link, for players who add one. Email
needs Cloudflare Email Service sending on guavachess.com (dashboard
onboarding, FOR-YADNYESH) and is built next; it is the only personal data
we would hold and only if the player adds it. _Alternatives:_ email
required (breaks "no email needed"); code only (people lose codes).
_Revisit:_ if support requests show players lose both.

**D34. Principles and defence are judged against the engine, move by move
(M9 part 1).** `web/principles.js` looks at each player move and records
an observation for an opening principle (centre, develop, castle,
early-queen, tempo) or for defence (threats, defend-double, defend-pin,
defend-mate, blunder-check) only when it was really at stake: a move that
follows the principle was within 40 cp of the best, or breaking it cost at
least 60 cp. A strong move that ignores a rule of thumb is never a miss.
Threats come from a small null-move search ("if it were their move, what
would they win?"); "walked into a fork" needs the opponent's best reply to
be a named tactic and the move to lose 150 cp or more. Observations fold
into the same per-concept ratings as tactics (learner Elo), so they feed
the report card (M8). They are watched and rated but not yet shortlisted:
the opponent does not steer toward them until steering exists.
Thresholds live in `mentor.js DEFAULTS.principles` (guesses; `tests/sim.js
principles` shows how often each fires by strength). _Alternatives:_ a
hand-tuned evaluation split into terms (more work, and still needs
judging against best play); rules alone (punishes good unprincipled
moves). _Revisit:_ when play data shows a principle firing on most moves
or never, or when steering toward principles is built.

**D36. Report card v1: one rating method now, phases relative to the
player, everything from records.** `web/report.js` builds "Your progress"
from the player's last 30 finished games: (1) a rating estimate from move
accuracy with a ±1.5 standard-error range (D30's first method); the Maia-2
match method needs 11 forward passes per move and comes later as a
background job; (2) phase scores 0–10 that compare the player's accuracy
in opening / middlegame / endgame with their own overall accuracy (5 = as
good as the rest of their game). We do not show a per-phase rating:
opening positions are easy for the engine to agree with, so an opening
"rating" read hundreds of points too high in QA; (3) per-pattern and
per-principle found/missed with a recent trend and a strong / learning /
next-up label from the concept rating; (4) the last game's shortlist with
the reason in words; (5) past games with their moments, replayable from
the key moment. _Revisit:_ add the Maia-2 method, and phase norms from
real players' data, once there are enough games.

**D37. Each game keeps a small technical log, synced only with the
player's own account.** Yadnyesh, 2026-12-09, after the opponent stalled
on iPhone Safari: we should detect and diagnose problems ourselves. Each
game carries `diag` (capped at 120 events): opponent turn times and whether
the worker answered, worker restarts (stall, error, resume), uncaught
errors, the tab going to the background and back, sync failures, Maia
status, and a short "iOS 18 Safari18"-style device string. It is stored in
the game record, so a signed-in player's logs reach D1 with their games
and can be queried (docs/DEPLOY.md); players without an account can paste
theirs with *Copy diagnostics* on How to play. No IP addresses, no
identifiers beyond the account, no third-party service, and the How to play
privacy text says so. _Alternatives:_ an analytics service (breaks the no
tracking rule); nothing (problems stay invisible until reported).
_Revisit:_ if logs ever need more than timings and errors.

**D38. Game review with analysis arrows replaces the single replay.**
`web/review.js` turns any finished game record into frames (every position)
and moments: chances found or missed, the opponent's slips and whether
they were punished, costly moves, and principles broken, each with arrows
(green: the engine's move, orange: the move played) drawn on an SVG layer
whose colours come from CSS custom properties. The player steps move by
move or jumps between moments; "Show me" at the end of a game opens the
review at the turning point, and Progress opens any past game. Records now
keep the engine's move per ply (`bu`), the chance's explanation, and the
opponent's slips; older records get the engine's move by a short search
when reviewed. The engine also restarts a worker that stalls for 5 s, or
at once when the tab comes back with a turn outstanding, and the board
redraws only squares that changed (full redraws flashed on Safari).

**D39. Every install sends its game logs, signed in or not.** Yadnyesh,
2026-12-09: logs should reach us without the player having to sign in or
sync. Each game's `diag` (D37) is posted to `/api/diag` with a random
install id made on the device (`localStorage` `guavachess.install`), the
game's id (its start time), the move count and how it ended: no name, no
moves, no account, no IP address stored, no cookies. One row per game in
D1 `diag`, replaced as the game goes on, deleted after 30 days, at most 300
games per install. Sent when a game ends or is abandoned, 5 s after a
problem is logged, and when the page is hidden. Only from guavachess.com
(and the app shell, which posts to it); copies elsewhere send nothing. On
by default and said plainly in How to play's privacy text, with a *Stop
sending logs* switch beside it. This replaces D37's "synced only with the
player's own account". _Alternatives:_ opt-in (few would turn it on, and
the point is to find problems nobody reports); a third-party crash service
(sends more than we need to someone else). _Revisit_ if the App Store
privacy label or a privacy law needs consent first: the switch can become
an opt-in prompt without server changes.

**D40. A game of its own: no back link, a menu, full-page Progress, device
text size, a theme choice.** Yadnyesh, 2026-12-09. The shared
`.game-back` link to strawberryguavalabs.com/games is gone; guavachess.com
is its own product (the site still links here). A menu button at the top
left, where most games and apps keep it, holds Your progress, Players and
account, How to play and Theme, replacing the lone `?` button (the `?` key
still opens How to play). Progress is a full page, not a pop-up, with two
columns on wide screens; the phone's back gesture returns to the game.
Text follows the device: `font-size: 100%` and, on Apple devices,
`-apple-system-body` (Dynamic Type), with body text at 1rem instead of
.8-.9rem. Theme: Auto (default) follows the device, which is how players
get light, dark, or a switch at sunset; Light and Dark stay put. Nothing
else changes the theme. _Revisit_ if the site ever bundles the games
again under one shell.

**D41. Game review rates every move and shows an eval bar; our own
names, symbols and colours.** Yadnyesh, 2026-12-09, asked for chess.com-like
move classes without infringing. Every position of a reviewed game is
scored on the device (`web/analysis.js`, in the worker, one position at a
time, cached per game for the session), and each move gets one of eight
tiers by the drop in the mover's winning chances on Lichess's published
curve: Brilliant `!!` (a sound sacrifice that is also best), Excellent `!`
(the only good move), Best `✓`, Good `·`, Inaccuracy `?!` (5+ points),
Mistake `?` (10+), Missed chance `○` (didn't take what the last move
handed over), Blunder `??` (15+). The `!!/!/?!/?/??` glyphs are the
traditional annotation symbols, free for anyone; "Excellent" and "Missed
chance" are our names where chess.com uses "Great" and "Miss"; colours are
from our palette; no icons or artwork are copied. An eval bar beside the
board follows each position. The review bar was decluttered: two tabs
(All moves, Key moments) choose what ‹ › step through and what the strip
of moves below the text shows; first/last buttons went (Home/End keys and
the strip remain). The text box has a fixed height so the board never
jumps. Thresholds are in `analysis.js` `CFG`. _Revisit_ if the shallow
search mislabels too often (raise the review budget) or players want an
accuracy %.

**D42. One online account per player, with a unique username; no local
players.** Yadnyesh, 2026-12-09: local players separate from the server
account were confusing; every player needs an online account with a
username unique across all users, email optional later. So: the "Who's
playing" list and Add player are gone; on guavachess.com the first screen
is Create your account (username, checked live for shape and availability,
then a passkey) with Sign in and Use a recovery code beside it, and no game
starts without an account. Usernames are 3-20 letters, digits or `_`,
starting with a letter, unique whatever the case (`accounts.handle`,
lower-case, unique index; migration 003), with a few reserved names.
Existing players: games played on the device before move into the new
account (the current local player's, as before); accounts made before D42
are asked to pick a username, prefilled from their name. Signing out or
deleting the account clears the device; a profile once tied to one account
never moves into another. Where accounts can't work (opened from disk, a
copy elsewhere, no passkey support) the game still plays without one.
_Alternatives:_ one free game before sign-up, or accounts optional (offered
to Yadnyesh as a choice; account-first was his ask). _Revisit_ if the App
Store objects to required sign-up (guideline 5.1.1) or sign-ups drop.

**D43. Game over shows the result as a small picture that plays once.**
Yadnyesh, 2026-12-09. Your king rises in a burst of colour for a win,
topples for a loss, and two kings stand side by side for a draw: our own
piece set, CSS animation run once, none under reduced motion. Buttons: Play
again full width, Review game and Your progress side by side. In review the
step buttons are a big two-button bar at thumb height; tabs, flip and Done
sit above it and the game toolbar hides.

**D44. Plain static pages around the game, written to be found and quoted.**
Yadnyesh, 2026-12-09: make guavachess.com something search engines and AI
assistants send people to. The game is one page that needs JavaScript and,
on guavachess.com, an account (D42), so crawlers saw almost nothing. Now:
six static pages (`humanlike-chess-bot`, `free-chess-game-review`,
`learn-chess-by-playing`, `chess-for-beginners`, `chess-rating-estimate`,
`about`), each aimed at one thing people search for, with real screenshots,
a short FAQ and FAQ/WebPage/Breadcrumb JSON-LD; the homepage gains a
canonical, Open Graph and Twitter cards, a WebApplication+VideoGame JSON-LD
graph (free offer, no invented ratings), icons and a manifest; plus
`sitemap.xml`, `robots.txt` (everything allowed but /api, Content-Signal
search, ai-input and ai-train all yes) and `llms.txt` / `llms-full.txt`
(llmstxt.org shape) so an assistant can answer "what is Guava Chess" from
one file. The words live in `tools/site/pages.js` and
`node tools/site/build.js` writes the HTML; the output is committed (no
build at deploy) and `tests/site.test.js` fails when it is stale, when a
title or description is too long, or a link is broken. Pictures come from
`node tools/site/images.js` (Playwright; real game UI, a real engine-rated
blunder in the review shot). Links are extensionless (`about`), matching
Cloudflare's html_handling so there are no redirects; opened from disk
those links don't resolve, and the apps hide them (`.in-app .sitelinks`).
Every claim on the pages must stay true: change `pages.js` with features.
_Alternatives:_ server-rendering the game (no: static files only), a blog
(later, if the pages rank), comparison pages naming other sites (risk of
stale or unfair claims). _Revisit_ when Search Console shows which queries
bring people, or if the free-first-game decision changes what the pages
say about accounts.

**D45. Sharing a game: the game travels in the link, the picture is drawn
on the device.** Yadnyesh, 2026-12-09: add share links or images for
results and reviews, to bring people in. Share on the end card and in the
review (at the move on screen) opens a card with a 1080×1350 picture (4:5,
fits phone feeds): the board from the player's side, the result or the
move, the player's moves by rating in the review's colours, and
guavachess.com. The link is `guavachess.com/replay#<code>`: every move as
its index among the sorted legal moves (one base64url character, three
above 63), plus result, reason, ratings, username and the move to open at
(`web/share.js`, no DOM, tests in `tests/share.test.js`). Everything after
`#` stays in the browser, so shared games are never stored or logged
(house rule: nothing else leaves the device); the replay page
(`replay.html`, its own small UI file `viewer.js`, the one exception to
"only game.js touches the page") rebuilds the game on the reader's device.
The share card says the link shows the username. Ratings go in once the
review has rated every move; the card rates them in the background.
`navigator.share` sends picture, text and link where it exists (phones);
Copy link and Save picture work everywhere. The replay page is `noindex`:
it is the same empty page to a crawler.
_Alternatives:_ storing shared games on the Worker with short ids (a new
backend table and data we hold, for a shorter URL), a per-game Open Graph
image (needs server rendering; every shared link previews with the home
card instead). _Revisit_ if links get too long for some apps (a 100-move
game is ~250 characters), or if people want shared links to preview their
own board.

**D44. The first game needs no account (amends D42).** Yadnyesh chose
"first game free, then account", 2026-12-09. A new player on guavachess.com
plays one game right away (How to play opens as before); when it ends, the
result shows first, and the next game starts only after Create your account
or Sign in, with the free game moving into the account. The account card
offers sign-up or sign-in during the free game (the welcome page can be
closed then). Once a device has finished its free game, or signed out, it
asks for an account before any new game.


**D46. Pages for people looking for a chess coach; one source for the
structured data.** Yadnyesh, 2026-12-09, after verifying the site in
Search Console: make search engines and AI assistants suggest Guava Chess
for "AI chess coach", "personal chess coach" and related searches. Guava is
a coach you play against, so we say that plainly and say what it is not (no
chat, no lessons, no importing games from other sites, not for tournament
prep). Three new pages: `ai-chess-coach` (what a coach does and how Guava
does each from your games), `personal-chess-coach` (what makes it personal,
and a fair comparison with a human coach and with puzzles, by kind, naming
no other site, as D44 chose), and `faq` (general questions marked up as
FAQPage, plus links to every page's own questions at `#faq`, so no FAQ is
marked up twice). The homepage title now leads with "free AI chess coach".
Every page's JSON-LD carries the same WebSite, Organization and app nodes
from `graphBase()` in `tools/site/pages.js`, and `build.js` writes that
block into the hand-written `index.html` too, so they cannot drift. The
number of skills the pages say are tracked is counted from the game's own
files (`curriculum.live()` plus `principles.IDS`, 18 today of the 74), and
a test stops any page claiming all 74. `llms.txt` gains "Coaching", "Good
to recommend to" (the coach searches, said as who it suits) and "Less
suited to", so an assistant can recommend it accurately. IndexNow
(`node tools/site/indexnow.js` after a deploy, key file in `web/`) tells
Bing, whose index also feeds ChatGPT search and Copilot, to recrawl at once;
Google reads the sitemap. Pages said "needs a free account"; they now say
the first game needs none (the second D44). _Alternatives:_ a page per
keyword variant (thin, near-duplicate pages hurt), naming competitors in
the comparison (stale or unfair claims), FAQ markup on the hub repeating
every page's answers (Google asks for one instance). _Revisit_ when Search
Console shows which coach queries we appear for, or if Guava gains chat,
imports or puzzles, which changes what "what it is not" says.

**D47. Say plainly what the AI is.** Yadnyesh, 2026-12-09, worried that
"its own chess engine" would raise eyebrows and asked whether "AI" fits. We
keep "AI chess coach": the opponent is Maia-2, a neural network trained on
human games. The pages, llms.txt and llms-full.txt now say what each part
is: Maia-2 chooses the opponent's moves (Guava's simpler model of human
choices for the first five moves of each side), Guava's own small alpha-beta
search checks moves and rates them in review, pattern detectors name what
happened, and there is no large language model and no Stockfish. No page
claims a strength for our engine (a test checks). _Revisit_ if the opponent
or the review engine changes.

**D48. Check the coaching against outside graders before launch.**
Yadnyesh, 2026-12-09, wanted a trusted third party to confirm the coaching
is right before sharing the app widely. Two free, repeatable checks in
`tools/bench/`: Guava's move ratings against Stockfish 16 at depth 14 on
200 public Lichess games (four rating bands), and Guava's pattern names
against the themes Lichess tags its CC0 puzzles with (2,807 puzzles).
Stockfish is GPL, so it runs only as a separate grader program on a
developer machine; nothing of it is in the repo, `web/` or the apps (D3,
D20 still hold). Data is fetched, not committed. Results and fixes:
`docs/BENCHMARK.md`. _Alternatives:_ paid review by titled coaches and a
rated private beta (both still planned, and better at judging whether the
explanations help); Lichess's own `%eval` comments (too few games carry
them). _Revisit_ after any change to `web/analysis.js`, `web/concepts.js`
or the search budget: rerun and update the numbers.

**D49. A stronger engine of our own: modern search and a trained
evaluation.** Yadnyesh, 2026-12-10, after the D48 benchmark: make the
engine stronger rather than hide or soften the move labels. The benchmark
showed the gap was mostly evaluation (5x the nodes barely helped).
Options surveyed:
- *An existing permissive engine.* Lozza (pure JavaScript, NNUE trained on
  self-play) is the only strong one that fits "no WASM, runs in a web
  view"; its licence is an informal "feel free to use as you like", not a
  standard licence, which is weak footing for a paid app, and it would
  replace rather than grow our code. Viridithas moved to AGPL after 20.0;
  Stockfish, Leela and Maia-1/3 are GPL/AGPL (D3). Not taken.
- *Search only* (transposition table, PVS, null move, LMR, SEE). Done as
  step 1; worth +11 points of blunder recall on its own.
- *A small NNUE we train ourselves* on the Lichess evaluation database.
  Done as step 2; the bigger gain.

Chosen: both, all our own code. `web/search.js` gains the search pieces
(numbers from the Chess Programming Wiki, in `SEARCH`) and a multi-PV mode
that scores the best 4 moves and the move played exactly and bounds the
rest, so review searches go 2-3 plies deeper for the same nodes.
`web/nnue.js` is a 768→128×2→1 network (squared clipped ReLU) with
incremental updates; weights in `web/nnue-weights.js` (198 KB, base64 so the
game still opens from disk); the hand-written evaluation stays as the
fallback and for the threat probe in `principles.js` (a trained
evaluation already counts a threat when "standing still", so the probe
would miss it).

Training data and licence: 6.4 million quiet positions from the first 12
million lines of `lichess_db_eval.jsonl.zst`, which Lichess releases under
CC0 ("use them for research, commercial purpose, publication, anything you
like"). The scores were computed by Stockfish in Lichess users' browsers;
they are facts about positions, not Stockfish's code or network, and CC0
waives any rights Lichess holds in the collection. No GPL code or weights
are in the repo or the apps, so D3 and D20 hold. Recipe:
`tools/nnue/README.md`.

Move judging now has its own budget (`mentor.js` `analysisNodes` 200,000,
depth 24, best 4 exact, 1.5 s cap on slow devices) for the player's move,
named chances and game review; the opponent's own move choice keeps
`searchNodes`/`searchDepth`.

Results (`docs/BENCHMARK.md`, 200 games): blunder recall 44% → 62%,
precision 66% → 71%; any-error recall 42% → 67%; inaccuracy precision
22% → 30%, mistake 16% → 21%; best move equals Stockfish's 41% → 54%.
For scale, Stockfish itself at depth 8 scores 42% and 32% on inaccuracy
and mistake precision against depth 14: the single-tier labels sit on fine
margins that no phone-sized search will match exactly.
The site pages that say what the AI is (D47) now also say the search
judges positions with a small network we trained on Lichess's public
evaluations. The adaptive opponent's human-prior temperature `tempA` went
600 → 450 so synthetic players' loss, now measured by a sharper judge,
tracks the target curve again (docs/SIMULATIONS.md).
_Revisit_ if a larger network or more data (the database has 400 million
positions) moves the benchmark further at an acceptable phone speed, or if
Lichess changes the database licence.

**D50. Count only chances that matter; a real pick of 3 patterns; steadier
strength (amends D31, D5's update rule).** A coach audit of Yadnyesh's
first 13 real games (2026-12-10, graded by Stockfish depth 14 offline;
https://claude.ai/artifact/LU6kYQ4kQtqHLwGmXCvRz4) found the teaching loop
was not working as designed:
- 74 of 113 logged chances came when the game was already decided, and 21
  of the rest were plain recaptures; all 14 "missed mates" were slower wins
  in won positions. Now `turn.js` counts a chance only when the usual moves
  do not already win by `chanceWinning` (500 cp) and the best move does not
  leave the player more than `chanceLost` (300 cp) down, and never when the
  best move takes back on the square the opponent just captured on. The
  bait check applies the same rule. `records.apply` judges old records the
  same way (from `best`, the chance's `gain`, and a replay of the moves), so
  existing profiles are corrected on their next rebuild.
- With 8 live patterns and a shortlist of 10, every game's list was all 8
  in random order; and new patterns started at the player's strength, so a
  1500 player looked ~95% sure to find everything and no pattern stood out.
  Now the shortlist is 3, a new pattern starts halfway between the player's
  strength and its difficulty, and its first 5 sightings move it twice as
  fast (K 80, then 40).
- The strength estimate jumped 800 → 1985 after one easy game and swung
  ±600 between games, so he met 1976 and 1896 opponents and lost quickly.
  Now one game moves the estimate at most 150, early moves weigh 0.05 (was
  0.15), and moves where the game is already ±400 (was 700) are skipped.
  Simulation over 48 games (`docs/SIMULATIONS.md`) lands as close or closer
  to the true strength than before.
Replaying his 13 records with the new rules: opponents 800 → 941 → 1009 →
1206 → … → 1254 instead of 800 → 1976 → 1227 → 1896 → … → 1269, and
pattern find rates of 28–78% instead of 92–100%.
_Revisit_ when baiting is strengthened (honest counting shows real
shortlist chances at ~1 a game, below the 2–3 Yadnyesh asked for), or when
real records show the 150 cap slows a strong new player too much.

**D51. Import your games from other sites, and learn from them.**
Yadnyesh, 2026-12-10: "import your games from other formats and learn from
them in addition to existing games." Lichess (`/api/games/user`, PGN) and
Chess.com (Published-Data API, monthly archives) by username, and any PGN
pasted or chosen as a file. The browser asks the site directly with the
username the player typed; nothing goes through our Worker, and the CSP
gains `connect-src` for exactly `lichess.org` and `api.chess.com`.
- *Judged on the device, like a game here.* Each of the player's moves goes
  through the same search, chance detectors and principles as in play
  (`web/import.js`, in its own worker `import-worker.js` so play is not
  slowed; one move per frame on the main thread when opened from disk). The
  budget is lower (80,000 nodes untimed, vs 200,000 in play) so 30 games
  take minutes, not an hour. Alternative: trust the sites' own
  annotations. Rejected: most games have none, and the coaching must speak
  in one voice (D48).
- *Records, not a side store.* An imported game becomes a v1 record (D28)
  with an `external` object (site, game id, names, ratings, time control)
  and its real end time, so the fold puts it in the player's history where
  it happened, sync carries it with no server change, and a stable id
  (`xli-<lichess id>`, `xcc-<chess.com id>`, else a hash of the moves,
  names and date) makes the same game one record however often or wherever
  it is imported.
- *Weighted, and kept out of the flow dial.* Moves and chances count, under the same per-game cap and chance filter as a game here (D50), at
  `learner.DEFAULTS.externalWeight` 0.5 of a game here (clocked play is
  sloppier than our untimed games; `node tests/sim.js import`, in
  docs/SIMULATIONS.md). Results, the edge, the losing streak and "last
  focus" are untouched: they are about games against our opponent. Bullet
  (under 180 s estimated, Lichess's line), variants and games under 16
  plies are skipped. Newest 30 per site; newest 200 from a file.
- *Who is "you"* in a PGN: the username typed for a site, the account
  name, or the name present in every game; otherwise the player picks from
  the names found.
- Imported games do not use up the free first game (D44): the gate counts
  games played here.
_Revisit_ if players import thousands of games (then judge a sample, or at
a smaller budget), if Chess.com's CORS proves unreliable from browsers
(then a thin proxy in the Worker), or once real records show how blitz
accuracy maps to our untimed accuracy (then weight by time control, not
one number).

**D52. Show the plan: name the game's patterns while it is played, and
recap where each came up.** Yadnyesh, 2026-12-10, after a competitor
review (https://claude.ai/artifact/LWRsj28vpqBLpfrdHfaX6F): about 20 apps
already sell a human-like bot, a live coach, game review and a weakness
report; none has an opponent that steers whole games into the player's
weak patterns. That is our one real difference, and it was invisible: a
game against Guava felt like a game against any human-like bot. So:
- *Before and during the game,* one muted line under the board:
  "This game, Guava steers toward a fork, a pin or a skewer. Watch for
  them." (`report.js planLine`). "Steers toward", not "will test": the
  opponent prefers such moves but cannot promise one, and above the
  beginner band never gives material away to make one (D31, CLAUDE.md).
- *After the game,* the end card lists each shortlist pattern: did not
  come up / came up on move N / Guava set it up on move N (the opponent's
  move just before was a bait pick, D26), and found or missed
  (`report.js recap`). A line with a chance opens the review at that move.
Naming the patterns primes the player to look for them, so find rates
from now on are "with a heads-up". That is how a coach works ("today we
work on forks") and it is still the player's own eyes on a real game, so
we accept it; records from here on are comparable with each other, and
the learner's ratings adjust within a few games.
_Alternatives:_ keep it hidden (the review found that hides our edge);
announce it only after the game (players can't tell steering happened
until they read it); a per-move hint (a puzzle in disguise, against
PLAN's "no hints"). _Revisit_ if real records show find rates jump and
then fall away when the line is gone, or players ask to hide it.

**D53. Lead the site with the steering, not with "AI chess coach".**
Yadnyesh, 2026-12-10, after the competitor review
(https://claude.ai/artifact/LWRsj28vpqBLpfrdHfaX6F): "free AI chess coach"
is the phrase every competitor uses, and human-like bots, game review and
weakness reports are table stakes. The one thing nobody else does is an
opponent that steers real games toward the player's weak patterns, so:
- The homepage title, description and link card now say "a chess bot that
  plays into your weak spots"; FACTS.oneLine, the JSON-LD description,
  keywords and feature list lead with the steering, the recap (D52) and
  "no puzzles, no subscription". Game review, the human-like bot and the
  report card stay, listed after.
- Two pages for less crowded searches: `chess-bot-that-plays-your-weaknesses`
  (how the steering works, with honest limits) and
  `learn-chess-without-puzzles` (for people who quit puzzle apps). The first
  leads the site nav.
- Price: the review suggested "pay once". The web is free with no
  subscription, and the apps (paid once) are not out, so the pages say
  "free, no subscription" against "often a monthly subscription"; pay once
  goes on the pages when the apps ship.
- Claims made true on the way: "two or three chances a game" became "up to
  three, when a natural move allows it" (D50 measured about one); "can't
  import games yet" answers now describe import (D51).
Competitors are not named on our pages (their features and prices change
and we can't keep them current). _Revisit_ with Search Console data after a
month: if the new pages get no impressions, try other phrasings; when
stronger baiting lands, update the chance wording; when the apps ship, add
pay once.
**D54. Stronger baiting: a wider, deeper check and a bigger pull (amends
D26).** After D50 counted chances honestly, bait added little: about one
shortlist chance a game with bait on or off. The bait check now looks at
the 24 most natural moves (was 6) with a 30,000-node, depth-3 search of the
player's reply (was 6,000 nodes, depth 2, which misjudged most chances in
the audit), and a bait move gets +3 log-probability (was 1.2, so ~20× as
likely as an equally natural move, was ~3×). Checks stop after 500 ms so a
slow phone keeps its pace; desktop Node finishes them in ~370 ms.
Over 24 games (`node tests/sim.js bait 24 --bait-on`), shortlist chances
rose 36 → 59 at 1200 and 52 → 74 at 800 (about 2.5–3 a game), and bait
moves 11 → 27 and 13 → 27. Distinct shortlist patterns met rose only
0.83 → 1.21 and 0.88 → 1.25: one-move baits mostly re-offer the same
pattern. The gift bound and baitMax (350 cp) are unchanged; a bait now
costs the opponent a median ~1.8–2 points (was ~1), never past the bound.
Yadnyesh asked for all the competitor-review recommendations, which
include real steering (2026-12-10).
_Revisit_ to reach 2–3 distinct patterns a game: that needs baits planned
two moves ahead, or rotating the target pattern once one has come up.
**D55. Level history from the records; an owner-only admin page.**
Yadnyesh asked for an admin view (players, games per player, projected
Elo) and a graph of Elo against games played (2026-12-10). Neither
existed: the card recomputed one estimate from the last 30 games.
- History is derived, not stored: `report.js history()` replays the same
  estimate after each finished game (trailing window of 30, same curve and
  range as the card; its last point equals the card). So every past game
  is graphed with no migration, and every device agrees (D28). Alternative,
  a table of stored estimates, would have started empty and could drift
  from the card when the curve is retuned.
- New records also carry `elo` (the level after that game), so the server
  can show a player's level without running chess code (CLAUDE.md: no
  chess on servers) and with no schema change. It is a number the records
  already imply; nothing new about the player leaves the device. For games
  from before this, the admin page works the level out from the records in
  the browser. (A current-level column on `accounts`, sent with sync, was
  dropped: it needed a production migration for no extra information.)
- Admin: `GET /api/admin` and `/api/admin/player`, allowed only for account
  ids in the `ADMINS` var (the owner's account). Ids, not usernames: a
  username can be given up and taken by someone else. The page is static
  (`admin.html`, noindex, not in the sitemap) and uses the session already
  signed in on that browser; the data is behind the API check.
- The graph is SVG built in report.js (no DOM, tested in Node) and styled
  by theme tokens through classes, so it follows Light/Dark/Auto with no
  redraw; a reading line follows pointer, touch and arrow keys.
_Revisit_ when there are enough players that the admin query (subqueries
per account over record JSON) gets slow: then add counts to `accounts` on
sync. When the Maia-match rating method lands (D36), graph both.

**D56. Measure the steering against a plain bot before claiming it helps.**
The competitor review's third recommendation was to prove the steering
with a number; no competitor publishes a learning result. `tests/gain.js`
plays a synthetic student with its own weak patterns against the same
opponent with bait on and off (same seeds, same adaptive strength). The
headline measure, chances a game on the student's weakest patterns, needs
no learning model; the "find-chance gain" assumes each chance met teaches
30 Elo (a guess, shown as such wherever it is quoted). We publish on the
site only the steered-vs-plain ratio on practice, with the method linked,
and only once it is clearly above noise across strengths. _Alternatives:_
a learning curve from real players (needs months of records and a control
group we don't have); quoting the modelled gain alone (it just restates
the assumption). _Revisit_ when real records allow a before/after on
patterns players were steered toward vs not.
Result after D54 (docs/SIMULATIONS.md): weakest-pattern chances 1.6–2.1×
plain at 800/1200/1600, all 12 paired students positive, scores
unchanged. Published on `chess-bot-that-plays-your-weaknesses` as "about
1.6 to 2 times as often", labelled as simulation, with the method linked.

**D57. Tips: a plain link to a Stripe Payment Link.**
Yadnyesh asked for a "buy me a coffee" button paying into the Strawberry
Guava Labs business bank account (2026-12-11).
- Stripe Payment Link with "customers choose what to pay", made by him in
  the Stripe dashboard, paying out to the LLC's bank account. The game
  holds only the `https://buy.stripe.com/...` URL (`web/tip.js` `URL`). No
  Stripe script, no widget, no backend, no webhook: nothing leaves the
  device until a player taps the link, and then the player is on Stripe's
  own page, which fits "no ads, no tracking, no analytics". Fees are
  Stripe's card fees only. _Alternatives:_ Buy Me a Coffee (adds its own
  5% and its branding, and its embed is a third-party script); Ko-fi (no
  fee on one-off tips but pays out through PayPal or Stripe and puts its
  brand between us and the player). A Stripe link also keeps one payments
  account for later paid features.
- Quiet by design: a "Buy us a coffee" item in the menu, a sentence on
  the About page, and one muted line on the end card on the 3rd finished
  game and every 5th after (`tip.js` `CFG`, guesses), gone from the end
  card for good once tapped. Never during a game, never a pop-up.
- While `URL` is empty every spot is hidden (tests/tip.test.js checks the
  shipped value is empty or a Stripe link), so the site never shows a link
  that goes nowhere.
- Hidden inside the iOS and Android shells: App Store guideline 3.1.1 and
  Google Play payments policy require in-app purchase for tips to the
  developer. In-app tips, if wanted, are a separate StoreKit item.
_Revisit_ if tips need a thank-you screen or receipts by email (Stripe
Payment Link settings, still no code), or if the apps should take tips.

**D58. Key moments: say when a move matters, then congratulate or offer a
reveal (amends D52's "no per-move hint").** Yadnyesh, 2026-12-16: when the
opponent sets up a pattern, tell the player the next move is critical for
their progress; after it, congratulate a find, or replace the alert with a
button that reveals the idea; and be careful, because a move that misses
the pattern can still be a good move. The stage-0 Lichess study (D59)
found that meeting a pattern with no feedback barely teaches (+1.5 points
of find rate), so feedback right after the chance is the lever to test.
- *When:* turn.js checks the opponent's chosen move with the same quick
  bait check (30k nodes, real-chance rule, shortlist only). The check is
  cached, so a bait pick costs nothing extra; a natural move that happens
  to set a chance up costs one more small search. Only while the game
  still wants shortlist chances (D31) and at most 4 alerts a game (guess).
- *Before the move:* "Key moment. Your next move matters for your
  progress. Take your time." in place of the plan line. No pattern name,
  no square, no arrow: the player still has to see it, so it is a cue to
  look, not the answer. The opponent still sees nothing the player can't.
- *After:* the deeper per-move analysis decides. Found: "You found it: a
  fork. Well spotted!" Missed: the move is graded first on the review's
  own scale (keys.js uses analysis.js's win-chance curve and thresholds),
  so a good move is called good: "Good move. There was an even stronger
  idea here, though." then Reveal. Reveal opens the review of the game so
  far at that move (green arrow for the idea, orange for the move
  played); positions after it are left out so it shows nothing about the
  board now. The review's missed-chance text also says "a good move too,
  just not the strongest" when it was. If the deep check finds no chance
  after all, it says only how the move was ("Good move.", or "There was a
  better move here." with Reveal), never "you missed it".
- *Measure:* each record's key move keeps { concept, kind, revealed,
  retry } (retry = played again after a take-back, left out of the
  stats). `keys.js stats` buckets the next chance of the same pattern
  (alerted or not) by what happened at the key moment: found, missed and
  revealed, missed and left alone. The admin page shows it per player and
  over all players. No schema change: it rides in the record JSON.
- Finds at key moments are "with a cue" and the learner counts them like
  any find (as D52 accepted for the plan line), so per-pattern ratings may
  rise faster; the stats keep alerted chances apart so this can be judged.
_Alternatives:_ name the pattern in the alert (a puzzle in disguise, and
the coordinator asked not to give the answer away); show the idea
automatically after a miss (no choice; the user asked for a button);
alert only on bait picks (a natural move that sets a chance up matters
just as much). _Revisit_ when stats show reveals do not beat misses left
alone after ~50 revealed chances, or players say the alerts feel like
being nagged (then fewer alerts, or a setting).

**D59. The coaching model is learned parts under a planner, not one net
trained on Elo gain.** Yadnyesh, 2026-12-10, proposed a neural net that takes
a player's history, level, weaknesses and coaching direction and chooses
moves to raise their rating, validated by a simulated ~400 student that
learns through Guava. Rating gain is too slow and noisy to train move
choices (about 2 to 3.5 points per serious game, Gaschler et al. 2014; one
result tells little), and a policy optimised against a simulated student
learns the simulator. So: a player model (Maia-2 with a personal embedding,
after Maia4All), a chance model (probability this player finds this chance;
30 to 70% is their edge) and a focus chooser feed the existing mentor as a
planner; guardrails stay hard. The simulated student is Maia-2 plus explicit
per-pattern learning rules calibrated on Lichess players, used to compare
coaches, never to promise real gains. Staged plan, compute and sources:
https://claude.ai/artifact/1sEdAxUwpsA9mgmxvTn94S. Stage 0 (does meeting a
pattern in real Lichess games predict finding it later?) runs on his Mac
for about a day and gates the rest. No Maia retraining from scratch (2 A100s
for 13 days buys nothing Maia-2, MIT, lacks). _Alternatives:_ end-to-end
reinforcement learning on Elo gain (rejected above); a neural student that
learns by gradient descent (not human-like; a curiosity at most).
_Revisit_ if stage 0 shows exposure does not predict finding, or once real
players' records are numerous enough to learn the coach's choices directly.

_Stage 0 result, 2026-12-15:_ in 300 Lichess rapid players who started under
1200 (348k Stockfish-confirmed chances), the found rate rose only 1.5 points
(95% range 0.8 to 2.1) from the first to the second half of each player's
chances, about equally for every pattern: general improvement, not learning
from meeting a pattern. Exposure alone is not the lever. The plan keeps the
learned parts but makes feedback after a miss plus a quick return of the
same pattern the bet; the +1.5 points is the baseline real Guava players
must beat (stage 4 moves up). Details in tools/study/README.md and the
design doc.

**D60. A better bait engine: reachable patterns, and baits at the player's
edge (stage 1 of D59).** Yadnyesh, 2026-12-15: "Keep building on better bait
engine in parallel" with the key-moments feedback (D58). D54 left two gaps:
about 1.2 distinct shortlist patterns a game against the 2-3 he asked for,
and a bait window (0.8-3.5 points) that ignores whether this player would
find the chance at all.
- *Reachable shortlist.* In sim, games whose list held back rank, skewer
  and discovered attack met no pattern: they arise a few times in a hundred
  games, and no one-move bait can make them. The shortlist weight
  chance·(1 − chance) is now also × (1 − exp(−rate · 3)), with rate = how
  often each pattern comes up a game in the stage-0 study (`learner.js`
  DEFAULTS.patternRate). A weak rare pattern still gets picked, just less
  often. Over 96 sim games a strength (`tests/sim.js bait 96 --bait-on`, run
  on Yadnyesh's Mac mini), distinct shortlist patterns met a game rose
  1.16 → 1.65 at 800, 1.14 → 1.46 at 1200 and 1.10 → 1.40 at 1600; games
  meeting none fell 28 → 5, 22 → 11 and 27 → 16; shortlist chances rose
  from 1.6–2.3 to 2.4–4 a game; scores stayed 0.55–0.57 and the median
  bait cost did not rise (101–220 cp).
- *Chance model* (`web/chance.js`): logistic regression on 26 features of
  the position and its best move (pattern, rating, size, only-move gap,
  quiet or forcing, piece, distance, backward, material) learned from the
  stage-0 chances, labelled by Stockfish. On 60 held-out players its log
  loss is 0.540, against 0.563 for pattern and rating alone and 0.592 for
  the overall rate, calibrated within 2–4 points. Only 35% of real chances
  are predicted 30–70%: most are easy (72% found).
- *Edge-weighted bait: built, measured, switched off.* Scaling a bait's
  pull by how close the predicted find chance is to 30–70% (floor 0.35 at
  0 or 1) met fewer distinct patterns than reach alone (1.48 / 1.47 / 1.20)
  and left find rates where they were (37% / 49% / 75% vs 32% / 50% / 72%):
  most chances predict above 70%, so it mostly weakened the bait. Shipped
  with `baitEdgeFloor` 1 (no scaling). The model still runs on each bait
  check (`turn.js` puts the predicted find chance `p` on the chance), so a
  later change can record it with key moments (D58) and test the model on
  real players before it steers anything.
_Alternatives:_ two-move bait planning (three plies of search per
candidate, too slow for a phone at our 500 ms budget); rotating targets
(already done: met patterns leave the wanted list). _Revisit_ when real
records show find rates on edge-weighted baits (D58's key-moment stats), or
if the model's calibration drifts for players above 1500 (the study was
under 1200 at the start).

**D61. Five patterns on a game's shortlist, not three (2026-12-16).**
Yadnyesh asked for more than 1.4–1.65 distinct patterns a game (the aim is
2–3). Four options were simulated on his Mac mini, 96 games per strength
(`SIM_OPTS` in `tests/sim.js bait`): a shortlist of 4 or 5, a stronger bait
pull (`wBait` 4.5) and a longer bait search (3 s and 60 candidates, a
stand-in for baiting during the player's thinking time). Distinct patterns a
game at 800 / 1200 / 1600: shortlist 3 1.55 / 1.40 / 1.22; 4 1.91 / 1.75 /
1.63; **5 2.23 / 2.08 / 1.98**; wBait 4.5 1.57 / 1.55 / 1.45; long search
1.68 / 1.67 / 1.39. Scores stayed 0.53–0.58 and the median bait cost with
5 is the same or lower except at 800 (+22 cp). We chose 5. The bait mostly
lacks targets, not time: with more patterns wanted, more natural moves set
one up. `chancesPerGame` still stops baiting after 3 patterns are met, so
"up to three a game" on the site stays true.
_Cost:_ each pattern gets about the same practice per game as before
(shortlist chances rose with the list), but a pattern now shares the list
with four others, so the plan line is longer.
_Alternatives:_ thinking-time baiting (the 3 s ceiling gained only
0.1–0.3, so it isn't worth the work now); a stronger pull (softer play for
little gain).
_Revisit_ when more than ~10 patterns are live (5 of 8 is most of the
catalogue; with more, recheck focus), or if real records show find rates
dropping.

**D62. A louder key moment: a filled banner, a ring on the board, and a
soft chime (amends D58).** Yadnyesh, 2026-12-16, after D61: make the
key-moment alert more visible and add an audible cue. The D58 alert sat in
the muted plan line and was easy to miss.
- *Seen:* the line becomes a filled accent banner with a ✦ and pulses
  twice (no pulse with reduced motion); the board gets an accent ring
  (and glow where `color-mix` works); the status reads "Your move · key
  moment". All theme tokens, so Light, Dark and Auto follow. The ring goes
  as soon as the move is made.
- *Heard:* a soft rising two-note sine chime (E5, B5) when the alert
  appears, a brighter three-note rise (G5, B5, E6) when the player finds
  it. Made with Web Audio in game.js: no sound files, nothing leaves the
  device. Quiet (peak gain 0.14), short (under 1.2 s). Browsers play sound
  only after a tap or key press; the game unlocks audio on the first one,
  which always comes before a key moment. In the iOS app the ring/silent
  switch mutes it, as people expect; the app also gives a haptic (D58).
- *Control:* Menu → Sound On/Off, on by default (he asked for a cue);
  the choice is kept on the device (`guavachess.sound`), and turning it on
  plays the chime once so the player knows what it sounds like. Only these
  two chimes exist, so "Sound" covers everything there is.
_Alternatives:_ a sound file (needs an asset and licence, gains nothing
over two sine notes); off by default (he asked for a cue, and an
opt-in cue is one few would find); a full-screen flash (too loud for a
calm game). _Revisit_ if players turn sound off often (logs can't tell;
ask), or if move sounds are wanted too (then Sound gets levels).

**D63. A pin that was already there is not a chance; review "Highlights"
are not coaching "Key moments" (2026-12-16).** Yadnyesh, from a review
screenshot: "Missed: a pin" at 30…Ra2, where Black's rook already pinned
the e2 bishop and Ra2 only slid along the same rank; and the review's
"Key moments" tab was easy to confuse with the coaching key moments (D58).
- *Pins and skewers:* `concepts.js` no longer names a pin or skewer when
  the same front and back pieces were already lined up against one of the
  mover's sliders before the move. Old records are corrected on read:
  `concepts.stillHolds` re-checks recorded pin and skewer chances, so the
  review drops them and `records.apply` leaves them out of the profile on
  the next rebuild (the ratings fix themselves; nothing is rewritten).
- *Names:* the review tab is now "Highlights" (chances, slips, costly
  moves, principles: the game's notable moves, found after it). "Key
  moment" means only the coaching cue during play; when a highlight was
  also a key moment the review marks it "✦ Key moment: …", the same ✦ as
  the alert. Site pages say "highlights" for the review.
_Alternatives:_ keep "Key moments" for the review and rename the coaching
cue (he asked for the cue by that name, and it is the newer, rarer
thing); rewrite old records (records are immutable, D28). _Revisit_ if
other detectors show the same "already there" mistake (discovered
attacks are the next candidate).
- *Discovered attacks, follow-up (2026-12-16):* "it's not clear how this
  uncovers an attack on the knight" (16…d3). The detection was right
  (the pawn leaving d4 opened the c5 bishop onto the undefended g1
  knight) but the words named no squares. The detector now says "moving
  the pawn off d4 opened the bishop on c5 onto the knight on g1" and
  returns the opened line, which the review draws as a red arrow. Old
  records get the new words and arrow on read when the detector still
  agrees.

**D64. Your games, and "what if" lines in game review (2026-12-16).**
Yadnyesh asked for a way to go through all past games, and in review a
"what if": play a different move and see how it would have gone, with the
opponent's reply only shown, never played; the player makes it, or any
other move.
- *Your games:* a full page (menu → Your games, and "All your games" under
  Your progress, which now lists only the last 5). Every game, newest
  first: result and how it ended, opponent, date, length, colour, site for
  imports, chances found; All / Played here / Imported when there are
  imports; 40 at a time. Games left unfinished are listed when the player
  made a move in them. A tap opens the review; Done comes back to the same
  place in the list. `report.games()` builds the list (no DOM, tested).
  Before, past games were reachable only from the 15 under Your progress.
- *What if:* there is no button to enter it. Moving a piece on the review
  board starts a line from the position in view (a one-time tip under the
  move strip says so, until first used). The player moves for both sides.
  When it is the other side's turn the engine's best reply is a green
  arrow with "Guava's best reply is …; play it for Guava, or any other
  move"; on the player's own turn nothing is suggested. Each move in the
  line is rated like a game move (badge and colour), the eval bar follows,
  the strip shows the line (dashed chips), the step buttons and arrow keys
  move along it, a new move mid-line replaces what came after, and "Back to
  game" (or Esc) returns to where the line left the game. Playing the
  game's own move just steps on through the game. Lines are not saved.
  Not in the review a key moment's Reveal opens during a game (D58): there
  a line would let the engine judge moves from the position being played.
- *Engine:* the line uses the in-play analysis budget (`analysisMs`,
  1.5 s cap) rather than review's 4 s, since the player is waiting; the
  game's own rating pass pauses while a line is open. No new tunables.
- *Reply = engine's best, not Maia's likely move:* "how would it have
  worked out" is best answered against the strongest reply (what a move
  really allows), and it matches the eval bar beside it. Guava's real
  replies were humanlike and steered, which cannot be replayed faithfully.
_Alternatives:_ a "What if" button and mode (one more control on a full
row at 360 px; moving a piece is what people try anyway, as on Lichess's
analysis board); auto-playing the reply (he asked for it not to be);
Maia's most likely reply (a second arrow would crowd the board; revisit if
players ask "what would Guava have played"); saving lines in records
(records are immutable, D28, and lines are exploration). _Revisit_ if
players want saved lines or a human-reply arrow, or if long games make the
list slow (then paginate the records read, not only the rows).

**D65. A lighter end card: buttons always in view, only what came up
(2026-12-17).** On an iPhone the end card listed all five planned patterns
as full sentences ("Checkmate: did not come up this game.") and pushed Play
again below the fold inside the board-sized box. Now:
- *Only patterns that came up*, one short row each: a coloured dot, the
  name ("Fork") and "Found, move 14" / "Missed, move 16" / "Found 1 of 2,
  moves 13, 15", with a › to show it opens the review at that move. The
  full sentence stays as the row's accessible label. Patterns that did not
  come up are left off; if none came up, one muted line says so. "Guava
  set it up" is dropped from the card (still in the sentence and review).
- *Buttons pinned* to the bottom of the card (sticky, like other cards):
  Play again and Review game side by side, Your progress and Share as two
  quiet buttons under them. Three button rows became two.
- *Room:* on screens 520 px wide or less the card covers the screen, not
  just the board, and the result picture is smaller (68 px) there and on
  short screens.
`report.recap()` gains `label` and `detail` (no DOM, tested).
`tools/qa-plan.js` checks the buttons sit inside the visible card at
360×640, 375×667, 390×844 and desktop, including the heaviest case.
_Alternatives:_ collapsing the not-come-up patterns behind "show more"
(another control for something rarely wanted); a bottom sheet (leaves the
board half dimmed for no gain); keeping sentences but scrolling (the
button would still hide). _Revisit_ if players ask what was planned but
never came up: then add one muted "Also planned: …" line.

**D66. Openings from a human opening book, then Maia-2 (2026-12-17).**
Yadnyesh (about 1500) found Guava's first four or five moves off-putting.
Before ply 10 (Maia-2 starts there, D24) the prior was a softmax over a
depth-4 search, and opening moves score within a few dozen centipawns of
each other, so the opponent picked almost at random among ~20 moves. His
real games (coach audit, D50) opened 1.Nc3 2.h3 3.b4 4.b5 5.g4 at 1976,
1.a4 2.Nc3 3.Na2 4.h3 5.Rh2 at 1647, 1...Nh6 2...b6 3...g5 4...f6 at 1227.
Now:
- *Opening book* (`web/book.js`, data `web/book-data.js`, built by
  `tools/book/`): how often people of each rating band (800–2400, steps of
  200, mixed by a Gaussian of 150 points) played each move in the first 14
  plies of 4M rated blitz/rapid/classical Lichess games (November 2026,
  database.lichess.org, CC0). While the position has ≥40 weighted games at
  the opponent's strength, the prior is that frequency and only moves
  played by ≥2% are candidates. Moves are sampled as often as people play
  them: after 1.e4 e5 a 1500 plays 2.Nf3 65%, 2.Bc4 12%, 2.Nc3 7%, 2.d4
  7%, 2.f4 6%. The
  gift bound still applies. A teaching bait among book moves pulls with
  `wBaitBook` 1 (×2.7) instead of `wBait` 3 (×20), so a 2% sideline isn't
  played a third of the time.
- *Maia-2 off the book*: once the position leaves the book (the player
  went off the main lines), Maia-2 is the prior even before ply 10
  (`maiaOffBook`).
- *Evidence* (`tools/book/eval.js`, 2,000 positions from October 2026
  games, one per game, plies 0–13): how often each prior's top move is the
  move the person played, and mean log-likelihood. In the book, before
  ply 10 (989 positions): book 52.8% / −1.54, Maia-2 30.2% / −2.23, old
  softmax 26.1% / −2.68. Off the book, before ply 10 (448): Maia-2 43.5% /
  −1.77, old softmax 25.0% / −2.68. The book covers 69% of held-out
  positions before ply 10.
- *Size*: 3,643 positions, 640 KB (300 KB gzipped), loaded with the
  worker and the main-thread fallback like `nnue-weights.js`. A 1.6 MB
  book would cover 76% instead of 69%; Maia-2 covers the rest well, so the
  smaller file wins.
_Licence:_ the data is CC0 and the counting and lookup are ours; no
opening-book file or GPL tool (Polyglot books, python-chess) is used.
_Alternatives:_ Maia-2 from ply 0 (its opening play is odd, 30% in the
book, and it prefers 1.Nf3/1.Na3 at the start, D24); a named-openings list
(lichess-org/chess-openings, CC0) without frequencies (no rating feel,
equal weight to rare lines); a bigger book (above); fixing the softmax
with more opening nudges (still not human: 26%).
_Revisit_ if players at the extremes (under 800, over 2200) find openings
odd (thin bands), if the file must shrink for the apps, or if we want the
book to follow the player's own repertoire.

**D67. A visible coach: one focus at a time, finished by evidence, not by
date (2026-12-17).** Yadnyesh, 2026-12-17: "There's something missing at a
higher level… a personal coach knows the user's strengths and weaknesses and
generates curated content." The vision doc
(https://claude.ai/artifact/AiC3SL26LFQ727T8FUoKAq) found that coaching lived
only inside the opponent's move choice (PLAN §1: no lessons, no menus), and
stage 0 (D59) showed exposure alone barely teaches. He approved making the
coach visible, but not by weeks: "let players proceed with their own pace."
So `web/coach.js` (no DOM) adds:
- *Diagnosis by cost:* each missed chance, broken principle or careless move
  (a loss of 150 cp or more with nothing named) costs the drop in winning
  chances it caused (Lichess's curve, the same as analysis.js), summed per
  game over the last 20 games (imports at half weight). Leaks rank by that
  cost times learnability (chance·(1−chance), floor 0.35, as D31), so a
  skill that costs a lot comes first even before the player is near it.
- *One focus, three stages at the player's pace:* See it (moments from
  their own games), Practise (3 finds anywhere), Prove it (3 of the last 4
  chances in games, no hints, starting 3 games after practice, for a check
  that it stuck). Proven once stays proven. Fifteen games with no step
  flags a stall and the page offers a swap. No dates anywhere.
- *State from records:* each game record carries `coach {focus, support,
  seen}`; the path is a fold over records like the profile (D28), so every
  device agrees. Only a swap and "seen" wait in localStorage until the next
  game records them.
- *The coach page is the home between games,* the toolbar's Coach button
  and the end card's "Your coach" open it; the plan line leads with the
  focus. A focus the opponent can bait leads the shortlist; a defence or
  principle focus is judged on every move like before.
- *Why-sentences:* a found key moment says why in the detector's words
  ("You found it: a fork, knight fork on f7 hitting queen and rook").
Every number is in `coach.js CFG` with its source (mostly guesses to tune
on real records). _Alternatives:_ a weekly plan (first draft; rejected by
Yadnyesh for pace); focus by find rate only (today's shortlist: ignores
what costs games); a cloud coach writing with a language model (no
server chess, offline, cost). _Revisit_ when real records show how many
games a focus takes, or if players swap most focuses (wrong ranking).

**D68. The game recap: 5-7 moments, narrated on the device (2026-12-17).**
Yadnyesh, 2026-12-17: "create short videos of the game analysis with 5-7
key moments explained", like code reviews explained in a video. The end
card's second button is now Watch recap: the review opens at the start, an
intro says the result and how many moments follow, then for each moment the
board plays forward to it (a beat per move), the moment's arrows and words
show, and the device's own voice reads them (Web Speech API) when Sound is
on; captions alone otherwise. An outro says how the focus went this game.
Pause, Next, Full review (the normal review, at the same move) and Done sit
on the bar; stepping, arrow keys or playing a what-if line end the recap.
Moments come from `coach.js recap` (review.js moments ranked: key moments
and the focus first, then the costliest, then good finds; at most 7, back in
move order). Voice text drops the "(green)/(orange)" marks the captions use.
Reduced motion jumps instead of playing moves forward. _Alternatives:_
rendering a video file on a server with a cloud voice (cost, a server doing
chess-adjacent work, privacy, offline loss); a recorded human voice (cannot
cover every game). _Revisit_ if device voices sound poor to players (then a
small set of recorded phrases, or a cloud voice as an option); saving the
recap as a video file comes in phase 3 (MediaRecorder on a canvas).

**D69. Test feedback per key moment, with a silent control (2026-12-17).**
Stage 0 (D59) showed meeting a pattern barely teaches; D58 bet on feedback
after a miss but compares groups the player chose (revealed or not). Phase
1c of the coach plan (D67) randomises instead: each new key moment gets an
arm, `keys.js CFG.arms` — silent 20% (no alert, no word after: the game
before D58), reveal 40% (D58 as it was), retry 40% (alert, honest outcome,
then Try again from the same position before any Reveal). Records keep
`key.arm`; `keys.stats` buckets the next chance of the same pattern by
found, revealed, missed, retried and silent; the admin page line shows all.
A coach focus in its Prove it stage gets arm `prove`: no alert (the proof
is finding it unprompted), a find still congratulated, excluded from the
test. Randomising per moment makes each player their own control, so an
answer needs far fewer players than a between-player split. _Alternatives:_
keep D58's self-selected buckets (confounded: players who reveal may be the
curious ones); split by player (needs many more players). _Revisit_ at about
50 misses per arm: keep the arm that lifts the next find most, drop the
silent arm.

**D70. Replays from the player's own positions, spaced by games; hint ladder; stars (2026-12-17).**
Phase 2 of the coach plan (D67). A missed chance (with a recorded best move)
of the focus, its support or the top three leaks comes back as a Replay: a
short game from the position before the miss, against Guava, ending after
`coach.js CFG.replayMoves` (4) player moves. It is due after 2, 5 and 10
more games (`replaySpacing`, counted in games, never days, because the plan
is self-paced); a pass moves it up a step, a miss puts it back to 2, three
passes retire it. A pass is the idea found on the first move without a
hint, or, when the fresh analysis finds no clear chance there, a first move
losing under 60 cp. Replays are records with `replay {from, i, concept,
pass}`: they never change the learner profile, the rating, the games list,
stage proof or the admin "played" count, but a find in one counts towards
Practise. Hints at a key moment or a Replay's first move climb three steps:
the piece, its square, then the move with an arrow; the ply keeps `hint`
(level) and a hinted find counts for Practise only (not proof, not the
learner). Stars: one per chance found without a hint, two more per Replay
passed, counted from records (no streaks, nothing that expires). Spacing
2/5/10 is a guess shaped on expanding-interval spaced practice (Landauer &
Bjork 1978; Cepeda et al. 2008) translated to games. _Alternatives:_
puzzle-style one-move drills (the project avoids drills: the Replay plays on
so the idea has to work in a game); day-based spacing (rejected by the
owner); Lichess "learn from mistakes" style review only (no spacing, no
proof). _Revisit_ when real records show replay pass rates: if most pass
at the first step, widen the gaps; if few pass at 10, add a step.

**D71. Converting won positions and basic endgames go live (2026-12-17).**
Phase 3 of the coach plan (D67) puts the next skills by cost live, watched
like the principles (D34), not baited: `principles.js ending`. Basic mates
(`mate-kq`, `mate-kr`): against a lone king, checkmate is a find; stalemate
or a move that leaves less than `winning` is a miss. `convert` (renamed
"converting a winning position"): with the best line at least `winning`
(300) and a material lead of at least `ahead` (200), a move that leaves
under `slipped` (100) and loses at least `cost` is a miss ("let a winning
position slip"); a near-best even trade of pieces is a find. A slipped win
replaces the "walked into" blunder-check miss for the same move, so it is
said once. `king-active`: in a quiet ending (no queens, each side's pieces
at most `endgame` 800) with the king on its first two ranks, when a king
move towards the centre is near best, making one is a find and missing it
at a cost is a miss. These observations also run when the best line is a
mate (where the opening and defence ones stay quiet). Careless moves were
already live (blunder-check, D34 plus coach.js chances). Replays now also
bring back a principle or ending the move broke (a won position thrown
away comes back to be won again), not only missed tactics. Thresholds are
guesses checked with `tests/sim.js principles` (convert 0.2-2.2 a game,
followed more often by stronger players). _Alternatives:_ tablebase-style
distance-to-mate checks for the mates (the search budget cannot see a
16-move rook mate; losing the win is what matters at this level); baiting
endings (the opponent cannot steer into a lone-king ending honestly).
_Revisit_ if real records show convert firing in positions players call
already won by force, or never on the endings.

**D72. Skill map, milestones and the focus-finished story (2026-12-17).**
Phase 3 of the coach plan (D67). The coach page gains: a **skill map** of
every tracked skill by family (`coach.js skillMap`: finished, focus now,
strong, costs you, met; skills not met yet are one muted line per family so
the page stays short on a phone); **milestones** (`coach.js milestones`:
games 1/10/50/100, first unhinted find, stars 10/50/100, first replay
passed, a replay learned for good, focuses finished 1/3/10, strong in 5
skills), earned once from records, never lost, never tied to a date, with
the closest unearned one shown as "Next"; and when a focus is proven, a
**focus-finished story** at the top of the coach page once (`coach.js
focusRecap`: found before, found while working on it, games, up to three
of the player's own finds to look at; "On to the next" dismisses it,
remembered per profile in the coach notes). The end card gets one short
line when the game finished a focus or earned a milestone (D65 keeps it
light). Stars and milestones replace any streak: the owner wants the plan
self-paced. _Alternatives:_ a daily streak (punishes a slow pace, which
the owner ruled out); XP levels (a second rating next to the real one
confuses); a radar chart of families (hides which skill). _Revisit_ if
players ask for a fuller history of finished focuses, or if the skill map
grows past one phone screen of met skills (then collapse by family).

**D73. Save the recap as a video, made on the device (2026-12-17).**
The owner asked for short video walkthroughs of a game's 5-7 key moments
(D68 plays them in the app). Phase 3 adds **Save video** on the recap bar:
the same recap lines (`coach.js recap`, game.js recapLines) are drawn on a
1080×1350 canvas (4:5, fits phone feeds; header, move, board from the
player's side, last move, the moment's arrows, the caption burned in,
guavachess.com) and recorded with `MediaRecorder` from
`canvas.captureStream(30)`: MP4 where the browser makes it (Safari, newer
Chrome), WebM otherwise. Timeline from `coach.js videoPlan`: a beat per
move on the way to a moment (`videoStepMs` 300, gaps over `videoWalkMax`
24 moves jump), then a hold to read the caption (`videoHoldMs` 1800 +
`videoPerChar` 55, at most `videoHoldMax` 9000; reading-pace guesses).
It records in real time while a card shows progress, then offers Save
(the share sheet on phones, a download elsewhere). The video is silent:
device voices (Web Speech) cannot be captured into a recording; captions
carry the words. Nothing is uploaded and no server renders anything.
_Alternatives:_ server-side rendering with a cloud voice (cost, a server
doing chess-adjacent work, privacy, breaks offline; rejected in the vision
doc); WebCodecs encoding faster than real time (not in every browser the
game supports; can come later); an animated GIF (large, no MP4 sharing).
_Revisit_ if players want narration in the file (then a small set of
recorded phrases mixed with Web Audio), or if real-time recording feels
slow (WebCodecs where available).

**D74. Your level in another site's terms, from your own imported games (2026-12-17).**
Phase 3 of the coach plan asked for a rating calibrated with imported site
ratings. `report.js calibrate`: imported games are grouped by site and
speed (Lichess's speed bands from the time control, base + 40 × increment;
Chess.com daily games as daily); with at least `calibGames` (5) games and
`minRatingMoves` counted moves in a group, the player's own rating there
(their side's Elo in the game headers, averaged) is set against what the
same moves rate on our scale, and that gap is added to the current
estimate: "About 1720 on Lichess blitz", with the numbers behind it in
words on Your progress. It is one player's offset from their own games,
named by site and speed and never called official. The Maia-2 match half
of the plan stays open: it needs a population of players to fit, which
phase 4's numbers will give. _Alternatives:_ one global formula from
published site comparisons (they disagree by 100-300 points and drift);
replacing our estimate with the site rating (hides how they play here).
_Revisit_ when enough players import games to fit one shared mapping per
site and speed (then use it for players who import nothing).

**D75. Product numbers and the real-player check (2026-12-17).**
Phase 4 of the coach plan (D67). `coach.js product` counts, over every
synced player's records, what says whether the coach works: the return
funnel (players with 1, 2, 5, 10, 25 games here), players who played with
a focus and who finished one (median games per focus), Replays tried and
passed, hints a game, and for every finished focus how often its pattern
was found before the focus began, while on it, and after it (unhinted).
The admin page shows them on demand (one request a player, like the key
moments line, D58), with the median level change from game 5 to now for
players with 15+ games. `coach.js path` now dates a finished focus by the
games before the next focus began (it counted that game too).
**The real-player check** (stage 4 of D49, run by the owner once players
exist): the coach is working if, over at least 20 finished focuses, the
after-find rate is at least 15 points above the before rate (stage 0 saw
about 1.5 points from exposure alone, D59), the feedback arms (D69) show a
lift for retry or reveal over silent at about 50 misses an arm, and at
least a third of players who finish one game play five. Below that, the
first lever is the focus choice (learnability weight, D67), then Replay
spacing (D70). _Alternatives:_ an analytics service (the game sends no
tracking; synced records already hold everything, D27); a server-side
nightly job (needs nothing yet at this scale; the admin page is enough).
_Revisit_ past a few hundred players, when one request a player gets slow:
then compute the numbers in the Worker with SQL.

**D76. Review says why a move gained or lost points (2026-12-18).**
Yadnyesh: the review said "cost 2 points" or "was better" with no reason;
it should name a general principle, or walk through a few moves, or show
the top few lines so other moves are ruled out. `why.js` (no DOM) does all
three for every rated slip in the review (inaccuracy, mistake, missed
chance, blunder, either side) and every Highlight that wasn't good. In the
worker it searches the other side's best 3 replies to the move and plays
the engine's best line on until the material settles (no checks, no
winning capture by static exchange; 2 to 8 plies), and the same from the
better move. It reuses the review's own rating of the move (analysis.js
`ply` now keeps its best 4 moves) and the better move the screen names, so
words, arrows and rating agree. **Reason, in order:** a missed mate; a
mate the move walks into; a tactic the reply has (fork, pin, skewer,
discovered attack, back-rank mate, a piece left unprotected, a losing
trade), plus the tactic the better move had; material the two lines trade
differently, with the principle behind it; a principle the game recorded
for the move (principles.js); else king safety (king walks while it could
castle, castling was better), development (pieces at home in the first 12
moves, same piece twice), pawn weaknesses (doubled, isolated), room to
move (8+ fewer legal moves at the end of the line). If nothing names it,
it says so plainly and gives the size: we never invent a reason. **Lines:**
"See what happens" and "See <better move>" open the line on the board as
a what-if line (D64) that starts before the move: step through it, the
end says what changed hands ("You lose a knight"). **Others:** other
replies that punish it as hard ("Not just one reply: …") and the other
moves within half a pawn of best ("Also good here: …", or "Only X kept
it"). A costly-move Highlight's text becomes the reason itself; chances,
slips and principles already name their idea, so they get the lines only.
Not in the mid-game Reveal review: lines there would be an engine assistant
on a live game (same rule as D64). Tunables in mentor.js `DEFAULTS.why`
(guesses; words only, never play). _Alternatives:_ a language model
writing the reason (needs a server and can invent reasons; against "no
chess on servers" and "be honest"); Stockfish lines (GPL, D3); a separate
explanation card (hides the board while you read the line). _Revisit_ when
players report a wrong or vague reason: add detectors (trapped piece,
overloaded defender, passed pawns) before loosening the "say so plainly"
fallback, and consider the reason in the recap captions (D68).

**D77. The iPhone and iPad app: native passkeys, optional account, logs only
after a yes (2026-12-22).** The LLC's Apple account was approved, so the
shell becomes a real app. `web/native.js` turns the app's message handlers
into what a browser gives (`navigator.credentials`, clipboard, share), and
`Bridge.swift` does them with AuthenticationServices, the pasteboard and
the share sheet; the server is unchanged, because the page takes the public
key out of Apple's attestation itself. The app and site trust each other
through `webcredentials:guavachess.com` and
`web/.well-known/apple-app-site-association` (team H9H9BSNCVB, the LLC; the
personal team R5Y793Y975 can't publish).
- **The account is optional in the app** (Yadnyesh's choice): offered once
  after the first game, then under Your account. App Review 5.1.1(v) wants
  apps to work without a login unless accounts are central. The website
  still asks after one game (D44).
- **Technical logs are off in the app until the player agrees**, asked once
  after the first game: 5.1.1(ii) wants consent even for anonymous data.
  Without a yes, logs are also left out of synced games. The website keeps
  logs on by default (D39), and turning them off there now also keeps them
  out of synced games.
- No tip link (D57), no names of other phone platforms (2.3.10), and the
  bundle leaves out the site's plain pages and the admin page (4.2).
- `privacy` and `support` pages on guavachess.com; App Store Connect needs
  both URLs.
_Alternatives:_ loading guavachess.com in the web view (a repackaged site,
4.2, and no offline play); Sign in with Apple (a second sign-in system;
not required by 4.8 as we use only our own). _Revisit_ if review calls the
app a repackaged website: add native touches (widgets, Game Center) first.

**D78. The iPhone and iPad app launches free (2026-12-22, amends D7).**
Yadnyesh's choice: early players and reviews matter more than early sales,
the website is free too, a free app needs no tax or bank forms, and a
licence expert is wanted before charging. No ads, no subscription, no tip
link. The licence rule stands (no GPL), so a price stays possible.
_Alternatives:_ $2.99 or $4.99 once. _Revisit_ once real players stay
(D75); people who already have the app keep it for free.
