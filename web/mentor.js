/*
 * Chess — the mentor: how the opponent picks its move.
 *
 * 1. Search scores every legal move (search.js scoreMoves).
 * 2. A human-like prior turns scores into "how likely is a person of strength
 *    X to play this": a softmax whose temperature grows as strength falls,
 *    plus small nudges toward natural moves (recaptures, checks, developing)
 *    and away from odd ones. When Maia-2 is loaded (maia.js, from ply
 *    maiaFromPly) its move probabilities are the prior instead, flattened
 *    below its lowest rating bucket.
 * 3. A flow term stops the opponent pressing too hard when the player is
 *    having a rough game (frustration), by penalising moves that would leave
 *    it further ahead than a cap. It never asks the opponent to throw.
 * 4. Guardrails: never give away more than maxGift(strength) against the best
 *    move; take a mate in one as a person of that strength would.
 * 5. Pick by softmax over U = wHuman·log P_human + wFlow·Flow, seeded.
 * 6. Teaching term (M2): U += wBait when, after the move, the player has a
 *    chance whose idea is on this game's shortlist (D31), worth baitMin..baitMax
 *    cp. Checked only for the top baitCandidates moves, within baitMs (each
 *    needs a small search, supplied by turn.js as ctx.bait; D54). The gift bound still applies,
 *    so a bait never gives away more than the opponent's strength allows.
 *
 * Every number lives in DEFAULTS with where it came from. Change one only
 * with a tests/sim.js run that shows the effect (CLAUDE.md).
 *
 * No DOM.
 */
