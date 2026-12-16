// Concept detector tests: each pattern on a clean textbook position.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var C = req ? require('../web/concepts.js') : root.ChessConcepts;
  var assert = req ? require('./assert.js') : root.assert;

  function explainBest(fen, expectUci) {
    var pos = E.fromFEN(fen);
    var best = S.bestMove(pos, { depth: 4, nodes: 300000 });
    if (expectUci) assert.equal(best.uci, expectUci, 'search best move');
    return C.explain(pos, best.move, best.score);
  }
  function explainMove(fen, uci) {
    var pos = E.fromFEN(fen);
    return C.explain(pos, E.fromUCI(pos, uci), 0);
  }

  var tests = {
    'knight fork of king and rook': function () {
      var x = explainBest('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7');
      assert.equal(x.concept, 'fork', JSON.stringify(x));
      assert.equal(x.piece, 'knight');
    },
    'pawn fork of two pieces': function () {
      var x = explainMove('4k3/8/8/2n1b3/8/3P4/8/4K3 w - - 0 1', 'd3d4');
      assert.equal(x && x.concept, 'fork', JSON.stringify(x));
    },
    'absolute pin': function () {
      var x = explainMove('4k3/3n4/8/8/8/8/8/4KB2 w - - 0 1', 'f1b5');
      assert.equal(x && x.concept, 'pin', JSON.stringify(x));
    },
    'a pin that was already there is not a new pin (Yadnyesh, 2026-12-16)': function () {
      // Black's rook already pins the e2 bishop to the f2 king; Rd2-a2 slides along the same rank.
      var x = explainMove('6k1/1p3ppp/4bn2/1P2N3/8/PrB2P1P/3rBKP1/2R5 b - - 0 30', 'd2a2');
      assert.ok(!x || x.concept !== 'pin', JSON.stringify(x));
    },
    'discovered attack names the uncovered piece, its target and the line (2026-12-16)': function () {
      // 16...d3: the pawn leaves d4 and the c5 bishop now hits the g1 knight.
      var x = explainMove('r3k2r/ppp1qppp/3p4/2b1n1PP/1P1p1B2/P7/2P1R3/RN2KBN1 b - - 0 16', 'd4d3');
      assert.equal(x && x.concept, 'discovered', JSON.stringify(x));
      assert.ok(/pawn off d4 opened the bishop on c5 onto the knight on g1/.test(x.detail), x.detail);
      assert.equal(E.squareName(x.line.from) + E.squareName(x.line.to), 'c5g1');
    },
    'skewer of king and queen': function () {
      var x = explainMove('8/8/3k4/8/8/8/8/R2qK3 w - - 0 1', 'a1d1');
      // Capturing the queen outright is not a skewer.
      assert.ok(x.concept !== 'skewer');
      var y = explainMove('3q4/8/3k4/8/8/8/8/R3K3 w - - 0 1', 'a1d1');
      assert.equal(y && y.concept, 'skewer', JSON.stringify(y));
    },
    'back-rank mate': function () {
      var x = explainBest('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8');
      assert.equal(x.concept, 'backrank', JSON.stringify(x));
    },
    'mate that is not back rank': function () {
      var x = explainBest('k7/8/1K6/8/8/8/8/7Q w - - 0 1');
      assert.equal(x.concept, 'mate', JSON.stringify(x));
    },
    'free piece': function () {
      var x = explainMove('4k3/8/8/4n3/8/8/8/4RK2 w - - 0 1', 'e1e5');
      assert.equal(x && x.concept, 'hanging', JSON.stringify(x));
    },
    'winning trade': function () {
      var x = explainMove('4k3/8/3p4/4r3/8/5N2/8/5K2 w - - 0 1', 'f3e5');
      assert.equal(x && x.concept, 'trade', JSON.stringify(x));
    },
    'discovered attack': function () {
      // Bishop moves off the e-file, rook hits the queen.
      var x = explainMove('4q1k1/8/8/8/8/4B3/8/4R1K1 w - - 0 1', 'e3c5');
      assert.equal(x && x.concept, 'discovered', JSON.stringify(x));
    },
    'quiet developing move explains nothing': function () {
      assert.equal(explainMove(E.START_FEN, 'g1f3'), null);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['concepts.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
