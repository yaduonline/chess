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
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, function () { resolve(s); });
  });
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

async function run(browser, url, size, scheme, tag, init) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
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
        await page.click('#replayBtn');
        await page.screenshot({ path: OUT + '/' + tag + '-replay' + i + '.png' });
        await page.click('#rDone');
      } else await page.click('#againBtn');
    } else {
      await page.click('#newBtn'); await page.click('#newBtn');
    }
  }
  // Layout: nothing wider than the viewport, back link visible.
  var over = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
  if (over) errors.push('horizontal overflow');
  if (!(await page.isVisible('.game-back'))) errors.push('back link hidden');
  var wrapped = await page.evaluate(function () { var t = document.querySelector('.bar .title'); return t.scrollHeight > t.clientHeight + 2 || t.getBoundingClientRect().height > 30; });
  if (wrapped) errors.push('title wraps');
  await ctx.close();
  if (errors.length) failures.push(tag + ': ' + errors.join(' | '));
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag);
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve();
  var base = 'http://localhost:' + server.address().port + '/index.html';
  var browser = await chromium.launch();
  try {
    await run(browser, base, { width: 360, height: 740 }, 'light', 'phone-light');
    await run(browser, base, { width: 360, height: 740 }, 'dark', 'phone-dark');
    await run(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light');
    // A worker that fails to load must not hang the game.
    await run(browser, base, { width: 390, height: 844 }, 'light', 'broken-worker',
      'var W = window.Worker; window.Worker = function () { return new W("missing-worker.js"); };');
    await run(browser, 'file://' + WEB + '/index.html', { width: 390, height: 844 }, 'light', 'file-protocol');
  } catch (e) { failures.push(String(e && e.stack || e)); }
  await browser.close();
  server.close();
  console.log(failures.length ? '\n' + failures.join('\n') : '\nQA passed. Screenshots in ' + OUT);
  process.exit(failures.length ? 1 : 0);
})();
