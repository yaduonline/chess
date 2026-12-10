// Stage 0, step 1 (D49): candidate players from a slice of a monthly
// database.lichess.org dump. Reads PGN on stdin, writes one username per
// line: players who played rated rapid at under 1200 in that slice.
//
//   curl -sS https://database.lichess.org/standard/lichess_db_standard_rated_2025-06.pgn.zst \
//     | zstd -dc | head -c 400000000 | node tools/study/seed.js > candidates.txt
'use strict';
var readline = require('readline');
var seen = {}, tag = {}, n = 0;
function flush() {
  if (/Rapid/.test(tag.Event || '') && /^Rated/.test(tag.Event || '')) {
    n++;
    [['White', 'WhiteElo'], ['Black', 'BlackElo']].forEach(function (p) {
      var r = +tag[p[1]], u = tag[p[0]];
      if (u && r >= 600 && r < 1200 && !/\?/.test(u)) seen[u] = (seen[u] || 0) + 1;
    });
  }
  tag = {};
}
var rl = readline.createInterface({ input: process.stdin });
rl.on('line', function (l) {
  var m = /^\[(\w+) "([^"]*)"\]$/.exec(l);
  if (m) { if (m[1] === 'Event') flush(); tag[m[1]] = m[2]; }
});
rl.on('close', function () {
  flush();
  var users = Object.keys(seen).filter(function (u) { return seen[u] >= 2; });
  users.forEach(function (u) { process.stdout.write(u + '\n'); });
  console.error('rapid games ' + n + ', candidates ' + users.length);
});
