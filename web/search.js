/*
 * Chess — search.
 *
 * Our own engine (see docs/DECISIONS.md D3): material + piece-square
 * evaluation with a middlegame/endgame blend, alpha-beta with quiescence,
 * iterative deepening under a node or time budget, MVV-LVA and killer move
 * ordering. Strong enough to see every one-to-three-pawn tactic a player
 * under ~1800 meets, small enough to read in one sitting.
 *
 * The mentor does not want "the best move"; it wants a score for every legal
 * move so it can choose among them. scoreMoves() gives that.
 *
 * Scores are centipawns from the side to move's point of view. Mate is
 * MATE - plies, so a shorter mate scores higher.
 *
 * No DOM. Runs in the game, in a worker and in Node.
 */
(function (root) {
  'use strict';

  var E = typeof require !== 'undefined' ? require('./engine.js') : root.ChessEngine;

  var MATE = 100000;
  var MATE_BOUND = MATE - 1000;
  var INF = 1000000;

  // Piece values, middlegame and endgame (centipawns). Index by type 1..6.
  var VALUE_MG = [0, 82, 337, 365, 477, 1025, 0];
  var VALUE_EG = [0, 94, 281, 297, 512, 936, 0];
  // A plain value for exchanges and for the mentor's talk of "pawns won".
  var VALUE = [0, 100, 300, 320, 500, 900, 20000];
  var PHASE_WEIGHT = [0, 0, 1, 1, 2, 4, 0]; // full board = 24

  // Piece-square tables, written from White's side, a8 first (as you look at
  // a board), 64 entries. Hand-written in the spirit of the "simplified
  // evaluation function"; tuned later by self-play if it matters.
  var PST_MG = [], PST_EG = [];
  PST_MG[1] = [
     0,  0,  0,  0,  0,  0,  0,  0,
    60, 60, 60, 60, 60, 60, 60, 60,
    15, 15, 25, 35, 35, 25, 15, 15,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  5, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0];
  PST_EG[1] = [
     0,  0,  0,  0,  0,  0,  0,  0,
   120,120,110,100,100,110,120,120,
    70, 70, 60, 50, 50, 60, 70, 70,
    35, 30, 25, 20, 20, 25, 30, 35,
    15, 15, 10,  5,  5, 10, 15, 15,
     5,  5,  0,  0,  0,  0,  5,  5,
     0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0];
  PST_MG[2] = [
   -50,-40,-30,-30,-30,-30,-40,-50,
   -40,-20,  0,  0,  0,  0,-20,-40,
   -30,  0, 10, 15, 15, 10,  0,-30,
   -30,  5, 15, 20, 20, 15,  5,-30,
   -30,  0, 15, 20, 20, 15,  0,-30,
   -30,  5, 10, 15, 15, 10,  5,-30,
   -40,-20,  0,  5,  5,  0,-20,-40,
   -50,-35,-30,-30,-30,-30,-35,-50];
  PST_EG[2] = PST_MG[2];
  PST_MG[3] = [
   -20,-10,-10,-10,-10,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5, 10, 10,  5,  0,-10,
   -10,  5,  5, 10, 10,  5,  5,-10,
   -10,  0, 10, 10, 10, 10,  0,-10,
   -10, 10, 10, 10, 10, 10, 10,-10,
   -10,  5,  0,  0,  0,  0,  5,-10,
   -20,-10,-15,-10,-10,-15,-10,-20];
  PST_EG[3] = PST_MG[3];
  PST_MG[4] = [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0];
  PST_EG[4] = PST_MG[4];
  PST_MG[5] = [
   -20,-10,-10, -5, -5,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5,  5,  5,  5,  0,-10,
    -5,  0,  5,  5,  5,  5,  0, -5,
     0,  0,  5,  5,  5,  5,  0, -5,
   -10,  5,  5,  5,  5,  5,  0,-10,
   -10,  0,  5,  0,  0,  0,  0,-10,
   -20,-10,-10, -5, -5,-10,-10,-20];
  PST_EG[5] = PST_MG[5];
  PST_MG[6] = [
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -20,-30,-30,-40,-40,-30,-30,-20,
   -10,-20,-20,-20,-20,-20,-20,-10,
    20, 20,  0,  0,  0,  0, 20, 20,
    20, 30, 10,  0,  0, 10, 30, 20];
  PST_EG[6] = [
   -50,-40,-30,-20,-20,-30,-40,-50,
   -30,-20,-10,  0,  0,-10,-20,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-30,  0,  0,  0,  0,-30,-30,
   -50,-30,-30,-30,-30,-30,-30,-50];

  // Index into a table for a piece of colour c on 0x88 square sq.
  function pstIndex(sq, c) {
    var rank = sq >> 4, file = sq & 7;
    return c ? rank * 8 + file : (7 - rank) * 8 + file;
  }

  // Static evaluation, centipawns from the side to move.
  function evaluate(pos) {
    var b = pos.board, mg = 0, eg = 0, phase = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p) continue;
      var t = p & 7, c = p & 8, i = pstIndex(sq, c);
      var m = VALUE_MG[t] + PST_MG[t][i], e = VALUE_EG[t] + PST_EG[t][i];
      if (c) { mg -= m; eg -= e; } else { mg += m; eg += e; }
      phase += PHASE_WEIGHT[t];
    }
    if (phase > 24) phase = 24;
    var score = Math.round((mg * phase + eg * (24 - phase)) / 24);
    return pos.turn ? -score : score;
  }

  // Material only, from White's side (for the mentor's "who is ahead").
  function material(pos) {
    var b = pos.board, s = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p || (p & 7) === 6) continue;
      s += (p & 8) ? -VALUE[p & 7] : VALUE[p & 7];
    }
    return s;
  }

  // ---------- search ----------

  function Searcher(opts) {
    opts = opts || {};
    this.maxNodes = opts.nodes || 200000;
    this.deadline = opts.timeMs ? now() + opts.timeMs : 0;
    this.nodes = 0;
    this.stopped = false;
    this.killers = [];
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  Searcher.prototype.checkStop = function () {
    if (this.nodes >= this.maxNodes) this.stopped = true;
    else if (this.deadline && (this.nodes & 1023) === 0 && now() > this.deadline) this.stopped = true;
    return this.stopped;
  };

  function orderScore(m, killers) {
    if (m.captured) return 10000 + VALUE[m.captured & 7] * 10 - VALUE[m.piece & 7] / 10;
    if (m.promo) return 9000 + VALUE[m.promo];
    if (killers && (sameMove(m, killers[0]) || sameMove(m, killers[1]))) return 8000;
    return 0;
  }

  function sameMove(a, b) { return !!b && a.from === b.from && a.to === b.to && a.promo === b.promo; }

  function sortMoves(moves, killers) {
    for (var i = 0; i < moves.length; i++) moves[i]._o = orderScore(moves[i], killers);
    moves.sort(function (a, b) { return b._o - a._o; });
    return moves;
  }

  // Legal moves without allocating the legality check twice: we generate
  // pseudo-legal moves and skip those that leave our king in check.
  Searcher.prototype.quiesce = function (pos, alpha, beta, ply) {
    this.nodes++;
    if (this.checkStop()) return 0;
    var stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var moves = sortMoves(E.pseudoMoves(pos, true), null), us = pos.turn;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      // Delta pruning: even winning this piece can't reach alpha.
      if (!m.promo && stand + VALUE[m.captured & 7] + 200 < alpha) continue;
      var u = E.makeFast(pos, m);
      if (E.attacked(pos, pos.kings[us ? 1 : 0], us ^ 8)) { E.unmake(pos, m, u); continue; }
      var s = -this.quiesce(pos, -beta, -alpha, ply + 1);
      E.unmake(pos, m, u);
      if (this.stopped) return 0;
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  };

  Searcher.prototype.alphabeta = function (pos, depth, alpha, beta, ply) {
    var us = pos.turn;
    var checked = E.attacked(pos, pos.kings[us ? 1 : 0], us ^ 8);
    if (checked) depth++; // check extension
    if (depth <= 0) return this.quiesce(pos, alpha, beta, ply);
    this.nodes++;
    if (this.checkStop()) return 0;
    if (pos.halfmove >= 100) return 0;

    var killers = this.killers[ply] || (this.killers[ply] = [null, null]);
    var moves = sortMoves(E.pseudoMoves(pos, false), killers);
    var legal = 0, best = -INF;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var u = E.makeFast(pos, m);
      if (E.attacked(pos, pos.kings[us ? 1 : 0], us ^ 8)) { E.unmake(pos, m, u); continue; }
      legal++;
      var s = -this.alphabeta(pos, depth - 1, -beta, -alpha, ply + 1);
      E.unmake(pos, m, u);
      if (this.stopped) return 0;
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (!m.captured) { killers[1] = killers[0]; killers[0] = m; }
        break;
      }
    }
    if (!legal) return checked ? -(MATE - ply) : 0;
    return best;
  };

  // Score every legal move at the root. Returns [{ move, score, uci }]
  // sorted best first, scores from the side to move's point of view, plus
  // the depth fully completed. Every move is searched with a full window so
  // the scores are exact (to that depth), not just "worse than the best".
  function scoreMoves(pos, opts) {
    opts = opts || {};
    var work = E.clone(pos);
    var s = new Searcher(opts);
    var maxDepth = opts.depth || 64;
    var moves = E.legalMoves(work);
    var result = moves.map(function (m) { return { move: m, uci: E.toUCI(m), score: 0 }; });
    var completed = 0;
    for (var d = 1; d <= maxDepth && result.length; d++) {
      var scored = [];
      for (var i = 0; i < result.length; i++) {
        var m = result[i].move;
        var u = E.make(work, m);
        var sc;
        // A move that repeats a position for the third time is a draw.
        if (E.repetitions(work) >= 3 || (work.halfmove >= 100)) sc = 0;
        else if (!E.legalMoves(work).length) sc = E.inCheck(work) ? MATE - 1 : 0;
        else sc = -s.alphabeta(work, d - 1, -INF, INF, 1);
        E.unmake(work, m, u);
        if (s.stopped) break;
        scored.push({ move: m, uci: result[i].uci, score: sc });
      }
      if (s.stopped && d > 1) break;
      if (scored.length === result.length) {
        scored.sort(function (a, b) { return b.score - a.score; });
        result = scored;
        completed = d;
        if (Math.abs(result[0].score) > MATE_BOUND) break;
      } else if (d === 1) {
        // Budget too small to finish depth 1: fall back to static eval.
        result = result.map(function (r) {
          var u = E.makeFast(work, r.move);
          var sc = -evaluate(work);
          E.unmake(work, r.move, u);
          return { move: r.move, uci: r.uci, score: sc };
        }).sort(function (a, b) { return b.score - a.score; });
        break;
      }
      if (s.stopped) break;
    }
    result.depth = completed;
    result.nodes = s.nodes;
    return result;
  }

  // Best move and its score.
  function bestMove(pos, opts) {
    var scored = scoreMoves(pos, opts);
    if (!scored.length) return null;
    return { move: scored[0].move, uci: scored[0].uci, score: scored[0].score, depth: scored.depth, nodes: scored.nodes };
  }

  function isMateScore(s) { return Math.abs(s) > MATE_BOUND; }
  function mateIn(s) { return isMateScore(s) ? Math.ceil((MATE - Math.abs(s)) / 2) * (s > 0 ? 1 : -1) : 0; }

  var api = {
    MATE: MATE, VALUE: VALUE,
    evaluate: evaluate, material: material,
    scoreMoves: scoreMoves, bestMove: bestMove,
    isMateScore: isMateScore, mateIn: mateIn
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessSearch = api;
})(typeof window !== 'undefined' ? window : this);
