/*
 * Guava Chess — game review (D38): the moments worth a second look in one
 * game, from its record, with the arrows to draw. No DOM: game.js turns
 * these into frames you can step through.
 *
 *   moments(rec, analyse) → [{ i, move, side, kind, good, title, text,
 *                              arrows: [{ from, to, kind }] }]
 *   frames(rec, list)     → [{ pos, last, msg, arrows, moment }]  one per
 *                           position, start to end; a moment's frame is the
 *                           position before its move.
 *
 * `analyse(pos)` returns the engine's best move as uci when an older record
 * did not keep it (records keep `bu` since D38).
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var K = req ? require('./curriculum.js') : root.ChessCurriculum;

  var MISTAKE = 150;   // cp: a move that gave this much away is a moment
  var PUNISHED = 60;   // cp: after a slip, a reply this close to best punished it

  function name(id) { var c = K.byId[id]; return c ? c.name : id; }
  function pawns(cp) { var p = Math.round(cp / 100); return p <= 1 ? 'about a pawn' : 'about ' + p + ' pawns'; }
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function positions(rec) {
    var out = [], pos;
    try { pos = E.fromFEN(rec.start && rec.start.indexOf('/') > 0 ? rec.start : E.START_FEN); } catch (e) { return out; }
    out.push(pos);
    for (var i = 0; i < (rec.moves || []).length; i++) {
      try { pos = E.play(pos, rec.moves[i]); } catch (e) { break; }
      out.push(pos);
    }
    return out;
  }

  function arrow(pos, uci, kind) {
    var m = uci && E.fromUCI(pos, uci);
    return m ? { from: m.from, to: m.to, kind: kind } : null;
  }
  function san(pos, uci) { var m = uci && E.fromUCI(pos, uci); return m ? E.toSAN(pos, m) : uci; }
  function moveLabel(pos) { return pos.fullmove + (pos.turn === E.BLACK ? '…' : '.'); }

  function moments(rec, analyse) {
    var P = positions(rec), out = [], slipAt = {};
    (rec.slips || []).forEach(function (s) { slipAt[s.i + 1] = s; });
    (rec.plies || []).forEach(function (x) {
      var pos = P[x.i];
      if (!pos || x.i >= (rec.moves || []).length) return;
      var played = rec.moves[x.i];
      var best = x.bu || null;
      var need = x.opp || x.loss >= MISTAKE || (x.prin || []).some(function (o) { return !o.found; }) || slipAt[x.i];
      if (!need) return;
      if (!best && analyse) best = analyse(pos);
      var same = best === played;
      var arrows = [];
      var a = arrow(pos, best, 'best'); if (a) arrows.push(a);
      if (!same) { var b = arrow(pos, played, 'played'); if (b) arrows.push(b); }
      var m = { i: x.i, move: moveLabel(pos), side: 'you', arrows: arrows };
      var bs = san(pos, best), ps = san(pos, played);
      if (x.opp) {
        var what = name(x.opp.concept), detail = x.opp.detail ? ': ' + x.opp.detail : '';
        m.kind = 'chance'; m.good = !!x.opp.found; m.concept = x.opp.concept;
        m.title = (m.good ? 'You found ' : 'Missed: ') + what;
        m.text = m.good ? capital(ps) + ' was ' + what + detail + '.'
          : capital(what) + ' was there: ' + bs + ' (green)' + (x.opp.detail ? ', ' + x.opp.detail : '') + '. You played ' + ps + ' (orange).';
        if (!m.good) m.arrows = arrows; else m.arrows = arrows.slice(0, 1);
      } else if (slipAt[x.i]) {
        var gave = slipAt[x.i].loss;
        m.kind = 'slip'; m.good = x.loss < PUNISHED;
        m.title = m.good ? 'You punished a slip' : 'Guava slipped';
        m.text = m.good ? 'Guava\'s last move gave away ' + pawns(gave) + ', and ' + ps + ' took it.'
          : 'Guava\'s last move gave away ' + pawns(gave) + '. ' + bs + ' (green) would have taken it; you played ' + ps + ' (orange).';
        if (m.good) m.arrows = arrows.slice(0, 1);
      } else if (x.loss >= MISTAKE) {
        m.kind = 'mistake'; m.good = false;
        m.title = 'Costly move';
        m.text = ps + ' (orange) gave away ' + pawns(x.loss) + '. ' + bs + ' (green) was better.';
        var miss = (x.prin || []).filter(function (o) { return !o.found; })[0];
        if (miss && miss.detail) m.text += ' ' + capital(miss.detail) + '.';
      } else {
        var o = (x.prin || []).filter(function (q) { return !q.found; })[0];
        m.kind = 'principle'; m.good = false; m.concept = o.concept;
        m.title = capital(name(o.concept));
        m.text = capital(o.detail || ('broke ' + name(o.concept))) + '. ' + bs + ' (green) was the engine\'s choice; you played ' + ps + ' (orange).';
      }
      out.push(m);
    });
    return out;
  }

  function frames(rec, list) {
    var P = positions(rec), byPly = {}, out = [];
    (list || []).forEach(function (m) { byPly[m.i] = m; });
    for (var k = 0; k < P.length; k++) {
      var pos = P[k], prevPos = k ? P[k - 1] : null, uci = k ? rec.moves[k - 1] : null;
      var last = prevPos && uci ? E.fromUCI(prevPos, uci) : null;
      var mo = byPly[k] || null;
      var msg;
      if (mo) msg = 'Move ' + mo.move + ' ' + mo.title + '. ' + mo.text;
      else if (!k) msg = 'The start. Step through with the arrows.';
      else msg = 'Move ' + moveLabel(prevPos) + ' ' + (prevPos.turn === rec.player ? 'You' : 'Guava') + ' played ' + san(prevPos, uci) + '.';
      out.push({ pos: pos, last: last, msg: msg, arrows: mo ? mo.arrows : null, moment: mo });
    }
    return out;
  }

  var api = { moments: moments, frames: frames, positions: positions, MISTAKE: MISTAKE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessReview = api;
})(typeof self !== 'undefined' ? self : this);
