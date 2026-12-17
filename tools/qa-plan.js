// QA for the game's plan line and end-of-game recap (D52). Dev tooling only.
// Run from the repo root: node tools/qa-plan.js   Screenshots: /tmp/qa/plan-*.png
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var chromium = require('playwright').chromium;

var WEB = path.join(__dirname, '..', 'web');
var OUT = '/tmp/qa';
var failures = [];
var SIGNED_IN = JSON.stringify({ v: 1, profiles: {}, order: [], current: null, game: null, seenHelp: true, records: [],
  account: { id: 'qa', name: 'QA', username: 'QA', profile: 'pqa', token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true } });

function serve() {
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return new Promise(function (resolve) {
    http.createServer(function (req, res) {
      if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[],"ok":true}'); return; }
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, function () { resolve(this); });
  });
}

// White to play Qxf7# (scholar's mate), with checkmate on the shortlist.
var MOVES = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6'];

async function one(browser, base, size, scheme, tag) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.waitForFunction(function () { return JSON.parse(localStorage.getItem('guavachess.v1') || '{}').game; });
  await page.evaluate(function (moves) {
    var s = JSON.parse(localStorage.getItem('guavachess.v1'));
    var g = s.game;
    g.player = 0; g.moves = moves.slice(); g.shortlist = ['mate', 'fork', 'pin']; g.met = []; g.over = null; g.coach = null;  // a game from before the coach (D67)
    g.plies = moves.map(function (u, i) { return i % 2 ? { by: 'o', uci: u, loss: 0, best: 0 } : { by: 'p', uci: u, loss: 0, best: 30, of: 5, bestUci: u }; });
    localStorage.setItem('guavachess.v1', JSON.stringify(s));
  }, MOVES);
  await page.reload();
  var plan = await page.textContent('#planLine');
  if (plan !== 'This game, Guava steers toward checkmate, a fork or a pin. Watch for them. Coach') errors.push('plan line: ' + plan);
  await page.screenshot({ path: OUT + '/plan-' + tag + '-start.png' });
  // h5 is board index 3*8+7 = 31, f7 is 1*8+5 = 13 (White at the bottom).
  await page.click('#board .sq:nth-child(32)');
  await page.click('#board .sq:nth-child(14)');
  await page.waitForFunction(function () { return document.getElementById('endCard').classList.contains('open'); }, null, { timeout: 20000 });
  await page.waitForTimeout(1200);
  var items = await page.$$eval('#endRecapList li', function (l) { return l.map(function (x) { return x.textContent; }); });
  // D65: only the patterns that came up, one short row each.
  if (items[0] !== 'CheckmateFound, move 4') errors.push('recap: ' + JSON.stringify(items));
  if (items.length !== 1) errors.push('recap lines: ' + items.length);
  if (await page.textContent('#planLine')) errors.push('plan line still shown after the game');
  var box = await page.$eval('#endCard .box', function (b) { var r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; });
  if (box.top < 0 || box.bottom > box.h + 1) errors.push('end card does not fit: ' + JSON.stringify(box));
  // D65: Play again and Review sit inside the card's visible area, no scroll.
  var btns = await page.evaluate(function () {
    var b = document.querySelector('#endCard .box').getBoundingClientRect();
    return ['againBtn', 'replayBtn', 'endProgress', 'endShare'].map(function (id) {
      var r = document.getElementById(id).getBoundingClientRect();
      return { id: id, ok: r.height > 0 && r.top >= b.top - 1 && r.bottom <= Math.min(b.bottom, innerHeight) + 1 };
    });
  });
  btns.forEach(function (x) { if (!x.ok) errors.push(x.id + ' not in view'); });
  await page.screenshot({ path: OUT + '/plan-' + tag + '-end.png' });
  await page.click('#endRecapList li button');
  await page.waitForFunction(function () { return document.body.classList.contains('reviewing'); }, null, { timeout: 10000 });
  await page.screenshot({ path: OUT + '/plan-' + tag + '-review.png' });
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag + (errors.length ? ': ' + errors.join(' | ') : ''));
  if (errors.length) failures.push(tag);
  await ctx.close();
}

