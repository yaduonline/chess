// A reference point for benchmark 1: rate the same games with Stockfish
// itself at a low depth, in Guava's place. How often a weaker Stockfish
// agrees with depth-14 Stockfish shows how much of the disagreement is
// just the labels' fine margins, not a weak engine.
//
//   node tools/bench/ceiling.js in-dir out-dir --depth=8 [--shard=0/4]
// then: node tools/bench/report.js out-dir
'use strict';
var fs = require('fs'), path = require('path');
var U = require('./uci.js');
var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var inDir = args[0], outDir = args[1], depth = +opt('depth', 8), shard = opt('shard', '0/1').split('/').map(Number);
fs.mkdirSync(outDir, { recursive: true });
var games = [];
fs.readdirSync(inDir).filter(function (f) { return /^games-\d+\.jsonl$/.test(f); }).sort().forEach(function (f) {
  fs.readFileSync(path.join(inDir, f), 'utf8').trim().split('\n').filter(Boolean).forEach(function (l) { games.push(JSON.parse(l)); });
});
games.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
(async function () {
  var sf = new U.Engine({ threads: 1, hash: 16 });
  var outFile = path.join(outDir, 'games-' + shard[0] + '.jsonl');
  for (var gi = 0; gi < games.length; gi++) {
    if (gi % shard[1] !== shard[0]) continue;
    var g = games[gi], evals = [];
    for (var k = 0; k < g.plies.length; k++) {
      var p = g.plies[k];
      if (p.over) { evals.push(p.over === 'checkmate' ? -100000 : 0); continue; }
      var l = await sf.analyse(p.fen, depth, 2);
      evals.push(l.length ? { best: U.cpOf(l[0]), bu: l[0].uci, second: l[1] ? U.cpOf(l[1]) : null, n: l.length } : 0);
    }
    g.plies.forEach(function (p, k) {
      var e = evals[k];
      if (typeof e === 'number') { p.ours = { bu: null, best: e, score: null, second: null, sac: false, n: 0, over: true }; return; }
      var nx = evals[k + 1], after = nx == null ? null : (typeof nx === 'number' ? nx : nx.best);
      p.ours = { bu: e.bu, best: e.best, score: p.uci && after != null ? (p.uci === e.bu ? e.best : -after) : null, second: e.second, sac: false, n: e.n, over: false };
    });
    fs.appendFileSync(outFile, JSON.stringify(g) + '\n');
  }
  sf.quit();
})();
