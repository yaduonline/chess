// QA driver: plays real games in headless Chromium by tapping squares.
// Dev tooling only (uses the pre-installed Playwright); the game has no
// dependencies. Run from the repo root: node tools/qa.js [games]
// Screenshots go to /tmp/qa/. Exits non-zero on any failure.
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var chromium = require('playwright').chromium;
var E = require('../web/engine.js');

var WEB = path.join(__dirname, '..', 'web');
var OUT = '/tmp/qa';
var GAMES = +process.argv[2] || 2;
var failures = [];

function serve() {
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return new Promise(function (resolve) {
    var s = http.createServer(function (req, res) {
      if (req.url === '/api/sync' && req.method === 'POST') { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
      if (req.url === '/api/diag' && req.method === 'POST') {   // D39 anonymous logs: keep them to check
        var b = ''; req.on('data', function (c) { b += c; }); req.on('end', function () { try { diagPosts.push(JSON.parse(b)); } catch (e) { /* bad */ } res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); });
        return;
      }
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, function () { resolve(s); });
  });
}

var diagPosts = [];

// Every player has an account (D42): QA plays as a signed-in player.
var SIGNED_IN = JSON.stringify({ v: 1, profiles: {}, order: [], current: null, game: null, seenHelp: false, records: [],
  account: { id: 'qa', name: 'QA', username: 'QA', profile: 'pqa', token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true } });
async function signedInContext(browser, opts) {
  var ctx = await browser.newContext(opts);
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  return ctx;
}

async function playOne(page, label, maxMoves) {
  // Our side plays random legal moves, read from the saved game.
  for (var n = 0; n < maxMoves; n++) {
    await page.waitForFunction(function () {
      var s = document.getElementById('status').textContent;
      return /Your move|Check/.test(s) || document.getElementById('endCard').classList.contains('open');
    }, null, { timeout: 20000 });
    if (await page.evaluate(function () { return document.getElementById('endCard').classList.contains('open'); })) return 'over';
    var st = await page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')); });
    var g = st.game, pos = E.fromFEN(g.start);
    g.moves.forEach(function (m) { pos = E.play(pos, m); });
    if (pos.turn !== g.player) throw new Error(label + ': status says your move but it is not');
    var moves = E.legalMoves(pos);
    var m = moves[Math.floor(Math.random() * moves.length)];
    var flipped = g.player === E.BLACK;
    var idx = function (sq) { var r = sq >> 4, f = sq & 7; return (flipped ? r : 7 - r) * 8 + (flipped ? 7 - f : f); };
    await page.click('#board .sq:nth-child(' + (idx(m.from) + 1) + ')');
    await page.click('#board .sq:nth-child(' + (idx(m.to) + 1) + ')');
    if (m.promo) await page.click('#promoChoices button:first-child');
  }
  return 'cut';
}

// Maia-2 in a real browser: the worker loads it, and one forward pass on the
// main thread is timed (the worker runs the same code).
async function maiaCheck(browser, base) {
  var ctx = await signedInContext(browser, { viewport: { width: 390, height: 844 } });
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  await page.goto(base);
  try {
    await page.waitForFunction(function () { return document.documentElement.getAttribute('data-maia'); }, null, { timeout: 60000 });
  } catch (e) { errors.push('Maia-2 status never reported'); }
  var state = await page.evaluate(function () { return document.documentElement.getAttribute('data-maia'); });
  if (state !== 'ready') errors.push('Maia-2 ' + state);
  await page.addScriptTag({ url: 'maia.js' });
  var ms = await page.evaluate(async function () {
    var buf = await (await fetch('maia/maia2-rapid.q8.bin')).arrayBuffer();
    var model = window.ChessMaia.load(buf), pos = window.ChessEngine.fromFEN('r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 4 6');
    var times = [];
    for (var i = 0; i < 6; i++) { var t = performance.now(); window.ChessMaia.policy(model, pos, 1500, 1500); times.push(performance.now() - t); }
    times.sort(function (a, b) { return a - b; });
    return Math.round(times[3]);
  });
  console.log((errors.length ? 'FAIL ' : 'ok   ') + 'maia: ' + state + ', ' + ms + ' ms a move (median, this machine)');
  if (errors.length) failures.push('maia: ' + errors.join(' | '));
  await ctx.close();
}

async function run(browser, url, size, scheme, tag, init) {
  var ctx = await signedInContext(browser, { viewport: size, colorScheme: scheme });
  var page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  var errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.click('#closeHelp');
  await page.screenshot({ path: OUT + '/' + tag + '-start.png' });
  for (var i = 0; i < GAMES; i++) {
    var r = await playOne(page, tag, 60);
    await page.screenshot({ path: OUT + '/' + tag + '-game' + i + '.png' });
    if (r === 'over') {
      if (await page.isVisible('#replayBtn')) {
        // The end card's recap (D68); Done comes back.
        await page.click('#replayBtn');
        await page.screenshot({ path: OUT + '/' + tag + '-replay' + i + '.png' });
        await page.click('#recapDone');
      } else await page.click('#againBtn');
    } else {
      await page.click('#newBtn'); await page.click('#newBtn');
    }
  }
  // Every finished or abandoned game leaves a record (D28) that rebuilds the profile.
  var recs = await page.evaluate(function () {
    var s = JSON.parse(localStorage.getItem('guavachess.v1')), p = s.profiles[s.current];
    var q = window.ChessRecords.rebuild(window.ChessRecords.identityOf(p), s.records);
    return { n: (s.records || []).length, games: p.games, same: q.strength === p.strength && q.edge === p.edge && q.games === p.games };
  });
  if (!recs.n || recs.n !== recs.games) errors.push('records ' + recs.n + ' vs games ' + recs.games);
  if (!recs.same) errors.push('profile rebuilt from records differs');

  // Layout: nothing wider than the viewport, menu visible, no back link (D40).
  var over = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
  if (over) errors.push('horizontal overflow');
  if (!(await page.isVisible('#menuBtn'))) errors.push('menu button hidden');
  if (await page.$('.game-back')) errors.push('back link still there');
  var wrapped = await page.evaluate(function () { var t = document.querySelector('.bar .title'); return t.scrollHeight > t.clientHeight + 2 || t.getBoundingClientRect().height > 30; });
  if (wrapped) errors.push('title wraps');
  await ctx.close();
  if (errors.length) failures.push(tag + ': ' + errors.join(' | '));
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag);
}

