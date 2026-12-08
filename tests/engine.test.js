// Rules engine tests. Perft counts are the standard published values
// (chessprogramming.org "Perft Results"); they are the contract for move
// generation.
(function (root) {
  'use strict';
  var E = typeof require !== 'undefined' ? require('../web/engine.js') : root.ChessEngine;
  var assert = typeof require !== 'undefined' ? require('./assert.js') : root.assert;

  function perftCase(fen, counts) {
    return function () {
      var pos = E.fromFEN(fen);
      for (var d = 1; d <= counts.length; d++) assert.equal(E.perft(pos, d), counts[d - 1], fen + ' depth ' + d);
      assert.equal(E.toFEN(pos), E.toFEN(E.fromFEN(fen)), 'perft leaves the position unchanged');
    };
  }

  function playAll(pos, moves) {
    moves.split(' ').forEach(function (m) { pos = E.play(pos, m); });
    return pos;
  }

  var tests = {
    'perft: start position': perftCase(E.START_FEN, [20, 400, 8902, 197281]),
    'perft: kiwipete': perftCase('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]),
    'perft: position 3 (en passant, pins)': perftCase('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]),
    'perft: position 4 (promotions, castling)': perftCase('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]),
    'perft: position 5': perftCase('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]),
    'perft: position 6': perftCase('r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890]),

    'FEN round trip': function () {
      [E.START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
       'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6 0 2'].forEach(function (f) {
        assert.equal(E.toFEN(E.fromFEN(f)), f);
      });
    },

    'bad FEN throws': function () {
      assert.throws(function () { E.fromFEN('rnbqkbnr/pppppppp/8/8 w - - 0 1'); });
      assert.throws(function () { E.fromFEN('rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); });
    },

    'play does not change the original position': function () {
      var a = E.newGame(), before = E.toFEN(a);
      var b = E.play(a, 'e2e4');
      assert.equal(E.toFEN(a), before);
      assert.equal(E.toFEN(b), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1');
    },

    'illegal move throws': function () {
      assert.throws(function () { E.play(E.newGame(), 'e2e5'); });
      assert.throws(function () { E.play(E.newGame(), 'Ke2'); });
    },

    'SAN: basics, captures, castling, promotion, check and mate': function () {
      var pos = E.newGame();
      assert.equal(E.toSAN(pos, E.fromUCI(pos, 'g1f3')), 'Nf3');
      pos = playAll(pos, 'e4 d5');
      assert.equal(E.toSAN(pos, E.fromUCI(pos, 'e4d5')), 'exd5');
      var c = E.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
      assert.equal(E.toSAN(c, E.fromUCI(c, 'e1g1')), 'O-O');
      assert.equal(E.toSAN(c, E.fromUCI(c, 'e1c1')), 'O-O-O');
      var p = E.fromFEN('8/P6k/8/8/8/8/8/K7 w - - 0 1');
      assert.equal(E.toSAN(p, E.fromUCI(p, 'a7a8q')), 'a8=Q');
      var fm = playAll(E.newGame(), 'f3 e5 g4');
      assert.equal(E.toSAN(fm, E.fromUCI(fm, 'd8h4')), 'Qh4#');
    },

    'SAN: disambiguation by file, rank and square': function () {
      var pos = E.fromFEN('k7/8/8/8/8/8/8/KN3N2 w - - 0 1');
      assert.equal(E.toSAN(pos, E.fromUCI(pos, 'b1d2')), 'Nbd2');
      pos = E.fromFEN('7k/8/8/R7/8/8/8/R5K1 w - - 0 1');
      assert.equal(E.toSAN(pos, E.fromUCI(pos, 'a1a3')), 'R1a3');
      pos = E.fromFEN('8/7k/8/8/8/Q1Q5/8/Q5K1 w - - 0 1');
      assert.equal(E.toSAN(pos, E.fromUCI(pos, 'a3b2')), 'Qa3b2');
    },

    'SAN parse round trip over a short game': function () {
      var pos = playAll(E.newGame(), 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
      assert.equal(E.toFEN(pos), 'r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 4 6');
    },

    'en passant capture': function () {
      var pos = playAll(E.newGame(), 'e4 a6 e5 d5');
      var m = E.fromUCI(pos, 'e5d6');
      assert.ok(m && (m.flags & E.FLAG_EP), 'ep available');
      assert.equal(E.toSAN(pos, m), 'exd6');
      pos = E.play(pos, m);
      assert.equal(E.toFEN(pos), 'rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3');
    },

    'castling rights lost after king or rook moves': function () {
      var pos = E.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
      pos = playAll(pos, 'h1h2 a8a7');
      assert.equal(E.toFEN(pos).split(' ')[2], 'Qk');
      pos = playAll(pos, 'e1d1');
      assert.equal(E.toFEN(pos).split(' ')[2], 'k');
    },

    'cannot castle out of or through check': function () {
      var pos = E.fromFEN('4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1');
      var ucis = E.legalMoves(pos).map(E.toUCI);
      assert.ok(ucis.indexOf('e1g1') < 0, 'f1 attacked: no O-O... f2 rook attacks f1');
      assert.ok(ucis.indexOf('e1c1') >= 0, 'O-O-O fine');
      pos = E.fromFEN('4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1');
      assert.equal(E.legalMoves(pos).filter(function (m) { return m.flags & E.FLAG_CASTLE; }).length, 0, 'in check');
    },

    'checkmate and stalemate': function () {
      var mate = playAll(E.newGame(), 'f3 e5 g4 Qh4');
      var s = E.status(mate);
      assert.ok(s.over); assert.equal(s.result, '0-1'); assert.equal(s.reason, 'checkmate');
      var stale = E.fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
      s = E.status(stale);
      assert.equal(s.reason, 'stalemate'); assert.equal(s.result, '1/2-1/2');
    },

    'insufficient material': function () {
      assert.ok(E.insufficientMaterial(E.fromFEN('8/8/8/4k3/8/8/8/4K3 w - - 0 1')), 'K v K');
      assert.ok(E.insufficientMaterial(E.fromFEN('8/8/8/4k3/8/8/8/4KN2 w - - 0 1')), 'K+N v K');
      assert.ok(E.insufficientMaterial(E.fromFEN('8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1')) === false, 'two bishops, both shades');
      assert.ok(E.insufficientMaterial(E.fromFEN('8/8/8/4kb2/8/8/8/4KB2 w - - 0 1')), 'bishops same shade');
      assert.ok(!E.insufficientMaterial(E.fromFEN('8/8/8/4k3/8/8/8/4KNN1 w - - 0 1')), 'two knights can mate (helpmate)');
      assert.ok(!E.insufficientMaterial(E.fromFEN('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1')), 'pawn');
    },

    'threefold repetition': function () {
      var pos = playAll(E.newGame(), 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1');
      assert.ok(!E.status(pos).over, 'twice only');
      pos = E.play(pos, 'Ng8');
      var s = E.status(pos);
      assert.equal(s.reason, 'repetition');
    },

    'fifty-move rule': function () {
      var pos = E.fromFEN('8/8/8/4k3/8/8/4R3/4K3 w - - 99 80');
      assert.ok(!E.status(pos).over);
      pos = E.play(pos, 'e2d2');
      assert.equal(E.status(pos).reason, 'fifty');
    },

    'make/unmake restores everything': function () {
      var pos = E.fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
      var before = JSON.stringify(pos);
      E.legalMoves(pos).forEach(function (m) {
        var u = E.make(pos, m);
        E.unmake(pos, m, u);
        assert.equal(JSON.stringify(pos), before, E.toUCI(m));
      });
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['engine.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
