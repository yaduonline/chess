// Key moments (D58): the alert names nothing, the outcome is honest about
// the move played, the opponent flags the move that set a chance up, and
// the records keep enough to measure whether a reveal helps next time.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var KY = req ? require('../web/keys.js') : root.ChessKeys;
  var A = req ? require('../web/analysis.js') : root.ChessAnalysis;
  var T = req ? require('../web/turn.js') : root.GuavaTurn;
  var C = req ? require('../web/concepts.js') : root.ChessConcepts;
  var R = req ? require('../web/records.js') : root.ChessRecords;
  var RV = req ? require('../web/review.js') : root.ChessReview;
  var assert = req ? require('./assert.js') : root.assert;

  // Black to move; Ra4 leaves the rook loose to Nxa4 (also in mentor tests).
  var FEN = 'r5k1/5ppp/8/8/8/2N4P/5PP1/6K1 b - - 0 1';
  var FORK = { concept: 'fork', label: 'a fork', found: false };

  var api = {
    'feedback arms (D69): split by the config, silent and prove show nothing': function () {
      var seq = [0.1, 0.3, 0.7, 0.99], i = 0, got = seq.map(function () { return KY.arm(function () { return seq[i++]; }); });
      assert.equal(got.join(','), 'silent,reveal,retry,retry');
      assert.ok(!KY.shown('silent') && !KY.shown('prove') && KY.shown('reveal') && KY.shown('retry'));
    },

    'stats bucket the next chance by arm (D69)': function () {
      function r(t, plies) { return { ended: t, plies: plies }; }
      function x(i, found, key) { return { i: i, opp: { concept: 'fork', found: found }, key: key }; }
      var recs = [
        r(1, [x(1, false, { arm: 'silent' })]), r(2, [x(1, true)]),
        r(3, [x(1, false, { arm: 'retry', retry: true })]), r(4, [x(1, false)]),
        r(5, [x(1, false, { arm: 'reveal', revealed: true })]), r(6, [x(1, true)]),
        r(7, [x(1, true, { arm: 'prove' })])
      ];
      var s = KY.stats(recs);
      assert.equal(s.silent, 1); assert.equal(s.retried, 1); assert.equal(s.alerts, 1);
      assert.equal(s.next.silent.n, 1); assert.equal(s.next.silent.found, 1);
      assert.equal(s.next.retried.n, 1); assert.equal(s.next.retried.found, 0);
      assert.equal(s.next.revealed.found, 1);
      assert.ok(/Try again 0\/1/.test(KY.line(s)) && /control\) 1\/1/.test(KY.line(s)), KY.line(s));
    },

    'grades use the review\'s curve and thresholds': function () {
      ['k', 'best', 'inaccuracy', 'mistake', 'blunder'].forEach(function (k) { assert.equal(KY.CFG[k], A.CFG[k], k); });
      assert.equal(KY.grade({ best: 0, loss: 0 }), 'best');
      assert.equal(KY.grade({ best: 0, loss: 40 }), 'good');
      assert.equal(KY.grade({ best: 0, loss: 80 }), 'inaccuracy');
      assert.equal(KY.grade({ best: 0, loss: 400 }), 'blunder');
      // Already winning big: losing 100 barely changes the outcome.
      assert.ok(/^(best|good)$/.test(KY.grade({ best: 900, loss: 100 })));
      assert.equal(KY.grade(null), null);
    },

    'the alert gives nothing away': function () {
      var a = KY.alert(), text = (a.title + ' ' + a.text).toLowerCase();
      Object.keys(C.CONCEPTS).forEach(function (k) { assert.ok(text.indexOf(C.CONCEPTS[k].label.replace(/^an? /, '')) < 0, k); });
      assert.ok(/progress/.test(text));
    },

    'found: congratulate, and name the pattern only now': function () {
      var o = KY.outcome({ concept: 'fork', label: 'a fork', found: true }, { best: 300, loss: 0 });
      assert.equal(o.kind, 'found'); assert.ok(!o.reveal);
      assert.ok(/found it: a fork/.test(o.text), o.text);
      assert.ok(/That's the idea/.test(KY.outcome({ concept: 'fork', label: 'a fork', found: true }, { best: 300, loss: 0 }, { retry: true }).text));
    },

    'missed but a good move: say it was good, then offer the reveal': function () {
      var o = KY.outcome(FORK, { best: 900, loss: 100 });
      assert.equal(o.kind, 'missed'); assert.ok(o.reveal);
      assert.ok(/^Good move/.test(o.text), o.text);
      assert.ok(!/fork/.test(o.text), 'the pattern waits for the reveal');
      assert.ok(!/miss|mistake|blunder|wrong/i.test(o.text), o.text);
      var weak = KY.outcome(FORK, { best: 0, loss: 300 });
      assert.ok(weak.reveal && !/^Good/.test(weak.text) && /stronger idea/.test(weak.text), weak.text);
      assert.ok(/^A playable move/.test(KY.outcome(FORK, { best: 0, loss: 80 }).text));
    },

    'no chance on the deeper look: just how the move was': function () {
      assert.equal(KY.outcome(null, { best: 0, loss: 10 }).kind, 'fine');
      assert.ok(!KY.outcome(null, { best: 0, loss: 10 }).reveal);
      var b = KY.outcome(null, { best: 0, loss: 300 });
      assert.equal(b.kind, 'better'); assert.ok(b.reveal);
    },

    'turn.js: the chance a move allows carries its pattern': function () {
      var pos = E.fromFEN(FEN), f = T.baitFor(pos, ['hanging']);
      var c = f.chance(E.fromUCI(pos, 'a8a4'));
      assert.equal(c.concept, 'hanging');
      assert.ok(c.gain >= 150);
      assert.equal(f.chance(E.fromUCI(pos, 'a8a7')), null);
      assert.equal(f(E.fromUCI(pos, 'a8a4')), c.gain, 'same answer, from the cache');
    },

    'turn.js: the opponent flags a move that leaves a shortlist chance': function () {
      // Most of Black's moves here leave something for White to take.
      var pos = E.fromFEN('7k/5ppp/8/8/3N4/7P/5PPr/6K1 b - - 0 1'), want = ['hanging', 'fork'], keyed = 0;
      var f = T.baitFor(pos, want);
      for (var seed = 1; seed <= 6; seed++) {
        var r = T.handle({ kind: 'opening', pos: pos, ctx: { strength: 400, seed: seed, focus: want } });
        var c = f.chance(E.fromUCI(pos, r.opp.uci));
        assert.equal(!!r.opp.key, !!c, r.opp.uci);
        if (c) { keyed++; assert.equal(r.opp.key.concept, c.concept); }
      }
      assert.ok(keyed > 0, 'some seed leaves a chance');
      for (seed = 1; seed <= 3; seed++) {
        assert.ok(!T.handle({ kind: 'opening', pos: pos, ctx: { strength: 400, seed: seed, focus: want, keys: false } }).opp.key, 'keys off');
        assert.ok(!T.handle({ kind: 'opening', pos: pos, ctx: { strength: 400, seed: seed, focus: null } }).opp.key, 'nothing wanted');
      }
    },

    'records keep the key moment': function () {
      var g = { id: 1, start: E.START_FEN, player: E.WHITE, moves: ['e2e4', 'e7e5', 'g1f3'], strength: 800, shortlist: ['fork'],
        plies: [{ by: 'p', uci: 'e2e4', loss: 0, best: 20, of: 20 }, { by: 'o', uci: 'e7e5', key: 'fork' },
                { by: 'p', uci: 'g1f3', loss: 90, best: 200, of: 20, opp: FORK, key: { concept: 'fork', kind: 'missed', text: 'x', revealed: true } }] };
      var rec = R.fromGame(g, 'p1', { ended: 1 });
      assert.equal(JSON.stringify(rec.plies[1].key), JSON.stringify({ concept: 'fork', kind: 'missed', revealed: true, retry: false }));
      assert.ok(!rec.plies[0].key);
    },

    'stats: what happened at the next chance of the same pattern': function () {
      function ch(c, found, key) { var x = { opp: { concept: c, found: found } }; if (key) x.key = key; return x; }
      var recs = [
        { ended: 3, plies: [ch('fork', true), ch('pin', true)] },
        { ended: 1, plies: [ch('fork', false, { revealed: true }), ch('pin', false, {})] },
        { ended: 2, plies: [ch('skewer', true, {}), ch('pin', false, { retry: true })] }
      ];
      var s = KY.stats(recs);
      assert.equal(s.alerts, 3); assert.equal(s.found, 1); assert.equal(s.missed, 2); assert.equal(s.revealed, 1);
      // fork: revealed (game 1) → found (game 3). pin: missed, not revealed
      // (game 1) → next chance in game 2 (a retry, still counts as a chance, not found).
      assert.equal(JSON.stringify(s.next.revealed), '{"n":1,"found":1}');
      assert.equal(JSON.stringify(s.next.missed), '{"n":1,"found":0}');
      assert.equal(s.next.found.n, 0);
      var tot = KY.add(KY.stats([]), s);
      assert.equal(tot.alerts, 3); assert.equal(tot.next.revealed.found, 1);
      assert.ok(/3 key moments/.test(KY.line(s)), KY.line(s));
      assert.equal(KY.line(KY.stats([])), 'No key moments yet.');
    },

    'review: a coaching key moment is marked apart from the review highlights': function () {
      var rec = { start: E.START_FEN, player: E.WHITE, moves: ['e2e4'],
        plies: [{ i: 0, loss: 20, best: 900, bu: 'd2d4', opp: { concept: 'fork', found: false }, key: { concept: 'fork', kind: 'missed' } }] };
      var m = RV.moments(rec)[0];
      assert.ok(m.key && /^✦ Key moment: a fork$/.test(m.title), m.title);
      delete rec.plies[0].key;
      m = RV.moments(rec)[0];
      assert.ok(!m.key && /^Missed: a fork/.test(m.title), m.title);
    },

    'old records: a pin that was already there is dropped from review and the profile': function () {
      // Rd2-a2 slides along the rank it already pinned on (his game, 2026-12-16).
      var start = '6k1/1p3ppp/4bn2/1P2N3/8/PrB2P1P/3rBKP1/2R5 b - - 0 30';
      var rec = { v: 1, id: 'x', ended: 1, start: start, player: E.BLACK, moves: ['b3b2'], score: 0.5, result: '1/2-1/2', met: [],
        plies: [{ i: 0, loss: 220, best: 269, of: 30, bu: 'd2a2', opp: { concept: 'pin', difficulty: 1100, found: false, gain: 200 } }] };
      var mo = RV.moments(rec)[0];
      assert.ok(!mo || mo.kind !== 'chance', JSON.stringify(mo));
      var L = req ? require('../web/learner.js') : root.ChessLearner;
      var p = R.apply(L.newProfile('t'), rec);
      assert.ok(!(p.concepts || {}).pin, 'not counted: ' + JSON.stringify(p.concepts));
    },

    'review: a discovered attack shows the opened line and names its squares': function () {
      var rec = { start: 'r3k2r/ppp1qppp/3p4/2b1n1PP/1P1p1B2/P7/2P1R3/RN2KBN1 b - - 0 16', player: E.BLACK, moves: ['c5b6'],
        plies: [{ i: 0, loss: 40, best: 300, bu: 'd4d3', opp: { concept: 'discovered', found: false, detail: 'moving the pawn uncovered an attack on the knight' } }] };
      var m = RV.moments(rec)[0];
      assert.ok(/bishop on c5 onto the knight on g1 \(red\)/.test(m.text), m.text);
      var t = m.arrows.filter(function (a) { return a.kind === 'threat'; })[0];
      assert.ok(t && E.squareName(t.from) === 'c5' && E.squareName(t.to) === 'g1', JSON.stringify(m.arrows));
    },

    'review: a missed chance with a good move says the move was good': function () {
      var rec = { start: E.START_FEN, player: E.WHITE, moves: ['e2e4'],
        plies: [{ i: 0, loss: 20, best: 900, bu: 'd2d4', opp: { concept: 'fork', found: false } }] };
      var m = RV.moments(rec)[0];
      assert.ok(/a good move too/.test(m.text), m.text);
      rec.plies[0].loss = 400; rec.plies[0].best = 0;
      assert.ok(!/good move/.test(RV.moments(rec)[0].text));
    }
  };
  if (req) module.exports = api; else (root.TESTS = root.TESTS || {})['keys.test.js'] = api;
})(typeof window !== 'undefined' ? window : this);
