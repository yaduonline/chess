// QA for sharing a game (D45) in Chromium: a finished game's end card
// offers Share; the picture is drawn with ratings, the link opens the
// replay page, which steps through the game. Phone and desktop, light and
// dark. Dev tooling only. Run: node tools/qa-share.js  (pictures in /tmp/qa)
'use strict';
var path = require('path'), fs = require('fs'), http = require('http');
var chromium = require('playwright').chromium;
var E = require('../web/engine.js'), L = require('../web/learner.js'), R = require('../web/records.js');
var WEB = path.join(__dirname, '..', 'web'), failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }

var MOVES = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4 c3d4 c5b4 c1d2 b4d2 b1d2 d7d5 e4d5 f6d5 d1b3 c6e7 e1g1 e8g8 f1e1 c7c6 d2e4 d8c7 e4c5 d5c3 b3c3 c8f5 c5e4 a8d8 c3c2 a7a6'.split(' ');
function seed() {
  var p = L.newProfile('Sam'), s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
  var g = { id: 1, start: E.START_FEN, moves: MOVES.slice(), plies: MOVES.map(function (u, i) { return i % 2 ? { by: 'p', uci: u, loss: 0, best: 0, of: 1 } : { by: 'o', uci: u, loss: 0 }; }),
    player: E.BLACK, strength: 1100, playerStrength: 1100, shortlist: ['fork'], why: {}, met: [], cruising: false, frustration: 0, seed: 1, takebacks: 0,
    over: { result: '1-0', reason: 'resign', score: 0 } };
  var rec = R.fromGame(g, p.id, { id: 'g1', ended: Date.now() - 60e3, device: 'Mac' });
  s.records.push(rec); s.profiles[p.id] = R.apply(p, rec); s.game = g;
  s.account = { id: 'qa', name: 'Sam', username: 'Sam', profile: p.id, token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true };
  return s;
}

(async function () {
  fs.mkdirSync('/tmp/qa', { recursive: true });
  var server = http.createServer(function (req, res) {
    if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
    var u = decodeURIComponent(req.url.split('?')[0]), f = path.join(WEB, u);
    if (u.endsWith('/')) f += 'index.html'; else if (!path.extname(f) && fs.existsSync(f + '.html')) f += '.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var base = 'http://localhost:' + server.address().port + '/', browser = await chromium.launch(), s = JSON.stringify(seed());
  for (var v of [{ n: 'phone-light', w: 360, h: 740, dark: false }, { n: 'phone-dark', w: 390, h: 844, dark: true }, { n: 'desktop-light', w: 1280, h: 860, dark: false }]) {
    var ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light', permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, s);
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(e.message); });
    page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(base);
    await page.waitForSelector('#endCard.open');
    check(await page.isVisible('#endShare'), v.n + ': end card offers Share');
    await page.click('#endShare');
    await page.waitForSelector('#shareCard.open');
    await page.waitForFunction(function () { return !/Rating every move/.test(document.getElementById('shareNote').textContent); }, null, { timeout: 90000 }).catch(function () {});
    await page.waitForTimeout(500);
    var note = await page.textContent('#shareNote');
    check(/move ratings/.test(note), v.n + ': ratings finished and included (' + note.slice(0, 60) + ')');
    var src = await page.getAttribute('#shareImg', 'src');
    check(src && src.indexOf('data:image/png') === 0, v.n + ': picture drawn');
    if (src) fs.writeFileSync('/tmp/qa/share-' + v.n + '.png', Buffer.from(src.split(',')[1], 'base64'));
    var dims = await page.evaluate(function () { var i = document.getElementById('shareImg'); return [i.naturalWidth, i.naturalHeight]; });
    check(dims[0] === 1080 && dims[1] === 1350, v.n + ': picture is 1080x1350 (' + dims + ')');
    var o = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
    check(!o, v.n + ': share card fits the width');
    await page.screenshot({ path: '/tmp/qa/share-card-' + v.n + '.png' });
    await page.click('#shareCopy');
    var link = await page.evaluate(function () { return navigator.clipboard.readText(); });
    check(/^https:\/\/guavachess\.com\/replay#1~b~w~r~/.test(link), v.n + ': link copied (' + link.slice(0, 50) + '…)');
    await page.click('#shareDone');
    check(await page.isVisible('#endCard.open'), v.n + ': Done goes back to the end card');
    // Share from the review, at a move.
    await page.click('#replayBtn'); await page.click('#recapFull'); await page.click('#tabAll');
    await page.locator('#rStrip button', { hasText: 'Nc3' }).first().click();
    await page.click('#rShare');
    await page.waitForSelector('#shareCard.open'); await page.waitForTimeout(600);
    await page.click('#shareCopy');
    var link2 = await page.evaluate(function () { return navigator.clipboard.readText(); });
    check(/~28$/.test(link2), v.n + ': review share opens at that move (' + link2.slice(-6) + ')');
    var src2 = await page.getAttribute('#shareImg', 'src');
    if (src2) fs.writeFileSync('/tmp/qa/share-move-' + v.n + '.png', Buffer.from(src2.split(',')[1], 'base64'));
    await page.keyboard.press('Escape');
    check(!(await page.isVisible('#shareCard.open')) && await page.isVisible('#replayBar.open'), v.n + ': Esc closes share, review stays');
    // The replay page.
    await page.goto(link.replace('https://guavachess.com/', base));
    await page.waitForSelector('#viewer:not([hidden])');
    check(await page.textContent('#vTitle') === 'Guava won', v.n + ': replay title');
    check(await page.locator('#vMoves button').count() === MOVES.length, v.n + ': every move listed');
    check(await page.locator('#vMoves .cls').count() > 20, v.n + ': ratings shown');
    check(/Guava won/.test(await page.textContent('#vMsg')), v.n + ': opens at the end');
    await page.locator('#vMoves button', { hasText: 'Nc3' }).first().click();
    check(/Sam played Nc3\. Blunder\./.test(await page.textContent('#vMsg')), v.n + ': a move with its rating (' + await page.textContent('#vMsg') + ')');
    check(await page.locator('#vBoard .badge').count() === 1, v.n + ': badge on the board');
    await page.keyboard.press('Home');
    check(/The start/.test(await page.textContent('#vMsg')), v.n + ': Home goes to the start');
    o = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
    check(!o, v.n + ': replay page fits the width');
    await page.locator('#vMoves button', { hasText: 'Nc3' }).first().click();
    await page.screenshot({ path: '/tmp/qa/replay-' + v.n + '.png', fullPage: true });
    await page.goto(base + 'replay#garbage');
    check(await page.isVisible('#vNone'), v.n + ': a broken link says so');
    check(!errors.length, v.n + ': no errors ' + errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nShare QA passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
