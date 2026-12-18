// Why a move gained or lost points in game review (web/why.js, D76).
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var W = req ? require('../web/why.js') : root.ChessWhy;
  var A = req ? require('../web/analysis.js') : root.ChessAnalysis;
  var assert = req ? require('./assert.js') : root.assert;

  // Fixed node budgets, no clock: the same words on every machine.
  function quick(f) {
    return function () {
      var keep = JSON.stringify(W.CFG);
      Object.assign(W.CFG, { rootMs: 0, replyMs: 0, rootNodes: 60000, replyNodes: 40000, line: { nodes: 15000, depth: 10, timeMs: 0 } });
      try { f(); } finally { Object.assign(W.CFG, JSON.parse(keep)); }
    };
  }
  function why(fen, uci, nm) { var pos = E.fromFEN(fen); return W.explain(pos, W.compute(pos, uci), nm); }

  var tests = {
    'a piece left where nothing protects it: named, with the line and what it costs': quick(function () {
      var x = why('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g5');
      assert.equal(x.kind, 'hanging');
      assert.ok(/knight on g5/.test(x.reason) && /Qxg5/.test(x.reason), x.reason);
      assert.equal(x.line.slice(0, 2).join(' '), 'f3g5 d8g5');
      assert.equal(x.lineWords, 'You lose a knight');
      assert.ok(x.bestLine.length >= 1 && x.bestLine[0] !== 'f3g5');
      assert.ok(/^Also good here: /.test(x.alts), x.alts);
    }),
    'a fork it allows, in the words of whichever side moved': quick(function () {
      var fen = '4k3/8/8/8/3n4/8/7P/R3K3 w - - 0 1';
      var x = why(fen, 'h2h3');
      assert.equal(x.kind, 'fork');
      assert.ok(/fork your king and rook with Nc2\+/.test(x.reason), x.reason);
      var g = why(fen, 'h2h3', { mover: 'Guava', other: 'you', player: false });
      assert.ok(/lets you fork Guava's king and rook/.test(g.reason), g.reason);
      assert.equal(g.lineWords, 'Guava loses a rook');
    }),
    'a missed mate comes first': quick(function () {
      var x = why('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'd2d3');
      assert.equal(x.kind, 'mate');
      assert.equal(x.reason, 'Qxf7# was checkmate.');
      assert.equal(x.bestSan, '4. Qxf7#');
      assert.ok(/^Only Qxf7# kept it/.test(x.alts), x.alts);
      assert.equal(x.others, '', 'every move is far worse than mate: not "other replies punish it"');
    }),
    'a principle when no tactic explains it: king safety, development': quick(function () {
      var k = why('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e1e2');
      assert.ok(/castling/.test(k.reason), k.reason);
      var d = why('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'h2h4');
      assert.equal(d.kind, 'develop');
      assert.ok(/still at home/.test(d.reason), d.reason);
      // A principle the game recorded for the move wins over the guesses.
      var pos = E.fromFEN('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
      var p = W.explain(pos, W.compute(pos, 'h2h4'), { mover: 'you', other: 'Guava', player: true, prin: 'you pushed a wing pawn instead of developing' });
      assert.equal(p.reason, 'You pushed a wing pawn instead of developing.');
    }),
    'a line stops once the material settles, and never runs long': quick(function () {
      var pos = E.fromFEN('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
      var line = W.continuation(pos, 'f3g5', W.CFG.line);
      assert.ok(line.length >= W.CFG.minPlies && line.length <= W.CFG.maxPlies, line.join(' '));
      var p = pos; line.forEach(function (u) { p = E.play(p, u); });
      assert.ok(W.settled(p) || line.length === W.CFG.maxPlies);
      assert.equal(W.sanLine(pos, ['f3g5', 'd8g5']), '3. Ng5 Qxg5');
    }),
    'review ratings keep the best few moves, so the words agree with the rating': function () {
      var pos = E.fromFEN('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
      var e = A.ply(pos, 'f3g5', { nodes: 30000, depth: 6 });
      assert.ok(e.top && e.top.length >= 3 && e.top[0].uci === e.bu);
      var w = W.compute(pos, 'f3g5', { entry: e });
      assert.equal(w.best, e.best); assert.equal(w.score, e.score);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['why.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
