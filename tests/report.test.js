// Report card (web/report.js): rating with a range, phase scores, skills,
// the brain's reasons in words, and evidence, all from game records.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var R = req ? require('../web/records.js') : root.ChessRecords;
  var Rep = req ? require('../web/report.js') : root.ChessReport;
  var assert = req ? require('./assert.js') : root.assert;

  // A real 40-ply game (Ruy Lopez into an endgame-ish position is not
  // needed: phases come from move numbers and material).
  var MOVES = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6 d2b3 a6a5 c1e3 a5a4 b3d2 c8d7 a1c1 c7b7 d2f1 f8c8 f1g3 c6b4 c2b1 a8a5'.split(' ');

  function record(pid, n, opts) {
    opts = opts || {};
    var plies = [];
    for (var i = 0; i < MOVES.length; i += 2) {
      var opening = i < 20;
      var p = { i: i, loss: opening ? (opts.openLoss || 20) : (opts.midLoss || 80), best: 30, of: 5 };
      if (i === 24 && opts.fork != null) p.opp = { concept: 'fork', difficulty: 900, found: opts.fork, gain: 300 };
      if (i === 4) p.prin = [{ concept: 'develop', difficulty: 750, found: false, detail: '3 pieces were still at home' }];
      plies.push(p);
    }
    return { v: 1, id: 'r' + n, profile: pid, started: n, ended: 1000 + n, device: 'Mac', start: E.START_FEN, moves: MOVES.slice(), player: 0, strength: 900,
             shortlist: ['fork', 'pin'], why: { fork: { rating: 850, difficulty: 900, chance: 0.43, seen: 4, found: 2 } }, met: opts.fork != null ? ['fork'] : [],
             result: '1-0', reason: 'checkmate', score: 1, abandoned: false, plies: plies, bait: [23] };
  }

  var tests = {
    'your level in another site\'s terms, from your imported games (D74)': function () {
      assert.equal(Rep.speedOf('180+2'), 'blitz'); assert.equal(Rep.speedOf('60+0'), 'bullet');
      assert.equal(Rep.speedOf('600+5'), 'rapid'); assert.equal(Rep.speedOf('1/86400'), 'daily'); assert.equal(Rep.speedOf('3600'), 'classical');
      var recs = [];
      for (var n = 0; n < 6; n++) { var r = record('p', n); r.external = { site: 'lichess', whiteElo: 1600 + n * 4, blackElo: 1500, timeControl: '180+2' }; recs.push(r); }
      for (n = 6; n < 9; n++) { r = record('p', n); r.external = { site: 'chess.com', whiteElo: 1300, blackElo: 1300, timeControl: '600' }; recs.push(r); }
      for (n = 9; n < 15; n++) recs.push(record('p', n));
      var c = Rep.calibrate({ id: 'p' }, recs);
      assert.equal(c.length, 1, 'chess.com has too few games to translate');
      var g = c[0];
      assert.equal(g.site, 'lichess'); assert.equal(g.speed, 'blitz'); assert.equal(g.games, 6);
      assert.equal(g.siteRating, 1610); assert.equal(g.latest, 1620);
      assert.equal(g.offset, g.siteRating - g.ours);
      var now = Rep.build({ id: 'p' }, recs).rating.value;
      assert.equal(g.equivalent, Math.round((now + g.offset) / 10) * 10);
    },

    'plan line names the shortlist and promises nothing (D52)': function () {
      assert.equal(Rep.planLine(['fork', 'pin', 'skewer']), 'This game, Guava steers toward a fork, a pin or a skewer. Watch for them.');
      assert.equal(Rep.planLine(['fork']), 'This game, Guava steers toward a fork. Watch for it.');
      assert.equal(Rep.planLine([]), '');
    },
    'recap: set up by the opponent, found or missed, or did not come up (D52)': function () {
      var rec = record('x', 1, { fork: true });
      var r = Rep.recap(rec);
      assert.equal(r.length, 2);
      assert.equal(r[0].id, 'fork');
      assert.equal(r[0].chances, 1);
      assert.equal(r[0].setUp, 1);   // bait on ply 23, chance on ply 24
      assert.equal(r[0].sentence, 'A fork: Guava set one up on move 13, and you found it.');
      assert.equal(r[1].sentence, 'A pin: did not come up this game.');
      var missed = record('x', 2, { fork: false }); missed.bait = [];
      assert.equal(Rep.recap(missed)[0].sentence, 'A fork: one came up on move 13. You missed it this time.');
      var two = record('x', 3, { fork: true });
      two.plies[14].opp = { concept: 'fork', difficulty: 900, found: false, gain: 250 };
      assert.equal(Rep.recap(two)[0].sentence, 'A fork: came up on moves 13 and 15 (Guava set up 1); you found 1 of 2.');
      assert.equal(Rep.recap({ shortlist: [] }).length, 0);
    },
    'recap: short label and detail for the end card rows': function () {
      var r = Rep.recap(record('x', 1, { fork: true }));
      assert.equal(r[0].label, 'Fork');
      assert.equal(r[0].detail, 'Found, move 13');
      assert.equal(r[1].label, 'Pin');
      assert.equal(r[1].detail, '');
      var missed = record('x', 2, { fork: false });
      assert.equal(Rep.recap(missed)[0].detail, 'Missed, move 13');
      var two = record('x', 3, { fork: true });
      two.plies[14].opp = { concept: 'fork', difficulty: 900, found: false, gain: 250 };
      assert.equal(Rep.recap(two)[0].detail, 'Found 1 of 2, moves 13, 15');
      two.plies.forEach(function (x) { if (x.opp) x.opp.found = false; });
      assert.equal(Rep.recap(two)[0].detail, 'Missed, moves 13, 15');
    },
    'phases: opening by move number, endgame by material': function () {
      assert.equal(Rep.phaseOf(E.fromFEN(E.START_FEN)), 'opening');
      assert.equal(Rep.phaseOf(E.fromFEN('r1bq1rk1/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 w - - 0 12')), 'middlegame');
      assert.equal(Rep.phaseOf(E.fromFEN('8/5pk1/6p1/8/8/6P1/3R1PK1/8 w - - 0 40')), 'endgame');
    },
    'too few games: no rating, no phase scores yet': function () {
      var p = L.newProfile('A');
      var rep = Rep.build(p, [record(p.id, 1)]);
      assert.equal(rep.rating, null);
      assert.equal(rep.phases[0].score, null);
      assert.equal(rep.games, 1);
    },
    'accurate openings and sloppy middlegames show in the phases': function () {
      var p = L.newProfile('A'), recs = [];
      for (var n = 0; n < 6; n++) { recs.push(record(p.id, n, { openLoss: 15, midLoss: 90 + n * 5, fork: n % 2 === 0 })); p = R.apply(p, recs[n]); }
      var rep = Rep.build(p, recs);
      assert.ok(rep.rating && rep.rating.low <= rep.rating.value && rep.rating.value <= rep.rating.high, JSON.stringify(rep.rating));
      var o = rep.phases[0], m = rep.phases[1];
      assert.ok(o.score > 5 && m.score < 5, o.score + ' / ' + m.score);
      assert.ok(o.plays > m.plays, 'openings play like a stronger player');
      var fork = rep.skills.filter(function (s) { return s.id === 'fork'; })[0];
      assert.equal(fork.seen, 6); assert.equal(fork.found, 3);
      var dev = rep.skills.filter(function (s) { return s.id === 'develop'; })[0];
      assert.equal(dev.found, 0);
      assert.ok(/found 2 of 4 chances/.test(rep.working[0].sentence), rep.working[0].sentence);
      assert.ok(/move 13/.test(rep.working[0].sentence), rep.working[0].sentence);
      assert.equal(rep.evidence[0].id, 'r5', 'newest game first');
      assert.ok(rep.evidence[0].moments.some(function (x) { return x.kind === 'principle' && x.move === 3; }));
    },
    'only this player\'s finished games count': function () {
      var p = L.newProfile('A');
      var other = record('someone-else', 1), gone = record(p.id, 2); gone.abandoned = true;
      assert.equal(Rep.build(p, [other, gone]).games, 0);
    },
    'level history: one point per finished game once there are enough moves, the last equals the card (D55)': function () {
      var p = L.newProfile('A'); p.id = 'pA';
      var recs = [];
      for (var n = 1; n <= 40; n++) recs.push(record(p.id, n, { midLoss: n < 20 ? 150 : 40 }));
      var gone = record(p.id, 99); gone.abandoned = true; recs.push(gone);
      var h = Rep.history(p, recs);
      // 20 counted moves a game, 30 needed: the first estimate is after game 2.
      assert.equal(h[0].n, 2);
      assert.equal(h.length, 39);
      var last = h[h.length - 1], card = Rep.build(p, recs).rating;
      assert.equal(last.value, card.value); assert.equal(last.low, card.low); assert.equal(last.high, card.high);
      assert.ok(last.value > h[10].value, 'fewer losses later: the level rises (' + h[10].value + ' → ' + last.value + ')');
      h.forEach(function (x) { assert.ok(x.low <= x.value && x.value <= x.high, 'range holds the value'); });
    },
    'level graph is SVG with a band, a line and the range, and nothing for one point (D55)': function () {
      var pts = [{ n: 2, value: 800, low: 700, high: 900 }, { n: 3, value: 850, low: 760, high: 940 }, { n: 4, value: 900, low: 820, high: 980 }];
      var svg = Rep.chart(pts);
      assert.ok(/^<svg class="elo-chart"/.test(svg) && /<\/svg>$/.test(svg));
      assert.ok(svg.indexOf('elo-band') > 0 && svg.indexOf('elo-line') > 0 && svg.indexOf('elo-dot') > 0);
      assert.ok(svg.indexOf('game 2') > 0 && svg.indexOf('game 4') > 0, 'x axis labelled by game number');
      assert.ok(!/NaN|undefined/.test(svg), 'no NaN');
      assert.equal(Rep.chart(pts.slice(0, 1)), '');
      assert.ok(!/NaN/.test(Rep.chart([{ n: 1, value: 800, low: 800, high: 800 }, { n: 2, value: 800, low: 800, high: 800 }])), 'flat line');
    },
    'your games: every game newest first, unfinished ones the player moved in, imports apart': function () {
      var a = record('p1', 1), b = record('p1', 2, { fork: true }), c = record('p1', 3), d = record('p1', 4), e = record('p2', 5);
      c.abandoned = true; c.result = null; c.reason = 'abandoned'; c.score = null;
      d.abandoned = true; d.moves = []; d.reason = 'abandoned';
      b.result = '1-0'; b.score = 1; b.reason = 'checkmate';
      a.external = { site: 'lichess', white: 'me', black: 'Magnus' };
      var list = Rep.games({ id: 'p1' }, [a, b, c, d, e]);
      assert.equal(list.map(function (g) { return g.id; }).join(' '), 'r3 r2 r1');
      assert.equal(list[0].outcome, 'Unfinished'); assert.equal(list[0].how, '');
      assert.equal(list[1].outcome, 'Won'); assert.equal(list[1].how, 'checkmate');
      assert.equal(list[1].found, 1); assert.equal(list[1].missed, 0);
      assert.equal(list[1].opponent, 'Guava'); assert.equal(list[2].opponent, 'Magnus');
      assert.equal(list[2].site, 'lichess'); assert.equal(list[1].color, 'white'); assert.equal(list[1].moves, 20);
      assert.equal(Rep.games({ id: 'p1' }, [a, b, c], 'imported').length, 1);
      assert.equal(Rep.games({ id: 'p1' }, [a, b, c], 'here').length, 2);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['report.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
