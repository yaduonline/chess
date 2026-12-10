// Pick a stratified sample of finished Lichess games from a PGN file (a
// slice of a monthly database.lichess.org dump) and write them as JSON
// lines: { id, band, avg, white, black, tc, moves: [uci...] }.
//
//   node tools/bench/sample-games.js games.pgn 50 > games.jsonl
//
// 50 games per rating band (average of both players):
// <1200, 1200-1599, 1600-1999, 2000+. Blitz, rapid and classical only,
// normal termination, at least 20 plies. Moves past ply 160 are dropped.
'use strict';
var fs = require('fs');
var path = require('path');
var E = require(path.join(__dirname, '../../web/engine.js'));

var file = process.argv[2], per = +(process.argv[3] || 50);
var BANDS = [[0, 1200, '<1200'], [1200, 1600, '1200-1599'], [1600, 2000, '1600-1999'], [2000, 4000, '2000+']];
var counts = {}; BANDS.forEach(function (b) { counts[b[2]] = 0; });
var text = fs.readFileSync(file, 'utf8');
var games = text.split(/\n\n(?=\[Event )/);
var out = [];
for (var g = 0; g < games.length; g++) {
  var gm = games[g], tag = {};
  gm.replace(/^\[(\w+) "([^"]*)"\]$/mg, function (_, k, v) { tag[k] = v; });
  if (!/Blitz|Rapid|Classical/.test(tag.Event || '') || tag.Termination !== 'Normal') continue;
  var w = +tag.WhiteElo, b = +tag.BlackElo;
  if (!w || !b) continue;
  var avg = (w + b) / 2, band = BANDS.filter(function (x) { return avg >= x[0] && avg < x[1]; })[0][2];
  if (counts[band] >= per) continue;
  var body = gm.split(/\n\n/)[1] || '';
  body = body.replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, '');
  var sans = body.split(/\s+/).filter(Boolean), pos = E.fromFEN(E.START_FEN), moves = [];
  try {
    for (var i = 0; i < sans.length && i < 160; i++) {
      var m = E.fromSAN(pos, sans[i].replace(/[!?]+$/, ''));
      if (!m) throw new Error('bad SAN ' + sans[i]);
      moves.push(E.toUCI(m)); pos = E.play(pos, moves[moves.length - 1]);
    }
  } catch (e) { continue; }
  if (moves.length < 20) continue;
  counts[band]++;
  out.push({ id: (tag.Site || '').split('/').pop(), band: band, avg: avg, white: w, black: b, tc: tag.TimeControl, moves: moves });
  if (BANDS.every(function (x) { return counts[x[2]] >= per; })) break;
}
out.forEach(function (o) { process.stdout.write(JSON.stringify(o) + '\n'); });
console.error('sampled', counts);
