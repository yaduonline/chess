# Guava Chess for iOS

A thin shell around `web/`, the same game as guavachess.com. The game is
bundled and plays offline; the network is used only for accounts and sync,
importing games when asked, and technical logs if the player agrees (D77).

- `GuavaChess/GuavaChessApp.swift`: one `WKWebView`. It serves the bundled
  game from `guava://app/` so `localStorage` and the web worker work as on
  the site, plays haptics, and opens outside links in Safari.
- `GuavaChess/Bridge.swift`: passkeys, clipboard and share sheet for the
  page (`web/native.js` is the other side).
- `GuavaChess.entitlements`: `webcredentials:guavachess.com`. The matching
  file on the site is `web/.well-known/apple-app-site-association`.
- The build phase "Bundle the web game" copies `web/` into the app without
  the site's plain pages and the admin page.
- `PrivacyInfo.xcprivacy`: user ID, gameplay content and diagnostics, no
  tracking. Keep it, the App Store privacy answers and the `privacy` page
  in `tools/site/pages.js` saying the same.
- Bundle id `com.strawberryguavalabs.guavachess`, team H9H9BSNCVB
  (Strawberry Guava Labs LLC), iOS 16 or later, iPhone (portrait) and iPad.

## Build and run

Open `GuavaChess.xcodeproj` in Xcode 26 or later, pick a simulator or your
iPhone, press Run. `node tools/qa-app.js` checks the page's side of the
bridge without a Mac.

## Upload to TestFlight

`./testflight.sh` on a Mac with Xcode signed in to the LLC's Apple account.
It archives, signs and uploads; the build number is the commit count. The
app record must exist in App Store Connect first.

## App Store answers

- Category Games → Board (second: Education). Price: see D7.
- Privacy URL `https://guavachess.com/privacy`, support URL
  `https://guavachess.com/support`.
- App Privacy: User ID and Gameplay Content (linked, app functionality;
  gameplay also analytics) and Other Diagnostic Data (linked, app
  functionality). No tracking.
- Encryption: only the system's HTTPS, so exempt.