// A worker that stops answering (iOS Safari after the tab was in the
// background, 2026-12-09) must not hang the game: the turn is finished on
// the main thread after the stall timeout, and the game's log says so.
async function frozenWorker(browser, base) {
  var ctx = await signedInContext(browser, { viewport: { width: 390, height: 844 } });
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  await page.addInitScript('var W = window.Worker; window.Worker = function (u) { var w = new W(u); w.postMessage = function () {}; return w; };');
  await page.goto(base);
  await page.click('#closeHelp');
  var t0 = Date.now();
  var r = await playOne(page, 'frozen-worker', 2).catch(function (e) { errors.push(String(e.message || e)); return 'err'; });
  var ms = Date.now() - t0;
  var flags = await page.evaluate(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.game && s.game.diag && s.game.diag.flags || []; });
  if (flags.indexOf('restart') < 0) errors.push('no restart in the game log: ' + JSON.stringify(flags));
  if (ms > 30000) errors.push('two moves took ' + ms + ' ms');
  // The problem is reported on its own, a few seconds later (D39).
  var deadline = Date.now() + 9000;
  while (Date.now() < deadline && !diagPosts.some(function (d) { return (d.diag.flags || []).indexOf('restart') >= 0; })) await page.waitForTimeout(250);
  var sent = diagPosts.filter(function (d) { return (d.diag.flags || []).indexOf('restart') >= 0; });
  if (!sent.length) errors.push('the stall was not reported to the server');
  else if (!/^[A-Za-z0-9_-]{22}$/.test(sent[0].install) || 'moves' in sent[0] || 'name' in sent[0]) errors.push('report carries more than the install id and log: ' + Object.keys(sent[0]));
  await ctx.close();
  if (errors.length) failures.push('frozen-worker: ' + errors.join(' | '));
  console.log((errors.length ? 'FAIL ' : 'ok   ') + 'frozen-worker (' + Math.round(ms / 1000) + ' s for two moves, log: ' + flags.join(',') + ', reported to server)');
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve();
  var base = 'http://localhost:' + server.address().port + '/index.html';
  var browser = await chromium.launch();
  try {
    await maiaCheck(browser, base);
    await run(browser, base, { width: 360, height: 740 }, 'light', 'phone-light');
    await run(browser, base, { width: 360, height: 740 }, 'dark', 'phone-dark');
    await run(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light');
    // A worker that fails to load must not hang the game.
    await run(browser, base, { width: 390, height: 844 }, 'light', 'broken-worker',
      'var W = window.Worker; window.Worker = function () { return new W("missing-worker.js"); };');
    await frozenWorker(browser, base);
    await run(browser, 'file://' + WEB + '/index.html', { width: 390, height: 844 }, 'light', 'file-protocol');
  } catch (e) { failures.push(String(e && e.stack || e)); }
  await browser.close();
  server.close();
  console.log(failures.length ? '\n' + failures.join('\n') : '\nQA passed. Screenshots in ' + OUT);
  process.exit(failures.length ? 1 : 0);
})();
