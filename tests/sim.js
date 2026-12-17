// Self-play simulator. Not part of `node tests/run.js` (it is slow); run:
//   node tests/sim.js calibrate        ACPL of synthetic players by strength
//   node tests/sim.js flow [games]     synthetic players vs the mentor
//   node tests/sim.js import [games]   imported games: profile moves by weight
//   node tests/sim.js bait [games]     teaching bait on vs off: how often the
//                                      player meets patterns on the shortlist
// Add --maia to give both sides the Maia-2 prior from ply 10 (slow: ~0.25 s a
// move; run one strength per process with --only=1500 to use every core).
// Add --book to open from the opening book (D66).
// Synthetic players use mentor.humanMove at a fixed "true" strength, so they
// are only as human as our prior. Results go in docs/SIMULATIONS.md.
'use strict';
var E = require('../web/engine.js');
var S = require('../web/search.js');
var M = require('../web/mentor.js');
var L = require('../web/learner.js');
var T = require('../web/turn.js');
var MA = require('../web/maia.js');

var args = process.argv.slice(2);
// --set=key:value,... overrides learner DEFAULTS for one run (comparing tunables).
args.filter(function (a) { return a.indexOf('--set=') === 0; }).forEach(function (a) {
  a.slice(6).split(',').forEach(function (kv) { var p = kv.split(':'); L.DEFAULTS[p[0]] = Number(p[1]); });
});
// --mset=key:value,... does the same for mentor DEFAULTS (bait tuning, D54).
args.filter(function (a) { return a.indexOf('--mset=') === 0; }).forEach(function (a) {
  a.slice(7).split(',').forEach(function (kv) { var p = kv.split(':'); M.DEFAULTS[p[0]] = Number(p[1]); });
});
// --bait-on: in the bait run, skip the bait-off comparison.
var BAIT_ON_ONLY = args.indexOf('--bait-on') >= 0;
var MAIA = null;
if (args.indexOf('--maia') >= 0) {
  var b = require('fs').readFileSync(require('path').join(__dirname, '../web/maia/maia2-rapid.q8.bin'));
  MAIA = MA.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
var onlyArg = args.filter(function (a) { return a.indexOf('--only=') === 0; })[0];
var ONLY = onlyArg ? onlyArg.slice(7).split(',').map(Number) : null;
function pick(list) { return ONLY ? ONLY : list; }
// --book: both sides play from the opening book while in it, and (with
// --maia) Maia-2 as soon as they leave it, as the game does (D66).
var BOOK = args.indexOf('--book') >= 0;
function priorCtx(pos, self, oppo) {
  var b = BOOK ? T.bookPrior(pos, { strength: self }) : null;
  return b ? { prior: b, book: true } : { prior: T.maiaPrior(pos, { strength: self, playerStrength: oppo }, MAIA, BOOK), book: false };
}
function prior(pos, self, oppo) { return priorCtx(pos, self, oppo).prior; }

var BUDGET = { searchNodes: 25000, searchDepth: 3 };
var MAX_PLIES = 160;

function score(pos, n) { return S.scoreMoves(pos, { nodes: n || BUDGET.searchNodes, depth: BUDGET.searchDepth }); }

// Plays one game. white/black are functions (pos, scored, lastMove) -> uci.
// onMove(colour, pos, scored, uci) sees every move. Returns 1 / 0.5 / 0 for White.
function playGame(white, black, onMove) {
  var pos = E.newGame(), last = null;
  for (var ply = 0; ply < MAX_PLIES; ply++) {
    var st = E.status(pos);
    if (st.over) return st.result === '1-0' ? 1 : st.result === '0-1' ? 0 : 0.5;
    var scored = score(pos);
    var side = pos.turn === E.WHITE ? white : black;
    var uci = side(pos, scored, last);
    if (onMove) onMove(pos.turn, pos, scored, uci);
    last = E.fromUCI(pos, uci);
    pos = E.play(pos, uci);
  }
  // Adjudicate long games by evaluation.
  var ev = score(pos)[0];
  var w = ev ? (pos.turn === E.WHITE ? ev.score : -ev.score) : 0;
  return w > 300 ? 1 : w < -300 ? 0 : 0.5;
}

function synthetic(strength, rand, oppStrength) {
  return function (pos, scored, last) {
    return M.humanMove(pos, strength, rand, { scored: scored, lastMove: last, prior: prior(pos, strength, oppStrength || strength) }).uci;
  };
}

function calibrate() {
  var rand = M.rng(12345);
  var rows = [];
  pick([300, 600, 900, 1200, 1500, 1800, 2100]).forEach(function (s) {
    var losses = [];
    for (var g = 0; g < 4; g++) {
      playGame(synthetic(s, rand), synthetic(s, rand), function (c, pos, scored, uci) {
        var q = L.moveQuality(scored, uci);
        if (q && Math.abs(q.best) <= L.DEFAULTS.decidedEval && q.of > 1) losses.push(Math.min(q.loss, L.DEFAULTS.lossCap));
      });
    }
    var acpl = losses.reduce(function (a, b) { return a + b; }, 0) / losses.length;
    rows.push([s, acpl]);
    console.log('strength ' + s + '  acpl ' + acpl.toFixed(1) + '  moves ' + losses.length + '  mapped ' + Math.round(L.strengthFor(acpl)));
  });
  // Least squares fit of ln(s) = ln(A) - acpl/B.
  var n = rows.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
  rows.forEach(function (r) { var x = r[1], y = Math.log(r[0]); sx += x; sy += y; sxx += x * x; sxy += x * y; });
  var slope = (n * sxy - sx * sy) / (n * sxx - sx * sx), icpt = (sy - slope * sx) / n;
  console.log('target acpl from learner curve: ' + rows.map(function (r) { return r[0] + '→' + L.acplFor(r[0]).toFixed(0); }).join(' '));
  console.log('fit: acplA = ' + Math.round(Math.exp(icpt)) + ', acplB = ' + Math.round(-1 / slope));
}

function flow(games) {
  games = games || 30;
  pick([500, 1000, 1500]).forEach(function (truth) {
    var rand = M.rng(truth * 7 + 1);
    var profile = L.newProfile('sim-' + truth);
    var scores = [];
    for (var g = 0; g < games; g++) {
      var playerWhite = g % 2 === 0;
      var oppStrength = L.opponentStrength(profile);
      var frustration = 0;
      var cruising = L.recentScore(profile) > profile.targetScore + 0.15;
      var player = synthetic(truth, rand, oppStrength);
      var mentor = function (pos, scored, last) {
        return M.chooseMove(pos, { strength: oppStrength, frustration: frustration, cruising: cruising, rand: rand, lastMove: last, scored: scored, prior: prior(pos, oppStrength, profile.strength) }).uci;
      };
      var playerColour = playerWhite ? E.WHITE : E.BLACK;
      var start = profile.strength;
      var r = playGame(playerWhite ? player : mentor, playerWhite ? mentor : player, function (c, pos, scored, uci) {
        if (c !== playerColour) return;
        var q = L.moveQuality(scored, uci);
        profile = L.recordMove(profile, q);
        if (q) frustration = M.updateFrustration(frustration, q.loss);
      });
      profile = L.capGame(profile, start);   // as records.apply does (D50)
      var s = playerWhite ? r : 1 - r;
      scores.push(s);
      profile = L.recordResult(profile, s);
    }
    var last = scores.slice(-Math.floor(games / 2));
    var avg = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    console.log('true ' + truth + ': estimate ' + profile.strength + ', edge ' + profile.edge +
      ', score all ' + avg(scores).toFixed(2) + ', second half ' + avg(last).toFixed(2) +
      '  [' + scores.map(function (x) { return x === 1 ? 'W' : x === 0 ? 'L' : 'D'; }).join('') + ']');
  });
}

// Same players, same seeds, bait on and off. Counts the player's chances
// (turn.js opportunity) whose pattern was on the game's shortlist (D31).
// SIM_OPTS='{"learner":{"shortlistSize":4},"mentor":{"wBait":4.5,"baitMs":3000}}'
// overrides config for the bait sim only (D61 experiments).
var SIM_OPTS = JSON.parse(process.env.SIM_OPTS || '{}');
var BAIT_W = SIM_OPTS.mentor && SIM_OPTS.mentor.wBait != null ? SIM_OPTS.mentor.wBait : M.DEFAULTS.wBait;
function bait(games) {
  games = games || 16;
  var C = require('../web/concepts.js');
  pick([800, 1200]).forEach(function (truth) {
    (BAIT_ON_ONLY ? [BAIT_W] : [0, BAIT_W]).forEach(function (wBait) {
      var baitLoss = [], oppMs = 0, oppMoves = 0;
      var rand = M.rng(truth * 13 + 5);
      var profile = L.newProfile('sim-' + truth);
      var lastMet = null, scores = [], listFound = 0, listHits = 0, distinct = 0, games2 = 0, chances = 0, found = 0, baitPicks = 0;
      for (var g = 0; g < games; g++) {
        var playerWhite = g % 2 === 0;
        var oppStrength = L.opponentStrength(profile);
        var list = L.shortlist(profile, C.CONCEPTS, rand, lastMet, Object.assign(process.env.SIM_REACH === '0' ? { reachGames: 0 } : {}, SIM_OPTS.learner));
        var met = [];
        var frustration = 0;
        var cruising = L.recentScore(profile) > profile.targetScore + 0.15;
        var player = synthetic(truth, rand, oppStrength);
        var mentor = function (pos, scored, last) {
          var want = met.length >= M.DEFAULTS.chancesPerGame ? null : list.filter(function (k) { return met.indexOf(k) < 0; });
          var t0 = Date.now(), pc = priorCtx(pos, oppStrength, profile.strength);
          var r = M.chooseMove(pos, { strength: oppStrength, frustration: frustration, cruising: cruising, rand: rand, lastMove: last, scored: scored,
            prior: pc.prior, book: pc.book, bait: T.baitFor(pos, want, process.env.SIM_EDGE === '0' ? null : { rating: profile.strength }) }, Object.assign({}, SIM_OPTS.mentor, { wBait: wBait }));
          oppMs += Date.now() - t0; oppMoves++;
          if (r.why === 'bait') {
            baitPicks++;
            var chosen = scored.filter(function (x) { return x.uci === r.uci; })[0];
            if (!S.isMateScore(scored[0].score)) baitLoss.push(scored[0].score - chosen.score);
          }
          return r.uci;
        };
        var playerColour = playerWhite ? E.WHITE : E.BLACK;
        var lastCap = null;
        var r = playGame(playerWhite ? player : mentor, playerWhite ? mentor : player, function (c, pos, scored, uci) {
          var cap = lastCap;
          lastCap = T.captureSquare(pos, uci);
          if (c !== playerColour) return;
          var q = L.moveQuality(scored, uci);
          profile = L.recordMove(profile, q);
          if (q) frustration = M.updateFrustration(frustration, q.loss);
          var o = T.opportunity(pos, scored, uci, cap);
          if (o) {
            chances++; if (o.found) found++;
            profile = L.recordOpportunity(profile, o.concept, o.difficulty, o.found);
            if (list.indexOf(o.concept) >= 0) { listHits++; if (o.found) listFound++; if (met.indexOf(o.concept) < 0) met.push(o.concept); }
          }
        });
        distinct += met.length;
        if (process.env.SIM_DEBUG) console.error('game ' + g + ' list ' + list.join(',') + ' met ' + met.join(','));
        if (met.length >= 2) games2++;
        lastMet = met.length ? met.slice() : null;
        var sc = playerWhite ? r : 1 - r;
        scores.push(sc);
        profile = L.recordResult(profile, sc);
      }
      var avg = scores.reduce(function (a, b) { return a + b; }, 0) / scores.length;
      console.log('true ' + truth + ' wBait ' + wBait + ': shortlist chances ' + listHits + ' (found ' + listFound + '), distinct patterns met ' + (distinct / games).toFixed(2) +
        ' a game, games with 2+ ' + games2 + '/' + games + ', all chances ' + chances + ', found ' + found + ', bait picks ' + baitPicks +
        ', score ' + avg.toFixed(2) + ', edge ' + profile.edge +
        ', bait cost median ' + (baitLoss.length ? baitLoss.sort(function (a, b) { return a - b; })[baitLoss.length >> 1] : '-') +
        ' max ' + (baitLoss.length ? Math.max.apply(null, baitLoss) : '-') + ' cp, opponent move ' + Math.round(oppMs / oppMoves) + ' ms');
    });
  });
}

// Principles and defence (D34): how often each is observed per game, and
// how often followed, for synthetic players of a few strengths against an
// equal opponent. Checks the thresholds in mentor.js DEFAULTS.principles
// fire neither never nor on every move, and that stronger players follow
// principles more often.
function principles(games) {
  var P = require('../web/principles.js');
  console.log('principles: ' + games + ' games per strength');
  pick([600, 1200, 1800]).forEach(function (s) {
    var rand = M.rng(7 + s), tally = {}, moves = 0;
    for (var g = 0; g < games; g++) {
      var bot = synthetic(s, rand), pending = null;
      playGame(bot, bot, function (c, pos, scored, uci) {
        if (c !== E.WHITE) return;   // observe White's moves only
        moves++;
        var after = E.play(pos, uci);
        var reply = E.status(after).over ? null : score(after, 20000)[0];
        P.observe(pos, uci, scored, reply).forEach(function (o) {
          var t = tally[o.concept] = tally[o.concept] || { n: 0, f: 0 };
          t.n++; if (o.found) t.f++;
        });
      });
    }
    console.log('strength ' + s + ' (' + moves + ' moves): ' + Object.keys(tally).sort().map(function (k) {
      return k + ' ' + (tally[k].n / games).toFixed(1) + '/game ' + Math.round(100 * tally[k].f / tally[k].n) + '%';
    }).join(', '));
  });
}

// Imported games (D51): how much the profile moves on games played
// elsewhere, by externalWeight. A player who is `blitz` strong on the
// clock elsewhere and `own` strong here imports N games, then plays 8 here.
function imported(n) {
  var R = require('../web/records.js');
  function gamesAt(s, count, seed) {
    var rand = M.rng(seed), out = [];
    for (var g = 0; g < count; g++) {
      var bot = synthetic(s, rand), plies = [], i = 0;
      playGame(bot, bot, function (c, pos, scored, uci) {
        if (c === E.WHITE) { var q = L.moveQuality(scored, uci); if (q) plies.push({ i: i, loss: q.loss, best: q.best, of: q.of }); }
        i++;
      });
      out.push(plies);
    }
    return out;
  }
  var pairs = [[900, 1200], [1200, 1200]];
  pairs.forEach(function (pr) {
    var ext = gamesAt(pr[0], n, 11), own = gamesAt(pr[1], 8, 12);
    [0.25, 0.5, 1].forEach(function (w) {
      L.DEFAULTS.externalWeight = w;
      var p = L.newProfile('sim'), after = [], t = 0;
      ext.forEach(function (pl, k) { p = R.apply(p, { id: 'x' + k, ended: ++t, plies: pl, external: { site: 'sim' } }); });
      after.push(p.strength);
      own.forEach(function (pl, k) { p = R.apply(p, { id: 'g' + k, ended: ++t, plies: pl, score: 0.5, met: [] }); if (k === 1 || k === 7) after.push(p.strength); });
      console.log('elsewhere ' + pr[0] + ', here ' + pr[1] + ', weight ' + w + ': after ' + n + ' imported ' + after[0] + ', +2 here ' + after[1] + ', +8 here ' + after[2]);
    });
  });
  L.DEFAULTS.externalWeight = 0.5;
}

var cmd = args[0];
if (cmd === 'calibrate') calibrate();
else if (cmd === 'flow') flow(+args[1] || 30);
else if (cmd === 'bait') bait(+args[1] || 16);
else if (cmd === 'principles') principles(+args[1] || 6);
else if (cmd === 'import') imported(+args[1] || 20);
else console.log('usage: node tests/sim.js calibrate | flow [games] | bait [games] | principles [games]  [--maia] [--only=S,...]');
