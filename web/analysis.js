/*
 * Guava Chess — move ratings for game review (D41). No DOM.
 *
 *   ply(pos, uci, budget) → { bu, best, score, second, sac, n, over }
 *       The engine's view of one position: its best move and score, the
 *       score of the move played (`uci`, may be null for the last
 *       position), the second-best score, and whether the played move gives
 *       up material. Scores are centipawns from the side to move.
 *   classify(list, k)    → class id for move k, given ply() for every
 *       position of the game (list[k] is the position before move k).
 *   evalWhite(entry, pos) → centipawns from White's side (mate clamped).
 *   winPct(cp)           → the mover's chances in percent.
 *   summary(list, player) → { counts by class, moves } for one side.
 *   CLASSES              → id → { name, sym, good } in display order.
 *
 * The tiers are the usual annotation ideas (!!, !, ?!, ?, ??) measured as
 * a drop in winning chances, the way Lichess does it (logistic curve of
 * the engine score). Names, symbols and colours are our own.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;

  // Every threshold, with where it came from.
  var CFG = {
    // Lichess's winning-chances curve: 50 + 50 * (2 / (1 + exp(-k * cp)) - 1).
    k: 0.00368208,
    // Drops in the mover's winning chances, in percent points. Lichess calls
    // 0.1 / 0.2 / 0.3 on its -1..1 scale an inaccuracy / mistake / blunder,
    // which is 5 / 10 / 15 here.
    inaccuracy: 5, mistake: 10, blunder: 15,
    // A move within this drop of the engine's best counts as best (our
    // shallow search can't separate moves closer than this). Guess.
    best: 1.5,
    // "Only move": every other move would drop this much. Guess.
    only: 15, onlyBefore: 98,   // not when every move wins anyway. Guess.
    // A chance the opponent's previous move handed over, in percent points,
    // that a "missed chance" refers to. Same as a mistake.
    chance: 10,
    // A brilliant sacrifice: the side was not already winning easily and is
    // still fine after it. Guesses.
    brilliantBefore: 92, brilliantAfter: 45
  };

  var CLASSES = {
    brilliant:  { name: 'Brilliant',     sym: '!!', good: true },
    excellent:  { name: 'Excellent',     sym: '!',  good: true },
    best:       { name: 'Best',          sym: '✓',  good: true },
    good:       { name: 'Good',          sym: '·',  good: true },
    inaccuracy: { name: 'Inaccuracy',    sym: '?!', good: false },
    mistake:    { name: 'Mistake',       sym: '?',  good: false },
    missed:     { name: 'Missed chance', sym: '○',  good: false },
    blunder:    { name: 'Blunder',       sym: '??', good: false }
  };
  var ORDER = ['brilliant', 'excellent', 'best', 'good', 'inaccuracy', 'mistake', 'missed', 'blunder'];
  var VALUE = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0 };

  function winPct(cp) {
    if (cp == null) return 50;
    if (cp > S.MATE - 1000) return 100;
    if (cp < -(S.MATE - 1000)) return 0;
    return 50 + 50 * (2 / (1 + Math.exp(-CFG.k * cp)) - 1);
  }

  // Does the move give up material? The piece lands where the opponent can
  // take it for less than it is worth (or for free), counting what it took.
  function sacrifice(pos, m) {
    if (!m || m.promo) return false;
    var moved = VALUE[E.typeOf(m.piece)], took = m.captured ? VALUE[E.typeOf(m.captured)] : 0;
    if (moved <= 1 || E.typeOf(m.piece) === E.KING) return false;
    var after = E.play(pos, E.toUCI(m));
    var cheapest = null;
    E.legalMoves(after).forEach(function (r) {
      if (r.to !== m.to) return;
      var v = VALUE[E.typeOf(r.piece)];
      if (cheapest == null || v < cheapest) cheapest = v;
    });
    if (cheapest == null) return false;
    var defended = E.attacked(after, m.to, pos.turn);
    var net = defended ? took + cheapest - moved : took - moved;
    return net <= -2;
  }

  function ply(pos, uci, budget) {
    var st = E.status(pos);
    if (st.over) {
      var mated = st.reason === 'checkmate';
      return { bu: null, best: mated ? -S.MATE : 0, score: null, second: null, sac: false, n: 0, over: true };
    }
    // Exact scores for the best few moves and the move played; the rest
    // only need to be known as worse (D49).
    var b = budget || { nodes: 300000, depth: 24 };
    var scored = S.scoreMoves(pos, { nodes: b.nodes, depth: b.depth, timeMs: b.timeMs, multiPV: b.multiPV || 4, exact: [uci] });
    var out = { bu: scored[0].uci, best: scored[0].score, score: null, second: scored.length > 1 ? scored[1].score : null, sac: false, n: scored.length, over: false,
      // The exactly scored best few, for "good moves here" (D76).
      top: scored.slice(0, b.multiPV || 4).map(function (x) { return { uci: x.uci, score: x.score }; }) };
    if (uci) {
      var hit = scored.filter(function (x) { return x.uci === uci; })[0];
      out.score = hit ? hit.score : null;
      // Best other than the move played, for "only move".
      var other = scored.filter(function (x) { return x.uci !== uci; })[0];
      out.second = other ? other.score : null;
      out.sac = sacrifice(pos, E.fromUCI(pos, uci));
    }
    return out;
  }

  function classify(list, k) {
    var e = list[k];
    if (!e || e.over || e.score == null) return null;
    var before = winPct(e.best), after = winPct(e.score), drop = before - after;
    // What the opponent's last move handed over (from its side).
    var p = k > 0 ? list[k - 1] : null;
    var handed = p && p.score != null ? winPct(p.best) - winPct(p.score) : 0;
    if (drop <= CFG.best) {
      if (e.sac && before <= CFG.brilliantBefore && after >= CFG.brilliantAfter) return 'brilliant';
      if (e.second != null && e.n > 1 && before - winPct(e.second) >= CFG.only && before <= CFG.onlyBefore) return 'excellent';
      return 'best';
    }
    if (handed >= CFG.chance && drop >= CFG.inaccuracy && !(drop >= CFG.blunder && after < 50)) return 'missed';
    if (drop >= CFG.blunder) return 'blunder';
    if (drop >= CFG.mistake) return 'mistake';
    if (drop >= CFG.inaccuracy) return 'inaccuracy';
    return 'good';
  }

  function evalWhite(entry, pos) {
    if (!entry) return null;
    var cp = Math.max(-S.MATE, Math.min(S.MATE, entry.best));
    return pos.turn === E.WHITE ? cp : -cp;
  }

  // Counts for one side (player = E.WHITE or E.BLACK) over a game.
  function summary(list, positions, player) {
    var counts = {}, moves = 0;
    ORDER.forEach(function (c) { counts[c] = 0; });
    for (var k = 0; k < list.length; k++) {
      if (!positions[k] || positions[k].turn !== player) continue;
      var c = classify(list, k);
      if (!c) continue;
      counts[c]++; moves++;
    }
    return { counts: counts, moves: moves };
  }

  var api = { ply: ply, classify: classify, evalWhite: evalWhite, winPct: winPct, summary: summary, sacrifice: sacrifice, CLASSES: CLASSES, ORDER: ORDER, CFG: CFG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessAnalysis = api;
})(typeof self !== 'undefined' ? self : this);
