/*
 * Guava Chess — the report card (M8, PLAN §6.3, D30, D36).
 *
 * Everything here is computed from a player's game records (records.js)
 * and their profile, the same way on every device. No DOM: game.js draws
 * it. Nothing in it is a lesson; it answers "how am I doing, and why is
 * the game giving me what it gives me?"
 *
 *   build(profile, records, opts) → {
 *     games, moves,
 *     rating: { value, low, high, method, acpl, moves } | null,
 *     phases: [{ id, name, score 0-10, plays, moves, acpl }],
 *     skills: [{ id, name, family, seen, found, recentSeen, recentFound,
 *                rating, difficulty, status, note }],
 *     working: [{ id, name, sentence }],   what the brain is aiming at
 *     imported,                          games among them from other sites (D51)
 *     evidence: [{ id, when, result, moves, device, external, moments: [...] }]
 *   }
 *   history(profile, records, opts) → [{ n, id, when, value, low, high }]
 *     the level after each game, for the graph (D55)
 *   games(profile, records, filter) → [{ id, when, score, outcome, how,
 *     opponent, color, moves, site, found, missed, record }] newest first,
 *     every game the player can open again (D64); filter 'here' | 'imported'
 *
 * Methods (cited, as D30 asks):
 * - Rating from accuracy: average centipawn loss of the player's moves
 *   against our engine, mapped to a rating with the curve the learner uses
 *   (strength = A·e^(−acpl/B), calibrated by simulation; the idea of
 *   rating from move accuracy is Regan & Haworth, "Intrinsic chess
 *   ratings", AAAI 2011). The range is ±1.5 standard errors of the mean
 *   loss per game. A second, independent method (Maia-2 move matching,
 *   McIlroy-Young et al. 2020) is planned (D36).
 * - Phase scores compare the player's accuracy in a phase with their
 *   own overall accuracy: 5 means "as good as the rest of your game",
 *   higher is a strength, lower is where points go. Each phase also gets
 *   "plays like about N" from the same curve.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var L = req ? require('./learner.js') : root.ChessLearner;
  var K = req ? require('./curriculum.js') : root.ChessCurriculum;

  var CFG = {
    window: 30,          // recent games the card looks at
    trendGames: 10,      // "recently" for skills
    minPhaseMoves: 12,   // fewer moves in a phase: not enough to score
    minRatingMoves: 30,
    calibGames: 5,       // imported games from one site and speed before we translate (D74; guess)
    endgameMaterial: 13  // pieces other than kings and pawns, both sides, in pawns
  };
  var VAL = [0, 0, 3, 3, 5, 9, 0];
  var PHASES = [
    { id: 'opening', name: 'Opening' },
    { id: 'middlegame', name: 'Middlegame' },
    { id: 'endgame', name: 'Endgame' }
  ];

  function phaseOf(pos) {
    if (pos.fullmove <= 10) return 'opening';
    var m = 0;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } m += VAL[pos.board[sq] & 7]; }
    return m <= CFG.endgameMaterial ? 'endgame' : 'middlegame';
  }

  // Positions before each ply of a record.
  function positions(rec) {
    var out = [], pos;
    try { pos = E.fromFEN(rec.start && rec.start.indexOf('/') > 0 ? rec.start : E.START_FEN); } catch (e) { return out; }
    for (var i = 0; i < (rec.moves || []).length; i++) {
      out.push(pos);
      try { pos = E.play(pos, rec.moves[i]); } catch (e) { break; }
    }
    return out;
  }

  function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
  function sd(a) { var m = mean(a); return Math.sqrt(mean(a.map(function (x) { return (x - m) * (x - m); }))); }
  function cap(loss) { return Math.min(loss, L.DEFAULTS.lossCap); }
  function counted(x) { return typeof x.loss === 'number' && x.of > 1 && !(Math.abs(x.best) > L.DEFAULTS.decidedEval); }
  function rate(acpl) { return Math.round(L.strengthFor(Math.max(acpl, 1)) / 10) * 10; }
  function moveNo(i) { return Math.floor(i / 2) + 1; }

  function build(profile, records, opts) {
    opts = opts || {};
    var cfg = {}; Object.keys(CFG).forEach(function (k) { cfg[k] = opts[k] != null ? opts[k] : CFG[k]; });
    // Replays (D70) are practice, not games.
    var mine = (records || []).filter(function (r) { return r.profile === profile.id && !r.abandoned && !r.replay; })
      .sort(function (a, b) { return a.ended - b.ended; });
    var recent = mine.slice(-cfg.window);
    var all = [], perGame = [], byPhase = { opening: [], middlegame: [], endgame: [] };

    var evidence = recent.map(function (rec) {
      var P = positions(rec), losses = [], moments = [];
      (rec.plies || []).forEach(function (x) {
        var pos = P[x.i];
        if (counted(x)) {
          losses.push(cap(x.loss)); all.push(cap(x.loss));
          if (pos) byPhase[phaseOf(pos)].push(cap(x.loss));
        }
        if (x.opp) moments.push({ i: x.i, move: moveNo(x.i), kind: x.opp.found ? 'found' : 'missed', concept: x.opp.concept, text: (x.opp.found ? 'found ' : 'missed ') + name(x.opp.concept) });
        (x.prin || []).forEach(function (o) {
          if (!o.found) moments.push({ i: x.i, move: moveNo(x.i), kind: 'principle', concept: o.concept, text: o.detail || ('missed ' + name(o.concept)) });
        });
      });
      if (losses.length >= 5) perGame.push(mean(losses));
      return {
        id: rec.id, when: rec.ended, result: rec.result, score: rec.score, reason: rec.reason, device: rec.device,
        external: rec.external || null,   // imported from another site (D51)
        moves: Math.ceil((rec.moves || []).length / 2), acpl: losses.length ? Math.round(mean(losses)) : null,
        bait: (rec.bait || []).map(moveNo), moments: moments, record: rec,
        // Where a replay starts: the first tactic chance, else the first moment.
        key: (moments.filter(function (m) { return m.kind !== 'principle'; })[0] || moments[0] || { i: 0 }).i
      };
    }).reverse();

    var rating = ratingOf(all, perGame, recent.length, cfg);

    var overall = mean(all);
    var phases = PHASES.map(function (ph) {
      var a = byPhase[ph.id];
      if (a.length < cfg.minPhaseMoves || !overall) return { id: ph.id, name: ph.name, score: null, moves: a.length };
      var m = mean(a);
      // ratio 1 → 5; half the loss → 7.5; double → 0 (clamped).
      var score = Math.max(0, Math.min(10, Math.round(10 - 5 * (m / overall))));
      return { id: ph.id, name: ph.name, score: score, moves: a.length, acpl: Math.round(m), plays: rate(m) };
    });

    var skills = skillsOf(profile, recent, cfg);
    return {
      games: mine.length, imported: mine.filter(function (r) { return r.external; }).length,
      moves: all.length, rating: rating, phases: phases, skills: skills,
      // What the brain chose: games played here only (imports have no shortlist).
      working: working(profile, mine.filter(function (r) { return !r.external; }).pop() || null), evidence: evidence
    };
  }

  // The level estimate from a window of counted move losses: the mean loss
  // mapped through the learner's curve, ±1.5 standard errors of the
  // per-game means (D36). Null below minRatingMoves.
  function ratingOf(all, perGame, games, cfg) {
    if (all.length < cfg.minRatingMoves) return null;
    var acpl = mean(all);
    var se = perGame.length >= 3 ? sd(perGame) / Math.sqrt(perGame.length) : acpl * 0.25;
    return {
      value: rate(acpl), low: rate(acpl + 1.5 * se), high: rate(Math.max(1, acpl - 1.5 * se)),
      acpl: Math.round(acpl), moves: all.length, games: games,
      method: 'accuracy'
    };
  }

  // Level over time (D55): after each finished game, the estimate the card
  // would have shown then, from the same window of recent games. Derived
  // from the records, so a player's whole past is graphed, not only games
  // played after this shipped. Cheap: it reads plies, not positions.
  //   history(profile, records, opts) → [{ n, id, when, value, low, high, external }]
  //   n is the game's number among the player's finished games (1 = first).
  function history(profile, records, opts) {
    opts = opts || {};
    var cfg = {}; Object.keys(CFG).forEach(function (k) { cfg[k] = opts[k] != null ? opts[k] : CFG[k]; });
    // Replays (D70) are practice, not games.
    var mine = (records || []).filter(function (r) { return r.profile === profile.id && !r.abandoned && !r.replay; })
      .sort(function (a, b) { return a.ended - b.ended; });
    var games = mine.map(function (rec) {
      var l = [];
      (rec.plies || []).forEach(function (x) { if (counted(x)) l.push(cap(x.loss)); });
      return l;
    });
    var out = [];
    mine.forEach(function (rec, k) {
      var from = Math.max(0, k - cfg.window + 1), all = [], perGame = [];
      for (var j = from; j <= k; j++) {
        Array.prototype.push.apply(all, games[j]);
        if (games[j].length >= 5) perGame.push(mean(games[j]));
      }
      var r = ratingOf(all, perGame, k - from + 1, cfg);
      if (r) out.push({ n: k + 1, id: rec.id, when: rec.ended, value: r.value, low: r.low, high: r.high, external: !!rec.external });
    });
    return out;
  }

  // The level graph as SVG markup (D55): no DOM, so it is tested in Node and
  // game.js and the admin page only insert it. Colours come from the site's
  // CSS custom properties through classes (site.css .elo-*), so a theme
  // change restyles it with no redraw. One series: no legend; the range is a
  // band, the line is the estimate, the latest value is labelled.
  //   chart(points, { w, h }) → '<svg …>' or '' with fewer than 2 points
  //   points: [{ n, value, low, high }] as history() returns
  function chart(points, o) {
    o = o || {};
    if (!points || points.length < 2) return '';
    var W = o.w || 320, H = o.h || 150, padL = 36, padR = 12, padT = 12, padB = 24;
    var lo = Infinity, hi = -Infinity;
    points.forEach(function (p) { lo = Math.min(lo, p.low, p.value); hi = Math.max(hi, p.high, p.value); });
    var step = niceStep((hi - lo) / 4 || 100);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    if (hi === lo) hi = lo + step;
    var n0 = points[0].n, n1 = points[points.length - 1].n;
    function x(n) { return +(padL + (W - padL - padR) * (n1 === n0 ? 0.5 : (n - n0) / (n1 - n0))).toFixed(1); }
    function y(v) { return +(padT + (H - padT - padB) * (1 - (v - lo) / (hi - lo))).toFixed(1); }
    var out = ['<svg class="elo-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Level after each game, from game ' + n0 + ' to ' + n1 +
      ': ' + points[0].value + ' to ' + points[points.length - 1].value + '" data-n0="' + n0 + '" data-n1="' + n1 + '" data-padl="' + padL + '" data-padr="' + padR + '" data-w="' + W + '">'];
    for (var v = lo; v <= hi + 1e-9; v += step) {
      out.push('<line class="elo-grid" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>');
      out.push('<text class="elo-tick" x="' + (padL - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>');
    }
    var band = points.map(function (p) { return x(p.n) + ',' + y(p.high); })
      .concat(points.slice().reverse().map(function (p) { return x(p.n) + ',' + y(p.low); }));
    out.push('<polygon class="elo-band" points="' + band.join(' ') + '"/>');
    out.push('<polyline class="elo-line" points="' + points.map(function (p) { return x(p.n) + ',' + y(p.value); }).join(' ') + '"/>');
    var last = points[points.length - 1];
    out.push('<circle class="elo-dot" cx="' + x(last.n) + '" cy="' + y(last.value) + '" r="4"/>');
    out.push('<text class="elo-tick" x="' + padL + '" y="' + (H - 6) + '">game ' + n0 + '</text>');
    out.push('<text class="elo-tick" x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end">game ' + n1 + '</text>');
    out.push('<line class="elo-cross" x1="0" x2="0" y1="' + padT + '" y2="' + (H - padB) + '" visibility="hidden"/>');
    out.push('</svg>');
    return out.join('');
  }
  function niceStep(raw) {
    var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }

  function name(id) { var c = K.byId[id]; return c ? c.name : id; }

  function skillsOf(profile, recent, cfg) {
    var tally = {};
    recent.forEach(function (rec, gi) {
      var late = gi >= recent.length - cfg.trendGames;
      function add(id, found) {
        var t = tally[id] = tally[id] || { seen: 0, found: 0, rs: 0, rf: 0 };
        t.seen++; if (found) t.found++;
        if (late) { t.rs++; if (found) t.rf++; }
      }
      (rec.plies || []).forEach(function (x) {
        if (x.opp) add(x.opp.concept, x.opp.found);
        (x.prin || []).forEach(function (o) { add(o.concept, o.found); });
      });
    });
    var out = [];
    K.tracked().forEach(function (c) {
      var t = tally[c.id], pc = (profile.concepts || {})[c.id];
      if (!t && !pc) return;
      t = t || { seen: 0, found: 0, rs: 0, rf: 0 };
      var r = pc ? pc.r : profile.strength;
      var chance = 1 / (1 + Math.pow(10, (c.rating - r) / 400));
      var status = chance >= 0.75 ? 'strong' : chance >= 0.4 ? 'learning' : 'next';
      out.push({
        id: c.id, name: c.name, family: c.family, seen: t.seen, found: t.found, recentSeen: t.rs, recentFound: t.rf,
        rating: r, difficulty: c.rating, chance: Math.round(chance * 100) / 100, status: status
      });
    });
    // Most useful first: the ones being learned, then next, then strong.
    var order = { learning: 0, next: 1, strong: 2 };
    out.sort(function (a, b) { return (order[a.status] - order[b.status]) || (b.seen - a.seen); });
    return out;
  }

  // What the brain chose for the last game, and why, in words.
  function working(profile, rec) {
    if (!rec || !rec.shortlist || !rec.shortlist.length) return [];
    var why = rec.why || {};
    return rec.shortlist.slice(0, 5).map(function (id) {
      var w = why[id], met = (rec.met || []).indexOf(id) >= 0;
      var chances = (rec.plies || []).filter(function (x) { return x.opp && x.opp.concept === id; });
      var s = capital(name(id)) + ': ';
      if (w && w.seen) s += 'you had found ' + w.found + ' of ' + w.seen + ' chances';
      else s += 'new for you';
      if (w) s += ', and we expected you to find about ' + Math.round(w.chance * 100) + '% at your level, so it is worth practising.';
      else s += '.';
      if (chances.length) {
        s += ' Last game it came up on move' + (chances.length > 1 ? 's ' : ' ') + chances.map(function (x) { return moveNo(x.i); }).join(' and ') +
          '; you found ' + chances.filter(function (x) { return x.opp.found; }).length + '.';
      } else if (!met) s += ' It did not come up last game.';
      return { id: id, name: name(id), sentence: s };
    });
  }

  // The game's plan, shown while it is played (D52): the shortlist in one
  // honest line. "Steers toward", not "will test": the opponent leans toward
  // these chances, cannot promise one, and never gives a piece away for one.
  function planLine(shortlist) {
    var names = (shortlist || []).map(name);
    if (!names.length) return '';
    var list = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1];
    return 'This game, Guava steers toward ' + list + '. Watch for ' + (names.length === 1 ? 'it' : 'them') + '.';
  }

  // After the game (D52): for each shortlist pattern, whether it came up,
  // on which moves, whether the opponent's previous move was the one that
  // set it up (a bait pick, D26), and whether the player found it.
  function recap(rec) {
    if (!rec || !rec.shortlist || !rec.shortlist.length) return [];
    var bait = rec.bait || [];
    return rec.shortlist.map(function (id) {
      var ch = (rec.plies || []).filter(function (x) { return x.opp && x.opp.concept === id; });
      var found = ch.filter(function (x) { return x.opp.found; }).length;
      var setUp = ch.filter(function (x) { return bait.indexOf(x.i - 1) >= 0; }).length;
      var moves = ch.map(function (x) { return moveNo(x.i); });
      var s = capital(name(id)) + ': ';
      if (!ch.length) s += 'did not come up this game.';
      else if (ch.length === 1) {
        s += (setUp ? 'Guava set one up on move ' : 'one came up on move ') + moves[0] + (found ? ', and you found it.' : '. You missed it this time.');
      } else {
        s += 'came up on moves ' + moves.slice(0, -1).join(', ') + ' and ' + moves[moves.length - 1] +
          (setUp ? ' (Guava set up ' + (setUp === ch.length ? 'all ' + ch.length : setUp) + ')' : '') +
          '; you found ' + found + ' of ' + ch.length + '.';
      }
      // The end card's short row (2026-12-17): "Fork" and "Found, move 14".
      var label = capital(name(id).replace(/^(a|an|the) /, ''));
      var detail = !ch.length ? '' :
        (found === ch.length ? 'Found' : !found ? 'Missed' : 'Found ' + found + ' of ' + ch.length) +
        ', move' + (moves.length > 1 ? 's ' + moves.join(', ') : ' ' + moves[0]);
      return { id: id, name: name(id), chances: ch.length, found: found, setUp: setUp, moves: moves, sentence: s,
               label: label, detail: detail, first: ch.length ? ch[0].i : null };
    });
  }


  // Every past game, newest first, for the Your games page (D64). Unfinished
  // games are kept when the player made a move, so a game left for a new one
  // can still be gone through; a game with no move of theirs is left out.
  var HOW = { checkmate: 'checkmate', resign: 'resignation', stalemate: 'stalemate', insufficient: 'too little material',
    fifty: 'the 50-move rule', repetition: 'repetition', timeout: 'time', abandoned: '' };
  function games(profile, records, filter) {
    return (records || []).filter(function (r) {
      if (r.profile !== profile.id || !r.moves || r.moves.length < 1 || r.replay) return false;
      if (filter === 'here' && r.external) return false;
      if (filter === 'imported' && !r.external) return false;
      if (r.abandoned) return r.moves.length > (r.player === 0 ? 0 : 1);
      return true;
    }).sort(function (a, b) { return b.ended - a.ended; }).map(function (rec) {
      var x = rec.external, found = 0, missed = 0;
      (rec.plies || []).forEach(function (p) { if (p.opp) { if (p.opp.found) found++; else missed++; } });
      var outcome = rec.abandoned ? 'Unfinished' : rec.score === 1 ? 'Won' : rec.score === 0 ? 'Lost' : rec.score === 0.5 ? 'Draw' : 'Played';
      return {
        id: rec.id, when: rec.ended, score: rec.abandoned ? null : rec.score, outcome: outcome,
        how: HOW[rec.reason] != null ? HOW[rec.reason] : (rec.reason || ''),
        opponent: x ? ((rec.player === 0 ? x.black : x.white) || 'Opponent') : 'Guava',
        color: rec.player === 0 ? 'white' : 'black', moves: Math.ceil(rec.moves.length / 2),
        site: x ? x.site || 'imported' : null, found: found, missed: missed, record: rec
      };
    });
  }

  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // Your level in another site's terms (D74). For each site and speed with
  // enough imported games: the player's own rating there (from the game
  // headers) against what the same moves rate on our scale; the gap is
  // added to the current estimate. One player's offset, from their games:
  // honest about the site and the speed, never claimed as official.
  //   → [{ site, speed, games, siteRating, ours, offset, latest, equivalent }] most games first
  function speedOf(tc) {
    if (!tc || tc === '-' || /\//.test(tc)) return 'daily';
    var m = String(tc).match(/^(\d+)(?:\+(\d+))?$/);
    if (!m) return 'other';
    var t = +m[1] + 40 * (+m[2] || 0);
    return t < 180 ? 'bullet' : t < 480 ? 'blitz' : t < 1500 ? 'rapid' : 'classical';
  }
  function calibrate(profile, records, opts) {
    opts = opts || {};
    var cfg = {}; Object.keys(CFG).forEach(function (k) { cfg[k] = opts[k] != null ? opts[k] : CFG[k]; });
    var groups = {};
    (records || []).filter(function (r) { return r.profile === profile.id && r.external && !r.abandoned; })
      .sort(function (a, b) { return a.ended - b.ended; }).forEach(function (r) {
        var x = r.external, elo = +(r.player === 1 ? x.blackElo : x.whiteElo);
        if (!elo) return;
        var k = x.site + ' ' + speedOf(x.timeControl), g = groups[k] || (groups[k] = { site: x.site, speed: speedOf(x.timeControl), games: 0, elo: [], losses: [], latest: null });
        var l = (r.plies || []).filter(counted).map(function (p) { return cap(p.loss); });
        if (!l.length) return;
        g.games++; g.elo.push(elo); g.latest = elo; Array.prototype.push.apply(g.losses, l);
      });
    var now = build(profile, records, opts).rating;
    return Object.keys(groups).map(function (k) { return groups[k]; })
      .filter(function (g) { return g.games >= cfg.calibGames && g.losses.length >= cfg.minRatingMoves; })
      .map(function (g) {
        var ours = rate(mean(g.losses)), site = Math.round(mean(g.elo)), off = site - ours;
        return { site: g.site, speed: g.speed, games: g.games, siteRating: site, ours: ours, offset: off, latest: g.latest,
          equivalent: now ? Math.round((now.value + off) / 10) * 10 : null };
      }).sort(function (a, b) { return b.games - a.games; });
  }

  var api = { calibrate: calibrate, speedOf: speedOf, build: build, history: history, games: games, chart: chart, phaseOf: phaseOf, positions: positions, planLine: planLine, recap: recap, CFG: CFG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessReport = api;
})(typeof self !== 'undefined' ? self : this);
