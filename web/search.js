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
  // The trained evaluation (D49), when its weights are present.
  var NN = typeof require !== 'undefined' ? require('./nnue.js') : root.ChessNNUE;
  if (NN && !NN.ready()) NN = null;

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

  // Static evaluation, centipawns from the side to move: the trained
  // network when it is loaded, else the hand-written one below.
  function evaluate(pos) { return NN && useNN ? NN.evaluate(pos) : hce(pos); }
  var useNN = true;
  function setNeural(on) { useNN = !!on; ttClear(); }

  // Hand-written evaluation: material and piece-square tables, tapered.
  function hce(pos) {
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

  // ---------- search (D49) ----------
  //
  // Alpha-beta in the principal-variation form, with the usual modern
  // pieces, each from the Chess Programming Wiki: a transposition table
  // (Zobrist keys), null-move pruning, reverse futility pruning, late move
  // reductions and late move pruning, static exchange evaluation for
  // ordering and quiescence, killer and history ordering, check extension,
  // and repetition detection inside the tree. The numbers are the common
  // starting values from that literature; tools/bench measures the result.

  var SEARCH = {
    ttBits: 18,          // 262,144 entries, ~4 MB. Fits a phone. Guess.
    rfpMargin: 80,       // reverse futility, cp per ply of depth (CPW). Literature value.
    rfpDepth: 6,
    nullMinDepth: 3,     // null move R = 3 + depth / 6 (CPW "Null Move Pruning").
    lmrMinDepth: 3,      // LMR from depth 3, after the first 3 moves (CPW).
    lmrMoves: 3,
    lmpDepth: 3,         // late move pruning: quiet moves beyond 3 + d*d at depth <= 3.
    deltaMargin: 200     // quiescence delta pruning margin, cp. Literature value.
  };

  // Zobrist keys, two 32-bit halves from a fixed seed so every device agrees.
  var ZL = new Int32Array(16 * 128), ZH = new Int32Array(16 * 128);
  var ZCL = new Int32Array(16), ZCH = new Int32Array(16), ZEL = new Int32Array(8), ZEH = new Int32Array(8);
  var ZSL, ZSH;
  (function () {
    var s = 0x9E3779B9 | 0;
    function rnd() { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s | 0; }
    for (var i = 0; i < 16 * 128; i++) { ZL[i] = rnd(); ZH[i] = rnd(); }
    for (i = 0; i < 16; i++) { ZCL[i] = rnd(); ZCH[i] = rnd(); }
    for (i = 0; i < 8; i++) { ZEL[i] = rnd(); ZEH[i] = rnd(); }
    ZSL = rnd(); ZSH = rnd();
  })();

  var CASTLE_MASK = [];
  for (var ci = 0; ci < 128; ci++) CASTLE_MASK.push(15);
  CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14; CASTLE_MASK[4] = 12;
  CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11; CASTLE_MASK[116] = 3;

  // The en passant square counts only when a capture there is possible,
  // the same rule as engine.js repetitionKey (FIDE 9.2).
  function epCounts(b, ep, turn) {
    if (ep < 0) return false;
    var sq = ep + (turn ? 16 : -16), pawn = 1 | turn;
    return (!((sq - 1) & 0x88) && b[sq - 1] === pawn) || (!((sq + 1) & 0x88) && b[sq + 1] === pawn);
  }

  var keyLo = 0, keyHi = 0;
  // Searches with the hand-written evaluation use other keys, so the two
  // evaluations never share hash table entries.
  var salt = 0;
  function hashOf(pos) {
    var b = pos.board, lo = salt, hi = salt;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      if (b[sq]) { lo ^= ZL[b[sq] * 128 + sq]; hi ^= ZH[b[sq] * 128 + sq]; }
    }
    lo ^= ZCL[pos.castling]; hi ^= ZCH[pos.castling];
    if (epCounts(b, pos.ep, pos.turn)) { lo ^= ZEL[pos.ep & 7]; hi ^= ZEH[pos.ep & 7]; }
    if (pos.turn) { lo ^= ZSL; hi ^= ZSH; }
    keyLo = lo; keyHi = hi;
  }

  // Key after move m from pos (called before the move is made).
  function hashMove(pos, m, lo, hi) {
    var b = pos.board, us = pos.turn, p = m.piece, placed = m.promo ? (m.promo | us) : p, i;
    i = p * 128 + m.from; lo ^= ZL[i]; hi ^= ZH[i];
    i = placed * 128 + m.to; lo ^= ZL[i]; hi ^= ZH[i];
    if (m.captured) {
      var cs = (m.flags & 2) ? m.to + (us ? 16 : -16) : m.to;
      i = m.captured * 128 + cs; lo ^= ZL[i]; hi ^= ZH[i];
    }
    if (m.flags & 4) {
      var rook = 4 | us, rf = m.to > m.from ? m.from + 3 : m.from - 4, rt = m.to > m.from ? m.from + 1 : m.from - 1;
      lo ^= ZL[rook * 128 + rf] ^ ZL[rook * 128 + rt]; hi ^= ZH[rook * 128 + rf] ^ ZH[rook * 128 + rt];
    }
    var nc = pos.castling & CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    if (nc !== pos.castling) { lo ^= ZCL[pos.castling] ^ ZCL[nc]; hi ^= ZCH[pos.castling] ^ ZCH[nc]; }
    if (epCounts(b, pos.ep, us)) { lo ^= ZEL[pos.ep & 7]; hi ^= ZEH[pos.ep & 7]; }
    if (m.flags & 8) {
      var them = us ^ 8, pawn = 1 | them, t = m.to;
      if ((!((t - 1) & 0x88) && b[t - 1] === pawn) || (!((t + 1) & 0x88) && b[t + 1] === pawn)) {
        lo ^= ZEL[t & 7]; hi ^= ZEH[t & 7];
      }
    }
    keyLo = lo ^ ZSL; keyHi = hi ^ ZSH;
  }

  // Transposition table, kept between calls (the game asks about one
  // position after another). Mate scores are stored relative to the node.
  var TT_SIZE = 1 << SEARCH.ttBits, TT_MASK = TT_SIZE - 1;
  var ttLo = new Int32Array(TT_SIZE), ttHi = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE);
  var ttScore = new Int32Array(TT_SIZE), ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE);
  var EXACT = 1, LOWER = 2, UPPER = 3;
  var ttEvalVersion = 0;   // bumped when the evaluation changes, to empty the table

  function ttClear() { ttFlag.fill(0); }
  function encode(m) { return m.from | (m.to << 7) | (m.promo << 14); }
  function toTT(s, ply) { return s > MATE_BOUND ? s + ply : s < -MATE_BOUND ? s - ply : s; }
  function fromTT(s, ply) { return s > MATE_BOUND ? s - ply : s < -MATE_BOUND ? s + ply : s; }

  function ttStore(lo, hi, depth, flag, score, move, ply) {
    var i = lo & TT_MASK;
    if (ttFlag[i] && ttLo[i] === lo && ttHi[i] === hi && ttDepth[i] > depth && flag !== EXACT) return;
    ttLo[i] = lo; ttHi[i] = hi; ttDepth[i] = depth; ttFlag[i] = flag;
    ttScore[i] = toTT(score, ply);
    if (move || !(ttFlag[i] && ttLo[i] === lo)) ttMove[i] = move;
  }

  // Static exchange evaluation: what the side making capture m nets on its
  // square if both sides recapture with their cheapest piece (CPW "SEE").
  var SEE_VALUE = [0, 100, 300, 300, 500, 900, 20000];
  function leastAttacker(b, sq, by) {
    var i, s, p, d;
    var pawnFrom = by ? [sq + 15, sq + 17] : [sq - 15, sq - 17];
    for (i = 0; i < 2; i++) { s = pawnFrom[i]; if (!(s & 0x88) && b[s] === (1 | by)) return s; }
    for (i = 0; i < 8; i++) { s = sq + KNIGHT_STEPS[i]; if (!(s & 0x88) && b[s] === (2 | by)) return s; }
    var bestSq = -1, bestT = 7;
    for (i = 0; i < 8; i++) {
      d = DIRS[i]; s = sq + d;
      while (!(s & 0x88)) {
        p = b[s];
        if (p) {
          if ((p & 8) === by) {
            var t = p & 7;
            if (((t === 3 && i >= 4) || (t === 4 && i < 4) || t === 5) && t < bestT) { bestT = t; bestSq = s; }
          }
          break;
        }
        s += d;
      }
    }
    if (bestSq >= 0) return bestSq;
    for (i = 0; i < 8; i++) { s = sq + DIRS[i]; if (!(s & 0x88) && b[s] === (6 | by)) return s; }
    return -1;
  }
  var KNIGHT_STEPS = [33, 31, 18, 14, -14, -18, -31, -33];
  var DIRS = [1, -1, 16, -16, 15, 17, -15, -17];

  function see(pos, m) {
    var b = pos.board, sq = m.to, gain = [], d = 0, side = pos.turn;
    var moved = [], movedP = [];
    gain[0] = m.captured ? SEE_VALUE[m.captured & 7] : 0;
    var attackerVal = SEE_VALUE[(m.promo || m.piece) & 7];
    moved.push(m.from); movedP.push(b[m.from]); b[m.from] = 0;
    var occupant = b[sq]; b[sq] = m.promo ? (m.promo | side) : m.piece;
    side ^= 8;
    for (;;) {
      var from = leastAttacker(b, sq, side);
      if (from < 0) break;
      d++;
      gain[d] = attackerVal - gain[d - 1];
      if (Math.max(-gain[d - 1], gain[d]) < 0) break;
      attackerVal = SEE_VALUE[b[from] & 7];
      moved.push(from); movedP.push(b[from]); b[sq] = b[from]; b[from] = 0;
      side ^= 8;
    }
    for (var k = moved.length - 1; k >= 0; k--) b[moved[k]] = movedP[k];
    b[sq] = occupant;
    for (; d > 0; d--) gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
    return gain[0];
  }

  var LMR = [];
  for (var ld = 0; ld < 64; ld++) {
    LMR.push(new Int8Array(64));
    for (var lm = 1; lm < 64; lm++) LMR[ld][lm] = ld && lm ? Math.floor(0.75 + Math.log(ld) * Math.log(lm) / 2.25) : 0;
  }

  function Searcher(opts) {
    opts = opts || {};
    this.maxNodes = opts.nodes || 200000;
    this.deadline = opts.timeMs ? now() + opts.timeMs : 0;
    this.nodes = 0;
    this.stopped = false;
    this.killers = [];
    this.history = new Int32Array(16 * 128);
    this.kl = new Int32Array(512); this.kh = new Int32Array(512);
    this.base = 0;   // index in kl/kh of the root position
    this.nn = !!(NN && useNN) && !opts.hce;
    salt = this.nn ? 0 : 0x5bd1e995;
  }

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  Searcher.prototype.evalAt = function (pos, ply) { return this.nn ? NN.evalAt(pos, ply) : hce(pos); };

  Searcher.prototype.checkStop = function () {
    if (this.nodes >= this.maxNodes) this.stopped = true;
    else if (this.deadline && (this.nodes & 1023) === 0 && now() > this.deadline) this.stopped = true;
    return this.stopped;
  };

  // Keys of the game so far (before the root), for repetition in the tree.
  Searcher.prototype.setRoot = function (pos) {
    var h = pos.history || [], n = 0;
    for (var i = Math.max(0, h.length - 101); i < h.length - 1; i++) {
      hashOf(E.fromFEN(h[i] + ' 0 1'));
      this.kl[n] = keyLo; this.kh[n] = keyHi; n++;
    }
    hashOf(pos);
    this.kl[n] = keyLo; this.kh[n] = keyHi;
    this.base = n;
  };

  Searcher.prototype.repeated = function (idx, halfmove) {
    var lo = this.kl[idx], hi = this.kh[idx], stop = Math.max(0, idx - halfmove);
    for (var j = idx - 2; j >= stop; j -= 2) if (this.kl[j] === lo && this.kh[j] === hi) return true;
    return false;
  };

  function sameMove(a, b) { return !!b && a.from === b.from && a.to === b.to && a.promo === b.promo; }

  Searcher.prototype.order = function (pos, moves, ttm, ply) {
    var killers = this.killers[ply], hist = this.history;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], o;
      if (ttm && encode(m) === ttm) o = 1e9;
      else if (m.captured) {
        var victim = VALUE[m.captured & 7], attacker = VALUE[m.piece & 7];
        o = (victim >= attacker || see(pos, m) >= 0) ? 1e8 + victim * 10 - attacker / 10 : -1e6 + victim;
      }
      else if (m.promo) o = m.promo === 5 ? 1e8 + 9000 : -2e6;
      else if (killers && sameMove(m, killers[0])) o = 9e7;
      else if (killers && sameMove(m, killers[1])) o = 8e7;
      else o = hist[(m.piece & 15) * 128 + m.to];
      m._o = o;
    }
    moves.sort(function (a, b) { return b._o - a._o; });
    return moves;
  };

  Searcher.prototype.quiesce = function (pos, alpha, beta, ply) {
    this.nodes++;
    if (this.checkStop()) return 0;
    var stand = this.evalAt(pos, ply);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply >= 120) return stand;
    var moves = E.pseudoMoves(pos, true), us = pos.turn;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      m._o = m.captured ? VALUE[m.captured & 7] * 10 - VALUE[m.piece & 7] / 10 : 0;
      if (m.promo) m._o += VALUE[m.promo] * 10;
    }
    moves.sort(function (a, b) { return b._o - a._o; });
    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      if (m.promo && m.promo !== 5) continue;
      if (!m.promo && stand + VALUE[m.captured & 7] + SEARCH.deltaMargin < alpha) continue;
      if (!m.promo && VALUE[m.captured & 7] < VALUE[m.piece & 7] && see(pos, m) < 0) continue;
      if (this.nn) NN.update(pos, m, ply);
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

  function hasPieces(pos, us) {
    var b = pos.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (p && (p & 8) === us && (p & 7) > 1 && (p & 7) < 6) return true;
    }
    return false;
  }

  // idx: index of this position in kl/kh (its key is already there).
  Searcher.prototype.alphabeta = function (pos, depth, alpha, beta, ply, pv, idx, noNull) {
    var us = pos.turn, them = us ^ 8;
    var checked = E.attacked(pos, pos.kings[us ? 1 : 0], them);
    if (checked) depth++;
    if (depth <= 0) return this.quiesce(pos, alpha, beta, ply);
    this.nodes++;
    if (this.checkStop()) return 0;
    if (pos.halfmove >= 100 || this.repeated(idx, pos.halfmove)) return 0;
    if (ply >= 120) return this.evalAt(pos, ply);

    var lo = this.kl[idx], hi = this.kh[idx], ti = lo & TT_MASK, ttm = 0;
    if (ttFlag[ti] && ttLo[ti] === lo && ttHi[ti] === hi) {
      ttm = ttMove[ti];
      if (!pv && ttDepth[ti] >= depth) {
        var ts = fromTT(ttScore[ti], ply), tf = ttFlag[ti];
        if (tf === EXACT || (tf === LOWER && ts >= beta) || (tf === UPPER && ts <= alpha)) return ts;
      }
    }

    var staticEval = checked ? -INF : this.evalAt(pos, ply);
    if (!pv && !checked && Math.abs(beta) < MATE_BOUND) {
      if (depth <= SEARCH.rfpDepth && staticEval - SEARCH.rfpMargin * depth >= beta) return staticEval;
      if (!noNull && depth >= SEARCH.nullMinDepth && staticEval >= beta && hasPieces(pos, us)) {
        var R = 3 + ((depth / 6) | 0), ep = pos.ep;
        var nlo = lo ^ ZSL, nhi = hi ^ ZSH;
        if (epCounts(pos.board, ep, us)) { nlo ^= ZEL[ep & 7]; nhi ^= ZEH[ep & 7]; }
        pos.turn = them; pos.ep = -1; pos.halfmove++;
        if (this.nn) NN.copy(ply);
        this.kl[idx + 1] = nlo; this.kh[idx + 1] = nhi;
        var ns = -this.alphabeta(pos, depth - 1 - R, -beta, -beta + 1, ply + 1, false, idx + 1, true);
        pos.turn = us; pos.ep = ep; pos.halfmove--;
        if (this.stopped) return 0;
        if (ns >= beta) return ns > MATE_BOUND ? beta : ns;
      }
    }

    var killers = this.killers[ply] || (this.killers[ply] = [null, null]);
    var moves = this.order(pos, E.pseudoMoves(pos, false), ttm, ply);
    var legal = 0, best = -INF, bestMove = 0, origAlpha = alpha, quietsTried = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], quiet = !m.captured && !m.promo;
      hashMove(pos, m, lo, hi);
      if (this.nn) NN.update(pos, m, ply);
      var u = E.makeFast(pos, m);
      if (E.attacked(pos, pos.kings[us ? 1 : 0], them)) { E.unmake(pos, m, u); continue; }
      legal++;
      var givesCheck = E.attacked(pos, pos.kings[them ? 1 : 0], us);
      if (!pv && !checked && quiet && !givesCheck && depth <= SEARCH.lmpDepth && legal > 3 + depth * depth && best > -MATE_BOUND) {
        E.unmake(pos, m, u); continue;
      }
      this.kl[idx + 1] = keyLo; this.kh[idx + 1] = keyHi;
      var s;
      if (legal === 1) s = -this.alphabeta(pos, depth - 1, -beta, -alpha, ply + 1, pv, idx + 1, false);
      else {
        var r = 0;
        if (depth >= SEARCH.lmrMinDepth && quiet && !checked && !givesCheck && legal > SEARCH.lmrMoves) {
          r = LMR[Math.min(depth, 63)][Math.min(legal, 63)];
          if (pv) r--;
          if (m._o >= 8e7) r--;
          if (r < 0) r = 0;
          if (r > depth - 2) r = depth - 2;
        }
        s = -this.alphabeta(pos, depth - 1 - r, -alpha - 1, -alpha, ply + 1, false, idx + 1, false);
        if (s > alpha && r > 0) s = -this.alphabeta(pos, depth - 1, -alpha - 1, -alpha, ply + 1, false, idx + 1, false);
        if (s > alpha && s < beta && pv) s = -this.alphabeta(pos, depth - 1, -beta, -alpha, ply + 1, true, idx + 1, false);
      }
      E.unmake(pos, m, u);
      if (this.stopped) return 0;
      if (s > best) { best = s; bestMove = encode(m); }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (quiet) {
          if (!sameMove(m, killers[0])) { killers[1] = killers[0]; killers[0] = m; }
          var h = this.history, bonus = depth * depth;
          h[(m.piece & 15) * 128 + m.to] += bonus;
          for (var q = 0; q < quietsTried.length; q++) h[(quietsTried[q].piece & 15) * 128 + quietsTried[q].to] -= bonus;
        }
        break;
      }
      if (quiet) quietsTried.push(m);
    }
    if (!legal) return checked ? -(MATE - ply) : 0;
    ttStore(lo, hi, depth, best >= beta ? LOWER : best > origAlpha ? EXACT : UPPER, best, bestMove, ply);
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
    // opts.multiPV: score exactly only the best this many moves, and give
    // the rest an upper bound; opts.exact: UCI moves always scored exactly
    // (the move played). Without multiPV every move is exact.
    var multiPV = opts.multiPV || 0, exact = {};
    (opts.exact || []).forEach(function (u) { if (u) exact[u] = 1; });
    s.setRoot(work);
    var rootIdx = s.base;
    if (s.nn) NN.refresh(work, 0);
    for (var d = 1; d <= maxDepth && result.length; d++) {
      var scored = [], tops = [];
      for (var i = 0; i < result.length; i++) {
        var m = result[i].move;
        if (s.nn) NN.update(work, m, 0);
        var u = E.make(work, m);
        var sc;
        // A move that repeats a position for the third time is a draw.
        if (E.repetitions(work) >= 3 || (work.halfmove >= 100)) sc = 0;
        else if (!E.legalMoves(work).length) sc = E.inCheck(work) ? MATE - 1 : 0;
        else {
          hashOf(work);
          s.kl[rootIdx + 1] = keyLo; s.kh[rootIdx + 1] = keyHi;
          if (!multiPV || tops.length < multiPV || exact[result[i].uci]) sc = -s.alphabeta(work, d - 1, -INF, INF, 1, true, rootIdx + 1, false);
          else {
            // Only the best `multiPV` moves need an exact score; the rest
            // get an upper bound (they are at least that bad).
            var floor = tops[multiPV - 1];
            sc = -s.alphabeta(work, d - 1, -floor - 1, -floor, 1, false, rootIdx + 1, false);
            if (sc > floor && !s.stopped) sc = -s.alphabeta(work, d - 1, -INF, -floor, 1, true, rootIdx + 1, false);
          }
        }
        E.unmake(work, m, u);
        if (s.stopped) break;
        scored.push({ move: m, uci: result[i].uci, score: sc });
        if (multiPV) { tops.push(sc); tops.sort(function (a, b) { return b - a; }); }
      }
      if (s.stopped && d > 1) break;
      if (scored.length === result.length) {
        scored.sort(function (a, b) { return b.score - a.score; });
        result = scored;
        completed = d;
        if (Math.abs(result[0].score) > MATE_BOUND && d >= 2 * mateIn(result[0].score) * (result[0].score > 0 ? 1 : -1)) break;
      } else if (d === 1) {
        // Budget too small to finish depth 1: fall back to static eval.
        result = result.map(function (r) {
          var u = E.makeFast(work, r.move);
          var sc = s.nn ? -evaluate(work) : -hce(work);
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
    evaluate: evaluate, hce: hce, setNeural: setNeural, neural: function () { return !!(NN && useNN); }, material: material,
    scoreMoves: scoreMoves, bestMove: bestMove,
    isMateScore: isMateScore, mateIn: mateIn,
    see: see, clearHash: ttClear, SEARCH: SEARCH,
    // For tests: the Zobrist key of a position, and the key after a move.
    hashKey: function (pos) { hashOf(pos); return [keyLo, keyHi]; },
    hashAfter: function (pos, m) { hashOf(pos); hashMove(pos, m, keyLo, keyHi); return [keyLo, keyHi]; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessSearch = api;
})(typeof window !== 'undefined' ? window : this);
