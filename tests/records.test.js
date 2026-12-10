// Game records (D28): a profile rebuilt from records equals the profile
// updated game by game, in any order of arrival, and old profiles migrate.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var R = req ? require('../web/records.js') : root.ChessRecords;
  var C = req ? require('../web/concepts.js') : root.ChessConcepts;
  var assert = req ? require('./assert.js') : root.assert;

  // A finished game as game.js keeps it.
  function game(n, score, opts) {
    opts = opts || {};
    var plies = [];
    for (var i = 0; i < 20; i++) {
      if (i % 2 === 0) {
        var x = { by: 'p', uci: 'e2e4', loss: (n * 37 + i * 11) % 160, best: 20, of: 5 };
        if (i === 6) x.opp = { concept: 'fork', difficulty: 900, found: n % 2 === 0, gain: 300 };
        plies.push(x);
      } else plies.push({ by: 'o', uci: 'e7e5', loss: 0, best: 0, bait: i === 5 || undefined });
    }
    return {
      id: 1000 + n, start: 'start', moves: plies.map(function (p) { return p.uci; }), plies: plies,
      player: 0, strength: 800, playerStrength: 800, shortlist: ['fork', 'pin'], met: n % 2 === 0 ? ['fork'] : [],
      over: opts.abandoned ? null : { result: score === 1 ? '1-0' : '0-1', reason: 'checkmate', score: score }
    };
  }

  function strip(p) { var q = JSON.parse(JSON.stringify(p)); return q; }

  var tests = {
    'rebuild from records equals the game-by-game profile, in any order': function () {
      var p = L.newProfile('Ana'), recs = [];
      for (var n = 0; n < 8; n++) {
        var r = R.fromGame(game(n, n % 3 === 0 ? 0 : 1, { abandoned: n === 5 }), p.id, { ended: 5000 + n * 10, id: 'g' + n });
        recs.push(r);
        p = R.apply(p, r);
      }
      var shuffled = [recs[3], recs[7], recs[0], recs[5], recs[1], recs[6], recs[2], recs[4]];
      var q = R.rebuild(R.identityOf(p), shuffled);
      assert.equal(JSON.stringify(strip(q)), JSON.stringify(strip(p)));
      assert.equal(q.games, 8);
      assert.ok(q.concepts.fork.seen === 7, 'abandoned game teaches nothing: ' + q.concepts.fork.seen);
      assert.equal(JSON.stringify(q.lastFocus), JSON.stringify(p.lastFocus));
    },

    'record keeps what the report card needs': function () {
      var r = R.fromGame(game(2, 1), 'pX', { ended: 1 });
      assert.equal(r.v, 1);
      assert.equal(r.plies.length, 10, 'player moves');
      assert.equal(r.plies[3].opp.concept, 'fork');
      assert.equal(JSON.stringify(r.bait), '[5]');
      assert.equal(r.moves.length, 20);
      assert.equal(r.shortlist.join(), 'fork,pin'); assert.equal(r.focus, 'fork'); assert.equal(r.met.join(), 'fork');
      assert.ok(!r.abandoned && r.score === 1);
      var a = R.fromGame(game(3, 0, { abandoned: true }), 'pX');
      assert.ok(a.abandoned && a.score === null && a.reason === 'abandoned');
    },

    'focusWhy explains the choice with numbers': function () {
      var p = L.newProfile('Ana');
      p = L.recordOpportunity(p, 'fork', 900, false);
      p = L.recordOpportunity(p, 'fork', 900, true);
      var w = R.focusWhy(p, 'fork', C.CONCEPTS);
      assert.equal(w.seen, 2); assert.equal(w.found, 1); assert.equal(w.difficulty, 900);
      assert.ok(w.chance > 0 && w.chance < 1);
      assert.equal(R.focusWhy(p, null, C.CONCEPTS), null);
      var all = R.whyAll(p, ['fork', 'pin', 'nope'], C.CONCEPTS);
      assert.equal(Object.keys(all).join(), 'fork,pin');
    },

    'old profiles keep their history as a base; new ones start clean': function () {
      var p = L.newProfile('Old');
      p = L.recordResult(L.recordMove(p, { best: 0, loss: 300, of: 4 }), 0);
      var m = R.migrate(p, false);
      assert.ok(m.base && m.base.games === 1);
      var q = R.rebuild(R.identityOf(m), []);
      assert.equal(q.strength, p.strength);
      assert.equal(q.games, 1);
      assert.equal(R.migrate(L.newProfile('New'), false).base, undefined);
    },

    'principles in a record fold into per-principle ratings': function () {
      var p = L.newProfile('P');
      var g = { id: 1, start: 'x', moves: ['d1h5'], player: 0, strength: 800, over: { result: '0-1', reason: 'resign', score: 0 },
                plies: [{ by: 'p', loss: 120, best: false, of: 5, prin: [{ concept: 'early-queen', difficulty: 800, found: false, detail: 'q' }, { concept: 'develop', difficulty: 750, found: false }] }] };
      var rec = R.fromGame(g, p.id, { id: 'pr', ended: 5 });
      assert.equal(rec.plies[0].prin.length, 2);
      var q = R.apply(p, rec);
      assert.equal(q.concepts['early-queen'].seen, 1);
      assert.equal(q.concepts['early-queen'].found, 0);
      assert.ok(q.concepts.develop.r < p.strength, 'a miss lowers the rating');
    },

    'records keep the engine move, slips and the game log for review and diagnosis': function () {
      var g = { id: 1, start: 'x', moves: ['e2e4', 'e7e5'], player: 0, strength: 800, over: { result: '1-0', reason: 'resign', score: 1 },
                diag: { v: 1, ua: 'iOS18 Safari18', ev: [{ t: 1, k: 'restart', why: 'stall' }], flags: ['restart'] },
                plies: [{ by: 'p', loss: 10, best: 20, of: 5, bestUci: 'd2d4', opp: { concept: 'fork', difficulty: 900, found: false, gain: 300, detail: 'Nd5 hits two' } }, { by: 'o', loss: 250 }] };
      var rec = R.fromGame(g, 'p', { id: 'x', ended: 2 });
      assert.equal(rec.plies[0].bu, 'd2d4');
      assert.equal(rec.plies[0].opp.detail, 'Nd5 hits two');
      assert.equal(rec.slips[0].i, 1);
      assert.equal(rec.diag.flags[0], 'restart');
      assert.ok(JSON.stringify(rec).length < 32 * 1024, 'fits the server limit');
    },

    'old records: chances in decided games and plain recaptures no longer count (D50)': function () {
      var E = req ? require('../web/engine.js') : root.ChessEngine;
      var fork = function (found, gain) { return { concept: 'fork', difficulty: 900, found: found, gain: gain }; };
      var rec = {
        v: 1, id: 'old', profile: 'p1', started: 1, ended: 2, start: E.START_FEN,
        moves: ['e2e4', 'd7d5', 'e4d5', 'd8d5', 'b1c3', 'd5a5'], player: 0, strength: 800,
        shortlist: ['fork'], met: ['fork'], result: '1-0', reason: 'resign', score: 1, abandoned: false,
        plies: [
          { i: 0, loss: 0, best: 900, of: 20, bu: 'e2e4', opp: fork(false, 200) },  // already +7: decided
          { i: 2, loss: 0, best: 100, of: 30, bu: 'e4d5', opp: fork(true, 300) },   // counts
          { i: 4, loss: 0, best: 100, of: 30, bu: 'c4d5', opp: fork(false, 300) }   // takes back on d5: a recapture
        ], bait: []
      };
      var p = L.newProfile('A'); p.id = 'p1';
      var q = R.apply(p, rec);
      assert.equal(q.concepts.fork.seen, 1);
      assert.equal(q.concepts.fork.found, 1);
      // A record whose only chance did not count leaves nothing as last focus.
      var rec2 = JSON.parse(JSON.stringify(rec)); rec2.plies = [rec.plies[0]];
      assert.ok(!R.apply(p, rec2).lastFocus);
    },

    'one game moves the strength estimate at most the per-game cap (D50)': function () {
      var plies = [];
      for (var i = 0; i < 80; i += 2) plies.push({ i: i, loss: 0, best: 30, of: 30 });
      var rec = { v: 1, id: 'g', profile: 'p1', ended: 3, moves: [], plies: plies, result: '1-0', score: 1, abandoned: false, shortlist: [], met: [] };
      var p = L.newProfile('A');
      assert.equal(R.apply(p, rec).strength, p.strength + L.DEFAULTS.gameStrengthCap);
    },

    'union merges two devices without duplicates': function () {
      var a = [{ id: 'x', ended: 2 }, { id: 'y', ended: 1 }], b = [{ id: 'y', ended: 1 }, { id: 'z', ended: 3 }];
      assert.equal(R.union(a, b).map(function (r) { return r.id; }).join(''), 'yxz');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['records.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
