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

  var api = { handle: handle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaTurn = api;
})(typeof self !== 'undefined' ? self : this);
