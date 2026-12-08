/*
 * Chess — rules engine.
 *
 * The full rules of chess: legal moves (castling, en passant, promotion),
 * check, checkmate, stalemate, the fifty-move rule, threefold repetition and
 * insufficient material. Reads and writes FEN, UCI ("e2e4", "e7e8q") and SAN
 * ("Nf3", "exd5", "O-O", "e8=Q#").
 *
 * No DOM access, so this file runs in the game, in a worker, in Node for
 * tests, and inside the app web views.
 *
 * Board: 0x88 mailbox. Square = rank * 16 + file, a1 = 0, h1 = 7, a8 = 112.
 * A square is on the board when (sq & 0x88) === 0.
 * Piece: type | colour. Types P=1 N=2 B=3 R=4 Q=5 K=6; WHITE=0, BLACK=8.
 *
 * A position is plain JSON (what the game saves):
 *   { board: [128], turn: 0|8, castling: bits (1 K, 2 Q, 4 k, 8 q),
 *     ep: square | -1, halfmove, fullmove, kings: [whiteSq, blackSq],
 *     history: [repetition key...] }   history holds the key of every
 *     position since the last irreversible move, current one last.
 *
 * Two ways to move:
 *   play(pos, move) returns a new position and leaves pos alone (the game).
 *   make(pos, move) / unmake(pos, move, undo) change pos in place (the search).
 */
