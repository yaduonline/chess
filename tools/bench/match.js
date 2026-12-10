// Engine against engine, to measure a change in playing strength.
//
//   node tools/bench/match.js old-web-dir new-web-dir games.jsonl [--nodes=60000] [--pairs=50] [--hce-new=1]
//
// Each opening (a sampled Lichess game after 8 plies) is played twice with
// colours swapped. Prints the score and the Elo difference with a 95% range.
'use strict';
var path = require('path'), fs = require('fs');
var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var A = path.resolve(args[0]), B = path.resolve(args[1]);
var EA = require(A + '/engine.js'), SA = require(A + '/search.js'), SB = require(B + '/search.js');
var EB = require(B + '/engine.js');
if (opt('hce-new', '0') === '1') SB.setNeural(false);
var nodes = +opt('nodes', 60000), pairs = +opt('pairs', 50), shard = opt('shard', '0/1').split('/').map(Number);
var games = fs.readFileSync(args[2], 'utf8').trim().split('\n').map(JSON.parse).filter(function (g) { return g.moves.length > 20; });

function play(start, whiteIsNew) {
  var pos = EB.fromFEN(EB.START_FEN);
  start.forEach(function (u) { pos = EB.play(pos, u); });
  for (var ply = 0; ply < 300; ply++) {
    var st = EB.status(pos);
    if (st.over) return st.result === '1/2-1/2' ? 0.5 : (st.result === '1-0') === whiteIsNew ? 1 : 0;
    if (EB.repetitions(pos) >= 3 || pos.halfmove >= 100) return 0.5;
    var newToMove = (pos.turn === EB.WHITE) === whiteIsNew;
    var S = newToMove ? SB : SA, Eng = newToMove ? EB : EA;
    var p2 = Eng.fromFEN(EB.toFEN(pos)); p2.history = pos.history.slice();
    var r = S.bestMove(p2, { nodes: nodes, depth: 64 });
    pos = EB.play(pos, r.uci);
  }
  return 0.5;
}

var score = 0, n = 0, w = 0, d = 0, l = 0;
for (var i = 0; i < Math.min(pairs, games.length); i++) {
  if (i % shard[1] !== shard[0]) continue;
  var open = games[i].moves.slice(0, 8);
  [true, false].forEach(function (wn) {
    var s = play(open, wn); score += s; n++;
    if (s === 1) w++; else if (s === 0) l++; else d++;
  });
  console.error('pair ' + i + ' score ' + score + '/' + n);
}
var p = score / n, elo = function (x) { return -400 * Math.log10(1 / x - 1); };
var sd = Math.sqrt((w * Math.pow(1 - p, 2) + l * Math.pow(p, 2) + d * Math.pow(0.5 - p, 2)) / n / n);
console.log(JSON.stringify({ new_wins: w, draws: d, losses: l, games: n, score: p, elo: Math.round(elo(Math.min(0.99, Math.max(0.01, p)))),
  lo: Math.round(elo(Math.max(0.01, p - 1.96 * sd))), hi: Math.round(elo(Math.min(0.99, p + 1.96 * sd))) }));
