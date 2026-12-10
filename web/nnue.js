/*
 * Guava Chess — neural evaluation (D49). No DOM.
 *
 * A small "efficiently updatable" network of the NNUE kind: 768 inputs
 * (piece type × colour × square, seen from each side), one hidden layer of
 * H neurons shared by both sides, squared clipped ReLU, and one output in
 * centipawns for the side to move. We trained it ourselves
 * (tools/nnue/) on positions from the Lichess evaluation database, which
 * Lichess releases under CC0; no engine code or network of anyone else's is
 * in it (DECISIONS D49).
 *
 * The weights live in nnue-weights.js (base64, so the game still opens from
 * disk). Without them, search.js falls back to its hand-written evaluation.
 *
 *   evaluate(pos)          → cp for the side to move, from scratch.
 *   refresh(pos, ply)      → fill the accumulator at stack slot `ply`.
 *   update(pos, m, ply)    → slot ply + 1 = slot ply after move m (call
 *                            before the move is made).
 *   evalAt(pos, ply)       → cp for the side to move, from slot `ply`.
 */
(function (root) {
  'use strict';

  var req = typeof require !== 'undefined';
  var B64 = null;
  try { B64 = req ? require('./nnue-weights.js') : root.GuavaNNUEWeights; } catch (e) { B64 = null; }

  function decode(b64) {
    if (typeof Buffer !== 'undefined' && Buffer.from) {
      var buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
    }
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  var H = 0, W1 = null, B1 = null, W2 = null, B2 = 0, ready = false;
  var MAX_PLY = 130, ACC_W = null, ACC_B = null;

  function load(meta, b64) {
    var bytes = decode(b64), dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    H = meta.H;
    var qa = meta.QA, o = 0, i;
    W1 = new Float32Array(768 * H);
    for (i = 0; i < 768 * H; i++, o += 2) W1[i] = dv.getInt16(o, true) / qa;
    B1 = new Float32Array(H);
    for (i = 0; i < H; i++, o += 2) B1[i] = dv.getInt16(o, true) / qa;
    W2 = new Float32Array(2 * H);
    for (i = 0; i < 2 * H; i++, o += 4) W2[i] = dv.getFloat32(o, true);
    B2 = dv.getFloat32(o, true);
    ACC_W = []; ACC_B = [];
    for (i = 0; i < MAX_PLY; i++) { ACC_W.push(new Float32Array(H)); ACC_B.push(new Float32Array(H)); }
    ready = true;
  }

  if (B64 && B64.data) load(B64, B64.data);

  // Feature index of piece p (engine code: type | colour) on 0x88 square sq,
  // from White's side (w) and from Black's side (b).
  function sq64(sq) { return (sq >> 4) * 8 + (sq & 7); }
  function fW(p, sq) { return (((p & 8) ? 6 : 0) + (p & 7) - 1) * 64 + sq64(sq); }
  function fB(p, sq) { return (((p & 8) ? 0 : 6) + (p & 7) - 1) * 64 + (sq64(sq) ^ 56); }

  function add(acc, f) { var o = f * H; for (var i = 0; i < H; i++) acc[i] += W1[o + i]; }
  function sub(acc, f) { var o = f * H; for (var i = 0; i < H; i++) acc[i] -= W1[o + i]; }

  function refresh(pos, ply) {
    var aw = ACC_W[ply], ab = ACC_B[ply], b = pos.board;
    aw.set(B1); ab.set(B1);
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p) continue;
      add(aw, fW(p, sq)); add(ab, fB(p, sq));
    }
  }

  function update(pos, m, ply) {
    var aw = ACC_W[ply + 1], ab = ACC_B[ply + 1], us = pos.turn;
    aw.set(ACC_W[ply]); ab.set(ACC_B[ply]);
    var placed = m.promo ? (m.promo | us) : m.piece;
    sub(aw, fW(m.piece, m.from)); sub(ab, fB(m.piece, m.from));
    add(aw, fW(placed, m.to)); add(ab, fB(placed, m.to));
    if (m.captured) {
      var cs = (m.flags & 2) ? m.to + (us ? 16 : -16) : m.to;
      sub(aw, fW(m.captured, cs)); sub(ab, fB(m.captured, cs));
    }
    if (m.flags & 4) {
      var rook = 4 | us, rf = m.to > m.from ? m.from + 3 : m.from - 4, rt = m.to > m.from ? m.from + 1 : m.from - 1;
      sub(aw, fW(rook, rf)); sub(ab, fB(rook, rf));
      add(aw, fW(rook, rt)); add(ab, fB(rook, rt));
    }
  }

  function copy(ply) { ACC_W[ply + 1].set(ACC_W[ply]); ACC_B[ply + 1].set(ACC_B[ply]); }

  function output(us, them) {
    var s = B2, i, x;
    for (i = 0; i < H; i++) { x = us[i]; if (x > 0) { if (x > 1) x = 1; s += x * x * W2[i]; } }
    for (i = 0; i < H; i++) { x = them[i]; if (x > 0) { if (x > 1) x = 1; s += x * x * W2[H + i]; } }
    return s;
  }

  function evalAt(pos, ply) {
    var s = pos.turn ? output(ACC_B[ply], ACC_W[ply]) : output(ACC_W[ply], ACC_B[ply]);
    return Math.round(s);
  }

  // From scratch, using the last slot so it never disturbs a search.
  function evaluate(pos) {
    refresh(pos, MAX_PLY - 1);
    return evalAt(pos, MAX_PLY - 1);
  }

  var api = {
    ready: function () { return ready; },
    MAX_PLY: MAX_PLY - 2,
    evaluate: evaluate, refresh: refresh, update: update, copy: copy, evalAt: evalAt
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessNNUE = api;
})(typeof self !== 'undefined' ? self : this);
