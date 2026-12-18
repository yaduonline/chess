// QA for "why" in game review (D76): headless Chromium at phone and desktop
// sizes, light and dark. node tools/qa-why.js. Screenshots in /tmp/qa/.
'use strict';
var path = require('path'), fs = require('fs'), http = require('http');
var chromium = require('playwright').chromium;
var E = require('../web/engine.js'), L = require('../web/learner.js'), R = require('../web/records.js');
var WEB = path.join(__dirname, '..', 'web'), failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }

// 3.Ng5?? hangs the knight to the queen.
var MOVES = 'e2e4 e7e5 g1f3 b8c6 f3g5 d8g5 d2d4 g5g6 d4e5 c6e5'.split(' ');
function seed() {
  var p = L.newProfile('Yad'), s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
  var plies = [];
  for (var i = 0; i < MOVES.length; i += 2) {
    plies.push({ by: 'p', uci: MOVES[i], loss: i === 4 ? 300 : 10, best: 30, of: 20, bu: i === 4 ? 'f1c4' : MOVES[i] }, { by: 'o', uci: MOVES[i + 1], loss: 0 });
  }
  var g = { id: 1, start: E.START_FEN, moves: MOVES.slice(), plies: plies, player: E.WHITE, strength: 1000, playerStrength: 1000,
    shortlist: ['fork'], why: null, met: [], over: { result: '0-1', reason: 'resign', score: 0 } };
  var rec = R.fromGame(g, p.id, { id: 'g1', ended: Date.now() - 3600e3, device: 'Mac' });
  s.records.push(rec); p = R.apply(p, rec);
  s.profiles[p.id] = p;
  s.account = { id: 'qa', name: 'Yad', username: 'Yad', profile: p.id, token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true };
  return s;
}

(async function () {
  fs.mkdirSync('/tmp/qa', { recursive: true });
  var server = http.createServer(function (req, res) {
    if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var base = 'http://localhost:' + server.address().port + '/', browser = await chromium.launch(), s = JSON.stringify(seed());
  function msg(page) { return page.textContent('#replayMsg'); }
  function waitMsg(page, re) {
    return page.waitForFunction(function (src) { return new RegExp(src).test(document.getElementById('replayMsg').textContent); }, re.source, { timeout: 40000 }).catch(function () {});
  }
  for (var v of [{ n: 'phone-light', w: 360, h: 740, dark: false }, { n: 'phone-dark', w: 390, h: 844, dark: true }, { n: 'desktop-light', w: 1280, h: 860, dark: false }]) {
    var ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light' });
    await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, s);
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(e.message); });
    await page.goto(base);
    await page.waitForTimeout(300);
    if (await page.isVisible('#coachCard.open')) await page.click('#closeCoach');
    await page.click('#menuBtn'); await page.click('#mGames');
    await page.waitForSelector('#gamesCard.open');
    await page.locator('#gamesBody .glist button.g').first().click();
    await page.waitForSelector('#replayBar.open');
    // Highlights: the costly move says why.
    await page.click('#tabKey');
    check(/Costly move/.test(await msg(page)), v.n + ': the costly move is a highlight (' + await msg(page) + ')');
    await waitMsg(page, /Why: /);
    var m = await msg(page);
    check(/^Move 3\. Costly move: Ng5 \(orange\)\. Why: It puts your knight on g5 where nothing protects it, and Guava takes it with Qxg5\. \S+ \(green\) was better\./.test(m), v.n + ': names the principle (' + m + ')');
    check(/See what happens/.test(m) && /See \S+/.test(m), v.n + ': offers both lines');
    var box = await page.evaluate(function () { var b = document.getElementById('board').getBoundingClientRect(), r = document.getElementById('replayBar').getBoundingClientRect(); return { b: b.width, bottom: r.bottom, h: innerHeight }; });
    check(box.bottom <= box.h + 1, v.n + ': review bar fits on screen (' + Math.round(box.bottom) + ' of ' + box.h + ')');
    await page.screenshot({ path: '/tmp/qa/why-' + v.n + '.png' });
    // The board keeps its size between a move with a reason and one without.
    await page.click('#tabAll'); await page.click('#rFirst');
    var b0 = await page.evaluate(function () { return document.getElementById('board').getBoundingClientRect().width; });
    check(Math.abs(b0 - box.b) < 1, v.n + ': board does not jump (' + b0 + ' vs ' + box.b + ')');
    // All moves: the rating, then the reason.
    for (var k = 0; k < 5; k++) await page.click('#rNext');
    await waitMsg(page, /Why: /);
    m = await msg(page);
    check(/You played Ng5\. (Blunder|Mistake)\. .* was best\. Why: /.test(m), v.n + ': rating then why (' + m + ')');
    // Step through what happens.
    await page.click('#replayMsg button.why >> nth=0');
    check(await page.isVisible('.wilabel'), v.n + ': the line opens on the board');
    m = await msg(page);
    check(/^What happens after Ng5: 3\. Ng5 Qxg5/.test(m), v.n + ': says what the line is (' + m + ')');
    var steps = 0;
    while (!(await page.isDisabled('#rNext')) && steps < 10) { await page.click('#rNext'); steps++; }
    await page.waitForTimeout(200);
    m = await msg(page);
    check(/You lose a knight\./.test(m), v.n + ': the end of the line says what it cost (' + m + ')');
    await page.screenshot({ path: '/tmp/qa/why-line-' + v.n + '.png' });
    await page.click('#rBack');
    check(!(await page.isVisible('.wilabel')), v.n + ': Back to game leaves the line');
    check(!errors.length, v.n + ': no page errors ' + errors.join('; '));
    await ctx.close();
  }
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall good');
  process.exit(failures.length ? 1 : 0);
})();
