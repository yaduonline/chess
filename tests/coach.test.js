// The coach (D67): leaks ranked by what they cost and how learnable they
// are, a focus that moves through See it / Practise / Prove it at the
// player's pace, and a 5-7 moment game recap.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var CO = req ? require('../web/coach.js') : root.ChessCoach;
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var assert = req ? require('./assert.js') : root.assert;

  var t = 1000;
  function rec(plies, extra) {
    var r = { v: 1, id: 'r' + (t++), profile: 'p', ended: t, start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: [], player: 0, plies: plies || [], shortlist: [] };
    if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
    return r;
  }
  function chance(i, concept, found, gain, extra) {
    var x = { i: i, loss: found ? 0 : 50, best: 0, of: 20, opp: { concept: concept, found: found, gain: gain || 300 } };
    if (extra) Object.keys(extra).forEach(function (k) { x[k] = extra[k]; });
    return x;
  }
  function profile() { var p = L.newProfile('t'); p.id = 'p'; p.strength = 1000; return p; }

  var api = {
    'leaks rank by points lost, not just by count': function () {
      var recs = [];
      for (var g = 0; g < 4; g++) recs.push(rec([chance(10, 'fork', false, 400), chance(20, 'pin', false, 80), chance(30, 'pin', false, 80)]));
      var l = CO.leaks(profile(), recs);
      assert.equal(l[0].id, 'fork', 'a fork worth 4 points beats two small pins');
      assert.ok(l[0].cost > 0.2 && l[0].cost < 1, 'cost in points per game: ' + l[0].cost);
      assert.ok(l[0].evidence.length && l[0].evidence[0].rec, 'evidence points at a game');
    },

    'careless moves with no named cause count as not walking into tactics': function () {
      var recs = [rec([{ i: 10, loss: 400, best: 0, of: 20 }]), rec([{ i: 12, loss: 300, best: 50, of: 20 }])];
      var l = CO.leaks(profile(), recs);
      assert.equal(l[0].id, 'blunder-check');
      assert.equal(l[0].missed, 2);
    },

    'decided positions and imported games weigh less': function () {
      var recs = [rec([{ i: 10, loss: 400, best: 2000, of: 20 }])];
      assert.equal(CO.leaks(profile(), recs).length, 0, 'a loss in a decided game is not a leak');
      var a = CO.leaks(profile(), [rec([chance(10, 'fork', false, 400)]), rec([chance(10, 'fork', false, 400)])])[0];
      var b = CO.leaks(profile(), [rec([chance(10, 'fork', false, 400)], { external: { site: 'lichess' } }), rec([chance(10, 'fork', false, 400)], { external: { site: 'lichess' } })])[0];
      assert.equal(a.cost, b.cost, 'cost is per weighted game');
      assert.ok(b.chances < a.chances);
    },

    'strengths need a good share of enough chances': function () {
      var recs = [rec([chance(10, 'fork', true), chance(12, 'fork', true), chance(14, 'fork', true), chance(16, 'pin', true)])];
      var s = CO.strengths(profile(), recs);
      assert.equal(s.length, 1); assert.equal(s[0].id, 'fork');
    },

    'a focus moves from see to practise to prove to done at the player\'s pace': function () {
      var p = profile(), recs = [rec([], { coach: { focus: 'fork' } })];
      assert.equal(CO.path(p, recs).stage, 'see');
      recs.push(rec([], { coach: { focus: 'fork', seen: true } }));
      assert.equal(CO.path(p, recs).stage, 'practise');
      // Three finds in one evening: practice done in one game.
      recs.push(rec([chance(10, 'fork', true), chance(20, 'fork', true), chance(30, 'fork', true)], { coach: { focus: 'fork' } }));
      var s = CO.path(p, recs);
      assert.equal(s.stage, 'prove'); assert.equal(s.prove.gapLeft, CO.CFG.proveGap);
      // Finds right after practice do not prove anything yet.
      recs.push(rec([chance(10, 'fork', true)], { coach: { focus: 'fork' } }));
      assert.equal(CO.path(p, recs).prove.found, 0);
      for (var g = 0; g < CO.CFG.proveGap; g++) recs.push(rec([], { coach: { focus: 'fork' } }));
      // A hinted find does not prove it either.
      recs.push(rec([chance(10, 'fork', true, 300, { hint: 2 })], { coach: { focus: 'fork' } }));
      assert.equal(CO.path(p, recs).prove.found, 0);
      for (g = 0; g < CO.CFG.proveNeed; g++) recs.push(rec([chance(10, 'fork', true)], { coach: { focus: 'fork' } }));
      var done = CO.path(p, recs);
      assert.equal(done.focus, null);
      assert.equal(done.done.length, 1); assert.equal(done.done[0].id, 'fork');
    },

    'replays count for practice but not for proof': function () {
      var p = profile(), recs = [rec([], { coach: { focus: 'pin', seen: true } })];
      for (var k = 0; k < 3; k++) recs.push(rec([chance(5, 'pin', true)], { replay: { from: 'x', i: 5 }, coach: { focus: 'pin' } }));
      assert.equal(CO.path(p, recs).stage, 'prove');
      for (k = 0; k < 8; k++) recs.push(rec([chance(5, 'pin', true)], { replay: { from: 'x', i: 5 }, coach: { focus: 'pin' } }));
      assert.equal(CO.path(p, recs).prove.found, 0);
    },

    'a stalled focus is flagged, and plan keeps or replaces the focus': function () {
      var p = profile(), recs = [rec([], { coach: { focus: 'skewer', seen: true } })];
      for (var g = 0; g < CO.CFG.stallGames; g++) recs.push(rec([chance(10, 'skewer', false)], { coach: { focus: 'skewer' } }));
      assert.ok(CO.path(p, recs).stalled);
      assert.equal(CO.plan(p, recs).focus, 'skewer');
      assert.ok(CO.plan(p, recs, { skip: ['skewer'] }).focus !== 'skewer', 'a swap picks another');
    },

    'with no games the plan starts from the most ready pattern': function () {
      var pl = CO.plan(profile(), []);
      assert.ok(pl.focus); assert.equal(pl.reason, 'start');
    },

    'a finished focus rests before it can come back': function () {
      var p = profile(), recs = [rec([], { coach: { focus: 'fork', seen: true } }), rec([chance(1, 'fork', true), chance(2, 'fork', true), chance(3, 'fork', true)], { coach: { focus: 'fork' } })];
      for (var g = 0; g < 3; g++) recs.push(rec([], { coach: { focus: 'fork' } }));
      for (g = 0; g < 3; g++) recs.push(rec([chance(10, 'fork', true)], { coach: { focus: 'fork' } }));
      // Missed again later: still done, and it leaks, but it rests first.
      for (g = 0; g < 2; g++) recs.push(rec([chance(20, 'fork', false, 500)], { coach: { focus: 'fork' } }));
      var pt = CO.path(p, recs);
      assert.equal(pt.focus, null, 'done');
      assert.ok(CO.plan(p, recs).focus !== 'fork', 'rested');
    },

    'the recap keeps 3 to 7 moments in move order, key moments first': function () {
      // A real game record shape: moves from the start.
      var moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7', 'd1f3', 'f7e6', 'b1c3', 'c6b4', 'a2a3', 'b4c2', 'e1d1', 'c2a1'];
      var plies = [];
      for (var i = 0; i < moves.length; i += 2) plies.push({ i: i, loss: 200 + i * 10, best: 0, of: 20, bu: moves[i] === 'a2a3' ? 'c3d5' : 'd2d4' });
      plies[3].opp = { concept: 'fork', found: false, gain: 300 }; plies[3].key = { concept: 'fork', kind: 'missed' };
      var r = rec(plies, { moves: moves });
      var list = CO.recap(r);
      assert.ok(list.length >= 3 && list.length <= 7, 'length ' + list.length);
      for (var k = 1; k < list.length; k++) assert.ok(list[k].i > list[k - 1].i, 'move order');
      assert.ok(list.some(function (m) { return m.i === plies[3].i; }), 'the key moment is in');
      list.forEach(function (m) { assert.ok(!/\((green|orange|red)\)/.test(m.say), 'voice text has no colour marks: ' + m.say); });
    },

    'replays come back after 2, 5 and 10 more games, counted in games': function () {
      var p = profile(), recs = [rec([chance(10, 'fork', false, 400, { bu: 'g1f3' })], { coach: { focus: 'fork' } })];
      var q = CO.replays(p, recs);
      assert.equal(q.length, 1); assert.ok(!q[0].due); assert.equal(q[0].dueIn, 2);
      recs.push(rec([], { coach: { focus: 'fork' } })); recs.push(rec([], { coach: { focus: 'fork' } }));
      q = CO.replays(p, recs);
      assert.ok(q[0].due, 'due after two more games');
      var from = recs[0].id;
      // Passed: next gap is 5 games.
      recs.push(rec([chance(10, 'fork', true)], { replay: { from: from, i: 10, concept: 'fork', pass: true } }));
      q = CO.replays(p, recs);
      assert.equal(q[0].passes, 1); assert.equal(q[0].dueIn, 5);
      // A replay is not a game: it does not move the clock.
      for (var g = 0; g < 5; g++) recs.push(rec([], { coach: { focus: 'fork' } }));
      assert.ok(CO.replays(p, recs)[0].due);
      // Failed: back to the first gap.
      recs.push(rec([chance(10, 'fork', false)], { replay: { from: from, i: 10, concept: 'fork', pass: false } }));
      q = CO.replays(p, recs);
      assert.equal(q[0].passes, 0); assert.equal(q[0].dueIn, 2);
    },

    'a won position thrown away comes back as a replay too (D71)': function () {
      var p = profile(), recs = [];
      for (var g = 0; g < 3; g++) recs.push(rec([{ i: 40, loss: 600, best: 700, of: 20, bu: 'a1a8', prin: [{ concept: 'convert', found: false, difficulty: 1200, detail: 'let a winning position slip' }] }]));
      var l = CO.leaks(p, recs);
      assert.equal(l[0].id, 'convert', JSON.stringify(l.map(function (x) { return x.id; })));
      var q = CO.replays(p, recs);
      assert.ok(q.length >= 1 && q[0].concept === 'convert' && q[0].due, JSON.stringify(q[0]));
    },

    'the skill map places every tracked skill by family (D72)': function () {
      var recs = [];
      for (var g = 0; g < 4; g++) recs.push(rec([chance(10, 'fork', false, 400), chance(12, 'hanging', true), chance(14, 'hanging', true)]));
      var map = CO.skillMap(profile(), recs);
      var all = {}; map.forEach(function (f) { f.skills.forEach(function (s) { all[s.id] = s.state; }); });
      assert.equal(all.hanging, 'strong');
      assert.equal(all.fork, 'working');
      assert.equal(all.skewer, 'new');
      assert.equal(map[0].family, 'tactic');
    },

    'milestones are earned from records and say how far to go (D72)': function () {
      var recs = [rec([chance(10, 'fork', true)])];
      for (var g = 0; g < 9; g++) recs.push(rec([]));
      recs.push(rec([chance(0, 'fork', true)], { replay: { from: 'x', i: 1, concept: 'fork', pass: true } }));
      var m = {}; CO.milestones(profile(), recs).forEach(function (x) { m[x.id] = x; });
      assert.ok(m['game-1'].earned && m['games-10'].earned && !m['games-50'].earned);
      assert.equal(m['games-10'].at, recs[9].id, 'earned on the tenth game');
      assert.ok(m['find-1'].earned && m['replay-1'].earned);
      assert.equal(m['stars-10'].have, 4, 'stars: 1 + 1 + 2');
      assert.ok(!m['replay-learned'].earned);
    },

    'a finished focus is told back: before, during and the finds (D72)': function () {
      var recs = [rec([chance(5, 'fork', false), chance(6, 'fork', false)])];
      recs.push(rec([chance(5, 'fork', true, 300, { opp: { concept: 'fork', found: true, gain: 300, detail: 'knight fork' } })], { coach: { focus: 'fork', seen: true } }));
      recs.push(rec([chance(5, 'fork', true)], { coach: { focus: 'fork', seen: true } }));
      recs.push(rec([chance(5, 'pin', true)], { coach: { focus: 'pin' } }));
      var r = CO.focusRecap(profile(), recs, 'fork');
      assert.equal(r.before.chances, 2); assert.equal(r.before.found, 0);
      assert.equal(r.during.found, 2); assert.equal(r.games, 2);
      assert.equal(r.finds.length, 2); assert.equal(r.finds[0].detail, 'knight fork');
      assert.equal(CO.focusRecap(profile(), recs, 'skewer'), null);
    },

    'the recap video walks to each moment and holds to read it (D73)': function () {
      var lines = [{ at: 0, say: 'You won.' }, { at: 4, say: 'Move 3. A fork.' }, { at: 60, say: 'x' }, { at: 61, say: 'That is the recap.' }];
      var v = CO.videoPlan(lines);
      var walk = v.filter(function (s) { return s.line < 0; }).map(function (s) { return s.at; });
      assert.equal(walk.join(), '1,2,3', 'a beat per move up to the moment; a long gap jumps');
      var holds = v.filter(function (s) { return s.line >= 0; });
      assert.equal(holds.length, 4);
      assert.ok(holds[1].ms > CO.CFG.videoHoldMs && holds[1].ms <= CO.CFG.videoHoldMax);
      var total = v.reduce(function (a, s) { return a + s.ms; }, 0);
      assert.ok(total < 60000, 'a short video: ' + total);
    },

    'product numbers over players: funnel, focus, replays, finds before and after (D75)': function () {
      var a = [rec([chance(5, 'fork', false), chance(6, 'fork', false)], { profile: 'a' })];
      for (var g = 0; g < 8; g++) a.push(rec([chance(5, 'fork', true, 300, g === 1 ? { hint: 2 } : null)], { profile: 'a', coach: { focus: 'fork', seen: true } }));
      a.push(rec([chance(5, 'fork', true)], { profile: 'a', coach: { focus: 'pin' } }));
      a.push(rec([chance(5, 'fork', false)], { profile: 'a', replay: { from: 'x', i: 5, concept: 'fork', pass: false } }));
      var b = [rec([], { profile: 'b' })];
      var p = CO.product([{ identity: { id: 'a' }, records: a }, { identity: { id: 'b' }, records: b }, { identity: { id: 'c' }, records: [] }]);
      assert.equal(p.players, 2);
      assert.equal(p.funnel[2], 1); assert.equal(p.funnel[5], 1); assert.equal(p.funnel[10], 1);
      assert.equal(p.focus.players, 1); assert.equal(p.focus.playersFinished, 1); assert.equal(p.focus.finished, 1);
      assert.equal(p.replays.tries, 1); assert.equal(p.replays.passed, 0);
      assert.equal(p.hints.asked, 1);
      assert.equal(p.finds.before.chances, 2); assert.equal(p.finds.before.found, 0);
      assert.ok(p.finds.after.chances >= 1 && p.finds.after.found === p.finds.after.chances, JSON.stringify(p.finds));
      var lines = CO.productLines(p);
      assert.equal(lines.length, 4);
      assert.ok(/Played 2\+: 1/.test(lines[0]) && /before 0% \(0 of 2\)/.test(lines[3]), lines.join(' | '));
    },

    'three passes in a row retire a replay': function () {
      var p = profile(), recs = [rec([chance(10, 'fork', false, 400, { bu: 'g1f3' })], { coach: { focus: 'fork' } })], from = recs[0].id;
      for (var k = 0; k < 3; k++) recs.push(rec([], { replay: { from: from, i: 10, concept: 'fork', pass: true } }));
      assert.equal(CO.replays(p, recs).length, 0);
    },

    'a hinted first move does not pass a replay, and stars count unhinted finds': function () {
      assert.ok(!CO.replayPass({ plies: [chance(0, 'fork', true, 300, { hint: 1 })] }));
      assert.ok(CO.replayPass({ plies: [chance(0, 'fork', true)] }));
      assert.ok(CO.replayPass({ plies: [{ i: 0, loss: 20, best: 0 }] }), 'no clear chance after all: a sound move passes');
      var p = profile(), recs = [rec([chance(1, 'fork', true), chance(3, 'pin', true, 300, { hint: 2 })]),
        rec([chance(0, 'fork', true)], { replay: { from: 'x', i: 1, concept: 'fork', pass: true } })];
      assert.equal(CO.stars(p, recs), 4);
    },

    'say drops colour marks only': function () {
      assert.equal(CO.say('Nf7 (green) was a fork. You played h3 (orange).'), 'Nf7 was a fork. You played h3.');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.TESTS = root.TESTS || {})['coach.test.js'] = api;
})(typeof self !== 'undefined' ? self : this);
