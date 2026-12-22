/*
 * Guava Chess — the page: board, input, profiles, storage, the end-of-game
 * moment and the native bridge. All chess logic is in engine.js, search.js,
 * learner.js and mentor.js; the opponent runs in worker.js (or on the main
 * thread when workers are unavailable, e.g. opened from disk).
 */
(function () {
  'use strict';

  var E = window.ChessEngine, L = window.ChessLearner, M = window.ChessMentor, C = window.ChessConcepts, R = window.ChessRecords, K = window.ChessCurriculum, Y = window.ChessSync, Rep = window.ChessReport, Keys = window.ChessKeys, Co = window.ChessCoach;
  var KEY = 'guavachess.v1';
  var LETTER = { 1: 'P', 2: 'N', 3: 'B', 4: 'R', 5: 'Q', 6: 'K' };
  var NAMES = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen', 6: 'king' };
  // Piece artwork: SVG files in pieces/ (Celtic set, MIT; see DECISIONS D23).
  function pieceSrc(p) { return 'pieces/' + (p & 8 ? 'b' : 'w') + LETTER[p & 7] + '.svg'; }
  function pieceHTML(p) { return '<img class="pc" src="' + pieceSrc(p) + '" alt="" draggable="false">'; }
  // Decode all twelve up front so the first render and every drag are instant.
  [1, 2, 3, 4, 5, 6].forEach(function (t) { [0, 8].forEach(function (c) { new Image().src = pieceSrc(t | c); }); });
  var OPP_MIN_MS = 450; // a reply that comes too fast feels robotic

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $('board');

  // ---------- storage ----------

  var store = load();
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) {
        // Game records (D28): profiles from before records keep their
        // totals as a frozen base that the records build on.
        if (!s.records) {
          s.records = [];
          Object.keys(s.profiles || {}).forEach(function (id) { s.profiles[id] = R.migrate(s.profiles[id], false); });
        }
        // One player per account (D42): a signed-in device plays as its account.
        if (s.account && s.profiles && s.profiles[s.account.profile]) s.current = s.account.profile;
        return s;
      }
    } catch (e) { /* fresh start */ }
    return emptyStore();
  }
  function emptyStore() { return { v: 1, profiles: {}, order: [], current: null, game: null, seenHelp: false, records: [] }; }
  // gameAt: when the game in progress last changed, so the newest device
  // wins when a player switches mid-game (sync.js).
  var gameSig = sigOf(store.game);
  function sigOf(g) { return g ? g.id + ':' + g.moves.length + ':' + (g.over ? 1 : 0) : ''; }
  function save() {
    var sig = sigOf(store.game);
    if (sig !== gameSig) { gameSig = sig; store.gameAt = Date.now(); if (store.account) syncSoon(); }
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* full or private */ }
  }
  function profile() { return store.profiles[store.current]; }

  function ensureProfile() {
    if (store.current && store.profiles[store.current]) return;
    var a = store.account;
    var p = L.newProfile(a ? a.name : 'You');
    if (a && a.profile) p.id = a.profile;
    store.profiles[p.id] = p; if (store.order.indexOf(p.id) < 0) store.order.push(p.id); store.current = p.id;
  }

  // ---------- game state ----------

  var pos = null;          // current position (engine JSON)
  var busy = false;        // waiting for the opponent
  var requestId = 0;
  var flipped = false;
  var selected = -1;
  var cursor = -1;
  var endRec = null;       // the finished game the end card offers to share (D45)
  var replay = null;       // { frames: [{pos, last, msg}], i }

  function rebuild() {
    var g = store.game;
    pos = E.fromFEN(g.start);
    for (var i = 0; i < g.moves.length; i++) pos = E.play(pos, g.moves[i]);
  }

  function newGame() {
    if (store.game) sendDiag(store.game);   // an abandoned game's log too
    if (typeof gate === 'function' && store.game) gate();   // the free game is used up: sign up first
    ensureProfile();
    var p = profile();
    // This game's shortlist (D31): patterns the player is nearly ready to
    // see. The opponent quietly prefers moves that leave one on the board,
    // until the player has met M.DEFAULTS.chancesPerGame of them.
    // Drawn from the curriculum (D32): its live entries, those a detector
    // can see today. New detectors join here with no other change.
    var catalogue = K.live(C.CONCEPTS);
    var list = L.shortlist(p, catalogue, Math.random, p.lastFocus);
    // The coach's focus (D67) leads the shortlist when the opponent can
    // create it; a focus it can only watch (defence, principles) is still
    // the game's focus and is judged on every move.
    var plan = coachPlan(p);
    if (plan.focus && catalogue[plan.focus]) list = [plan.focus].concat(list.filter(function (k) { return k !== plan.focus; })).slice(0, L.DEFAULTS.shortlistSize);
    store.game = {
      id: Date.now(),
      start: E.START_FEN,
      moves: [],
      plies: [],
      player: p.games % 2 === 0 ? E.WHITE : E.BLACK,
      strength: Math.round(L.opponentStrength(p)),
      playerStrength: Math.round(p.strength),
      shortlist: list,
      coach: { focus: plan.focus, support: plan.support, seen: !!coachNotes(p).seen[plan.focus], stage: coachStage(p, plan.focus) },
      why: R.whyAll(p, list, catalogue),
      met: [],
      cruising: L.recentScore(p) > p.targetScore + 0.15,
      frustration: 0,
      seed: (Math.random() * 4294967296) >>> 0,
      takebacks: 0,
      over: null
    };
    flipped = store.game.player === E.BLACK;
    selected = -1; replay = null; busy = false; requestId++;
    document.body.classList.remove('reviewing', 'whatif');
    $('replayBar').classList.remove('open');
    closeCards();
    rebuild(); save(); render();
    if (pos.turn !== store.game.player) askOpponent('opening', null);
    askLogs();
  }

  // ---------- opponent (worker or main thread) ----------

  var worker = null, pending = {};
  // A turn normally takes well under 2 s. iOS Safari can freeze or kill a
  // web worker while the tab is in the background without telling us; the
  // first move after coming back then hung for 7-8 s (Yadnyesh, 2026-12-09).
  // A turn that takes longer than this restarts the worker and finishes on
  // the main thread.
  var STALL_MS = 5000;
  function startWorker() {
    try {
      if (location.protocol === 'file:' || !window.Worker) return null;
      var w = new Worker('worker.js');
      w.onmessage = function (e) {
        // { maia: 'ready' | 'unavailable' } says whether Maia-2 loaded; kept
        // on <html data-maia> for QA. The game plays the same either way.
        if (e.data.maia) { document.documentElement.setAttribute('data-maia', e.data.maia); diag('maia', { s: e.data.maia }); return; }
        var job = pending[e.data.id]; delete pending[e.data.id];
        if (job) { clearTimeout(job.timer); job.cb(e.data.result); }
      };
      // If the worker dies (blocked by a web view, out of memory), finish the
      // waiting turns on the main thread so the game never hangs.
      w.onerror = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        restartWorker('error', false);
      };
      return w;
    } catch (e) { return null; }
  }
  function restartWorker(reason, again) {
    diag('restart', { why: reason });
    try { if (worker) worker.terminate(); } catch (e) { /* gone */ }
    worker = again === false ? null : startWorker();
    var waiting = pending; pending = {};
    Object.keys(waiting).forEach(function (id) {
      var job = waiting[id];
      clearTimeout(job.timer);
      setTimeout(function () { job.cb(window.GuavaTurn.handle(job.req)); }, 0);
    });
  }
  worker = startWorker();

  function runTurn(req, cb) {
    req.id = ++requestId;
    var t0 = Date.now(), viaWorker = !!worker;
    var done = function (r) {
      var ms = Date.now() - t0;
      diag('turn', { ms: ms, w: viaWorker ? 1 : 0 });
      if (ms > 3000) diag('slow', { ms: ms, w: viaWorker ? 1 : 0, hidden: document.hidden ? 1 : 0 });
      cb(r);
    };
    if (worker) {
      var job = { req: req, cb: done, at: t0 };
      job.timer = setTimeout(function () { if (pending[req.id]) restartWorker('stall'); }, STALL_MS);
      pending[req.id] = job;
      worker.postMessage(req);
    } else setTimeout(function () { done(window.GuavaTurn.handle(req)); }, 30);
    return req.id;
  }

  // ---------- diagnostics (D37) ----------
  // A small log kept with each game: how long turns took, worker restarts,
  // errors, the tab going to the background. It rides in the game record,
  // so a signed-in player's logs sync with their games and problems can be
  // found without anyone reporting them. Nothing else about the device.
  var DIAG_MAX = 120;
  function diag(k, data) {
    var g = store && store.game;
    if (!g) return;
    var d = g.diag || (g.diag = { v: 1, ua: uaShort(), ev: [] });
    var e = { t: Math.round((Date.now() - g.id) / 100) / 10, k: k };
    if (data) Object.keys(data).forEach(function (x) { e[x] = data[x]; });
    d.ev.push(e);
    if (d.ev.length > DIAG_MAX) d.ev.splice(20, d.ev.length - DIAG_MAX);   // keep the start and the latest
    if (k !== 'turn' && k !== 'vis' && k !== 'maia' && k !== 'boot') {
      d.flags = d.flags || []; if (d.flags.indexOf(k) < 0) d.flags.push(k);
      clearTimeout(diagTimer); diagTimer = setTimeout(function () { sendDiag(store.game); }, 5000);   // a problem: report it soon
    }
  }

  // Every install sends its game logs, signed in or not (D39): a random
  // install id made here, the game's id and its log. Nothing else. Turned
  // off under How to play. Sent when a game ends, is abandoned, hits a
  // problem, or the page goes to the background.
  var INSTALL_KEY = 'guavachess.install', DIAG_OFF_KEY = 'guavachess.diagoff', diagSent = {}, diagTimer = 0;
  function installId() {
    try {
      var id = localStorage.getItem(INSTALL_KEY);
      if (!id) { id = Y.newInstallId(); localStorage.setItem(INSTALL_KEY, id); }
      return id;
    } catch (e) { return null; }
  }
  // In the app nothing is sent until the player says yes (App Store 5.1.1,
  // D77); on the site logs are on until turned off (D39).
  var DIAG_ON_KEY = 'guavachess.diagon';
  function diagAnswer() { try { return localStorage.getItem(DIAG_ON_KEY); } catch (e) { return '0'; } }
  function diagOn() {
    if (inAppShell()) return diagAnswer() === '1';
    try { return localStorage.getItem(DIAG_OFF_KEY) !== '1'; } catch (e) { return false; }
  }
  function setDiag(on) {
    try {
      if (inAppShell()) localStorage.setItem(DIAG_ON_KEY, on ? '1' : '0');
      else if (on) localStorage.removeItem(DIAG_OFF_KEY);
      else localStorage.setItem(DIAG_OFF_KEY, '1');
    } catch (e) { /* storage off */ }
    renderDiagToggle();
  }
  function sendDiag(g, keepalive) {
    if (!g || !g.diag || !g.diag.ev.length || !diagOn()) return;
    var base = Y.diagBase(location, inAppShell()), id = base && installId();
    if (!id) return;
    var last = g.diag.ev[g.diag.ev.length - 1];
    var sig = g.diag.ev.length + ':' + last.t + ':' + (g.over ? 1 : 0);
    if (diagSent[g.id] === sig) return;
    diagSent[g.id] = sig;
    new Y.Client(base).diag({ install: id, game: g.id, diag: g.diag, n: g.moves.length, over: g.over ? g.over.reason : null }, keepalive)
      .catch(function () { if (diagSent[g.id] === sig) delete diagSent[g.id]; });
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') sendDiag(store.game, true); });
  window.addEventListener('pagehide', function () { sendDiag(store.game, true); });
  function uaShort() {
    var ua = navigator.userAgent || '', m;
    var os = /iPhone|iPad/.test(ua) ? 'iOS' + ((m = /OS (\d+)_/.exec(ua)) ? m[1] : '') : isPad() ? 'iPadOS' : /Android (\d+)/.test(ua) ? 'Android' + /Android (\d+)/.exec(ua)[1] : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'other';
    var br = /CriOS|Chrome\/(\d+)/.test(ua) ? 'Chrome' : /Firefox\/(\d+)/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' + ((m = /Version\/(\d+)/.exec(ua)) ? m[1] : '') : 'other';
    return os + ' ' + br + (inAppShell() ? ' app' : '');
  }
  function inAppShell() { return !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic) || !!window.AndroidBridge; }
  window.addEventListener('error', function (e) { diag('err', { m: String(e.message || e).slice(0, 120) }); });
  window.addEventListener('unhandledrejection', function (e) { diag('err', { m: String(e.reason && e.reason.message || e.reason).slice(0, 120) }); });
  document.addEventListener('visibilitychange', function () {
    diag('vis', { s: document.visibilityState === 'visible' ? 1 : 0 });
    // Back from the background with a turn still out: don't wait for it.
    if (document.visibilityState === 'visible') {
      var now = Date.now();
      if (Object.keys(pending).some(function (id) { return now - pending[id].at > 1500; })) restartWorker('resume');
    }
  });

  // Shortlist patterns still wanted this game (older saved games: focus).
  function wanted(g) {
    var met = g.met || [];
    if (met.length >= M.DEFAULTS.chancesPerGame) return null;
    var list = g.shortlist || (g.focus ? [g.focus] : []);
    return list.filter(function (k) { return met.indexOf(k) < 0; });
  }

  // Square the opponent's move before the player's last one captured on,
  // so taking back there is not counted as a chance (D50).
  function recaptureSquare(g) {
    var o = g.plies[g.plies.length - 2];
    return o && o.by === 'o' && o.cap ? o.cap : null;
  }

  function noteChance(g, opp) {
    if (!opp || !g.shortlist || g.shortlist.indexOf(opp.concept) < 0) return;
    g.met = g.met || [];
    if (g.met.indexOf(opp.concept) < 0) g.met.push(opp.concept);
  }

  // ---------- key moments (D58, keys.js) ----------
  // The opponent's move left a chance on the shortlist: say the next move
  // matters (never which pattern). After the move: congratulate, or say how
  // good the move was and offer to reveal the idea.
  function alertsSoFar(g) { return g.plies.filter(function (x) { return x.by === 'o' && x.key; }).length; }
  function keyResult(g, r) {
    var n = g.plies.length, last = g.plies[n - 1], prev = g.plies[n - 2];
    if (!prev || prev.by !== 'o' || !prev.key || !r.quality) return;
    var retry = !!(g.keyTried && g.keyTried[n - 1]);
    var o = Keys.outcome(r.opportunity || null, r.quality, { retry: retry });
    last.key = { concept: prev.key, kind: o.kind, text: o.text, reveal: o.reveal, revealed: false, retry: retry, arm: prev.arm || 'reveal' };
    diag('key', { k: o.kind, a: last.key.arm });
    if (o.kind === 'found' && prev.arm !== 'silent') { haptic('found'); chime('found'); }
  }
  // What the line under the board shows: the alert, the outcome of the last
  // key move, or null.
  // The arm of the feedback test for a new key moment (D69); a coach focus
  // being proven gets no alert (D67).
  function keyArm(g, concept) {
    if (g.coach && g.coach.stage === 'prove' && g.coach.focus === concept) return 'prove';
    return Keys.arm(Math.random);
  }
  function keyState(g) {
    if (!g || g.over || replay) return null;
    var n = g.plies.length, last = g.plies[n - 1];
    if (!last) return null;
    if (last.by === 'o' && last.key && pos.turn === g.player) return Keys.shown(last.arm) ? { alert: Keys.alert() } : null;
    if (last.by === 'p' && !last.key && g.plies[n - 2] && g.plies[n - 2].key && busy) return Keys.shown(g.plies[n - 2].arm) ? { pending: true } : null;
    var j = last.by === 'p' ? n - 1 : n - 2, p = g.plies[j];
    if (!p || p.by !== 'p' || !p.key) return null;
    // Silent: nothing at all. Proving: only a find is said.
    if (p.key.arm === 'silent' || (p.key.arm === 'prove' && p.key.kind !== 'found')) return null;
    return { out: p.key, i: j };
  }
  function renderKey(g) {
    var line = $('planLine'), k = keyState(g);
    line.innerHTML = '';
    if (!k) {
      line.className = 'plan';
      if (g.over || replay) { line.textContent = ''; return; }
      if (g.replay) {
        var mine = g.plies.filter(function (x) { return x.by === 'p'; }).length;
        line.className = 'plan key alert';
        line.appendChild(el('span', 'kicon', '↺'));
        if (!mine) {
          line.appendChild(el('b', null, 'Replay. '));
          line.appendChild(document.createTextNode('A position from your game' + (g.replay.when ? ' on ' + g.replay.when : '') + '. Find the strongest move, then play on for ' + (g.replay.moves - 1) + ' more.'));
          hintButton(line, g);
        } else line.appendChild(document.createTextNode('Replay: play it out, ' + (g.replay.moves - mine) + ' more ' + (g.replay.moves - mine === 1 ? 'move' : 'moves') + '.'));
        return;
      }
      // The coach's focus first (D67), then the rest of the plan; a tap
      // opens the coach.
      var f = g.coach && g.coach.focus, rest = (g.shortlist || []).filter(function (k) { return k !== f; });
      if (f) {
        line.appendChild(el('b', null, 'Focus: ' + coachName(f) + '. '));
        if (rest.length) line.appendChild(document.createTextNode(Rep.planLine(rest).replace('This game, Guava steers toward', 'Guava also steers toward') + ' '));
      } else line.appendChild(document.createTextNode(Rep.planLine(g.shortlist || []) + ' '));
      var cb = el('button', 'link', 'Coach');
      cb.type = 'button'; cb.onclick = openCoach;
      line.appendChild(cb);
      return;
    }
    if (k.pending) {
      line.className = 'plan key pending';
      line.textContent = 'Checking your move…';
      return;
    }
    if (k.alert) {
      line.className = 'plan key alert';
      line.appendChild(el('span', 'kicon', '✦'));
      line.appendChild(el('b', null, k.alert.title + '. '));
      line.appendChild(document.createTextNode(k.alert.text));
      hintButton(line, g);
      return;
    }
    line.className = 'plan key ' + k.out.kind;
    line.appendChild(document.createTextNode(k.out.text));
    if (k.out.reveal && k.out.arm === 'retry' && !k.out.retry && k.out.kind === 'missed') {
      // Try again (D69): back to the position, the same chance still there.
      var t = el('button', 'link', 'Try again');
      t.type = 'button';
      t.disabled = busy;
      t.onclick = function () { diag('retry', {}); takeBack(); };
      line.appendChild(document.createTextNode(' '));
      line.appendChild(t);
    } else if (k.out.reveal) {
      var b = el('button', 'link', k.out.revealed ? 'See it again' : 'Reveal');
      b.type = 'button';
      b.disabled = busy;
      b.onclick = function () { revealKey(k.i); };
      line.appendChild(document.createTextNode(' '));
      line.appendChild(b);
    }
  }
  // Open the review at the key move, on this game so far (up to and
  // including that move: nothing about the position now is shown).
  function revealKey(i) {
    var g = store.game, p = g.plies[i];
    if (!p || !p.key || busy) return;
    p.key.revealed = true;
    save();
    var part = {};
    Object.keys(g).forEach(function (k) { part[k] = g[k]; });
    part.moves = g.moves.slice(0, i + 1); part.plies = g.plies.slice(0, i + 1); part.over = null;
    var rec = R.fromGame(part, profile().id, { id: 'key' + g.id + '-' + i });
    // No what-if lines here (D64): on a game still being played they would
    // let the engine judge moves from the position now.
    openReview(rec, { at: i, live: true, done: function () { render(); } });
  }

  function askOpponent(kind, playerUci, posBefore) {
    var g = store.game, gameId = g.id, started = Date.now();
    busy = true; render();
    var id = runTurn({
      kind: kind, pos: posBefore || pos, playerUci: playerUci,
      ctx: { strength: g.strength, playerStrength: g.playerStrength || g.strength, frustration: g.frustration, cruising: g.cruising, seed: g.seed, focus: wanted(g), keys: alertsSoFar(g) < Keys.CFG.maxAlerts, recapture: kind === 'reply' ? recaptureSquare(g) : null }
    }, function (r) {
      if (!store.game || store.game.id !== gameId || id !== requestId) return; // stale
      if (kind === 'reply') {
        var last = g.plies[g.plies.length - 1];
        if (r.quality) { last.loss = r.quality.loss; last.best = r.quality.best; last.of = r.quality.of; }
        last.bestUci = r.bestUci;
        if (r.opportunity) { last.opp = r.opportunity; noteChance(g, r.opportunity); }
        keyResult(g, r);
        save(); render();
        if (r.principles && r.principles.length) last.prin = r.principles;
        g.frustration = r.frustration;
      }
      g.seed = r.seed;
      var wait = Math.max(0, OPP_MIN_MS - (Date.now() - started));
      setTimeout(function () {
        if (!store.game || store.game.id !== gameId || id !== requestId) return;
        busy = false;
        if (r.opp) {
          g.moves.push(r.opp.uci);
          var om = E.fromUCI(pos, r.opp.uci);
          g.plies.push({ by: 'o', uci: r.opp.uci, loss: r.opp.loss, best: r.opp.best, bait: r.opp.bait || undefined, cap: om && om.captured ? r.opp.uci.slice(2, 4) : undefined, key: r.opp.key ? r.opp.key.concept : undefined, arm: r.opp.key ? keyArm(g, r.opp.key.concept) : undefined, hintMove: r.opp.key ? r.opp.key.uci : undefined });
          pos = E.play(pos, r.opp.uci);
          var loud = r.opp.key && Keys.shown(g.plies[g.plies.length - 1].arm);
          haptic(loud ? 'key' : 'move');
          if (loud) chime('key');
        }
        afterMove();
      }, wait);
    });
  }

  // ---------- moves ----------

  function playerMove(m) {
    var g = store.game;
    if (busy || g.over || pos.turn !== g.player) return;
    var before = pos;
    var uci = E.toUCI(m);
    g.moves.push(uci);
    var hl = hintLevel(g);
    g.plies.push(hl ? { by: 'p', uci: uci, hint: hl } : { by: 'p', uci: uci });
    pos = E.play(pos, uci);
    selected = -1;
    haptic(m.captured ? 'capture' : 'move');
    var st = E.status(pos);
    if (st.over) {
      // Still score the move for the learner, then finish.
      busy = true; render();
      runTurn({ kind: 'reply', pos: before, playerUci: uci, ctx: { strength: g.strength, playerStrength: g.playerStrength || g.strength, frustration: g.frustration, seed: g.seed, recapture: recaptureSquare(g) } }, function (r) {
        busy = false;
        var last = g.plies[g.plies.length - 1];
        if (r.quality) { last.loss = r.quality.loss; last.best = r.quality.best; last.of = r.quality.of; last.bestUci = r.bestUci; }
        if (r.opportunity) { last.opp = r.opportunity; noteChance(g, r.opportunity); }
        keyResult(g, r);
        if (r.principles && r.principles.length) last.prin = r.principles;
        afterMove();
      });
      return;
    }
    save(); render();
    askOpponent('reply', uci, before);
  }

  function afterMove() {
    save();
    var st = E.status(pos), g = store.game;
    if (st.over) finish(st.result, st.reason);
    else if (g.replay && pos.turn === g.player && g.plies.filter(function (x) { return x.by === 'p'; }).length >= g.replay.moves) endReplay();
    else render();
  }

  function takeBack() {
    var g = store.game;
    if (!g || g.over || busy) return;
    // Undo back to the player's last move, inclusive.
    var k = g.plies.length - 1;
    while (k >= 0 && g.plies[k].by !== 'p') k--;
    if (k < 0) return;
    // A key move taken back and played again is logged as a retry (D58).
    if (g.plies[k].key || (g.plies[k - 1] && g.plies[k - 1].key)) { g.keyTried = g.keyTried || {}; g.keyTried[k] = 1; }
    g.moves.length = k; g.plies.length = k;
    g.takebacks++;
    selected = -1; rebuild(); save(); render();
  }

  function resign() {
    var g = store.game;
    if (!g || g.over || !g.plies.some(function (x) { return x.by === 'p'; })) return;
    finish(g.player === E.WHITE ? '0-1' : '1-0', 'resign');
  }

  // ---------- end of game ----------

  function finish(result, reason) {
    if (store.game.replay) { endReplay(reason); return; }
    var g = store.game, p = profile();
    var score = result === '1/2-1/2' ? 0.5 : ((result === '1-0') === (g.player === E.WHITE) ? 1 : 0);
    g.over = { result: result, reason: reason, score: score };
    endRecord(g, p);
    save(); render();
    sendDiag(g);
    haptic(score === 1 ? 'win' : 'end');
    var tp = turningPoint();
    var title = score === 1 ? 'You won!' : score === 0 ? (reason === 'resign' ? 'You resigned' : 'Guava won') : 'Draw';
    var why = { checkmate: 'by checkmate', stalemate: 'by stalemate', insufficient: 'not enough pieces left to mate',
                fifty: 'by the fifty-move rule', repetition: 'by repetition', resign: '' }[reason] || '';
    $('endTitle').textContent = title;
    $('endText').textContent = (why ? capital(why) + '. ' : '') + (tp ? tp.teaser : 'A clean game: no single moment stood out.');
    var rec = store.records[store.records.length - 1];
    endRec = rec;
    showRecap(rec);
    showTip();
    showMilestone(rec);
    endArt(score, g.player);
    $('replayBtn').style.display = '';
    $('endShare').style.display = '';
    // The recap first (D68); its Full review button opens the whole review.
    $('replayBtn').onclick = function () { startRecap(rec, function () { openCard('endCard'); }); };
    setTimeout(function () { openCard('endCard'); }, 500);
  }

  // "Buy us a coffee" (D57, tip.js): a plain link, hidden until the owner
  // sets the Stripe link, never in the apps, rare on the end card and gone
  // from it once tapped. The menu keeps it.
  var TIP = window.GuavaTip, TIP_KEY = 'guavachess.tipped';
  function tipped() { try { return localStorage.getItem(TIP_KEY) === '1'; } catch (e) { return false; } }
  function markTipped() { try { localStorage.setItem(TIP_KEY, '1'); } catch (e) { /* private mode */ } }
  function setupTip() {
    if (!TIP || !TIP.shown({ inApp: inAppShell() || inApp })) return;
    $('mTip').href = TIP.URL; $('endTipLink').href = TIP.URL;
    $('mTip').onclick = markTipped; $('endTipLink').onclick = markTipped;
    $('mTipItem').hidden = false;
  }
  function showTip() {
    var p = profile();
    $('endTip').hidden = !(TIP && TIP.onEndCard({ inApp: inAppShell() || inApp, games: p ? p.games : 0, tipped: tipped() }));
  }

  // One short line on the end card when this game earned something (D72):
  // a focus finished, or a milestone. Kept to one line (D65).
  function showMilestone(rec) {
    var line = $('endMilestone'), p = profile();
    line.hidden = true;
    if (!rec || !p) return;
    var pt = Co.path(p, store.records), fin = pt.done.filter(function (d) { return d.at === pt.games && rec.coach && rec.coach.focus === d.id; })[0];
    var got = Co.milestones(p, store.records).filter(function (m) { return m.earned && m.at === rec.id; });
    var text = fin ? 'Focus finished: ' + fin.name + '! Your coach has the story.' : got.length ? 'New milestone: ' + got.map(function (m) { return m.name; }).join(', ') + '.' : '';
    if (!text) return;
    line.textContent = '\u2605 ' + text;
    line.hidden = false;
  }

  // The patterns from the game's plan that came up, one short row each:
  // name, found or missed, and the move; a row opens the review there (D52).
  // Patterns that did not come up are left off so the card stays light and
  // its buttons stay in view on a phone (D65).
  function showRecap(rec) {
    var ul = $('endRecapList');
    ul.innerHTML = '';
    var list = Rep.recap(rec);
    if (!list.length) return;
    var came = list.filter(function (r) { return r.chances; });
    if (!came.length) {
      ul.appendChild(el('li', 'none', list.length > 1 ? 'Nothing from this game\'s plan came up.' : capital(list[0].name) + ' did not come up this game.'));
      return;
    }
    came.forEach(function (r) {
      var li = el('li', r.found === r.chances ? 'found' : r.found ? 'some' : 'missed');
      var b = el('button', 'rrow');
      b.type = 'button';
      b.setAttribute('aria-label', r.sentence + ' Open the review at this move.');
      b.appendChild(el('span', 'rdot'));
      b.appendChild(el('span', 'rname', r.label));
      b.appendChild(el('span', 'rdetail', r.detail));
      b.onclick = function () { openReview(rec, { at: r.first, done: function () { openCard('endCard'); } }); };
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  // A small picture of the result that plays once: your king rising in a
  // burst of colour, toppling over, or two kings side by side for a draw.
  function endArt(score, player) {
    var art = $('endArt'), me = player === E.WHITE ? 'w' : 'b', them = me === 'w' ? 'b' : 'w';
    art.className = 'endart';
    art.innerHTML = '';
    void art.offsetWidth;   // restart the animation
    function king(c, cls) { var i = document.createElement('img'); i.src = pieceSrc(E.KING | (c === 'b' ? 8 : 0)); i.alt = ''; if (cls) i.className = cls; art.appendChild(i); }
    if (score === 1) {
      king(me);
      var colours = ['--c-best', '--c-excellent', '--c-inaccuracy', '--c-brilliant', '--c-mistake', '--accent'];
      for (var k = 0; k < 14; k++) {
        var b = document.createElement('i'), ang = (k / 14) * Math.PI * 2 + (k % 2) * 0.2, d = 44 + (k % 3) * 14;
        b.className = 'bit';
        b.style.setProperty('--x', Math.round(Math.cos(ang) * d * 1.5) + 'px');
        b.style.setProperty('--y', Math.round(Math.sin(ang) * d) + 'px');
        b.style.setProperty('--r', (k * 47 % 360) + 'deg');
        b.style.background = 'var(' + colours[k % colours.length] + ')';
        art.appendChild(b);
      }
      art.classList.add('win');
    } else if (score === 0) {
      king(them); king(me, 'me');
      art.classList.add('loss');
    } else {
      king('w', 'l'); king('b', 'r');
      var h = document.createElement('span'); h.className = 'half'; h.textContent = '½–½'; art.appendChild(h);
      art.classList.add('draw');
    }
  }

  // Turn the game into an immutable record and fold it into the profile
  // (records.js; the same fold rebuilds profiles from synced records).
  function endRecord(g, p) {
    var rec = R.fromGame(g, p.id, { device: deviceName() });
    store.records.push(rec);
    // The level after this game, kept on the record (D55): the graph is
    // drawn from the records anyway; this lets the admin page see it.
    var h = Rep.history(p, store.records), last = h[h.length - 1];
    if (last && last.id === rec.id) rec.elo = { value: last.value, low: last.low, high: last.high };
    if (!store.account) store.guestDone = true;
    p = R.apply(p, rec);
    store.profiles[p.id] = p;
    if (store.account) syncSoon(0);
  }

  // An iPad asks for desktop pages and says it is a Mac; only it has touch.
  function isPad() { var ua = navigator.userAgent || ''; return /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); }
  function deviceName() {
    var ua = navigator.userAgent || '';
    return isPad() ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'web';
  }

  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function worth(cp) {
    if (cp >= 800) return 'the game';
    if (cp >= 450) return 'a rook or more';
    if (cp >= 250) return 'a piece';
    if (cp >= 120) return 'a pawn or two';
    return 'a little';
  }

  // Positions before each ply.
  function positionsBefore() {
    var g = store.game, out = [], p = E.fromFEN(g.start);
    for (var i = 0; i < g.moves.length; i++) { out.push(p); p = E.play(p, g.moves[i]); }
    out.push(p);
    return out;
  }

  // One moment from the game: a chance the player missed, the move where it
  // turned against them, or a chance they took. Picks the biggest.
  function turningPoint() {
    var g = store.game, plies = g.plies, best = null;
    function consider(c) { if (!best || c.weight > best.weight) best = c; }
    for (var i = 0; i < plies.length; i++) {
      var x = plies[i];
      if (x.by !== 'p' || typeof x.loss !== 'number' || !x.bestUci) continue;
      var prev = plies[i - 1];
      var oppSlip = prev && prev.by === 'o' && prev.loss >= 200 ? prev.loss : 0;
      var decided = Math.abs(x.best) > 900 && !oppSlip;
      if (decided) continue;
      if (x.opp && !x.opp.found) consider({ kind: 'missed', i: i, weight: x.opp.gain + x.loss, gain: x.loss });
      else if (x.opp && x.opp.found) consider({ kind: 'found', i: i, weight: x.opp.gain * 0.8, gain: x.opp.gain });
      else if (oppSlip && x.loss >= 150) consider({ kind: 'missed', i: i, weight: oppSlip + x.loss, gain: x.loss });
      else if (x.loss >= 200) consider({ kind: 'turned', i: i, weight: x.loss, gain: x.loss });
      else if (oppSlip && x.loss < 60) consider({ kind: 'found', i: i, weight: oppSlip * 0.8, gain: oppSlip });
    }
    if (!best) return null;
    var P = positionsBefore(), before = P[best.i], x2 = plies[best.i];
    var played = E.fromUCI(before, x2.uci), better = E.fromUCI(before, x2.bestUci);
    var prevUci = best.i > 0 ? plies[best.i - 1].uci : null;
    var prevMove = prevUci ? { from: E.parseSquare(prevUci.slice(0, 2)), to: E.parseSquare(prevUci.slice(2, 4)) } : null;
    var san = E.toSAN(before, played), bsan = better ? E.toSAN(before, better) : '';
    var moveNo = before.fullmove + (before.turn === E.BLACK ? '…' : '.');
    var frames, opp = x2.opp;
    // What Guava did next, named if a detector can (for "the game turned").
    var reply = plies[best.i + 1], answer = null;
    if (best.kind === 'turned' && reply && reply.by === 'o') {
      var rm = E.fromUCI(P[best.i + 1], reply.uci);
      answer = rm ? window.ChessConcepts.explain(P[best.i + 1], rm) : null;
    }
    if (best.kind === 'found') {
      best.teaser = 'Nice: on move ' + moveNo + ' you spotted ' + san +
        (opp ? ', ' + opp.label + '.' : ' and won ' + worth(best.gain) + '.');
      frames = [
        { pos: before, last: prevMove, msg: 'Move ' + moveNo + ' What would you play?' },
        { pos: P[best.i + 1], last: played, msg: 'You found ' + san + (opp ? ': ' + opp.detail + '.' : ', worth ' + worth(best.gain) + '.') }
      ];
    } else {
      var lead = best.kind === 'missed'
        ? (opp ? 'On move ' + moveNo + ' ' + opp.label + ' was waiting for you.' : 'Your big chance came on move ' + moveNo + ' Guava had just slipped.')
        : (answer ? 'The game turned on move ' + moveNo.replace(/\.$/, '') + ', when Guava found ' + answer.label + '.' : 'The game turned on move ' + moveNo);
      best.teaser = lead + ' Want to see it?';
      frames = [
        { pos: before, last: prevMove, msg: best.kind === 'missed' ? 'Move ' + moveNo + ' Look for ' + (opp ? opp.label : 'something good') + '.' : 'Move ' + moveNo + ' Take a look before you move.' },
        { pos: P[best.i + 1], last: played, msg: 'You played ' + san + '.' + (answer ? ' Guava found ' + answer.label + ': ' + answer.detail + '.' : '') },
        { pos: better ? E.play(before, better) : before, last: better, msg: bsan + ' was the move' + (opp && best.kind === 'missed' ? ': ' + opp.detail + '.' : ', worth ' + worth(best.gain) + '.') }
      ];
    }
    best.frames = frames;
    return best;
  }

  // ---------- game review (D38) ----------
  // Step through any finished game: every position, with the moments the
  // engine saw (chances, slips, costly moves, principles) drawn as arrows.

  function analyse(pos) {
    var r = window.ChessSearch.scoreMoves(pos, { nodes: 60000, depth: 4 });
    return r.length ? r[0].uci : null;
  }

  function openReview(rec, opts) {
    if (!rec || !rec.moves || !rec.moves.length) return;
    opts = opts || {};
    var list = window.ChessReview.moments(rec, analyse);
    var frames = window.ChessReview.frames(rec, list);
    var marks = [];
    frames.forEach(function (f, k) { if (f.moment) marks.push(k); });
    var at = opts.at, tab = 'all';
    if (at === 'key') {
      var key = list.filter(function (m) { return m.kind === 'chance' || m.kind === 'slip'; })[0] || list[0];
      at = key ? key.i : 0;
      tab = key ? 'key' : 'all';
    } else if (at != null && marks.indexOf(at) >= 0) tab = 'key';
    closeCards();
    selected = -1;
    document.body.classList.remove('whatif');
    var P = window.ChessReview.positions(rec);
    var sans = rec.moves.map(function (u, k) { var m = P[k] && E.fromUCI(P[k], u); return m ? E.toSAN(P[k], m) : u; });
    replay = { frames: frames, i: Math.max(0, Math.min(frames.length - 1, at || 0)), marks: marks, done: opts.done || null, rec: rec,
      tab: tab, P: P, sans: sans, an: analysisFor(rec, P), live: !!opts.live };
    flipped = rec.player === E.BLACK;
    $('replayBar').classList.add('open');
    document.body.classList.add('reviewing');
    renderStrip();
    showFrame();
    pumpAnalysis(replay.an);
  }

  function closeReview() {
    if (recap) endRecap();
    var d = replay && replay.done;
    replay = null; selected = -1;
    $('replayBar').classList.remove('open');
    document.body.classList.remove('reviewing', 'whatif');
    flipped = store.game.player === E.BLACK;
    render();
    if (d) d();
  }

  // In a what-if line (D64) the steps move along the line instead.
  function stepTo(k) {
    if (!replay) return;
    selected = -1;
    var v = replay.alt;
    if (v) v.i = Math.max(0, Math.min(v.P.length - 1, k));
    else replay.i = Math.max(0, Math.min(replay.frames.length - 1, k));
    showFrame();
    if (v) pumpWhatIf();
  }
  function stepBy(d) { if (recap) endRecap(); if (replay) stepTo((replay.alt ? replay.alt.i : replay.i) + d); }
  function navNow() {
    if (replay.alt) return window.ChessReview.nav(replay.alt.i, replay.alt.P.length, [], false);
    var onKey = replay.tab === 'key'; return window.ChessReview.nav(replay.i, replay.frames.length, replay.marks, onKey);
  }
  function stepMoment(dir) {
    if (!replay || replay.alt || !replay.marks.length) return;
    if (recap) endRecap();
    var t = window.ChessReview.nav(replay.i, replay.frames.length, replay.marks, true)[dir > 0 ? 'next' : 'prev'];
    if (t != null) stepTo(t);
  }
  // Each step button: first, prev, next, last, on the tab in view.
  function go(which) { if (!replay) return; if (recap) endRecap(); var t = navNow()[which]; if (t != null) stepTo(t); }
  function setTab(t) { if (!replay) return; replay.tab = t; renderStrip(); showFrame(); }

  // ---------- hints (D70) ----------
  // At a key moment or at the start of a Replay the player can ask for up
  // to three hints: the piece, then the square, then the move. A find after
  // a hint counts for practice, not for proof or the rating.
  function hintTarget(g) {
    if (!g || g.over || replay || busy || pos.turn !== g.player) return null;
    var n = g.plies.length, last = g.plies[n - 1];
    if (g.replay && !g.plies.some(function (x) { return x.by === 'p'; })) return { uci: g.replay.bu, holder: g.replay };
    if (last && last.by === 'o' && last.key && last.hintMove && Keys.shown(last.arm)) return { uci: last.hintMove, holder: last };
    return null;
  }
  function hintLevel(g) { var t = hintTarget(g); return t ? (t.holder.hint || 0) : 0; }
  function hintSquares(g) {
    var t = hintTarget(g);
    if (!t || !t.holder.hint) return null;
    var m = E.fromUCI(pos, t.uci);
    return m ? { from: m.from, to: m.to, level: t.holder.hint, m: m } : null;
  }
  var HINT_WORDS = ['Hint', 'Another hint', 'Show me'];
  function hintButton(line, g) {
    var t = hintTarget(g);
    if (!t) return;
    var lv = t.holder.hint || 0, hs = hintSquares(g);
    if (hs) {
      var piece = NAMES[pos.board[hs.from] & 7];
      var say = lv === 1 ? 'Look at your ' + piece + ' on ' + E.squareName(hs.from) + '.'
        : lv === 2 ? 'Your ' + piece + ' on ' + E.squareName(hs.from) + ', to ' + E.squareName(hs.to) + '.'
        : 'Here it is: ' + E.toSAN(pos, hs.m) + '.';
      line.appendChild(document.createTextNode(' '));
      line.appendChild(el('span', 'hinttext', say));
    }
    if (lv >= 3) return;
    var b = el('button', 'link hint', HINT_WORDS[lv]);
    b.type = 'button';
    b.onclick = function () { t.holder.hint = lv + 1; diag('hint', { l: lv + 1 }); save(); render(); };
    line.appendChild(document.createTextNode(' '));
    line.appendChild(b);
  }

  // ---------- Replays (D70) ----------
  // A missed chance from a past game comes back as a short game from that
  // position: find the idea, then play on a few moves. Due after 2, 5 and
  // 10 more games (coach.js replays), at the player's pace.
  function replayQueue() { return Co.replays(profile(), store.records); }
  function canReplay() { var g = store.game; return !g || g.over || !g.plies.some(function (x) { return x.by === 'p'; }); }
  function startReplay(item) {
    var p = profile(), rec = recordById(item.rec);
    if (!rec || !canReplay()) return;
    var P = window.ChessReview.positions(rec), at = P[item.i], x = (rec.plies || []).filter(function (q) { return q.i === item.i; })[0];
    if (!at || !x || !x.bu) return;
    var d = new Date(rec.ended);
    var plan = coachPlan(p);
    store.game = {
      id: Date.now(), start: E.toFEN(at), moves: [], plies: [], player: at.turn,
      strength: Math.round(L.opponentStrength(p)), playerStrength: Math.round(p.strength),
      shortlist: [item.concept], why: null, met: [], cruising: false, frustration: 0,
      seed: (Math.random() * 4294967296) >>> 0, takebacks: 0, over: null,
      coach: { focus: plan.focus, support: plan.support, seen: true, stage: coachStage(p, plan.focus) },
      replay: { from: rec.id, i: item.i, concept: item.concept, bu: x.bu, moves: Co.CFG.replayMoves, when: d.toLocaleDateString([], { month: 'short', day: 'numeric' }) }
    };
    flipped = at.turn === E.BLACK;
    selected = -1; replay = null; busy = false; requestId++;
    document.body.classList.remove('reviewing', 'whatif');
    closeCards();
    rebuild(); save(); render();
  }
  function endReplay(reason) {
    var g = store.game, p = profile();
    var first = g.plies.filter(function (x) { return x.by === 'p'; })[0];
    var probe = { plies: first ? [{ opp: first.opp ? { found: first.opp.found } : null, loss: first.loss, hint: first.hint }] : [] };
    if (probe.plies[0] && !probe.plies[0].opp) delete probe.plies[0].opp;
    g.replay.pass = Co.replayPass(probe);
    g.over = { result: null, reason: reason || 'replay', score: null };
    var rec = R.fromGame(g, p.id, { device: deviceName() });
    store.records.push(rec);
    if (store.account) syncSoon(0);
    save(); render(); sendDiag(g);
    if (g.replay.pass) { haptic('found'); chime('found'); }
    var name = coachName(g.replay.concept), q = replayQueue().filter(function (r) { return r.due; });
    $('rpTitle').textContent = g.replay.pass ? 'Got it' : 'Not this time';
    var hinted = first && first.hint;
    $('rpText').textContent = g.replay.pass ? 'You found ' + name + (first && first.opp && first.opp.detail ? ': ' + first.opp.detail : '') + '. It comes back after a few more games, to check it stuck. ★★'
      : (hinted ? 'Found with a hint: that counts as practice. ' : 'The idea was ' + name + '. ') + 'It comes back after two more games.';
    $('rpNext').hidden = !q.length;
    $('rpNext').textContent = 'Next replay (' + q.length + ')';
    $('rpNext').onclick = function () { startReplay(q[0]); };
    $('rpReview').onclick = function () { openReview(rec, { at: 0, done: function () { openCard('replayCard'); } }); };
    setTimeout(function () { openCard('replayCard'); }, 400);
  }

  // ---------- game recap (D68) ----------
  // A short narrated walk through the game's 5-7 moments (coach.js recap):
  // the board plays forward to each moment, the arrows show the idea, the
  // caption says it, and the device's own voice reads it when Sound is on.
  // Nothing leaves the device. Pause, Next, and Full review are on the bar.
  var recap = null;
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function canSpeak() { return soundOn() && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function'; }
  function hush() { try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) { /* none */ } }
  function recapLines(rec, list) {
    var score = rec.score, n = Math.ceil((rec.moves || []).length / 2);
    var who = rec.external ? 'your opponent' : 'Guava';
    var how = { checkmate: ' by checkmate', resign: ' by resignation', stalemate: ', stalemate', repetition: ', by repetition', fifty: ', by the fifty-move rule', insufficient: ', not enough pieces to mate' }[rec.reason] || '';
    var head = score === 1 ? 'You won' + how : score === 0 ? capital(who) + ' won' + how : score === 0.5 ? 'A draw' + how : 'Your game';
    var intro = head + ', in ' + n + (n === 1 ? ' move' : ' moves') + '. ' +
      (list.length ? 'Here ' + (list.length === 1 ? 'is the moment' : 'are the ' + list.length + ' moments') + ' that mattered.' : 'No single moment stood out: a clean game.');
    var f = rec.coach && rec.coach.focus, outro = 'That\'s the recap.';
    if (f) {
      var ch = (rec.plies || []).filter(function (x) { return x.opp && x.opp.concept === f; });
      var got = ch.filter(function (x) { return x.opp.found; }).length;
      outro = 'Your focus, ' + coachName(f) + ': ' + (ch.length ? 'you found ' + got + ' of ' + ch.length + ' this game.' : 'it did not come up this game.') + ' ' + outro;
    }
    var out = [{ at: 0, text: intro, say: intro }];
    list.forEach(function (m) { out.push({ at: m.i, say: m.say, moment: m }); });
    var last = (rec.moves || []).length;
    out.push({ at: last, text: outro, say: outro });
    return out;
  }
  // ---------- recap as a video file (D73) ----------
  // The same recap drawn on a canvas and recorded on the device with
  // MediaRecorder: board, arrows and captions burned in. Device voices
  // cannot be recorded, so the video is silent with captions. It records
  // in real time (as long as the recap plays); nothing is uploaded.
  var video = null;
  function canVideo() {
    return !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  }
  function videoType() {
    var t = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    for (var i = 0; i < t.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t[i])) return t[i];
    return '';
  }
  function wrapText(x, text, maxW) {
    var words = String(text || '').split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    });
    if (cur) lines.push(cur);
    return lines;
  }
  function videoArrow(x, a, bx, by, q, flip, c) {
    if (a.from == null || a.to == null || a.from === a.to) return;
    function xy(sq) { var f = sq & 7, r = sq >> 4; return [bx + ((flip ? 7 - f : f) + 0.5) * q, by + ((flip ? r : 7 - r) + 0.5) * q]; }
    var p1 = xy(a.from), p2 = xy(a.to), adx = Math.abs(p2[0] - p1[0]) / q, ady = Math.abs(p2[1] - p1[1]) / q;
    var pts = [p1];
    if ((Math.round(adx) === 1 && Math.round(ady) === 2) || (Math.round(adx) === 2 && Math.round(ady) === 1)) pts.push(Math.round(adx) === 2 ? [p2[0], p1[1]] : [p1[0], p2[1]]);
    pts.push(p2);
    var p0 = pts[pts.length - 2], dx = p2[0] - p0[0], dy = p2[1] - p0[1], len = Math.sqrt(dx * dx + dy * dy), ux = dx / len, uy = dy / len;
    var tip = [p2[0] - ux * q * 0.12, p2[1] - uy * q * 0.12], base = [tip[0] - ux * q * 0.42, tip[1] - uy * q * 0.42];
    var col = c('--arrow-' + (a.kind || 'best')) || c('--arrow-best');
    x.save();
    x.strokeStyle = col; x.fillStyle = col; x.lineWidth = q * 0.17; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length - 1; i++) x.lineTo(pts[i][0], pts[i][1]);
    x.lineTo(base[0], base[1]); x.stroke();
    x.beginPath(); x.moveTo(tip[0], tip[1]);
    x.lineTo(base[0] - uy * q * 0.24, base[1] + ux * q * 0.24); x.lineTo(base[0] + uy * q * 0.24, base[1] - ux * q * 0.24);
    x.closePath(); x.fill();
    x.restore();
  }
  function drawVideoFrame(v, seg) {
    var x = v.x, W = v.W, H = v.H, rec = v.rec, P = v.P, k = Math.min(seg.at, P.length - 1), pos = P[k];
    var prev = k > 0 ? P[k - 1] : null, mv = prev ? E.fromUCI(prev, rec.moves[k - 1]) : null;
    var line = seg.line >= 0 ? v.lines[seg.line] : v.lines[v.lastLine] || null;
    var c = function (n) { return v.cache[n] != null ? v.cache[n] : (v.cache[n] = cssVar(n)); };
    var font = 'ui-rounded, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    x.fillStyle = c('--page'); x.fillRect(0, 0, W, H);
    if (v.art.wN) x.drawImage(v.art.wN, 70, 48, 48, 48);
    x.fillStyle = c('--ink'); x.font = '700 38px ' + font; x.textBaseline = 'alphabetic'; x.fillText('Guava Chess', 128, 86);
    x.fillStyle = c('--muted'); x.font = '600 34px ' + font; x.textAlign = 'right';
    x.fillText(seg.line >= 0 || v.lastLine >= 0 ? ((seg.line >= 0 ? seg.line : v.lastLine) + 1) + ' / ' + v.lines.length : '', W - 70, 86);
    x.textAlign = 'start';
    x.fillStyle = c('--ink'); x.font = '800 52px ' + font;
    x.fillText(prev && mv ? 'Move ' + prev.fullmove + (prev.turn === E.WHITE ? '. ' : '… ') + E.toSAN(prev, mv) : 'Start', 70, 160, W - 140);
    var B = 940, bx = 70, by = 190, q = B / 8, flip = rec.player === E.BLACK;
    x.save();
    x.beginPath(); if (x.roundRect) x.roundRect(bx, by, B, B, 12); else x.rect(bx, by, B, B); x.clip();
    for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
      var rank = flip ? r : 7 - r, file = flip ? 7 - f : f, sq = rank * 16 + file;
      x.fillStyle = c((rank + file) % 2 ? '--light-sq' : '--dark-sq'); x.fillRect(bx + f * q, by + r * q, q, q);
      if (mv && (sq === mv.from || sq === mv.to)) { x.fillStyle = c('--last'); x.fillRect(bx + f * q, by + r * q, q, q); }
      var pc = pos.board[sq], im = pc ? v.art[(pc & 8 ? 'b' : 'w') + LETTER[pc & 7]] : null;
      if (im) x.drawImage(im, bx + f * q + q * 0.05, by + r * q + q * 0.05, q * 0.9, q * 0.9);
    }
    x.restore();
    if (seg.line >= 0 && line && line.moment && line.moment.arrows) line.moment.arrows.forEach(function (a) { videoArrow(x, a, bx, by, q, flip, c); });
    // The caption under the board.
    var text = line ? (line.moment ? Co.say(line.moment.title.replace(/^✦\s*/, '') + '. ' + line.moment.text) : line.text) : '';
    x.fillStyle = c('--ink'); x.font = '500 34px ' + font;
    var ls = wrapText(x, text, W - 140);
    if (ls.length > 4) { ls = ls.slice(0, 4); ls[3] = ls[3].replace(/\s*\S*$/, '…'); }
    ls.forEach(function (t, i) { x.fillText(t, 70, by + B + 54 + i * 44); });
    x.fillStyle = c('--accent'); x.font = '700 28px ' + font;
    x.fillText('guavachess.com', 70, H - 30);
  }
  function makeVideo(rec) {
    if (!rec || !rec.moves || !rec.moves.length || !canVideo()) return;
    if (recap) { recap.paused = true; recap.token++; clearTimeout(recap.timer); hush(); $('recapPause').textContent = 'Play'; }
    var lines = recapLines(rec, Co.recap(rec, { analyse: analyse })), P = window.ChessReview.positions(rec);
    var plan = Co.videoPlan(lines), total = plan.reduce(function (a, s) { return a + s.ms; }, 0);
    var codes = { wN: 1 };
    P.forEach(function (pos) { for (var s = 0; s < 128; s++) if (!(s & 0x88) && pos.board[s]) { var p = pos.board[s]; codes[(p & 8 ? 'b' : 'w') + LETTER[p & 7]] = 1; } });
    var keys = Object.keys(codes), token = {};
    video = { token: token, blob: null };
    $('vidTitle').textContent = 'Making your video';
    $('vidText').textContent = 'It plays through once, about ' + Math.max(1, Math.round(total / 1000)) + ' seconds. Silent, with captions.';
    $('vidBar').value = 0; $('vidBar').hidden = false;
    $('vidSave').hidden = true; $('vidCancel').textContent = 'Cancel';
    $('videoCard').classList.add('open');
    Promise.all(keys.map(pieceImage)).then(function (imgs) {
      if (!video || video.token !== token) return;
      var art = {}; keys.forEach(function (c, i) { art[c] = imgs[i]; });
      var cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350;
      if (window.__video !== undefined) window.__videoCanvas = cv;   // QA hook (tools/qa-video.js)
      var v = { x: cv.getContext('2d'), W: 1080, H: 1350, rec: rec, P: P, lines: lines, art: art, lastLine: -1, cache: {} };
      var type = videoType(), chunks = [], mr;
      try { mr = new MediaRecorder(cv.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 4000000 } : undefined); }
      catch (e) { $('vidText').textContent = 'This browser cannot save video.'; return; }
      mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = function () {
        if (!video || video.token !== token) return;
        var mime = (mr.mimeType || type || 'video/webm').split(';')[0];
        video.blob = new Blob(chunks, { type: mime });
        video.name = 'guava-chess-recap.' + (/mp4/.test(mime) ? 'mp4' : 'webm');
        if (window.__video !== undefined) window.__video = { size: video.blob.size, type: mime };   // QA hook (tools/qa-video.js)
        $('vidTitle').textContent = 'Your video is ready';
        $('vidText').textContent = 'Save it or share it. ' + Math.round(video.blob.size / 1024) + ' KB.';
        $('vidBar').hidden = true; $('vidSave').hidden = false; $('vidCancel').textContent = 'Close';
        try { $('vidSave').focus({ preventScroll: true }); } catch (e) { /* old browsers */ }
      };
      drawVideoFrame(v, plan[0] || { at: 0, ms: 0, line: -1 });
      mr.start(500);
      var k = 0, spent = 0;
      (function next() {
        if (!video || video.token !== token) { try { mr.stop(); } catch (e) { /* stopped */ } return; }
        if (k >= plan.length) { setTimeout(function () { try { mr.stop(); } catch (e) { /* stopped */ } }, 300); return; }
        var seg = plan[k++], end = Date.now() + seg.ms;
        if (seg.line >= 0) v.lastLine = seg.line;
        (function hold() {
          if (!video || video.token !== token) { try { mr.stop(); } catch (e) { /* stopped */ } return; }
          drawVideoFrame(v, seg);   // keep frames coming while the caption holds
          if (Date.now() < end) { setTimeout(hold, 120); return; }
          spent += seg.ms; $('vidBar').value = Math.round(100 * spent / Math.max(1, total));
          next();
        })();
      })();
    });
  }
  function closeVideo() { video = null; $('videoCard').classList.remove('open'); }
  function saveVideo() {
    if (!video || !video.blob) return;
    var f = new File([video.blob], video.name, { type: video.blob.type });
    if (N.has('share')) { N.share({ files: [f] }).catch(function () {}); return; }
    if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) { navigator.share({ files: [f] }).catch(function () {}); return; }
    var u = URL.createObjectURL(video.blob), l = document.createElement('a');
    l.href = u; l.download = video.name; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
  }

  function startRecap(rec, done) {
    if (!rec || !rec.moves || !rec.moves.length) return;
    var list = Co.recap(rec, { analyse: analyse });
    openReview(rec, { at: 0, done: done });
    if (!replay) return;
    // On the moments tab a moment's frame shows its words and arrows.
    replay.tab = 'key';
    recap = { lines: recapLines(rec, list), k: -1, paused: false, token: 0, timer: null };
    document.body.classList.add('recapping');
    $('recapPause').textContent = 'Pause';
    recapGo(0);
  }
  function endRecap() {
    if (!recap) return;
    recap.token++; clearTimeout(recap.timer); hush();
    recap = null;
    document.body.classList.remove('recapping');
    if (replay) { renderStrip(); showFrame(); }
  }
  function recapCaption(line) {
    $('recapCount').textContent = (recap.k + 1) + ' / ' + recap.lines.length;
    if (line.text) { $('replayMsg').textContent = line.text; $('replayMsg').className = 'msg'; }
  }
  function recapGo(k) {
    if (!recap || !replay) return;
    var t = ++recap.token;
    clearTimeout(recap.timer); hush();
    recap.k = k;
    var line = recap.lines[k];
    if (!line) { endRecap(); return; }
    var from = replay.i, to = Math.max(0, Math.min(replay.frames.length - 1, line.at));
    // Play the moves up to the moment, a beat each, like a video.
    function arrive() {
      if (!recap || t !== recap.token) return;
      stepTo(to); recapCaption(line); speakLine(line, t);
    }
    if (REDUCED || to <= from || to - from > 30) { arrive(); return; }
    (function walk(i) {
      if (!recap || t !== recap.token) return;
      if (i >= to) { arrive(); return; }
      // The board moves on; the last caption stays until the next one.
      var keep = $('replayMsg').textContent;
      stepTo(i); $('replayMsg').textContent = keep; $('recapCount').textContent = (k + 1) + ' / ' + recap.lines.length;
      recap.timer = setTimeout(function () { walk(i + 1); }, 260);
    })(from + 1);
  }
  function speakLine(line, t) {
    var words = String(line.say || '').split(/\s+/).length;
    // Reading time when there is no voice, and a safety net when a voice
    // never reports that it finished (some phones).
    var wait = Math.max(3500, words * 380 + 1200);
    function next() { if (recap && t === recap.token && !recap.paused) recap.timer = setTimeout(function () { recapGo(recap.k + 1); }, 700); }
    if (canSpeak() && line.say) {
      try {
        var u = new window.SpeechSynthesisUtterance(line.say);
        u.lang = 'en'; u.rate = 1;
        var doneOnce = false;
        u.onend = function () { if (doneOnce) return; doneOnce = true; clearTimeout(recap && recap.timer); next(); };
        window.speechSynthesis.speak(u);
        recap.timer = setTimeout(function () { if (!doneOnce) { doneOnce = true; next(); } }, wait + 4000);
        return;
      } catch (e) { /* fall through to reading time */ }
    }
    recap.timer = setTimeout(function () { if (recap && t === recap.token && !recap.paused) recapGo(recap.k + 1); }, wait);
  }
  function recapPause() {
    if (!recap) return;
    if (recap.paused) { recap.paused = false; $('recapPause').textContent = 'Pause'; recapGo(recap.k); return; }
    recap.paused = true; recap.token++; clearTimeout(recap.timer); hush();
    $('recapPause').textContent = 'Play';
  }
  function recapNext() { if (recap) { recap.paused = false; $('recapPause').textContent = 'Pause'; recapGo(recap.k + 1); } }

  // ---------- what if (D64) ----------
  // A move on the review board starts the player's own line from the
  // position in view. They move for both sides; the other side's best
  // reply is only drawn as an arrow. "Back to game" returns to where the
  // line left the game.
  var WHATIF_KEY = 'guavachess.whatif';
  function viewPos() { return replay.alt ? replay.alt.P[replay.alt.i] : replay.frames[replay.i].pos; }
  function whatIfMove(m) {
    if (!replay) return;
    if (recap) endRecap();   // playing a line of your own ends the recap
    selected = -1;
    var uci = E.toUCI(m), Rv = window.ChessReview;
    // The move the game went on with: just step on through the game.
    if (!replay.alt && uci === replay.rec.moves[replay.i]) { stepTo(replay.i + 1); return; }
    if (!replay.alt) {
      var v = Rv.line(replay.frames[replay.i].pos);
      v.k = replay.i;
      replay.alt = v;
      document.body.classList.add('whatif');
      try { localStorage.setItem(WHATIF_KEY, '1'); } catch (e) { /* private mode */ }
    }
    if (!Rv.extend(replay.alt, uci)) { render(); return; }
    renderStrip(); showFrame(); pumpWhatIf();
  }
  function exitWhatIf() {
    if (!replay || !replay.alt) return;
    replay.i = replay.alt.k; replay.alt = null; selected = -1;
    document.body.classList.remove('whatif');
    renderStrip(); showFrame();
    pumpAnalysis(replay.an);
  }
  // One engine view at a time, the position in view first (review.js needs).
  function pumpWhatIf() {
    var v = replay && replay.alt;
    if (!v || v.running) return;
    var q = window.ChessReview.needs(v)[0];
    if (!q) return;
    v.running = true;
    runAnalysis({ kind: 'analyse', pos: v.P[q.j], uci: q.uci, quick: true, ctx: {} }, function (r) {
      v.running = false;
      if (!r || !replay || replay.alt !== v) return;
      if (window.ChessReview.store(v, q.j, q.uci, r)) showFrame(true);
      pumpWhatIf();
    });
  }

  // ---------- move ratings and the eval bar (D41) ----------
  // Every position of a reviewed game is scored once, in the worker, one
  // position at a time so a game in progress never waits long behind it.
  var A = window.ChessAnalysis, analyses = {}, analysisId = 0;
  function analysisFor(rec, P) {
    var key = rec.id || String(rec.ended);
    return analyses[key] || (analyses[key] = { rec: rec, P: P, list: [], next: 0, running: false });
  }
  function runAnalysis(req, cb) {
    req.id = 'a' + (++analysisId);
    if (worker) {
      var job = { req: req, cb: cb, at: Date.now() };
      job.timer = setTimeout(function () { if (pending[req.id]) restartWorker('stall'); }, STALL_MS * 2);
      pending[req.id] = job;
      worker.postMessage(req);
    } else setTimeout(function () { cb(window.GuavaTurn.handle(req)); }, 0);
  }
  // Runs while the review shows this game, or while the share card waits
  // for the ratings (a.keep, D45).
  function pumpAnalysis(a) {
    if (!a || a.running || a.next >= a.P.length) return;
    if (!a.keep && (!replay || replay.an !== a || replay.alt)) return;   // a what-if line goes first (D64)
    var k = a.next;
    a.running = true;
    runAnalysis({ kind: 'analyse', pos: a.P[k], uci: a.rec.moves[k] || null, ctx: {} }, function (r) {
      a.running = false;
      if (!r) return;
      a.list[k] = r; a.next = k + 1;
      if (replay && replay.an === a) {
        updateChip(k); if (k + 1 < a.P.length) updateChip(k + 1);
        showFrame(true);
      }
      if (a.onstep) a.onstep();
      pumpAnalysis(a);
    });
  }
  function classOf(k) {
    var a = replay && replay.an;
    if (!a || !a.list[k]) return null;
    return A.classify(a.list, k);
  }

  // ---------- sharing a game (D45) ----------
  // A link to the replay page (the game lives in the part after #, so it is
  // never uploaded) and a picture of the board with the result and the
  // player's move ratings, drawn on a canvas in the theme's colours.

  var SH = window.GuavaShare, shareState = null, pieceArt = {};

  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  // Piece pictures for the canvas. Firefox can't draw an SVG without a
  // size, so add one and load it as a data: URL (allowed by the CSP); from
  // file:// fetch fails and the plain file is used.
  function pieceImage(code) {
    if (pieceArt[code]) return pieceArt[code];
    var src = 'pieces/' + code + '.svg';
    function load(u) { return new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { ok(null); }; i.src = u; }); }
    pieceArt[code] = (window.fetch ? fetch(src).then(function (r) { return r.text(); }).then(function (t) {
      return load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t.replace(/<svg\b/, '<svg width="256" height="256"')));
    }) : Promise.reject()).catch(function () { return load(src); });
    return pieceArt[code];
  }

  function shareGame(rec, at) {
    var P = window.ChessReview.positions(rec), a = analysisFor(rec, P);
    var g = { moves: rec.moves.slice(), player: rec.player, result: rec.result, reason: rec.reason, name: profile().name || '', at: at == null ? null : at, ratings: [] };
    shareState = { rec: rec, P: P, a: a, g: g, at: at, back: replay ? null : 'endCard', png: null };
    function ratings() {
      if (a.next < a.P.length) return [];
      return rec.moves.map(function (u, k) { return A.classify(a.list, k); });
    }
    function refresh() {
      if (!shareState || shareState.a !== a) return;
      g.ratings = ratings();
      var done = a.next >= a.P.length;
      $('shareNote').textContent = (done ? '' : 'Rating every move… (' + a.next + ' of ' + a.P.length + ') ') +
        'The link opens this game on guavachess.com for anyone, with your username' + (done ? ' and your move ratings' : '') + '. Nothing is uploaded: the moves are in the link itself.';
      drawShare(shareState).then(function (url) { if (shareState && shareState.a === a) { $('shareImg').src = url; shareState.png = url; } });
    }
    a.onstep = function () { if (a.next >= a.P.length || a.next % 8 === 0) refresh(); };
    a.keep = true;
    $('shareImg').removeAttribute('src');
    $('shareGo').style.display = navigator.share || N.has('share') ? '' : 'none';
    $('shareCopy').textContent = 'Copy link';
    refresh();
    openCard('shareCard');
    pumpAnalysis(a);
  }

  function closeShare() {
    var st = shareState;
    if (st) { st.a.keep = false; st.a.onstep = null; }
    shareState = null;
    closeCards();
    if (st && st.back) openCard(st.back);
  }

  function dataURLFile(url, name) {
    var bin = atob(url.split(',')[1]), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new File([u8], name, { type: 'image/png' });
  }

  // 1080×1350 (4:5, fits phone feeds): title, board, ratings, address.
  function drawShare(st) {
    var g = st.g, W = 1080, H = 1350, k = st.at == null ? st.P.length - 1 : st.at;
    var pos = st.P[k], prev = k > 0 ? st.P[k - 1] : null, mv = prev ? E.fromUCI(prev, st.rec.moves[k - 1]) : null;
    var codes = {};
    for (var s = 0; s < 128; s++) if (!(s & 0x88) && pos.board[s]) { var p = pos.board[s]; codes[(p & 8 ? 'b' : 'w') + LETTER[p & 7]] = 1; }
    codes.wN = 1;   // the logo
    var keys = Object.keys(codes);
    return Promise.all(keys.map(pieceImage)).then(function (imgs) {
      var art = {}; keys.forEach(function (c, i) { art[c] = imgs[i]; });
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var x = cv.getContext('2d'), font = 'ui-rounded, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      x.fillStyle = cssVar('--page'); x.fillRect(0, 0, W, H);
      var h = SH.headline(g);
      x.textBaseline = 'alphabetic';
      if (art.wN) x.drawImage(art.wN, 76, 62, 52, 52);
      x.fillStyle = cssVar('--ink'); x.font = '700 40px ' + font; x.fillText('Guava Chess', 136, 104);
      x.font = '800 72px ' + font; x.fillText(st.at == null ? h.title : 'Move ' + (prev ? prev.fullmove + (prev.turn === E.WHITE ? '.' : '…') : '') + ' ' + (mv ? E.toSAN(prev, mv) : 'Start'), 80, 196, W - 160);
      x.fillStyle = cssVar('--muted'); x.font = '500 34px ' + font; x.fillText(st.at == null ? h.line : h.title + ' · ' + h.line, 80, 250, W - 160);
      // The board, from the player's side.
      var B = 920, bx = 80, by = 290, q = B / 8, flip = g.player === E.BLACK;
      x.save();
      x.beginPath(); if (x.roundRect) x.roundRect(bx, by, B, B, 12); else x.rect(bx, by, B, B); x.clip();
      for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
        var rank = flip ? r : 7 - r, file = flip ? 7 - f : f, sq = rank * 16 + file;
        x.fillStyle = cssVar((rank + file) % 2 ? '--light-sq' : '--dark-sq'); x.fillRect(bx + f * q, by + r * q, q, q);
        if (mv && (sq === mv.from || sq === mv.to)) { x.fillStyle = cssVar('--last'); x.fillRect(bx + f * q, by + r * q, q, q); }
        var pc = pos.board[sq];
        if (pc) {
          var im = art[(pc & 8 ? 'b' : 'w') + LETTER[pc & 7]];
          if (im) { x.save(); x.shadowColor = cssVar('--piece-shadow'); x.shadowBlur = 4; x.shadowOffsetY = 3; x.drawImage(im, bx + f * q + q * 0.05, by + r * q + q * 0.05, q * 0.9, q * 0.9); x.restore(); }
        }
      }
      x.restore();
      // The moved piece's rating, as in the review.
      var cls = k > 0 && g.ratings[k - 1];
      if (cls && mv) {
        var tr = Math.floor(mv.to / 16), tf = mv.to & 7, cf = flip ? 7 - tf : tf, cr = flip ? tr : 7 - tr;
        var cx = bx + (cf + 1) * q - q * 0.2, cy = by + cr * q + q * 0.2;
        x.fillStyle = cssVar('--c-' + cls); x.beginPath(); x.arc(cx, cy, q * 0.2, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#fff'; x.font = '800 ' + Math.round(q * 0.2) + 'px ' + font; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(A.CLASSES[cls].sym, cx, cy + 1); x.textAlign = 'start'; x.textBaseline = 'alphabetic';
      }
      // The player's moves by rating, coloured like the review.
      var c = SH.counts(g), tx = 80, ty = 1270;
      x.font = '600 32px ' + font;
      A.ORDER.filter(function (id) { return c[id]; }).forEach(function (id) {
        var label = c[id] + ' ' + A.CLASSES[id].name.toLowerCase(), wdt = x.measureText(label).width;
        if (tx + wdt + 36 > W - 80) return;
        x.fillStyle = cssVar('--c-' + id); x.beginPath(); x.arc(tx + 10, ty - 11, 10, 0, Math.PI * 2); x.fill();
        x.fillStyle = cssVar('--ink'); x.fillText(label, tx + 28, ty); tx += wdt + 64;
      });
      x.fillStyle = cssVar('--accent'); x.font = '700 32px ' + font;
      x.fillText('guavachess.com · the chess bot that adapts to you', 80, 1322, W - 160);
      return cv.toDataURL('image/png');
    });
  }

  $('endShare').onclick = function () { if (endRec) shareGame(endRec, null); };
  $('rShare').onclick = function () { if (replay) shareGame(replay.rec, replay.i); };
  $('shareDone').onclick = closeShare;
  $('shareCopy').onclick = function () {
    if (!shareState) return;
    var u = SH.url(shareState.g);
    N.copy(u).then(function () { $('shareCopy').textContent = 'Link copied'; }, function () { window.prompt('Copy this link', u); });
  };
  $('shareSave').onclick = function () {
    if (!shareState || !shareState.png) return;
    var f = dataURLFile(shareState.png, 'guava-chess.png');
    if (N.has('share')) { N.share({ files: [f] }).catch(function () {}); return; }
    if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) { navigator.share({ files: [f] }).catch(function () {}); return; }
    var l = document.createElement('a'); l.href = shareState.png; l.download = 'guava-chess.png'; document.body.appendChild(l); l.click(); l.remove();
  };
  $('shareGo').onclick = function () {
    if (!shareState) return;
    var g = shareState.g, data = { title: 'Guava Chess', text: SH.shareText(g), url: SH.url(g) };
    if (N.has('share')) {
      N.share({ text: data.text, url: data.url, files: shareState.png ? [dataURLFile(shareState.png, 'guava-chess.png')] : [] }).catch(function () {});
      return;
    }
    if (!navigator.share) return;
    if (shareState.png) {
      var f = dataURLFile(shareState.png, 'guava-chess.png');
      if (navigator.canShare && navigator.canShare({ files: [f], text: data.text, url: data.url })) data.files = [f];
    }
    navigator.share(data).catch(function () { /* cancelled */ });
  };

    // ---------- your progress (report card, M8) ----------

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var RESULT = { 1: 'Won', 0: 'Lost', 0.5: 'Draw' };

  function renderProgress() {
    var body = $('progBody'), p = profile();
    body.innerHTML = '';
    body.className = 'rep';
    var rep = Rep.build(p, store.records);
    var imp = el('p', 'muted'), ib = el('button', 'link', 'Import your games from Lichess, Chess.com or a PGN file');
    ib.type = 'button'; ib.onclick = openImport; imp.appendChild(ib);
    if (!rep.games) {
      body.appendChild(el('p', 'muted', 'Finish a game and this page starts filling in: how you play in each phase, the patterns you find and miss, and why the game gives you the chances it does.'));
      imp.insertBefore(document.createTextNode('Played elsewhere? '), ib);
      body.appendChild(imp);
      return;
    }
    // Two columns on a wide screen (.cols): level and phases, then patterns and games.
    var cols = el('div', 'cols'), colA = el('div'), colB = el('div');
    cols.appendChild(colA); cols.appendChild(colB); body.appendChild(cols);
    // Rating
    colA.appendChild(el('h3', null, 'Your level'));
    if (rep.rating) {
      colA.appendChild(el('p', 'big', 'About ' + rep.rating.value));
      colA.appendChild(el('p', 'muted', 'Likely between ' + rep.rating.low + ' and ' + rep.rating.high + ', from the accuracy of your last ' + rep.rating.moves + ' moves (' + rep.rating.games + ' games). ' +
        'This is our estimate on a Lichess-like scale, not an official rating; sites differ by a few hundred points.'));
      // In another site's terms, from the player's own imported games (D74).
      var SITE = { lichess: 'Lichess', 'chess.com': 'Chess.com' };
      Rep.calibrate(p, store.records).slice(0, 2).forEach(function (c) {
        if (c.equivalent == null) return;
        var site = (SITE[c.site] || c.site) + ' ' + c.speed;
        colA.appendChild(el('p', 'calib', 'About ' + c.equivalent + ' on ' + site + '.'));
        colA.appendChild(el('p', 'muted', 'From your ' + c.games + ' imported ' + site + ' games: you were rated ' + c.siteRating + ' on average there, and the same moves rate ' + c.ours + ' here, so we add ' + (c.offset >= 0 ? c.offset : '\u2212' + Math.abs(c.offset)) + '. Your latest rating there: ' + c.latest + '.'));
      });
      eloGraph(colA, Rep.history(p, store.records));
    } else {
      colA.appendChild(el('p', 'muted', 'A few more games and we can estimate your level (' + rep.moves + ' of ' + Rep.CFG.minRatingMoves + ' moves so far).'));
    }
    // Phases
    colA.appendChild(el('h3', null, 'By phase'));
    rep.phases.forEach(function (ph) {
      var row = el('div', 'phase');
      row.appendChild(el('span', null, ph.name));
      var m = el('span', 'meter'), fill = el('i');
      fill.style.width = (ph.score == null ? 0 : ph.score * 10) + '%';
      m.appendChild(fill); row.appendChild(m);
      row.appendChild(el('span', 'n', ph.score == null ? '–' : ph.score + '/10'));
      row.appendChild(el('span', 'sub', ph.score == null ? 'Not enough moves yet (' + ph.moves + ').' : 'From ' + ph.moves + ' of your moves.'));
      row.setAttribute('aria-label', ph.name + ': ' + (ph.score == null ? 'not enough moves yet' : ph.score + ' out of 10'));
      colA.appendChild(row);
    });
    colA.appendChild(el('p', 'muted', '5 means as accurate as the rest of your game; higher is a strength, lower is where your points go.'));
    // What the brain is doing
    if (rep.working.length) {
      colA.appendChild(el('h3', null, 'What the game is working on'));
      colA.appendChild(el('p', 'muted', 'Before each game, the opponent picks a few patterns you are nearly ready for and, among the human moves it would play anyway, prefers ones that give you a chance to use them. Last game:'));
      var wl = el('ul');
      rep.working.forEach(function (w) { wl.appendChild(el('li', null, w.sentence)); });
      colA.appendChild(wl);
    }
    // Skills
    var shown = rep.skills.filter(function (s) { return s.seen > 0; });
    if (shown.length) {
      colB.appendChild(el('h3', null, 'Patterns and principles'));
      var sl = el('ul');
      shown.forEach(function (s) {
        var li = el('li'), t = el('div', 't');
        t.appendChild(el('b', null, s.name.charAt(0).toUpperCase() + s.name.slice(1)));
        t.appendChild(el('span', 'chip ' + s.status, s.status === 'strong' ? 'strong' : s.status === 'learning' ? 'learning' : 'next up'));
        li.appendChild(t);
        var line = (s.family === 'tactic' || s.family === 'mate' ? 'Found ' : 'Right ') + s.found + ' of ' + s.seen;
        if (s.recentSeen && s.recentSeen < s.seen) line += '; lately ' + s.recentFound + ' of ' + s.recentSeen;
        li.appendChild(el('span', 'muted', line + '.'));
        sl.appendChild(li);
      });
      colB.appendChild(sl);
    }
    // Evidence
    colB.appendChild(el('h3', null, 'Your games'));
    var gl = el('ul');
    rep.evidence.slice(0, 5).forEach(function (ev) {
      var li = el('li'), t = el('div', 't');
      var d = new Date(ev.when);
      var x = ev.external, vs = x ? ' vs ' + (ev.record.player === E.WHITE ? x.black : x.white) : '';
      t.appendChild(el('b', null, (RESULT[ev.score] || (x ? 'Played' : 'Unfinished')) + vs + ' in ' + ev.moves + ' moves'));
      t.appendChild(el('span', 'muted', d.toLocaleDateString([], { month: 'short', day: 'numeric', year: x && d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }) +
        (x ? ' · ' + (SITE[x.site] || 'imported') : ev.device ? ' · ' + ev.device : '')));
      if (ev.record.moves && ev.record.moves.length) {
        var b = el('button', 'btn', 'Review');
        b.onclick = function () { openReview(ev.record, { at: 'key', done: openProgress }); };
        t.appendChild(b);
      }
      li.appendChild(t);
      if (ev.moments.length) {
        li.appendChild(el('span', 'muted', ev.moments.slice(0, 4).map(function (m) { return 'move ' + m.move + ': ' + m.text; }).join('; ') + (ev.moments.length > 4 ? '; …' : '') + '.'));
      }
      gl.appendChild(li);
    });
    colB.appendChild(gl);
    var all = el('button', 'btn', 'All your games (' + Rep.games(p, store.records).length + ')');
    all.onclick = openGames;
    colB.appendChild(all);
    if (rep.imported) imp.insertBefore(document.createTextNode(rep.imported + ' of these games came from other sites. '), ib);
    colB.appendChild(imp);
    body.appendChild(el('p', 'muted', 'How this works: every move you make is checked by the game\'s own engine on your device. Your level comes from how much each move gives away (the idea behind Regan and Haworth\'s "intrinsic ratings", 2011). Patterns and principles each get their own rating, like a player rating, from the chances you met. All of it is recomputed from your games, so it is the same on every device.'));
  }

  // Level after each game (D55): the graph from report.js, with a reading
  // that follows the pointer or the keyboard (crosshair + one line of text).
  function eloGraph(parent, pts) {
    var svg = Rep.chart(pts);
    if (!svg) return;
    parent.appendChild(el('h3', null, 'Your level after each game'));
    var box = el('div');
    box.innerHTML = svg;
    var g = box.firstChild, read = el('p', 'elo-read'), cross = g.querySelector('.elo-cross');
    read.setAttribute('aria-live', 'polite');
    function say(k) {
      var pt = pts[k];
      read.textContent = 'Game ' + pt.n + ': about ' + pt.value + ' (' + pt.low + '–' + pt.high + ')' + (pt.external ? ', imported' : '') + ', ' + new Date(pt.when).toLocaleDateString([], { month: 'short', day: 'numeric' }) + '.';
      var x = +g.dataset.padl + (g.dataset.w - g.dataset.padl - g.dataset.padr) * (pts.length < 2 ? 0.5 : (pt.n - pts[0].n) / (pts[pts.length - 1].n - pts[0].n));
      cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
    }
    function rest() {
      cross.setAttribute('visibility', 'hidden');
      var a = pts[0], b = pts[pts.length - 1], d = b.value - a.value;
      read.textContent = 'From about ' + a.value + ' after game ' + a.n + ' to about ' + b.value + ' now (' + (d >= 0 ? '+' : '−') + Math.abs(d) + ').';
    }
    var at = pts.length - 1;
    function nearest(e) {
      var r = g.getBoundingClientRect(), f = (e.clientX - r.left) / r.width * g.dataset.w;
      var n = pts[0].n + (f - g.dataset.padl) / (g.dataset.w - g.dataset.padl - g.dataset.padr) * (pts[pts.length - 1].n - pts[0].n), best = 0;
      pts.forEach(function (p, k) { if (Math.abs(p.n - n) < Math.abs(pts[best].n - n)) best = k; });
      return best;
    }
    g.addEventListener('pointermove', function (e) { at = nearest(e); say(at); });
    g.addEventListener('pointerdown', function (e) { at = nearest(e); say(at); });
    g.addEventListener('pointerleave', rest);
    g.setAttribute('tabindex', '0');
    g.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { at = Math.max(0, Math.min(pts.length - 1, at + (e.key === 'ArrowLeft' ? -1 : 1))); say(at); e.preventDefault(); }
    });
    g.addEventListener('blur', rest);
    rest();
    parent.appendChild(g); parent.appendChild(read);
    parent.appendChild(el('p', 'muted', 'Each point is the estimate after that game, from it and the games before it (up to ' + Rep.CFG.window + '). The shaded band is the likely range.'));
  }

  function openProgress() {
    if ($('progressCard').classList.contains('open')) { renderProgress(); return; }
    renderProgress(); openCard('progressCard'); $('progressCard').querySelector('.box').scrollTop = 0;
    // A page of its own: the phone's back gesture returns to the game.
    if (!(history.state && history.state.progress)) { try { history.pushState({ progress: 1 }, '', '#progress'); } catch (e) { /* file:// in some browsers */ } }
  }
  window.addEventListener('popstate', function () {
    if ($('progressCard').classList.contains('open') && !(history.state && history.state.progress)) $('progressCard').classList.remove('open');
  });

  // ---------- the coach (D67, coach.js) ----------
  // One focus at a time, at the player's own pace: See it, Practise, Prove
  // it. Everything shown comes from the game records, so every device says
  // the same; only two small notes live on this device until the next game
  // records them: a focus the player swapped away from, and that they
  // opened the See it moments.
  var COACH_KEY = 'guavachess.coach';
  function coachName(id) { var c = K.byId[id]; return c ? c.name : id; }
  function coachNotes(p) {
    var all = {};
    try { all = JSON.parse(localStorage.getItem(COACH_KEY) || '{}') || {}; } catch (e) { all = {}; }
    var n = all[p.id] || {};
    return { skip: n.skip || [], seen: n.seen || {}, told: n.told || [] };
  }
  function setCoachNotes(p, n) {
    var all = {};
    try { all = JSON.parse(localStorage.getItem(COACH_KEY) || '{}') || {}; } catch (e) { all = {}; }
    all[p.id] = n;
    try { localStorage.setItem(COACH_KEY, JSON.stringify(all)); } catch (e) { /* private mode */ }
  }
  function coachPlan(p) {
    var n = coachNotes(p);
    // A swap is needed only until a game records another focus.
    if (n.skip.length) {
      var cur = Co.path(p, store.records).focus;
      if (cur && n.skip.indexOf(cur) < 0) { n.skip = []; setCoachNotes(p, n); }
    }
    return Co.plan(p, store.records, { skip: n.skip });
  }
  function coachStage(p, focus) { var pt = Co.path(p, store.records); return pt.focus === focus ? pt.stage : 'see'; }
  function pct(x) { return Math.round(x * 100); }
  function recordById(id) { return store.records.filter(function (r) { return r.id === id; })[0] || null; }
  function evidenceButton(ev, label) {
    var rec = recordById(ev.rec);
    if (!rec) return null;
    var b = el('button', 'btn', label);
    b.type = 'button';
    b.onclick = function () { $('coachCard').classList.remove('open'); openReview(rec, { at: ev.i, done: function () { openCoach(); } }); };
    return b;
  }
  function stageText(st) {
    if (st.stage === 'see') return 'See it: look at the moments below from your own games, then play.';
    if (st.stage === 'practise') return 'Practise: find it ' + st.practise.need + ' times, in games or Replays, hints allowed. Found ' + st.practise.found + ' so far.';
    if (st.prove.gapLeft > 0) return 'Prove it: play ' + st.prove.gapLeft + ' more ' + (st.prove.gapLeft === 1 ? 'game' : 'games') + ' first, so the check is that it stuck. Then find it ' + st.prove.need + ' times in ' + st.prove.window + ' chances, without hints.';
    return 'Prove it: found ' + st.prove.found + ' of your last ' + st.prove.chances + (st.prove.chances === 1 ? ' chance' : ' chances') + ' without hints. ' + st.prove.need + ' of ' + st.prove.window + ' finishes it.';
  }
  function renderCoach() {
    var body = $('coachBody'), p = profile();
    body.innerHTML = '';
    var notes = coachNotes(p), plan = coachPlan(p), path = Co.path(p, store.records);
    var read = Co.firstRead(p, store.records);
    var leak = read.leaks.filter(function (l) { return l.id === plan.focus; })[0] || Co.leaks(p, store.records).filter(function (l) { return l.id === plan.focus; })[0] || null;
    var st = path.focus === plan.focus ? path : { stage: 'see', practise: { found: 0, need: Co.CFG.practiseNeed }, prove: { gapLeft: Co.CFG.proveGap } };
    if (st.stage === 'see' && notes.seen[plan.focus]) st = { stage: 'practise', practise: st.practise, prove: st.prove };
    // A focus just finished, told back once (D72).
    var fin = path.done.filter(function (d) { return notes.told.indexOf(d.id + '@' + d.at) < 0; }).pop();
    if (fin) {
      var fr = Co.focusRecap(p, store.records, fin.id);
      var ts = el('section', 'told');
      ts.appendChild(el('p', 'kicker', 'Focus finished'));
      ts.appendChild(el('h3', null, capital(fin.name) + ' \u2713'));
      if (fr) {
        var tx = (fr.before.chances ? 'Before, you found it ' + fr.before.found + ' of ' + fr.before.chances + ' times. ' : '') +
          'While you worked on it, ' + fr.during.found + ' of ' + fr.during.chances + ', in ' + fr.games + (fr.games === 1 ? ' game' : ' games') + '. Then you proved it without hints. It stays on your skill map, and the coach checks on it now and then.';
        ts.appendChild(el('p', null, tx));
        if (fr.finds.length) {
          var frow = el('div', 'row left evidence');
          fr.finds.forEach(function (f, k) { var fb = evidenceButton(f, 'Your find ' + (k + 1) + (f.replay ? ' (replay)' : '')); if (fb) frow.appendChild(fb); });
          ts.appendChild(frow);
        }
      }
      var ok = el('button', 'btn primary', 'On to the next');
      ok.type = 'button';
      ok.onclick = function () { notes.told = notes.told.concat([fin.id + '@' + fin.at]).slice(-20); setCoachNotes(p, notes); renderCoach(); };
      var okRow = el('div', 'row left'); okRow.appendChild(ok); ts.appendChild(okRow);
      body.appendChild(ts);
    }
    // The focus
    var sec = el('section', 'focus');
    sec.appendChild(el('p', 'kicker', 'Your focus'));
    sec.appendChild(el('h3', null, capital(coachName(plan.focus))));
    var why;
    if (leak) why = 'Over your last ' + read.games + (read.games === 1 ? ' game' : ' games') + ' you found it ' + Math.round(leak.found) + ' of ' + Math.round(leak.chances) + ' times, and the misses cost you about ' + pct(leak.cost) + '% of a win a game. ' + (leak.chance >= 0.3 && leak.chance <= 0.7 ? 'You are close to getting it, so it is worth the most right now.' : 'It costs you the most, so it comes first.');
    else if (plan.reason === 'start') why = 'A good place to start: it decides many games at your level, and Guava can set it up for you.';
    else why = 'You are working on it now.';
    sec.appendChild(el('p', 'muted', why));
    var ol = el('ol', 'stages');
    [['see', 'See it'], ['practise', 'Practise'], ['prove', 'Prove it']].forEach(function (x, k) {
      var order = { see: 0, practise: 1, prove: 2, done: 3 }[st.stage];
      var li = el('li', k < order ? 'done' : k === order ? 'now' : '', x[1]);
      if (k === order) li.setAttribute('aria-current', 'step');
      ol.appendChild(li);
    });
    sec.appendChild(ol);
    sec.appendChild(el('p', null, stageText(st)));
    if (st.stalled) sec.appendChild(el('p', 'muted', 'This one is taking a while, and that is normal. You can keep going, or swap to another focus and come back to it later.'));
    var ev = (leak && leak.evidence) || [];
    if (ev.length) {
      var row = el('div', 'row left evidence');
      ev.slice(0, 2).forEach(function (e, k) {
        var r = recordById(e.rec), d = r ? new Date(r.ended) : null;
        var b = evidenceButton(e, 'Moment ' + (k + 1) + (d ? ': ' + d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', move ' + (Math.floor(e.i / 2) + 1) : ''));
        if (b) { b.addEventListener('click', function () { notes.seen[plan.focus] = true; setCoachNotes(p, notes); }); row.appendChild(b); }
      });
      sec.appendChild(row);
    }
    var acts = el('div', 'row left');
    var play = el('button', 'btn primary', store.game && store.game.moves.length && !store.game.over ? 'Back to your game' : 'Play a game');
    play.type = 'button';
    play.onclick = function () {
      if (st.stage === 'see') { notes.seen[plan.focus] = true; setCoachNotes(p, notes); }
      closeCards();
      if (!store.game || store.game.over) newGame();
      else if (!store.game.moves.length && store.game.coach && store.game.coach.focus !== plan.focus) newGame();
      else render();
    };
    acts.appendChild(play);
    var swap = el('button', 'btn swap', 'Swap focus');
    swap.type = 'button';
    swap.onclick = function () {
      notes.skip = notes.skip.concat([plan.focus]).slice(-6); setCoachNotes(p, notes);
      // A game not started yet picks up the new focus.
      if (store.game && !store.game.moves.length && !store.game.over) newGame();
      renderCoach();
    };
    acts.appendChild(swap);
    sec.appendChild(acts);
    body.appendChild(sec);
    // Replays (D70)
    var q = replayQueue(), due = q.filter(function (r) { return r.due; });
    var rs = el('section', 'replays');
    var hd = el('h3', null, 'Replays');
    hd.appendChild(el('span', 'stars', '★ ' + Co.stars(p, store.records)));
    rs.appendChild(hd);
    if (due.length) {
      rs.appendChild(el('p', 'muted', due.length + (due.length === 1 ? ' position' : ' positions') + ' from your own games, ready to try again: find the idea, then play it out. Each comes back after more games until it sticks.'));
      var rb = el('button', 'btn primary', 'Start a replay');
      rb.type = 'button';
      if (!canReplay()) { rb.disabled = true; rs.appendChild(el('p', 'muted', 'Finish the game you are playing first.')); }
      rb.onclick = function () { startReplay(due[0]); };
      rs.appendChild(rb);
    } else if (q.length) {
      var soon = q.reduce(function (a, r) { return Math.min(a, r.dueIn); }, 99);
      rs.appendChild(el('p', 'muted', q.length + (q.length === 1 ? ' position waits' : ' positions wait') + ' for you; the next is ready after ' + soon + ' more ' + (soon === 1 ? 'game' : 'games') + '.'));
    } else rs.appendChild(el('p', 'muted', 'When you miss a chance of your focus in a game, it comes back here as a short replay after a couple more games.'));
    body.appendChild(rs);
    // What costs you games, and what you're good at (the first read)
    if (read.games) {
      var cols = el('div', 'cols'), a = el('div'), b = el('div');
      cols.appendChild(a); cols.appendChild(b); body.appendChild(cols);
      a.appendChild(el('h3', null, 'What costs you the most'));
      if (read.leaks.length) {
        var ul = el('ul', 'leaks');
        read.leaks.forEach(function (l) {
          var li = el('li'), t = el('div', 't');
          t.appendChild(el('b', null, capital(l.name)));
          if (l.id === plan.focus) t.appendChild(el('span', 'chip learning', 'focus'));
          li.appendChild(t);
          li.appendChild(el('span', 'muted', 'Missed ' + Math.round(l.missed) + ' of ' + Math.round(l.chances) + '; about ' + pct(l.cost) + '% of a win a game.'));
          var m = el('span', 'meter'), fill = el('i');
          fill.style.width = Math.min(100, pct(l.cost) * 2) + '%';
          m.appendChild(fill); li.appendChild(m);
          ul.appendChild(li);
        });
        a.appendChild(ul);
      } else a.appendChild(el('p', 'muted', 'Nothing has cost you much yet. A few more games and this fills in.'));
      b.appendChild(el('h3', null, 'What you do well'));
      if (read.strengths.length) {
        var sl = el('ul');
        read.strengths.forEach(function (x) { sl.appendChild(el('li', null, capital(x.name) + ': found ' + Math.round(x.found) + ' of ' + Math.round(x.chances) + '.')); });
        b.appendChild(sl);
      } else b.appendChild(el('p', 'muted', 'Strengths show up once you have found a pattern at least three times.'));
      if (path.done.length) {
        b.appendChild(el('h3', null, 'Finished'));
        var dl = el('ul');
        path.done.forEach(function (d) { dl.appendChild(el('li', null, capital(d.name) + ', in ' + d.games + (d.games === 1 ? ' game' : ' games') + '.')); });
        b.appendChild(dl);
      }
      body.appendChild(el('p', 'muted', 'From your last ' + read.games + (read.games === 1 ? ' game' : ' games') + (read.imported ? ' (' + read.imported + ' imported)' : '') + '. A focus ends when your games show you have it, not on a date: go as fast or as slowly as you like.'));
    } else {
      body.appendChild(el('p', 'muted', 'Play a game, or import your games from Lichess or Chess.com, and the coach reads them: what costs you the most, what you do well, and what to work on first.'));
    }
    // Milestones (D72): earned once, never on a date.
    var ms = Co.milestones(p, store.records), got = ms.filter(function (m) { return m.earned; });
    var nextM = ms.filter(function (m) { return !m.earned && m.have > 0; }).sort(function (a, b) { return (b.have / b.need) - (a.have / a.need); })[0];
    if (got.length || nextM) {
      var msec = el('section', 'milestones');
      msec.appendChild(el('h3', null, 'Milestones'));
      var mul = el('ul', 'badges');
      got.forEach(function (m) { mul.appendChild(el('li', 'badge', m.name)); });
      if (got.length) msec.appendChild(mul);
      if (nextM) msec.appendChild(el('p', 'muted', 'Next: ' + nextM.name + ' (' + nextM.have + ' of ' + nextM.need + ').'));
      body.appendChild(msec);
    }
    // Skill map (D72): every skill the game tracks, where you are with it.
    var map = Co.skillMap(p, store.records);
    var smap = el('section', 'skillmap');
    smap.appendChild(el('h3', null, 'Skill map'));
    var STATE = { finished: 'finished', focus: 'focus now', strong: 'strong', working: 'costs you', met: 'met', 'new': 'not met yet' };
    map.forEach(function (f) {
      var fam = el('div', 'fam');
      fam.appendChild(el('h4', null, f.label));
      var ful = el('ul', 'skills'), fresh = [];
      f.skills.forEach(function (s) {
        if (s.state === 'new') { fresh.push(s.name); return; }
        var li = el('li', 'sk ' + s.state);
        li.appendChild(el('span', 'nm', capital(s.name)));
        li.appendChild(el('span', 'st', STATE[s.state] + (s.chances ? ' \u00b7 ' + s.found + '/' + s.chances : '')));
        li.title = capital(s.name) + ': ' + STATE[s.state];
        ful.appendChild(li);
      });
      if (ful.childNodes.length) fam.appendChild(ful);
      if (fresh.length) fam.appendChild(el('p', 'muted fresh', 'Not met yet: ' + fresh.join(', ') + '.'));
      smap.appendChild(fam);
    });
    var legend = el('p', 'muted', 'Found / chances over your last ' + Co.CFG.window + ' games. Finished skills were a focus you proved.');
    smap.appendChild(legend);
    body.appendChild(smap);
    var links = el('p', 'muted');
    var pb = el('button', 'link', 'Your progress'); pb.type = 'button'; pb.onclick = function () { $('coachCard').classList.remove('open'); openProgress(); };
    var ib = el('button', 'link', 'Import your games'); ib.type = 'button'; ib.onclick = function () { $('coachCard').classList.remove('open'); openImport(); };
    links.appendChild(pb); links.appendChild(document.createTextNode(' · ')); links.appendChild(ib);
    body.appendChild(links);
  }
  function openCoach() {
    renderCoach();
    if ($('coachCard').classList.contains('open')) return;
    openCard('coachCard'); $('coachCard').querySelector('.box').scrollTop = 0;
    if (!(history.state && history.state.coach)) { try { history.pushState({ coach: 1 }, '', '#coach'); } catch (e) { /* file:// in some browsers */ } }
  }
  window.addEventListener('popstate', function () {
    if ($('coachCard').classList.contains('open') && !(history.state && history.state.coach)) $('coachCard').classList.remove('open');
  });

  // ---------- your games (D64) ----------
  // Every past game, newest first; a tap opens its review, and Done comes
  // back here, to the same place in the list.
  var gamesView = { filter: 'all', shown: 40, scroll: 0 };
  function renderGames() {
    var body = $('gamesBody'), p = profile(), Rv = Rep;
    body.innerHTML = '';
    var every = Rv.games(p, store.records), list = gamesView.filter === 'all' ? every : Rv.games(p, store.records, gamesView.filter);
    if (!every.length) {
      body.appendChild(el('p', 'muted', 'No games yet. Finish a game and it shows up here, ready to go through again.'));
      return;
    }
    if (every.some(function (g) { return g.site; })) {
      var f = el('div', 'segctl gfilter');
      f.setAttribute('role', 'group'); f.setAttribute('aria-label', 'Which games');
      [['all', 'All'], ['here', 'Played here'], ['imported', 'Imported']].forEach(function (o) {
        var b = el('button', null, o[1]);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(gamesView.filter === o[0]));
        b.onclick = function () { gamesView.filter = o[0]; gamesView.shown = 40; renderGames(); };
        f.appendChild(b);
      });
      body.appendChild(f);
    }
    body.appendChild(el('p', 'muted', list.length + (list.length === 1 ? ' game' : ' games') + '. Tap one to go through it, and move any piece there to try your own line.'));
    var ul = el('ul', 'glist'), year = new Date().getFullYear();
    list.slice(0, gamesView.shown).forEach(function (g) {
      var li = el('li'), b = el('button', 'g'), d = new Date(g.when);
      b.type = 'button';
      var res = el('span', 'res ' + (g.score === 1 ? 'won' : g.score === 0 ? 'lost' : ''), g.outcome);
      if (g.how) res.appendChild(el('small', null, 'by ' + g.how));
      var who = el('span', 'who');
      who.appendChild(el('b', null, 'vs ' + g.opponent));
      var bits = [d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() !== year ? 'numeric' : undefined }),
        g.moves + (g.moves === 1 ? ' move' : ' moves'), 'you had ' + g.color];
      if (g.site) bits.push(SITE[g.site] || 'imported');
      if (g.found || g.missed) bits.push(g.found + ' of ' + (g.found + g.missed) + ' chances found');
      who.appendChild(el('span', null, bits.join(' · ')));
      b.appendChild(res); b.appendChild(who); b.appendChild(el('span', 'go', '›'));
      b.setAttribute('aria-label', g.outcome + (g.how ? ' by ' + g.how : '') + ' vs ' + g.opponent + ', ' + bits.join(', ') + '. Review');
      b.onclick = function () {
        gamesView.scroll = $('gamesCard').querySelector('.box').scrollTop;
        openReview(g.record, { at: 'key', done: function () { openGames(true); } });
      };
      li.appendChild(b); ul.appendChild(li);
    });
    body.appendChild(ul);
    if (list.length > gamesView.shown) {
      var more = el('button', 'btn', 'Show more (' + (list.length - gamesView.shown) + ' left)');
      more.onclick = function () { var y = $('gamesCard').querySelector('.box').scrollTop; gamesView.shown += 40; renderGames(); $('gamesCard').querySelector('.box').scrollTop = y; };
      body.appendChild(more);
    }
  }
  function openGames(back) {
    if (back !== true) gamesView = { filter: gamesView.filter, shown: 40, scroll: 0 };
    // From Progress, this page takes its place in the history, so the back
    // gesture returns to the game (a back() and a push here would race).
    var fromPage = $('progressCard').classList.contains('open');
    $('progressCard').classList.remove('open');
    renderGames(); openCard('gamesCard');
    $('gamesCard').querySelector('.box').scrollTop = back === true ? gamesView.scroll : 0;
    try {
      if (fromPage && history.state && history.state.progress) history.replaceState({ games: 1 }, '', '#games');
      else if (!(history.state && history.state.games)) history.pushState({ games: 1 }, '', '#games');
    } catch (e) { /* file:// in some browsers */ }
  }
  window.addEventListener('popstate', function () {
    if ($('gamesCard').classList.contains('open') && !(history.state && history.state.games)) $('gamesCard').classList.remove('open');
  });

  // ---------- importing games from other sites (D51, import.js) ----------

  // store.imports: { queue: [items], done, failed, total, names: { lichess, chesscom } }.
  // The queue survives a reload; judging resumes where it stopped.
  var IM = window.ChessImport, impWorker = null, impBusy = false, impNow = null, impMsg = '', impPick = null;
  var SITE = { lichess: 'Lichess', 'chess.com': 'Chess.com' };

  function imports() {
    if (!store.imports) store.imports = { queue: [], done: 0, failed: 0, total: 0, names: {} };
    return store.imports;
  }
  function haveIds() {
    var have = {};
    store.records.forEach(function (r) { have[r.id] = 1; });
    imports().queue.forEach(function (x) { have[x.id] = 1; });
    return have;
  }
  function enqueue(games, name, cap, from) {
    var im = imports(), r = IM.prepare(games, name, haveIds());
    var items = r.items.sort(function (a, b) { return (b.info.ended || 0) - (a.info.ended || 0); });
    var extra = items.length > cap ? items.length - cap : 0;
    items = items.slice(0, cap);
    if (!im.queue.length) { im.done = 0; im.failed = 0; im.total = 0; }
    im.queue = im.queue.concat(items); im.total += items.length;
    var sk = r.skipped, parts = [];
    if (sk['already in']) parts.push(sk['already in'] + ' already here');
    if (sk.bullet) parts.push(sk.bullet + ' bullet');
    if (sk['too short']) parts.push(sk['too short'] + ' too short');
    if (sk.variant) parts.push(sk.variant + ' variants');
    if (sk['not yours']) parts.push(sk['not yours'] + ' not played by ' + name);
    if (sk.unreadable) parts.push(sk.unreadable + ' unreadable');
    if (extra) parts.push(extra + ' older ones (we take the newest ' + cap + ')');
    impMsg = (items.length ? 'Found ' + items.length + ' new game' + (items.length === 1 ? '' : 's') + ' from ' + from + '.' : 'No new games to import from ' + from + '.') +
      (parts.length ? ' Skipped: ' + parts.join(', ') + '.' : '');
    save();
    renderImport();
    pumpImport();
  }

  function finishItem(rec, err) {
    var im = imports();
    im.queue.shift();
    impBusy = false; impNow = null;
    if (rec && !store.records.some(function (r) { return r.id === rec.id; })) {
      ensureProfile();
      var p = profile();
      rec.profile = p.id;
      store.records.push(rec);
      store.profiles[p.id] = R.rebuild(R.identityOf(p), store.records);
      im.done++;
      if (store.account) syncSoon();
    } else if (err) { im.failed++; diag('import', { e: String(err).slice(0, 80) }); }
    save();
    renderImport();
    if ($('progressCard').classList.contains('open')) renderProgress();
    setTimeout(pumpImport, 30);
  }

  function pumpImport() {
    var im = store.imports;
    if (impBusy || !im || !im.queue.length) return;
    ensureProfile();
    var item = im.queue[0], pid = profile().id;
    impBusy = true; impNow = { ply: 0, of: item.moves.length };
    if (impWorker === null) {
      try { impWorker = new Worker('import-worker.js'); impWorker.onmessage = onImpMsg; impWorker.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); impWorker.terminate(); impWorker = false; if (impBusy) mainThreadImport(im.queue[0], profile().id); }; }
      catch (e) { impWorker = false; }
    }
    if (impWorker) impWorker.postMessage({ id: item.id, item: item, profile: pid });
    else mainThreadImport(item, pid);
  }
  function onImpMsg(e) {
    var d = e.data, im = store.imports;
    if (!im || !im.queue.length || d.id !== im.queue[0].id) return;
    if (d.record) finishItem(d.record);
    else if (d.error) finishItem(null, d.error);
    else { impNow = { ply: d.ply, of: d.of }; renderImportStatus(); }
  }
  // No worker (opened from disk): one move at a time between frames, and
  // never while the opponent is thinking.
  function mainThreadImport(item, pid) {
    var a;
    try { a = IM.analyser(item, pid); } catch (e) { finishItem(null, e && e.message || e); return; }
    (function tick() {
      if (busy) { setTimeout(tick, 200); return; }
      var done;
      try { done = a.step(); } catch (e) { finishItem(null, e && e.message || e); return; }
      impNow = { ply: a.ply(), of: item.moves.length }; renderImportStatus();
      if (done) finishItem(a.record()); else setTimeout(tick, 15);
    })();
  }

  function renderImportStatus() {
    var box = $('impStatus');
    if (!box) return;
    box.innerHTML = '';
    if (impMsg) box.appendChild(el('p', null, impMsg));
    var im = store.imports;
    if (im && im.queue.length) {
      var n = im.total - im.queue.length + 1, frac = impNow && impNow.of ? impNow.ply / impNow.of : 0;
      var x = im.queue[0].info;
      box.appendChild(el('p', null, 'Checking game ' + n + ' of ' + im.total + ': ' + x.white + ' vs ' + x.black + '. You can keep playing; it carries on in the background.'));
      var m = el('span', 'meter'), f = el('i');
      f.style.width = Math.round(((n - 1 + frac) / im.total) * 100) + '%';
      m.appendChild(f); box.appendChild(m);
      m.setAttribute('role', 'progressbar'); m.setAttribute('aria-valuemin', '0'); m.setAttribute('aria-valuemax', String(im.total)); m.setAttribute('aria-valuenow', String(n - 1));
    } else if (im && im.total) {
      box.appendChild(el('p', null, 'Done: ' + im.done + ' game' + (im.done === 1 ? '' : 's') + ' added' + (im.failed ? ', ' + im.failed + ' could not be read' : '') + '. Your progress now includes them.'));
      var b = el('button', 'btn', 'See your progress');
      b.type = 'button'; b.onclick = openProgress; box.appendChild(b);
    }
    if (impPick) {
      var row = el('div', 'row left'), lab = el('label', null, 'Which player is you? ');
      var sel = document.createElement('select');
      impPick.names.slice(0, 12).forEach(function (n) { var o = document.createElement('option'); o.value = n.name; o.textContent = n.name + ' (' + n.n + ' game' + (n.n === 1 ? '' : 's') + ')'; sel.appendChild(o); });
      lab.appendChild(sel); row.appendChild(lab);
      var go = el('button', 'btn primary', 'Import');
      go.type = 'button';
      go.onclick = function () { var g = impPick.games; impPick = null; enqueue(g, sel.value, IM.CFG.maxFileGames, 'your file'); };
      row.appendChild(go); box.appendChild(row);
    }
  }
  function renderImport() {
    var im = imports();
    if (document.activeElement !== $('impLi') && !$('impLi').value) $('impLi').value = im.names.lichess || '';
    if (document.activeElement !== $('impCc') && !$('impCc').value) $('impCc').value = im.names.chesscom || '';
    renderImportStatus();
  }
  function openImport() { renderImport(); openCard('importCard'); }

  function siteFail(site, r) {
    if (r && r.status === 404) return 'No ' + site + ' player has that username.';
    if (r && r.status === 429) return site + ' asked us to wait. Try again in a minute.';
    return 'Could not reach ' + site + '. Check the connection, or download your games there as a PGN file and choose it below.';
  }
  function cleanName(v) { return String(v || '').trim().replace(/^@/, ''); }
  function fromLichess(user) {
    imports().names.lichess = user; save();
    impMsg = 'Asking Lichess for your games…'; renderImportStatus();
    fetch(IM.lichessUrl(user), { headers: { Accept: 'application/x-chess-pgn' } }).then(function (r) {
      if (!r.ok) throw r;
      return r.text();
    }).then(function (t) { enqueue(IM.parse(t), user, IM.CFG.maxGames, 'Lichess'); }, function (r) { impMsg = siteFail('Lichess', r); renderImportStatus(); });
  }
  function fromChesscom(user) {
    imports().names.chesscom = user; save();
    impMsg = 'Asking Chess.com for your games…'; renderImportStatus();
    fetch(IM.chesscomArchivesUrl(user)).then(function (r) {
      if (!r.ok) throw r;
      return r.json();
    }).then(function (j) {
      var months = IM.chesscomMonths(j), games = [], have = haveIds();
      // Newest months first, until there are enough games worth importing.
      function next() {
        var enough = IM.prepare(games, user, have).items.length >= IM.CFG.maxGames;
        if (!months.length || enough) { enqueue(games, user, IM.CFG.maxGames, 'Chess.com'); return; }
        fetch(months.shift()).then(function (r) { if (!r.ok) throw r; return r.json(); }).then(function (m) {
          IM.chesscomPgns(m).forEach(function (pgn) { games = games.concat(IM.parse(pgn)); });
          next();
        }, function (r) { if (games.length) enqueue(games, user, IM.CFG.maxGames, 'Chess.com'); else { impMsg = siteFail('Chess.com', r); renderImportStatus(); } });
      }
      next();
    }, function (r) { impMsg = siteFail('Chess.com', r); renderImportStatus(); });
  }
  function fromText(text) {
    var games = IM.parse(text).filter(function (g) { return g.moves.length; });
    if (!games.length) { impMsg = 'No games found. A PGN game has tags like [White "…"] and moves like 1. e4 e5.'; impPick = null; renderImportStatus(); return; }
    var names = IM.names(games), me = (profile() && profile().name || '').toLowerCase();
    var known = [imports().names.lichess, imports().names.chesscom, store.account && store.account.username].filter(Boolean).map(function (x) { return x.toLowerCase(); });
    var sure = names.filter(function (n) { return known.indexOf(n.name.toLowerCase()) >= 0 || n.name.toLowerCase() === me; })[0];
    // You are in every game of your own file: take that name without asking.
    if (!sure && names.length && names[0].n === games.length && (names.length < 2 || names[1].n < games.length)) sure = names[0];
    impMsg = '';
    if (sure) { impPick = null; enqueue(games, sure.name, IM.CFG.maxFileGames, 'your file'); }
    else { impPick = { games: games, names: names }; impMsg = 'Found ' + games.length + ' game' + (games.length === 1 ? '' : 's') + '.'; renderImportStatus(); }
  }

  function moveLabel(p) { return p.fullmove + (p.turn === E.BLACK ? '…' : '.'); }

  // ---------- why a move gained or lost points (D76) ----------
  // Every rated slip in the review says why: a principle when one names it,
  // the line that follows (step through it on the board), the better move's
  // line, other replies that punish it too, and the other good moves.
  var Why = window.ChessWhy;
  function whyNames(rec, j, P) {
    var mine = P[j].turn === rec.player, who = (rec.external && IM.opponentName(rec)) || 'Guava';
    var nm = { mover: mine ? 'you' : who, other: mine ? who : 'you', player: mine };
    var x = mine && (rec.plies || []).filter(function (q) { return q.i === j; })[0];
    var o = x && (x.prin || []).filter(function (q) { return !q.found && q.detail; })[0];
    if (o) nm.prin = o.detail;
    return nm;
  }
  function whyFor(j, bu) {
    var a = replay.an, all = a.why || (a.why = {}), key = j + ':' + (bu || ''), it = all[key];
    if (it) return it.x || null;
    if (!a.P[j] || !a.rec.moves[j]) return null;
    all[key] = { running: true };
    runAnalysis({ kind: 'why', pos: a.P[j], uci: a.rec.moves[j], entry: a.list[j] || null, bu: bu || null, ctx: {} }, function (r) {
      if (!r || !r.line) { delete all[key]; return; }
      var x = null;
      try { x = Why.explain(a.P[j], r, whyNames(a.rec, j, a.P)); } catch (e) { diag('why', { e: String(e && e.message || e).slice(0, 80) }); }
      all[key] = { x: x || { reason: '' } };
      if (replay && replay.an === a && !replay.alt && replay.view && replay.view.why === j) showFrame(true);
    });
    return null;
  }
  function renderWhy(v) {
    if (v.why == null || !Why) return;
    var box = $('replayMsg'), j = v.why, x = whyFor(j, v.whyBest);
    if (!x) { box.appendChild(el('span', 'muted', ' Working out why…')); return; }
    if (!x.reason) return;
    var P = replay.an.P, rec = replay.rec, ps = E.toSAN(P[j], E.fromUCI(P[j], rec.moves[j]));
    if (v.whyMode === 'replace') box.textContent = 'Move ' + v.moment.move + ' ' + v.moment.title + ': ' + ps + ' (orange).';
    if (v.whyMode !== 'lines') {
      box.appendChild(document.createTextNode(' '));
      box.appendChild(el('b', null, 'Why: '));
      box.appendChild(document.createTextNode(x.reason));
    }
    if (v.whyMode === 'replace' && x.bestLine && x.bestLine.length) box.appendChild(document.createTextNode(' ' + E.toSAN(P[j], E.fromUCI(P[j], x.bestLine[0])) + ' (green) was better.'));
    // Lines are for a finished game: in the mid-game reveal they would be
    // an engine assistant on the live game (same rule as what-if, D64).
    if (!replay.live) {
      var walkBtn = function (label, moves, intro, end) {
        var b = el('button', 'link why', label);
        b.type = 'button';
        b.onclick = function () { walkLine(j, moves, intro, end); };
        box.appendChild(document.createTextNode(' '));
        box.appendChild(b);
      };
      if (x.line && x.line.length > 1) walkBtn('See what happens', x.line, 'What happens after ' + ps + ': ' + x.lineSan + '.', capital(x.lineWords) + '.');
      if (x.bestLine && x.bestLine.length) {
        var bs = E.toSAN(P[j], E.fromUCI(P[j], x.bestLine[0]));
        walkBtn('See ' + bs, x.bestLine, 'The better move, ' + bs + ': ' + x.bestSan + '.', capital(x.bestWords) + '.');
      }
    }
    if (x.others) box.appendChild(document.createTextNode(' ' + x.others));
    if (x.alts) box.appendChild(document.createTextNode(' ' + x.alts));
  }
  // Step through a line on the board, as a what-if line (D64) that starts
  // before the move it explains.
  function walkLine(j, moves, intro, end) {
    if (!replay || replay.live) return;
    if (recap) endRecap();
    var Rv = window.ChessReview, v = Rv.line(replay.an.P[j]);
    for (var n = 0; n < moves.length; n++) if (!Rv.extend(v, moves[n])) break;
    v.i = 0; v.k = replay.i; v.walk = { intro: intro, end: end, n: v.moves.length };
    replay.alt = v; selected = -1;
    document.body.classList.add('whatif');
    renderStrip(); showFrame(); pumpWhatIf();
  }

  // What the review shows for the current frame: the text, the arrows, and
  // the rating badge on the square the last move went to.
  function frameView() {
    var f = replay.frames[replay.i], k = replay.i, rec = replay.rec, a = replay.an;
    var v = { msg: '', arrows: null, badge: null, cls: 'msg' };
    if (replay.alt) {
      var w = window.ChessReview.whatIf(replay.alt, rec, A), wk = replay.alt.walk;
      v.msg = w.msg; v.arrows = w.arrows; v.badge = w.badge;
      // A line from "why" (D76): say what it shows, and how it ends.
      if (wk && replay.alt.i === 0) v.msg = wk.intro + ' Step through it with the arrows, or move a piece to try something else.';
      else if (wk && replay.alt.i === wk.n && replay.alt.P.length === wk.n + 1) v.msg += ' ' + wk.end;
      v.cls = 'msg whatif' + (w.good == null ? '' : ' moment ' + (w.good ? 'good' : 'bad'));
      return v;
    }
    if (replay.tab === 'key' && f.moment) {
      v.msg = f.msg; v.arrows = f.arrows; v.cls = 'msg moment ' + (f.moment.good ? 'good' : 'bad');
      // A costly move's text gives way to the reason; a chance, a slip or a
      // principle already names its idea, so only the lines are added.
      if (!f.moment.good) { v.why = f.moment.i; v.whyBest = f.moment.bu; v.whyMode = f.moment.kind === 'mistake' ? 'replace' : 'lines'; v.moment = f.moment; }
      return v;
    }
    if (k === 0) {
      v.msg = 'The start.';
      if (a.next >= a.P.length) {
        var sum = A.summary(a.list, a.P, rec.player);
        var parts = A.ORDER.filter(function (c) { return sum.counts[c]; }).map(function (c) { return sum.counts[c] + ' ' + A.CLASSES[c].name.toLowerCase(); });
        if (parts.length) v.msg += ' Your moves: ' + parts.join(', ') + '.';
      } else v.msg += ' Rating every move… (' + a.next + ' of ' + a.P.length + ')';
      return v;
    }
    var prev = replay.P[k - 1], uci = rec.moves[k - 1], c = classOf(k - 1), e = a.list[k - 1];
    var who = prev.turn === rec.player ? 'You' : (rec.external && IM.opponentName(rec)) || 'Guava';
    v.msg = 'Move ' + moveLabel(prev) + ' ' + who + ' played ' + replay.sans[k - 1] + '.';
    if (c) {
      var info = A.CLASSES[c], m = E.fromUCI(prev, uci);
      v.msg += ' ' + info.name + '.';
      if (m) v.badge = { sq: m.to, cls: c, sym: info.sym };
      v.cls = 'msg moment ' + (info.good ? 'good' : 'bad');
      if (!info.good && e.bu && e.bu !== uci) {
        var bm = E.fromUCI(prev, e.bu);
        if (bm) { v.msg += ' ' + E.toSAN(prev, bm) + ' was best.'; v.arrows = [{ from: bm.from, to: bm.to, kind: 'best' }]; }
        v.why = k - 1; v.whyBest = e.bu;
      }
    } else if (a.next < a.P.length) v.msg += ' Rating…';
    return v;
  }

  function renderStrip() {
    var strip = $('rStrip');
    strip.innerHTML = '';
    $('tabAll').setAttribute('aria-selected', String(replay.tab === 'all'));
    $('tabKey').setAttribute('aria-selected', String(replay.tab === 'key'));
    $('mCount').textContent = replay.marks.length ? '(' + replay.marks.length + ')' : '';
    var v = replay.alt;
    if (v) {
      // The line: where it left the game, then its moves.
      var b0 = document.createElement('button'), p0 = v.P[0];
      b0.dataset.k = 0;
      b0.className = 'from';
      b0.textContent = 'From ' + moveLabel(p0);
      b0.setAttribute('aria-label', 'Start of your line, move ' + moveLabel(p0));
      b0.onclick = function () { stepTo(0); };
      strip.appendChild(b0);
      v.sans.forEach(function (san, j) {
        var b = document.createElement('button'), p = v.P[j];
        b.dataset.k = j + 1;
        b.className = 'alt';
        if (p.turn === E.WHITE || j === 0) b.appendChild(el('span', 'no', p.fullmove + (p.turn === E.WHITE ? '.' : '…')));
        b.appendChild(document.createTextNode(san));
        b.onclick = function () { stepTo(j + 1); };
        strip.appendChild(b);
      });
    } else if (replay.tab === 'all') {
      replay.sans.forEach(function (san, k) {
        var b = document.createElement('button');
        b.dataset.k = k + 1;
        var p = replay.P[k];
        if (p.turn === E.WHITE || k === 0) b.appendChild(el('span', 'no', p.fullmove + (p.turn === E.WHITE ? '.' : '…')));
        b.appendChild(document.createTextNode(san));
        b.onclick = function () { stepTo(k + 1); };
        strip.appendChild(b);
        updateChip(k);
      });
    } else {
      if (!replay.marks.length) strip.appendChild(el('span', 'no', 'No big moments in this game.'));
      replay.marks.forEach(function (k) {
        var mo = replay.frames[k].moment, b = document.createElement('button');
        b.dataset.k = k;
        b.appendChild(el('span', 'cls ' + (mo.good ? 'best' : 'mistake'), mo.good ? '✓' : '!'));
        b.appendChild(document.createTextNode(mo.move + ' ' + mo.title));
        b.onclick = function () { stepTo(k); };
        strip.appendChild(b);
      });
    }
  }
  // Put move k's rating badge on its chip in the All moves strip.
  function updateChip(k) {
    if (!replay || replay.tab !== 'all' || replay.alt) return;
    var b = $('rStrip').querySelector('button[data-k="' + (k + 1) + '"]'), c = classOf(k);
    if (!b || !c || b.querySelector('.cls')) return;
    var badge = el('span', 'cls ' + c, A.CLASSES[c].sym);
    badge.title = A.CLASSES[c].name;
    b.appendChild(badge);
    b.setAttribute('aria-label', b.textContent.replace(A.CLASSES[c].sym, '') + ', ' + A.CLASSES[c].name.toLowerCase());
  }

  function renderEvalBar() {
    var a = replay.an, v = replay.alt, e = v ? v.list[v.i] : a.list[replay.i], bar = $('evalBar');
    var b = $('board');
    if (b.offsetHeight) bar.style.height = b.offsetHeight + 'px';
    bar.classList.toggle('flip', flipped);
    var cp = e ? A.evalWhite(e, viewPos()) : null;
    if (cp == null) { $('evalNum').textContent = ''; return; }
    var w = A.winPct(cp);
    $('evalFill').style.height = w.toFixed(1) + '%';
    var mate = Math.abs(cp) > window.ChessSearch.MATE - 1000;
    var txt = mate ? '#' : (Math.abs(cp) / 100).toFixed(Math.abs(cp) >= 1000 ? 0 : 1);
    var num = $('evalNum');
    num.textContent = txt;
    // The number sits at the end of the side that is better, like most boards.
    var whiteBottom = !flipped, atBottom = (cp >= 0) === whiteBottom;
    num.style.top = atBottom ? '' : '3px'; num.style.bottom = atBottom ? '3px' : '';
    num.style.color = cp >= 0 ? 'var(--eval-black)' : 'var(--eval-white)';
    bar.setAttribute('title', (cp >= 0 ? 'White ' : 'Black ') + (mate ? 'mates' : 'is ahead by ' + txt));
  }

  function showFrame(soft) {
    var v = frameView();
    replay.view = v;
    $('replayMsg').textContent = v.msg;
    $('replayMsg').className = v.cls;
    renderWhy(v);
    // Until the player first tries a line of their own, say they can (D64).
    var tried = true; try { tried = !!localStorage.getItem(WHATIF_KEY); } catch (e) { /* private mode */ }
    $('rHint').hidden = tried || !!replay.alt || replay.live;
    var onKey = replay.tab === 'key' && replay.marks.length, n = navNow();
    $('rFirst').disabled = n.first == null; $('rPrev').disabled = n.prev == null;
    $('rNext').disabled = n.next == null; $('rLast').disabled = n.last == null;
    $('rPrev').setAttribute('aria-label', onKey ? 'Previous moment' : 'Previous move');
    $('rNext').setAttribute('aria-label', onKey ? 'Next moment' : 'Next move');
    $('rFirst').setAttribute('aria-label', onKey ? 'First moment' : 'First move');
    $('rLast').setAttribute('aria-label', onKey ? 'Last moment' : 'Last move');
    var strip = $('rStrip'), on = strip.querySelector('button.on');
    if (on) on.classList.remove('on');
    var cur = strip.querySelector('button[data-k="' + (replay.alt ? replay.alt.i : replay.i) + '"]');
    if (cur) {
      cur.classList.add('on');
      if (!soft) {
        var l = cur.offsetLeft - strip.offsetLeft, r = l + cur.offsetWidth;
        if (l < strip.scrollLeft + 8 || r > strip.scrollLeft + strip.clientWidth - 8) strip.scrollLeft = Math.max(0, l - strip.clientWidth / 2 + cur.offsetWidth / 2);
      }
    }
    render();
    renderEvalBar();
  }
  window.addEventListener('resize', function () { if (replay) renderEvalBar(); });


  // ---------- rendering ----------

  var squares = [], squareHTML = [];
  function buildBoard() {
    boardEl.innerHTML = '';
    squares = []; squareHTML = [];
    for (var i = 0; i < 64; i++) {
      var b = document.createElement('button');
      b.className = 'sq';
      b.setAttribute('role', 'gridcell');
      b.tabIndex = -1;
      b.dataset.i = i;
      boardEl.appendChild(b);
      squares.push(b);
    }
    arrowsEl = document.createElementNS(SVGNS, 'svg');
    arrowsEl.setAttribute('viewBox', '0 0 8 8');
    arrowsEl.setAttribute('class', 'arrows');
    arrowsEl.setAttribute('aria-hidden', 'true');
    boardEl.appendChild(arrowsEl);
  }

  // Visual index (0 top-left) → 0x88 square.
  function sqAt(i) {
    var row = i >> 3, col = i & 7;
    var rank = flipped ? row : 7 - row, file = flipped ? 7 - col : col;
    return rank * 16 + file;
  }
  function indexOf(sq) {
    var rank = sq >> 4, file = sq & 7;
    var row = flipped ? rank : 7 - rank, col = flipped ? 7 - file : file;
    return row * 8 + col;
  }

  function lastMove() {
    var g = store.game;
    if (!g || !g.moves.length) return null;
    var u = g.moves[g.moves.length - 1];
    return { from: E.parseSquare(u.slice(0, 2)), to: E.parseSquare(u.slice(2, 4)) };
  }

  function render() {
    var g = store.game;
    var view = replay ? viewPos() : pos;
    var last = replay ? replay.frames[replay.i].last : lastMove();
    if (replay && replay.alt) last = replay.alt.i ? E.fromUCI(replay.alt.P[replay.alt.i - 1], replay.alt.moves[replay.alt.i - 1]) : replay.frames[replay.alt.k].last;
    var targets = {};
    if (selected >= 0) {
      E.legalMoves(view).forEach(function (m) { if (m.from === selected) targets[m.to] = m.captured ? 'cap' : 'q'; });
    }
    var checkSq = E.inCheck(view) ? view.kings[view.turn ? 1 : 0] : -1;
    var hs = replay ? null : hintSquares(g);
    for (var i = 0; i < 64; i++) {
      var sq = sqAt(i), el = squares[i], p = view.board[sq];
      var cls = 'sq ' + (((sq >> 4) + (sq & 7)) % 2 ? 'l' : 'd');
      if (last && (sq === last.from || sq === last.to)) cls += ' last';
      if (sq === selected) cls += ' sel';
      if (sq === checkSq) cls += ' check';
      if (targets[sq]) cls += ' hint' + (targets[sq] === 'cap' ? ' cap' : '');
      if (hs && hs.level >= 1 && sq === hs.from) cls += ' hintfrom';
      if (hs && hs.level >= 2 && sq === hs.to) cls += ' hintto';
      el.className = cls;
      var html = '';
      if (p) html += pieceHTML(p);
      var row = i >> 3, col = i & 7;
      if (col === 0) html += '<span class="coord r">' + ((sq >> 4) + 1) + '</span>';
      if (row === 7) html += '<span class="coord f">' + 'abcdefgh'.charAt(sq & 7) + '</span>';
      // Only touch squares that changed: rebuilding all 64 images on every
      // move made Safari flash the whole board (Yadnyesh, iPhone, 2026-12-09).
      if (squareHTML[i] !== html) { el.innerHTML = html; squareHTML[i] = html; }
      el.setAttribute('aria-label', E.squareName(sq) + (p ? ' ' + (p & 8 ? 'black ' : 'white ') + NAMES[p & 7] : ''));
      el.tabIndex = (i === (cursor >= 0 ? indexOf(cursor) : 0)) ? 0 : -1;
    }
    var you = g.player;
    $('youDot').className = 'dot ' + (you === E.WHITE ? 'w' : 'b');
    $('oppDot').className = 'dot ' + (you === E.WHITE ? 'b' : 'w');
    $('youName').textContent = profile().name;
    $('profileName').textContent = profile().name;
    $('profileAv').textContent = (profile().name || '?').trim().charAt(0).toUpperCase() || '?';
    var status = '';
    if (replay) status = replay.alt ? 'What if' : 'Review';
    else if (g.over) status = g.replay ? 'Replay done' : g.over.score === 1 ? 'You won' : g.over.score === 0 ? 'Guava won' : 'Draw';
    else if (busy && pos.turn !== you) status = '';
    else status = E.inCheck(pos) ? 'Check! Your move' : 'Your move';
    // A key moment (D58, D62): the board wears an accent ring until the move.
    var keyed = !!(keyState(g) || {}).alert;
    boardEl.classList.toggle('keyed', keyed);
    if (keyed && !E.inCheck(pos)) status = 'Your move · key moment';
    $('status').textContent = status;
    // The plan (D52): which patterns this game steers toward, while it is on;
    // at a key moment, the alert or how the key move went (D58).
    renderKey(g);
    $('oppNote').textContent = busy && !g.over ? 'thinking' : '';
    $('oppNote').className = 'note' + (busy && !g.over ? ' thinking' : '');
    $('undoBtn').disabled = busy || !!g.over || !g.plies.some(function (x) { return x.by === 'p'; });
    $('resignBtn').disabled = !!g.over || !g.plies.some(function (x) { return x.by === 'p'; });
    slide(view, last);
    drawArrows(replay && replay.view ? replay.view.arrows : (hs && hs.level >= 3 ? [{ from: hs.from, to: hs.to, kind: 'best' }] : null), replay && replay.view ? replay.view.badge : null);
  }

  // Analysis arrows over the board, as in chess videos: green for the
  // move that was there, orange for the move played, red for a threat.
  // Colours come from CSS custom properties (classes), so themes apply.
  var SVGNS = 'http://www.w3.org/2000/svg', arrowsEl = null;
  function drawArrows(list, badge) {
    if (!arrowsEl) return;
    while (arrowsEl.firstChild) arrowsEl.removeChild(arrowsEl.firstChild);
    if (badge) drawBadge(badge);
    (list || []).forEach(function (a) {
      if (a.from == null || a.to == null || a.from === a.to) return;
      var i = indexOf(a.from), j = indexOf(a.to);
      var x1 = (i & 7) + 0.5, y1 = (i >> 3) + 0.5, x2 = (j & 7) + 0.5, y2 = (j >> 3) + 0.5;
      // A knight's move bends at a right angle, as in analysis boards:
      // along the long side first, then the short one.
      var adx = Math.abs(x2 - x1), ady = Math.abs(y2 - y1);
      var knight = (adx === 1 && ady === 2) || (adx === 2 && ady === 1);
      var pts = [[x1, y1]];
      if (knight) pts.push(adx === 2 ? [x2, y1] : [x1, y2]);
      pts.push([x2, y2]);
      var p0 = pts[pts.length - 2];
      var dx = x2 - p0[0], dy = y2 - p0[1], len = Math.sqrt(dx * dx + dy * dy), ux = dx / len, uy = dy / len;
      var head = 0.42, w = 0.17, tipX = x2 - ux * 0.12, tipY = y2 - uy * 0.12;
      var bx = tipX - ux * head, by = tipY - uy * head;
      // Start a little off the piece's centre, along the first leg.
      var sx = pts[1][0] - x1, sy = pts[1][1] - y1, sl = Math.sqrt(sx * sx + sy * sy);
      pts[0] = [x1 + sx / sl * 0.18, y1 + sy / sl * 0.18];
      pts[pts.length - 1] = [bx, by];
      var g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('class', 'arrow ' + (a.kind || 'best') + (knight ? ' knight' : ''));
      var line = document.createElementNS(SVGNS, 'polyline');
      line.setAttribute('points', pts.map(function (p) { return p[0].toFixed(3) + ',' + p[1].toFixed(3); }).join(' '));
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke-width', w);
      var tri = document.createElementNS(SVGNS, 'polygon');
      tri.setAttribute('points', [tipX, tipY, bx - uy * 0.24, by + ux * 0.24, bx + uy * 0.24, by - ux * 0.24].map(function (v) { return v.toFixed(3); }).join(' '));
      g.appendChild(line); g.appendChild(tri);
      arrowsEl.appendChild(g);
    });
  }

  // A move's rating, as a small round badge at the top right of its square.
  function drawBadge(b) {
    var i = indexOf(b.sq), x = (i & 7) + 0.84, y = (i >> 3) + 0.16;
    var g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'badge');
    var c = document.createElementNS(SVGNS, 'circle');
    c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 0.2);
    c.setAttribute('style', 'fill: var(--c-' + b.cls + ')');
    var t = document.createElementNS(SVGNS, 'text');
    t.setAttribute('x', x); t.setAttribute('y', y + 0.09); t.setAttribute('text-anchor', 'middle');
    t.textContent = b.sym;
    g.appendChild(c); g.appendChild(t);
    arrowsEl.appendChild(g);
  }

  // Slide the piece that just moved from its old square (a few frames,
  // compositor only). Skipped for drags and when motion is reduced.
  var slideKey = '', skipSlide = false;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function slide(view, last) {
    var key = last ? last.from + '-' + last.to + '-' + E.toFEN(view).split(' ')[0] : '';
    if (key === slideKey) return;
    var first = !slideKey;
    slideKey = key;
    if (first || !last || skipSlide || (reduceMotion && reduceMotion.matches)) { skipSlide = false; return; }
    var a = squares[indexOf(last.from)], b = squares[indexOf(last.to)], img = b && b.querySelector('.pc');
    if (!a || !img || !img.animate) return;
    var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    img.style.zIndex = 3;
    var anim = img.animate([{ transform: 'translate(' + (ra.left - rb.left) + 'px,' + (ra.top - rb.top) + 'px)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
    anim.onfinish = function () { img.style.zIndex = ''; };
  }

  // ---------- input ----------

  var drag = null; // { from, x, y, ghost, moved }

  // The board takes moves in the game, on the player's turn; in a review,
  // for whichever side is to move in the position in view (what if, D64).
  function inputPos() { return replay ? viewPos() : pos; }
  function canMoveNow() {
    if (replay) return !replay.live && !E.status(viewPos()).over;
    var g = store.game;
    return !busy && !g.over && pos.turn === g.player;
  }

  function movesFrom(sq) { return E.legalMoves(inputPos()).filter(function (m) { return m.from === sq; }); }
  function commitMove(m) { if (replay) whatIfMove(m); else playerMove(m); }

  function tryMove(from, to) {
    var ms = movesFrom(from).filter(function (m) { return m.to === to; });
    if (!ms.length) return false;
    if (ms.length > 1) { askPromotion(ms); return true; }
    commitMove(ms[0]);
    return true;
  }

  function tapSquare(sq) {
    if (!canMoveNow()) return;
    var at = inputPos(), p = at.board[sq];
    if (selected >= 0 && selected !== sq && tryMove(selected, sq)) return;
    if (p && (p & 8) === at.turn && movesFrom(sq).length) selected = selected === sq ? -1 : sq;
    else selected = -1;
    render();
  }

  boardEl.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.sq');
    if (!el) return;
    var sq = sqAt(+el.dataset.i);
    cursor = sq;
    if (!canMoveNow()) return;
    var at = inputPos(), p = at.board[sq];
    var wasSelected = selected;
    tapSquare(sq);
    if (p && (p & 8) === at.turn && selected === sq) {
      drag = { from: sq, x: e.clientX, y: e.clientY, ghost: null, wasSelected: wasSelected === sq };
      boardEl.setPointerCapture(e.pointerId);
    }
  });

  boardEl.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (!drag.ghost) {
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 6) return;
      var g = document.createElement('img');
      var from = squares[indexOf(drag.from)];
      g.className = 'pc ghost';
      g.alt = '';
      g.draggable = false;
      g.src = pieceSrc(inputPos().board[drag.from]);
      g.style.width = g.style.height = (from.getBoundingClientRect().width * 1.08) + 'px';
      document.body.appendChild(g);
      drag.ghost = g;
      squares[indexOf(drag.from)].classList.add('dragfrom');
    }
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
  });

  function endDrag(e) {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.ghost) {
      d.ghost.remove();
      skipSlide = true;   // a dragged piece is already where it lands
      var el = document.elementFromPoint(e.clientX, e.clientY);
      el = el && el.closest ? el.closest('.sq') : null;
      if (el && !tryMove(d.from, sqAt(+el.dataset.i))) render();
      else if (!el) render();
    }
  }
  boardEl.addEventListener('pointerup', endDrag);
  boardEl.addEventListener('pointercancel', function () { if (drag && drag.ghost) drag.ghost.remove(); drag = null; render(); });

  function askPromotion(moves) {
    var box = $('promoChoices');
    box.innerHTML = '';
    [5, 4, 3, 2].forEach(function (t) {
      var m = moves.filter(function (x) { return x.promo === t; })[0];
      var b = document.createElement('button');
      b.setAttribute('aria-label', NAMES[t]);
      b.innerHTML = pieceHTML(t | (inputPos().turn ? 8 : 0));
      b.onclick = function () { closeCards(); commitMove(m); };
      box.appendChild(b);
    });
    openCard('promoCard');
    box.firstChild.focus();
  }

  document.addEventListener('keydown', function (e) {
    var open = document.querySelector('.card.open');
    if (e.key === 'Escape') {
      if (open && open.id === 'shareCard') { closeShare(); return; }
      if (open && open.id !== 'endCard') { closeCards(); return; }
      if (replay && !open) { if (replay.alt) exitWhatIf(); else closeReview(); return; }
      selected = -1; render(); return;
    }
    if (open || e.target.tagName === 'INPUT') return;
    var k = e.key;
    if (k === 'u' || k === 'U') { takeBack(); return; }
    if (k === 'f' || k === 'F') { flipped = !flipped; render(); return; }
    if (k === 'n' || k === 'N') { confirmNew(); return; }
    if (k === '?' || k === 'h' || k === 'H') { openCard('helpCard'); return; }
    // On a focused square of the review board, the keys move pieces (what
    // if, D64); elsewhere they step through the game.
    var onBoard = e.target && e.target.classList && e.target.classList.contains('sq');
    if (replay && !onBoard) {
      if (k === 'ArrowLeft') stepBy(-1);
      if (k === 'ArrowRight') stepBy(1);
      if (k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); stepMoment(-1); }
      if (k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); stepMoment(1); }
      if (k === 'Home') { e.preventDefault(); go('first'); }
      if (k === 'End') { e.preventDefault(); go('last'); }
      return;
    }
    var dir = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (dir) {
      e.preventDefault();
      if (cursor < 0) cursor = selected >= 0 ? selected : (store.game.player === E.WHITE ? 0x14 : 0x64);
      var i = indexOf(cursor), row = (i >> 3) + dir[0], col = (i & 7) + dir[1];
      if (row >= 0 && row < 8 && col >= 0 && col < 8) cursor = sqAt(row * 8 + col);
      render(); squares[indexOf(cursor)].focus();
      return;
    }
    if ((k === 'Enter' || k === ' ') && cursor >= 0) { e.preventDefault(); tapSquare(cursor); squares[indexOf(cursor)].focus(); }
  });

  // ---------- cards, profiles, buttons ----------

  function openCard(id) {
    closeCards();
    var card = $(id), box = card.querySelector('.box');
    card.classList.add('open');
    // Focus the main button for keyboards, without scrolling the card to it
    // (Progress opened scrolled to the bottom).
    var b = card.querySelector('.btn.primary') || card.querySelector('.btn');
    if (b) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } }
    if (box) box.scrollTop = 0;
  }
  function closeCards() {
    var wasPage = $('progressCard').classList.contains('open') || $('gamesCard').classList.contains('open') || $('coachCard').classList.contains('open');
    Array.prototype.forEach.call(document.querySelectorAll('.card.open'), function (c) { if (c.id !== 'welcomeCard') c.classList.remove('open'); });
    if (wasPage && history.state && (history.state.progress || history.state.games || history.state.coach)) history.back();
  }

  var newArmed = 0;
  function confirmNew() {
    var g = store.game;
    var inProgress = g && !g.over && g.plies.some(function (x) { return x.by === 'p'; });
    if (inProgress && Date.now() - newArmed > 2500) {
      newArmed = Date.now();
      $('newBtn').lastChild.textContent = 'Sure?';
      setTimeout(function () { $('newBtn').lastChild.textContent = 'New game'; }, 2500);
      return;
    }
    // An abandoned game counts as a loss for flow, gently: half weight.
    if (inProgress) endRecord(g, profile());
    $('newBtn').lastChild.textContent = 'New game';
    newGame();
  }

  // ---------- account and sync (D27-D29, sync.js) ----------

  var N = window.GuavaNative, nativeKeys = N.has('passkey'), RP_ID = 'guavachess.com';
  var client = nativeKeys ? new Y.Client('https://' + RP_ID + '/api', null, N.credentials) : new Y.Client('/api'), syncTimer = 0, syncing = false, acctMsg = '', renaming = false, recovering = false;
  var canAccount = Y.available(location, navigator, nativeKeys);

  client.noLogs = function () { return !diagOn(); };

  function syncSoon(ms) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, ms == null ? 4000 : ms);
  }
  function syncNow(keepalive) {
    if (!store.account || syncing || !canAccount) return;
    syncing = true;
    client.sync(store, keepalive).then(function (c) {
      syncing = false;
      gameSig = sigOf(store.game);
      try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* full */ }
      if (c.game) resumeRemote();
      else if (c.records) render();
      if ($('profileCard').classList.contains('open')) renderProfiles();
    }, function (e) {
      syncing = false;
      diag('sync', { s: e && e.status || 0 });
      if (e && e.status === 401) { Y.unlink(store); store.askedAccount = false; save(); welcomeMsg = 'You were signed out. Sign in again to keep playing.'; renderAccount(); gate(); }
      // Offline or the server is away: try again later; play goes on.
    });
  }
  // Another device moved on in this game: show it here.
  function resumeRemote() {
    diag('remote', { n: store.game.moves.length });
    requestId++; busy = false; selected = -1; replay = null;
    $('replayBar').classList.remove('open');
    document.body.classList.remove('reviewing', 'whatif');
    closeCards();
    rebuild();
    flipped = store.game.player === E.BLACK;
    render();
    if (!store.game.over && pos.turn !== store.game.player) askOpponent('opening', null);
  }

  function signedIn(res, fromProfile) {
    Y.link(store, res.account, res.token, fromProfile);
    acctMsg = '';
    if (!store.game) newGame(); else { save(); render(); }
    syncNow();
    renderAccount();
    gate();
    afterSignIn();
  }
  // Show a recovery code once, with a way to copy it.
  function showCode(code, lead) {
    if (!code) return;
    $('codeLead').textContent = lead || 'Your account is ready.';
    $('codeText').textContent = code;
    $('copyCode').textContent = 'Copy';
    $('copyCode').onclick = function () {
      N.copy(code).then(function () { $('copyCode').textContent = 'Copied'; }, function () { /* select it instead */ });
    };
    closeCards();
    openCard('codeCard');
  }

  function failed(e) {
    acctMsg = e && e.name === 'NotAllowedError' ? 'Cancelled.' : 'That didn\'t work' + (e && e.message ? ' (' + e.message + ')' : '') + '. Try again in a moment.';
    renderAccount();
  }

  function button(text, fn, primary) {
    var b = document.createElement('button');
    b.className = 'btn' + (primary ? ' primary' : ''); b.textContent = text; b.onclick = fn;
    return b;
  }

  // ---------- accounts (D42): every player has one ----------
  // One online account per player, with a username unique across all
  // players and a passkey. No local players. Where accounts can't work
  // (opened from disk, a copy on another site, a browser without passkeys)
  // the game plays without one, as before.
  // The first game needs no account (Yadnyesh, 2026-12-09); once a game is
  // finished on this device, the next one starts after signing up.
  function needsAccount() {
    if (!canAccount) return false;
    if (store.account) return !store.account.username;
    // In the app the account stays optional (Yadnyesh, 2026-12-22, D77).
    return !nativeKeys && playedHere();
  }
  // Imported games (D51) are not games played here.
  function playedHere() { return !!store.guestDone || (store.records || []).some(function (r) { return !r.external; }); }
  // The app asks once, after the first game, whether it may send logs
  // (D77), unless another page is already up.
  function askLogs() {
    if (!inAppShell() || diagAnswer() !== null || !playedHere() || document.querySelector('.card.open')) return;
    openCard('logsCard');
  }
  // The app offers an account once, after the first game, and again when
  // the player signs out or is signed out.
  function offerAccount() { return nativeKeys && !store.account && !store.askedAccount && playedHere(); }
  var welcomeMode = 'create', welcomeMsg = '', checkTimer = 0, checkSeq = 0;

  function gate() {
    if (offerAccount()) { store.askedAccount = true; save(); openWelcome(welcomeMsg); return true; }
    if (!needsAccount()) { $('welcomeCard').classList.remove('open'); return false; }
    welcomeMode = store.account ? 'username' : (welcomeMode === 'recover' ? 'recover' : 'create');
    closeCards();
    renderWelcome();
    $('welcomeCard').classList.add('open');
    return true;
  }

  // The welcome page by choice, during the free game: it can be closed.
  function openWelcome(msg) {
    welcomeMode = 'create'; welcomeMsg = msg || '';
    closeCards();
    renderWelcome();
    $('welcomeCard').classList.add('open');
  }

  function p(text, cls) { var e = document.createElement('p'); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  // The username field with a live check: shape here, availability on the
  // server a moment after typing stops.
  function usernameField(body, initial, onReady) {
    var label = document.createElement('label');
    label.textContent = 'Choose a username'; label.htmlFor = 'userName';
    var input = document.createElement('input');
    input.id = 'userName'; input.maxLength = 20; input.value = initial || '';
    input.autocomplete = 'username'; input.autocapitalize = 'none'; input.spellcheck = false;
    input.setAttribute('autocorrect', 'off');
    var hint = p('', 'hint'); hint.id = 'userHint'; hint.setAttribute('aria-live', 'polite');
    input.setAttribute('aria-describedby', 'userHint');
    var state = { ok: false, value: '' };
    function set(text, cls) { hint.textContent = text; hint.className = 'hint' + (cls ? ' ' + cls : ''); }
    function check() {
      var u = input.value.trim(), seq = ++checkSeq;
      state.ok = false; state.value = u;
      clearTimeout(checkTimer);
      if (!u) { set('3 to 20 letters, digits or _. Other players will see it.'); onReady(state); return; }
      var shape = Y.usernameShape(u);
      if (shape) { set(shape, 'bad'); onReady(state); return; }
      if (store.account && store.account.name && u.toLowerCase() === store.account.name.toLowerCase()) { state.ok = true; set('That\'s your name now.', 'ok'); onReady(state); return; }
      set('Checking…');
      checkTimer = setTimeout(function () {
        client.checkUsername(u).then(function (r) {
          if (seq !== checkSeq) return;
          state.ok = !!r.available;
          set(r.available ? u + ' is free.' : r.reason === 'taken' || !r.reason ? u + ' is taken. Try another.' : r.reason, r.available ? 'ok' : 'bad');
          onReady(state);
        }, function () { if (seq === checkSeq) { set('Can\'t check right now. Are you online?', 'bad'); onReady(state); } });
      }, 350);
      onReady(state);
    }
    input.addEventListener('input', check);
    body.appendChild(label); body.appendChild(input); body.appendChild(hint);
    setTimeout(check, 0);   // after the caller has made its buttons
    return { input: input, state: state };
  }

  function renderWelcome() {
    var body = $('welBody');
    body.innerHTML = '';
    if (welcomeMsg) body.appendChild(p(welcomeMsg, 'hint bad'));
    var legacy = profile(), games = legacy && !(store.owners || {})[legacy.id] ? legacy.games : 0;
    if (welcomeMode === 'username') {
      body.appendChild(el('h2', null, 'Pick your username'));
      body.appendChild(p('Every player now has a username of their own, unique across Guava Chess. Your games and progress stay as they are.', 'muted'));
      var nameOf = (store.account.name || '').replace(/[^A-Za-z0-9_]/g, '');
      var f = usernameField(body, /^[A-Za-z]/.test(nameOf) && nameOf.toLowerCase() !== 'you' ? nameOf : '', function (st) { save1.disabled = !st.ok; });
      var save1 = button('Save username', function () {
        save1.disabled = true;
        client.rename(store, f.input.value.trim(), nativeKeys ? RP_ID : location.hostname.replace(/^www\./, '')).then(function () {
          welcomeMsg = ''; save(); render(); gate(); afterSignIn();
        }, function (e) { welcomeMsg = e && e.status === 409 ? 'That username was just taken. Try another.' : 'That didn\'t work. Try again in a moment.'; renderWelcome(); });
      }, true);
      save1.classList.add('big'); save1.disabled = !f.state.ok;
      f.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !save1.disabled) save1.onclick(); });
      body.appendChild(save1);
      body.appendChild(el('div', 'alt')).appendChild(button('Sign out', function () { signOut(); }));
      setTimeout(function () { f.input.focus(); }, 0);
      return;
    }
    if (welcomeMode === 'recover') {
      body.appendChild(el('h2', null, 'Sign in with a recovery code'));
      var ci = document.createElement('input');
      ci.id = 'recoveryInput'; ci.placeholder = 'XXXXX-XXXXX-XXXXX-XXXXX'; ci.setAttribute('aria-label', 'Recovery code');
      ci.autocapitalize = 'characters'; ci.spellcheck = false;
      body.appendChild(ci);
      body.appendChild(p('', 'hint'));
      var go = button('Sign in', function () {
        var from = store.current;
        client.recover(ci.value).then(function (res) {
          welcomeMode = 'create'; welcomeMsg = '';
          signedIn(res, from);
          showCode(res.code, 'You are back in. Your old recovery code no longer works; here is your new one. Then add a passkey on this device under Your account.');
        }, function (e) { welcomeMsg = e && e.status === 401 ? 'That code didn\'t work.' : 'That didn\'t work. Try again in a moment.'; renderWelcome(); });
      }, true);
      go.classList.add('big');
      ci.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.onclick(); });
      body.appendChild(go);
      body.appendChild(el('div', 'alt')).appendChild(button('Back', function () { welcomeMode = 'create'; welcomeMsg = ''; renderWelcome(); }));
      setTimeout(function () { ci.focus(); }, 0);
      return;
    }
    var played = store.records.some(function (r) { return !r.external; });
    body.appendChild(el('h2', null, played && !nativeKeys ? 'Create your account to keep playing' : 'Create your account'));
    if (played && !welcomeMsg) body.appendChild(p((nativeKeys ? 'It\'s free and optional.' : 'Your first game was on the house.') + ' An account keeps your games, your progress and your opponent, which has been learning how you play, on every device.', 'muted'));
    var g = usernameField(body, '', function (st) { create.disabled = !st.ok; });
    var create = button('Create account', function () {
      var n = g.input.value.trim();
      create.disabled = true;
      var pr = profile(); pr.name = n;
      client.register(n, R.identityOf(pr)).then(function (res) { welcomeMsg = ''; signedIn(res, null); showCode(res.code); }, function (e) {
        welcomeMsg = e && e.name === 'NotAllowedError' ? '' : e && e.status === 409 ? 'That username was just taken. Try another.' : 'That didn\'t work' + (e && e.message ? ' (' + e.message + ')' : '') + '. Try again in a moment.';
        renderWelcome();
      });
    }, true);
    create.classList.add('big'); create.disabled = !g.state.ok;
    g.input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !create.disabled) create.onclick(); });
    body.appendChild(create);
    body.appendChild(p('No password: your device saves a passkey you unlock with your face, fingerprint or PIN (' + (nativeKeys ? 'kept in iCloud Keychain' : 'iCloud Keychain, Google Password Manager or Windows Hello') + '). Your games then follow you to every device.' +
      (games ? ' The ' + games + (games === 1 ? ' game' : ' games') + ' already played on this device come with you.' : ''), 'muted'));
    var alt = el('div', 'alt');
    alt.appendChild(p('Already have an account?', 'muted'));
    alt.appendChild(button('Sign in with your passkey', function () {
      var from = store.current;
      client.login().then(function (res) { welcomeMsg = ''; signedIn(res, from); }, function (e) {
        welcomeMsg = e && e.name === 'NotAllowedError' ? '' : 'That didn\'t work. Try again in a moment.'; renderWelcome();
      });
    }));
    alt.appendChild(button('Use a recovery code', function () { welcomeMode = 'recover'; welcomeMsg = ''; renderWelcome(); }));
    if (!needsAccount()) alt.appendChild(button(playedHere() ? 'Not now' : 'Not now: play your first game', function () { $('welcomeCard').classList.remove('open'); }));
    body.appendChild(alt);
    setTimeout(function () { g.input.focus(); }, 0);
  }

  // First visit: How to play once the account is ready.
  function afterSignIn() {
    if (needsAccount()) return;
    if (!store.seenHelp && !$('codeCard').classList.contains('open')) { store.seenHelp = true; save(); openCard('helpCard'); }
  }

  // Sign out: send what's left, then this device forgets the account and
  // its games (they are in the account).
  function signOut(msg) {
    var done = function () {
      if (store.account) client.logout(store);
      var keep = { seenHelp: store.seenHelp, owners: store.owners };
      store = emptyStore(); store.seenHelp = keep.seenHelp; store.owners = keep.owners; store.guestDone = true;
      ensureProfile(); newGame();
      welcomeMode = 'create'; welcomeMsg = msg || '';
      save(); gate();
    };
    if (store.account && store.account.username) client.sync(store).then(done, done); else done();
  }

  function renderAccount() {
    var t = $('acctText'), row = $('acctBtns');
    row.innerHTML = '';
    if (!canAccount) {
      t.textContent = 'To keep your games on all your devices, play at guavachess.com and create an account there.';
      return;
    }
    var a = store.account;
    if (!a) {
      t.textContent = (nativeKeys ? 'You are playing without an account.' : 'You are playing your free game without an account.') + ' An account keeps your games and progress on every device.';
      row.appendChild(button('Create account or sign in', function () { openWelcome(); }, true));
      return;
    }
    var when = a.at ? ' Last synced ' + new Date(a.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.' : '';
    t.innerHTML = '';
    t.appendChild(document.createTextNode('Signed in as '));
    var b = document.createElement('b'); b.textContent = a.name; t.appendChild(b);
    t.appendChild(document.createTextNode('. Your games follow you to any device where you sign in with your passkey.' + when +
      (nativeKeys ? '' : ' Signed in by scanning a QR code with your phone, or switching between Apple, Google and Windows? Add a passkey here so this device can sign in on its own.') + (acctMsg ? ' ' + acctMsg : '')));
    if (renaming) {
      var holder = el('div', 'welcome'); holder.style.padding = '0'; holder.style.width = '100%';
      var f = usernameField(holder, a.name, function (st) { saveName.disabled = !st.ok; });
      row.appendChild(holder);
      var saveName = button('Save', function () {
        client.rename(store, f.input.value.trim(), nativeKeys ? RP_ID : location.hostname.replace(/^www\./, '')).then(function () { renaming = false; acctMsg = ''; save(); renderAccount(); render(); },
          function (e) { acctMsg = e && e.status === 409 ? 'That username was just taken.' : 'That didn\'t work. Try again in a moment.'; renaming = false; renderAccount(); });
      }, true);
      saveName.disabled = true;
      row.appendChild(saveName);
      row.appendChild(button('Cancel', function () { renaming = false; renderAccount(); }));
      setTimeout(function () { f.input.focus(); f.input.select(); }, 0);
      return;
    }
    row.appendChild(button('Change username', function () { renaming = true; renderAccount(); }));
    row.appendChild(button('Add a passkey', function () {
      client.addPasskey(store).then(function (n) {
        acctMsg = 'Passkey added. This account now has ' + n + ' passkeys.'; save(); renderAccount();
      }, function (e) {
        if (e && e.name === 'InvalidStateError') { acctMsg = 'This device already has a passkey for this account.'; renderAccount(); }
        else failed(e);
      });
    }));
    row.appendChild(button(a.recovery ? 'New recovery code' : 'Get a recovery code', function () {
      client.newRecoveryCode(store).then(function (code) { save(); showCode(code, 'Your new recovery code. The old one no longer works.'); }, failed);
    }, !a.recovery));
    row.appendChild(button('Sync now', function () { syncNow(); }));
    row.appendChild(button('Sign out', function () { signOut(); }));
    var del = button('Delete account', function () {
      if (del.textContent !== 'Sure? This can\'t be undone') { del.textContent = 'Sure? This can\'t be undone'; return; }
      client.remove(store).then(function () { store.account = null; signOut('Your account and its games were deleted.'); }, failed);
    });
    row.appendChild(del);
  }
  function renderProfiles() { renderAccount(); }

  $('profileBtn').onclick = function () { renderAccount(); openCard('profileCard'); };
  $('closeProfiles').onclick = closeCards;
  // Menu (top left, where most games keep it): progress, players, how to
  // play, theme.
  $('menuBtn').onclick = function () { renderTheme(); renderSound(); openCard('menuCard'); };
  $('closeMenu').onclick = closeCards;
  $('mProgress').onclick = openProgress;
  $('mGames').onclick = openGames;
  $('closeGames').onclick = closeCards;
  $('mPlayers').onclick = function () { renderAccount(); openCard('profileCard'); };
  $('mHelp').onclick = function () { openCard('helpCard'); };
  // Sound (D62): a soft chime when a key moment appears and when you find
  // it. Made with Web Audio (no files); on by default, off in the menu.
  // Browsers only allow sound after a tap or key press, which every game
  // has before its first key moment.
  var SOUND_KEY = 'guavachess.sound', audio = null;
  function soundOn() { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch (e) { return true; } }
  function audioCtx() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audio) { try { audio = new AC(); } catch (e) { audio = null; } }
    if (audio && audio.state === 'suspended') { try { audio.resume(); } catch (e) { /* no sound */ } }
    return audio;
  }
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { if (soundOn()) audioCtx(); }, { capture: true, passive: true }); });
  // Notes (Hz) and gaps (s): a calm rising pair for "look", a bright
  // three-note rise for "found". Quiet (peak 0.14), bell-like decay.
  var CHIMES = { key: [[659.25, 0], [987.77, 0.16]], found: [[783.99, 0], [987.77, 0.12], [1318.5, 0.24]] };
  function chime(kind) {
    if (!soundOn() || !CHIMES[kind]) return;
    var ac = audioCtx();
    if (!ac || ac.state !== 'running') return;
    var t0 = ac.currentTime + 0.02;
    CHIMES[kind].forEach(function (n) {
      var o = ac.createOscillator(), g = ac.createGain(), t = t0 + n[1];
      o.type = 'sine'; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.14, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + 0.95);
    });
    if (window.__chimes) window.__chimes.push(kind);   // QA hook (tools/qa-keys.js)
  }
  function renderSound() {
    var on = soundOn();
    $('sndOn').setAttribute('aria-pressed', String(on)); $('sndOff').setAttribute('aria-pressed', String(!on));
  }
  $('sndOn').onclick = function () { try { localStorage.removeItem(SOUND_KEY); } catch (e) { /* storage off */ } renderSound(); chime('key'); };
  $('sndOff').onclick = function () { try { localStorage.setItem(SOUND_KEY, 'off'); } catch (e) { /* storage off */ } renderSound(); };

  // Theme (D40): Auto follows the device (light, dark, or switching at
  // sunset, as the player set it there); Light or Dark stays put. theme.js
  // applies the saved choice before first paint.
  function themeChoice() { try { var t = localStorage.getItem('theme'); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; } }
  function renderTheme() {
    var t = themeChoice();
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-theme-choice') === t)); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (b) {
    b.onclick = function () {
      var t = b.getAttribute('data-theme-choice');
      try { if (t === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', t); } catch (e) { /* storage off */ }
      if (t === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
      renderTheme(); render();
    };
  });
  $('closeHelp').onclick = closeCards;
  $('logsYes').onclick = function () { setDiag(true); closeCards(); };
  $('logsNo').onclick = function () { setDiag(false); closeCards(); };
  $('codeDone').onclick = function () { closeCards(); afterSignIn(); };
  function renderDiagToggle() { $('diagToggle').textContent = diagOn() ? 'Stop sending logs' : inAppShell() ? 'Send logs' : 'Start sending logs again'; }
  $('diagToggle').onclick = function () {
    setDiag(!diagOn());
  };
  renderDiagToggle();
  $('copyDiag').onclick = function () {
    var recent = store.records.slice(-5).map(function (r) { return { id: r.id, ended: r.ended, device: r.device, moves: (r.moves || []).length, diag: r.diag || null }; });
    var text = JSON.stringify({ ua: uaShort(), maia: document.documentElement.getAttribute('data-maia'), game: store.game ? store.game.diag || null : null, recent: recent });
    N.copy(text).then(function () { $('copyDiag').textContent = 'Copied'; }, function () { /* no clipboard */ });
  };
  $('newBtn').onclick = confirmNew;
  $('againBtn').onclick = newGame;
  $('rDone').onclick = closeReview;
  $('rBack').onclick = exitWhatIf;
  $('tabAll').onclick = function () { setTab('all'); };
  $('rFlip').onclick = function () { flipped = !flipped; render(); if (replay) renderEvalBar(); };
  $('tabKey').onclick = function () { setTab('key'); };
  $('progressBtn').onclick = openCoach;
  $('endProgress').onclick = openCoach;
  $('mCoach').onclick = openCoach;
  $('closeCoach').onclick = closeCards;
  $('closeProgress').onclick = closeCards;
  $('mImport').onclick = openImport;
  $('closeImport').onclick = closeCards;
  $('impLiForm').onsubmit = function (e) { e.preventDefault(); var u = cleanName($('impLi').value); if (u) fromLichess(u); };
  $('impCcForm').onsubmit = function (e) { e.preventDefault(); var u = cleanName($('impCc').value); if (u) fromChesscom(u); };
  $('impRead').onclick = function () { if ($('impText').value.trim()) fromText($('impText').value); };
  $('impFile').onchange = function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (f.size > IM.CFG.maxFileBytes) { impMsg = 'That file is too big (over ' + Math.round(IM.CFG.maxFileBytes / 1048576) + ' MB). Export fewer games and try again.'; renderImportStatus(); return; }
    var fr = new FileReader();
    fr.onload = function () { fromText(String(fr.result || '')); };
    fr.onerror = function () { impMsg = 'Could not read that file.'; renderImportStatus(); };
    fr.readAsText(f);
  };
  setTimeout(pumpImport, 1500);   // resume an import a reload interrupted
  $('rFirst').onclick = function () { go('first'); };
  $('rpCoach').onclick = function () { openCoach(); };
  $('rpPlay').onclick = function () { closeCards(); newGame(); };
  $('recapPause').onclick = recapPause;
  $('recapNext').onclick = recapNext;
  $('recapDone').onclick = closeReview;
  $('recapVideo').onclick = function () { if (replay) makeVideo(replay.rec); };
  $('vidCancel').onclick = closeVideo;
  $('vidSave').onclick = saveVideo;
  $('recapVideo').hidden = !canVideo();
  $('recapFull').onclick = function () { var at = replay ? replay.i : 0; endRecap(); if (replay) { replay.tab = replay.marks.indexOf(at) >= 0 ? 'key' : 'all'; renderStrip(); showFrame(); } };
  $('rPrev').onclick = function () { go('prev'); };
  $('rNext').onclick = function () { go('next'); };
  $('rLast').onclick = function () { go('last'); };
  $('undoBtn').onclick = takeBack;
  $('flipBtn').onclick = function () { flipped = !flipped; render(); };
  $('resignBtn').onclick = function () {
    if ($('resignBtn').lastChild.textContent !== 'Sure?') {
      $('resignBtn').lastChild.textContent = 'Sure?';
      setTimeout(function () { $('resignBtn').lastChild.textContent = 'Resign'; }, 2500);
      return;
    }
    $('resignBtn').lastChild.textContent = 'Resign';
    resign();
  };

  // ---------- native bridge (apps) ----------

  function haptic(kind) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic) window.webkit.messageHandlers.haptic.postMessage(kind);
      else if (window.AndroidBridge && window.AndroidBridge.haptic) window.AndroidBridge.haptic(kind);
    } catch (e) { /* no shell */ }
  }

  // ---------- start ----------

  // Inside the iOS / Android app there is no site to go back to.
  var inApp = /[?&]app=/.test(location.search) ||
    !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic) || !!window.AndroidBridge;
  if (inApp) document.documentElement.classList.add('in-app');
  setupTip();

  buildBoard();
  ensureProfile();
  if (store.game && store.profiles[store.current]) {
    try { rebuild(); } catch (e) { store.game = null; }
  }
  if (!store.game) newGame();
  else {
    flipped = store.game.player === E.BLACK;
    render();
    if (store.game.over && store.game.replay) openCoach();   // a finished Replay: back to the coach (D70)
    else if (store.game.over) {
      // Back on a finished game: offer the next one.
      $('endTitle').textContent = store.game.over.score === 1 ? 'You won!' : store.game.over.score === 0 ? 'Guava won' : 'Draw';
      $('endText').textContent = 'Ready for another?';
      endArt(store.game.over.score, store.game.player);
      var lastRec = store.records.filter(function (r) { return !r.external; }).pop();
      endRec = lastRec && lastRec.moves && lastRec.moves.length ? lastRec : null;
      $('endShare').style.display = endRec ? '' : 'none';
      showRecap(lastRec);
      if (lastRec && lastRec.moves && lastRec.moves.length) $('replayBtn').onclick = function () { startRecap(lastRec, function () { openCard('endCard'); }); };
      else $('replayBtn').style.display = 'none';
      openCard('endCard');
    } else if (pos.turn !== store.game.player) {
      // The opponent was thinking when the page closed.
      askOpponent('opening', null);
    }
  }
  if (!gate()) afterSignIn();
  if (store.game && !store.game.over) diag('boot', { n: store.game.moves.length, maia: document.documentElement.getAttribute('data-maia') || '' });
  if (store.account) syncNow();
  document.addEventListener('visibilitychange', function () {
    if (!store.account) return;
    if (document.visibilityState === 'visible') syncNow();
    else { syncing = false; syncNow(true); }
  });
  if (location.hash === '#rules') openCard('helpCard');
  else if (location.hash === '#games') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } openGames(); }
  else if (location.hash === '#progress') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } openProgress(); }
  else if (location.hash === '#coach') { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } openCoach(); }
  // The coach is the home (D67): a player with games behind them, opening
  // the game between games, sees their focus first; Play is one tap.
  else if (!document.querySelector('.card.open') && store.game && !store.game.over && !store.game.moves.length &&
    store.records.some(function (r) { return r.profile === store.current && !r.abandoned && !r.external; })) openCoach();
})();
