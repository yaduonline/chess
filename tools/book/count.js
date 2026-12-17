// Count human opening moves from a Lichess PGN stream (database.lichess.org,
// CC0), by the mover's rating band. Reads PGN on stdin, writes JSON counts:
// { games, bands, pos: { key: { uci: [count per band] } } }.
//
//   curl -sS https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst \
//     | zstd -dc | node tools/book/count.js 3000000 > counts.json
//
// Blitz, rapid and classical games only (bullet openings are rushed), both
// players rated, first PLIES plies. Key = engine.repetitionKey (D66).
'use strict';
var path = require('path'), readline = require('readline');
var E = require(path.join(__dirname, '../../web/engine.js'));
var B = require(path.join(__dirname, '../../web/book.js'));

var MAX = +(process.argv[2] || 1e9), PLIES = B.PLIES;
var counts = new Map(), games = 0, tag = {}, body = [];

function band(r) { return B.bandOf(r); }
function add(key, uci, b) {
  var e = counts.get(key); if (!e) counts.set(key, e = {});
  var a = e[uci] || (e[uci] = new Array(B.BANDS.length).fill(0)); a[b]++;
}
function game() {
  if (!/Blitz|Rapid|Classical/.test(tag.Event || '') || !/^rated/i.test(tag.Event)) return;
  var w = +tag.WhiteElo, b = +tag.BlackElo; if (!w || !b) return;
  var text = body.join(' ').replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ');
  var sans = text.split(/\s+/).filter(Boolean), pos = E.fromFEN(E.START_FEN);
  for (var i = 0; i < sans.length && i < PLIES; i++) {
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(sans[i])) break;
    var m = E.fromSAN(pos, sans[i].replace(/[!?]+$/, ''));
    if (!m) return;
    var uci = E.toUCI(m);
    add(E.repetitionKey(pos), uci, band(pos.turn === E.WHITE ? w : b));
    pos = E.play(pos, uci);
  }
  games++;
  if (games % 100000 === 0) process.stderr.write(games + ' games, ' + counts.size + ' positions\n');
  if (games % 250000 === 0) prune();
}
// Drop positions seen only once so far: memory stays bounded, and the book
// keeps only positions with dozens of games, so the counts lost are noise.
function prune() {
  counts.forEach(function (v, k) {
    var n = 0; for (var u in v) for (var i = 0; i < v[u].length; i++) n += v[u][i];
    if (n < 2) counts.delete(k);
  });
}
var rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity }), inBody = false;
rl.on('line', function (line) {
  if (games >= MAX) return;
  if (line.charAt(0) === '[') {
    if (inBody) { game(); tag = {}; body = []; inBody = false; if (games >= MAX) { finish(); process.exit(0); } }
    var mm = /^\[(\w+) "([^"]*)"\]/.exec(line); if (mm) tag[mm[1]] = mm[2];
  } else if (line.trim()) { inBody = true; body.push(line); }
});
rl.on('close', function () { if (inBody) game(); finish(); });
function finish() {
  prune();
  var pos = {};
  counts.forEach(function (v, k) { pos[k] = v; });
  process.stdout.write(JSON.stringify({ games: games, plies: PLIES, bands: B.BANDS, pos: pos }));
}
