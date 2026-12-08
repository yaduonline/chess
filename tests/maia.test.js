// Maia-2 tests: input encoding, rating buckets, and the forward pass against
// a reference computed with onnxruntime from the original fp32 model
// (tests/maia2-ref.json, made by tools/maia2/fixtures.py).
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var MA = req ? require('../web/maia.js') : root.ChessMaia;
  var M = req ? require('../web/mentor.js') : root.ChessMentor;
  var T = req ? require('../web/turn.js') : root.GuavaTurn;
  var assert = req ? require('./assert.js') : root.assert;

  // Load a file next to the tests in Node (fs) or the browser (sync XHR).
  function readBytes(rel) {
    if (req) {
      var b = require('fs').readFileSync(require('path').join(__dirname, rel));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    }
    var x = new XMLHttpRequest();
    x.open('GET', rel, false);
    x.overrideMimeType('text/plain; charset=x-user-defined');
    x.send();
    var s = x.responseText, u = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xff;
    return u.buffer;
  }
  function readJSON(rel) {
    if (req) return require(rel.replace(/^\.\.\/tests\//, './'));
    var x = new XMLHttpRequest();
    x.open('GET', rel, false); x.send();
    return JSON.parse(x.responseText);
  }

  var model = null;
  function getModel() { return model || (model = MA.load(readBytes('../web/maia/maia2-rapid.q8.bin'))); }

  function plane(x, ch) { var s = 0; for (var i = 0; i < 64; i++) s += x[ch * 64 + i]; return s; }

  var tests = {
    'rating buckets match maia2 map_to_category': function () {
      [[400, 0], [1099, 0], [1100, 1], [1199, 1], [1250, 2], [1999, 9], [2000, 10], [2800, 10]].forEach(function (c) {
        assert.equal(MA.eloBucket(c[0]), c[1], 'elo ' + c[0]);
      });
    },

    'encoding: start position from White': function () {
      var x = MA.encode(E.newGame());
      assert.equal(plane(x, 0), 8, 'own pawns');
      assert.equal(x[0 * 64 + 1 * 8 + 4], 1, 'e2 pawn on row 1');
      assert.equal(x[6 * 64 + 6 * 8 + 4], 1, 'black e7 pawn on row 6');
      assert.equal(plane(x, 12), 64, 'side to move plane');
      for (var c = 13; c <= 16; c++) assert.equal(plane(x, c), 64, 'castling plane ' + c);
      assert.equal(plane(x, 17), 0, 'no en passant');
    },

    'encoding: Black to move is mirrored like python-chess Board.mirror()': function () {
      var pos = E.play(E.newGame(), 'e2e4');
      var x = MA.encode(pos);
      // Black's pawns are now "own" pawns on row 1; White's e-pawn on e4 sits on row 7-3=4.
      assert.equal(x[0 * 64 + 1 * 8 + 4], 1, 'own e-pawn (e7) on row 1');
      assert.equal(x[6 * 64 + 4 * 8 + 4], 1, 'their e-pawn (e4) on row 4');
      assert.equal(x[17 * 64 + 5 * 8 + 4], 1, 'en passant e3 mirrored to row 5');
      assert.equal(plane(x, 12), 64, 'side to move is "White" after mirroring');
      var noBlackCastle = E.fromFEN('r3k2r/8/8/8/8/8/8/R3K2R b KQ - 0 1');
      var y = MA.encode(noBlackCastle);
      assert.equal(plane(y, 13) + plane(y, 14), 0, 'own (black) rights gone');
      assert.equal(plane(y, 15) + plane(y, 16), 128, 'their (white) rights kept');
      assert.equal(MA.mirrorUci('e7e5'), 'e2e4');
      assert.equal(MA.mirrorUci('a2a1q'), 'a7a8q');
    },

    'forward pass matches the onnxruntime reference': function () {
      var m = getModel(), ref = readJSON('../tests/maia2-ref.json').positions;
      assert.equal(m.moves.length, 1880);
      ref.forEach(function (r) {
        var pos = E.fromFEN(r.fen);
        var out = MA.policy(m, pos, r.eloSelf, r.eloOppo);
        assert.equal(out.moves.length, r.nLegal, 'legal moves ' + r.fen);
        // int8 weights: in-game positions agree within 0.03; the opening,
        // which Maia-2 never trained on, is more sensitive.
        var tol = M.plyOf(pos) >= 10 ? 0.03 : 0.1;
        r.top.forEach(function (t) {
          var got = out.moves.filter(function (x) { return x.uci === t[0]; })[0];
          assert.ok(got && Math.abs(got.p - t[1]) < tol, r.fen + ' ' + t[0] + ' want ' + t[1] + ' got ' + (got && got.p.toFixed(4)));
        });
        if (M.plyOf(pos) >= 10) assert.equal(out.moves[0].uci, r.top[0][0], 'top move ' + r.fen);
        assert.ok(Math.abs(out.value - r.value) < 0.1, 'value ' + r.fen);
      });
    },

    'Maia-2 prior is used from ply 10 and steers the opponent': function () {
      var m = getModel();
      // 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7: people play Re1 (Maia ~67% at 1500).
      var pos = E.newGame();
      'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7'.split(' ').forEach(function (u) { pos = E.play(pos, u); });
      var prior = T.maiaPrior(pos, { strength: 1500, playerStrength: 1500 }, m);
      assert.ok(prior.f1e1 > 0.5, 'Re1 is the human move, got ' + prior.f1e1);
      assert.equal(T.maiaPrior(E.newGame(), { strength: 1500 }, m), null, 'not in the opening');
      var picks = 0;
      for (var i = 0; i < 6; i++) {
        var r = M.chooseMove(pos, { strength: 1500, rand: M.rng(100 + i), prior: prior }, { searchNodes: 8000, searchDepth: 2 });
        assert.ok(r.maia, 'policy used the Maia prior');
        if (r.uci === 'f1e1') picks++;
      }
      assert.ok(picks >= 2, 'Re1 picked ' + picks + '/6');
    },

    'flattening below 1100 spreads the Maia prior, never above': function () {
      var pos = E.fromFEN('r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 4 6');
      var scored = [{ uci: 'a', score: 0 }, { uci: 'b', score: 0 }, { uci: 'c', score: 0 }];
      var prior = { a: 0.8, b: 0.15, c: 0.05 };
      var p400 = M.humanPolicy(pos, scored, 400, null, {}, prior);
      var p1000 = M.humanPolicy(pos, scored, 1000, null, {}, prior);
      var p1500 = M.humanPolicy(pos, scored, 1500, null, {}, prior);
      assert.ok(Math.abs(p1500[0].p - 0.8) < 1e-9, 'unchanged at 1500');
      assert.ok(p400[0].p < p1000[0].p && p1000[0].p < 0.8, 'flatter as strength falls');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['maia.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
