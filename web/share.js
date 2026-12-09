/*
 * Guava Chess — sharing a game (D45). No DOM.
 *
 * A shared game is a link: https://guavachess.com/replay#<code>. Everything
 * is in the part after `#`, which browsers never send to a server, so a
 * shared game is not stored or logged anywhere; the replay page rebuilds it
 * on the reader's device.
 *
 *   encode(game) → code      game = { moves: [uci], player: 0|8, result,
 *                              reason, ratings: [class id|null], name, at }
 *   decode(code) → game | null   (null for anything malformed)
 *   url(game)    → the full link
 *   headline(game) → { title, line } words for the picture and the page
 *   shareText(game) → a sentence to go with the link
 *
 * Moves are stored as their index in the position's legal moves sorted by
 * UCI, one base64url character each (three for the rare index ≥ 63), so a
 * 40-move game is about 80 characters. Only games from the start position.
 */
(function (root) {
  'use strict';
  var E = typeof require !== 'undefined' ? require('./engine.js') : root.ChessEngine;

  var SITE = 'https://guavachess.com/';
  var V = '1';
  var ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  // Move ratings (analysis.js CLASSES), one letter each; '.' = not rated.
  var RATE = { brilliant: 'b', excellent: 'e', best: 's', good: 'g', inaccuracy: 'i', mistake: 'm', missed: 'o', blunder: 'x' };
  var RATE_BACK = {}; Object.keys(RATE).forEach(function (k) { RATE_BACK[RATE[k]] = k; });
  var REASON = { checkmate: 'c', resign: 'r', stalemate: 's', insufficient: 'i', fifty: 'f', repetition: 'p' };
  var REASON_BACK = {}; Object.keys(REASON).forEach(function (k) { REASON_BACK[REASON[k]] = k; });
  var RESULT = { '1-0': 'w', '0-1': 'b', '1/2-1/2': 'd' };
  var RESULT_BACK = { w: '1-0', b: '0-1', d: '1/2-1/2' };
  var MAX_PLIES = 600;

  function sorted(pos) {
    return E.legalMoves(pos).map(E.toUCI).sort();
  }

  function encodeMoves(moves, fen) {
    var pos = E.fromFEN(fen || E.START_FEN), out = '';
    for (var i = 0; i < moves.length; i++) {
      var list = sorted(pos), k = list.indexOf(moves[i]);
      if (k < 0) throw new Error('illegal move ' + moves[i] + ' at ply ' + i);
      if (k < 63) out += ALPH[k];
      else { var r = k - 63; out += ALPH[63] + ALPH[r >> 6] + ALPH[r & 63]; }
      pos = E.play(pos, moves[i]);
    }
    return out;
  }

  function decodeMoves(s, fen) {
    var pos = E.fromFEN(fen || E.START_FEN), out = [], i = 0;
    while (i < s.length) {
      var k = ALPH.indexOf(s[i++]);
      if (k < 0) return null;
      if (k === 63) {
        if (i + 1 >= s.length) return null;
        var a = ALPH.indexOf(s[i]), b = ALPH.indexOf(s[i + 1]);
        if (a < 0 || b < 0) return null;
        k = 63 + (a << 6) + b; i += 2;
      }
      var list = sorted(pos);
      if (k >= list.length) return null;
      out.push(list[k]);
      pos = E.play(pos, list[k]);
      if (out.length > MAX_PLIES) return null;
    }
    return out;
  }

  function cleanName(n) { return String(n || '').replace(/[^A-Za-z0-9_ ]/g, '').trim().slice(0, 20); }

  function encode(g) {
    var ratings = (g.ratings || []).slice(0, g.moves.length).map(function (c) { return (c && RATE[c]) || '.'; }).join('').replace(/\.+$/, '');
    return [V, g.player === E.BLACK ? 'b' : 'w', RESULT[g.result] || '', REASON[g.reason] || '', encodeMoves(g.moves || []),
      ratings, cleanName(g.name).replace(/ /g, '_'), g.at != null ? String(g.at) : ''].join('~').replace(/~+$/, '');
  }

  function decode(code) {
    try {
      var f = String(code || '').replace(/^#/, '').split('~');
      if (f[0] !== V) return null;
      var moves = decodeMoves(f[4] || '');
      if (!moves) return null;
      var ratings = (f[5] || '').split('').map(function (c) { return RATE_BACK[c] || null; });
      if (ratings.length > moves.length) return null;
      var at = f[7] != null && /^\d+$/.test(f[7]) ? Math.min(+f[7], moves.length) : null;
      return { moves: moves, player: f[1] === 'b' ? E.BLACK : E.WHITE, result: RESULT_BACK[f[2]] || null,
        reason: REASON_BACK[f[3]] || null, ratings: ratings, name: cleanName((f[6] || '').replace(/_/g, ' ')), at: at };
    } catch (e) { return null; }
  }

  function url(g) { return SITE + 'replay#' + encode(g); }

  // Moves as people count them: 1 for each White-and-Black pair.
  function fullMoves(g) { return Math.ceil((g.moves || []).length / 2); }

  function headline(g) {
    var who = g.name || 'I', you = g.name ? g.name : 'You';
    var won = g.result && g.result !== '1/2-1/2' && ((g.result === '1-0') === (g.player === E.WHITE));
    var lost = g.result && g.result !== '1/2-1/2' && !won;
    var how = { checkmate: 'by checkmate', resign: lost ? 'by resignation' : 'Guava resigned', stalemate: 'by stalemate', insufficient: 'not enough pieces to mate',
      fifty: 'by the fifty-move rule', repetition: 'by repetition' }[g.reason] || '';
    var title = !g.result ? you + ' vs Guava' : won ? who + ' beat Guava' : lost ? 'Guava won' : 'Draw with Guava';
    var bits = [];
    if (how && !(won && g.reason === 'resign')) bits.push(how);
    bits.push(fullMoves(g) + (fullMoves(g) === 1 ? ' move' : ' moves'));
    bits.push((g.name || 'Played') + (g.name ? ' played ' : ' as ') + (g.player === E.BLACK ? 'Black' : 'White'));
    return { title: title, line: bits.join(' · ') };
  }

  function counts(g) {
    var c = {};
    (g.ratings || []).forEach(function (r, k) {
      if (!r) return;
      var mover = k % 2 === 0 ? E.WHITE : E.BLACK;
      if (mover !== g.player) return;
      c[r] = (c[r] || 0) + 1;
    });
    return c;
  }

  function shareText(g) {
    var h = headline(g), c = counts(g), extra = '';
    if (c.brilliant) extra = ' with ' + c.brilliant + ' brilliant move' + (c.brilliant > 1 ? 's' : '');
    var won = /beat/.test(h.title);
    var lead = won ? h.title + ' in ' + fullMoves(g) + ' moves' + extra + '.' :
      h.title === 'Guava won' ? 'Guava got me this time.' : h.title + '.';
    return lead + ' Guava Chess: a chess bot that plays like a person and adapts to you.';
  }

  var api = { encode: encode, decode: decode, url: url, headline: headline, shareText: shareText, counts: counts, SITE: SITE,
    encodeMoves: encodeMoves, decodeMoves: decodeMoves };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaShare = api;
})(typeof self !== 'undefined' ? self : this);
