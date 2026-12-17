// Turn tools/book/count.js output into web/book-data.js (D66).
//
//   node tools/book/pack.js counts.json > web/book-data.js
//
// Keeps positions with at least MIN_POS games across all bands, and in each
// the moves with at least MIN_SHARE of them in some band (so a line that
// only beginners play survives for beginners).
'use strict';
var fs = require('fs'), path = require('path');
var B = require(path.join(__dirname, '../../web/book.js'));
var MIN_POS = +(process.env.MIN_POS || 60), MIN_SHARE = +(process.env.MIN_SHARE || 0.02), MIN_BAND = +(process.env.MIN_BAND || 250);

var c = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
var out = {}, n = 0, moves = 0;
Object.keys(c.pos).forEach(function (k) {
  var e = c.pos[k], ucis = Object.keys(e), nb = c.bands.length, tot = 0, band = new Array(nb).fill(0);
  ucis.forEach(function (u) { e[u].forEach(function (x, i) { band[i] += x; tot += x; }); });
  if (tot < MIN_POS) return;
  var keep = ucis.filter(function (u) {
    return e[u].some(function (x, i) { return band[i] >= MIN_BAND && x / band[i] >= MIN_SHARE; });
  });
  if (!keep.length) return;
  keep.sort(function (a, b) { return sum(e[b]) - sum(e[a]); });
  out[B.hash(k)] = keep.map(function (u) {
    var cs = e[u].slice(); while (cs.length && !cs[cs.length - 1]) cs.pop();
    return u + ':' + cs.map(function (x) { return x ? x.toString(36) : ''; }).join(',');
  }).join(';');
  n++; moves += keep.length;
});
function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
process.stderr.write(n + ' positions, ' + moves + ' moves from ' + c.games + ' games\n');
process.stdout.write('/* Opening book data (D66): counts of moves people played, by rating band\n' +
  ' * ' + JSON.stringify(c.bands) + ' (base 36), from ' + c.games + ' Lichess rated blitz, rapid and classical games\n' +
  ' * (database.lichess.org, CC0, ' + (process.env.MONTH || '') + '), first ' + c.plies + ' plies. Built by tools/book/pack.js. */\n' +
  '(function (r) { r.ChessBookData = ' + JSON.stringify({ bands: c.bands, plies: c.plies, games: c.games, pos: out }) + ';\n' +
  '  if (typeof module !== \'undefined\' && module.exports) module.exports = r.ChessBookData;\n' +
  '})(typeof self !== \'undefined\' ? self : this);\n');
