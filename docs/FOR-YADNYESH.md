# For Yadnyesh

Things only you can do, batched. Each has a recommendation; newest last.

1. **Build the iOS app once on your Mac** (about 10 minutes). Open
   `apps/ios/GuavaChess.xcodeproj`, pick your team under Signing, and run it
   on your iPhone. It was written without Xcode, so if the build fails, paste
   the error into the thread and I'll fix it.
2. **App Store listing** (when you're happy with the game): create
   "Guava Chess" in App Store Connect as a paid app, with
   `com.strawberryguavalabs.guavachess`. I'd recommend the same price as
   Guava Merge.
3. **Preview builds on Cloudflare fail on branches** while production
   builds on `main` succeed. This is harmless, but to clear the red check,
   go to Workers & Pages → chess → Settings → Builds and turn off "Builds for
   non-production branches".
4. **Play a few games on your phone at guavachess.com and tell me if the
   opponent feels slow.** Since the Maia-2 update it thinks for about a
   quarter of a second on a fast computer, longer on a phone. The first
   visit downloads a 20 MB model (once). If replies take over a second,
   I'll speed it up (D24 says how).
