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
 *
 * What if (D64): from any position of the review the player can play their
 * own line, moving for both sides. The other side's reply is only shown
 * (an arrow), never played for them.
 *   line(pos)            → { P, moves, sans, list, i }  a new line from pos
 *   extend(v, uci)       → true if legal: plays it at v.i, dropping any
 *                          moves after v.i, and moves v.i on
 *   needs(v)             → [{ j, uci }] engine views still wanted, in order;
 *                          list[j] = analysis.ply(P[j], uci) tagged .for
 *   store(v, j, uci, r)  → keeps a result if it still fits the line
 *   whatIf(v, rec, A)    → { msg, arrows, badge, good } for position v.i
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var K = req ? require('./curriculum.js') : root.ChessCurriculum;
  var KY = req ? require('./keys.js') : root.ChessKeys;
  var C = req ? require('./concepts.js') : root.ChessConcepts;

  var MISTAKE = 150;   // cp: a move that gave this much away is a moment
  var PUNISHED = 60;   // cp: after a slip, a reply this close to best punished it

  function name(id) { var c = K.byId[id]; return c ? c.name : id; }
  // Say what was at stake in plain chess terms: the piece, with its points
  // (pawn 1, knight and bishop 3, rook 5, queen 9), when a capture explains
  // the swing; otherwise points of material, or a winning position.
  var VALUE = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9 }, PIECE = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen' };
  var WINNING = 1500;   // cp: beyond this, call it a winning position, not points
  function points(n) { return n + (n === 1 ? ' point' : ' points'); }
  function worth(cp) {
    if (cp >= WINNING) return 'a winning position';
    var n = Math.max(1, Math.round(cp / 100));
    return 'about ' + points(n) + ' of material';
  }
  // The piece a move captures, if that capture is most of `cp`.
  function capture(pos, uci, cp) {
    var m = uci && E.fromUCI(pos, uci);
    if (!m || !m.captured) return null;
    var t = E.typeOf(m.captured), v = VALUE[t];
    if (!v || v * 100 < cp * 0.6 || cp >= WINNING) return null;
    return { name: PIECE[t], value: v };
  }
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  // Who the player faced: Guava, or the person in an imported game (D51).
  function them(rec) {
    var x = rec && rec.external;
    return x ? ((rec.player === E.WHITE ? x.black : x.white) || 'Your opponent') : 'Guava';
  }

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
    var P = positions(rec), out = [], slipAt = {}, who = them(rec);
    (rec.slips || []).forEach(function (s) { slipAt[s.i + 1] = s; });
    (rec.plies || []).forEach(function (x) {
      var pos = P[x.i];
      if (!pos || x.i >= (rec.moves || []).length) return;
      var played = rec.moves[x.i];
      var best = x.bu || null;
      // A pattern older detectors named wrongly (a pin that was already
      // there, 2026-12-16) is not shown as a chance.
      if (x.opp && C && C.stillHolds && !C.stillHolds(pos, best, x.opp.concept, x.best)) { x = Object.assign({}, x); delete x.opp; }
      var need = x.opp || x.loss >= MISTAKE || (x.prin || []).some(function (o) { return !o.found; }) || slipAt[x.i];
      if (!need) return;
      if (!best && analyse) best = analyse(pos);
      var same = best === played;
      var arrows = [];
      var a = arrow(pos, best, 'best'); if (a) arrows.push(a);
      if (!same) { var b = arrow(pos, played, 'played'); if (b) arrows.push(b); }
      var m = { i: x.i, move: moveLabel(pos), side: 'you', arrows: arrows, bu: best };
      var bs = san(pos, best), ps = san(pos, played);
      if (x.opp) {
        // Today's detector words the idea with squares and may draw the line
        // it opens (a discovered attack: the uncovered piece's target).
        var bm = C && best && E.fromUCI(pos, best), now = bm ? C.explain(pos, bm, x.best) : null;
        if (now && now.concept === x.opp.concept) {
          x = Object.assign({}, x, { opp: Object.assign({}, x.opp, { detail: now.detail + (now.line ? ' (red)' : '') }) });
          if (now.line) arrows.push({ from: now.line.from, to: now.line.to, kind: 'threat' });
        }
        var what = name(x.opp.concept), detail = x.opp.detail ? ': ' + x.opp.detail : '';
        m.kind = 'chance'; m.good = !!x.opp.found; m.concept = x.opp.concept;
        m.title = (m.good ? 'You found ' : 'Missed: ') + what;
        // A key moment the game flagged while it was played (D58) is marked
        // apart from the review's own highlights (2026-12-16).
        if (x.key && !x.key.retry) { m.key = true; m.title = '✦ Key moment: ' + (m.good ? 'you found ' + what : what); }
        m.text = m.good ? capital(ps) + ' was ' + what + detail + '.'
          : capital(what) + ' was there: ' + bs + ' (green)' + (x.opp.detail ? ', ' + x.opp.detail : '') + '. You played ' + ps + ' (orange)' +
            // Missing the pattern is not the same as a bad move (D58).
            (/^(best|good)$/.test(KY.grade(x) || '') ? ', a good move too, just not the strongest.' : '.');
        m.arrows = m.good ? arrows.filter(function (a) { return a.kind !== 'played'; }) : arrows;
      } else if (slipAt[x.i]) {
        var gave = slipAt[x.i].loss;
        m.kind = 'slip'; m.good = x.loss < PUNISHED;
        m.title = m.good ? 'You punished a slip' : who + ' slipped';
        var cap = capture(pos, best, gave);
        if (cap) m.text = m.good ? who + '\'s last move left ' + (rec.external ? 'their ' : 'its ') + cap.name + ' (' + points(cap.value) + ') to be won, and ' + ps + ' won it.'
          : who + '\'s last move left ' + (rec.external ? 'their ' : 'its ') + cap.name + ' (' + points(cap.value) + ') to be won with ' + bs + ' (green); you played ' + ps + ' (orange).';
        else m.text = m.good ? who + '\'s last move gave you ' + worth(gave) + ', and ' + ps + ' made the most of it.'
          : who + '\'s last move gave you ' + worth(gave) + '. ' + bs + ' (green) would have made the most of it; you played ' + ps + ' (orange).';
        if (m.good) m.arrows = arrows.slice(0, 1);
      } else if (x.loss >= MISTAKE) {
        m.kind = 'mistake'; m.good = false;
        m.title = 'Costly move';
        var nextPos = P[x.i + 1], reply = rec.moves[x.i + 1], lost = nextPos && capture(nextPos, reply, x.loss);
        m.text = lost ? ps + ' (orange) let ' + who + ' win your ' + lost.name + ' (' + points(lost.value) + ') with ' + san(nextPos, reply) + '. ' + bs + ' (green) was better.'
          : ps + ' (orange) cost ' + worth(x.loss) + '. ' + bs + ' (green) was better.';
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
      else msg = 'Move ' + moveLabel(prevPos) + ' ' + (prevPos.turn === rec.player ? 'You' : them(rec)) + ' played ' + san(prevPos, uci) + '.';
      out.push({ pos: pos, last: last, msg: msg, arrows: mo ? mo.arrows : null, moment: mo });
    }
    return out;
  }

  // Where the review's four step buttons go from frame i (D38). On the Key
  // moments tab (marks non-empty) they move between moments; otherwise
  // between moves. null means the button is off.
  function nav(i, count, marks, onKey) {
    var last = count - 1;
    if (onKey && marks.length) {
      var before = marks.filter(function (k) { return k < i; }), after = marks.filter(function (k) { return k > i; });
      var a = marks[0], z = marks[marks.length - 1];
      return { first: i === a ? null : a, prev: before.length ? before.pop() : null,
        next: after.length ? after[0] : null, last: i === z ? null : z };
    }
    return { first: i === 0 ? null : 0, prev: i > 0 ? i - 1 : null, next: i < last ? i + 1 : null, last: i === last ? null : last };
  }


  // ---------- what if (D64) ----------

  function line(pos) { return { P: [pos], moves: [], sans: [], list: [], i: 0 }; }

  function extend(v, uci) {
    var at = v.P[v.i], m = at && E.fromUCI(at, uci);
    if (!m || E.status(at).over) return false;
    uci = E.toUCI(m);
    if (v.moves[v.i] !== uci) {
      v.P.length = v.i + 1; v.moves.length = v.i; v.sans.length = v.i; v.list.length = v.i + 1;
      v.moves.push(uci); v.sans.push(E.toSAN(at, m)); v.P.push(E.play(at, uci));
    }
    v.i++;
    return true;
  }

  // The view of each position, and of each move played from it (its
  // rating needs that move's own score). The position in view comes first.
  function needs(v) {
    var out = [], order = [v.i];
    for (var j = 0; j < v.P.length; j++) if (j !== v.i) order.push(j);
    order.forEach(function (j) {
      var want = v.moves[j] || null, e = v.list[j];
      if (!e || (want && e.for !== want)) out.push({ j: j, uci: want });
    });
    // A move's rating also needs the view of the position before it.
    if (v.i > 0) {
      var k = v.i - 1, w = v.moves[k], e0 = v.list[k];
      if (!e0 || e0.for !== w) out.unshift({ j: k, uci: w });
      out = out.filter(function (q, n) { return n === 0 || q.j !== k; });
    }
    return out;
  }

  function store(v, j, uci, r) {
    if (!r || j >= v.P.length) return false;
    var want = v.moves[j] || null, e = v.list[j];
    if (want !== uci && e) return false;   // the line changed while it ran
    r.for = uci;
    v.list[j] = r;
    return true;
  }

  function whatIf(v, rec, A) {
    var who = them(rec), you = rec.player, pos = v.P[v.i], out = { msg: '', arrows: null, badge: null, good: null };
    if (!v.i) {
      out.msg = 'Your own line starts here. Move a piece, for either side, to try something else.';
      return out;
    }
    var prev = v.P[v.i - 1], uci = v.moves[v.i - 1], mine = prev.turn === you;
    var msg = 'What if ' + moveLabel(prev) + ' ' + v.sans[v.i - 1] + ' (' + (mine ? 'you' : who) + ').';
    var e = v.list[v.i - 1];
    var c = A && e && e.for === uci ? A.classify(v.list, v.i - 1) : null;
    if (c) {
      var info = A.CLASSES[c], m = E.fromUCI(prev, uci);
      msg += ' ' + info.name + '.';
      if (m) out.badge = { sq: m.to, cls: c, sym: info.sym };
      out.good = info.good;
      if (!info.good && e.bu && e.bu !== uci) msg += ' ' + san(prev, e.bu) + ' was better.';
    }
    var st = E.status(pos);
    if (st.over) {
      msg += st.reason === 'checkmate' ? ' Checkmate: ' + (mine ? 'you win' : who + ' wins') + ' in this line.' : ' A draw in this line.';
    } else if (pos.turn !== you) {
      var r = v.list[v.i];
      if (r && r.bu) {
        msg += ' ' + who + '\'s best reply is ' + san(pos, r.bu) + ' (green arrow). Play it for ' + (rec.external ? 'them' : 'Guava') + ', or any other move.';
        out.arrows = [arrow(pos, r.bu, 'best')].filter(Boolean);
      } else msg += ' Finding ' + who + '\'s best reply…';
    } else msg += ' Your move.';
    out.msg = msg;
    return out;
  }

  var api = { line: line, extend: extend, needs: needs, store: store, whatIf: whatIf, nav: nav, moments: moments, frames: frames, positions: positions, worth: worth, MISTAKE: MISTAKE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessReview = api;
})(typeof self !== 'undefined' ? self : this);
