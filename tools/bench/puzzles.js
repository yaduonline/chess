// Benchmark 2: Guava's pattern detectors against the Lichess puzzle
// database (CC0, database.lichess.org), whose puzzles are tagged by theme.
//
//   node tools/bench/puzzles.js puzzles.csv out.json [--per=300] [--random=600]
//
// Takes up to `per` puzzles for each theme Guava has a detector for, plus
// `random` untagged-by-choice puzzles as a control, and for each puzzle:
//   - solve:   does Guava's search (the game's budget) pick the puzzle move?
//   - first:   ChessConcepts.explain() on the puzzle's first move (what the
//              game says when that move is the engine's best)
//   - line:    explain() on every move of the solution, as a set
//   - flagged: GuavaTurn.opportunity(), the game's own "a chance was here"
//              rule, with the solution as the player's move
'use strict';
var fs = require('fs');
var path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), C = require(W + 'concepts.js');
var M = require(W + 'mentor.js'), T = require(W + 'turn.js');

var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var per = +opt('per', 300), nRandom = +opt('random', 600), shard = opt('shard', '0/1').split('/').map(Number);
var BUDGET = T.analysisBudget(false);   // the game's budget for judging moves, untimed (D49)

// Guava concept → Lichess theme(s) that mean the same thing.
var MAP = {
  fork: ['fork'], pin: ['pin'], skewer: ['skewer'], hanging: ['hangingPiece'],
  discovered: ['discoveredAttack'], backrank: ['backRankMate'],
  mate: ['mate']
};
var SAMPLE_THEMES = ['fork', 'pin', 'skewer', 'hangingPiece', 'discoveredAttack', 'backRankMate', 'mateIn1', 'mateIn2'];

var rows = fs.readFileSync(args[0], 'utf8').trim().split('\n').slice(1).map(function (l) {
  var c = l.split(',');
  return { id: c[0], fen: c[1], moves: c[2].split(' '), rating: +c[3], themes: c[7].split(' ') };
});
// Deterministic sample: file order (Lichess ids are random), first N per theme.
var picked = {}, chosen = [];
SAMPLE_THEMES.forEach(function (t) {
  var n = 0;
  for (var i = 0; i < rows.length && n < per; i++) if (rows[i].themes.indexOf(t) >= 0) { if (!picked[rows[i].id]) { picked[rows[i].id] = 1; chosen.push(rows[i]); } n++; }
});
var stride = Math.floor(rows.length / nRandom), r0 = 7;
for (var j = 0; j < nRandom; j++) { var r = rows[r0 + j * stride]; if (r && !picked[r.id]) { picked[r.id] = 1; r.control = true; chosen.push(r); } }

var out = [], t0 = Date.now();
chosen.forEach(function (p, n) {
  if (n % shard[1] !== shard[0]) return;
  var pos = E.play(E.fromFEN(p.fen), p.moves[0]);
  var sol = p.moves[1], scored = S.scoreMoves(pos, BUDGET);
  var hit = scored.filter(function (x) { return x.uci === sol; })[0];
  var mateTheme = p.themes.indexOf('mate') >= 0;
  var solved = scored[0].uci === sol || (mateTheme && p.moves.length === 2 && S.isMateScore(scored[0].score) && scored[0].score > 0);
  var first = hit ? C.explain(pos, hit.move, hit.score) : null;
  var line = [], q = pos;
  for (var k = 1; k < p.moves.length; k += 2) {
    var sc = k === 1 ? scored : S.scoreMoves(q, BUDGET);
    var h = sc.filter(function (x) { return x.uci === p.moves[k]; })[0];
    var x = h ? C.explain(q, h.move, h.score) : null;
    if (x && line.indexOf(x.concept) < 0) line.push(x.concept);
    q = E.play(q, p.moves[k]);
    if (k + 1 < p.moves.length) q = E.play(q, p.moves[k + 1]);
  }
  var opp = T.opportunity(pos, scored, sol);
  out.push({ id: p.id, rating: p.rating, themes: p.themes, control: !!p.control, plies: p.moves.length - 1,
    solved: solved, guavaBest: scored[0].uci, first: first ? first.concept : null, line: line, flagged: opp ? opp.concept : null });
  if (n % 200 === 0) console.error(n + '/' + chosen.length + ' ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
});
fs.writeFileSync(args[1], JSON.stringify({ map: MAP, budget: BUDGET, puzzles: out }));
console.error('done', out.length);
