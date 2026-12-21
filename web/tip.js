// "Buy us a coffee": an optional tip link (D57). A plain link to a Stripe
// Payment Link the owner creates; no Stripe script, no widget, nothing sent
// until the player taps it. While URL is empty every tip spot stays hidden,
// so the page never shows a link that goes nowhere.
// No DOM here: game.js and tools/site/build.js ask it what to show.
(function (root) {
  'use strict';

  // Paste the Stripe Payment Link here (https://buy.stripe.com/...).
  var URL = 'https://buy.stripe.com/test_9B69AMb2uf7c6qE9dvf3a00';

  var CFG = {
    // End card shows the line only from this many finished games (guess:
    // let someone enjoy a few games before mentioning money).
    minGames: 3,
    // ...and only on every Nth finished game after that (guess: rare enough
    // not to nag, often enough to be seen).
    every: 5
  };

  // Only Stripe's own hosted pages, over https.
  function valid(url) {
    return typeof url === 'string' && /^https:\/\/(buy|donate)\.stripe\.com\/[A-Za-z0-9_\-\/]+$/.test(url);
  }

  // Menu and About page: whenever there is a link, but never inside the
  // iOS / Android app (App Store 3.1.1 / Play payments: tips there must go
  // through in-app purchase, so the shells show none).
  function shown(o) {
    o = o || {};
    var url = o.url === undefined ? URL : o.url;
    return valid(url) && !o.inApp;
  }

  // End-of-game card: rarely, and never again once they have tapped it.
  function onEndCard(o) {
    if (!shown(o) || o.tipped) return false;
    var n = o.games | 0;
    return n >= CFG.minGames && (n - CFG.minGames) % CFG.every === 0;
  }

  var api = { URL: URL, CFG: CFG, valid: valid, shown: shown, onEndCard: onEndCard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaTip = api;
})(typeof self !== 'undefined' ? self : this);
