// Trained evaluation (D49): it loads, its incremental updates match a
// fresh computation, it sees colours symmetrically, and it knows material.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var N = req ? require('../web/nnue.js') : root.ChessNNUE;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var assert = req ? require('./assert.js') : root.assert;

  // Colour-flipped copy of a FEN (ranks mirrored, colours swapped).
  function mirror(fen) {
    var p = fen.split(' ');
    var rows = p[0].split('/').reverse().map(function (r) {
      return r.replace(/[a-zA-Z]/g, function (c) { return c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(); });
    });
    var cast = p[2] === '-' ? '-' : p[2].split('').map(function (c) { return c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(); }).sort().join('');
    var ep = p[3] === '-' ? '-' : p[3][0] + (9 - +p[3][1]);
    return [rows.join('/'), p[1] === 'w' ? 'b' : 'w', cast, ep, p[4] || 0, p[5] || 1].join(' ');
  }

  var tests = {
    'the trained evaluation is loaded and the search uses it': function () {
      assert.ok(N.ready(), 'weights present');
      assert.ok(S.neural(), 'search uses the network');
    },

    'incremental updates equal a fresh evaluation, through castling, en passant and promotion': function () {
      var fens = ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3', 'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1'];
      var n = 0;
      fens.forEach(function (f) {
        var pos = E.fromFEN(f);
        N.refresh(pos, 0);
        E.legalMoves(pos).forEach(function (m) {
          N.update(pos, m, 0);
          var u = E.makeFast(pos, m);
          assert.equal(N.evalAt(pos, 1), N.evaluate(pos), E.toUCI(m) + ' from ' + f);
          N.refresh(pos, 1);
          E.legalMoves(pos).forEach(function (r) {
            N.update(pos, r, 1);
            var u2 = E.makeFast(pos, r);
            assert.ok(Math.abs(N.evalAt(pos, 2) - N.evaluate(pos)) <= 1, E.toFEN(pos));
            E.unmake(pos, r, u2); n++;
          });
          E.unmake(pos, m, u);
        });
      });
      assert.ok(n > 1000, 'positions ' + n);
    },

    'a position and its colour-flipped twin score the same for the side to move': function () {
      ['r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
       '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
       'r1b2rk1/2q1bppp/p2p1n2/np2p3/3PP3/5N1P/PPBN1PP1/R1BQR1K1 w - - 0 12'].forEach(function (f) {
        var a = N.evaluate(E.fromFEN(f)), b = N.evaluate(E.fromFEN(mirror(f)));
        assert.ok(Math.abs(a - b) <= 1, f + ': ' + a + ' vs ' + b);
      });
    },

    'it knows a queen up from a queen down, and the start is near level': function () {
      var start = N.evaluate(E.newGame());
      assert.ok(Math.abs(start) < 80, 'start ' + start);
      var up = N.evaluate(E.fromFEN('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'));
      assert.ok(up > 500, 'queen up ' + up);
      var down = N.evaluate(E.fromFEN('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'));
      assert.ok(down < -500, 'queen down ' + down);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['nnue.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
