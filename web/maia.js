/*
 * Guava Chess — Maia-2 on the device, in plain JavaScript.
 *
 * Maia-2 (Tang et al., NeurIPS 2024; code and weights MIT, CSSLab) predicts
 * the move a person of a given rating would play. This file runs the rapid
 * model's forward pass with no runtime library: a small ResNet (5 blocks,
 * 256 channels on the 8×8 board) turns the board into 8 tokens, two
 * Elo-aware transformer layers mix them, and a linear head scores 1880
 * possible moves. Weights are int8 with one scale per output row
 * (web/maia/maia2-rapid.q8.bin, ~20 MiB; made by tools/maia2/export.py).
 *
 *   var model = ChessMaia.load(arrayBuffer);
 *   var r = ChessMaia.policy(model, pos, 1500, 1500);
 *   // r.moves: [{ uci, p }] over the legal moves, best first; r.value
 *
 * The model is trained on positions after the first 10 plies of each game
 * (maia2 config first_n_moves), so its opening moves are not human-like;
 * the mentor uses it from ply 10 (DECISIONS D24).
 *
 * No DOM.
 */
(function (root) {
  'use strict';

  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;

  var HEADS = 16, DHEAD = 64, DIM = 1024, TOK = 8, CNN = 256;

  // Rating buckets: <1100, 1100-1199 ... 1900-1999, >=2000 (maia2 utils).
  function eloBucket(elo) {
    if (elo < 1100) return 0;
    if (elo >= 2000) return 10;
    return Math.floor((elo - 1100) / 100) + 1;
  }

  // ---------- weights ----------

  function load(buf) {
    var bytes = new Uint8Array(buf);
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'GMQ8') throw new Error('Not a Maia-2 q8 file');
    var hlen = new DataView(buf).getUint32(4, true);
    var head = JSON.parse(utf8(bytes.subarray(8, 8 + hlen)));
    var base = 8 + hlen, t = {};
    head.tensors.forEach(function (s) {
      if (s.kind === 'q') {
        t[s.name] = {
          rows: s.rows, cols: s.cols,
          scale: new Float32Array(buf, base + s.scale, s.rows),
          q: new Int8Array(buf, base + s.data, s.rows * s.cols)
        };
      } else {
        t[s.name] = new Float32Array(buf, base + s.data, s.len);
      }
    });
    // The convolutions are most of the work; keep them as floats so the
    // inner loop has no int-to-float conversion (≈24 MB of memory).
    for (var i = 0; i < 12; i++) t['conv' + i + '.f'] = dequant(t['conv' + i + '.w']);
    var index = {};
    head.moves.forEach(function (m, k) { index[m] = k; });
    return { t: t, moves: head.moves, index: index, model: head.model, source: head.source };
  }

  function utf8(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(u8);
    var s = '';
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return s;
  }

  function dequant(w) {
    var out = new Float32Array(w.rows * w.cols);
    for (var r = 0; r < w.rows; r++) {
      var s = w.scale[r], o = r * w.cols;
      for (var c = 0; c < w.cols; c++) out[o + c] = w.q[o + c] * s;
    }
    return out;
  }

  // ---------- input ----------

  // 18 planes of 8×8 from the side to move's point of view: Maia-2 mirrors
  // the board (python-chess Board.mirror) when Black is to move, so the
  // player to move is always "White" with their pieces in planes 0-5.
  function encode(pos) {
    var x = new Float32Array(18 * 64);
    var us = pos.turn, flip = us === E.BLACK, sq, p;
    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      p = pos.board[sq];
      if (!p) continue;
      var r = sq >> 4, f = sq & 7;
      var row = flip ? 7 - r : r;
      var ch = (p & 7) - 1 + ((p & 8) === us ? 0 : 6);
      x[ch * 64 + row * 8 + f] = 1;
    }
    fill(x, 12, 1); // the side to move is White after mirroring
    var c = pos.castling;
    var ours = flip ? [4, 8] : [1, 2], theirs = flip ? [1, 2] : [4, 8];
    if (c & ours[0]) fill(x, 13, 1);
    if (c & ours[1]) fill(x, 14, 1);
    if (c & theirs[0]) fill(x, 15, 1);
    if (c & theirs[1]) fill(x, 16, 1);
    if (pos.ep >= 0) {
      var er = pos.ep >> 4, ef = pos.ep & 7;
      x[17 * 64 + (flip ? 7 - er : er) * 8 + ef] = 1;
    }
    return x;
  }

  function fill(x, ch, v) { for (var i = 0; i < 64; i++) x[ch * 64 + i] = v; }

  function mirrorUci(u) {
    return u.charAt(0) + (9 - +u.charAt(1)) + u.charAt(2) + (9 - +u.charAt(3)) + u.slice(4);
  }

  // ---------- layers ----------

  var cols = new Float32Array(CNN * 9 * 64);

  // 3×3 convolution, padding 1, on 8×8 planes. w: [out][in*9] floats.
  function conv(x, cin, w, b, cout) {
    var k, c, ky, kx, r, f;
    for (c = 0; c < cin; c++) {
      for (ky = 0; ky < 3; ky++) {
        for (kx = 0; kx < 3; kx++) {
          var row = ((c * 9) + ky * 3 + kx) * 64;
          for (r = 0; r < 8; r++) {
            var rr = r + ky - 1;
            for (f = 0; f < 8; f++) {
              var ff = f + kx - 1;
              cols[row + r * 8 + f] = (rr < 0 || rr > 7 || ff < 0 || ff > 7) ? 0 : x[c * 64 + rr * 8 + ff];
            }
          }
        }
      }
    }
    // Two output channels × one board row at a time: 16 running sums stay
    // in registers, which is ~2.7× faster in V8 than a 64-wide accumulator.
    var K = cin * 9, out = new Float32Array(cout * 64);
    for (var o = 0; o < cout; o += 2) {
      var wa = o * K, wb = wa + K, ba = b[o], bb = b[o + 1];
      for (r = 0; r < 64; r += 8) {
        var a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0;
        var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, b7 = 0;
        for (k = 0, c = r; k < K; k++, c += 64) {
          var x1 = w[wa + k], y1 = w[wb + k], v = cols[c];
          a0 += x1 * v; b0 += y1 * v; v = cols[c + 1];
          a1 += x1 * v; b1 += y1 * v; v = cols[c + 2];
          a2 += x1 * v; b2 += y1 * v; v = cols[c + 3];
          a3 += x1 * v; b3 += y1 * v; v = cols[c + 4];
          a4 += x1 * v; b4 += y1 * v; v = cols[c + 5];
          a5 += x1 * v; b5 += y1 * v; v = cols[c + 6];
          a6 += x1 * v; b6 += y1 * v; v = cols[c + 7];
          a7 += x1 * v; b7 += y1 * v;
        }
        var oa = o * 64 + r, ob = oa + 64;
        out[oa] = a0 + ba; out[oa + 1] = a1 + ba; out[oa + 2] = a2 + ba; out[oa + 3] = a3 + ba;
        out[oa + 4] = a4 + ba; out[oa + 5] = a5 + ba; out[oa + 6] = a6 + ba; out[oa + 7] = a7 + ba;
        out[ob] = b0 + bb; out[ob + 1] = b1 + bb; out[ob + 2] = b2 + bb; out[ob + 3] = b3 + bb;
        out[ob + 4] = b4 + bb; out[ob + 5] = b5 + bb; out[ob + 6] = b6 + bb; out[ob + 7] = b7 + bb;
      }
    }
    return out;
  }

  function relu(x) { for (var i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0; return x; }

  // y[n][rows] = x[n][cols] · Wᵀ (+ b). W is int8 rows with per-row scale.
  // For the 8 transformer tokens each weight is read once for all tokens.
  function linear(x, n, W, b) {
    var R = W.rows, C = W.cols, q = W.q, s = W.scale;
    var y = new Float32Array(n * R), r, c, wb;
    if (n === TOK) {
      var C2 = 2 * C, C3 = 3 * C, C4 = 4 * C, C5 = 5 * C, C6 = 6 * C, C7 = 7 * C;
      for (r = 0; r < R; r++) {
        var s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, s5 = 0, s6 = 0, s7 = 0;
        wb = r * C;
        for (c = 0; c < C; c++) {
          var w = q[wb + c];
          s0 += w * x[c]; s1 += w * x[C + c]; s2 += w * x[C2 + c]; s3 += w * x[C3 + c];
          s4 += w * x[C4 + c]; s5 += w * x[C5 + c]; s6 += w * x[C6 + c]; s7 += w * x[C7 + c];
        }
        var sc = s[r], bias = b ? b[r] : 0;
        y[r] = s0 * sc + bias; y[R + r] = s1 * sc + bias; y[2 * R + r] = s2 * sc + bias; y[3 * R + r] = s3 * sc + bias;
        y[4 * R + r] = s4 * sc + bias; y[5 * R + r] = s5 * sc + bias; y[6 * R + r] = s6 * sc + bias; y[7 * R + r] = s7 * sc + bias;
      }
      return y;
    }
    for (r = 0; r < R; r++) {
      wb = r * C;
      var sc1 = s[r], bias1 = b ? b[r] : 0;
      for (var t = 0; t < n; t++) {
        var xb = t * C, sum = 0;
        for (c = 0; c < C; c++) sum += q[wb + c] * x[xb + c];
        y[t * R + r] = sum * sc1 + bias1;
      }
    }
    return y;
  }

  function layerNorm(x, n, d, g, b) {
    var y = new Float32Array(n * d);
    for (var t = 0; t < n; t++) {
      var o = t * d, mean = 0, v = 0, i;
      for (i = 0; i < d; i++) mean += x[o + i];
      mean /= d;
      for (i = 0; i < d; i++) { var z = x[o + i] - mean; v += z * z; }
      var inv = 1 / Math.sqrt(v / d + 1e-5);
      for (i = 0; i < d; i++) y[o + i] = (x[o + i] - mean) * inv * g[i] + b[i];
    }
    return y;
  }

  // erf, Abramowitz & Stegun 7.1.26 (error < 1.5e-7).
  function erf(x) {
    var s = x < 0 ? -1 : 1; x = Math.abs(x);
    var t = 1 / (1 + 0.3275911 * x);
    var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  function gelu(x) { for (var i = 0; i < x.length; i++) x[i] = 0.5 * x[i] * (1 + erf(x[i] / Math.SQRT2)); return x; }

  function addInto(a, b) { for (var i = 0; i < a.length; i++) a[i] += b[i]; return a; }

  function attention(T, L, x, elo) {
    var h = layerNorm(x, TOK, DIM, T['l' + L + '.an.w'], T['l' + L + '.an.b']);
    var qkv = linear(h, TOK, T['l' + L + '.qkv'], null);
    var eq = linear(elo, 1, T['l' + L + '.eloq'], null);
    var out = new Float32Array(TOK * DIM), dots = new Float32Array(TOK);
    var W3 = 3 * DIM, scale = 1 / Math.sqrt(DHEAD);
    for (var hd = 0; hd < HEADS; hd++) {
      var ho = hd * DHEAD;
      for (var i = 0; i < TOK; i++) {
        var max = -Infinity, j, d;
        for (j = 0; j < TOK; j++) {
          var s = 0;
          for (d = 0; d < DHEAD; d++) s += (qkv[i * W3 + ho + d] + eq[ho + d]) * qkv[j * W3 + DIM + ho + d];
          dots[j] = s * scale;
          if (dots[j] > max) max = dots[j];
        }
        var sum = 0;
        for (j = 0; j < TOK; j++) { dots[j] = Math.exp(dots[j] - max); sum += dots[j]; }
        for (d = 0; d < DHEAD; d++) {
          var v = 0;
          for (j = 0; j < TOK; j++) v += dots[j] * qkv[j * W3 + 2 * DIM + ho + d];
          out[i * DIM + ho + d] = v / sum;
        }
      }
    }
    return linear(out, TOK, T['l' + L + '.out.w'], T['l' + L + '.out.b']);
  }

  function feedForward(T, L, x) {
    var h = layerNorm(x, TOK, DIM, T['l' + L + '.fn.w'], T['l' + L + '.fn.b']);
    h = gelu(linear(h, TOK, T['l' + L + '.ff1.w'], T['l' + L + '.ff1.b']));
    return linear(h, TOK, T['l' + L + '.ff2.w'], T['l' + L + '.ff2.b']);
  }

  // Full forward pass up to the final 1024-vector; returns { x, value }.
  function trunk(model, planes, eloSelf, eloOppo) {
    var T = model.t, i;
    var x = relu(conv(planes, 18, T['conv0.f'], T['conv0.b'], CNN));
    for (var blk = 0; blk < 5; blk++) {
      var a = 1 + blk * 2;
      var y = relu(conv(x, CNN, T['conv' + a + '.f'], T['conv' + a + '.b'], CNN));
      y = conv(y, CNN, T['conv' + (a + 1) + '.f'], T['conv' + (a + 1) + '.b'], CNN);
      x = relu(addInto(y, x));
    }
    x = conv(x, CNN, T['conv11.f'], T['conv11.b'], TOK); // [8][64]: one token per channel
    x = linear(x, TOK, T['patch.w'], T['patch.b']);
    x = layerNorm(x, TOK, DIM, T['patch.ln.w'], T['patch.ln.b']);
    addInto(x, T.pos);
    var elo = new Float32Array(256), es = eloBucket(eloSelf), eo = eloBucket(eloOppo);
    for (i = 0; i < 128; i++) { elo[i] = T.elo[es * 128 + i]; elo[128 + i] = T.elo[eo * 128 + i]; }
    for (var L = 0; L < 2; L++) {
      addInto(x, attention(T, L, x, elo));
      addInto(x, feedForward(T, L, x));
    }
    x = layerNorm(x, TOK, DIM, T['tn.w'], T['tn.b']);
    var m = new Float32Array(DIM);
    for (var t = 0; t < TOK; t++) for (i = 0; i < DIM; i++) m[i] += x[t * DIM + i] / TOK;
    m = layerNorm(m, 1, DIM, T['ln.w'], T['ln.b']);
    var hv = relu(linear(m, 1, T['fc31.w'], T['fc31.b']));
    var value = T['fc3.b'][0];
    for (i = 0; i < 128; i++) value += hv[i] * T['fc3.w'][i];
    return { x: m, value: value };
  }

  // Probability of each legal move for a player rated eloSelf facing
  // eloOppo. Only the logits of legal moves are computed.
  function policy(model, pos, eloSelf, eloOppo) {
    var legal = E.legalMoves(pos);
    if (!legal.length) return { moves: [], value: 0 };
    var r = trunk(model, encode(pos), eloSelf, eloOppo == null ? eloSelf : eloOppo);
    var W = model.t['fc1.w'], B = model.t['fc1.b'], flip = pos.turn === E.BLACK;
    var out = legal.map(function (m) {
      var uci = E.toUCI(m), key = flip ? mirrorUci(uci) : uci;
      var k = model.index[key], logit = -Infinity;
      if (k !== undefined) {
        var sum = 0, wb = k * W.cols;
        for (var c = 0; c < W.cols; c++) sum += W.q[wb + c] * r.x[c];
        logit = sum * W.scale[k] + B[k];
      }
      return { move: m, uci: uci, logit: logit };
    });
    var max = -Infinity, total = 0;
    out.forEach(function (o) { if (o.logit > max) max = o.logit; });
    out.forEach(function (o) { o.p = Math.exp(o.logit - max); total += o.p; });
    out.forEach(function (o) { o.p /= total; });
    out.sort(function (a, b) { return b.p - a.p; });
    return { moves: out, value: r.value };
  }

  var api = { load: load, encode: encode, policy: policy, eloBucket: eloBucket, mirrorUci: mirrorUci, erf: erf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessMaia = api;
})(typeof self !== 'undefined' ? self : this);
