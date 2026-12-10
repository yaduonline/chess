// Rerun only Guava's side of benchmark 1 with another search budget,
// reusing Stockfish's saved verdicts, to see whether a deeper review
// search would agree with Stockfish more often.
//
//   node tools/bench/rerate.js in-dir out-dir --nodes=600000 --depth=6 [--games=40] [--shard=0/4]
'use strict';
var fs = require('fs');
var path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), A = require(W + 'analysis.js'), T = require(W + 'turn.js');

var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var inDir = args[0], outDir = args[1], shard = opt('shard', '0/1').split('/').map(Number);
var BUDGET = { nodes: +opt('nodes', 600000), depth: +opt('depth', 6), multiPV: +opt('multipv', 0) }, maxGames = +opt('games', 40);
if (opt('hce', 0) === '1') S.setNeural(false);
var raw = S.scoreMoves, memo = { fen: null, r: null };
S.scoreMoves = function (pos, b) { var f = E.toFEN(pos); if (memo.fen !== f) memo = { fen: f, r: raw(pos, { nodes: BUDGET.nodes, depth: BUDGET.depth, multiPV: BUDGET.multiPV, exact: (b && b.exact) || [] }) }; return memo.r; };

fs.mkdirSync(outDir, { recursive: true });
var games = [];
fs.readdirSync(inDir).filter(function (f) { return /^games-\d+\.jsonl$/.test(f); }).sort().forEach(function (f) {
  fs.readFileSync(path.join(inDir, f), 'utf8').trim().split('\n').filter(Boolean).forEach(function (l) { games.push(JSON.parse(l)); });
});
games.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
games = games.slice(0, maxGames);
var outFile = path.join(outDir, 'games-' + shard[0] + '.jsonl');
games.forEach(function (g, gi) {
  if (gi % shard[1] !== shard[0]) return;
  var t0 = Date.now();
  g.plies.forEach(function (p) {
    var pos = E.fromFEN(p.fen), ours = A.ply(pos, p.uci, BUDGET);
    if (p.uci && !p.over) { var o = T.opportunity(pos, S.scoreMoves(pos), p.uci); if (o) ours.opp = { concept: o.concept, found: o.found, gain: o.gain }; }
    p.ours = ours;
  });
  fs.appendFileSync(outFile, JSON.stringify(g) + '\n');
  console.error('game ' + gi + ' ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
});
