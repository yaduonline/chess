/*
 * Guava Chess — one turn of work, shared by the worker and the main-thread
 * fallback. No DOM.
 *
 * request: { kind: 'reply', pos, playerUci, ctx }
 *   pos: position before the player's move (engine JSON)
 *   ctx: { strength, frustration, cruising, seed, lastMove }
 * result: { quality, evalBefore, after: pos, oppUci, oppLoss, oppScored0,
 *           seed, frustration }
 * request: { kind: 'opening', pos, ctx } — the opponent moves first.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;
  var L = req ? require('./learner.js') : root.ChessLearner;
  var M = req ? require('./mentor.js') : root.ChessMentor;
  var C = req ? require('./concepts.js') : root.ChessConcepts;

  // A chance worth naming: the best move clearly beats the usual
  // alternatives and a detector can say why. Guess thresholds (cp).
  var CHANCE_MARGIN = 150, FOUND_LOSS = 60;

  function opportunity(pos, scored, playerUci) {
    if (scored.length < 2) return null;
    var best = scored[0], typical = scored[Math.min(3, scored.length - 1)];
    if (best.score - typical.score < CHANCE_MARGIN) return null;
    var x = C.explain(pos, best.move, best.score);
    if (!x) return null;
    var played = scored.filter(function (s) { return s.uci === playerUci; })[0];
    var found = !!played && (played.uci === best.uci || best.score - played.score < FOUND_LOSS);
    return { concept: x.concept, label: x.label, detail: x.detail, difficulty: C.CONCEPTS[x.concept].rating, found: found, gain: best.score - typical.score };
  }

  function budget() { return { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth }; }

  function opponent(pos, ctx, rand, lastMove) {
    var r = M.chooseMove(pos, {
      strength: ctx.strength, frustration: ctx.frustration, cruising: ctx.cruising,
      rand: rand, lastMove: lastMove
    });
    if (!r) return null;
    var chosen = r.scored.filter(function (x) { return x.uci === r.uci; })[0];
    return { uci: r.uci, best: r.scored[0].score, score: chosen.score, loss: Math.max(0, r.scored[0].score - chosen.score) };
  }

  function handle(q) {
    var rand = M.rng(q.ctx.seed);
    var pos = q.pos;
    var out = { frustration: q.ctx.frustration || 0 };
    var lastMove = null;
    if (q.kind === 'reply') {
      var scored = S.scoreMoves(pos, budget());
      var quality = L.moveQuality(scored, q.playerUci);
      out.quality = quality;
      out.bestUci = scored.length ? scored[0].uci : null;
      out.opportunity = opportunity(pos, scored, q.playerUci);
      out.frustration = M.updateFrustration(out.frustration, quality ? quality.loss : 0);
      lastMove = E.fromUCI(pos, q.playerUci);
      pos = E.play(pos, q.playerUci);
    }
    if (!E.status(pos).over) {
      var ctx = { strength: q.ctx.strength, frustration: out.frustration, cruising: q.ctx.cruising };
      var opp = opponent(pos, ctx, rand, lastMove);
      if (opp) out.opp = opp;
    }
    out.seed = rand.state();
    return out;
  }

  var api = { handle: handle, opportunity: opportunity };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaTurn = api;
})(typeof self !== 'undefined' ? self : this);
