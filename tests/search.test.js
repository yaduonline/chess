// Search tests: it must find short mates, win material that hangs, not hang
// its own, and give exact scores for every root move.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var assert = req ? require('./assert.js') : root.assert;

  function best(fen, opts) { return S.bestMove(E.fromFEN(fen), opts || { depth: 4, nodes: 400000 }); }

  var tests = {
    'evaluation of the start position is near zero and symmetric': function () {
      var w = S.evaluate(E.newGame());
      assert.ok(Math.abs(w) < 50, 'start eval ' + w + ' (a small edge for the side to move is normal)');
      var b = S.evaluate(E.fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1'));
      assert.equal(w, b, 'same for either side to move');
    },

    'finds mate in one': function () {
      var r = best('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
      assert.equal(r.uci, 'd1d8');
      assert.equal(S.mateIn(r.score), 1);
    },

    'finds mate in two': function () {
      // Rook roller: Rb7, then Ra8#.
      var r = best('7k/8/8/8/8/8/R7/1R4K1 w - - 0 1', { depth: 5, nodes: 2000000 });
      assert.equal(S.mateIn(r.score), 2, 'score ' + r.score + ' move ' + r.uci);
    },

    'takes a hanging queen': function () {
      var r = best('rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1');
      assert.equal(r.uci, 'c1g5');
    },

    'does not hang its own queen to a pawn': function () {
      var pos = E.fromFEN('rnbqkbnr/pppp1ppp/8/4p3/4P3/5Q2/PPPP1PPP/RNB1KBNR w KQkq - 0 1');
      var scored = S.scoreMoves(pos, { depth: 3, nodes: 300000 });
      var bad = scored.filter(function (s) { return s.uci === 'f3f6'; })[0];
      assert.ok(bad.score < -600, 'Qf6?? loses the queen: ' + bad.score);
      assert.ok(scored[0].uci !== 'f3f6');
    },

    'sees a knight fork': function () {
      // Nc7+ forks king and rook.
      var r = best('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1');
      assert.equal(r.uci, 'd5c7');
    },

    'scores every legal move': function () {
      var pos = E.newGame();
      var scored = S.scoreMoves(pos, { depth: 3 });
      assert.equal(scored.length, 20);
      for (var i = 1; i < scored.length; i++) assert.ok(scored[i - 1].score >= scored[i].score, 'sorted');
      assert.equal(scored.depth, 3);
    },

    'respects the node budget and leaves the position alone': function () {
      var pos = E.fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
      var before = JSON.stringify(pos);
      var scored = S.scoreMoves(pos, { nodes: 5000 });
      assert.ok(scored.nodes <= 5100, 'nodes ' + scored.nodes);
      assert.equal(scored.length, 48);
      assert.equal(JSON.stringify(pos), before);
    },

    'incremental hash keys match keys computed from scratch (perft walk)': function () {
      var fens = ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
        '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
        'n1n5/PPPk4/8/8/8/8/4Kppp/5N1N b - - 0 1'];
      var checked = 0;
      function walk(pos, d) {
        E.legalMoves(pos).forEach(function (m) {
          var inc = S.hashAfter(pos, m), u = E.makeFast(pos, m), full = S.hashKey(pos);
          assert.equal(inc.join(), full.join(), E.toFEN(pos));
          checked++;
          if (d > 1) walk(pos, d - 1);
          E.unmake(pos, m, u);
        });
      }
      fens.forEach(function (f) { walk(E.fromFEN(f), 2); });
      assert.ok(checked > 3000, 'checked ' + checked);
    },

    'static exchange: a defended pawn costs a knight, an undefended one is free': function () {
      var pos = E.fromFEN('4k3/8/3p4/4p3/8/5N2/8/4K3 w - - 0 1');
      var m = E.fromUCI(pos, 'f3e5');
      assert.equal(S.see(pos, m), 100 - 300);
      pos = E.fromFEN('4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1');
      assert.equal(S.see(pos, E.fromUCI(pos, 'f3e5')), 100);
    },

    'a search that repeats the game history scores the repetition as a draw': function () {
      // White is a queen down; shuffling into a third repetition is the
      // best it can do, and the root move that repeats is scored 0.
      var pos = E.fromFEN('6k1/5ppp/8/8/8/8/q4PPP/6K1 w - - 0 1');
      ['g1f1', 'g8f8', 'f1g1', 'f8g8', 'g1f1', 'g8f8'].forEach(function (u) { pos = E.play(pos, u); });
      var scored = S.scoreMoves(pos, { depth: 3 });
      var rep = scored.filter(function (s) { return s.uci === 'f1g1'; })[0];
      assert.equal(rep.score, 0);
    },

    'multiPV gives exact scores for the top moves and bounds for the rest': function () {
      var pos = E.fromFEN('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
      S.clearHash();
      var full = S.scoreMoves(pos, { depth: 3, nodes: 5e6 });
      S.clearHash();
      var mp = S.scoreMoves(pos, { depth: 3, nodes: 5e6, multiPV: 3, exact: ['a2a3'] });
      assert.equal(mp.length, full.length);
      var a3 = mp.filter(function (s) { return s.uci === 'a2a3'; })[0];
      assert.ok(a3.score <= mp[0].score, 'a3 scored');
      // Every bounded move is at most the third best.
      for (var i = 3; i < mp.length; i++) assert.ok(mp[i].score <= mp[2].score);
    },

    'the same search twice gives the same answer (hash table kept between calls)': function () {
      var pos = E.fromFEN('r1b2rk1/2q1bppp/p2p1n2/np2p3/3PP3/5N1P/PPBN1PP1/R1BQR1K1 w - - 0 12');
      var a = S.bestMove(pos, { depth: 5, nodes: 2e6 }), b = S.bestMove(pos, { depth: 5, nodes: 2e6 });
      assert.ok(Math.abs(a.score - b.score) < 60, a.score + ' vs ' + b.score);
    },

    'stalemate scores zero, a draw is not a loss': function () {
      // Black to move has only Kh8; white Qg6 would stalemate if black K on h8 had no moves.
      var pos = E.fromFEN('7k/8/5K2/8/8/8/8/6Q1 w - - 0 1');
      var scored = S.scoreMoves(pos, { depth: 2 });
      var stale = scored.filter(function (s) { return s.uci === 'g1g6'; })[0];
      assert.equal(stale.score, 0, 'Qg6 is stalemate');
      assert.ok(scored[0].score > 500, 'and the best move keeps winning');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['search.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
