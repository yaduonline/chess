// Learning gain: does steering (bait) give a learner more practice on its
// weak patterns than a plain humanlike bot of the same strength, and what
// does that buy under a stated learning model? Not part of `node tests/run.js`
// (slow). Run:  node tests/gain.js [games] [--only=800,1200] [--learn=30]
//
// The synthetic student (D54):
// - plays humanMove at a fixed true strength, except when its move could
//   be a named chance (turn.js opportunity on the best move): then it plays
//   the best move with its own hidden find chance for that pattern, else a
//   different humanlike move;
// - hidden find chance per pattern = logistic((skill - difficulty) / 400),
//   skill = true strength + a fixed per-pattern offset (-300..+200, seeded),
//   so each student has its own weak and strong patterns;
// - learns: each chance it meets (found or missed, then shown in the recap)
//   raises that pattern's skill by `--learn` Elo (default 30, a guess; the
//   exposure counts below do not depend on it).
// Both arms use the same seeds, the same adaptive strength, the same
// Maia-style prior and the same learner/shortlist; only wBait differs.
'use strict';
var E = require('../web/engine.js');
var S = require('../web/search.js');
var M = require('../web/mentor.js');
var L = require('../web/learner.js');
var T = require('../web/turn.js');
var C = require('../web/concepts.js');

var args = process.argv.slice(2);
var GAMES = +args.filter(function (a) { return /^\d+$/.test(a); })[0] || 20;
var onlyArg = args.filter(function (a) { return a.indexOf('--only=') === 0; })[0];
var STRENGTHS = onlyArg ? onlyArg.slice(7).split(',').map(Number) : [800, 1200];
var learnArg = args.filter(function (a) { return a.indexOf('--learn=') === 0; })[0];
var LEARN = learnArg ? +learnArg.slice(8) : 30;
var BUDGET = { nodes: 25000, depth: 3 };
var MAX_PLIES = 160;
var IDS = Object.keys(C.CONCEPTS);

function score(pos) { return S.scoreMoves(pos, BUDGET); }
function prior(pos, self, oppo) { return T.maiaPrior(pos, { strength: self, playerStrength: oppo }, null); }
function logistic(d) { return 1 / (1 + Math.pow(10, -d / 400)); }

function student(truth, seed) {
  var r = M.rng(seed), skill = {};
  IDS.forEach(function (k) { skill[k] = truth - 300 + Math.floor(r() * 500); });
  return {
    skill: skill,
    p: function (k) { return logistic(skill[k] - C.CONCEPTS[k].rating); },
    weakest: function (n) { return IDS.slice().sort(function (a, b) { return (skill[a] - C.CONCEPTS[a].rating) - (skill[b] - C.CONCEPTS[b].rating); }).slice(0, n); }
  };
}

