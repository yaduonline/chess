# For Yadnyesh

Things only you can do, batched. Each has a recommendation; newest last.

1. **Make the app record in App Store Connect** (3 minutes, once the
   signed build has registered the app ID).
   https://appstoreconnect.apple.com/apps → + → New App: iOS, "Guava
   Chess", English (U.S.), `com.strawberryguavalabs.guavachess`, SKU
   `guavachess-ios`, Full Access.
2. **App Store business forms** at https://appstoreconnect.apple.com/business:
   EU trader status is needed before review. The Paid Apps agreement, tax
   and bank wait until the app has a price (D78). Not needed for
   TestFlight. The listing itself is written in
   `docs/APPSTORE.md`.
3. **Preview builds on Cloudflare fail on branches** while production
   builds on `main` succeed. This is harmless, but to clear the red check,
   go to Workers & Pages → chess → Settings → Builds and turn off "Builds for
   non-production branches".
4. **Play a few games on your phone at guavachess.com and tell me if the
   opponent feels slow.** Since the Maia-2 update it thinks for about a
   quarter of a second on a fast computer, longer on a phone. The first
   visit downloads a 20 MB model (once). If replies take over a second,
   I'll speed it up (D24 says how).
5. **Try sign-in on guavachess.com** (Who's playing → Create account) on
   your Mac, then *Sign in* on your iPhone in Safari: your games and the
   game you're playing should be there. Passkeys sync through iCloud
   Keychain, so no password or email. The iOS app signs in
   with the same passkeys (D77).
6. **Let guavachess.com send sign-in emails** (for the optional email
   recovery you chose, D35; about 5 minutes). Cloudflare dashboard →
   Compute → Email Service → Email Sending → Onboard Domain →
   guavachess.com. It adds a few DNS records by itself. Sending to any
   address may need the Workers Paid plan ($5/month); if the page asks,
   I'd recommend it. Tell me when it's done and I'll switch the email
   option on.
7. **Tell Google and Bing about guavachess.com** (about 10 minutes, once;
   D44). Both need you to prove you own the domain, which I can't do.
   Google: https://search.google.com/search-console → Add property →
   Domain → guavachess.com; it shows a TXT record: add it in Cloudflare
   DNS, Verify, then Sitemaps → `sitemap.xml` → Submit. Bing:
   https://www.bing.com/webmasters → Import from Google Search Console
   (one click once Google is done). Bing matters beyond Bing: ChatGPT
   search and Copilot draw on its index.
   _2026-12-09: Google verified._ Still to do: in Search Console, Sitemaps
   → submit `sitemap.xml` again (it now lists the coach pages, D46), and
   URL inspection → `https://guavachess.com/ai-chess-coach` → Request
   indexing. Then the Bing import above, if not done yet.
8. **Let AI assistants in** (2 minutes). Cloudflare dashboard →
   guavachess.com → Security → Settings (AI Crawl Control) → make sure
   "Block AI bots" is off and search and agent crawlers are allowed;
   training too if you want models to learn about the game (I'd allow it:
   the pages are made to be quoted). Our `robots.txt` already says yes.
9. **Turn on "Buy us a coffee"** (about 15 minutes, once). In Stripe
   (stripe.com, sign up as Strawberry Guava Labs LLC with its EIN, and add
   the business bank account under Settings → Payouts): Product catalog →
   Add product "Coffee for Guava Chess", one-off price, pricing model
   "Customers choose what to pay" (suggested $5, minimum $1). Then Payment
   Links → New → that product; under After payment, a confirmation page
   saying thanks. Copy the link (`https://buy.stripe.com/...`) and send it
   to Claude. Until then the button stays hidden.
