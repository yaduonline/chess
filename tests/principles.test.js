// Principles and defence (web/principles.js, D34) on textbook positions.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var M = req ? require('../web/mentor.js') : root.ChessMentor;
  var K = req ? require('../web/curriculum.js') : root.ChessCurriculum;
  var P = req ? require('../web/principles.js') : root.ChessPrinciples;
  var assert = req ? require('./assert.js') : root.assert;

  function seen(fen, uci) {
    var pos = E.fromFEN(fen);
    var scored = S.scoreMoves(pos, { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth });
    var after = E.play(pos, uci);
    var reply = E.status(after).over ? null : S.scoreMoves(after, { nodes: 20000, depth: 3 })[0];
    var out = {};
    P.observe(pos, uci, scored, reply).forEach(function (o) { out[o.concept] = o.found; });
    return out;
  }
  var KP = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  var ITALIAN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

  var tests = {
    'an early queen sortie breaks a principle': function () {
      assert.equal(seen(KP, 'd1h5')['early-queen'], false);
    },
    'developing a knight follows them': function () {
      var o = seen(KP, 'g1f3');
      assert.equal(o.develop, true);
      assert.equal(o['early-queen'], true);
    },
    'a centre pawn on move one, a rook pawn instead': function () {
      var start = E.START_FEN;
      assert.equal(seen(start, 'e2e4').centre, true);
      var weak = seen(start, 'f2f3');
      assert.equal(weak.centre, false);
      assert.equal(weak.develop, false);
      assert.equal(seen(start, 'h2h4').centre, undefined, 'a small loss is search noise, not a lesson');
    },
    'castling, and walking the king instead': function () {
      assert.equal(seen(ITALIAN, 'e1g1').castle, true);
      assert.equal(seen(ITALIAN, 'e1e2').castle, false);
      assert.equal(seen(ITALIAN, 'e1g1').develop, undefined, 'castling is never a missed development');
    },
    'a knight attacked by a pawn: moving it deals with the threat': function () {
      var fen = 'rnbqkbnr/pppp1ppp/8/8/4p3/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3';
      assert.equal(seen(fen, 'f3d4').threats, true);
      assert.equal(seen(fen, 'a2a3').threats, false);
    },
    'a back-rank threat: luft defends, a knight move does not': function () {
      var fen = '3r2k1/5ppp/8/8/N7/8/5PPP/6K1 w - - 0 1';
      assert.equal(seen(fen, 'h2h3')['defend-mate'], true);
      assert.equal(seen(fen, 'a4c5')['defend-mate'], false);
    },
    'walking into a fork is named': function () {
      // Ke1?? lets the knight fork king and rook from c2.
      var fen = '4k3/8/8/8/3n4/8/8/R4K2 w - - 0 1';
      var pos = E.fromFEN(fen);
      var scored = S.scoreMoves(pos, { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth });
      var after = E.play(pos, 'f1e1');
      var reply = S.scoreMoves(after, { nodes: 20000, depth: 3 })[0];
      var o = P.observe(pos, 'f1e1', scored, reply).filter(function (x) { return x.concept === 'blunder-check'; })[0];
      assert.ok(o && !o.found && o.detail === 'walked into a fork', JSON.stringify(o));
      assert.equal(seen(fen, 'f1g2')['blunder-check'], undefined, 'a quiet safe move says nothing');
    },
    'king and queen against a lone king: mate, stalemate, or a hung queen': function () {
      // White Kf6, Qg1; Black Kh8. Qg7 mates; Qg6 stalemates; Qa1 keeps it.
      var fen = '7k/8/5K2/8/8/8/8/6Q1 w - - 0 1';
      assert.equal(seen(fen, 'g1g7')['mate-kq'], true);
      assert.equal(seen(fen, 'g1g6')['mate-kq'], false);
      assert.equal(seen(fen, 'g1a1')['mate-kq'], undefined, 'a quiet move that keeps the win says nothing');
    },
    'king and rook: the rook left hanging gives the win away': function () {
      // White Kc1, Rb2; Black Ka3: Rb7 is fine, Rb3+?? hangs it to Kxb3.
      var fen = '8/8/8/8/8/k7/1R6/2K5 w - - 0 1';
      assert.equal(seen(fen, 'b2b3')['mate-kr'], false);
      assert.equal(seen(fen, 'b2h2')['mate-kr'], undefined);
    },
    'converting: an even trade while ahead, and a win thrown away': function () {
      // White is a rook up; Rxd8+ trades rooks. Rd2?? walks into a fork that loses the rook back.
      var fen = '3r2k1/5ppp/8/8/8/8/5PPP/3R1RK1 w - - 0 1';
      assert.equal(seen(fen, 'd1d8').convert, true);
      // A queen against a knight: Qd5?? puts the queen where the knight takes it.
      var fen2 = '6k1/5ppp/8/8/8/2n5/5PPP/3Q2K1 w - - 0 1';
      var o = seen(fen2, 'd1d5');
      assert.equal(o.convert, false, JSON.stringify(o));
      assert.equal(o['blunder-check'], undefined, 'said once, as converting');
    },
    'an active king in a quiet ending': function () {
      // Rook ending, kings at home: Kf2 heads for the middle.
      var fen = '6k1/1r4pp/8/8/8/6P1/R6P/6K1 w - - 0 1';
      var o = seen(fen, 'g1f2');
      assert.equal(o['king-active'], true, JSON.stringify(o));
    },
    'every principle id is a live curriculum entry rated from the curriculum': function () {
      P.IDS.forEach(function (id) {
        assert.equal(K.byId[id].status, 'live', id);
        assert.ok(K.byId[id].practise !== 'bait', id + ' is watched, not baited');
      });
      var watched = K.tracked().filter(function (c) { return c.practise !== 'bait'; }).map(function (c) { return c.id; }).sort();
      assert.equal(watched.join(), P.IDS.slice().sort().join());
    },
    'nothing is said about a winning tactic or late in the game': function () {
      var late = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 30';
      assert.equal(Object.keys(seen(late, 'a1a8')).length, 0, 'mate in one: tactics, not principles');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['principles.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
