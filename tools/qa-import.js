// QA for importing games (D51) in headless Chromium: Lichess and Chess.com
// by username (their APIs mocked), PGN paste with "which player is you",
// a failed lookup, resume after reload, and the main-thread fallback from
// file://. Phone 360 px dark and desktop light screenshots in /tmp/qa/.
// Dev tooling only. Run from the repo root: node tools/qa-import.js
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var chromium = require('playwright').chromium;

var WEB = path.join(__dirname, '..', 'web');
var OUT = '/tmp/qa';
var failures = [];
function check(ok, msg) { console.log((ok ? '  ok   ' : '  FAIL ') + msg); if (!ok) failures.push(msg); }

function pgn(site, white, black, result, date, moves, tc) {
  return '[Event "Rated game"]\n[Site "' + site + '"]\n[White "' + white + '"]\n[Black "' + black + '"]\n[Result "' + result + '"]\n' +
    '[UTCDate "' + date + '"]\n[UTCTime "10:00:00"]\n[TimeControl "' + (tc || '600+0') + '"]\n[Variant "Standard"]\n\n' + moves + ' ' + result + '\n\n';
}
var M1 = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6 8. Be2 h6 9. Nf3 e4 10. Ne5 Bd6';
var M2 = '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nd5 10. Bxe7 Qxe7';
var LICHESS = pgn('https://lichess.org/AbCdEfGh', 'QaUser', 'bob99', '1-0', '2024.11.03', M1) +
  pgn('https://lichess.org/HhGgFfEe', 'carla', 'qauser', '0-1', '2024.11.04', M2) +
  pgn('https://lichess.org/Bullet00', 'QaUser', 'x', '1-0', '2024.11.05', M1, '60+0');
var CC_MONTH = { games: [
  { url: 'https://www.chess.com/game/live/111', end_time: 1730000000, rules: 'chess', time_class: 'rapid',
    pgn: pgn('Chess.com', 'Dora', 'QaUser', '1/2-1/2', '2024.10.27', M2).replace('[Site "Chess.com"]', '[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/111"]') }
] };
var PASTE = pgn('?', 'Ann', 'Ben', '1-0', '2024.01.02', M1) + pgn('?', 'Ben', 'Cy', '0-1', '2024.01.03', M2) + pgn('?', 'Ann', 'Cy', '1-0', '2024.01.04', M1);

