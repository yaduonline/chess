// How well each opening prior predicts what people actually played (D66).
// Held-out Lichess games (a different month from the book), first PLIES
// plies, positions sampled evenly. For each prior: mean log-likelihood of
// the human move and top-1 hit rate, split by in-book / out-of-book.
//
//   node tools/book/eval.js held.pgn 1500 [--maia]
'use strict';
var fs = require('fs'), path = require('path');
var W = path.join(__dirname, '../../web/');
var E = require(W + 'engine.js'), S = require(W + 'search.js'), M = require(W + 'mentor.js'), B = require(W + 'book.js');
require(W + 'book-data.js');
var MA = null, maia = null;
if (process.argv.indexOf('--maia') > 0) { MA = require(W + 'maia.js'); var mb = fs.readFileSync(W + 'maia/maia2-rapid.q8.bin'); maia = MA.load(mb.buffer.slice(mb.byteOffset, mb.byteOffset + mb.byteLength)); }

var N = +(process.argv[3] || 1500), FLOOR = 1e-3;
var text = fs.readFileSync(process.argv[2], 'utf8').split(/\n\n(?=\[Event )/), samples = [];
for (var g = 0; g < text.length; g++) {
  var tag = {}; text[g].replace(/^\[(\w+) "([^"]*)"\]$/mg, function (_, k, v) { tag[k] = v; });
  if (!/^Rated (Blitz|Rapid|Classical)/.test(tag.Event || '')) continue;
  var w = +tag.WhiteElo, b = +tag.BlackElo; if (!w || !b) continue;
  var body = (text[g].split(/\n\n/)[1] || '').replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ');
  var sans = body.split(/\s+/).filter(Boolean), pos = E.fromFEN(E.START_FEN);
  // one random ply per game, so positions are independent
  var want = Math.floor(((g * 2654435761) >>> 0) % B.PLIES);
  for (var i = 0; i < sans.length && i <= want; i++) {
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(sans[i])) break;
    var m = E.fromSAN(pos, sans[i].replace(/[!?]+$/, '')); if (!m) break;
    if (i === want) samples.push({ pos: pos, uci: E.toUCI(m), ply: i, r: pos.turn === E.WHITE ? w : b, o: pos.turn === E.WHITE ? b : w });
    pos = E.play(pos, E.toUCI(m));
  }
  if (samples.length >= N) break;
}
var acc = {};
function rec(name, part, p, top) {
  var k = name + ' ' + part, a = acc[k] || (acc[k] = { n: 0, ll: 0, top: 0 });
  a.n++; a.ll += Math.log(Math.max(FLOOR, p)); a.top += top ? 1 : 0;
}
samples.forEach(function (s, idx) {
  var bk = B.lookup(s.pos, s.r), part = (bk ? 'in-book' : 'out-of-book') + (s.ply < M.DEFAULTS.maiaFromPly ? ' <' : ' >=') + M.DEFAULTS.maiaFromPly;
  rec('all', part, 1, 1);
  if (bk) { var hit = bk.filter(function (x) { return x.uci === s.uci; })[0]; rec('book', part, hit ? hit.p : 0, bk[0].uci === s.uci); }
  var scored = S.scoreMoves(s.pos, { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth });
  var pol = M.humanPolicy(s.pos, scored, s.r, null, {}).sort(function (a, b) { return b.p - a.p; });
  var me = pol.filter(function (x) { return x.uci === s.uci; })[0];
  rec('softmax', part, me ? me.p : 0, pol[0].uci === s.uci);
  if (maia) {
    var r = MA.policy(maia, s.pos, s.r, s.o), mm = r.moves.filter(function (x) { return x.uci === s.uci; })[0];
    var topm = r.moves.slice().sort(function (a, b) { return b.p - a.p; })[0];
    rec('maia', part, mm ? mm.p : 0, topm.uci === s.uci);
  }
  if (idx % 200 === 0) process.stderr.write(idx + '\n');
});
Object.keys(acc).sort().forEach(function (k) {
  var a = acc[k]; console.log(k.padEnd(24), 'n=' + a.n, 'loglik=' + (a.ll / a.n).toFixed(3), 'top1=' + (100 * a.top / a.n).toFixed(1) + '%');
});
