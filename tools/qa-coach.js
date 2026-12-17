// QA for the coach page (D67): it opens as the home between games, shows the
// focus, its stage and what costs the player the most, and Play starts a
// game whose plan line leads with the focus. Dev tooling only.
// Run from the repo root: node tools/qa-coach.js   Screenshots: /tmp/qa/coach-*.png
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

// Six past games: forks missed (costly), pins small, loose pieces found.
function records(pid) {
  var moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7'];
  var out = [];
  for (var g = 0; g < 6; g++) {
    out.push({ v: 1, id: 'qa' + g, profile: pid, started: 1e12 + g, ended: 1.7e12 + g * 1e6, start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: moves, player: 0, result: '0-1', score: 0, reason: 'checkmate', shortlist: ['fork', 'pin'], met: [], bait: [], slips: [],
      plies: [
        { i: 2, loss: 300, best: 0, of: 20, bu: 'g1f3', opp: { concept: 'fork', found: false, gain: 350, difficulty: 900, detail: 'knight fork on f7 hitting queen and rook' } },
        { i: 4, loss: 40, best: 0, of: 20, bu: 'f1c4', opp: { concept: 'pin', found: false, gain: 120, difficulty: 1100 } },
        { i: 6, loss: 0, best: 0, of: 20, bu: 'f3g5', opp: { concept: 'hanging', found: true, gain: 300, difficulty: 500 } },
        { i: 8, loss: 0, best: 0, of: 20, bu: 'e4d5' }
      ] });
  }
  return out;
}

async function one(browser, base, size, scheme, tag) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.waitForFunction(function () { return JSON.parse(localStorage.getItem('guavachess.v1') || '{}').game; });
  var pid = await page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')).current; });
  await page.evaluate(function (recs) {
    var s = JSON.parse(localStorage.getItem('guavachess.v1'));
    s.records = recs; s.game.moves = []; s.game.plies = []; s.game.over = null;
    localStorage.setItem('guavachess.v1', JSON.stringify(s));
  }, records(pid));
  await page.reload();
  await page.waitForTimeout(600);
  if (!await page.evaluate(function () { return document.getElementById('coachCard').classList.contains('open'); })) errors.push('coach page is not the home');
  var h = await page.textContent('#coachBody .focus h3');
  if (!/fork/i.test(h)) errors.push('focus: ' + h);
  var now = await page.textContent('#coachBody .stages .now');
  if (now !== 'See it') errors.push('stage: ' + now);
  if ((await page.$$('#coachBody .evidence .btn')).length !== 2) errors.push('two See it moments expected');
  var leaks = await page.$$eval('#coachBody .leaks li b', function (l) { return l.map(function (x) { return x.textContent; }); });
  if (leaks[0] !== 'A fork') errors.push('leaks: ' + JSON.stringify(leaks));
  // Nothing clipped sideways on a phone.
  var over = await page.evaluate(function () { var b = document.querySelector('#coachCard .box'); return b.scrollWidth - b.clientWidth; });
  if (over > 1) errors.push('horizontal overflow ' + over + 'px');
  await page.screenshot({ path: OUT + '/coach-' + tag + '.png', fullPage: false });
  // A See it moment opens the review, and Done comes back to the coach.
  await page.click('#coachBody .evidence .btn');
  await page.waitForTimeout(400);
  if (!await page.evaluate(function () { return document.body.classList.contains('reviewing'); })) errors.push('moment did not open the review');
  await page.click('#rDone');
  await page.waitForTimeout(400);
  if (!await page.evaluate(function () { return document.getElementById('coachCard').classList.contains('open'); })) errors.push('Done did not come back to the coach');
  if (await page.textContent('#coachBody .stages .now') !== 'Practise') errors.push('seeing a moment did not move on to Practise');
  // Play: the game's plan line leads with the focus, and the record will carry it.
  await page.click('#coachBody .focus .btn.primary');
  await page.waitForTimeout(500);
  var plan = await page.textContent('#planLine');
  if (!/^Focus: a fork\./.test(plan)) errors.push('plan line: ' + plan);
  var gc = await page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')).game.coach; });
  if (!gc || gc.focus !== 'fork' || !gc.seen) errors.push('game coach: ' + JSON.stringify(gc));
  await page.screenshot({ path: OUT + '/coach-' + tag + '-play.png' });
  // Swap focus picks another one.
  await page.click('#planLine .link');
  await page.waitForTimeout(300);
  await page.click('#coachBody .focus .btn.swap');
  await page.waitForTimeout(300);
  var h2 = await page.textContent('#coachBody .focus h3');
  if (/fork/i.test(h2)) errors.push('swap kept the fork');
  await ctx.close();
  if (errors.length) failures.push(tag + ': ' + errors.join('; '));
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag + (errors.length ? ' ' + errors.join('; ') : ''));
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve(), base = 'http://localhost:' + server.address().port + '/';
  var browser = await chromium.launch();
  try {
    await one(browser, base, { width: 360, height: 740 }, 'light', 'phone-light');
    await one(browser, base, { width: 360, height: 740 }, 'dark', 'phone-dark');
    await one(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light');
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.log('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall ok');
})();
