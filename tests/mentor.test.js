// Mentor and learner tests: the guardrails and the direction of every dial.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/search.js') : root.ChessSearch;
  var M = req ? require('../web/mentor.js') : root.ChessMentor;
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var assert = req ? require('./assert.js') : root.assert;

  var FAST = { searchNodes: 20000, searchDepth: 3 };

  var tests = {
    'rng is deterministic per seed': function () {
      var a = M.rng(42), b = M.rng(42);
      for (var i = 0; i < 5; i++) assert.equal(a(), b());
    },

    'chooses a legal move': function () {
      var pos = E.newGame();
      var r = M.chooseMove(pos, { strength: 800, rand: M.rng(1) }, FAST);
      assert.ok(E.fromUCI(pos, r.uci), 'legal: ' + r.uci);
    },

    'weaker strength means a flatter, more forgiving human prior': function () {
      assert.ok(M.temperatureFor(400) > M.temperatureFor(1200));
      assert.ok(M.temperatureFor(1200) > M.temperatureFor(2000));
    },

    'a strong opponent takes mate in one': function () {
      var pos = E.fromFEN('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
      var rand = M.rng(7);
      for (var i = 0; i < 10; i++) assert.equal(M.chooseMove(pos, { strength: 1800, rand: rand }, FAST).uci, 'd1d8');
    },

    'guardrail: a 1800 opponent never gives away more than its gift bound': function () {
      // Lots of ways to blunder the queen here.
      var pos = E.fromFEN('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
      var scored = S.scoreMoves(pos, { nodes: 40000, depth: 3 });
      var bound = M.interp(M.DEFAULTS.giftTable, 1800);
      var rand = M.rng(99);
      for (var i = 0; i < 40; i++) {
        var r = M.chooseMove(pos, { strength: 1800, rand: rand, scored: scored }, FAST);
        var s = scored.filter(function (x) { return x.uci === r.uci; })[0].score;
        assert.ok(scored[0].score - s <= bound, r.uci + ' gives away ' + (scored[0].score - s));
      }
    },

    'flow: a frustrated player meets an opponent that stops pressing': function () {
      // White (opponent) is a rook up and can win more material.
      var pos = E.fromFEN('r3k3/ppp2ppp/2n5/8/8/8/PPP2PPP/R2RK3 w - - 0 1');
      var scored = S.scoreMoves(pos, { nodes: 40000, depth: 3 });
      function avg(f) {
        var rand = M.rng(5), t = 0;
        for (var i = 0; i < 60; i++) {
          var r = M.chooseMove(pos, { strength: 1400, frustration: f, rand: rand, scored: scored }, FAST);
          t += scored.filter(function (x) { return x.uci === r.uci; })[0].score;
        }
        return t / 60;
      }
      var calm = avg(0), upset = avg(1);
      assert.ok(upset < calm, 'frustrated ' + upset.toFixed(0) + ' vs calm ' + calm.toFixed(0));
    },

    'frustration rises on a blunder and fades': function () {
      var f = M.updateFrustration(0, 900);
      assert.ok(f > 0.5, 'after blunder ' + f);
      var g = M.updateFrustration(f, 10);
      assert.ok(g < f);
      assert.equal(M.updateFrustration(0, 50), 0);
    },

    'learner: big losses lower the strength estimate, accurate play raises it': function () {
      var p = L.newProfile('A');
      var bad = p, good = p;
      for (var i = 0; i < 30; i++) {
        bad = L.recordMove(bad, { best: 0, score: -400, loss: 400, rank: 5, of: 20 });
        good = L.recordMove(good, { best: 20, score: 20, loss: 0, rank: 0, of: 20 });
      }
      assert.ok(bad.strength < p.strength, 'bad ' + bad.strength);
      assert.ok(good.strength > p.strength, 'good ' + good.strength);
    },

    'learner: moves in decided positions and forced moves are ignored': function () {
      var p = L.newProfile('A');
      assert.equal(L.recordMove(p, { best: 1500, score: 0, loss: 1500, rank: 3, of: 20 }), p);
      assert.equal(L.recordMove(p, { best: 0, score: 0, loss: 0, rank: 0, of: 1 }), p);
    },

    'learner: winning streak makes the opponent stronger, losing streak weaker': function () {
      var w = L.newProfile('A'), l = w;
      for (var i = 0; i < 4; i++) { w = L.recordResult(w, 1); l = L.recordResult(l, 0); }
      assert.ok(L.opponentStrength(w) > L.opponentStrength(l));
      assert.ok(w.edge > 0 && l.edge < 0);
      assert.equal(L.losingStreak(l), 4);
    },

    'learner: profile survives JSON': function () {
      var p = L.recordResult(L.newProfile('Kid'), 0.5);
      assert.equal(JSON.stringify(JSON.parse(JSON.stringify(p))), JSON.stringify(p));
    },

    'turn: scores the player move and returns a legal reply': function () {
      var T = req ? require('../web/turn.js') : root.GuavaTurn;
      var pos = E.newGame();
      var r = T.handle({ kind: 'reply', pos: pos, playerUci: 'e2e4', ctx: { strength: 900, frustration: 0, seed: 3 } });
      assert.ok(r.quality && typeof r.quality.loss === 'number');
      assert.ok(E.fromUCI(E.play(pos, 'e2e4'), r.opp.uci), 'legal reply ' + r.opp.uci);
      assert.ok(typeof r.seed === 'number');
    },

    'learner: finding a concept raises its rating, missing lowers it': function () {
      var p = L.newProfile('A');
      var up = L.recordOpportunity(p, 'fork', 900, true);
      var down = L.recordOpportunity(p, 'fork', 900, false);
      assert.ok(up.concepts.fork.r > down.concepts.fork.r);
      assert.equal(up.concepts.fork.seen, 1); assert.equal(up.concepts.fork.found, 1);
      assert.ok(L.findChance(up, 'fork', 900) > L.findChance(down, 'fork', 900));
      assert.ok(!p.concepts.fork, 'original untouched');
    },

    'turn: names a missed knight fork': function () {
      var T = req ? require('../web/turn.js') : root.GuavaTurn;
      var pos = E.fromFEN('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1');
      var scored = S.scoreMoves(pos, { depth: 3 });
      var o = T.opportunity(pos, scored, 'e1d2');
      assert.ok(o && o.concept === 'fork' && !o.found, JSON.stringify(o));
      assert.ok(T.opportunity(pos, scored, 'd5c7').found);
    },

    'learner: focus prefers concepts the player is nearly ready for': function () {
      var cat = { easy: { rating: 200 }, near: { rating: 800 }, hard: { rating: 2000 } };
      var p = L.newProfile('x'); // strength 800: "near" is a coin flip
      var rand = M.rng(9), n = { easy: 0, near: 0, hard: 0 };
      for (var i = 0; i < 300; i++) n[L.focusConcept(p, cat, rand, null)]++;
      assert.ok(n.near > n.easy * 2 && n.near > n.hard * 2, JSON.stringify(n));
      var m = { easy: 0, near: 0, hard: 0 };
      for (i = 0; i < 300; i++) m[L.focusConcept(p, cat, rand, 'near')]++;
      assert.ok(m.near < n.near, 'last focus is damped: ' + JSON.stringify(m));
    },

    'bait: a move that leaves a focus chance is preferred, within the gift bound': function () {
      var pos = E.fromFEN('r5k1/5ppp/8/8/8/2N4P/5PP1/6K1 b - - 0 1');
      var scored = S.scoreMoves(pos, { nodes: 20000, depth: 3 });
      // Stub: pretend Rd8 leaves the focus chance (300 cp).
      var bait = function (m) { return E.toUCI(m) === 'a8d8' ? 300 : 0; };
      var count = function (withBait) {
        var c = 0;
        for (var i = 0; i < 200; i++) {
          var r = M.chooseMove(pos, { strength: 1200, rand: M.rng(i), scored: scored, bait: withBait ? bait : null }, { baitCandidates: 40 });
          if (r.uci === 'a8d8') c++;
        }
        return c;
      };
      assert.ok(count(true) > count(false) * 1.5 + 5, 'bait raises the pick rate');
      // A bait outside baitMin..baitMax counts for nothing.
      var big = function (m) { return E.toUCI(m) === 'a8d8' ? 900 : 0; };
      var r = M.chooseMove(pos, { strength: 1200, rand: M.rng(1), scored: scored, bait: big });
      assert.equal(r.baited, 0);
      // The gift bound filters before the bait: at 2000 a free rook is never offered.
      for (var i = 0; i < 40; i++) {
        var r2 = M.chooseMove(pos, { strength: 2000, rand: M.rng(i), scored: scored, bait: function () { return 300; } });
        var x = scored.filter(function (s) { return s.uci === r2.uci; })[0];
        assert.ok(scored[0].score - x.score <= M.interp(M.DEFAULTS.giftTable, 2000), 'gift bound held: ' + r2.uci);
      }
    },

    'bait: turn.js finds the focus chance a move allows': function () {
      var T = req ? require('../web/turn.js') : root.GuavaTurn;
      var pos = E.fromFEN('r5k1/5ppp/8/8/8/2N4P/5PP1/6K1 b - - 0 1');
      var a4 = E.fromUCI(pos, 'a8a4'), a7 = E.fromUCI(pos, 'a8a7');
      assert.ok(T.baitFor(pos, 'hanging')(a4) >= 150, 'Ra4 leaves the rook loose to Nxa4');
      assert.equal(T.baitFor(pos, 'pin')(a4), 0, 'not a pin');
      assert.equal(T.baitFor(pos, 'hanging')(a7), 0, 'Ra7 leaves nothing');
      assert.equal(T.baitFor(pos, null), null);
    },

    'learner: shortlist ranks ready patterns first, no repeats, damps last game': function () {
      var cat = { a: { rating: 200 }, b: { rating: 800 }, c: { rating: 850 }, d: { rating: 2400 } };
      var p = L.newProfile('x'), rand = M.rng(3), head = { a: 0, b: 0, c: 0, d: 0 };
      for (var i = 0; i < 200; i++) {
        var s = L.shortlist(p, cat, rand, null);
        assert.equal(s.length, 4);
        assert.equal(s.slice().sort().join(''), 'abcd', 'each once');
        head[s[0]]++;
      }
      assert.ok(head.b + head.c > 3 * (head.a + head.d), JSON.stringify(head));
      assert.equal(L.shortlist(p, cat, rand, null, { shortlistSize: 2 }).length, 2);
      var damp = { b: 0 };
      for (i = 0; i < 200; i++) if (L.shortlist(p, cat, rand, ['b', 'c'])[0] === 'b') damp.b++;
      assert.ok(damp.b < head.b, 'met last game is damped');
    },

    'bait: any pattern on the list counts': function () {
      var T = req ? require('../web/turn.js') : root.GuavaTurn;
      var pos = E.fromFEN('r5k1/5ppp/8/8/8/2N4P/5PP1/6K1 b - - 0 1');
      var a4 = E.fromUCI(pos, 'a8a4');
      assert.ok(T.baitFor(pos, ['pin', 'hanging'])(a4) >= 150);
      assert.equal(T.baitFor(pos, ['pin', 'fork'])(a4), 0);
      assert.equal(T.baitFor(pos, []), null);
    },

    'learner: strength mapping round-trips': function () {
      [400, 1000, 1800].forEach(function (s) { assert.ok(Math.abs(L.strengthFor(L.acplFor(s)) - s) < 1e-6); });
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['mentor.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
