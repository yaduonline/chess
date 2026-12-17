// QA for the report card (M8) in Chromium: a player with a few recorded
// games opens Your progress at phone and desktop sizes, light and dark,
// replays a past game from its key moment, and comes back.
// Dev tooling only. Run: node tools/qa-report.js   (screenshots in /tmp/qa)
'use strict';
var path = require('path'), fs = require('fs'), http = require('http');
var chromium = require('playwright').chromium;
var E = require('../web/engine.js'), L = require('../web/learner.js'), R = require('../web/records.js');
var WEB = path.join(__dirname, '..', 'web'), failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }

var MOVES = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6 d2b3 a6a5 c1e3 a5a4 b3d2 c8d7 a1c1 c7b7 d2f1 f8c8 f1g3 c6b4 c2b1 a8a5'.split(' ');
function seed() {
  var p = L.newProfile('Yad'), s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
  for (var n = 0; n < 8; n++) {
    var plies = [];
    for (var i = 0; i < MOVES.length; i += 2) {
      var x = { by: 'p', uci: MOVES[i], loss: i < 20 ? 15 + n : 70 + 5 * n, best: 30, of: 5 };
      if (i === 24) x.opp = { concept: n % 3 ? 'fork' : 'pin', difficulty: 1000, found: n % 2 === 0, gain: 300, label: 'a fork' };
      if (i === 4 && n % 2) x.prin = [{ concept: 'develop', difficulty: 750, found: false, detail: '3 pieces were still at home' }];
      if (i === 30) x.prin = [{ concept: 'threats', difficulty: 1100, found: n > 3, detail: n > 3 ? 'dealt with a threat of a fork' : 'missed a threat of a fork' }];
      plies.push(x, { by: 'o', uci: MOVES[i + 1], loss: 0 });
    }
    var g = { id: n, start: E.START_FEN, moves: MOVES.slice(), plies: plies, player: E.WHITE, strength: 1000, playerStrength: 1000,
      shortlist: ['fork', 'pin', 'skewer'], why: R.whyAll(p, ['fork', 'pin', 'skewer'], { fork: { rating: 900 }, pin: { rating: 1100 }, skewer: { rating: 1200 } }),
      met: ['fork'], over: { result: n % 3 ? '1-0' : '0-1', reason: 'resign', score: n % 3 ? 1 : 0 } };
    var rec = R.fromGame(g, p.id, { id: 'g' + n, ended: Date.now() - (8 - n) * 3600e3, device: n % 2 ? 'iPhone' : 'Mac' });
    s.records.push(rec); p = R.apply(p, rec);
  }
  s.profiles[p.id] = p;
  s.account = { id: 'qa', name: 'Yad', username: 'Yad', profile: p.id, token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true };
  return s;
}

