/*
 * Guava Chess — game records (DECISIONS D28).
 *
 * A player's state is the set of their finished games. Each game becomes an
 * immutable record when it ends (or is abandoned), and the profile
 * (strength, edge, per-pattern ratings) is computed by folding the records
 * in time order through learner.js. Sync (M7) only has to exchange records:
 * two devices with the same records compute the same profile.
 *
 * record v1:
 *   { v: 1, id, profile, started, ended, device,
 *     start: FEN, moves: [uci...], player: 0|8,
 *     strength, playerStrength,            // opponent's and player's at start
 *     shortlist: [names], why: { name: { rating, difficulty, chance, seen, found } },
 *     focus (= shortlist[0], older records), focusWhy (its why),
 *     met: [names]                         // shortlist patterns the player met
 *     result: '1-0'|'0-1'|'1/2-1/2'|null, reason, score (0..1), abandoned,
 *     plies: [{ i, loss, best, of, opp?, key? }]  // the player's scored moves;
 *                                          // key: { concept, kind, revealed, retry } (D58)
 *     bait: [ply index...],                 // opponent moves chosen as bait
 *     coach: { focus, support, seen },     // the coach's plan (D67)
 *     replay: { from, i, concept, pass }    // a Replay of a past position (D70)
 *     plies[].hint: 1-3                     // hints asked before the move (D70)
 *     external: { site, gid, url, white, black, whiteElo, blackElo,
 *                 timeControl, imported } }   // only for imported games (D51)
 *
 * Profiles made before records existed keep their old totals as `base`, and
 * the fold starts from there.
 *
 * No DOM.
 */
