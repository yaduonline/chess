/*
 * Guava Chess — one turn of work, shared by the worker and the main-thread
 * fallback. No DOM.
 *
 * request: { kind: 'reply', pos, playerUci, ctx }
 *   pos: position before the player's move (engine JSON)
 *   ctx: { strength, playerStrength, frustration, cruising, seed, lastMove,
 *          recapture (square the opponent's last move captured on, or null),
 *          focus (patterns still wanted this game: array of names, or one
 *          name, or null), keys (false: don't look for key moments) }
 * maia (optional): a loaded Maia-2 model (maia.js). When given, the
 *   opponent's human prior comes from Maia-2 from ply 10 on, or as soon
 *   as the game leaves the opening book (book.js, D66), which is the prior
 *   while the position is in it.
 * result: { quality, evalBefore, after: pos, oppUci, oppLoss, oppScored0,
 *           seed, frustration }; opp.key = { concept, gain } when the
 *           opponent's move leaves the player a shortlist chance (D58)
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
  var CH = req ? require('./chance.js') : root.ChessChance;
  var MA = req ? require('./maia.js') : root.ChessMaia;
  var P = req ? require('./principles.js') : root.ChessPrinciples;
  var A = req ? require('./analysis.js') : root.ChessAnalysis;
  var BK = req ? require('./book.js') : root.ChessBook;
  var W = req ? require('./why.js') : root.ChessWhy;

  // A chance worth naming: the best move clearly beats the usual
  // alternatives and a detector can say why. Guess thresholds (cp).
  var CHANCE_MARGIN = 150, FOUND_LOSS = 60;

  // Taking back on the square where the opponent just captured is not a
  // chance to spot, it is a recapture (D50: 21 of 34 real chances logged in
  // his first games were). `recapture` is that square in UCI ('d5'), or null.
  function isRecapture(move, recapture) {
    return !!recapture && !!move.captured && E.toUCI(move).slice(2, 4) === recapture;
  }

  // Worth counting (D50): the game is still open and it is not a recapture.
  function countable(best, typical, recapture) {
    return L.realChance(best.score, typical.score) && !isRecapture(best.move, recapture);
  }

  // The square the move just played captured on, for the next opportunity
  // check, or null.
  function captureSquare(pos, uci) {
    if (!uci) return null;
    var m = E.fromUCI(pos, uci);
    return m && m.captured ? uci.slice(2, 4) : null;
  }

  function opportunity(pos, scored, playerUci, recapture) {
    if (scored.length < 2) return null;
    var best = scored[0], typical = scored[Math.min(3, scored.length - 1)];
    if (best.score - typical.score < CHANCE_MARGIN) return null;
    if (!countable(best, typical, recapture)) return null;
    var x = C.explain(pos, best.move, best.score);
    if (!x) return null;
    var played = scored.filter(function (s) { return s.uci === playerUci; })[0];
    var found = !!played && (played.uci === best.uci || best.score - played.score < FOUND_LOSS);
    return { concept: x.concept, label: x.label, detail: x.detail, difficulty: C.CONCEPTS[x.concept].rating, found: found, gain: best.score - typical.score };
  }

  function budget() { return { nodes: M.DEFAULTS.searchNodes, depth: M.DEFAULTS.searchDepth }; }
  // Judging moves gets a deeper search than choosing the opponent's (D49).
  // timeMs false: a fixed node budget, the same answer on every device.
  // timed: false (untimed), 'review' (the longer review cap) or anything else.
  function analysisBudget(timed) {
    var D = M.DEFAULTS;
    return { nodes: D.analysisNodes, depth: D.analysisDepth, multiPV: D.analysisMultiPV,
      timeMs: timed === false ? 0 : timed === 'review' ? D.analysisReviewMs : D.analysisMs };
  }

  // Maia-2's probabilities for the side to move, as { uci: p }, or null
  // when there is no model or the game is still in the opening (unless it
  // has left the book: offBook, D66).
  function maiaPrior(pos, ctx, maia, offBook) {
    if (!maia || !M.usesMaia(pos, null, offBook)) return null;
    var r = MA.policy(maia, pos, ctx.strength, ctx.playerStrength || ctx.strength), prior = {};
    r.moves.forEach(function (m) { prior[m.uci] = m.p; });
    return prior;
  }

  // What people at the opponent's strength play here (book.js, D66), as
  // { uci: p }, or null when the position is not in the book.
  function bookPrior(pos, ctx) {
    if (!BK) return null;
    var b = BK.lookup(pos, ctx.strength);
    if (!b) return null;
    var prior = {};
    b.forEach(function (m) { prior[m.uci] = m.p; });
    return prior;
  }

  // Teaching bait: after opponent move m, does the player get a chance
  // whose idea is one of `focus`? Returns its size in cp (best minus a
  // typical move), or 0. A small search per candidate; the mentor asks for
  // a few.
  function baitFor(pos, focus, opts) {
    var D = opts ? Object.assign({}, M.DEFAULTS, opts) : M.DEFAULTS;
    var budget = { nodes: D.baitNodes, depth: D.baitDepth };
    var wanted = [].concat(focus || []).filter(function (k) { return C.CONCEPTS[k]; });
    if (!wanted.length) return null;
    // What each checked move allows, kept so the opponent's chosen move can
    // be called a key moment (D58) without a second search.
    var seen = {};
    function chance(m) {
      var uci = E.toUCI(m);
      if (Object.prototype.hasOwnProperty.call(seen, uci)) return seen[uci];
      seen[uci] = null;
      var next = E.play(pos, m);
      if (E.status(next).over) return null;
      var scored = S.scoreMoves(next, budget);
      if (scored.length < 2) return null;
      var best = scored[0], typical = scored[Math.min(3, scored.length - 1)];
      if (S.isMateScore(best.score) || best.score - typical.score < CHANCE_MARGIN) return null;
      if (!countable(best, typical, m.captured ? uci.slice(2, 4) : null)) return null;
      var x = C.explain(next, best.move, best.score);
      if (!x || wanted.indexOf(x.concept) < 0) return null;
      // The player's move that uses it, kept for hints (D70); never shown
      // unless the player asks.
      var gain = best.score - typical.score, out = { concept: x.concept, gain: gain, uci: E.toUCI(best.move) };
      // D60: how likely this player is to find it, when the chance model
      // is loaded and the player's strength is known.
      if (CH && CH.model && opts && opts.rating) out.p = CH.predict(CH.features(next, scored, x.concept, gain, opts.rating, uci));
      return (seen[uci] = out);
    }
    var f = function (m) { var c = chance(m); return c ? c.gain : 0; };
    f.chance = chance;
    f.edge = function (m) { var c = chance(m); return c && c.p != null ? M.edgeWeight(c.p) : 1; };
    return f;
  }

  function opponent(pos, ctx, rand, lastMove, maia) {
    var bait = baitFor(pos, ctx.focus, { rating: ctx.playerStrength || ctx.strength });
    var book = bookPrior(pos, ctx);
    var r = M.chooseMove(pos, {
      strength: ctx.strength, frustration: ctx.frustration, cruising: ctx.cruising,
      rand: rand, lastMove: lastMove, prior: book || maiaPrior(pos, ctx, maia, !!(BK && BK.ready())), book: !!book, bait: bait
    });
    if (!r) return null;
    var chosen = r.scored.filter(function (x) { return x.uci === r.uci; })[0];
    var out = { uci: r.uci, best: r.scored[0].score, score: chosen.score, loss: Math.max(0, r.scored[0].score - chosen.score), maia: !!r.maia, book: !!book, bait: r.why === 'bait', top: r.scored[0] };
    // Key moment (D58): the move played leaves the player a chance on this
    // game's shortlist, whether or not the bait pull chose it. The pattern
    // stays in the record; the game never names it before the player moves.
    if (bait && ctx.keys !== false) {
      var k = bait.chance(E.fromUCI(pos, r.uci));
      if (k) out.key = k;
    }
    return out;
  }

  function handle(q, maia) {
    // Game review (D41): the engine's view of one position, off the main thread.
    // A what-if line (D64) has the player waiting: the in-play time cap.
    if (q.kind === 'analyse') return A.ply(q.pos, q.uci || null, analysisBudget(q.quick ? true : 'review'));
    // Why a move gained or lost points (D76): its lines and replies.
    if (q.kind === 'why') return W.compute(q.pos, q.uci, { entry: q.entry || null, bu: q.bu || null });
    var rand = M.rng(q.ctx.seed);
    var pos = q.pos;
    var out = { frustration: q.ctx.frustration || 0 };
    var lastMove = null, before = pos, scored = null;
    if (q.kind === 'reply') {
      var ab = analysisBudget();
      scored = S.scoreMoves(pos, { nodes: ab.nodes, depth: ab.depth, multiPV: ab.multiPV, timeMs: ab.timeMs, exact: [q.playerUci] });
      var quality = L.moveQuality(scored, q.playerUci);
      out.quality = quality;
      out.bestUci = scored.length ? scored[0].uci : null;
      out.opportunity = opportunity(pos, scored, q.playerUci, q.ctx.recapture || null);
      out.frustration = M.updateFrustration(out.frustration, quality ? quality.loss : 0);
      lastMove = E.fromUCI(pos, q.playerUci);
      pos = E.play(pos, q.playerUci);
    }
    var opp = null;
    if (!E.status(pos).over) {
      var ctx = { strength: q.ctx.strength, playerStrength: q.ctx.playerStrength, frustration: out.frustration, cruising: q.ctx.cruising, focus: q.ctx.focus, keys: q.ctx.keys };
      opp = opponent(pos, ctx, rand, lastMove, maia);
      if (opp) { out.opp = opp; delete opp.top; }
    }
    // Principles and defence (D34): what the player's move showed, using
    // the opponent's best answer to it when there is one.
    if (scored) out.principles = P.observe(before, q.playerUci, scored, opp && opp.top ? opp.top : null);
    out.seed = rand.state();
    return out;
  }

  var api = { handle: handle, opportunity: opportunity, captureSquare: captureSquare, isRecapture: isRecapture, maiaPrior: maiaPrior, bookPrior: bookPrior, baitFor: baitFor, analysisBudget: analysisBudget };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaTurn = api;
})(typeof self !== 'undefined' ? self : this);
