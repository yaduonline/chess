// Chance model and bait reach (D60): features are computed the same in
// training and play, predict is a plain logistic, the bait's edge weight
// peaks at the player's edge, and rare patterns are seldom shortlisted.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var CH = req ? require('../web/chance.js') : root.ChessChance;
  var M = req ? require('../web/mentor.js') : root.ChessMentor;
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var C = req ? require('../web/concepts.js') : root.ChessConcepts;
  var assert = req ? require('./assert.js') : root.assert;

  var tests = {
    'features: queen takes f7 with mate reads as capture, check, queen': function () {
      var p = E.fromFEN('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 2 3');
      var s = S.scoreMoves(p, { nodes: 20000, depth: 3 });
      assert.equal(s[0].uci, 'f3f7');
      var x = CH.features(p, s, 'mate', 900, 1000, 'b8c6');
      assert.equal(x.c_mate, 1); assert.equal(x.c_fork, 0);
      assert.equal(x.capture, 1); assert.equal(x.check, 1); assert.equal(x.quiet, 0); assert.equal(x.p_queen, 1);
      assert.equal(x.rating, -1); assert.equal(x.takesLast, 0); assert.equal(x.material, 1);
    },
    'predict: logistic of the weighted features': function () {
      var m = { intercept: 0.5, coef: { rating: 1, quiet: -2 } };
      assert.ok(Math.abs(CH.predict({ rating: 0.5, quiet: 1 }, m) - 1 / (1 + Math.exp(1))) < 1e-9);
      if (!CH.model) assert.equal(CH.predict({ rating: 1 }), null);
    },
    'edge weight: 1 from 30% to 70%, floor at 0 and 1, 1 without a prediction': function () {
      var o = { baitEdgeFloor: 0.35 };
      assert.equal(M.edgeWeight(0.5, o), 1); assert.equal(M.edgeWeight(0.3, o), 1); assert.equal(M.edgeWeight(0.7, o), 1);
      assert.equal(M.edgeWeight(1, o), 0.35); assert.equal(M.edgeWeight(0, o), 0.35);
      assert.ok(M.edgeWeight(0.9, o) < 1 && M.edgeWeight(0.9, o) > 0.35);
      assert.equal(M.edgeWeight(null, o), 1);
      // Shipped off (D60): no scaling at any prediction.
      assert.equal(M.edgeWeight(0.95), 1);
    },
    'reach: back rank is a rare shortlist pick, a loose piece a common one': function () {
      var prof = L.newProfile('t'), r = M.rng(3), on = { backrank: 0, hanging: 0 }, off = { backrank: 0, hanging: 0 }, i;
      for (i = 0; i < 400; i++) L.shortlist(prof, C.CONCEPTS, r, null).forEach(function (k) { if (k in on) on[k]++; });
      for (i = 0; i < 400; i++) L.shortlist(prof, C.CONCEPTS, r, null, { reachGames: 0 }).forEach(function (k) { if (k in off) off[k]++; });
      assert.ok(on.backrank < off.backrank / 2, 'backrank ' + on.backrank + ' vs ' + off.backrank);
      assert.ok(on.backrank < on.hanging, 'backrank ' + on.backrank + ' vs hanging ' + on.hanging);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['chance.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