function run(truth, wBait) {
  var rand = M.rng(truth * 31 + 7), pupil = student(truth, truth * 17 + 3);
  var weak = pupil.weakest(3), start = {};
  IDS.forEach(function (k) { start[k] = pupil.p(k); });
  var profile = L.newProfile('gain-' + truth), lastMet = null;
  var t = { listChances: 0, weakChances: 0, chances: 0, found: 0, baitPicks: 0, scores: [] };
  for (var g = 0; g < GAMES; g++) {
    var playerWhite = g % 2 === 0, colour = playerWhite ? E.WHITE : E.BLACK;
    var oppStrength = L.opponentStrength(profile), begin = profile.strength;
    var list = L.shortlist(profile, C.CONCEPTS, rand, lastMet), met = [];
    var frustration = 0, cruising = L.recentScore(profile) > profile.targetScore + 0.15;
    var pos = E.newGame(), last = null, lastCap = null, result = null;
    for (var ply = 0; ply < MAX_PLIES; ply++) {
      var st = E.status(pos);
      if (st.over) { result = st.result === '1-0' ? 1 : st.result === '0-1' ? 0 : 0.5; break; }
      var scored = score(pos), uci;
      if (pos.turn === colour) {
        var chance = T.opportunity(pos, scored, scored[0].uci, lastCap);
        if (chance && rand() < pupil.p(chance.concept)) uci = scored[0].uci;
        else {
          for (var k = 0; k < 6; k++) {
            uci = M.humanMove(pos, truth, rand, { scored: scored, lastMove: last, prior: prior(pos, truth, oppStrength) }).uci;
            if (!chance || uci !== scored[0].uci) break;
          }
        }
        var q = L.moveQuality(scored, uci);
        profile = L.recordMove(profile, q);
        if (q) frustration = M.updateFrustration(frustration, q.loss);
        var o = T.opportunity(pos, scored, uci, lastCap);
        if (o) {
          t.chances++; if (o.found) t.found++;
          profile = L.recordOpportunity(profile, o.concept, o.difficulty, o.found);
          pupil.skill[o.concept] += LEARN;
          if (list.indexOf(o.concept) >= 0) { t.listChances++; if (met.indexOf(o.concept) < 0) met.push(o.concept); }
          if (weak.indexOf(o.concept) >= 0) t.weakChances++;
        }
      } else {
        var want = met.length >= M.DEFAULTS.chancesPerGame ? null : list.filter(function (x) { return met.indexOf(x) < 0; });
        var r = M.chooseMove(pos, { strength: oppStrength, frustration: frustration, cruising: cruising, rand: rand, lastMove: last, scored: scored,
          prior: prior(pos, oppStrength, profile.strength), bait: T.baitFor(pos, want) }, { wBait: wBait });
        if (r.why === 'bait') t.baitPicks++;
        uci = r.uci;
      }
      lastCap = T.captureSquare(pos, uci);
      last = E.fromUCI(pos, uci);
      pos = E.play(pos, uci);
    }
    if (result === null) { var ev = score(pos)[0]; var w = ev ? (pos.turn === E.WHITE ? ev.score : -ev.score) : 0; result = w > 300 ? 1 : w < -300 ? 0 : 0.5; }
    profile = L.capGame(profile, begin);
    var sc = playerWhite ? result : 1 - result;
    t.scores.push(sc);
    profile = L.recordResult(profile, sc);
    lastMet = met.length ? met.slice() : null;
  }
  var gainWeak = weak.reduce(function (a, k) { return a + pupil.p(k) - start[k]; }, 0) / weak.length;
  var gainAll = IDS.reduce(function (a, k) { return a + pupil.p(k) - start[k]; }, 0) / IDS.length;
  return { t: t, weak: weak, gainWeak: gainWeak, gainAll: gainAll,
    score: t.scores.reduce(function (a, b) { return a + b; }, 0) / t.scores.length };
}

console.log('gain: ' + GAMES + ' games per arm, learn ' + LEARN + ' Elo per chance met, wBait ' + M.DEFAULTS.wBait);
STRENGTHS.forEach(function (truth) {
  [0, M.DEFAULTS.wBait].forEach(function (wBait) {
    var x = run(truth, wBait), t = x.t;
    console.log('true ' + truth + (wBait ? ' steered' : ' plain  ') +
      ': shortlist chances/game ' + (t.listChances / GAMES).toFixed(2) +
      ', chances on 3 weakest/game ' + (t.weakChances / GAMES).toFixed(2) + ' (' + x.weak.join(',') + ')' +
      ', all chances/game ' + (t.chances / GAMES).toFixed(2) + ', found ' + Math.round(100 * t.found / Math.max(1, t.chances)) + '%' +
      ', bait picks ' + t.baitPicks + ', find-chance gain on weakest +' + Math.round(100 * x.gainWeak) + ' pts' +
      ', all +' + Math.round(100 * x.gainAll) + ' pts, score ' + x.score.toFixed(2));
  });
});