function serve() {
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return new Promise(function (resolve) {
    var s = http.createServer(function (req, res) {
      if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, function () { resolve(s); });
  });
}

async function mockSites(ctx) {
  await ctx.route('https://lichess.org/api/games/user/**', function (route) {
    var u = route.request().url();
    if (/nobody/.test(u)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/x-chess-pgn' }, body: LICHESS });
  });
  await ctx.route('https://api.chess.com/pub/player/**', function (route) {
    var u = route.request().url(), h = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
    if (/archives$/.test(u)) return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/qauser/games/2024/10'] }) });
    route.fulfill({ status: 200, headers: h, body: JSON.stringify(CC_MONTH) });
  });
}

async function openImport(page) {
  await page.click('#menuBtn');
  await page.click('#mImport');
  await page.waitForSelector('#importCard.open');
}
async function waitDone(page, n, ms) {
  await page.waitForFunction(function (n) {
    var s = JSON.parse(localStorage.getItem('guavachess.v1') || '{}');
    return (s.records || []).filter(function (r) { return r.external; }).length >= n && s.imports && !s.imports.queue.length;
  }, n, { timeout: ms || 120000 });
}
function stored(page) { return page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')); }); }

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve(), base = 'http://localhost:' + server.address().port + '/';
  var browser = await chromium.launch();
  var errors = [];

  // 1. Desktop, light: Lichess, then Chess.com, then Progress.
  var ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'light' });
  await mockSites(ctx);
  var page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(String(e)); });
  await page.goto(base);
  await page.waitForSelector('#board .sq');
  await openImport(page);
  await page.fill('#impLi', 'QaUser');
  await page.click('#impLiForm button');
  await page.waitForFunction(function () { return /Checking game|Done/.test(document.getElementById('impStatus').textContent); });
  check(/Found 2 new games from Lichess\. Skipped: 1 bullet/.test(await page.textContent('#impStatus')), 'Lichess: 2 found, bullet skipped');
  await page.screenshot({ path: OUT + '/import-desktop-light-working.png' });
  await waitDone(page, 2);
  await page.waitForFunction(function () { return /Done: 2 games added/.test(document.getElementById('impStatus').textContent); });
  var st = await stored(page);
  var recs = st.records.filter(function (r) { return r.external; });
  check(recs.length === 2 && recs.every(function (r) { return r.plies.length >= 8 && r.external.site === 'lichess'; }), 'two Lichess records with judged moves');
  check(recs.some(function (r) { return r.id === 'xli-HhGgFfEe' && r.player === 8 && r.score === 1; }), 'black game: side and score right');
  check(st.profiles[st.current].imported === 2 && st.profiles[st.current].games === 0, 'profile: 2 imported, 0 games here');
  // Again: nothing new.
  await page.click('#impLiForm button');
  await page.waitForFunction(function () { return /No new games/.test(document.getElementById('impStatus').textContent); });
  check(/2 already here/.test(await page.textContent('#impStatus')), 'second fetch finds them already here');
  // Chess.com
  await page.fill('#impCc', 'QaUser');
  await page.click('#impCcForm button');
  await waitDone(page, 3);
  st = await stored(page);
  check(st.records.some(function (r) { return r.id === 'xcc-111' && r.score === 0.5; }), 'Chess.com game imported as a draw');
  await page.screenshot({ path: OUT + '/import-desktop-light-done.png' });
  // Not found
  await page.fill('#impLi', 'nobody');
  await page.click('#impLiForm button');
  await page.waitForFunction(function () { return /No Lichess player/.test(document.getElementById('impStatus').textContent); });
  check(true, 'unknown Lichess user says so');
  // Progress
  await page.click('#closeImport');
  await page.click('#menuBtn'); await page.click('#mProgress');
  await page.waitForSelector('#progressCard.open');
  var prog = await page.textContent('#progBody');
  check(/vs bob99/.test(prog) && /Lichess/.test(prog) && /Chess\.com/.test(prog), 'Progress lists imported games with opponent and site');
  check(/3 of these games came from other sites/.test(prog), 'Progress says how many were imported');
  await page.screenshot({ path: OUT + '/import-progress-desktop-light.png', fullPage: false });
  // Review an imported game names the opponent, not Guava.
  await page.click('#progBody button.btn');
  await page.waitForSelector('#replayBar.open');
  await page.click('#tabAll');
  var seen = '';
  for (var k = 0; k < 6; k++) {
    seen += ' ' + await page.textContent('#replayMsg');
    if (await page.$('#rNext:not([disabled])')) await page.click('#rNext'); else if (await page.$('#rPrev:not([disabled])')) await page.click('#rPrev');
  }
  check(!/Guava (played|slipped)/.test(seen) && /(bob99|carla|Dora) played/.test(seen), 'review of an imported game names the opponent, not Guava');
  await page.screenshot({ path: OUT + '/import-review-desktop-light.png' });
  await ctx.close();

  // 2. Phone 360, dark: paste with unknown names → pick; reload mid-import resumes.
  ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1, colorScheme: 'dark', isMobile: true, hasTouch: true });
  page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(String(e)); });
  await page.goto(base);
  await page.waitForSelector('#board .sq');
  await openImport(page);
  await page.fill('#impText', PASTE);
  await page.click('#impRead');
  await page.waitForSelector('#impStatus select');
  var opts = await page.$$eval('#impStatus option', function (o) { return o.map(function (x) { return x.value; }); });
  check(opts.length === 3 && opts.indexOf('Ben') >= 0, 'nobody is in every game, so the player picks from the 3 names');
  await page.selectOption('#impStatus select', 'Ben');
  await page.screenshot({ path: OUT + '/import-phone-dark-pick.png' });
  var wide = await page.evaluate(function () { return document.documentElement.scrollWidth; });
  check(wide <= 360, 'no sideways scroll at 360 px (' + wide + ')');
  await page.click('#impStatus .btn.primary');
  await page.waitForFunction(function () { return /Checking game 1 of 2/.test(document.getElementById('impStatus').textContent); });
  await page.reload();
  await page.waitForSelector('#board .sq');
  await waitDone(page, 2);
  st = await stored(page);
  var ben = st.records.filter(function (r) { return r.external; });
  check(ben.length === 2 && ben[0].player !== ben[1].player, 'resumed after reload; Ben was white once and black once');
  await openImport(page);
  await page.screenshot({ path: OUT + '/import-phone-dark-done.png' });
  await ctx.close();

  // 3. file://: no worker, judged on the main thread between frames.
  ctx = await browser.newContext({ viewport: { width: 800, height: 800 } });
  page = await ctx.newPage();
  page.on('pageerror', function (e) { errors.push(String(e)); });
  await page.goto('file://' + path.join(WEB, 'index.html'));
  await page.waitForSelector('#board .sq');
  await openImport(page);
  await page.fill('#impText', pgn('?', 'Solo', 'Other', '1-0', '2024.02.02', M1).replace('[White "Solo"]', '[White "You"]'));
  await page.click('#impRead');
  await waitDone(page, 1, 180000);
  check(true, 'file:// import finished on the main thread');
  await ctx.close();

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  server.close();
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
