// Benchmark 1, step 1: run Guava's review engine and Stockfish over every
// position of the sampled games and save both views, one JSON line per game.
//
//   node tools/bench/games.js games.jsonl out-dir [--depth=14] [--shard=0/4]
//
// Guava's side is exactly what the game runs: ChessAnalysis.ply() with the
// game's search budget (mentor DEFAULTS), and GuavaTurn.opportunity() for
// "a chance was there" moments. Stockfish (grader only, never shipped)
// gives the top 4 moves at fixed depth for every position.
'use strict';
var fs = require('fs');
var path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), A = require(W + 'analysis.js');
var M = require(W + 'mentor.js'), T = require(W + 'turn.js');
var U = require('./uci.js');

var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var input = args[0], outDir = args[1];
var depth = +opt('depth', 14), shard = opt('shard', '0/1').split('/').map(Number);
var BUDGET = T.analysisBudget(false);   // the game's budget for judging moves, untimed (D49)

// Search each position once: ply() and opportunity() share the result.
var raw = S.scoreMoves, memo = { fen: null, r: null };
S.scoreMoves = function (pos, b) {
  var f = E.toFEN(pos);
  if (memo.fen === f) return memo.r;
  memo = { fen: f, r: raw(pos, { nodes: BUDGET.nodes, depth: BUDGET.depth, multiPV: BUDGET.multiPV, exact: (b && b.exact) || [] }) };
  return memo.r;
};

(async function () {
  fs.mkdirSync(outDir, { recursive: true });
  var lines = fs.readFileSync(input, 'utf8').trim().split('\n');
  var sf = new U.Engine({ threads: 1, hash: 64 });
  var outFile = path.join(outDir, 'games-' + shard[0] + '.jsonl');
  var done = {};
  if (fs.existsSync(outFile)) fs.readFileSync(outFile, 'utf8').trim().split('\n').filter(Boolean).forEach(function (l) { done[JSON.parse(l).id] = 1; });
  for (var gi = 0; gi < lines.length; gi++) {
    if (gi % shard[1] !== shard[0]) continue;
    var g = JSON.parse(lines[gi]);
    if (done[g.id]) continue;
    var t0 = Date.now(), pos = E.fromFEN(E.START_FEN), plies = [];
    for (var k = 0; k <= g.moves.length; k++) {
      var uci = g.moves[k] || null, fen = E.toFEN(pos), st = E.status(pos);
      var ours = A.ply(pos, uci, BUDGET);
      if (uci && !st.over) {
        var opp = T.opportunity(pos, S.scoreMoves(pos, BUDGET), uci);
        if (opp) ours.opp = { concept: opp.concept, found: opp.found, gain: opp.gain };
      }
      var sfl = st.over ? [] : await sf.analyse(fen, depth, 4);
      plies.push({ fen: fen, uci: uci, turn: pos.turn === E.WHITE ? 'w' : 'b', over: st.over ? st.reason : null,
        ours: ours, sf: sfl.map(function (l) { return { uci: l.uci, cp: U.cpOf(l) }; }) });
      if (uci) pos = E.play(pos, uci);
    }
    fs.appendFileSync(outFile, JSON.stringify({ id: g.id, band: g.band, avg: g.avg, plies: plies }) + '\n');
    console.error('shard ' + shard[0] + ' game ' + gi + ' ' + g.band + ' ' + g.moves.length + ' plies ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  }
  sf.quit();
})();
