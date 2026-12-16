/*
 * Guava Chess — concept detectors.
 *
 * Given a position and a strong move in it (usually the search's best move),
 * say which pattern makes that move strong: a fork, a pin, a skewer, a
 * hanging piece, a back-rank mate, a discovered attack or a mate. The game
 * uses this to name the moment it shows after a game ("a knight fork was
 * waiting") and the learner uses it to track which patterns a player finds
 * and which they miss (docs/PLAN.md §2, per-concept ratings).
 *
 * Detectors are static and cheap: they look at the board after the move,
 * plus a static exchange check. The search has already said the move wins
 * material, so the detectors only need to explain why.
 *
 * No DOM.
 */
(function (root) {
  'use strict';

  var E = typeof require !== 'undefined' ? require('./engine.js') : root.ChessEngine;

  var VALUE = [0, 100, 300, 320, 500, 900, 10000];
  var NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];

  // Concept catalogue. `rating` is the starting difficulty on the same scale
  // as player strength: roughly the strength at which players find it half
  // the time. Guesses from coaching experience; tuned by data later.
  var CONCEPTS = {
    mate:        { label: 'checkmate', rating: 700 },
    hanging:     { label: 'a loose piece', rating: 500 },
    fork:        { label: 'a fork', rating: 900 },
    pin:         { label: 'a pin', rating: 1100 },
    skewer:      { label: 'a skewer', rating: 1200 },
    backrank:    { label: 'a back-rank mate', rating: 1000 },
    discovered:  { label: 'a discovered attack', rating: 1300 },
    trade:       { label: 'a winning trade', rating: 800 }
  };

  var KNIGHT = [33, 31, 18, 14, -14, -18, -31, -33];
  var KING = [1, -1, 16, -16, 15, 17, -15, -17];
  var DIAG = [15, 17, -15, -17];
  var ORTHO = [1, -1, 16, -16];

  function onBoard(sq) { return (sq & 0x88) === 0; }

  // Squares attacked by the piece on `sq` (any colour), as a list.
  function attacksFrom(pos, sq) {
    var p = pos.board[sq], t = p & 7, c = p & 8, out = [], i, to;
    if (t === E.PAWN) {
      var f = c ? -16 : 16;
      [f - 1, f + 1].forEach(function (d) { if (onBoard(sq + d)) out.push(sq + d); });
      return out;
    }
    if (t === E.KNIGHT || t === E.KING) {
      var steps = t === E.KNIGHT ? KNIGHT : KING;
      for (i = 0; i < 8; i++) { to = sq + steps[i]; if (onBoard(to)) out.push(to); }
      return out;
    }
    var dirs = t === E.BISHOP ? DIAG : t === E.ROOK ? ORTHO : DIAG.concat(ORTHO);
    for (i = 0; i < dirs.length; i++) {
      for (to = sq + dirs[i]; onBoard(to); to += dirs[i]) { out.push(to); if (pos.board[to]) break; }
    }
    return out;
  }

  // Lowest-value attacker of `sq` by colour `by`, or 0.
  function cheapestAttacker(pos, sq, by) {
    var best = 0;
    for (var s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      var p = pos.board[s];
      if (!p || (p & 8) !== by) continue;
      if (attacksFrom(pos, s).indexOf(sq) >= 0 && (!best || VALUE[p & 7] < VALUE[best])) best = p & 7;
    }
    return best;
  }

  function defended(pos, sq) {
    var p = pos.board[sq];
    return cheapestAttacker(pos, sq, p & 8) > 0;
  }

  // Is the piece on `sq` worth attacking: undefended, or attacked by
  // something cheaper, or the king?
  function vulnerable(pos, sq, attackerType) {
    var p = pos.board[sq], t = p & 7;
    if (t === E.KING) return true;
    if (VALUE[t] > VALUE[attackerType]) return true;
    return !defended(pos, sq);
  }

  function after(pos, m) {
    var next = E.clone(pos);
    E.makeFast(next, m);
    return next;
  }

  // Ray from `from` in direction d: first and second pieces met.
  function ray(pos, from, d) {
    var first = -1, second = -1;
    for (var s = from + d; onBoard(s); s += d) {
      if (!pos.board[s]) continue;
      if (first < 0) first = s; else { second = s; break; }
    }
    return [first, second];
  }

  function sliderDirs(t) {
    return t === E.BISHOP ? DIAG : t === E.ROOK ? ORTHO : t === E.QUEEN ? DIAG.concat(ORTHO) : [];
  }

  // ---------- detectors: each returns null or { concept, salience, detail } ----------

  function detectFork(pos, m, next) {
    var us = pos.turn, them = us ^ 8, t = (m.promo || m.piece & 7);
    if (cheapestAttacker(next, m.to, them) && !defended(next, m.to) && t !== E.PAWN && t !== E.KNIGHT) {
      // The forking piece can just be taken for free: not a real fork.
      return null;
    }
    var targets = attacksFrom(next, m.to).filter(function (s) {
      var p = next.board[s];
      return p && (p & 8) === them && (p & 7) !== E.PAWN && vulnerable(next, s, t);
    });
    if (targets.length < 2) return null;
    var names = targets.map(function (s) { return NAMES[next.board[s] & 7]; });
    return { concept: 'fork', salience: Math.min(1, targets.length / 2), detail: NAMES[t] + ' fork on ' + E.squareName(m.to) + ' hitting ' + names.join(' and '), piece: NAMES[t], targets: names };
  }

  function detectPinSkewer(pos, m, next) {
    var us = pos.turn, them = us ^ 8, t = m.promo || (m.piece & 7);
    var dirs = sliderDirs(t);
    for (var i = 0; i < dirs.length; i++) {
      var r = ray(next, m.to, dirs[i]);
      if (r[0] < 0 || r[1] < 0) continue;
      var a = next.board[r[0]], b = next.board[r[1]];
      if ((a & 8) !== them || (b & 8) !== them) continue;
      if (lined(pos, r[0], r[1], dirs[i], us)) continue;
      var va = VALUE[a & 7], vb = VALUE[b & 7];
      if (va < vb && (a & 7) !== E.PAWN && vb > VALUE[t]) {
        return { concept: 'pin', salience: (b & 7) === E.KING ? 1 : 0.7, detail: NAMES[a & 7] + ' pinned to the ' + NAMES[b & 7] };
      }
      if (va > vb && va > VALUE[t] && (!defended(next, r[1]) || VALUE[b & 7] > VALUE[t])) {
        return { concept: 'skewer', salience: 0.9, detail: NAMES[a & 7] + ' skewered, the ' + NAMES[b & 7] + ' behind it falls' };
      }
    }
    return null;
  }

  // Was the piece on `front` already pinned or skewered to `back` along
  // `d` before the move, by one of our sliders? Then the move made nothing
  // new (2026-12-16: a rook sliding along the rank it already pinned on was
  // called "a pin was there").
  function lined(pos, front, back, d, us) {
    if (!pos.board[front] || !pos.board[back]) return false;
    var r = ray(pos, back, -d);
    if (r[0] !== front || r[1] < 0) return false;
    var p = pos.board[r[1]];
    return !!p && (p & 8) === us && sliderDirs(p & 7).indexOf(d) >= 0;
  }

  function detectDiscovered(pos, m, next) {
    var us = pos.turn, them = us ^ 8;
    // A friendly slider behind the moved piece's origin now sees a target.
    var dirs = DIAG.concat(ORTHO);
    for (var i = 0; i < dirs.length; i++) {
      var back = ray(next, m.from, -dirs[i])[0];
      if (back < 0) continue;
      var p = next.board[back];
      if (!p || (p & 8) !== us || sliderDirs(p & 7).indexOf(dirs[i]) < 0) continue;
      var front = ray(next, m.from, dirs[i])[0];
      if (front < 0 || front === m.to) continue;
      var q = next.board[front];
      if ((q & 8) === them && (q & 7) !== E.PAWN && vulnerable(next, front, p & 7)) {
        // Name the squares: which piece was uncovered and what it now hits
        // ("not clear how this uncovers an attack on the knight", 2026-12-16).
        return { concept: 'discovered', salience: (q & 7) === E.KING ? 1 : 0.8,
          detail: 'moving the ' + NAMES[m.piece & 7] + ' off ' + E.squareName(m.from) + ' opened the ' + NAMES[p & 7] + ' on ' + E.squareName(back) +
            ' onto the ' + NAMES[q & 7] + ' on ' + E.squareName(front),
          line: { from: back, to: front } };
      }
    }
    return null;
  }

  function detectBackRank(pos, m, next) {
    var them = pos.turn ^ 8, t = m.promo || (m.piece & 7);
    if (t !== E.ROOK && t !== E.QUEEN) return null;
    var ksq = next.kings[them ? 1 : 0], home = them ? 7 : 0;
    if (E.rankOf(ksq) !== home || E.rankOf(m.to) !== home) return null;
    if (!E.inCheck(next)) return null;
    if (E.legalMoves(next).length) return null;
    // Boxed in by its own pawns on the next rank.
    var fwd = them ? -16 : 16, own = 0;
    [-1, 0, 1].forEach(function (d) { var s = ksq + fwd + d; if (onBoard(s) && next.board[s] === (E.PAWN | them)) own++; });
    if (own < 2) return null;
    return { concept: 'backrank', salience: 1, detail: 'the king was boxed in by its own pawns' };
  }

  function detectHanging(pos, m) {
    if (!m.captured) return null;
    var us = pos.turn, them = us ^ 8;
    var t = m.captured & 7;
    if (t === E.PAWN && !(m.flags & E.FLAG_EP) && VALUE[m.piece & 7] > 100) {
      // A loose pawn still counts when it is free.
    }
    var wasDefended = cheapestAttacker(pos, m.to, them) > 0;
    if (!wasDefended) return { concept: 'hanging', salience: Math.min(1, VALUE[t] / 300), detail: 'the ' + NAMES[t] + ' on ' + E.squareName(m.to) + ' was not protected' };
    if (VALUE[t] > VALUE[m.piece & 7]) return { concept: 'trade', salience: Math.min(1, (VALUE[t] - VALUE[m.piece & 7]) / 400), detail: 'your ' + NAMES[m.piece & 7] + ' for their ' + NAMES[t] };
    return null;
  }

  // What makes move `m` strong in `pos`? `score` is the search score of the
  // move (side to move's view), used to spot mates. Returns the most salient
  // concept, or null.
  function explain(pos, m, score) {
    if (!m) return null;
    var next = after(pos, m);
    var found = [];
    var add = function (x) { if (x) found.push(x); };
    if (score !== undefined && score > 90000) {
      var mateIn = Math.ceil((100000 - score) / 2);
      add(detectBackRank(pos, m, next));
      if (!found.length) found.push({ concept: 'mate', salience: 1, detail: mateIn <= 1 ? 'mate in one' : 'mate in ' + mateIn });
    }
    add(detectFork(pos, m, next));
    add(detectPinSkewer(pos, m, next));
    add(detectDiscovered(pos, m, next));
    add(detectHanging(pos, m));
    if (!found.length) return null;
    var order = ['backrank', 'mate', 'fork', 'skewer', 'pin', 'discovered', 'hanging', 'trade'];
    found.sort(function (a, b) { return (b.salience - a.salience) || (order.indexOf(a.concept) - order.indexOf(b.concept)); });
    var best = found[0];
    best.label = CONCEPTS[best.concept].label;
    return best;
  }

  // Does a chance recorded as `concept` (best move `uci` in `pos`) still
  // read that way with today's detectors? Older records keep the pattern
  // named when they were played; a detector fix (e.g. pins that were already
  // there) should correct them on the next rebuild. Only pin and skewer have
  // been tightened, so only they are re-checked.
  var RECHECK = { pin: 1, skewer: 1 };
  function stillHolds(pos, uci, concept, score) {
    if (!RECHECK[concept] || !pos || !uci) return true;
    var m = E.fromUCI(pos, uci);
    if (!m) return true;
    var x = explain(pos, m, score);
    return !!x && x.concept === concept;
  }

  var api = { CONCEPTS: CONCEPTS, explain: explain, attacksFrom: attacksFrom, stillHolds: stillHolds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessConcepts = api;
})(typeof self !== 'undefined' ? self : this);
