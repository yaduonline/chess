// QA for Replays, the hint ladder and stars (D70): a missed fork from a past
// game comes back as a short replay from that position; hints show the
// piece, the square, then the move; a hinted find is practice, the replay
// ends after a few moves with a card, and replays never show up as games.
// Dev tooling only. Run from the repo root: node tools/qa-replay.js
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
  function game() { return page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')).game; }); }
  // Coach page: Replays section with stars (6 loose pieces found) and a due replay.
  var st = await page.textContent('#coachBody .replays .stars');
  if (st !== '\u2605 6') errors.push('stars: ' + st);
  if (!await page.$('#coachBody .replays .btn.primary')) errors.push('no Start a replay button');
  await page.screenshot({ path: OUT + '/replay-' + tag + '-coach.png' });
  await page.click('#coachBody .replays .btn.primary');
  await page.waitForTimeout(500);
  var g = await game();
  if (!g.replay || g.replay.bu !== 'g1f3' || !/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\//.test(g.start)) errors.push('replay game: ' + JSON.stringify({ r: g.replay, s: g.start }));
  var plan = await page.textContent('#planLine');
  if (!/Replay\. A position from your game/.test(plan)) errors.push('plan line: ' + plan);
  // Hint ladder: piece, square, move.
  await page.click('#planLine .hint');
  await page.waitForTimeout(150);
  if (!await page.$('#board .hintfrom[aria-label^="g1"]')) errors.push('hint 1 did not mark g1');
  if (await page.$('#board .hintto')) errors.push('hint 1 showed the square too');
  await page.click('#planLine .hint');
  await page.waitForTimeout(150);
  if (!await page.$('#board .hintto[aria-label^="f3"]')) errors.push('hint 2 did not mark f3');
  await page.click('#planLine .hint');
  await page.waitForTimeout(150);
  var said = await page.textContent('#planLine');
  if (!/Here it is: Nf3/.test(said)) errors.push('hint 3: ' + said);
  if (!await page.$('#board svg path, #board svg line, svg.arrows *')) errors.push('hint 3 drew no arrow');
  await page.screenshot({ path: OUT + '/replay-' + tag + '-hint.png' });
  // Play the move and three more; the replay ends after four player moves.
  for (var k = 0; k < 4; k++) {
    await page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')).game; return s && (s.over || s.moves.length % 2 === 0); }, null, { timeout: 30000 });
    g = await game();
    if (g.over) break;
    var uci = k === 0 ? 'g1f3' : await page.evaluate(function (g) {
      var E = window.ChessEngine, p = E.fromFEN(g.start);
      g.moves.forEach(function (m) { p = E.play(p, m); });
      var ms = E.legalMoves(p).filter(function (m) { return !m.promo; });
      return E.toUCI(ms[0]);
    }, g);
    await page.click('#board [aria-label^="' + uci.slice(0, 2) + '"]');
    await page.click('#board [aria-label^="' + uci.slice(2, 4) + '"]');
    await page.waitForTimeout(200);
  }
  await page.waitForFunction(function () { return document.getElementById('replayCard').classList.contains('open'); }, null, { timeout: 30000 });
  var card = { t: await page.textContent('#rpTitle'), x: await page.textContent('#rpText') };
  if (card.t !== 'Not this time' || !/with a hint/.test(card.x)) errors.push('card: ' + JSON.stringify(card));
  var over = await page.evaluate(function () { var b = document.querySelector('#replayCard .box'); return b.scrollWidth - b.clientWidth; });
  if (over > 1) errors.push('card overflow ' + over + 'px');
  await page.screenshot({ path: OUT + '/replay-' + tag + '-card.png' });
  var recs = await page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')).records; });
  var rr = recs.filter(function (r) { return r.replay; });
  if (rr.length !== 1 || rr[0].replay.pass !== false || rr[0].replay.from !== 'qa5' && rr[0].replay.from.indexOf('qa') !== 0) errors.push('replay record: ' + JSON.stringify(rr.map(function (r) { return r.replay; })));
  var p1 = rr[0] && rr[0].plies.filter(function (x) { return x.i === 0; })[0];
  if (!p1 || p1.hint !== 3) errors.push('first ply hint level: ' + JSON.stringify(p1));
  // Back to the coach: stars unchanged (hinted), replays never listed as games.
  await page.click('#rpCoach');
  await page.waitForTimeout(400);
  st = await page.textContent('#coachBody .replays .stars');
  if (st !== '\u2605 6') errors.push('stars after hinted replay: ' + st);
  var played = await page.evaluate(function (pid) { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return window.ChessReport.games(s.profiles[pid], s.records).length; }, pid);
  if (played !== 6) errors.push('games list counts ' + played);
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
