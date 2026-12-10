// Game review (web/review.js): moments from a record, with arrows.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var Rv = req ? require('../web/review.js') : root.ChessReview;
  var assert = req ? require('./assert.js') : root.assert;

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
    'step buttons: moves on All moves, moments on Key moments, off at the ends': function () {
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
      // No moments: the Key moments tab steps through moves.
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
