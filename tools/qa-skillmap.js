// QA for the skill map, milestones and the focus-finished story (D72):
// a fork focus proven over past games is told back once on the coach page,
// milestones and the skill map show, nothing overflows on a phone.
// Dev tooling only. Run from the repo root: node tools/qa-skillmap.js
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


function records(pid) {
  var moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7'];
  var out = [];
  function game(g, found, coach) {
    var r = { v: 1, id: 'qa' + g, profile: pid, started: 1e12 + g, ended: 1.7e12 + g * 1e6, start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: moves, player: 0, result: '1-0', score: 1, reason: 'checkmate', shortlist: ['fork'], met: [], bait: [], slips: [],
      plies: [{ i: 2, loss: found ? 0 : 300, best: 0, of: 20, bu: 'g1f3', opp: { concept: 'fork', found: found, gain: 350, difficulty: 900, detail: 'knight fork on f7' } },
        { i: 6, loss: 0, best: 0, of: 20, bu: 'f3g5', opp: { concept: 'hanging', found: true, gain: 300, difficulty: 500 } }] };
    if (coach) r.coach = { focus: 'fork', support: 'pin', seen: true };
    return r;
  }
  out.push(game(0, false), game(1, false));
  for (var g = 2; g < 11; g++) out.push(game(g, true, true));
  return out;
}

async function one(browser, base, size, scheme, tag) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error' && !/favicon|404|maia/i.test(m.text())) errors.push(m.text()); });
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
  var told = await page.$('#coachBody .told');
  if (!told) errors.push('no focus-finished story');
  else {
    var t = await told.textContent();
    if (!/Focus finished/.test(t) || !/fork/i.test(t) || !/Before, you found it 0 of 2/.test(t)) errors.push('told: ' + t);
    if ((await page.$$('#coachBody .told .evidence .btn')).length < 1) errors.push('no finds to look at');
  }
  var badges = await page.$$eval('#coachBody .badges .badge', function (l) { return l.map(function (x) { return x.textContent; }); });
  if (badges.indexOf('First focus finished') < 0 || badges.indexOf('10 games') < 0 || badges.indexOf('10 stars') < 0) errors.push('badges: ' + JSON.stringify(badges));
  var fork = await page.$eval('#coachBody .skillmap .sk.finished .nm', function (e) { return e.textContent; }).catch(function () { return null; });
  if (!/fork/i.test(fork || '')) errors.push('skill map finished: ' + fork);
  var fams = await page.$$eval('#coachBody .skillmap h4', function (l) { return l.map(function (x) { return x.textContent; }); });
  if (fams[0] !== 'Tactics' || fams.indexOf('Endgames') < 0) errors.push('families: ' + JSON.stringify(fams));
  var over = await page.evaluate(function () { var b = document.querySelector('#coachCard .box'); return b.scrollWidth - b.clientWidth; });
  if (over > 1) errors.push('horizontal overflow ' + over + 'px');
  await page.screenshot({ path: OUT + '/skillmap-' + tag + '.png', fullPage: false });
  await page.evaluate(function () { document.querySelector('#coachBody .skillmap').scrollIntoView(); });
  await page.screenshot({ path: OUT + '/skillmap-' + tag + '-map.png', fullPage: false });
  // Told once: On to the next hides it, and it stays hidden after a reload.
  await page.click('#coachBody .told .btn.primary');
  await page.waitForTimeout(300);
  if (await page.$('#coachBody .told')) errors.push('told again after On to the next');
  await page.reload();
  await page.waitForTimeout(600);
  if (await page.$('#coachBody .told')) errors.push('told again after reload');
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
