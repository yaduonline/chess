/*
 * Guava Chess — importing games played elsewhere (D51). No DOM.
 *
 * A player's games from Lichess, Chess.com or any PGN become game records
 * (records.js) marked `external`, judged move by move on this device by the
 * same engine, chance detectors and principles as games played here. The
 * profile then learns from them like any other record, at a lower weight,
 * and they never move the flow dial (the opponent there was not ours).
 *
 *   parse(text)            → [{ tags, start, moves: [uci], error }]   PGN, many games
 *   info(game)             → { site, gid, url, white, black, ended, result, base, inc, variant }
 *   names(games)           → [{ name, n }] most frequent first (who is "you")
 *   prepare(games, name, have) → { items, skipped: { reason: n } }
 *   analyse(item, profileId, budget, onPly) → record
 *   analyser(item, profileId, budget) → { step() → done?, record(), ply() }
 *   lichessUrl(user, max), chesscomArchivesUrl(user)
 *   chesscomMonths(archivesJson, n) → month URLs, newest first
 *   chesscomPgns(monthJson)          → [pgn] standard chess only, newest first
 *
 * The fetches themselves are in game.js: the player types their own
 * username, the browser asks the site directly, nothing goes through us.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;
  var L = req ? require('./learner.js') : root.ChessLearner;
  var P = req ? require('./principles.js') : root.ChessPrinciples;
  var T = req ? require('./turn.js') : root.GuavaTurn;

  // Every number, with where it came from.
  var CFG = {
    // Games fetched from a site per import. About 10 minutes of background
    // analysis on a laptop at the budget below; a phone takes 2-3x. Guess.
    maxGames: 30,
    // Skip bullet: Lichess calls a game bullet when base + 40 × increment
    // is under 180 s (lichess.org/faq#time-controls). Moves made in a few
    // seconds say more about the clock than about chess. Our own rule.
    minSeconds: 180,
    // A game this short says little (aborted or a quick blunder). Guess.
    minPlies: 16,
    // Judging budget per player move: lower than play's 200,000 nodes
    // (mentor.js analysisNodes) so 30 games finish in minutes; measured
    // 0.5 s per move in Node on a laptop (2026-12-10). Fixed, untimed: the
    // same answer on every device.
    nodes: 80000, depth: 24, multiPV: 4,
    // The opponent's best answer, for the defence principles (D34). In
    // play it comes from the opponent's own search; here a small one.
    replyNodes: 20000, replyDepth: 3,
    // Chess.com keeps games by month; look back at most this many months.
    chesscomMonths: 6,
    // A PGN file can hold thousands of games: judge the newest this many.
    // About an hour on a laptop. Guess.
    maxFileGames: 200,
    maxFileBytes: 8 * 1024 * 1024
  };

  // ---------- PGN ----------

  // Split a PGN file into games and read each one. Comments, variations,
  // NAGs, move numbers and clock annotations are dropped.
  function parse(text) {
    var src = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
    var out = [], tags = null, body = '', inBody = false;
    function flush() {
      if (tags || body.trim()) out.push(readGame(tags || {}, body));
      tags = null; body = ''; inBody = false;
    }
    src.split('\n').forEach(function (line) {
      var t = line.trim();
      if (/^%/.test(t)) return;   // escape lines
      var m = /^\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]$/.exec(t);
      if (m && !inBodyOpenComment(body)) {
        if (inBody) flush();
        tags = tags || {};
        tags[m[1]] = m[2].replace(/\\(["\\])/g, '$1');
        return;
      }
      if (t) { inBody = true; body += ' ' + t; }
    });
    flush();
    return out;
  }
  function inBodyOpenComment(body) { return body.lastIndexOf('{') > body.lastIndexOf('}'); }

  function tokens(body) {
    var s = '', depth = 0, inC = false;
    for (var i = 0; i < body.length; i++) {
      var ch = body[i];
      if (inC) { if (ch === '}') inC = false; continue; }
      if (ch === '{') { inC = true; continue; }
      if (ch === ';') { while (i < body.length && body[i] !== '\n') i++; continue; }
      if (ch === '(') { depth++; continue; }
      if (ch === ')') { depth = Math.max(0, depth - 1); continue; }
      if (depth) continue;
      s += ch;
    }
    return s.replace(/\$\d+/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').split(/\s+/).filter(function (t) {
      return t && !/^(1-0|0-1|1\/2-1\/2|\*|\.+)$/.test(t);
    });
  }

  // A SAN move, read leniently: extra disambiguation ("Ngf3" when only one
  // knight can go), missing "=" ("e8Q"), "0-0", annotations.
  var LETTERS = { N: E.KNIGHT, B: E.BISHOP, R: E.ROOK, Q: E.QUEEN, K: E.KING };
  function sanMove(pos, san) {
    var exact = E.fromSAN(pos, san);
    if (exact) return exact;
    var s = String(san).replace(/[+#!?]/g, '').replace(/0/g, 'O');
    var moves = E.legalMoves(pos);
    if (/^O-O(-O)?$/.test(s)) {
      var long = s.length > 3;
      return moves.filter(function (m) { return (m.flags & E.FLAG_CASTLE) && (m.to < m.from) === long; })[0] || null;
    }
    var m = /^([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])=?([NBRQnbrq])?$/.exec(s);
    if (!m) return null;
    var type = m[1] ? LETTERS[m[1]] : E.PAWN, to = E.parseSquare(m[4]);
    var promo = m[5] ? LETTERS[m[5].toUpperCase()] : 0;
    var fits = moves.filter(function (x) {
      if (x.to !== to || E.typeOf(x.piece) !== type) return false;
      if (m[2] && E.fileOf(x.from) !== m[2].charCodeAt(0) - 97) return false;
      if (m[3] && E.rankOf(x.from) !== +m[3] - 1) return false;
      return (x.promo || 0) === promo;
    });
    return fits.length === 1 ? fits[0] : null;
  }

  function readGame(tags, body) {
    var g = { tags: tags, start: E.START_FEN, moves: [], error: null };
    if (tags.FEN && tags.SetUp !== '0') g.start = tags.FEN;
    var pos;
    try { pos = E.fromFEN(g.start); } catch (e) { g.error = 'bad position'; return g; }
    var list = tokens(body);
    for (var i = 0; i < list.length; i++) {
      var m = sanMove(pos, list[i]);
      if (!m) { g.error = 'move ' + (Math.floor(g.moves.length / 2) + 1) + ': ' + list[i]; break; }
      var uci = E.toUCI(m);
      g.moves.push(uci);
      pos = E.play(pos, uci);
    }
    return g;
  }

  // ---------- what a game is ----------

  function time(date, clock) {
    var d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(date || '');
    if (!d) return null;
    var c = /^(\d{1,2}):(\d{2}):(\d{2})/.exec(clock || '') || [0, 12, 0, 0];
    return Date.UTC(+d[1], +d[2] - 1, +d[3], +c[1], +c[2], +c[3]);
  }

  function info(g) {
    var t = g.tags || {}, site = 'other', gid = null, url = null;
    var link = t.Link || t.Site || '';
    var li = /lichess\.org\/([A-Za-z0-9]{8})/.exec(link), cc = /chess\.com\/game\/(?:live|daily)\/(\d+)/.exec(link);
    if (li) { site = 'lichess'; gid = li[1]; url = 'https://lichess.org/' + gid; }
    else if (cc) { site = 'chess.com'; gid = cc[1]; url = link; }
    else if (/chess\.com/i.test(link)) site = 'chess.com';
    else if (/lichess/i.test(link)) site = 'lichess';
    var tc = /^(\d+)(?:\+(\d+))?$/.exec(t.TimeControl || ''), daily = /^\d+\/\d+$/.test(t.TimeControl || '');
    var ended = time(t.EndDate, t.EndTime) || time(t.UTCDate, t.UTCTime) || time(t.Date, t.Time);
    return {
      site: site, gid: gid, url: url,
      white: t.White || '?', black: t.Black || '?',
      whiteElo: +t.WhiteElo || null, blackElo: +t.BlackElo || null,
      ended: ended, result: /^(1-0|0-1|1\/2-1\/2)$/.test(t.Result || '') ? t.Result : null,
      base: tc ? +tc[1] : daily ? 86400 : null, inc: tc ? +(tc[2] || 0) : 0,
      timeControl: t.TimeControl || null,
      variant: !t.Variant || /^(standard|chess|from position)$/i.test(t.Variant)
    };
  }

  function norm(s) { return String(s || '').trim().toLowerCase(); }

  // Names in the games, most frequent first: in a file of your own games
  // you are the one in all of them.
  function names(games) {
    var n = {}, shown = {};
    games.forEach(function (g) {
      [g.tags.White, g.tags.Black].forEach(function (x) {
        var k = norm(x); if (!k || k === '?') return;
        n[k] = (n[k] || 0) + 1; shown[k] = shown[k] || x;
      });
    });
    return Object.keys(n).map(function (k) { return { name: shown[k], n: n[k] }; })
      .sort(function (a, b) { return b.n - a.n || (a.name < b.name ? -1 : 1); });
  }

  // A stable id, so the same game imported twice (or once pasted and once
  // fetched, or on two devices) is one record (union by id, records.js).
  function hash(s, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(36);
  }
  function idOf(g, x) {
    if (x.gid) return 'x' + (x.site === 'lichess' ? 'li' : 'cc') + '-' + x.gid;
    var key = [g.start, g.moves.join(' '), norm(x.white), norm(x.black), x.ended || ''].join('|');
    return 'xp-' + hash(key, 2166136261) + hash(key, 5381);
  }

  // Games ready to judge, for the player called `name`. `have` maps ids
  // already stored or queued. Skipped games are counted by reason.
  function prepare(games, name, have, cfg) {
    cfg = merge(CFG, cfg);
    have = have || {};
    var me = norm(name), items = [], skipped = {}, seen = {};
    function skip(why) { skipped[why] = (skipped[why] || 0) + 1; }
    games.forEach(function (g) {
      if (g.error && !g.moves.length) return skip('unreadable');
      var x = info(g);
      if (!x.variant) return skip('variant');
      var side = norm(x.white) === me ? E.WHITE : norm(x.black) === me ? E.BLACK : null;
      if (side == null) return skip('not yours');
      if (x.base != null && x.base + 40 * x.inc < cfg.minSeconds) return skip('bullet');
      if (g.moves.length < cfg.minPlies) return skip('too short');
      var id = idOf(g, x);
      if (have[id] || seen[id]) return skip('already in');
      seen[id] = 1;
      var score = x.result === '1/2-1/2' ? 0.5 : x.result === '1-0' ? (side === E.WHITE ? 1 : 0) : x.result === '0-1' ? (side === E.BLACK ? 1 : 0) : null;
      items.push({ id: id, start: g.start, moves: g.moves, player: side, score: score, info: x });
    });
    return { items: items, skipped: skipped };
  }

  function merge(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; if (b) for (k in b) o[k] = b[k]; return o; }

  // ---------- judging ----------

  // Judge every move the player made, as play does (turn.js handle): the
  // move's loss against the engine's best, a named chance if there was one,
  // and the principles it showed. Returns a v1 record marked external.
  function analyse(item, profileId, budget, onPly) {
    var a = analyser(item, profileId, budget);
    while (!a.step()) if (onPly) onPly(a.ply(), item.moves.length);
    if (onPly) onPly(item.moves.length, item.moves.length);
    return a.record();
  }

  // The same, one move at a time, for the main thread when there is no
  // worker (opened from disk): step() judges one ply and says when done.
  function analyser(item, profileId, budget) {
    var cfg = merge(CFG, budget);
    var pos = E.fromFEN(item.start), plies = [], i = 0, lastCap = null;
    function step() {
      if (i >= item.moves.length) return true;
      var uci = item.moves[i];
      if (pos.turn === item.player && !E.status(pos).over) {
        var scored = S.scoreMoves(pos, { nodes: cfg.nodes, depth: cfg.depth, multiPV: cfg.multiPV, timeMs: 0, exact: [uci] });
        var q = L.moveQuality(scored, uci);
        if (q) {
          var r = { i: i, loss: q.loss, best: q.best, of: q.of };
          if (scored[0]) r.bu = scored[0].uci;
          var opp = T.opportunity(pos, scored, uci, lastCap);
          if (opp) r.opp = { concept: opp.concept, difficulty: opp.difficulty, found: !!opp.found, gain: opp.gain, detail: opp.detail || null };
          var next = E.play(pos, uci), reply = null;
          if (!E.status(next).over) reply = S.scoreMoves(next, { nodes: cfg.replyNodes, depth: cfg.replyDepth, timeMs: 0 })[0] || null;
          var prin = P.observe(pos, uci, scored, reply);
          if (prin.length) r.prin = prin.map(function (o) { return { concept: o.concept, difficulty: o.difficulty, found: !!o.found, detail: o.detail }; });
          plies.push(r);
        }
      }
      lastCap = T.captureSquare(pos, uci);   // a recapture is not a chance (D50)
      pos = E.play(pos, uci);
      i++;
      return i >= item.moves.length;
    }
    function record() {
      var x = item.info, ended = x.ended || Date.now();
      return {
        v: 1, id: item.id, profile: profileId, started: ended, ended: ended, device: null,
        start: item.start, moves: item.moves.slice(), player: item.player,
        strength: null, playerStrength: null, focus: null, focusWhy: null, shortlist: [], why: null, met: [],
        result: x.result, reason: 'imported', score: item.score, abandoned: false,
        plies: plies, bait: [], slips: [], diag: null,
        external: {
          site: x.site, gid: x.gid, url: x.url, white: x.white, black: x.black,
          whiteElo: x.whiteElo, blackElo: x.blackElo, timeControl: x.timeControl, imported: Date.now()
        }
      };
    }
    return { step: step, record: record, ply: function () { return i; } };
  }

  // The other player's name in an external record.
  function opponentName(rec) {
    var x = rec && rec.external;
    if (!x) return null;
    return rec.player === E.WHITE ? x.black : x.white;
  }

  // ---------- the sites' public APIs ----------

  // Lichess: lichess.org/api#tag/Games/operation/apiGamesUser (PGN, newest first).
  function lichessUrl(user, max) {
    return 'https://lichess.org/api/games/user/' + encodeURIComponent(user) + '?max=' + (max || CFG.maxGames) +
      '&perfType=blitz,rapid,classical,correspondence&moves=true&tags=true&clocks=false&evals=false&opening=false';
  }
  // Chess.com: their Published-Data API, by month (chess.com/news/view/published-data-api).
  function chesscomArchivesUrl(user) {
    return 'https://api.chess.com/pub/player/' + encodeURIComponent(norm(user)) + '/games/archives';
  }
  function chesscomMonths(json, n) {
    var a = (json && json.archives) || [];
    return a.slice(-(n || CFG.chesscomMonths)).reverse();
  }
  function chesscomPgns(json) {
    return ((json && json.games) || []).filter(function (g) { return g.pgn && (!g.rules || g.rules === 'chess'); })
      .sort(function (a, b) { return (b.end_time || 0) - (a.end_time || 0); })
      .map(function (g) { return g.pgn; });
  }

  var api = {
    CFG: CFG, parse: parse, info: info, names: names, prepare: prepare, analyse: analyse, analyser: analyser, idOf: idOf,
    sanMove: sanMove, opponentName: opponentName,
    lichessUrl: lichessUrl, chesscomArchivesUrl: chesscomArchivesUrl, chesscomMonths: chesscomMonths, chesscomPgns: chesscomPgns
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessImport = api;
})(typeof self !== 'undefined' ? self : this);
