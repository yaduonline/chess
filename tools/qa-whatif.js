// QA for Your games and what-if (D64): headless Chromium at phone and
// desktop sizes, light and dark. node tools/qa-whatif.js. Screenshots in /tmp/qa/.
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
  function sq(page, name) { return page.locator('#board .sq[aria-label="' + name + '"], #board .sq[aria-label^="' + name + ' "]'); }
  for (var v of [{ n: 'phone-light', w: 360, h: 740, dark: false }, { n: 'phone-dark', w: 390, h: 844, dark: true }, { n: 'desktop-light', w: 1280, h: 860, dark: false }]) {
    var ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light' });
    await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, s);
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(e.message); });
    await page.goto(base);
    // Between games the coach is the home (D67): back to the game first.
    await page.waitForTimeout(300);
    if (await page.isVisible('#coachCard.open')) await page.click('#closeCoach');
    // Your games, from the menu.
    await page.click('#menuBtn'); await page.click('#mGames');
    await page.waitForSelector('#gamesCard.open');
    var rows = await page.locator('#gamesBody .glist button.g').count();
    check(rows === 8, v.n + ': every game listed (' + rows + ')');
    var first = await page.textContent('#gamesBody .glist li:first-child');
    check(/Won|Lost/.test(first) && /vs Guava/.test(first) && /20 moves/.test(first) && /you had white/.test(first), v.n + ': a row says result, opponent, length, colour (' + first + ')');
    check(!(await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; })), v.n + ': list fits the width');
    await page.screenshot({ path: '/tmp/qa/games-' + v.n + '.png' });
    await page.locator('#gamesBody .glist button.g').nth(2).click();
    await page.waitForSelector('#replayBar.open');
    check(await page.isVisible('#rHint'), v.n + ': the review says a piece can be moved');
    // Go to the start and try 1.d4 instead of 1.e4.
    await page.click('#tabAll'); await page.click('#rFirst');
    await sq(page, 'd2').click(); await sq(page, 'd4').click();
    check(await page.isVisible('.wilabel') && await page.isVisible('#rBack') && !(await page.isVisible('#replayBar .tabs')), v.n + ': what-if mode with Back to game');
    check(/What if 1\. d4 \(you\)/.test(await page.textContent('#replayMsg')), v.n + ': names the move (' + await page.textContent('#replayMsg') + ')');
    await page.waitForFunction(function () { return /best reply is/.test(document.getElementById('replayMsg').textContent); }, null, { timeout: 30000 }).catch(function () {});
    var msg = await page.textContent('#replayMsg');
    check(/Guava's best reply is \S+ \(green arrow\)/.test(msg), v.n + ': suggests the reply (' + msg + ')');
    check(await page.locator('#board .arrows .arrow.best').count() === 1, v.n + ': reply drawn as an arrow');
    check(/\d|#/.test(await page.textContent('#evalNum')), v.n + ': eval shown (' + await page.textContent('#evalNum') + ')');
    var black = await page.evaluate(function () { return document.querySelector('#board .sq[aria-label^="d7 "]').getAttribute('aria-label'); });
    check(/black pawn/.test(black), v.n + ': the reply was not played');
    await page.screenshot({ path: '/tmp/qa/whatif-' + v.n + '.png' });
    // Play Black's move ourselves (not necessarily the suggestion), by dragging.
    var a = await sq(page, 'g8').boundingBox(), b = await sq(page, 'f6').boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await page.mouse.up();
    check(/Nf6 \(Guava\)/.test(await page.textContent('#replayMsg')) && /Your move\./.test(await page.textContent('#replayMsg')), v.n + ': you move for Guava too (' + await page.textContent('#replayMsg') + ')');
    check(await page.locator('#board .arrows .arrow').count() === 0, v.n + ': no arrow on your own turn');
    check(await page.locator('#rStrip button.alt').count() === 2, v.n + ': the line in the strip');
    check(await page.locator('#rStrip .cls').count() === 0, v.n + ': no game ratings on the line\'s chips');
    await page.click('#rPrev');
    check(/What if 1\. d4/.test(await page.textContent('#replayMsg')), v.n + ': step back along the line');
    await page.keyboard.press('ArrowRight');
    check(/Nf6/.test(await page.textContent('#replayMsg')), v.n + ': arrow keys step the line');
    await page.click('#rBack');
    check(await page.isVisible('#replayBar .tabs') && !(await page.isVisible('#rBack')) && /The start/.test(await page.textContent('#replayMsg')), v.n + ': back to the game where the line began');
    check(!(await page.isVisible('#rHint')), v.n + ': hint gone once tried');
    // The game's own move just steps on.
    await sq(page, 'e2').click(); await sq(page, 'e4').click();
    check(!(await page.isVisible('#rBack')) && /Move 1\. You played e4/.test(await page.textContent('#replayMsg')), v.n + ': playing the game move steps through the game');
    // Esc leaves a line first, then the review.
    await sq(page, 'e7').click(); await sq(page, 'e6').click();
    await page.keyboard.press('Escape');
    check(await page.isVisible('#replayBar.open') && !(await page.isVisible('#rBack')), v.n + ': Esc leaves the line, review stays');
    await page.click('#rDone');
    check(await page.isVisible('#gamesCard.open'), v.n + ': Done returns to Your games');
    await page.goBack(); await page.waitForTimeout(200);
    check(!(await page.isVisible('#gamesCard.open')), v.n + ': back gesture returns to the game');
    // From Progress: All your games, and back goes to the game.
    await page.click('#menuBtn'); await page.click('#mProgress'); await page.waitForSelector('#progressCard.open');
    await page.locator('#progBody button', { hasText: 'All your games' }).click();
    check(await page.isVisible('#gamesCard.open') && !(await page.isVisible('#progressCard.open')), v.n + ': Progress links to all games');
    await page.waitForTimeout(200);
    check(await page.isVisible('#gamesCard.open'), v.n + ': the page stays open (no history race)');
    await page.goBack(); await page.waitForTimeout(200);
    check(!(await page.isVisible('#gamesCard.open')) && !(await page.isVisible('#progressCard.open')), v.n + ': back from it returns to the game');
    check(!errors.length, v.n + ': no page errors ' + errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nWhat-if and Your games QA passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
