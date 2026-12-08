# Guava Chess for iOS

A thin shell around `web/`, the same game as guavachess.com, like Guava
Merge. The app has no network use at all: the game is bundled.

- `GuavaChess/GuavaChessApp.swift`: SwiftUI app with one `WKWebView`. It
  serves the bundled game from `guava://app/` so `localStorage` (profiles,
  the saved game) and the web worker work as on the site. It handles the page's
  `haptic` messages (move, capture, win, end) and opens any outside link
  in Safari.
- The build phase "Bundle the web game" copies `../../web/` into the app at
  build time, so the app always ships the game as it is in the repo.
- `PrivacyInfo.xcprivacy`: no tracking, no data collected.
- The bundle id is `com.strawberryguavalabs.guavachess`, the display name is "Guava Chess",
  and it needs iOS 16 or later. It runs on iPhone (portrait) and iPad.
- The icon is a placeholder (`Assets.xcassets/AppIcon.appiconset/icon-1024.png`).

## Build and run (needs a Mac with Xcode 16 or later)

1. Open `apps/ios/GuavaChess.xcodeproj`.
2. Target GuavaChess → Signing & Capabilities → choose the Strawberry Guava
   Labs team.
3. Pick a simulator or your iPhone and press Run.

## Ship to the App Store (paid once)

1. App Store Connect → new app "Guava Chess", bundle id above, category
   Games → Board, price tier of your choice. Use the same paid model as
   Guava Merge: no in-app purchases.
2. App Privacy: "Data Not Collected".
3. Product → Archive → Distribute App → App Store Connect.
4. The privacy policy URL is a page on strawberryguavalabs.com. That page
   doesn't exist yet: add `privacy/guava-chess/` to the site, modelled on
   Guava Merge's.

## Not done yet

- Not yet built on a Mac. It was written without access to Xcode, so the
  first build may need small fixes.
- iPad landscape layout check.
- A real icon.
