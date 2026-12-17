/*
 * Guava Chess — the coach (D67). No DOM.
 *
 * Turns a player's game records into what a personal coach says: what costs
 * you the most, what you're good at, the one thing you're working on now,
 * how far along you are, and the few moments of a game worth a recap.
 * Everything is computed from records, so every device that has the same
 * games says the same thing (D28).
 *
 *   leaks(profile, records)       → [{ id, name, family, cost, chances, found,
 *                                      missed, chance, learn, score, evidence }]
 *                                    most worth working on first
 *   strengths(profile, records)   → [{ id, name, found, chances }]
 *   path(profile, records)        → { focus, support, stage, see, practise,
 *                                      prove, games, stalled, done: [...] }
 *   plan(profile, records, opts)  → { focus, support, reason } for the next game
 *   firstRead(profile, records)   → { rating, leaks: top 3, strengths: top 2 }
 *   recap(rec, opts)              → [{ i, kind, title, text, say, arrows }]
 *                                    5 to 7 moments for the game recap
 *   say(text)                     → text for a voice: colour marks dropped
 *
 * A focus moves through three stages at the player's own pace, never by
 * date (Yadnyesh, 2026-12-17):
 *   see       two positions from your own games, explained, before playing
 *   practise  find it CFG.practiseNeed times, anywhere (games, Replays, hints)
 *   prove     in games, no hints, starting CFG.proveGap games after practice:
 *             found CFG.proveNeed of the last CFG.proveWindow chances
 * Then the focus is done and the next one is chosen.
 *
 * Game records carry the plan they were played under:
 *   rec.coach = { focus, support, seen }  (seen: the See it card was opened)
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var K = req ? require('./curriculum.js') : root.ChessCurriculum;
  var L = req ? require('./learner.js') : root.ChessLearner;
  var RV = req ? require('./review.js') : root.ChessReview;

  var CFG = {
    // Games the diagnosis reads, newest first. Coaches usually ask for the
    // last 20-40 games (Aimchess reads 40); 20 keeps it about now. Guess.
    window: 20,
    // Imported games count at this weight, like the learner (D51).
    externalWeight: 0.5,
    // A move that gave away this much (cp) with no named cause counts as a
    // careless move: "not walking into tactics". Same line as review.js.
    mistake: 150,
    // Lichess's winning-chances curve (analysis.js CFG.k): the drop in
    // winning chances is the points a mistake cost, 0..1 per game.
    k: 0.00368208,
    // Learnability: a skill found about half the time is the one a coach
    // works on (chance·(1-chance), as the shortlist, D31), never below this,
    // so a skill you never find but that costs a lot still rises. Guess.
    learnFloor: 0.35,
    // A leak needs this many chances, or a cost this big, to be named. Guess.
    minChances: 2,
    // Strengths: found this share of at least this many chances. Guess.
    strongShare: 0.7, strongMin: 3,
    // Stages (Yadnyesh 2026-12-17: own pace, not weeks). practiseNeed finds
    // anywhere; then proveGap games later, proveNeed of the last proveWindow
    // chances in games without hints. The gap makes the proof a check that
    // it stuck, not that it was fresh (spacing; Cepeda et al. 2006). Guesses
    // to be tuned on real records.
    practiseNeed: 3, proveGap: 3, proveNeed: 3, proveWindow: 4,
    // Games without a stage step before the coach offers an easier step or
    // a swap. Guess.
    stallGames: 15,
    // A finished focus can come back as a focus after this many games, if
    // it is leaking again. Guess.
    restGames: 30,
    // The game recap: at most this many moments (Yadnyesh: 5-7).
    recapMax: 7, recapMin: 3,
    // Saved recap video (D73): a beat per move on the way to a moment, then
    // a hold long enough to read the caption (about 200 words a minute,
    // a reading pace for captions; guess), capped so a video stays short.
    videoStepMs: 300, videoWalkMax: 24, videoHoldMs: 1800, videoPerChar: 55, videoHoldMax: 9000,
    // Replays (D70): a missed chance comes back as a short game from that
    // position after this many more games, then the next gap after each
    // pass in a row; a miss starts again from the first gap. Counted in
    // games, not days, so the pace is the player's (Yadnyesh 2026-12-17);
    // expanding gaps after Leitner and Cepeda et al. 2006. Guesses.
    replaySpacing: [2, 5, 10],
    // Misses from this many recent games feed the queue. Guess.
    replayWindow: 30,
    // Player moves in a Replay: the idea, then a few moves to play it out.
    replayMoves: 4
  };

  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in (b || {})) o[k] = b[k]; return o; }
  function name(id) { var c = K.byId[id]; return c ? c.name : id; }
  function winPct(cp, cfg) {
    if (cp == null) return 50;
    if (cp > 99000) return 100;
    if (cp < -99000) return 0;
    return 50 + 50 * (2 / (1 + Math.exp(-cfg.k * cp)) - 1);
  }
  // Points of a game (0..1) a move gave away, from the best eval and the loss.
  function cost(best, loss, cfg) {
    if (!(loss > 0)) return 0;
    return Math.max(0, winPct(best, cfg) - winPct(best - loss, cfg)) / 100;
  }

  function isGame(r) { return r && !r.abandoned && !r.replay; }
  function mine(profile, records) {
    return (records || []).filter(function (r) { return r && r.profile === profile.id; })
      .sort(function (a, b) { return (a.ended || 0) - (b.ended || 0); });
  }

  // Every chance a record holds, in move order: { i, concept, found, cost, hint, key }.
  function chances(rec, cfg) {
    var out = [];
    (rec.plies || []).forEach(function (x) {
      var named = false;
      if (x.opp) {
        out.push({ i: x.i, concept: x.opp.concept, found: !!x.opp.found, hint: !!x.hint,
          cost: x.opp.found ? 0 : cost(x.best, x.opp.gain || 0, cfg), detail: x.opp.detail || null });
      }
      (x.prin || []).forEach(function (o) {
        if (!o.found) named = true;
        out.push({ i: x.i, concept: o.concept, found: !!o.found, hint: !!x.hint,
          cost: o.found ? 0 : cost(x.best, x.loss || 0, cfg), detail: o.detail || null });
      });
      // A costly move nothing explains is a careless one.
      if (!named && !x.opp && x.loss >= cfg.mistake && !(Math.abs(x.best) > L.DEFAULTS.decidedEval)) {
        out.push({ i: x.i, concept: 'blunder-check', found: false, hint: !!x.hint, cost: cost(x.best, x.loss, cfg), detail: null, careless: true });
      }
    });
    return out;
  }

  function tally(profile, records, cfg) {
    var games = mine(profile, records).filter(isGame).slice(-cfg.window);
    var by = {}, weight = 0;
    games.forEach(function (rec) {
      var w = rec.external ? cfg.externalWeight : 1;
      weight += w;
      chances(rec, cfg).forEach(function (c) {
        if (!K.byId[c.concept]) return;
        var t = by[c.concept] || (by[c.concept] = { id: c.concept, chances: 0, found: 0, missed: 0, lost: 0, evidence: [] });
        t.chances += w;
        if (c.found) t.found += w;
        else { t.missed += w; t.lost += c.cost * w; t.evidence.push({ rec: rec.id, i: c.i, cost: c.cost, detail: c.detail }); }
      });
    });
    return { by: by, weight: weight, games: games.length };
  }

  function leaks(profile, records, opts) {
    var cfg = merge(CFG, opts), t = tally(profile, records, cfg), out = [];
    Object.keys(t.by).forEach(function (id) {
      var x = t.by[id], item = K.byId[id];
      if (!x.missed) return;
      var per = t.weight ? x.lost / t.weight : 0;
      if (x.chances < cfg.minChances && per < 0.05) return;
      var ch = L.findChance(profile, id, item.rating);
      var learn = Math.max(cfg.learnFloor, 4 * ch * (1 - ch));
      x.evidence.sort(function (a, b) { return b.cost - a.cost; });
      out.push({ id: id, name: item.name, family: item.family, cost: Math.round(per * 100) / 100,
        chances: x.chances, found: x.found, missed: x.missed, chance: Math.round(ch * 100) / 100,
        learn: Math.round(learn * 100) / 100, score: per * learn, evidence: x.evidence.slice(0, 3) });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  function strengths(profile, records, opts) {
    var cfg = merge(CFG, opts), t = tally(profile, records, cfg), out = [];
    Object.keys(t.by).forEach(function (id) {
      var x = t.by[id];
      if (x.chances >= cfg.strongMin && x.found / x.chances >= cfg.strongShare) out.push({ id: id, name: name(id), found: x.found, chances: x.chances });
    });
    out.sort(function (a, b) { return (b.found / b.chances - a.found / a.chances) || (b.chances - a.chances); });
    return out;
  }

  // Where a focus stands, from the records played since it began.
  function stage(focus, recs, cfg) {
    var s = { see: false, practise: { found: 0, need: cfg.practiseNeed }, prove: { found: 0, chances: 0, need: cfg.proveNeed, window: cfg.proveWindow, gapLeft: cfg.proveGap },
      stage: 'see', games: 0, sinceStep: 0 };
    var practisedAt = -1, provedAt = -1, last = [], g = 0;
    recs.forEach(function (rec) {
      if (rec.coach && rec.coach.seen) s.see = true;
      var game = isGame(rec) && !rec.external;
      if (game) { g++; s.sinceStep++; }
      var stepped = false;
      chances(rec, cfg).forEach(function (c) {
        if (c.concept !== focus) return;
        if (practisedAt < 0) {
          if (c.found) { s.practise.found++; stepped = true; }
          if (s.practise.found >= cfg.practiseNeed) practisedAt = g;
          return;
        }
        if (!game || c.hint || g - practisedAt < cfg.proveGap) return;
        if (provedAt >= 0) return;
        last.push(c.found); if (last.length > cfg.proveWindow) last.shift();
        if (c.found) stepped = true;
        // Proven once is proven: later misses belong to the next diagnosis.
        if (last.filter(Boolean).length >= cfg.proveNeed) provedAt = g;
      });
      if (stepped) s.sinceStep = 0;
    });
    s.games = g;
    if (practisedAt >= 0) s.prove.gapLeft = Math.max(0, cfg.proveGap - (g - practisedAt));
    s.prove.chances = last.length;
    s.prove.found = last.filter(Boolean).length;
    if (!s.see && !s.practise.found && practisedAt < 0) s.stage = 'see';
    else if (practisedAt < 0) s.stage = 'practise';
    else if (provedAt >= 0) s.stage = 'done';
    else s.stage = 'prove';
    // Seeing counts once anything else has happened: a found chance shows it.
    if (s.stage !== 'see') s.see = true;
    s.stalled = s.stage !== 'done' && s.sinceStep >= cfg.stallGames;
    return s;
  }

  // The coaching path: which focus is current, how far along, and which
  // are finished. Walks the records in order; a focus starts at the first
  // record carrying it and runs until done or until a record names another.
  function path(profile, records, opts) {
    var cfg = merge(CFG, opts), recs = mine(profile, records);
    var done = [], cur = null, since = [], support = null, n = 0;
    function close() {
      if (!cur) return;
      var s = stage(cur, since, cfg);
      if (s.stage === 'done') done.push({ id: cur, name: name(cur), games: s.games, at: n });
    }
    recs.forEach(function (rec) {
      var f = rec.coach && rec.coach.focus;
      // A focus closed here was finished by the games before this one.
      if (f && f !== cur) { close(); cur = f; since = []; }
      if (isGame(rec) && !rec.external) n++;
      if (rec.coach && rec.coach.support) support = rec.coach.support;
      if (cur) since.push(rec);
    });
    var out = { focus: null, support: support, stage: null, done: done, games: n };
    if (cur) {
      var s = stage(cur, since, cfg);
      if (s.stage === 'done') { if (!done.some(function (d) { return d.id === cur && d.at === n; })) done.push({ id: cur, name: name(cur), games: s.games, at: n }); }
      else { out.focus = cur; out.name = name(cur); Object.keys(s).forEach(function (k) { out[k] = s[k]; }); }
    }
    return out;
  }

  // The focus for the next game: keep the current one; otherwise the top
  // leak not finished recently; with no evidence yet, the most ready
  // pattern the opponent can create (the shortlist's head).
  function plan(profile, records, opts) {
    var cfg = merge(CFG, opts), p = path(profile, records, cfg);
    var skip = (opts && opts.skip) || [];
    if (p.focus && skip.indexOf(p.focus) < 0) return { focus: p.focus, support: p.support, reason: 'current' };
    var rested = {};
    p.done.forEach(function (d) { if (p.games - d.at < cfg.restGames) rested[d.id] = true; });
    var list = leaks(profile, records, cfg).filter(function (l) { return !rested[l.id] && skip.indexOf(l.id) < 0; });
    if (list.length) return { focus: list[0].id, support: list[1] ? list[1].id : null, reason: 'leak', leak: list[0] };
    var live = K.live();
    var pick = Object.keys(live).filter(function (k) { return !rested[k] && skip.indexOf(k) < 0; })
      .map(function (k) { var c = L.findChance(profile, k, live[k].rating); return { k: k, w: c * (1 - c) }; })
      .sort(function (a, b) { return b.w - a.w; });
    return { focus: pick.length ? pick[0].k : 'hanging', support: pick[1] ? pick[1].k : null, reason: 'start' };
  }

  // What the coach says after the first game or an import.
  function firstRead(profile, records, opts) {
    var games = mine(profile, records).filter(isGame);
    return { games: games.length, imported: games.filter(function (r) { return r.external; }).length,
      rating: Math.round((profile.strength || 0) / 10) * 10,
      leaks: leaks(profile, records, opts).slice(0, 3), strengths: strengths(profile, records, opts).slice(0, 2) };
  }

  // ---------- game recap ----------

  // Spoken text: drop the colour marks the captions use for arrows.
  function say(text) {
    return String(text || '').replace(/\s*\((green|orange|red)\)/g, '').replace(/✦\s*/g, '').replace(/\s+/g, ' ').trim();
  }

  // Rank a review moment for the recap: the game's key moments and focus
  // first, then the costliest, then what you did well.
  function weight(m, rec, focus) {
    var w = 0;
    if (m.key) w += 50;
    if (m.concept && m.concept === focus) w += 40;
    if (m.kind === 'chance') w += m.good ? 25 : 30;
    if (m.kind === 'mistake') w += 28;
    if (m.kind === 'slip') w += m.good ? 18 : 22;
    if (m.kind === 'principle') w += 8;
    var x = (rec.plies || []).filter(function (p) { return p.i === m.i; })[0];
    if (x) w += Math.min(20, (x.loss || (x.opp && x.opp.gain) || 0) / 40);
    return w;
  }

  function recap(rec, opts) {
    opts = opts || {};
    var cfg = merge(CFG, opts.cfg);
    var all = RV.moments(rec, opts.analyse || null);
    var focus = opts.focus || (rec.coach && rec.coach.focus) || (rec.shortlist && rec.shortlist[0]) || null;
    // One moment per move; strongest first, then back into move order.
    var picked = all.map(function (m) { return { m: m, w: weight(m, rec, focus) }; })
      .sort(function (a, b) { return b.w - a.w; }).slice(0, cfg.recapMax)
      .map(function (x) { return x.m; }).sort(function (a, b) { return a.i - b.i; });
    return picked.map(function (m) {
      return { i: m.i, kind: m.kind, good: m.good, concept: m.concept || null, title: m.title.replace(/^✦\s*/, ''),
        text: m.text, say: say('Move ' + m.move.replace(/…$/, '') + '. ' + m.title.replace(/^✦\s*Key moment:\s*/i, '') + '. ' + m.text), arrows: m.arrows };
    });
  }

  // ---------- Replays (D70) ----------

  // Games played before time t (games here and imported, not replays).
  function gamesBefore(recs, t) { return recs.filter(function (r) { return isGame(r) && (r.ended || 0) < t; }).length; }

  // Did a Replay pass: the idea found on the first move without a hint,
  // or, when the deeper check found no clear chance after all, a first
  // move that kept the position (lost under 60 cp).
  function replayPass(rec) {
    var first = (rec.plies || [])[0];
    if (!first) return false;
    if (first.hint) return false;
    if (first.opp) return !!first.opp.found;
    return typeof first.loss === 'number' && first.loss < 60;
  }

  // The Replay queue: missed chances of the patterns the coach cares about
  // now (focus, support, top leaks), each with when it is due.
  //   → [{ rec, i, concept, name, passes, due, dueIn, last }] due first
  function replays(profile, records, opts) {
    var cfg = merge(CFG, opts), recs = mine(profile, records), now = recs.filter(isGame).length;
    var pt = path(profile, records, cfg), want = {};
    [pt.focus, pt.support].concat(leaks(profile, records, cfg).slice(0, 3).map(function (l) { return l.id; }))
      .forEach(function (k) { if (k) want[k] = true; });
    if (opts && opts.focus) want[opts.focus] = true;
    var tries = {};
    recs.forEach(function (r) {
      if (!r.replay) return;
      var k = r.replay.from + ':' + r.replay.i;
      (tries[k] = tries[k] || []).push({ pass: r.replay.pass != null ? !!r.replay.pass : replayPass(r), at: gamesBefore(recs, r.ended) });
    });
    var out = [], games = recs.filter(isGame).slice(-cfg.replayWindow);
    games.forEach(function (r) {
      var at = gamesBefore(recs, r.ended) + 1;
      (r.plies || []).forEach(function (x) {
        if (!x.bu) return;
        // A missed tactic, or a principle or ending the move broke (D71:
        // a won position thrown away comes back to be won again).
        var concept = x.opp && !x.opp.found && want[x.opp.concept] ? x.opp.concept : null;
        if (!concept) (x.prin || []).forEach(function (o) { if (!concept && !o.found && want[o.concept]) concept = o.concept; });
        if (!concept) return;
        var t = tries[r.id + ':' + x.i] || [], level = 0, last = at;
        t.forEach(function (a) { level = a.pass ? level + 1 : 0; last = a.at; });
        if (level >= cfg.replaySpacing.length) return;   // learned: retired
        var gap = cfg.replaySpacing[level], dueIn = Math.max(0, last + gap - now);
        out.push({ rec: r.id, i: x.i, concept: concept, name: name(concept), passes: level, tries: t.length,
          due: dueIn === 0, dueIn: dueIn, last: last, focus: concept === pt.focus });
      });
    });
    out.sort(function (a, b) { return (b.due - a.due) || (b.focus - a.focus) || (a.dueIn - b.dueIn) || (a.last - b.last); });
    return out;
  }

  // Stars (D70): one for each chance found without a hint, in games or
  // Replays, and two more for a Replay passed. Counted from records.
  function stars(profile, records) {
    var n = 0;
    mine(profile, records).forEach(function (r) {
      if (r.abandoned) return;
      (r.plies || []).forEach(function (x) { if (x.opp && x.opp.found && !x.hint) n++; });
      if (r.replay && (r.replay.pass != null ? r.replay.pass : replayPass(r))) n += 2;
    });
    return n;
  }

  // The saved recap video's timeline (D73), from the recap's lines
  // ({ at, say, moment }): walk the board to each line, a beat per move
  // (a long gap jumps), then hold while the caption is read.
  //   → [{ at, ms, line (index) or -1 while walking }]
  function videoPlan(lines, opts) {
    var cfg = merge(CFG, opts), out = [], at = 0;
    (lines || []).forEach(function (l, k) {
      var to = Math.max(0, l.at || 0);
      if (to > at && to - at <= cfg.videoWalkMax) for (var i = at + 1; i < to; i++) out.push({ at: i, ms: cfg.videoStepMs, line: -1 });
      var n = String(l.say || l.text || '').length;
      out.push({ at: to, ms: Math.min(cfg.videoHoldMax, cfg.videoHoldMs + n * cfg.videoPerChar), line: k });
      at = to;
    });
    return out;
  }

  // ---------- skill map, milestones, focus recap (D72) ----------

  // Every skill the game tracks, by family, with where the player is:
  // finished (a focus proven), focus, strong, working (a leak), met, new.
  //   → [{ family, label, skills: [{ id, name, state, chance, found, chances }] }]
  var FAMILY = { tactic: 'Tactics', mate: 'Mates and attack', defence: 'Defence', opening: 'Opening', strategy: 'Middlegame', endgame: 'Endgames', skill: 'Skills' };
  function skillMap(profile, records, opts) {
    var cfg = merge(CFG, opts), t = tally(profile, records, cfg), pt = path(profile, records, cfg);
    var strong = {}, leak = {}, done = {};
    strengths(profile, records, cfg).forEach(function (s) { strong[s.id] = true; });
    leaks(profile, records, cfg).forEach(function (l) { leak[l.id] = true; });
    pt.done.forEach(function (d) { done[d.id] = true; });
    var by = {};
    K.tracked().forEach(function (c) {
      var x = t.by[c.id] || { chances: 0, found: 0 };
      var state = done[c.id] ? 'finished' : c.id === pt.focus ? 'focus' : strong[c.id] ? 'strong' : leak[c.id] ? 'working' : x.chances ? 'met' : 'new';
      (by[c.family] = by[c.family] || []).push({ id: c.id, name: c.name, state: state, chance: Math.round(L.findChance(profile, c.id, c.rating) * 100) / 100,
        found: Math.round(x.found), chances: Math.round(x.chances) });
    });
    return K.FAMILIES.filter(function (f) { return by[f]; }).map(function (f) { return { family: f, label: FAMILY[f] || f, skills: by[f] }; });
  }

  // Milestones: earned once, from records, never lost and never on a date.
  //   → [{ id, name, earned, at (record id or null), next (how far to go) }]
  var MILESTONES = [
    ['game-1', 'First game read', 'games', 1], ['games-10', '10 games', 'games', 10], ['games-50', '50 games', 'games', 50], ['games-100', '100 games', 'games', 100],
    ['find-1', 'First find on your own', 'finds', 1], ['stars-10', '10 stars', 'stars', 10], ['stars-50', '50 stars', 'stars', 50], ['stars-100', '100 stars', 'stars', 100],
    ['replay-1', 'First replay passed', 'replays', 1], ['replay-learned', 'A replay learned for good', 'retired', 1],
    ['focus-1', 'First focus finished', 'focus', 1], ['focus-3', '3 focuses finished', 'focus', 3], ['focus-10', '10 focuses finished', 'focus', 10],
    ['strong-5', 'Strong in 5 skills', 'strong', 5]
  ];
  function milestones(profile, records, opts) {
    var cfg = merge(CFG, opts), recs = mine(profile, records), n = { games: 0, finds: 0, stars: 0, replays: 0, retired: 0 }, at = {}, run = {};
    var out = MILESTONES.map(function (m) { return { id: m[0], name: m[1], kind: m[2], need: m[3], earned: false, at: null }; });
    function mark(rec) { out.forEach(function (m) { if (!m.earned && n[m.kind] != null && n[m.kind] >= m.need) { m.earned = true; m.at = rec.id; } }); }
    recs.forEach(function (r) {
      if (r.abandoned) return;
      if (isGame(r)) n.games++;
      (r.plies || []).forEach(function (x) { if (x.opp && x.opp.found && !x.hint) { n.finds++; n.stars++; } });
      if (r.replay) {
        var pass = r.replay.pass != null ? !!r.replay.pass : replayPass(r), k = r.replay.from + ':' + r.replay.i;
        if (pass) { n.replays++; n.stars += 2; run[k] = (run[k] || 0) + 1; if (run[k] === cfg.replaySpacing.length) n.retired++; } else run[k] = 0;
      }
      mark(r);
    });
    var pt = path(profile, records, cfg), strong = strengths(profile, records, cfg).length;
    n.focus = pt.done.length; n.strong = strong;
    var lastId = recs.length ? recs[recs.length - 1].id : null;
    out.forEach(function (m) {
      if (!m.earned && n[m.kind] >= m.need) { m.earned = true; m.at = lastId; }
      m.have = n[m.kind] || 0;
    });
    return out;
  }

  // A finished focus, told back: how it went before, the finds on the way,
  // and the proof. → { id, name, games, before: {found, chances}, during: {found, chances}, finds: [{rec, i, detail}] } or null
  function focusRecap(profile, records, id, opts) {
    var cfg = merge(CFG, opts), recs = mine(profile, records), start = -1, end = recs.length, cur = null;
    recs.forEach(function (r, k) {
      var f = r.coach && r.coach.focus;
      if (f && f !== cur) { if (f === id) { start = k; end = recs.length; } else if (cur === id) end = k; cur = f; }
    });
    if (start < 0) return null;
    var before = { found: 0, chances: 0 }, during = { found: 0, chances: 0 }, finds = [], games = 0;
    recs.slice(0, start).filter(isGame).slice(-cfg.window).forEach(function (r) {
      chances(r, cfg).forEach(function (c) { if (c.concept === id) { before.chances++; if (c.found) before.found++; } });
    });
    recs.slice(start, end).forEach(function (r) {
      if (isGame(r) && !r.external) games++;
      chances(r, cfg).forEach(function (c) {
        if (c.concept !== id) return;
        if (isGame(r)) { during.chances++; if (c.found) during.found++; }
        if (c.found && !c.hint) finds.push({ rec: r.id, i: c.i, detail: c.detail, replay: !!r.replay });
      });
    });
    return { id: id, name: name(id), games: games, before: before, during: during, finds: finds.slice(-3) };
  }

  // ---------- product numbers (D75) ----------

  // Does the coach work for real players? Counted over every synced player
  // for the owner's admin page: who comes back, who gets a focus and
  // finishes it, Replays and hints, and the find rate of a finished focus
  // before, during and after (the real-player check). No DOM, no network.
  //   players: [{ identity: { id }, records }]
  function product(players, opts) {
    var cfg = merge(CFG, opts);
    var out = { players: 0, funnel: { 1: 0, 2: 0, 5: 0, 10: 0, 25: 0 }, focus: { players: 0, finished: 0, playersFinished: 0, games: [] },
      replays: { tries: 0, passed: 0, players: 0 }, hints: { asked: 0, games: 0 },
      finds: { before: { found: 0, chances: 0 }, during: { found: 0, chances: 0 }, after: { found: 0, chances: 0 } } };
    (players || []).forEach(function (pl) {
      var prof = pl.identity || {}, recs = mine(prof, pl.records), here = recs.filter(function (r) { return isGame(r) && !r.external; });
      if (!here.length) return;
      out.players++;
      Object.keys(out.funnel).forEach(function (k) { if (here.length >= +k) out.funnel[k]++; });
      if (here.some(function (r) { return r.coach && r.coach.focus; })) out.focus.players++;
      var pt = path(prof, pl.records, cfg);
      if (pt.done.length) out.focus.playersFinished++;
      out.focus.finished += pt.done.length;
      pt.done.forEach(function (d) { out.focus.games.push(d.games); });
      var rp = recs.filter(function (r) { return r.replay && !r.abandoned; });
      if (rp.length) out.replays.players++;
      rp.forEach(function (r) { out.replays.tries++; if (r.replay.pass != null ? r.replay.pass : replayPass(r)) out.replays.passed++; });
      here.forEach(function (r) { out.hints.games++; (r.plies || []).forEach(function (x) { if (x.hint) out.hints.asked++; }); });
      // A finished focus's pattern: found before it began, while on it, after it.
      pt.done.forEach(function (d) {
        var fr = focusRecap(prof, pl.records, d.id, cfg);
        if (!fr) return;
        ['before', 'during'].forEach(function (k) { out.finds[k].found += fr[k].found; out.finds[k].chances += fr[k].chances; });
        var n = 0;
        recs.forEach(function (r) {
          if (!isGame(r) || r.external) return;
          n++;
          if (n <= d.at) return;
          chances(r, cfg).forEach(function (c) { if (c.concept === d.id && !c.hint) { out.finds.after.chances++; if (c.found) out.finds.after.found++; } });
        });
      });
    });
    var g = out.focus.games.slice().sort(function (a, b) { return a - b; });
    out.focus.medianGames = g.length ? g[Math.floor(g.length / 2)] : null;
    delete out.focus.games;
    out.hints.perGame = out.hints.games ? Math.round(100 * out.hints.asked / out.hints.games) / 100 : 0;
    return out;
  }
  function share(x) { return x.chances ? Math.round(100 * x.found / x.chances) + '% (' + x.found + ' of ' + x.chances + ')' : 'none yet'; }
  // The numbers in plain lines, for the admin page.
  function productLines(p) {
    var f = p.funnel;
    return [
      'Players who finished a game here: ' + p.players + '. Played 2+: ' + f[2] + ', 5+: ' + f[5] + ', 10+: ' + f[10] + ', 25+: ' + f[25] + '.',
      'Coach: ' + p.focus.players + ' played with a focus; ' + p.focus.playersFinished + ' finished one (' + p.focus.finished + ' focuses' + (p.focus.medianGames != null ? ', median ' + p.focus.medianGames + ' games each' : '') + ').',
      'Replays: ' + p.replays.tries + ' tried by ' + p.replays.players + ' players, ' + (p.replays.tries ? Math.round(100 * p.replays.passed / p.replays.tries) : 0) + '% passed. Hints: ' + p.hints.perGame + ' a game.',
      'Finished focuses, found: before ' + share(p.finds.before) + ', while on it ' + share(p.finds.during) + ', after, unhinted ' + share(p.finds.after) + '.'
    ];
  }

  var api = { product: product, productLines: productLines, videoPlan: videoPlan, skillMap: skillMap, milestones: milestones, focusRecap: focusRecap, replays: replays, replayPass: replayPass, stars: stars, leaks: leaks, strengths: strengths, path: path, plan: plan, firstRead: firstRead, recap: recap, say: say, chances: function (rec, o) { return chances(rec, merge(CFG, o)); }, CFG: CFG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessCoach = api;
})(typeof self !== 'undefined' ? self : this);