(function (root) {
  'use strict';
  var L = typeof require !== 'undefined' ? require('./learner.js') : root.ChessLearner;
  var E = typeof require !== 'undefined' ? require('./engine.js') : root.ChessEngine;
  // Optional: pages without the detectors (admin) skip the pattern re-check.
  var C = typeof require !== 'undefined' ? require('./concepts.js') : root.ChessConcepts;

  var V = 1;

  function newId() { return 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }

  // Why each shortlist pattern was chosen, from the profile at the start.
  function whyAll(profile, list, catalogue) {
    var out = {};
    (list || []).forEach(function (k) { var w = focusWhy(profile, k, catalogue); if (w) out[k] = w; });
    return out;
  }

  // Why one pattern was chosen, from the profile at the start.
  function focusWhy(profile, focus, catalogue) {
    if (!focus || !catalogue[focus]) return null;
    var c = (profile.concepts || {})[focus] || null, d = catalogue[focus].rating;
    return {
      rating: c ? c.r : profile.strength, difficulty: d,
      chance: Math.round(L.findChance(profile, focus, d) * 100) / 100,
      seen: c ? c.seen : 0, found: c ? c.found : 0
    };
  }

  // Build a record from the game object game.js keeps (store.game).
  function fromGame(g, profileId, opts) {
    opts = opts || {};
    var plies = [], bait = [], slips = [];
    (g.plies || []).forEach(function (x, i) {
      if (x.by === 'p' && typeof x.loss === 'number') {
        var r = { i: i, loss: x.loss, best: x.best, of: x.of || 2 };
        if (x.bestUci) r.bu = x.bestUci;   // the engine's move, for review arrows
        if (x.opp) r.opp = { concept: x.opp.concept, difficulty: x.opp.difficulty, found: !!x.opp.found, gain: x.opp.gain, detail: x.opp.detail || null };
        // Principles and defence (D34): what the move showed beyond tactics.
        // Key moment (D58): the game flagged this move before it was made.
        // Hints asked for before this move (D70): 1 piece, 2 square, 3 move.
        if (x.hint) r.hint = x.hint;
        if (x.key) { r.key = { concept: x.key.concept, kind: x.key.kind || null, revealed: !!x.key.revealed, retry: !!x.key.retry }; if (x.key.arm) r.key.arm = x.key.arm; }
        if (x.prin && x.prin.length) r.prin = x.prin.map(function (o) { return { concept: o.concept, difficulty: o.difficulty, found: !!o.found, detail: o.detail }; });
        plies.push(r);
      }
      if (x.by === 'o' && x.bait) bait.push(i);
      if (x.by === 'o' && x.loss >= 200) slips.push({ i: i, loss: x.loss });
    });
    var over = g.over || null;
    return {
      v: V, id: opts.id || newId(), profile: profileId,
      started: g.id, ended: opts.ended || Date.now(), device: opts.device || null,
      start: g.start, moves: (g.moves || []).slice(), player: g.player,
      strength: g.strength, playerStrength: g.playerStrength || null,
      focus: g.focus || (g.shortlist && g.shortlist[0]) || null, focusWhy: g.focusWhy || null,
      shortlist: (g.shortlist || (g.focus ? [g.focus] : [])).slice(), why: g.why || null, met: (g.met || []).slice(),
      // The coach's plan this game was played under (D67, coach.js).
      // A Replay (D70): a short game from a past position, practice only.
      replay: g.replay ? { from: g.replay.from, i: g.replay.i, concept: g.replay.concept, pass: g.replay.pass != null ? !!g.replay.pass : null } : undefined,
      coach: g.coach ? { focus: g.coach.focus || null, support: g.coach.support || null, seen: !!g.coach.seen } : null,
      result: over ? over.result : null, reason: over ? over.reason : 'abandoned',
      score: over ? over.score : null, abandoned: !over,
      plies: plies, bait: bait, slips: slips,
      // Diagnostics (D37): turn timings, restarts, errors; small and capped.
      diag: g.diag || null
    };
  }

  // Squares each ply captured on ('d5'), or null: replayed from the moves,
  // so records made before D50 can be judged the same way as new ones.
  // out.pos[i] is the position before ply i.
  function captureSquares(rec) {
    var out = [];
    out.pos = [];
    if (!E || !rec.moves) return out;
    var pos;
    try {
      pos = E.fromFEN(rec.start || E.START_FEN);
      for (var i = 0; i < rec.moves.length; i++) {
        var m = E.fromUCI(pos, rec.moves[i]);
        if (!m) break;
        out.pos.push(pos);
        out.push(m.captured ? rec.moves[i].slice(2, 4) : null);
        pos = E.play(pos, rec.moves[i]);
      }
    } catch (e) { /* a broken record keeps what was read */ }
    return out;
  }

  // Whether a recorded chance counts (D50): the game was still open (from the
  // best score and the chance's size) and the best move was not a recapture.
  // New records already pass this at play time; old ones are judged here.
  function counts(x, caps) {
    if (!L.realChance(x.best, x.best - (x.opp.gain || 0))) return false;
    var sq = caps[x.i - 1];
    if (sq && x.bu && x.bu.slice(2, 4) === sq) return false;
    // The pattern still reads the same with today's detectors (2026-12-16).
    return !C || !caps.pos || C.stillHolds(caps.pos[x.i], x.bu, x.opp.concept, x.best);
  }

  // Fold one record into a profile, exactly as game.js used to at the end
  // of a game. An abandoned game counts only as a gentle loss for flow.
  function apply(profile, rec) {
    var p = profile;
    if (rec.external) return applyExternal(p, rec);
    // Replays (D70) are practice in a position the player knows is a test:
    // they feed the coach's stages, not the profile's ratings or flow.
    if (rec.replay) return p;
    var met = rec.met || [];
    if (rec.abandoned) {
      p = L.recordResult(p, 0.25);
    } else {
      var start = p.strength;
      rec.plies.forEach(function (x) { p = L.recordMove(p, { best: x.best, loss: x.loss, of: x.of }); });
      p = L.capGame(p, start);
      var caps = rec.plies.some(function (x) { return x.opp; }) ? captureSquares(rec) : [];
      var real = rec.plies.filter(function (x) { return x.opp && counts(x, caps); });
      // A find after a hint (D70) is not a find for the rating.
      real.forEach(function (x) { p = L.recordOpportunity(p, x.opp.concept, x.opp.difficulty, x.opp.found && !x.hint, null, rec.ended); });
      rec.plies.forEach(function (x) { (x.prin || []).forEach(function (o) { p = L.recordOpportunity(p, o.concept, o.difficulty, o.found, null, rec.ended); }); });
      p = L.recordResult(p, rec.score);
      met = met.filter(function (k) { return real.some(function (x) { return x.opp.concept === k; }); });
    }
    if (met.length) p.lastFocus = met.slice();
    else if (rec.focus && !(rec.met && rec.met.length)) p.lastFocus = rec.focus;
    return p;
  }

  // A game played elsewhere (D51): its moves and chances teach the profile
  // at a lower weight; its result and the focus stay out, because the flow
  // dial and the shortlist are about games against our opponent.
  function applyExternal(profile, rec) {
    var D = L.DEFAULTS, w = D.externalWeight;
    var moveOpts = { moveWeight: D.moveWeight * w, firstMoveWeight: D.firstMoveWeight * w };
    var oppOpts = { conceptK: D.conceptK * w, conceptKEarly: D.conceptKEarly * w };
    var p = profile, start = p.strength;
    rec.plies.forEach(function (x) { p = L.recordMove(p, { best: x.best, loss: x.loss, of: x.of }, moveOpts); });
    // The same per-game cap and chance filter as a game here (D50).
    p = L.capGame(p, start);
    var caps = rec.plies.some(function (x) { return x.opp; }) ? captureSquares(rec) : [];
    rec.plies.forEach(function (x) { if (x.opp && counts(x, caps)) p = L.recordOpportunity(p, x.opp.concept, x.opp.difficulty, x.opp.found, oppOpts, rec.ended); });
    rec.plies.forEach(function (x) { (x.prin || []).forEach(function (o) { p = L.recordOpportunity(p, o.concept, o.difficulty, o.found, oppOpts, rec.ended); }); });
    var out = {};
    Object.keys(p).forEach(function (k) { out[k] = p[k]; });
    out.imported = (profile.imported || 0) + 1;
    return out;
  }

  function byEnd(a, b) { return (a.ended - b.ended) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

  // Recompute a profile from its identity (id, name, created, base?) and
  // all of its records, in any order. Unknown record versions are skipped.
  function rebuild(identity, records) {
    var p = identity.base ? JSON.parse(JSON.stringify(identity.base)) : L.newProfile(identity.name);
    p.id = identity.id; p.name = identity.name; p.created = identity.created;
    if (identity.base) p.base = identity.base;
    records.filter(function (r) { return r.v === V && r.profile === identity.id; }).sort(byEnd)
      .forEach(function (r) { p = apply(p, r); });
    return p;
  }

  // The part of a profile that is not derived from records.
  function identityOf(profile) {
    var id = { id: profile.id, name: profile.name, created: profile.created };
    if (profile.base) id.base = profile.base;
    return id;
  }

  // Profiles from before records: freeze what they learned as `base`.
  function migrate(profile, hasRecords) {
    if (hasRecords || profile.base || !profile.games) return profile;
    var p = JSON.parse(JSON.stringify(profile));
    var base = JSON.parse(JSON.stringify(profile));
    delete base.base;
    p.base = base;
    return p;
  }

  // Union of two record lists by id (sync, M7).
  function union(a, b) {
    var seen = {}, out = [];
    a.concat(b).forEach(function (r) { if (!seen[r.id]) { seen[r.id] = 1; out.push(r); } });
    return out.sort(byEnd);
  }

  var api = { captureSquares: captureSquares, V: V, fromGame: fromGame, apply: apply, counts: counts, rebuild: rebuild, identityOf: identityOf, migrate: migrate, union: union, focusWhy: focusWhy, whyAll: whyAll };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessRecords = api;
})(typeof window !== 'undefined' ? window : this);