// D65: the heaviest end card (five planned patterns, three came up, the
// tip line) on the smallest phones: the buttons must still be in view.
async function heavy(browser, base, size, scheme, tag) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  await page.goto(base);
  await page.waitForFunction(function () { return JSON.parse(localStorage.getItem('guavachess.v1') || '{}').game; });
  await page.evaluate(function (moves) {
    var s = JSON.parse(localStorage.getItem('guavachess.v1'));
    var g = s.game;
    g.player = 0; g.moves = moves.slice(); g.shortlist = ['fork', 'discovered', 'mate', 'trade', 'skewer']; g.met = [];
    g.plies = moves.map(function (u, i) { return i % 2 ? { by: 'o', uci: u, loss: 0, best: 0 } : { by: 'p', uci: u, loss: 0, best: 30, of: 5, bestUci: u }; });
    g.over = { result: '1-0', reason: 'checkmate', score: 1 };
    var plies = g.plies.map(function (p, i) { return Object.assign({ i: i }, p); });
    plies[2].opp = { concept: 'fork', found: true, gain: 300 };
    plies[4].opp = { concept: 'discovered', found: false, gain: 300 };
    plies[0].opp = { concept: 'skewer', found: true, gain: 300 };
    s.records.push({ id: 'r1', profile: g.profile || s.current, ended: Date.now(), moves: moves.slice(), player: 0, score: 1, result: '1-0', reason: 'checkmate',
      shortlist: g.shortlist, bait: [3], plies: plies });
    localStorage.setItem('guavachess.v1', JSON.stringify(s));
  }, MOVES);
  await page.reload();
  await page.waitForFunction(function () { return document.getElementById('endCard').classList.contains('open'); }, null, { timeout: 10000 });
  await page.evaluate(function () { document.getElementById('endTip').hidden = false; document.getElementById('endText').textContent = 'By checkmate. Move 16 turned it: a discovered attack slipped by, and Guava never got back in.'; });
  await page.waitForTimeout(1200);
  var n = await page.$$eval('#endRecapList li', function (l) { return l.length; });
  if (n !== 3) errors.push('recap rows: ' + n);
  var btns = await page.evaluate(function () {
    var b = document.querySelector('#endCard .box').getBoundingClientRect();
    return ['againBtn', 'replayBtn'].map(function (id) {
      var r = document.getElementById(id).getBoundingClientRect();
      return { id: id, ok: r.height > 0 && r.top >= b.top - 1 && r.bottom <= Math.min(b.bottom, innerHeight) + 1 };
    });
  });
  btns.forEach(function (x) { if (!x.ok) errors.push(x.id + ' not in view'); });
  await page.screenshot({ path: OUT + '/plan-' + tag + '-heavy.png' });
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag + ' heavy' + (errors.length ? ': ' + errors.join(' | ') : ''));
  if (errors.length) failures.push(tag + ' heavy');
  await ctx.close();
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve(), base = 'http://localhost:' + server.address().port + '/';
  var browser = await chromium.launch();
  await one(browser, base, { width: 360, height: 740 }, 'light', 'phone-light');
  await one(browser, base, { width: 360, height: 740 }, 'dark', 'phone-dark');
  await one(browser, base, { width: 375, height: 667 }, 'light', 'iphone-se-light');
  await one(browser, base, { width: 390, height: 844 }, 'dark', 'iphone-dark');
  await one(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light');
  await heavy(browser, base, { width: 360, height: 640 }, 'light', 'small-light');
  await heavy(browser, base, { width: 375, height: 667 }, 'dark', 'iphone-se-dark');
  await heavy(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light');
  await browser.close(); server.close();
  if (failures.length) { console.log('FAILED: ' + failures.join(', ')); process.exit(1); }
  console.log('Plan QA passed. Screenshots in ' + OUT);
})();
