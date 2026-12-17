// QA for your level in another site's terms (D74): with enough imported
// Lichess blitz games, Your progress translates the estimate. Dev tooling.
// Run from the repo root: node tools/qa-calib.js   Screenshot: /tmp/qa/calib-*.png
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
  var moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7', 'd1f3', 'f7e6', 'b1c3', 'c6b4', 'a2a3', 'b4c2', 'e1d1', 'c2a1'];
  var out = [];
  for (var g = 0; g < 8; g++) {
    var plies = [];
    for (var i = 0; i < moves.length; i += 2) plies.push({ i: i, loss: 40 + (i % 6) * 10, best: 20, of: 20 });
    out.push({ v: 1, id: 'x' + g, profile: pid, started: 1e12 + g, ended: 1.7e12 + g * 1e6, start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: moves, player: 0, result: '1-0', score: 1, reason: 'resign', shortlist: [], met: [], bait: [], slips: [], plies: plies,
      external: { site: 'lichess', gid: 'g' + g, url: '', white: 'me', black: 'you', whiteElo: 1700 + g * 5, blackElo: 1690, timeControl: '180+0', imported: 1 } });
  }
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
  await page.goto(base + '#progress');
  await page.reload();
  await page.waitForSelector('#progressCard.open'); await page.waitForTimeout(400);
  var c = await page.$eval('#progBody .calib', function (e) { return e.textContent; }).catch(function () { return null; });
  if (!/^About \d+ on Lichess blitz\.$/.test(c || '')) errors.push('calib: ' + c);
  var why = await page.$eval('#progBody .calib + .muted', function (e) { return e.textContent; }).catch(function () { return ''; });
  if (!/From your 8 imported Lichess blitz games: you were rated 1718 on average/.test(why) || !/latest rating there: 1735/.test(why)) errors.push('why: ' + why);
  await page.evaluate(function () { document.querySelector('#progBody .calib').scrollIntoView({ block: 'center' }); });
  await page.screenshot({ path: OUT + '/calib-' + tag + '.png' });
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
    await one(browser, base, { width: 1280, height: 800 }, 'dark', 'desktop-dark');
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.log('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall ok');
})();