(async function () {
  var server = http.createServer(function (req, res) {
    if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var base = 'http://localhost:' + server.address().port + '/', browser = await chromium.launch(), s = JSON.stringify(seed());
  for (var v of [{ n: 'phone-light', w: 360, h: 780, dark: false }, { n: 'phone-dark', w: 390, h: 844, dark: true }, { n: 'desktop-light', w: 1280, h: 860, dark: false }]) {
    var ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light' });
    await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, s);
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(e.message); });
    // Progress is a page of its own (#progress); the toolbar button opens the coach (D67).
    await page.goto(base + '#progress');
    await page.waitForSelector('#progressCard.open'); await page.waitForTimeout(250);
    var text = await page.textContent('#progBody');
    check(/About \d+/.test(text), v.n + ': shows a rating estimate');
    check(/Opening/.test(text) && /\d+\/10/.test(text), v.n + ': phase scores');
    check(/A fork: you had found|Fork|a fork/i.test(text), v.n + ': patterns and the brain\'s reasons');
    check(/Won in 20 moves/.test(text), v.n + ': past games listed');
    // D55: level after each game, with a reading that follows the pointer.
    check(await page.isVisible('#progBody .elo-chart'), v.n + ': level graph drawn');
    var bb = await page.locator('#progBody .elo-chart').boundingBox();
    await page.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.5);
    var rd = await page.textContent('#progBody .elo-read');
    check(/^Game \d+: about \d+ \(\d+–\d+\)/.test(rd), v.n + ': graph reading follows the pointer (' + rd + ')');
    var line = await page.evaluate(function () { return getComputedStyle(document.querySelector('.elo-line')).stroke; });
    check(line !== 'none' && line !== 'rgb(0, 0, 0)', v.n + ': graph line in the theme colour (' + line + ')');
    await page.locator('#progBody .elo-chart').screenshot({ path: '/tmp/qa/elo-' + v.n + '.png' });
    var overflow = await page.evaluate(function () { return document.documentElement.scrollWidth > window.innerWidth + 1; });
    check(!overflow, v.n + ': no sideways scroll');
    await page.screenshot({ path: '/tmp/qa/progress-' + v.n + '.png' });
    var top = await page.evaluate(function () { return document.querySelector('#progressCard .box').scrollTop; });
    check(top === 0, v.n + ': progress opens at the top');
    await page.locator('#progBody li button', { hasText: 'Review' }).first().click();
    var msg = await page.textContent('#replayMsg');
    check(/Move 13\./.test(msg) && /fork|pin/.test(msg), v.n + ': review opens at the key moment (' + msg + ')');
    var arrows = await page.locator('#board .arrows .arrow').count();
    check(arrows >= 1, v.n + ': analysis arrows drawn (' + arrows + ')');
    var bent = await page.evaluate(function () { return Array.prototype.map.call(document.querySelectorAll('#board .arrows .arrow.knight polyline'), function (l) { return l.getAttribute('points').split(' ').length; }); });
    check(bent.every(function (n) { return n === 3; }), v.n + ': knight arrows bend at a right angle (' + bent.length + ' on screen)');
    var said = await page.textContent('#replayMsg');
    check(!/pawns/.test(said), v.n + ': material in points, not pawns');
    check(/\(\d+\)/.test(await page.textContent('#mCount')) && (await page.getAttribute('#tabKey', 'aria-selected')) === 'true', v.n + ': opens on the Highlights tab, with a count');
    await page.click('#tabAll');
    await page.click('#rNext');
    check(/Move 13\. You played/.test(await page.textContent('#replayMsg')), v.n + ': All moves steps one move (' + await page.textContent('#replayMsg') + ')');
    // D41: every move gets rated and the eval bar follows.
    await page.waitForFunction(function () { var n = document.querySelectorAll('#rStrip button').length; return n > 0 && document.querySelectorAll('#rStrip .cls').length === n; }, null, { timeout: 60000 }).catch(function () {});
    var rated = await page.locator('#rStrip .cls').count(), chips = await page.locator('#rStrip button').count();
    check(rated === chips && chips > 30, v.n + ': every move rated (' + rated + ' of ' + chips + ')');
    check(await page.isVisible('#evalBar') && /\d|#/.test(await page.textContent('#evalNum')), v.n + ': eval bar shows a number (' + await page.textContent('#evalNum') + ')');
    var barH = await page.evaluate(function () { return [document.getElementById('evalBar').offsetHeight, document.getElementById('board').offsetHeight]; });
    check(Math.abs(barH[0] - barH[1]) <= 3, v.n + ': eval bar as tall as the board (' + barH.join(' vs ') + ')');
    check(await page.locator('#board .arrows .badge').count() === 1, v.n + ': rating badge on the moved piece');
    var o = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
    check(!o, v.n + ': review fits the width');
    await page.screenshot({ path: '/tmp/qa/review-all-' + v.n + '.png' });
    await page.click('#tabKey');
    await page.locator('#rStrip button', { hasText: '13.' }).first().click();
    check(/Move 13\./.test(await page.textContent('#replayMsg')), v.n + ': a key moment from the strip');
    // The board must not move when the text changes length (2026-12-09).
    var y0 = await page.evaluate(function () { return document.getElementById('board').getBoundingClientRect().top; });
    await page.click('#tabAll'); await page.click('#rPrev'); await page.click('#rPrev');
    var y1 = await page.evaluate(function () { return document.getElementById('board').getBoundingClientRect().top; });
    check(Math.abs(y0 - y1) < 1, v.n + ': board stays put as the text changes (' + y0 + ' vs ' + y1 + ')');
    await page.screenshot({ path: '/tmp/qa/progress-review-' + v.n + '.png' });
    await page.click('#rDone');
    check(await page.isVisible('#progressCard.open'), v.n + ': Back returns to progress');
    // D40: Progress is a full page, the back gesture leaves it.
    var full = await page.evaluate(function () { var r = document.querySelector('#progressCard .box').getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; });
    check(full, v.n + ': progress fills the screen');
    await page.goBack(); await page.waitForTimeout(200);
    check(!(await page.isVisible('#progressCard.open')) && await page.isVisible('#board'), v.n + ': back gesture returns to the game');
    // D40: menu with theme choice; Light stays light whatever the device says.
    await page.click('#menuBtn');
    check(await page.isVisible('#menuCard.open') && (await page.getAttribute('#thSystem', 'aria-pressed')) === 'true', v.n + ': menu opens, theme on Auto');
    await page.click('#thLight');
    var bg = await page.evaluate(function () { return getComputedStyle(document.body).backgroundColor; });
    check(bg === 'rgb(244, 245, 247)', v.n + ': Light theme applied (' + bg + ')');
    await page.reload(); await page.waitForTimeout(300);
    var kept = await page.evaluate(function () { return document.documentElement.getAttribute('data-theme'); });
    check(kept === 'light', v.n + ': Light kept after reload');
    // Between games the coach is the home (D67): back to the game first.
    if (await page.isVisible('#coachCard.open')) await page.click('#closeCoach');
    await page.click('#menuBtn'); await page.click('#thSystem');
    check(await page.evaluate(function () { return !document.documentElement.hasAttribute('data-theme') && !localStorage.getItem('theme'); }), v.n + ': Auto follows the device again');
    await page.click('#mHelp');
    check(await page.isVisible('#helpCard.open'), v.n + ': How to play from the menu');
    var fsz = await page.evaluate(function () { return parseFloat(getComputedStyle(document.querySelector('#helpCard p')).fontSize); });
    check(fsz >= 16, v.n + ': text at the device size (' + fsz + 'px)');
    await page.screenshot({ path: '/tmp/qa/help-' + v.n + '.png' });
    check(!errors.length, v.n + ': no page errors ' + errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nReport QA passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