(function (root) {
  'use strict';

  var WHITE = 0, BLACK = 8;
  var PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  var EMPTY = 0;

  var FLAG_CAPTURE = 1, FLAG_EP = 2, FLAG_CASTLE = 4, FLAG_DOUBLE = 8, FLAG_PROMO = 16;

  var KNIGHT_STEPS = [33, 31, 18, 14, -14, -18, -31, -33];
  var KING_STEPS = [1, -1, 16, -16, 15, 17, -15, -17];
  var BISHOP_DIRS = [15, 17, -15, -17];
  var ROOK_DIRS = [1, -1, 16, -16];
  var QUEEN_DIRS = ROOK_DIRS.concat(BISHOP_DIRS);

  var PIECE_CHARS = ' pnbrqk';
  var PROMO_TYPES = [QUEEN, ROOK, BISHOP, KNIGHT];

  // Castling rights that survive a move touching each square.
  var CASTLE_MASK = [];
  for (var i = 0; i < 128; i++) CASTLE_MASK.push(15);
  CASTLE_MASK[0] = 15 & ~2;   // a1 rook
  CASTLE_MASK[7] = 15 & ~1;   // h1 rook
  CASTLE_MASK[4] = 15 & ~3;   // e1 king
  CASTLE_MASK[112] = 15 & ~8; // a8 rook
  CASTLE_MASK[119] = 15 & ~4; // h8 rook
  CASTLE_MASK[116] = 15 & ~12; // e8 king

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  function typeOf(p) { return p & 7; }
  function colorOf(p) { return p & 8; }
  function onBoard(sq) { return (sq & 0x88) === 0; }
  function rankOf(sq) { return sq >> 4; }
  function fileOf(sq) { return sq & 7; }

  function squareName(sq) {
    return 'abcdefgh'.charAt(sq & 7) + (rankOf(sq) + 1);
  }
  function parseSquare(s) {
    if (!s || s.length !== 2) return -1;
    var f = s.charCodeAt(0) - 97, r = s.charCodeAt(1) - 49;
    if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
    return r * 16 + f;
  }

  // ---------- FEN ----------

  function fromFEN(fen) {
    var parts = String(fen).trim().split(/\s+/);
    if (parts.length < 4) throw new Error('Bad FEN: ' + fen);
    var board = [];
    for (var i = 0; i < 128; i++) board.push(EMPTY);
    var kings = [-1, -1];
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('Bad FEN board: ' + fen);
    for (var r = 0; r < 8; r++) {
      var rank = 7 - r, file = 0;
      for (var k = 0; k < rows[r].length; k++) {
        var ch = rows[r].charAt(k);
        if (ch >= '1' && ch <= '8') { file += +ch; continue; }
        var lower = ch.toLowerCase();
        var t = PIECE_CHARS.indexOf(lower);
        if (t < 1 || file > 7) throw new Error('Bad FEN piece: ' + fen);
        var c = ch === lower ? BLACK : WHITE;
        var sq = rank * 16 + file;
        board[sq] = t | c;
        if (t === KING) kings[c ? 1 : 0] = sq;
        file++;
      }
      if (file !== 8) throw new Error('Bad FEN rank: ' + fen);
    }
    var castling = 0;
    if (parts[2] !== '-') {
      if (parts[2].indexOf('K') >= 0) castling |= 1;
      if (parts[2].indexOf('Q') >= 0) castling |= 2;
      if (parts[2].indexOf('k') >= 0) castling |= 4;
      if (parts[2].indexOf('q') >= 0) castling |= 8;
    }
    var pos = {
      board: board,
      turn: parts[1] === 'b' ? BLACK : WHITE,
      castling: castling,
      ep: parts[3] === '-' ? -1 : parseSquare(parts[3]),
      halfmove: parts.length > 4 ? parseInt(parts[4], 10) || 0 : 0,
      fullmove: parts.length > 5 ? parseInt(parts[5], 10) || 1 : 1,
      kings: kings,
      history: []
    };
    pos.history.push(repetitionKey(pos));
    return pos;
  }

  function placement(pos) {
    var out = '';
    for (var rank = 7; rank >= 0; rank--) {
      var empty = 0;
      for (var file = 0; file < 8; file++) {
        var p = pos.board[rank * 16 + file];
        if (!p) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        var ch = PIECE_CHARS.charAt(typeOf(p));
        out += colorOf(p) ? ch : ch.toUpperCase();
      }
      if (empty) out += empty;
      if (rank) out += '/';
    }
    return out;
  }

  function castlingString(bits) {
    var s = (bits & 1 ? 'K' : '') + (bits & 2 ? 'Q' : '') + (bits & 4 ? 'k' : '') + (bits & 8 ? 'q' : '');
    return s || '-';
  }

  function toFEN(pos) {
    return placement(pos) + ' ' + (pos.turn ? 'b' : 'w') + ' ' + castlingString(pos.castling) + ' ' +
      (pos.ep >= 0 ? squareName(pos.ep) : '-') + ' ' + pos.halfmove + ' ' + pos.fullmove;
  }

  // The en passant square only counts for repetition when a capture there is
  // actually possible (FIDE 9.2), so we include it only if a pawn of the side
  // to move stands next to the double-pushed pawn.
  function repetitionKey(pos) {
    var ep = '-';
    if (pos.ep >= 0) {
      var us = pos.turn, back = us === WHITE ? -16 : 16;
      var pawn = PAWN | us;
      var a = pos.ep + back - 1, b = pos.ep + back + 1;
      if ((onBoard(a) && pos.board[a] === pawn) || (onBoard(b) && pos.board[b] === pawn)) ep = squareName(pos.ep);
    }
    return placement(pos) + ' ' + (pos.turn ? 'b' : 'w') + ' ' + castlingString(pos.castling) + ' ' + ep;
  }

  function newGame() { return fromFEN(START_FEN); }

  function clone(pos) {
    return {
      board: pos.board.slice(),
      turn: pos.turn,
      castling: pos.castling,
      ep: pos.ep,
      halfmove: pos.halfmove,
      fullmove: pos.fullmove,
      kings: pos.kings.slice(),
      history: pos.history.slice()
    };
  }

  // ---------- attacks ----------

  // Is square sq attacked by any piece of colour `by`?
  function attacked(pos, sq, by) {
    var b = pos.board, i, t, p;
    // Pawns: a white pawn on sq-15 or sq-17 attacks sq.
    if (by === WHITE) {
      t = sq - 15; if (onBoard(t) && b[t] === (PAWN | WHITE)) return true;
      t = sq - 17; if (onBoard(t) && b[t] === (PAWN | WHITE)) return true;
    } else {
      t = sq + 15; if (onBoard(t) && b[t] === (PAWN | BLACK)) return true;
      t = sq + 17; if (onBoard(t) && b[t] === (PAWN | BLACK)) return true;
    }
    for (i = 0; i < 8; i++) {
      t = sq + KNIGHT_STEPS[i];
      if (onBoard(t) && b[t] === (KNIGHT | by)) return true;
      t = sq + KING_STEPS[i];
      if (onBoard(t) && b[t] === (KING | by)) return true;
    }
    for (i = 0; i < 4; i++) {
      var d = ROOK_DIRS[i];
      for (t = sq + d; onBoard(t); t += d) {
        p = b[t];
        if (p) { if (colorOf(p) === by && (typeOf(p) === ROOK || typeOf(p) === QUEEN)) return true; break; }
      }
      d = BISHOP_DIRS[i];
      for (t = sq + d; onBoard(t); t += d) {
        p = b[t];
        if (p) { if (colorOf(p) === by && (typeOf(p) === BISHOP || typeOf(p) === QUEEN)) return true; break; }
      }
    }
    return false;
  }

  function inCheck(pos, color) {
    if (color === undefined) color = pos.turn;
    return attacked(pos, pos.kings[color ? 1 : 0], color ^ 8);
  }

  // ---------- move generation ----------

  function mv(from, to, piece, captured, promo, flags) {
    return { from: from, to: to, piece: piece, captured: captured, promo: promo, flags: flags };
  }

  function addPawnMove(list, from, to, piece, captured, flags) {
    var r = rankOf(to);
    if (r === 0 || r === 7) {
      for (var i = 0; i < 4; i++) list.push(mv(from, to, piece, captured, PROMO_TYPES[i], flags | FLAG_PROMO));
    } else {
      list.push(mv(from, to, piece, captured, 0, flags));
    }
  }

  // Moves that obey how pieces move but may leave the king in check.
  function pseudoMoves(pos, capturesOnly) {
    var list = [], b = pos.board, us = pos.turn, them = us ^ 8;
    for (var from = 0; from < 128; from++) {
      if (from & 0x88) { from += 7; continue; }
      var p = b[from];
      if (!p || colorOf(p) !== us) continue;
      var t = typeOf(p), to, i, q, d;
      if (t === PAWN) {
        var fwd = us === WHITE ? 16 : -16;
        var startRank = us === WHITE ? 1 : 6;
        to = from + fwd;
        if (!capturesOnly && onBoard(to) && !b[to]) {
          addPawnMove(list, from, to, p, 0, 0);
          var two = to + fwd;
          if (rankOf(from) === startRank && !b[two]) list.push(mv(from, two, p, 0, 0, FLAG_DOUBLE));
        } else if (capturesOnly && onBoard(to) && !b[to] && (rankOf(to) === 0 || rankOf(to) === 7)) {
          // Promotions count as "noisy" for quiescence search.
          addPawnMove(list, from, to, p, 0, 0);
        }
        for (i = -1; i <= 1; i += 2) {
          to = from + fwd + i;
          if (!onBoard(to)) continue;
          q = b[to];
          if (q && colorOf(q) === them) addPawnMove(list, from, to, p, q, FLAG_CAPTURE);
          else if (to === pos.ep) list.push(mv(from, to, p, PAWN | them, 0, FLAG_CAPTURE | FLAG_EP));
        }
      } else if (t === KNIGHT || t === KING) {
        var steps = t === KNIGHT ? KNIGHT_STEPS : KING_STEPS;
        for (i = 0; i < 8; i++) {
          to = from + steps[i];
          if (!onBoard(to)) continue;
          q = b[to];
          if (!q) { if (!capturesOnly) list.push(mv(from, to, p, 0, 0, 0)); }
          else if (colorOf(q) === them) list.push(mv(from, to, p, q, 0, FLAG_CAPTURE));
        }
        if (t === KING && !capturesOnly) addCastles(pos, list, from, p);
      } else {
        var dirs = t === BISHOP ? BISHOP_DIRS : t === ROOK ? ROOK_DIRS : QUEEN_DIRS;
        for (i = 0; i < dirs.length; i++) {
          d = dirs[i];
          for (to = from + d; onBoard(to); to += d) {
            q = b[to];
            if (!q) { if (!capturesOnly) list.push(mv(from, to, p, 0, 0, 0)); continue; }
            if (colorOf(q) === them) list.push(mv(from, to, p, q, 0, FLAG_CAPTURE));
            break;
          }
        }
      }
    }
    return list;
  }

  function addCastles(pos, list, from, p) {
    var us = pos.turn, them = us ^ 8, b = pos.board;
    var home = us === WHITE ? 4 : 116;
    if (from !== home) return;
    var kSide = us === WHITE ? 1 : 4, qSide = us === WHITE ? 2 : 8;
    if (!(pos.castling & (kSide | qSide))) return;
    if (attacked(pos, home, them)) return;
    if ((pos.castling & kSide) && !b[home + 1] && !b[home + 2] && b[home + 3] === (ROOK | us) &&
        !attacked(pos, home + 1, them) && !attacked(pos, home + 2, them)) {
      list.push(mv(home, home + 2, p, 0, 0, FLAG_CASTLE));
    }
    if ((pos.castling & qSide) && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === (ROOK | us) &&
        !attacked(pos, home - 1, them) && !attacked(pos, home - 2, them)) {
      list.push(mv(home, home - 2, p, 0, 0, FLAG_CASTLE));
    }
  }

  // ---------- make / unmake ----------

  function make(pos, m) {
    var b = pos.board, us = pos.turn;
    var undo = {
      castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove,
      fullmove: pos.fullmove, kings0: pos.kings[0], kings1: pos.kings[1],
      historyLength: pos.history.length, history: null
    };
    b[m.from] = EMPTY;
    b[m.to] = m.promo ? (m.promo | us) : m.piece;
    if (m.flags & FLAG_EP) b[m.to + (us === WHITE ? -16 : 16)] = EMPTY;
    if (m.flags & FLAG_CASTLE) {
      if (m.to > m.from) { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = EMPTY; }
      else { b[m.from - 1] = b[m.from - 4]; b[m.from - 4] = EMPTY; }
    }
    if (typeOf(m.piece) === KING) pos.kings[us ? 1 : 0] = m.to;
    pos.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    pos.ep = (m.flags & FLAG_DOUBLE) ? (m.from + m.to) >> 1 : -1;
    var irreversible = typeOf(m.piece) === PAWN || m.captured;
    pos.halfmove = irreversible ? 0 : pos.halfmove + 1;
    if (us === BLACK) pos.fullmove++;
    pos.turn = us ^ 8;
    if (irreversible || undo.castling !== pos.castling) {
      undo.history = pos.history;
      pos.history = [];
    }
    pos.history.push(repetitionKey(pos));
    return undo;
  }

  function unmake(pos, m, undo) {
    var b = pos.board;
    var us = pos.turn ^ 8;
    pos.turn = us;
    b[m.from] = m.piece;
    b[m.to] = (m.flags & FLAG_EP) ? EMPTY : m.captured;
    if (m.flags & FLAG_EP) b[m.to + (us === WHITE ? -16 : 16)] = m.captured;
    if (m.flags & FLAG_CASTLE) {
      if (m.to > m.from) { b[m.from + 3] = b[m.from + 1]; b[m.from + 1] = EMPTY; }
      else { b[m.from - 4] = b[m.from - 1]; b[m.from - 1] = EMPTY; }
    }
    pos.castling = undo.castling;
    pos.ep = undo.ep;
    pos.halfmove = undo.halfmove;
    pos.fullmove = undo.fullmove;
    pos.kings[0] = undo.kings0;
    pos.kings[1] = undo.kings1;
    if (undo.history) pos.history = undo.history;
    else pos.history.length = undo.historyLength;
  }

  // Make without repetition bookkeeping; for perft and hot search loops.
  function makeFast(pos, m) {
    var b = pos.board, us = pos.turn;
    var undo = {
      castling: pos.castling, ep: pos.ep, halfmove: pos.halfmove,
      fullmove: pos.fullmove, kings0: pos.kings[0], kings1: pos.kings[1],
      historyLength: pos.history.length, history: null
    };
    b[m.from] = EMPTY;
    b[m.to] = m.promo ? (m.promo | us) : m.piece;
    if (m.flags & FLAG_EP) b[m.to + (us === WHITE ? -16 : 16)] = EMPTY;
    if (m.flags & FLAG_CASTLE) {
      if (m.to > m.from) { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = EMPTY; }
      else { b[m.from - 1] = b[m.from - 4]; b[m.from - 4] = EMPTY; }
    }
    if (typeOf(m.piece) === KING) pos.kings[us ? 1 : 0] = m.to;
    pos.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    pos.ep = (m.flags & FLAG_DOUBLE) ? (m.from + m.to) >> 1 : -1;
    pos.halfmove = (typeOf(m.piece) === PAWN || m.captured) ? 0 : pos.halfmove + 1;
    if (us === BLACK) pos.fullmove++;
    pos.turn = us ^ 8;
    return undo;
  }

  function legalMoves(pos, capturesOnly) {
    var pseudo = pseudoMoves(pos, capturesOnly), out = [], us = pos.turn;
    for (var i = 0; i < pseudo.length; i++) {
      var m = pseudo[i];
      var u = makeFast(pos, m);
      if (!attacked(pos, pos.kings[us ? 1 : 0], us ^ 8)) out.push(m);
      unmake(pos, m, u);
    }
    return out;
  }

  // ---------- game status ----------

  function insufficientMaterial(pos) {
    var minors = [], b = pos.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p) continue;
      var t = typeOf(p);
      if (t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      minors.push({ t: t, c: colorOf(p), shade: (rankOf(sq) + fileOf(sq)) & 1 });
    }
    if (minors.length <= 1) return true;
    // Only bishops, all on the same shade: no mate possible.
    for (var i = 0; i < minors.length; i++) {
      if (minors[i].t !== BISHOP || minors[i].shade !== minors[0].shade) return false;
    }
    return true;
  }

  function repetitions(pos) {
    var h = pos.history, key = h[h.length - 1], n = 0;
    for (var i = h.length - 1; i >= 0; i -= 2) if (h[i] === key) n++;
    return n;
  }

  // { over, result: '1-0' | '0-1' | '1/2-1/2' | '*', reason }
  function status(pos) {
    var moves = legalMoves(pos);
    if (!moves.length) {
      if (inCheck(pos)) return { over: true, result: pos.turn === WHITE ? '0-1' : '1-0', reason: 'checkmate' };
      return { over: true, result: '1/2-1/2', reason: 'stalemate' };
    }
    if (insufficientMaterial(pos)) return { over: true, result: '1/2-1/2', reason: 'insufficient' };
    if (pos.halfmove >= 100) return { over: true, result: '1/2-1/2', reason: 'fifty' };
    if (repetitions(pos) >= 3) return { over: true, result: '1/2-1/2', reason: 'repetition' };
    return { over: false, result: '*', reason: '' };
  }

  // ---------- notation ----------

  function toUCI(m) {
    return squareName(m.from) + squareName(m.to) + (m.promo ? PIECE_CHARS.charAt(m.promo) : '');
  }

  function fromUCI(pos, s) {
    var moves = legalMoves(pos);
    s = String(s).toLowerCase();
    for (var i = 0; i < moves.length; i++) if (toUCI(moves[i]) === s) return moves[i];
    return null;
  }

  function toSAN(pos, m, legal) {
    var san;
    if (m.flags & FLAG_CASTLE) {
      san = m.to > m.from ? 'O-O' : 'O-O-O';
    } else {
      var t = typeOf(m.piece);
      san = '';
      if (t === PAWN) {
        if (m.captured) san = 'abcdefgh'.charAt(fileOf(m.from)) + 'x';
      } else {
        san = PIECE_CHARS.charAt(t).toUpperCase();
        legal = legal || legalMoves(pos);
        var sameFile = false, sameRank = false, ambiguous = false;
        for (var i = 0; i < legal.length; i++) {
          var o = legal[i];
          if (o.to !== m.to || o.from === m.from || o.piece !== m.piece) continue;
          ambiguous = true;
          if (fileOf(o.from) === fileOf(m.from)) sameFile = true;
          if (rankOf(o.from) === rankOf(m.from)) sameRank = true;
        }
        if (ambiguous) {
          if (!sameFile) san += 'abcdefgh'.charAt(fileOf(m.from));
          else if (!sameRank) san += (rankOf(m.from) + 1);
          else san += squareName(m.from);
        }
        if (m.captured) san += 'x';
      }
      san += squareName(m.to);
      if (m.promo) san += '=' + PIECE_CHARS.charAt(m.promo).toUpperCase();
    }
    var u = makeFast(pos, m);
    if (inCheck(pos)) san += legalMoves(pos).length ? '+' : '#';
    unmake(pos, m, u);
    return san;
  }

  function fromSAN(pos, s) {
    var clean = String(s).replace(/[+#!?]/g, '').replace(/0/g, 'O');
    var moves = legalMoves(pos);
    for (var i = 0; i < moves.length; i++) {
      if (toSAN(pos, moves[i], moves).replace(/[+#]/g, '') === clean) return moves[i];
    }
    return null;
  }

  // ---------- game-level API ----------

  // Returns a new position with the move played. `move` may be a move object
  // from legalMoves, a UCI string or a SAN string. Throws on an illegal move.
  function play(pos, move) {
    var m = typeof move === 'string' ? (fromUCI(pos, move) || fromSAN(pos, move)) : matchMove(pos, move);
    if (!m) throw new Error('Illegal move: ' + (typeof move === 'string' ? move : JSON.stringify(move)));
    var next = clone(pos);
    make(next, m);
    return next;
  }

  function matchMove(pos, move) {
    if (!move) return null;
    var moves = legalMoves(pos);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.from === move.from && m.to === move.to && (m.promo || 0) === (move.promo || 0)) return m;
    }
    return null;
  }

  function perft(pos, depth) {
    if (depth === 0) return 1;
    var moves = pseudoMoves(pos), n = 0, us = pos.turn;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var u = makeFast(pos, m);
      if (!attacked(pos, pos.kings[us ? 1 : 0], us ^ 8)) n += depth === 1 ? 1 : perft(pos, depth - 1);
      unmake(pos, m, u);
    }
    return n;
  }

  var api = {
    WHITE: WHITE, BLACK: BLACK,
    PAWN: PAWN, KNIGHT: KNIGHT, BISHOP: BISHOP, ROOK: ROOK, QUEEN: QUEEN, KING: KING,
    FLAG_CAPTURE: FLAG_CAPTURE, FLAG_EP: FLAG_EP, FLAG_CASTLE: FLAG_CASTLE,
    FLAG_DOUBLE: FLAG_DOUBLE, FLAG_PROMO: FLAG_PROMO,
    START_FEN: START_FEN,
    typeOf: typeOf, colorOf: colorOf, onBoard: onBoard, rankOf: rankOf, fileOf: fileOf,
    squareName: squareName, parseSquare: parseSquare,
    newGame: newGame, fromFEN: fromFEN, toFEN: toFEN, clone: clone,
    repetitionKey: repetitionKey,
    attacked: attacked, inCheck: inCheck,
    pseudoMoves: pseudoMoves, legalMoves: legalMoves,
    make: make, makeFast: makeFast, unmake: unmake, play: play,
    status: status, insufficientMaterial: insufficientMaterial, repetitions: repetitions,
    toUCI: toUCI, fromUCI: fromUCI, toSAN: toSAN, fromSAN: fromSAN,
    perft: perft
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessEngine = api;
})(typeof window !== 'undefined' ? window : this);
