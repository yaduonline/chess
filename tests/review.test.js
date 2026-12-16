// Game review (web/review.js): moments from a record, with arrows.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var Rv = req ? require('../web/review.js') : root.ChessReview;
  var assert = req ? require('./assert.js') : root.assert;
  var A = req ? require('../web/analysis.js') : root.ChessAnalysis;

  // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4?! 4.Nxe5? Qg5 5.Nxf7 Qxg2 6.Rf1 Qxe4+ ...
  var rec = {
    start: E.START_FEN, player: E.WHITE,
    moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'c6d4', 'f3e5', 'd8g5', 'e5f7', 'g5g2'],
    plies: [
      { i: 0, loss: 0, best: 20, of: 20, bu: 'e2e4' },
      { i: 2, loss: 0, best: 20, of: 20, bu: 'g1f3' },
      { i: 4, loss: 10, best: 20, of: 20, bu: 'f1c4', prin: [{ concept: 'develop', found: true }] },
      { i: 6, loss: 260, best: 60, of: 30, bu: 'f3d4', opp: { concept: 'hanging', found: false, gain: 250, detail: 'the knight on d4 is loose' } },
      { i: 8, loss: 300, best: -200, of: 30, bu: 'h1f1' }
    ],
    slips: [{ i: 5, loss: 220 }]
  };

  var tests = {
    'step buttons: moves on All moves, moments on Highlights, off at the ends': function () {
      var n = Rv.nav(0, 11, [6, 8], false);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([null, null, 1, 10]));
      n = Rv.nav(10, 11, [6, 8], false);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([0, 9, null, null]));
      // On the first moment: back is off (the bug a player saw was a button
      // that only looked off), forward goes to the next and the last moment.
      n = Rv.nav(6, 11, [6, 8], true);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([null, null, 8, 8]));
      n = Rv.nav(8, 11, [3, 6, 8], true);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([3, 6, null, null]));
      // Between moments, or before the first, every button still has a place to go.
      n = Rv.nav(0, 11, [6, 8], true);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([6, null, 6, 8]));
      n = Rv.nav(7, 11, [6, 8], true);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([6, 6, 8, 8]));
      // No moments: the Highlights tab steps through moves.
      n = Rv.nav(4, 11, [], true);
      assert.equal(JSON.stringify([n.first, n.prev, n.next, n.last]), JSON.stringify([0, 3, 5, 10]));
    },
    'moments: a missed chance and a costly move, with arrows': function () {
      var list = Rv.moments(rec);
      assert.equal(list.length, 2, JSON.stringify(list.map(function (m) { return m.kind; })));
      var c = list[0];
      assert.equal(c.kind, 'chance'); assert.equal(c.good, false);
      assert.equal(c.move, '4.');
      assert.ok(/Nxd4 \(green\)/.test(c.text) && /Nxe5 \(orange\)/.test(c.text), c.text);
      assert.equal(c.arrows.length, 2);
      assert.equal(c.arrows[0].kind, 'best'); assert.equal(c.arrows[0].from, E.parseSquare('f3')); assert.equal(c.arrows[0].to, E.parseSquare('d4'));
      assert.equal(c.arrows[1].kind, 'played'); assert.equal(c.arrows[1].to, E.parseSquare('e5'));
      assert.equal(list[1].kind, 'mistake');
      assert.ok(/cost about 3 points of material/.test(list[1].text) && !/pawns/.test(list[1].text), list[1].text);
    },
    'material is said in pieces and points, never in pawns': function () {
      // 1.e4 e5 2.Nf3 Qh4?? 3.Nxh4: Guava's slip hands over the queen.
      var r = { start: E.START_FEN, player: E.WHITE, moves: ['e2e4', 'e7e5', 'g1f3', 'd8h4', 'f3h4'],
        plies: [{ i: 0, loss: 0, bu: 'e2e4' }, { i: 2, loss: 0, bu: 'g1f3' }, { i: 4, loss: 0, bu: 'f3h4' }], slips: [{ i: 3, loss: 900 }] };
      var m = Rv.moments(r)[0];
      assert.equal(m.kind, 'slip'); assert.ok(m.good);
      assert.ok(/left its queen \(9 points\) to be won, and Nxh4 won it/.test(m.text), m.text);
      r.moves[4] = 'b1c3'; r.plies[2].loss = 880;
      m = Rv.moments(r)[0];
      assert.ok(/queen \(9 points\) to be won with Nxh4 \(green\)/.test(m.text), m.text);
      assert.equal(Rv.worth(700), 'about 7 points of material');
      assert.equal(Rv.worth(60), 'about 1 point of material');
      assert.equal(Rv.worth(5000), 'a winning position');
    },
    'frames: one per position; a moment shows the position before its move': function () {
      var list = Rv.moments(rec), f = Rv.frames(rec, list);
      assert.equal(f.length, rec.moves.length + 1);
      assert.ok(f[6].moment && f[6].arrows.length === 2);
      assert.equal(E.toFEN(f[6].pos).split(' ')[0], E.toFEN(Rv.positions(rec)[6]).split(' ')[0]);
      assert.ok(/Guava played Nd4/.test(f[6 - 0].msg) === false && /You played Bc4/.test(f[5].msg), f[5].msg);
    },
    'what if: a line from a reviewed position, either side moves, a new move drops the rest': function () {
      var P = Rv.positions(rec), v = Rv.line(P[6]);   // White to move after 3...Nd4
      assert.equal(Rv.extend(v, 'e1e2'), false, 'an illegal move is refused');
      assert.ok(Rv.extend(v, 'f3d4'));   // White: 4.Nxd4
      assert.ok(Rv.extend(v, 'e5d4'));   // Black too
      assert.equal(v.i, 2); assert.equal(v.sans.join(' '), 'Nxd4 exd4');
      v.i = 1;
      assert.ok(Rv.extend(v, 'e5d4'), 'the same move keeps the line');
      assert.equal(v.moves.length, 2);
      v.i = 1;
      assert.ok(Rv.extend(v, 'd8g5'));
      assert.equal(v.sans.join(' '), 'Nxd4 Qg5', 'a different move replaces what came after');
      assert.equal(v.P.length, 3);
    },
    'what if: engine views wanted, the move just played and the position in view first': function () {
      var v = Rv.line(Rv.positions(rec)[6]);
      assert.equal(JSON.stringify(Rv.needs(v)), JSON.stringify([{ j: 0, uci: null }]));
      Rv.store(v, 0, null, { bu: 'f3d4', best: 50 });
      assert.equal(Rv.needs(v).length, 0);
      Rv.extend(v, 'f3d4');
      assert.equal(JSON.stringify(Rv.needs(v)), JSON.stringify([{ j: 0, uci: 'f3d4' }, { j: 1, uci: null }]), 'the move needs its own score');
      // A late answer for a move the line no longer has is dropped.
      v.i = 0; Rv.extend(v, 'c4f7');
      assert.equal(Rv.store(v, 0, 'f3d4', { bu: 'f3d4', best: 50, score: 50 }), false);
      assert.ok(Rv.store(v, 0, 'c4f7', { bu: 'f3d4', best: 50, score: -250 }));
    },
    'what if: the other side\'s reply is shown, never played; your turn shows no answer': function () {
      var v = Rv.line(Rv.positions(rec)[6]);
      Rv.store(v, 0, null, { bu: 'f3d4', best: 50 });
      Rv.extend(v, 'c4f7');   // 4.Bxf7+?
      Rv.store(v, 0, 'c4f7', { bu: 'f3d4', best: 50, score: -250, second: 40, n: 4, sac: false });
      var w = Rv.whatIf(v, rec, A);
      assert.ok(/What if 4\. Bxf7\+ \(you\)\. Blunder\. Nxd4 was better\. Finding Guava's best reply/.test(w.msg), w.msg);
      assert.equal(w.good, false); assert.ok(w.badge && w.badge.cls === 'blunder');
      assert.equal(w.arrows, null);
      Rv.store(v, 1, null, { bu: 'e8f7', best: 250 });
      w = Rv.whatIf(v, rec, A);
      assert.ok(/Guava's best reply is Kxf7 \(green arrow\)\. Play it for Guava, or any other move\./.test(w.msg), w.msg);
      assert.equal(w.arrows.length, 1); assert.equal(w.arrows[0].kind, 'best');
      assert.equal(v.P.length, 2, 'nothing was played for Guava');
      Rv.extend(v, 'e8e7');   // the player answers for Black with another move
      w = Rv.whatIf(v, rec, A);
      assert.ok(/\(Guava\)\./.test(w.msg) && /Your move\.$/.test(w.msg), w.msg);
      assert.equal(w.arrows, null, 'no arrow on your own turn');
      v.i = 0;
      assert.ok(/starts here/.test(Rv.whatIf(v, rec, A).msg));
    },
    'what if: a mate ends the line': function () {
      var P = Rv.positions({ start: E.START_FEN, moves: ['f2f3', 'e7e5', 'g2g4'] }), v = Rv.line(P[3]);
      Rv.extend(v, 'd8h4');
      assert.ok(/Checkmate: Guava wins in this line\./.test(Rv.whatIf(v, rec, A).msg));
      assert.equal(Rv.extend(v, 'a2a3'), false);
    },
    'older records without the engine move ask the analyser': function () {
      var old = JSON.parse(JSON.stringify(rec)); old.plies.forEach(function (x) { delete x.bu; });
      var asked = 0;
      var list = Rv.moments(old, function () { asked++; return 'h2h3'; });
      assert.equal(asked, 2);
      assert.ok(/h3 \(green\)/.test(list[0].text));
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['review.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
