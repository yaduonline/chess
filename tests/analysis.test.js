// Move ratings for game review (web/analysis.js, D41).
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var A = req ? require('../web/analysis.js') : root.ChessAnalysis;
  var assert = req ? require('./assert.js') : root.assert;

  function e(best, score, extra) { var o = { bu: 'x', best: best, score: score, second: null, sac: false, n: 20, over: false }; for (var k in extra || {}) o[k] = extra[k]; return o; }

  var tests = {
    'winning chances follow the Lichess curve': function () {
      assert.equal(Math.round(A.winPct(0)), 50);
      assert.ok(A.winPct(300) > 74 && A.winPct(300) < 76);
      assert.equal(A.winPct(99999), 100); assert.equal(A.winPct(-99999), 0);
    },
    'tiers by the drop in winning chances': function () {
      assert.equal(A.classify([e(0, 0)], 0), 'best');
      assert.equal(A.classify([e(0, -30)], 0), 'good');
      assert.equal(A.classify([e(0, -70)], 0), 'inaccuracy');
      assert.equal(A.classify([e(0, -150)], 0), 'mistake');
      assert.equal(A.classify([e(0, -300)], 0), 'blunder');
      assert.equal(A.classify([e(0, null)], 0), null);
    },
    'an only move is excellent; a sound sacrifice is brilliant': function () {
      assert.equal(A.classify([e(50, 50, { second: -200 })], 0), 'excellent');
      assert.equal(A.classify([e(50, 50, { second: -200, sac: true })], 0), 'brilliant');
      assert.equal(A.classify([e(900, 900, { sac: true })], 0), 'best', 'not when already winning easily');
    },
    'not taking what the opponent just handed over is a missed chance': function () {
      // The opponent dropped from 0 to -400 (its view); we then only keep +100 of the +400.
      var list = [e(0, -400), e(400, 100)];
      assert.equal(A.classify(list, 1), 'missed');
      // Throwing the game away on top is still a blunder.
      assert.equal(A.classify([e(0, -400), e(400, -400)], 1), 'blunder');
    },
    'sacrifice: a piece left where it can be taken for less': function () {
      // White knight to f7 takes a pawn, defended only by the king... king takes it.
      var pos = E.fromFEN('r1bqkbnr/pppp1ppp/2n5/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 3');
      assert.ok(A.sacrifice(pos, E.fromUCI(pos, 'e5f7')), 'Nxf7 gives the knight for a pawn');
      var pos2 = E.fromFEN(E.START_FEN);
      assert.ok(!A.sacrifice(pos2, E.fromUCI(pos2, 'g1f3')));
    },
    'ply() and evalWhite on real positions; summary counts one side': function () {
      var start = E.fromFEN(E.START_FEN), budget = { nodes: 4000, depth: 2 };
      var a = A.ply(start, 'e2e4', budget);
      assert.ok(a.bu && a.score != null && a.n === 20);
      var mate = E.fromFEN('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
      var m = A.ply(mate, null, budget);
      assert.ok(m.over && A.evalWhite(m, mate) < -90000, 'White is mated');
      var P = [start, E.play(start, 'e2e4')];
      var list = [a, A.ply(P[1], 'e7e5', budget)];
      var s = A.summary(list, P, E.WHITE);
      assert.equal(s.moves, 1);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['analysis.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
