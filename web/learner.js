/*
 * Chess — learner model.
 *
 * What we know about one player, kept on their device:
 *   - strength: an Elo-like estimate from the *quality of their moves*
 *     (centipawn loss against our search), not from wins and losses, because
 *     the opponent shapes the results (docs/DECISIONS.md D5).
 *   - edge: how much stronger or weaker than `strength` the opponent should
 *     play right now, nudged after every game so the player's score drifts
 *     toward their target. This is the flow dial.
 *   - recent results and a frustration level inside the current game.
 *   - concepts: per-concept ratings (M2; see docs/PLAN.md §2).
 *
 * A profile is plain JSON. No DOM. Every function returns a new profile.
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    startStrength: 800,     // guess: a casual adult who knows the moves
    minStrength: 200,
    maxStrength: 2400,
    // Exponential moving average weight per counted move. ~1/40: the
    // estimate follows the last few games. Guess; tune by simulation.
    moveWeight: 0.025,
    // A new profile learns faster for its first moves (weight decays from
    // firstMoveWeight to moveWeight over warmupMoves).
    firstMoveWeight: 0.15,
    warmupMoves: 60,
    lossCap: 600,           // one blunder counts at most this much (cp)
    decidedEval: 700,       // skip moves when the game is already decided
    // Mapping average centipawn loss (our engine, capped) to strength:
    // strength = A * exp(-acpl / B). Calibrated by tests/sim.js against
    // synthetic players; replace with real data when we have it.
    acplA: 3100,
    acplB: 81,
    targetScore: 0.55,      // DECISIONS D9: draws count half
    edgeStep: 90,           // Elo nudge per game per unit of (score - target)
    edgeMax: 450,
    resultsKept: 12,
    // Per-concept ratings (Elo-style learner model, Pelánek; PLAN §2).
    // Expected find rate = 1 / (1 + 10^((difficulty - rating) / 400)).
    conceptK: 40,            // update size per opportunity. Guess.
    conceptStartOffset: 0,   // new concept rating = strength + offset
    // Shortlist for a game (D31): up to shortlistSize patterns, drawn
    // without replacement with weight chance·(1 − chance), so patterns the
    // player finds about half the time lead and ones they always or never
    // find trail. Patterns they met last game are damped (spacing). The
    // mentor aims for chancesPerGame of them during play. Guesses; Yadnyesh
    // asked for ~10 candidates and 2-3 chances a game (2026-12-08).
    shortlistSize: 10,
    focusRepeat: 0.3,
    focusFloor: 0.02,         // every concept keeps a small chance
    // Games imported from other sites (D51) count at this fraction of a
    // game played here: mostly timed (blitz moves are sloppier than
    // untimed ones), judged at a smaller budget, and against people the
    // flow dial never saw. Guess; tests/sim.js import shows the effect.
    externalWeight: 0.5
  };

  function newProfile(name, opts) {
    var cfg = merge(DEFAULTS, opts);
    return {
      v: 1,
      id: 'p' + Math.floor(Math.random() * 1e9).toString(36) + Date.now().toString(36),
      name: String(name || 'Player').slice(0, 24),
      created: Date.now(),
      strength: cfg.startStrength,
      acpl: acplFor(cfg.startStrength, cfg),
      movesCounted: 0,
      edge: 0,
      targetScore: cfg.targetScore,
      results: [],
      games: 0,
      concepts: {}
    };
  }

  function merge(a, b) {
    var out = {}, k;
    for (k in a) out[k] = a[k];
    if (b) for (k in b) out[k] = b[k];
    return out;
  }

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  function strengthFor(acpl, cfg) { return cfg.acplA * Math.exp(-acpl / cfg.acplB); }
  function acplFor(strength, cfg) { return -cfg.acplB * Math.log(strength / cfg.acplA); }

  // How good was the move the player chose? `scored` is search.scoreMoves()
  // output for the position before the move (side to move = the player).
  function moveQuality(scored, uci) {
    var best = scored[0].score, played = null, rank = -1;
    for (var i = 0; i < scored.length; i++) if (scored[i].uci === uci) { played = scored[i]; rank = i; break; }
    if (!played) return null;
    return { best: best, score: played.score, loss: Math.max(0, best - played.score), rank: rank, of: scored.length };
  }

  // Update strength from one move's quality.
  function recordMove(profile, quality, opts) {
    if (!quality) return profile;
    var cfg = merge(DEFAULTS, opts);
    // Already won or lost: sloppiness here says little.
    if (Math.abs(quality.best) > cfg.decidedEval) return profile;
    // Only move, or all moves equal: no information.
    if (quality.of <= 1) return profile;
    var p = merge(profile);
    var n = p.movesCounted;
    var w = n < cfg.warmupMoves
      ? cfg.firstMoveWeight + (cfg.moveWeight - cfg.firstMoveWeight) * (n / cfg.warmupMoves)
      : cfg.moveWeight;
    var loss = Math.min(quality.loss, cfg.lossCap);
    p.acpl = p.acpl + w * (loss - p.acpl);
    p.strength = Math.round(clamp(strengthFor(p.acpl, cfg), cfg.minStrength, cfg.maxStrength));
    p.movesCounted = n + 1;
    return p;
  }

  // score: 1 win, 0.5 draw, 0 loss (from the player's side).
  function recordResult(profile, score, opts) {
    var cfg = merge(DEFAULTS, opts);
    var p = merge(profile);
    p.results = profile.results.concat([score]).slice(-cfg.resultsKept);
    p.games = profile.games + 1;
    // Flow dial: winning more than the target makes the opponent stronger.
    // Weighted toward the last game, but a streak keeps pushing.
    var recent = recentScore(p);
    var push = 0.6 * (score - p.targetScore) + 0.4 * (recent - p.targetScore);
    p.edge = Math.round(clamp(profile.edge + cfg.edgeStep * 2 * push, -cfg.edgeMax, cfg.edgeMax));
    return p;
  }

  function recentScore(profile) {
    var r = profile.results;
    if (!r.length) return profile.targetScore;
    // Recent games count more.
    var num = 0, den = 0;
    for (var i = 0; i < r.length; i++) { var w = Math.pow(0.85, r.length - 1 - i); num += w * r[i]; den += w; }
    return num / den;
  }

  // How strong the opponent should play next game.
  function opponentStrength(profile, opts) {
    var cfg = merge(DEFAULTS, opts);
    return clamp(profile.strength + profile.edge, cfg.minStrength, cfg.maxStrength);
  }

  // Losing streak: how many of the last games in a row were lost.
  function losingStreak(profile) {
    var n = 0;
    for (var i = profile.results.length - 1; i >= 0 && profile.results[i] === 0; i--) n++;
    return n;
  }

  // The player had a chance to use `concept` (difficulty `difficulty`) and
  // either found it or not. Returns a new profile. `at` (ms) is when; game
  // records pass their end time so a rebuilt profile matches (D28).
  function recordOpportunity(profile, concept, difficulty, found, opts, at) {
    var cfg = merge(DEFAULTS, opts);
    var p = merge(profile);
    p.concepts = merge(profile.concepts || {});
    var c = p.concepts[concept] ? merge(p.concepts[concept]) : { r: profile.strength + cfg.conceptStartOffset, seen: 0, found: 0, last: 0 };
    var expected = 1 / (1 + Math.pow(10, (difficulty - c.r) / 400));
    c.r = Math.round(c.r + cfg.conceptK * ((found ? 1 : 0) - expected));
    c.seen++;
    if (found) c.found++;
    c.last = at || Date.now();
    p.concepts[concept] = c;
    return p;
  }

  // Probability the player finds `concept` at `difficulty` right now.
  function findChance(profile, concept, difficulty) {
    var c = (profile.concepts || {})[concept];
    var r = c ? c.r : profile.strength;
    return 1 / (1 + Math.pow(10, (difficulty - r) / 400));
  }

  // This game's shortlist of patterns, most ready first. `catalogue` is
  // concepts.js CONCEPTS ({ name: { rating } }), `rand` a 0..1 generator,
  // `last` the patterns met last game (array, or one name, or null).
  function shortlist(profile, catalogue, rand, last, opts) {
    var cfg = merge(DEFAULTS, opts);
    var lastSet = [].concat(last || []);
    var pool = Object.keys(catalogue).map(function (k) {
      var c = findChance(profile, k, catalogue[k].rating);
      return { k: k, w: Math.max(cfg.focusFloor, c * (1 - c)) * (lastSet.indexOf(k) >= 0 ? cfg.focusRepeat : 1) };
    });
    var out = [];
    while (pool.length && out.length < cfg.shortlistSize) {
      var total = 0, i;
      for (i = 0; i < pool.length; i++) total += pool[i].w;
      var r = rand() * total;
      for (i = 0; i < pool.length - 1; i++) { r -= pool[i].w; if (r <= 0) break; }
      out.push(pool[i].k);
      pool.splice(i, 1);
    }
    return out;
  }

  // The single most ready pattern (the shortlist's head).
  function focusConcept(profile, catalogue, rand, last, opts) {
    return shortlist(profile, catalogue, rand, last, merge(opts || {}, { shortlistSize: 1 }))[0];
  }

  var api = {
    focusConcept: focusConcept,
    shortlist: shortlist,
    recordOpportunity: recordOpportunity,
    findChance: findChance,
    DEFAULTS: DEFAULTS,
    newProfile: newProfile,
    moveQuality: moveQuality,
    recordMove: recordMove,
    recordResult: recordResult,
    recentScore: recentScore,
    opponentStrength: opponentStrength,
    losingStreak: losingStreak,
    strengthFor: function (acpl, opts) { return strengthFor(acpl, merge(DEFAULTS, opts)); },
    acplFor: function (s, opts) { return acplFor(s, merge(DEFAULTS, opts)); }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessLearner = api;
})(typeof window !== 'undefined' ? window : this);
