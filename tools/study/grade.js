// Stage 0, step 3 (D49): find every chance each studied player had, with
// the game's own rule (GuavaTurn.opportunity: best move beats the fourth
// best by 150 cp and a detector can name why; found = played it or lost
// under 60 cp), and whether they took it. With --sf, Stockfish (offline
// grader only, D3/D48) re-checks each chance at --depth.
//
//   node tools/study/grade.js out/users out/chances --shard=0/8 [--sf --depth=12]
//
// Writes one JSON line per game: { user, id, t, idx, color, rating, result,
// chances: [{ ply, concept, found, gain, sf?: { chance, found } }] }.
// Resumable per player.
'use strict';
var fs = require('fs'), path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), M = require(W + 'mentor.js'), T = require(W + 'turn.js');
var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var inDir = args[0], outDir = args[1], shard = opt('shard', '0/1').split('/').map(Number);
var useSf = args.indexOf('--sf') >= 0, depth = +opt('depth', 12);
var BUDGET = { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth };

function uciMoves(san) {
  var pos = E.fromFEN(E.START_FEN), out = [];
  for (var s of san.split(' ').filter(Boolean)) {
    var m = E.fromSAN(pos, s.replace(/[!?]+$/, ''));
    if (!m) return null;
    var u = E.toUCI(m); out.push(u); pos = E.play(pos, u);
  }
  return out;
}

(async function () {
  fs.mkdirSync(outDir, { recursive: true });
  var U = useSf ? require('../bench/uci.js') : null, sf = useSf ? new U.Engine({ threads: 1, hash: 64 }) : null;
  var files = fs.readdirSync(inDir).filter(function (f) { return /\.ndjson$/.test(f); }).sort();
  for (var fi = 0; fi < files.length; fi++) {
    if (fi % shard[1] !== shard[0]) continue;
    var user = files[fi].replace(/\.ndjson$/, ''), outFile = path.join(outDir, user + '.jsonl');
    if (fs.existsSync(outFile + '.done')) continue;
    var done = {};
    if (fs.existsSync(outFile)) fs.readFileSync(outFile, 'utf8').split('\n').filter(Boolean).forEach(function (l) { done[JSON.parse(l).id] = 1; });
    var games = fs.readFileSync(path.join(inDir, files[fi]), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
    games.sort(function (a, b) { return a.createdAt - b.createdAt; });
    var t0 = Date.now(), nc = 0;
    for (var gi = 0; gi < games.length; gi++) {
      var g = games[gi];
      if (done[g.id] || g.variant !== 'standard' || !g.moves) continue;
      var lc = user.toLowerCase();
      var color = ((g.players.white.user || {}).name || '').toLowerCase() === lc ? 'white' : 'black';
      var moves = uciMoves(g.moves);
      var rec = { user: user, id: g.id, t: g.createdAt, idx: gi, color: color, rating: g.players[color].rating,
        opp: g.players[color === 'white' ? 'black' : 'white'].rating, result: g.winner ? (g.winner === color ? 1 : 0) : 0.5, plies: moves ? moves.length : 0, chances: [] };
      if (moves) {
        var pos = E.fromFEN(E.START_FEN), side = color === 'white' ? E.WHITE : E.BLACK;
        for (var k = 0; k < moves.length; k++) {
          if (pos.turn === side) {
            var o = T.opportunity(pos, S.scoreMoves(pos, BUDGET), moves[k]);
            if (o) {
              var c = { ply: k, concept: o.concept, found: o.found, gain: o.gain };
              if (sf) {
                var l = await sf.analyse(E.toFEN(pos), depth, 4), cp = l.map(U.cpOf);
                var best = cp[0], typ = cp[Math.min(3, cp.length - 1)], mine = l.map(function (x) { return x.uci; }).indexOf(moves[k]);
                var mineCp = mine >= 0 ? cp[mine] : null;
                c.sf = { chance: l.length > 1 && best - typ >= 150, found: l[0].uci === moves[k] || (mineCp !== null && best - mineCp < 60) };
              }
              rec.chances.push(c); nc++;
            }
          }
          pos = E.play(pos, moves[k]);
        }
      }
      fs.appendFileSync(outFile, JSON.stringify(rec) + '\n');
    }
    fs.writeFileSync(outFile + '.done', '');
    console.error('shard ' + shard[0] + ' ' + user + ' ' + games.length + ' games, ' + nc + ' chances, ' + ((Date.now() - t0) / 60000).toFixed(1) + ' min');
  }
  if (sf) sf.quit();
})();
