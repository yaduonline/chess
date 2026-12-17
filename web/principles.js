/*
 * Guava Chess — principles and defence: what a player's move says beyond
 * tactics (M9, curriculum D32, decision D34).
 *
 * After each player move, `observe` returns what the move showed about the
 * opening principles and about defence, as observations
 *   { concept, found, difficulty, detail }
 * that the learner folds in exactly like a tactic chance (Elo-like rating
 * per concept). An observation is made only when the principle was really
 * at stake: a good move that follows it existed, or the move broke it at a
 * cost. A strong move that ignores a principle is never marked as a miss
 * (chess beats rules of thumb).
 *
 * Inputs: the position before the move, the player's uci, and `scored`, the
 * search's scores for every legal move (side to move's view, best first),
 * which turn.js already has. Defence also takes a small search of the
 * opponent's options if it were their move (a "null move"): what was
 * threatened. No DOM.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;
  var C = req ? require('./concepts.js') : root.ChessConcepts;
  var K = req ? require('./curriculum.js') : root.ChessCurriculum;
  var M = req ? require('./mentor.js') : root.ChessMentor;

  // Thresholds in centipawns: mentor.js DEFAULTS.principles.
  var T = M.DEFAULTS.principles;

  var HOME = {};
  HOME[E.WHITE] = { 1: E.KNIGHT, 6: E.KNIGHT, 2: E.BISHOP, 5: E.BISHOP };
  HOME[E.BLACK] = { 113: E.KNIGHT, 118: E.KNIGHT, 114: E.BISHOP, 117: E.BISHOP };

  function rating(id) { return K.byId[id].rating; }
  function obs(id, found, detail) { return { concept: id, found: !!found, difficulty: rating(id), detail: detail }; }

  function undeveloped(pos, us) {
    var n = 0, h = HOME[us];
    Object.keys(h).forEach(function (sq) { if (pos.board[+sq] === (h[sq] | us)) n++; });
    return n;
  }
  function isDevelop(pos, m) {
    var h = HOME[pos.turn];
    return h[m.from] !== undefined && pos.board[m.from] === (h[m.from] | pos.turn);
  }
  function isMinor(p) { var t = p & 7; return t === E.KNIGHT || t === E.BISHOP; }
  function centralPawn(m, pos) {
    if ((pos.board[m.from] & 7) !== E.PAWN) return false;
    var f = m.to & 7, r = m.to >> 4;
    return (f === 3 || f === 4) && (r === 3 || r === 4);
  }
  function centralPawns(pos, us) {
    var n = 0;
    [51, 52, 67, 68].forEach(function (sq) { if (pos.board[sq] === (E.PAWN | us)) n++; });
    return n;
  }
  // Is the piece on sq attacked by a cheaper enemy piece or undefended?
  function harassed(pos, sq) {
    var p = pos.board[sq], us = p & 8, them = us ^ 8, val = [0, 1, 3, 3, 5, 9, 99];
    for (var s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      var q = pos.board[s];
      if (!q || (q & 8) !== them) continue;
      if (C.attacksFrom(pos, s).indexOf(sq) >= 0 && (val[q & 7] < val[p & 7] || !E.attacked(pos, sq, us))) return true;
    }
    return false;
  }

  // ---------- opening principles ----------

  function opening(pos, played, scored) {
    var out = [], us = pos.turn;
    if (pos.fullmove > T.openingMoves || E.inCheck(pos, us)) return out;
    var best = scored[0].score, m = played.move, loss = best - played.score;
    var under = undeveloped(pos, us);
    var near = function (pred) { return scored.some(function (s) { return best - s.score <= T.near && pred(s.move); }); };
    var piece = pos.board[m.from], type = piece & 7;

    // Develop knights and bishops.
    if (under >= 2 && pos.fullmove <= 10 && near(function (x) { return isDevelop(pos, x); })) {
      if (isDevelop(pos, m)) out.push(obs('develop', true, 'developed a piece'));
      else if (loss >= T.cost && !(m.flags & (E.FLAG_CAPTURE | E.FLAG_CASTLE))) out.push(obs('develop', false, under + ' pieces were still at home'));
    }
    // Castle early; don't walk the king.
    var canCastle = scored.some(function (s) { return s.move.flags & E.FLAG_CASTLE; });
    if (m.flags & E.FLAG_CASTLE) out.push(obs('castle', true, 'castled'));
    else if (type === E.KING && (pos.castling & (us === E.WHITE ? 3 : 12)) && !(m.flags & E.FLAG_CAPTURE) && loss >= 20) out.push(obs('castle', false, 'the king moved and gave up castling'));
    else if (canCastle && near(function (x) { return x.flags & E.FLAG_CASTLE; }) && loss >= T.cost) out.push(obs('castle', false, 'castling was a good move here'));
    // The queen out early, chasing ahead of development.
    if (pos.fullmove <= 7 && under >= 2) {
      if (type === E.QUEEN && !(m.flags & E.FLAG_CAPTURE) && loss >= T.cost / 2) out.push(obs('early-queen', false, 'the queen came out before the knights and bishops'));
      else if (type !== E.QUEEN && scored.some(function (s) { return (pos.board[s.move.from] & 7) === E.QUEEN && !(s.move.flags & E.FLAG_CAPTURE) && best - s.score >= T.cost / 2 && best - s.score < 200; }) && loss < T.cost / 2) {
        out.push(obs('early-queen', true, 'kept the queen back'));
      }
    }
    // Moving the same piece twice while others wait.
    if (under >= 2 && pos.fullmove <= 10 && isMinor(piece) && HOME[us][m.from] === undefined && !(m.flags & E.FLAG_CAPTURE) && !harassed(pos, m.from) && loss >= T.cost / 2) {
      out.push(obs('tempo', false, 'moved a piece twice while others were at home'));
    } else if (under >= 2 && pos.fullmove <= 10 && isDevelop(pos, m) && loss < T.cost / 2 &&
               scored.some(function (s) { return isMinor(pos.board[s.move.from]) && HOME[us][s.move.from] === undefined && !(s.move.flags & E.FLAG_CAPTURE); })) {
      out.push(obs('tempo', true, 'brought out a new piece'));
    }
    // A pawn in the centre.
    if (pos.fullmove <= 8 && centralPawns(pos, us) < 2 && near(function (x) { return centralPawn(x, pos); })) {
      if (centralPawn(m, pos)) out.push(obs('centre', true, 'put a pawn in the centre'));
      else if (loss >= T.cost) out.push(obs('centre', false, 'a pawn to the centre was a good move here'));
    }
    return out;
  }

  // ---------- converting and basic endings (D71) ----------

  var VAL = [0, 100, 300, 300, 500, 900, 0];
  function material(pos, side) {
    var m = { pieces: 0, pawns: 0, n: [0, 0, 0, 0, 0, 0, 0] };
    for (var s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      var p = pos.board[s];
      if (!p || (p & 8) !== side) continue;
      var t = p & 7;
      m.n[t]++;
      if (t === E.PAWN) m.pawns += 100; else m.pieces += VAL[t];
    }
    return m;
  }
  function centreDist(sq) { var f = sq & 7, r = sq >> 4; return Math.max(Math.abs(2 * f - 7), Math.abs(2 * r - 7)); }
  // A king move towards the middle of the board.
  function kingUp(pos, m) { return (pos.board[m.from] & 7) === E.KING && !(m.flags & E.FLAG_CASTLE) && centreDist(m.to) < centreDist(m.from); }
  // An even trade: a piece (not a pawn) takes one of the same value.
  function evenTrade(pos, m) {
    if (!(m.flags & E.FLAG_CAPTURE) || (m.flags & E.FLAG_EP)) return false;
    var a = pos.board[m.from] & 7, b = pos.board[m.to] & 7;
    return a !== E.PAWN && a !== E.KING && VAL[a] === VAL[b];
  }

  // King and queen or rook against a lone king; a won game to convert;
  // a quiet ending where the king belongs in the middle.
  function ending(pos, played, scored) {
    var out = [], us = pos.turn, them = us ^ 8, best = scored[0].score, m = played.move;
    var mine = material(pos, us), theirs = material(pos, them), loss = best - played.score;
    var after = E.status(E.play(pos, played.uci));
    if (!theirs.pieces && !theirs.pawns && (mine.n[E.QUEEN] || mine.n[E.ROOK])) {
      var id = mine.n[E.QUEEN] ? 'mate-kq' : 'mate-kr';
      if (after.reason === 'checkmate') out.push(obs(id, true, 'delivered checkmate'));
      else if (after.reason === 'stalemate') out.push(obs(id, false, 'stalemate: the win became a draw'));
      else if (played.score < T.winning) out.push(obs(id, false, 'gave the win away'));
      return out;
    }
    var lead = mine.pieces + mine.pawns - theirs.pieces - theirs.pawns;
    if (best >= T.winning && lead >= T.ahead) {
      if (played.score < T.slipped && loss >= T.cost && after.reason !== 'checkmate') out.push(obs('convert', false, 'let a winning position slip'));
      else if (evenTrade(pos, m) && loss < T.near && theirs.pieces > 0) out.push(obs('convert', true, 'traded pieces while ahead'));
    }
    var quiet = !mine.n[E.QUEEN] && !theirs.n[E.QUEEN] && mine.pieces <= T.endgame && theirs.pieces <= T.endgame && !E.inCheck(pos, us);
    var ks = pos.kings[us ? 1 : 0], rank = us === E.WHITE ? ks >> 4 : 7 - (ks >> 4);
    if (quiet && rank <= 1 && scored.some(function (s) { return best - s.score <= T.near && kingUp(pos, s.move); })) {
      if (kingUp(pos, m)) out.push(obs('king-active', true, 'brought the king into play'));
      else if (loss >= T.cost && kingUp(pos, scored[0].move)) out.push(obs('king-active', false, 'the king belonged in the game'));
    }
    return out;
  }

  // ---------- defence ----------

  // What the opponent threatens: their best move if it were their turn,
  // when it wins clearly more than standing still (the static evaluation).
  function threat(pos) {
    if (E.inCheck(pos, pos.turn)) return null;
    var fen = E.toFEN(pos).split(' ');
    fen[1] = fen[1] === 'w' ? 'b' : 'w'; fen[3] = '-';
    var nul;
    try { nul = E.fromFEN(fen.join(' ')); } catch (e) { return null; }
    if (E.inCheck(nul, nul.turn ^ 8)) return null;
    // The hand-written evaluation on both sides: it does not already count
    // the threat in "standing still" the way the trained one does (D49).
    var sc = S.scoreMoves(nul, { nodes: T.nullBudget.nodes, depth: T.nullBudget.depth, hce: true });
    if (!sc.length) return null;
    var gain = sc[0].score - (S.hce ? S.hce(nul) : S.evaluate(nul));
    if (gain < T.threat) return null;
    var x = C.explain(nul, sc[0].move, sc[0].score);
    if (!x) return null;   // only threats a player can name
    return { concept: x.concept, uci: sc[0].uci, gain: gain };
  }

  var DEFENCE = { fork: 'defend-double', pin: 'defend-pin', skewer: 'defend-pin', mate: 'defend-mate', backrank: 'defend-mate' };
  var NAMES = { fork: 'a fork', pin: 'a pin', skewer: 'a skewer', mate: 'mate', backrank: 'a back-rank mate', discovered: 'a discovered attack', hanging: 'winning a loose piece', trade: 'winning material' };

  // reply: the opponent's best answer to the move played, from their search
  // ({ move, score } in their view), when turn.js has it.
  function defence(pos, played, scored, reply) {
    var out = [], best = scored[0].score, loss = best - played.score;
    var t = threat(pos);
    if (t) {
      var id = DEFENCE[t.concept] || 'threats';
      var what = NAMES[t.concept];
      if (loss < T.cost) out.push(obs(id, true, 'dealt with a threat of ' + what));
      else {
        // A poor move only counts as a missed threat if the threat still works.
        var rx = reply ? C.explain(E.play(pos, played.uci), reply.move, reply.score) : null;
        if (!reply || (rx && (DEFENCE[rx.concept] || 'threats') === id)) out.push(obs(id, false, 'missed a threat of ' + what));
      }
      return out;
    }
    // No threat before: did the move walk into a tactic?
    var bad = scored.filter(function (s) { return best - s.score >= T.blunder; }).length;
    if (loss >= T.blunder && reply) {
      var next = E.play(pos, played.uci);
      var x = C.explain(next, reply.move, reply.score);
      if (x) out.push(obs('blunder-check', false, 'walked into ' + NAMES[x.concept]));
    } else if (scored.length >= 8 && bad / scored.length >= T.minefield && loss < T.cost) {
      out.push(obs('blunder-check', true, 'avoided the traps'));
    }
    return out;
  }

  function observe(pos, playerUci, scored, reply) {
    if (!scored || scored.length < 2) return [];
    var played = scored.filter(function (s) { return s.uci === playerUci; })[0];
    if (!played) return [];
    var end = ending(pos, played, scored);
    if (S.isMateScore(scored[0].score)) return end;
    var def = defence(pos, played, scored, reply);
    // A slipped win is the lesson; "walked into" would say it twice.
    if (end.some(function (o) { return !o.found && o.concept === 'convert'; })) def = def.filter(function (o) { return o.concept !== 'blunder-check' || o.found; });
    return opening(pos, played, scored).concat(def, end);
  }

  var api = { observe: observe, threat: threat, T: T, IDS: ['develop', 'castle', 'early-queen', 'tempo', 'centre', 'threats', 'defend-double', 'defend-pin', 'defend-mate', 'blunder-check', 'convert', 'mate-kq', 'mate-kr', 'king-active'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessPrinciples = api;
})(typeof self !== 'undefined' ? self : this);
