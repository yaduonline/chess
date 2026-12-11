// The tip link (D57): hidden until a real Stripe link is set, never in the
// apps, and rare on the end card.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var T = req ? require('../web/tip.js') : root.GuavaTip;
  var assert = req ? require('./assert.js') : root.assert;
  var LINK = 'https://buy.stripe.com/test_abc123';

  var api = {
    'only Stripe-hosted https links count': function () {
      assert.ok(T.valid(LINK));
      assert.ok(T.valid('https://donate.stripe.com/abc'));
      assert.ok(!T.valid(''));
      assert.ok(!T.valid('http://buy.stripe.com/abc'));
      assert.ok(!T.valid('https://buy.stripe.com.evil.example/abc'));
      assert.ok(!T.valid('https://example.com/?u=buy.stripe.com/abc'));
      assert.ok(!T.valid('javascript:alert(1)'));
    },
    'the shipped link is empty or a valid Stripe link': function () {
      assert.ok(T.URL === '' || T.valid(T.URL));
    },
    'with no link nothing is shown': function () {
      assert.ok(!T.shown({ url: '' }));
      assert.ok(!T.onEndCard({ url: '', games: 3 }));
    },
    'never inside the apps': function () {
      assert.ok(T.shown({ url: LINK }));
      assert.ok(!T.shown({ url: LINK, inApp: true }));
      assert.ok(!T.onEndCard({ url: LINK, inApp: true, games: 3 }));
    },
    'end card: from game 3, every 5th game, stops once tapped': function () {
      var on = [];
      for (var n = 0; n <= 20; n++) if (T.onEndCard({ url: LINK, games: n })) on.push(n);
      assert.equal(on.join(','), '3,8,13,18');
      assert.ok(!T.onEndCard({ url: LINK, games: 8, tipped: true }));
    }
  };
  if (req) module.exports = api; else (root.TESTS = root.TESTS || {})['tip.test.js'] = api;
})(typeof window !== 'undefined' ? window : this);
