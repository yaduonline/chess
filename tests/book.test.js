// Opening book (D66): what people at a rating play in the first plies, and
// the opponent playing only those moves while the position is in the book.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var M = req ? require('../web/mentor.js') : root.ChessMentor;
  var B = req ? require('../web/book.js') : root.ChessBook;
  var T = req ? require('../web/turn.js') : root.GuavaTurn;
  var assert = req ? require('./assert.js') : root.assert;

  var FAST = { searchNodes: 20000, searchDepth: 3 };
  function share(list, uci) { var x = list.filter(function (m) { return m.uci === uci; })[0]; return x ? x.p : 0; }
  function after(ucis) { var p = E.newGame(); ucis.forEach(function (u) { p = E.play(p, u); }); return p; }
  var ODD = ['a2a3', 'a2a4', 'b2b4', 'g2g4', 'h2h3', 'h2h4', 'b1a3', 'g1h3', 'f2f3'];

  var tests = {
    'bands map ratings to the nearest centre': function () {
      assert.equal(B.BANDS[B.bandOf(400)], 800);
      assert.equal(B.BANDS[B.bandOf(1500)], 1600);
      assert.equal(B.BANDS[B.bandOf(1450)], 1400);
      assert.equal(B.BANDS[B.bandOf(3000)], 2400);
    },

    'the hash is stable and tells positions apart': function () {
      assert.equal(B.keyOf(E.newGame()), B.keyOf(E.newGame()));
      assert.ok(B.keyOf(after(['e2e4'])) !== B.keyOf(after(['d2d4'])));
      // transpositions share a key
      assert.equal(B.keyOf(after(['g1f3', 'g8f6', 'd2d4'])), B.keyOf(after(['d2d4', 'g8f6', 'g1f3'])));
    },

    'the start position: 1.e4 and 1.d4 lead, no odd first moves': function () {
      [800, 1200, 1500, 1800, 2200].forEach(function (r) {
        var b = B.lookup(E.newGame(), r);
        assert.ok(b && b.length >= 3, 'book at ' + r);
        var sum = b.reduce(function (s, m) { return s + m.p; }, 0);
        assert.ok(Math.abs(sum - 1) < 1e-9, 'sums to 1');
        assert.ok(share(b, 'e2e4') + share(b, 'd2d4') > 0.6, r + ': e4+d4 ' + (share(b, 'e2e4') + share(b, 'd2d4')));
        ODD.forEach(function (u) { assert.ok(share(b, u) < 0.03, r + ' plays ' + u + ' ' + share(b, u)); });
      });
    },

    'strength changes the mix: stronger players play 1.d4 more often': function () {
      var lo = B.lookup(E.newGame(), 800), hi = B.lookup(E.newGame(), 2200);
      assert.ok(share(hi, 'd2d4') > share(lo, 'd2d4'), share(hi, 'd2d4') + ' vs ' + share(lo, 'd2d4'));
    },

    'main replies to 1.e4 are there, and every book move is legal': function () {
      var pos = after(['e2e4']), b = B.lookup(pos, 1500);
      ['e7e5', 'c7c5', 'e7e6'].forEach(function (u) { assert.ok(share(b, u) > 0.05, u); });
      b.forEach(function (m) { assert.ok(E.fromUCI(pos, m.uci), 'legal ' + m.uci); });
    },

    'a position nobody reaches is not in the book': function () {
      assert.equal(B.lookup(after(['a2a3', 'h7h6', 'h2h4', 'a7a5', 'a1a2', 'h8h7']), 1500), null);
      assert.equal(B.lookup(E.newGame(), 1500, null, { pos: {} }), null);
    },

    'in the book the opponent plays only book moves, bait or not': function () {
      var pos = after(['e2e4']), prior = {};
      B.lookup(pos, 1500).forEach(function (m) { prior[m.uci] = m.p; });
      var bait = function (m) { return E.toUCI(m) === 'g7g5' || E.toUCI(m) === 'f7f6' ? 200 : 0; };
      for (var s = 1; s <= 40; s++) {
        var r = M.chooseMove(pos, { strength: 1500, rand: M.rng(s), prior: prior, book: true, bait: bait }, FAST);
        assert.ok(prior[r.uci] > 0, 'book move, got ' + r.uci);
        assert.ok(r.book, 'marked as a book move');
      }
    },

    'Maia-2 takes over before ply 10 only once the game leaves the book': function () {
      var pos = after(['e2e4', 'e7e5']);
      assert.ok(!M.usesMaia(pos), 'in the opening, in the book');
      assert.ok(M.usesMaia(pos, null, true), 'off the book');
      assert.ok(!M.usesMaia(pos, { maiaOffBook: false }, true), 'switch off');
      assert.ok(M.usesMaia(after(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6', 'd2d3', 'd7d6'])), 'ply 10');
      assert.ok(B.ready(), 'book data loaded');
    },

    'the opponent opens like people do (turn, no Maia)': function () {
      var seen = {};
      for (var s = 1; s <= 12; s++) {
        var out = T.handle({ kind: 'opening', pos: E.newGame(), ctx: { strength: 1500, seed: s, focus: ['fork'] } });
        assert.ok(out.opp.book, 'from the book');
        assert.ok(ODD.indexOf(out.opp.uci) < 0, 'odd first move ' + out.opp.uci);
        seen[out.opp.uci] = 1;
      }
      assert.ok(Object.keys(seen).length >= 2, 'variety: ' + Object.keys(seen));
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['book.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
