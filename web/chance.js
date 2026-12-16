/*
 * Guava Chess — chance model (D60): how likely a player of a given rating
 * is to find a chance in a position. Logistic regression on features of
 * the position and its best move, learned from 348k Stockfish-confirmed
 * chances in 300 Lichess players' rapid games (stage 0 of the learned-
 * coaching plan; tools/study/chance-data.js, chance-fit.js). The bait uses
 * it to prefer chances at the edge of the player's skill (found roughly
 * 30-70% of the time), not ones they always or never find.
 *
 * features(pos, scored, concept, gain, rating, lastUci) → { name: value }
 * predict(x, model?) → probability 0..1, or null when no model is loaded.
 *
 * No DOM. The same features are computed in training and in the game.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;

  var CONCEPT_NAMES = ['backrank', 'mate', 'fork', 'skewer', 'pin', 'discovered', 'hanging', 'trade'];
  var VALUE = [0, 1, 3, 3, 5, 9, 0];

  function features(pos, scored, concept, gain, rating, lastUci) {
    var best = scored[0], m = best.move, x = {};
    CONCEPT_NAMES.forEach(function (c) { x['c_' + c] = c === concept ? 1 : 0; });
    x.rating = ((rating || 1200) - 1200) / 200;
    x.lgain = Math.log(Math.max(60, Math.min(gain || 150, 1500)) / 150);
    var second = scored.length > 1 ? scored[1].score : best.score - 1000;
    x.gap = Math.log1p(Math.max(0, Math.min(1500, best.score - second)) / 100);
    var near = 0;
    for (var i = 1; i < scored.length; i++) if (best.score - scored[i].score < 60) near++;
    x.alts = Math.log1p(near);
    var next = E.play(pos, m), them = pos.turn === E.WHITE ? E.BLACK : E.WHITE;
    x.capture = m.captured ? 1 : 0;
    x.check = E.inCheck(next, them) ? 1 : 0;
    x.quiet = !x.capture && !x.check ? 1 : 0;
    var t = E.typeOf(m.piece);
    x.p_knight = t === E.KNIGHT ? 1 : 0; x.p_bishop = t === E.BISHOP ? 1 : 0;
    x.p_rook = t === E.ROOK ? 1 : 0; x.p_queen = t === E.QUEEN ? 1 : 0; x.p_king = t === E.KING ? 1 : 0;
    var dr = E.rankOf(m.to) - E.rankOf(m.from), df = E.fileOf(m.to) - E.fileOf(m.from);
    x.dist = Math.max(Math.abs(dr), Math.abs(df)) / 7;
    x.backward = (pos.turn === E.WHITE ? dr < 0 : dr > 0) ? 1 : 0;
    x.legal = Math.log(Math.max(1, scored.length)) / 3;
    x.inCheck = E.inCheck(pos, pos.turn) ? 1 : 0;
    var last = lastUci ? { to: E.parseSquare(lastUci.slice(2, 4)) } : null;
    x.takesLast = last && m.to === last.to ? 1 : 0;
    var mat = 0;
    for (var sq = 0; sq < 128; sq++) if (E.onBoard(sq) && pos.board[sq]) mat += VALUE[E.typeOf(pos.board[sq])];
    x.material = Math.min(78, mat) / 78; // everything on the board at the start = 78
    return x;
  }

  // tools/study/run-chance.sh on 2026-12-16: 268k training chances from
  // 240 players, tested on 80k from 60 others. Held-out log loss 0.540
  // (pattern + rating alone 0.563, overall rate 0.592); calibrated within
  // 2-4 points (slightly high between 55% and 80%). Reference pattern for
  // the c_ offsets is "hanging"; rating is (rating - 1200) / 200.
  var MODEL = {"trained": "2026-12-16", "rows": 267963, "intercept": 2.2652, "coef": {"c_backrank": 0.196, "c_mate": -0.7706, "c_fork": -0.5017, "c_skewer": -0.6038, "c_pin": -0.4489, "c_discovered": -0.7672, "c_trade": -0.2477, "rating": 0.2965, "lgain": 0.2606, "gap": 0.159, "alts": -0.0063, "capture": 0.4907, "check": 0.0543, "quiet": -0.0892, "p_knight": 0.0434, "p_bishop": -0.1041, "p_rook": 0.182, "p_queen": 0.0078, "p_king": 0.3517, "dist": -0.5665, "backward": -0.2256, "legal": -1.7626, "inCheck": -1.3896, "takesLast": 0.586, "material": 0.5003}};

  function predict(x, model) {
    model = model || MODEL;
    if (!model || !x) return null;
    var z = model.intercept || 0;
    Object.keys(model.coef).forEach(function (k) { z += model.coef[k] * (x[k] || 0); });
    return 1 / (1 + Math.exp(-z));
  }

  var api = { features: features, predict: predict, CONCEPT_NAMES: CONCEPT_NAMES, get model() { return MODEL; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessChance = api;
})(typeof self !== 'undefined' ? self : this);
