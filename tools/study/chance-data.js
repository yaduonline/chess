// Stage 1 (chance model), step 1: one feature row per chance from stage 0,
// rebuilt from the players' games. Label = Stockfish's found verdict; only
// chances Stockfish confirms. Features come from Guava's own engine, so the
// game can compute the same ones on the device (web/chance.js).
//
//   node tools/study/chance-data.js ~/chess-study rows.jsonl [--shard=0/4]
'use strict';
var fs = require('fs'), path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), CH = require(W + 'chance.js');
var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var base = args[0], out = args[1], shard = opt('shard', '0/1').split('/').map(Number);
var BUDGET = { nodes: 25000, depth: 3 };

function uciMoves(san) {
  var pos = E.fromFEN(E.START_FEN), outm = [];
  for (var s of san.split(' ').filter(Boolean)) {
    var m = E.fromSAN(pos, s.replace(/[!?]+$/, ''));
    if (!m) return null;
    var u = E.toUCI(m); outm.push(u); pos = E.play(pos, u);
  }
  return outm;
}

var files = fs.readdirSync(path.join(base, 'chances')).filter(function (f) { return /\.jsonl$/.test(f); }).sort();
var done = {};
if (fs.existsSync(out)) fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).forEach(function (l) { done[JSON.parse(l).user] = 1; });
files.forEach(function (f, fi) {
  if (fi % shard[1] !== shard[0]) return;
  var user = f.replace(/\.jsonl$/, '');
  if (done[user]) return;
  var games = {};
  fs.readFileSync(path.join(base, 'users', user + '.ndjson'), 'utf8').split('\n').filter(Boolean).forEach(function (l) { var g = JSON.parse(l); games[g.id] = g; });
  var rows = [], t0 = Date.now();
  fs.readFileSync(path.join(base, 'chances', f), 'utf8').split('\n').filter(Boolean).forEach(function (l) {
    var rec = JSON.parse(l), g = games[rec.id];
    var conf = rec.chances.filter(function (c) { return c.sf && c.sf.chance; });
    if (!g || !conf.length) return;
    var moves = uciMoves(g.moves);
    if (!moves) return;
    var pos = E.fromFEN(E.START_FEN), k = 0;
    conf.forEach(function (c) {
      for (; k < c.ply; k++) pos = E.play(pos, moves[k]);
      var scored = S.scoreMoves(pos, BUDGET);
      if (scored.length < 2) return;
      var last = c.ply > 0 ? moves[c.ply - 1] : null;
      var x = CH.features(pos, scored, c.concept, c.gain, rec.rating, last);
      rows.push({ user: user, t: rec.t, y: c.sf.found ? 1 : 0, x: x });
    });
  });
  // One write per player keeps the file resumable at player granularity.
  fs.appendFileSync(out, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + (rows.length ? '\n' : ''));
  if (!rows.length) fs.appendFileSync(out, JSON.stringify({ user: user, empty: true }) + '\n');
  console.error('shard ' + shard[0] + ' ' + user + ' ' + rows.length + ' rows ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
});