(function (root) {
  'use strict';

  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;

  var DEFAULTS = {
    // Search budget per opponent move. ~100-200 ms on a phone. Guess.
    searchNodes: 120000,
    searchDepth: 4,
    // Budget for judging moves (the player's move, chances, game review),
    // D49. 200,000 nodes with the best 4 moves scored exactly: tools/bench
    // run 2026-12-10 (docs/BENCHMARK.md). 200,000 nodes take ~0.75-1.2 s in
    // desktop Chromium; the time caps keep slow phones responsive. Guess.
    analysisNodes: 200000,
    analysisDepth: 24,
    analysisMultiPV: 4,
    analysisMs: 1500,        // in play, before the opponent answers
    analysisReviewMs: 4000,  // game review runs in the background; the worker watchdog allows 10 s
    // Human prior temperature (cp) at a given strength: T = tA * exp(-s/tB).
    // 400 → ~281 cp, 1000 → ~139, 1500 → ~77, 2000 → ~43. Chosen so that
    // synthetic players' average centipawn loss tracks published ACPL-by-
    // rating curves roughly; calibrated in tests/sim.js. Was 600 until the
    // trained evaluation (D49), which judges losses more sharply; recalibrated
    // 2026-12-10 (docs/SIMULATIONS.md).
    tempA: 450,
    tempB: 850,
    tempMin: 12,
    // Natural-move nudges, in log-probability units. Guess.
    bonusRecapture: 0.8,
    bonusCheck: 0.3,
    bonusDevelop: 0.3,       // minor piece off the back rank, first 12 plies
    penaltyRetreatHome: 0.4, // a piece going back to its own back rank
    // Maia-2 prior (DECISIONS D24, D25). Maia-2 is trained on positions after
    // the first 10 plies of each game (maia2 config first_n_moves: 10), so
    // its opening moves are not human; before this ply we keep the prior above.
    maiaFromPly: 10,
    // D66: while the position is in the opening book (book.js), the prior
    // is how often people at the opponent's strength play each move, and
    // only book moves are candidates. A bait among them pulls with this
    // weight instead of wBait, so a 2% sideline that allows a chance is
    // not played 20 times as often as people play it. Checked in
    // tests/sim.js (docs/SIMULATIONS.md, 2026-12-17). Guess.
    wBaitBook: 1,
    // D66: once the game has left the book (the player went off the main
    // lines), Maia-2 predicts people's moves far better than the search
    // softmax even before maiaFromPly (held-out Lichess games, tools/book/
    // eval.js: see DECISIONS D66), so it is the prior from then on.
    maiaOffBook: true,
    // Maia-2's lowest bucket is "under 1100". Below maiaFloor we flatten its
    // probabilities as p^(1/τ), τ = 1 + (maiaFloor - s) / maiaFlatten, so a
    // 400 plays looser than an 1000. maiaFlatten from tests/sim.js calibrate
    // (docs/SIMULATIONS.md, 2026-12-08 Maia-2).
    maiaFloor: 1100,
    maiaFlatten: 700,
    // A move Maia gives ~0 still gets this probability, so the long tail of
    // human mistakes stays reachable at low strength. Guess.
    maiaMinProb: 0.0005,
    // The pool keeps the long tail: at low strength the many unlikely moves
    // together ARE the blunders that make weak play weak. A tight pool made
    // the opponent far stronger than its nominal strength (sim, 2026-12-08).
    candidates: 40,
    minHumanProb: 0.002,
    // Most an opponent move may give away against the best move (cp), by
    // strength. A sanity bound against absurd moves, not a strength knob:
    // natural blunders come from the prior. Guess, checked by tests/sim.js.
    giftTable: [[400, 1000], [1000, 600], [1500, 350], [2000, 200]],
    // Chance a person of this strength misses a mate in one. Guess.
    missMateTable: [[400, 0.3], [800, 0.15], [1200, 0.05], [1600, 0.0]],
    // Flow: when frustration is f (0..1), the opponent avoids moves that
    // would put it more than cap(f) ahead: capMax at f=0 down to capMin.
    capMax: 1500,
    capMin: 200,
    flowScale: 250,          // cp per unit of flow penalty (Gemini's 250)
    wHuman: 1.0,
    wFlow: 1.0,
    temperature: 1.0,
    // Teaching bait (PLAN §4.4). A chance must be worth 0.8–3.5 pawns: big
    // enough to matter, small enough not to end the game if missed (PLAN).
    // wBait in log-probability units: 1.2 makes a bait move ~3× as likely
    // as an equally human non-bait move. Tuned in tests/sim.js bait.
    // D54: 3 (was 1.2): bait moves ~20× as likely as an equally human
    // non-bait move. With the wider, deeper check below, shortlist chances
    // a game rose 36 → 59 (1200) and 52 → 74 (800) over 24 games in
    // tests/sim.js bait (docs/SIMULATIONS.md).
    wBait: 3,
    baitMin: 80,
    baitMax: 350,
    // How many of the most natural moves get a bait check. Was 6 (D26);
    // 24 found the most chances in sim (D54).
    baitCandidates: 24,
    // Search for each bait check (turn.js baitFor): the player's best reply
    // after the candidate move. Was 6,000 nodes, depth 2, which misjudged
    // most chances (audit, D50); 30,000 at depth 3 (D54).
    baitNodes: 30000,
    baitDepth: 3,
    // Stop checking further candidates after this long (ms), so a slow
    // phone keeps its pace; the most natural moves are checked first.
    // 0 = no limit. Measured: a full check takes ~370 ms a move in desktop
    // Node (opponent move 84 → 430 ms with it); 500 lets desktops finish
    // and caps phones. Guess for phones.
    baitMs: 500,
    // D60: with the chance model (web/chance.js) loaded, a bait's pull is
    // scaled by how close the player's predicted find chance is to their
    // edge: full inside baitEdgeLo..baitEdgeHi, falling linearly to
    // baitEdgeFloor at 0 or 1. A chance they'd find 95% of the time, or 3%,
    // teaches less than one they find about half the time (PLAN §1, the
    // shortlist's chance·(1 − chance) weight). Off for now: with floor 0.35,
    // 96 sim games a strength (tests/sim.js bait, docs/SIMULATIONS.md
    // 2026-12-16) met fewer distinct patterns (1.48/1.47/1.20 vs 1.65/1.46/
    // 1.40 at 800/1200/1600) and moved find rates no closer to 50%: most
    // chances predict above 70%, so it mostly weakened the bait. Floor 1
    // = no scaling; the predicted find chance still rides on key moments.
    baitEdgeLo: 0.3,
    baitEdgeHi: 0.7,
    baitEdgeFloor: 1,
    // Stop baiting once the player has met this many shortlist chances in
    // the game (D31; Yadnyesh asked for 2-3). Guess, checked in sim bait.
    chancesPerGame: 3,
    // Frustration rises when the player loses a lot in one move, decays
    // otherwise. Gemini used "eval drop > 5.0"; we use a smooth version.
    frustrationBlunder: 250, // cp loss that starts to count
    frustrationScale: 800,   // cp loss that adds a full 1.0
    frustrationDecay: 0.85,
    // Principles and defence (principles.js, D34). Only decide when a
    // player's move is counted as following or breaking a principle; they
    // never change how the opponent plays. Guesses (cp), checked for how
    // often they fire in tests/sim.js principles.
    principles: {
      openingMoves: 12,   // full moves counted as the opening
      near: 40,           // a principled move this close to best was a real option
      cost: 60,           // breaking a principle mattered when it lost this much (30 was search noise)
      threat: 200,        // a null-move gain this big is a threat (150 fired ~9 times a game in sim)
      blunder: 150,       // a loss this big that a tactic explains: "walked into"
      minefield: 0.4,     // share of moves losing `blunder`: a test of care (0.25 fired ~14 times a game)
      nullBudget: { nodes: 6000, depth: 2 },
      // Converting and basic endings (D71, phase 3 of the coach plan).
      // Guesses checked with tests/sim.js principles (6 games a strength,
      // 2026-12-17): convert 2.2/0.2/0.8 a game at 600/1200/1800, followed
      // 23%/100%/80%; king-active 0.5 a game at 1200; the basic mates only
      // in games that get there. None fires on every move.
      winning: 300,       // best line at least this good: the game is there to win (3 pawns, a minor piece)
      slipped: 100,       // ...and the move played leaves less than this: the win slipped
      ahead: 200,         // material lead (pawn = 100) that makes trading down the plan
      endgame: 800        // each side's pieces (not pawns or king) worth at most a rook and a minor
    },
    // Why a move gained or lost points in review (why.js, D76). Budgets are
    // for the worker while the player reads one move; thresholds in cp.
    // Guesses checked on the tests/why.test.js positions and on games from
    // tools/qa-why.js (2026-12-18); they change only words, never play.
    why: {
      rootNodes: 120000, replyNodes: 80000, depth: 24,
      rootMs: 600, replyMs: 500,          // ~1-2 s for the whole explanation on a phone
      line: { nodes: 30000, depth: 12, timeMs: 150 },   // each move of a line
      minPlies: 2,        // the move and at least the reply
      maxPlies: 8,        // four moves each at most: a line, not a game
      replies: 3,         // the other side's best replies looked at
      alts: 3,            // good moves named instead
      close: 50,          // a move this close to best is "good here" (half a pawn)
      alsoHurts: 100,     // another reply that keeps a loss this big also punishes the move
      tactic: 80,         // below this loss a tactic isn't the reason (search noise)
      openingMoves: 12,   // same as principles.openingMoves
      kingMoves: 20,      // a king walk before this move gives up castling for real
      cramped: 8,         // this many fewer legal moves at the end of the line: less room
      cap: 2000           // mate scores count as this much (20 points) when sizing a loss
    }
  };

  function merge(a, b) {
    var out = {}, k;
    for (k in a) out[k] = a[k];
    if (b) for (k in b) out[k] = b[k];
    return out;
  }

  function interp(table, x) {
    if (x <= table[0][0]) return table[0][1];
    for (var i = 1; i < table.length; i++) {
      if (x <= table[i][0]) {
        var a = table[i - 1], b = table[i];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      }
    }
    return table[table.length - 1][1];
  }

  // Small, fast, seedable random numbers (mulberry32). State is one integer
  // so a game can save and resume it.
  function rng(seed) {
    var s = seed >>> 0;
    var f = function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.state = function () { return s; };
    return f;
  }

  function temperatureFor(strength, cfg) {
    return Math.max(cfg.tempMin, cfg.tempA * Math.exp(-strength / cfg.tempB));
  }

  // Log-probability nudges for how natural a move looks.
  function naturalness(pos, m, lastMove, cfg) {
    var b = 0, us = pos.turn;
    if (lastMove && m.captured && m.to === lastMove.to) b += cfg.bonusRecapture;
    var t = m.piece & 7;
    var homeRank = us === E.WHITE ? 0 : 7;
    var plies = (pos.fullmove - 1) * 2 + (us === E.BLACK ? 1 : 0);
    if (plies < 12 && (t === E.KNIGHT || t === E.BISHOP) && E.rankOf(m.from) === homeRank) b += cfg.bonusDevelop;
    if (t !== E.KING && t !== E.PAWN && E.rankOf(m.to) === homeRank && E.rankOf(m.from) !== homeRank) b -= cfg.penaltyRetreatHome;
    var u = E.makeFast(pos, m);
    if (E.inCheck(pos)) b += cfg.bonusCheck;
    E.unmake(pos, m, u);
    return b;
  }

  // Probability a person of `strength` plays each move. `scored` comes from
  // search.scoreMoves(pos). `prior` (optional) maps UCI → Maia-2 probability
  // for this position at this strength. Returns [{ move, uci, score, logp, p }]
  // in the same order as `scored`.
  // `exact` (the opening book) uses the prior as it is, with no flattening.
  function humanPolicy(pos, scored, strength, lastMove, opts, prior, exact) {
    var cfg = merge(DEFAULTS, opts);
    var logits;
    if (prior) {
      var tau = !exact && strength < cfg.maiaFloor ? 1 + (cfg.maiaFloor - strength) / cfg.maiaFlatten : 1;
      logits = scored.map(function (s) {
        return Math.log(Math.max(cfg.maiaMinProb, prior[s.uci] || 0)) / tau;
      });
    } else {
      var T = temperatureFor(strength, cfg);
      var work = E.clone(pos);
      var best = scored[0].score;
      logits = scored.map(function (s) {
        // Mate scores are huge; squash so temperature still means something.
        var sc = S.isMateScore(s.score) ? (s.score > 0 ? 2000 : -2000) : s.score;
        var b = S.isMateScore(best) ? (best > 0 ? 2000 : -2000) : best;
        return (sc - b) / T + naturalness(work, s.move, lastMove, cfg);
      });
    }
    var max = Math.max.apply(null, logits), sum = 0;
    var ps = logits.map(function (l) { var e = Math.exp(l - max); sum += e; return e; });
    return scored.map(function (s, i) {
      return { move: s.move, uci: s.uci, score: s.score, logp: Math.log(ps[i] / sum), p: ps[i] / sum };
    });
  }

  // Plies played so far in this game (0 at the start position).
  function plyOf(pos) { return (pos.fullmove - 1) * 2 + (pos.turn === E.BLACK ? 1 : 0); }

  // Whether the Maia-2 prior applies in this position. `offBook`: the
  // position is not in the opening book (D66).
  function usesMaia(pos, opts, offBook) {
    var cfg = merge(DEFAULTS, opts);
    return plyOf(pos) >= cfg.maiaFromPly || (!!offBook && cfg.maiaOffBook);
  }

  function sample(items, weightOf, rand) {
    var total = 0, i;
    for (i = 0; i < items.length; i++) total += weightOf(items[i]);
    var r = rand() * total;
    for (i = 0; i < items.length; i++) { r -= weightOf(items[i]); if (r <= 0) return items[i]; }
    return items[items.length - 1];
  }

  // A person of `strength`, no mentoring: used by the simulator as a
  // synthetic player, and as the opponent's base behaviour.
  function humanMove(pos, strength, rand, opts) {
    var cfg = merge(DEFAULTS, opts);
    var scored = (opts && opts.scored) || S.scoreMoves(pos, { nodes: cfg.searchNodes, depth: cfg.searchDepth });
    if (!scored.length) return null;
    var pol = humanPolicy(pos, scored, strength, opts && opts.lastMove, cfg, opts && opts.prior);
    var pick = sample(pol, function (x) { return x.p; }, rand);
    return { move: pick.move, uci: pick.uci, scored: scored };
  }

  // The opponent's move.
  // ctx: { strength, frustration (0..1), cruising (bool), rand, lastMove,
  //        scored?, prior? (UCI → Maia-2 or book probability),
  //        book? (prior is the opening book: only its moves are played),
  //        bait? (move → cp gain of a focus-concept chance it allows, or 0) }
  // Returns { move, uci, scored, why } — `why` is for tests and debugging.
  function chooseMove(pos, ctx, opts) {
    var cfg = merge(DEFAULTS, opts);
    var scored = ctx.scored || S.scoreMoves(pos, { nodes: cfg.searchNodes, depth: cfg.searchDepth });
    if (!scored.length) return null;
    var rand = ctx.rand || Math.random;
    var strength = ctx.strength;
    var best = scored[0];

    // Mate in one: a person of this strength usually sees it.
    if (S.isMateScore(best.score) && S.mateIn(best.score) === 1 && rand() >= interp(cfg.missMateTable, strength)) {
      return { move: best.move, uci: best.uci, scored: scored, why: 'mate-in-one' };
    }

    var pol = humanPolicy(pos, scored, strength, ctx.lastMove, cfg, ctx.prior, !!ctx.book);
    var gift = interp(cfg.giftTable, strength);
    var f = Math.max(0, Math.min(1, ctx.frustration || 0));
    var cap = ctx.cruising ? Infinity : cfg.capMax - (cfg.capMax - cfg.capMin) * f;

    var inBook = ctx.book && ctx.prior ? function (x) { return ctx.prior[x.uci] > 0; } : null;
    var pool = pol
      .filter(function (x) { return inBook ? inBook(x) : x.p >= cfg.minHumanProb || x === pol[0]; })
      .filter(function (x) { return S.isMateScore(best.score) ? true : best.score - x.score <= gift; })
      .sort(function (a, b) { return b.p - a.p; })
      .slice(0, cfg.candidates);
    if (!pool.length && inBook) {
      // Every book move gives away too much (never, in practice): play as
      // if there were no book.
      return chooseMove(pos, merge(ctx, { prior: null, book: false, scored: scored }), opts);
    }
    if (!pool.length) pool = [pol[0]];

    pool.forEach(function (x) {
      var ahead = S.isMateScore(x.score) ? (x.score > 0 ? 3000 : -3000) : x.score;
      x.flow = -Math.max(0, ahead - cap) / cfg.flowScale;
      x.u = cfg.wHuman * x.logp + cfg.wFlow * x.flow;
      x.bait = 0;
    });
    var baited = 0;
    if (ctx.bait && cfg.wBait) {
      var until = cfg.baitMs ? Date.now() + cfg.baitMs : Infinity;
      pool.slice().sort(function (a, b) { return b.u - a.u; }).slice(0, cfg.baitCandidates).forEach(function (x) {
        if (Date.now() > until) return;
        var g = ctx.bait(x.move);
        if (g >= cfg.baitMin && g <= cfg.baitMax) { x.bait = 1; x.u += (inBook ? cfg.wBaitBook : cfg.wBait) * (ctx.bait.edge ? ctx.bait.edge(x.move) : 1); baited++; }
      });
    }
    var maxU = Math.max.apply(null, pool.map(function (x) { return x.u; }));
    var pick = sample(pool, function (x) { return Math.exp((x.u - maxU) / cfg.temperature); }, rand);
    return { move: pick.move, uci: pick.uci, scored: scored, why: pick.bait ? 'bait' : 'policy', maia: !!ctx.prior && !inBook, book: !!inBook, baited: baited, cap: cap, gift: gift, pool: pool.length };
  }

  // Frustration after a player move that lost `loss` centipawns.
  function updateFrustration(f, loss, opts) {
    var cfg = merge(DEFAULTS, opts);
    f = (f || 0) * cfg.frustrationDecay;
    if (loss > cfg.frustrationBlunder) f += (loss - cfg.frustrationBlunder) / cfg.frustrationScale;
    return Math.max(0, Math.min(1, f));
  }

  // D60: bait pull multiplier for a chance the player finds with
  // probability p (chance model). 1 at their edge, baitEdgeFloor at 0 or 1.
  function edgeWeight(p, opts) {
    var cfg = merge(DEFAULTS, opts);
    if (p == null || isNaN(p)) return 1;
    if (p >= cfg.baitEdgeLo && p <= cfg.baitEdgeHi) return 1;
    var t = p < cfg.baitEdgeLo ? p / cfg.baitEdgeLo : (1 - p) / (1 - cfg.baitEdgeHi);
    return cfg.baitEdgeFloor + (1 - cfg.baitEdgeFloor) * Math.max(0, Math.min(1, t));
  }

  var api = {
    DEFAULTS: DEFAULTS,
    edgeWeight: edgeWeight,
    rng: rng,
    interp: interp,
    temperatureFor: function (s, opts) { return temperatureFor(s, merge(DEFAULTS, opts)); },
    humanPolicy: humanPolicy,
    plyOf: plyOf,
    usesMaia: usesMaia,
    humanMove: humanMove,
    chooseMove: chooseMove,
    updateFrustration: updateFrustration
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessMentor = api;
})(typeof window !== 'undefined' ? window : this);
