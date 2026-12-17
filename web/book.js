/*
 * Chess — the opening book (DECISIONS D66).
 *
 * How often real people of a given rating play each move in the first
 * plies, counted from Lichess rated blitz, rapid and classical games
 * (database.lichess.org, CC0; tools/book/). The opponent plays from it
 * while the position is in the book, so its openings are the ones people
 * at its strength actually play, with their variety, instead of whatever
 * a shallow search scores as roughly equal (1.a3, ...Na6, ...h6).
 *
 * Data: web/book-data.js sets ChessBookData = { bands, plies, pos:
 * { key: "uci:c0,c1,..;uci:.." } } where key is a hash of the engine's
 * repetition key and c are counts per rating band in base 36.
 *
 * No DOM.
 */
(function (root) {
  'use strict';

  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;

  // Rating band centres (Lichess ratings, which is the scale the game uses).
  var BANDS = [800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
  // Plies counted. The opponent switches to Maia-2 from ply 10 (D24); the
  // book reaches a little past it so main lines stay human. Guess.
  var PLIES = 14;

  function bandOf(r) {
    var i = Math.round((r - BANDS[0]) / 200);
    return Math.max(0, Math.min(BANDS.length - 1, i));
  }

  // 53-bit-ish hash of a string as base-36 text (two FNV-1a passes).
  function hash(s) {
    var a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995, i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
      b ^= b >>> 13;
    }
    return a.toString(36) + '.' + (b & 0x1fffff).toString(36);
  }

  function keyOf(pos) { return hash(E.repetitionKey(pos)); }

  var DEFAULTS = {
    // Width (rating points) of the Gaussian that mixes neighbouring bands,
    // so a 1500 hears from 1400 and 1600 players and a thin band borrows
    // from its neighbours. Guess.
    bandWidth: 150,
    // A position is "in the book" at this rating only with at least this
    // many (weighted) games behind it; fewer and the shares are noise.
    // Guess.
    minGames: 40,
    // Moves played by fewer than this share of people are dropped: a
    // 2% sideline is real, a 0.3% one is mostly mouse slips. Guess.
    minShare: 0.02,
    // p^(1/flatten): 1 plays each line as often as people do. Guess.
    flatten: 1
  };

  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; if (b) for (k in b) o[k] = b[k]; return o; }

  // The data file: a <script> / importScripts global in the browser, a
  // require in Node. Missing data (a copy without it) means no book.
  var cached = null;
  function loaded() {
    if (root.ChessBookData) return root.ChessBookData;
    if (!cached && req) { try { cached = require('./book-data.js'); } catch (e) { cached = false; } }
    return cached || null;
  }

  function entry(data, key) {
    var parsed = data.parsed || (data.parsed = {});
    if (Object.prototype.hasOwnProperty.call(parsed, key)) return parsed[key];
    var raw = data.pos[key], out = null;
    if (raw) {
      out = raw.split(';').map(function (part) {
        var i = part.indexOf(':');
        return { uci: part.slice(0, i), counts: part.slice(i + 1).split(',').map(function (x) { return x ? parseInt(x, 36) : 0; }) };
      });
    }
    return (parsed[key] = out);
  }

  // What people of `rating` play here: [{ uci, p }] summing to 1, most
  // played first, or null when the position is not (well) in the book.
  // Only legal moves are returned.
  function lookup(pos, rating, opts, data) {
    var cfg = merge(DEFAULTS, opts);
    data = data || loaded();
    if (!data || !data.pos) return null;
    var rows = entry(data, keyOf(pos));
    if (!rows) return null;
    var bands = data.bands || BANDS;
    var w = bands.map(function (c) { var z = (rating - c) / cfg.bandWidth; return Math.exp(-z * z / 2); });
    var top = Math.max.apply(null, w);
    w = w.map(function (x) { return x / top; });
    var legal = {};
    E.legalMoves(pos).forEach(function (m) { legal[E.toUCI(m)] = 1; });
    var total = 0, list = [];
    rows.forEach(function (r) {
      var n = 0;
      for (var i = 0; i < r.counts.length; i++) n += (r.counts[i] || 0) * w[i];
      if (n > 0 && legal[r.uci]) { list.push({ uci: r.uci, n: n }); total += n; }
    });
    if (total < cfg.minGames) return null;
    list = list.filter(function (x) { return x.n / total >= cfg.minShare; });
    var sum = 0;
    list.forEach(function (x) { x.p = Math.pow(x.n / total, 1 / cfg.flatten); sum += x.p; });
    if (!sum) return null;
    return list.map(function (x) { return { uci: x.uci, p: x.p / sum }; }).sort(function (a, b) { return b.p - a.p; });
  }

  var api = { ready: function () { var d = loaded(); return !!(d && d.pos); }, BANDS: BANDS, PLIES: PLIES, DEFAULTS: DEFAULTS, bandOf: bandOf, hash: hash, keyOf: keyOf, lookup: lookup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessBook = api;
})(typeof self !== 'undefined' ? self : this);
