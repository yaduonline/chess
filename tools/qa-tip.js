// QA for the tip link (D57) in headless Chromium, with a test Stripe link
// swapped into tip.js as it is served. Checks: menu item and links appear
// at 360 px light and dark; the end-card line shows on game 3, not game 4,
// and not after it was tapped; nothing appears inside the app (?app=1) or
// with the shipped empty link. Run: node tools/qa-tip.js (screens in /tmp/qa-tip).
'use strict';
var path = require('path'), fs = require('fs'), http = require('http');
var chromium = require('playwright').chromium;
var E = require('../web/engine.js');
var WEB = path.join(__dirname, '..', 'web'), OUT = '/tmp/qa-tip', LINK = 'https://buy.stripe.com/test_qa123';
var failures = [];

function serve(link) {
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return new Promise(function (resolve) {
    var s = http.createServer(function (req, res) {
      if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true,"cursor":0,"records":[]}'); return; }
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      var body = fs.readFileSync(f);
      // Swap in this run's link (or none) whatever tip.js ships with.
      if (link !== undefined && path.basename(f) === 'tip.js') body = String(body).replace(/var URL = '[^']*';/, "var URL = '" + link + "';");
      res.end(body);
    }).listen(0, function () { resolve(s); });
  });
}

var SIGNED_IN = JSON.stringify({ v: 1, profiles: {}, order: [], current: null, game: null, seenHelp: false, records: [],
  account: { id: 'qa', name: 'QA', username: 'QA', profile: 'pqa', token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true } });

// One move of ours, then resign: a finished game in a few seconds.
async function quickGame(page) {
  await page.waitForFunction(function () { return /Your move|Check/.test(document.getElementById('status').textContent); }, null, { timeout: 30000 });
  var g = (await page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')); })).game;
  var pos = E.fromFEN(g.start); g.moves.forEach(function (m) { pos = E.play(pos, m); });
  var m = E.legalMoves(pos)[0], fl = g.player === E.BLACK;
  var idx = function (sq) { var r = sq >> 4, f = sq & 7; return (fl ? r : 7 - r) * 8 + (fl ? 7 - f : f); };
  await page.click('#board .sq:nth-child(' + (idx(m.from) + 1) + ')');
  await page.click('#board .sq:nth-child(' + (idx(m.to) + 1) + ')');
  if (m.promo) await page.click('#promoChoices button:first-child');
  await page.waitForFunction(function () { return !document.getElementById('resignBtn').disabled && /Your move|Check/.test(document.getElementById('status').textContent); }, null, { timeout: 30000 });
  await page.click('#resignBtn'); await page.click('#resignBtn');
  await page.waitForSelector('#endCard.open', { timeout: 10000 });
  await page.waitForTimeout(300);
}
function tipVisible(page) { return page.isVisible('#endTip'); }

async function scenario(browser, base, o) {
  var ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, colorScheme: o.scheme || 'light' });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  await page.goto(base + (o.app ? '?app=1' : ''));
  if (await page.isVisible('#closeHelp')) await page.click('#closeHelp');
  var seen = [];
  for (var n = 1; n <= o.games; n++) {
    await quickGame(page);
    seen.push(await tipVisible(page));
    if (n === 3) await page.screenshot({ path: OUT + '/' + o.tag + '-end3.png' });
    if (o.tapAt === n && seen[n - 1]) {
      var href = await page.getAttribute('#endTipLink', 'href');
      if (href !== LINK) errors.push('end link ' + href);
      await page.evaluate(function () { document.getElementById('endTipLink').dispatchEvent(new MouseEvent('click', { cancelable: true })); });
    }
    if (n < o.games) await page.click('#againBtn');
  }
  await page.click('#againBtn').catch(function () {});
  await page.click('#menuBtn');
  await page.waitForTimeout(200);
  var menu = await page.isVisible('#mTip');
  await page.screenshot({ path: OUT + '/' + o.tag + '-menu.png' });
  var want = o.want;
  if (JSON.stringify(seen) !== JSON.stringify(want.end)) errors.push('end card ' + JSON.stringify(seen) + ' wanted ' + JSON.stringify(want.end));
  if (menu !== want.menu) errors.push('menu item ' + menu);
  if (menu && (await page.getAttribute('#mTip', 'href')) !== LINK) errors.push('menu href');
  if (menu && (await page.getAttribute('#mTip', 'rel')) !== 'noopener noreferrer') errors.push('menu rel');
  var over = await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; });
  if (over) errors.push('horizontal overflow');
  console.log((errors.length ? 'FAIL ' : 'ok   ') + o.tag + ' end card ' + JSON.stringify(seen) + ', menu ' + menu);
  if (errors.length) failures.push(o.tag + ': ' + errors.join(' | '));
  await ctx.close();
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var withLink = await serve(LINK), none = await serve('');
  var b1 = 'http://localhost:' + withLink.address().port + '/index.html', b0 = 'http://localhost:' + none.address().port + '/index.html';
  var browser = await chromium.launch();
  try {
    await scenario(browser, b1, { tag: 'light', games: 4, want: { end: [false, false, true, false], menu: true } });
    await scenario(browser, b1, { tag: 'dark', scheme: 'dark', games: 3, want: { end: [false, false, true], menu: true } });
    await scenario(browser, b1, { tag: 'app', app: true, games: 3, want: { end: [false, false, false], menu: false } });
    await scenario(browser, b0, { tag: 'no-link', games: 3, want: { end: [false, false, false], menu: false } });
    // Tapped on game 3: game 8 would show it, but it stays away.
    await scenario(browser, b1, { tag: 'tapped', games: 8, tapAt: 3, want: { end: [false, false, true, false, false, false, false, false], menu: true } });
  } catch (e) { failures.push(String(e && e.stack || e)); }
  await browser.close(); withLink.close(); none.close();
  console.log(failures.length ? '\n' + failures.join('\n') : '\nTip QA passed. Screenshots in ' + OUT);
  process.exit(failures.length ? 1 : 0);
})();
