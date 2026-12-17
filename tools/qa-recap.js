// QA for the game recap (D68): from the end card, Watch recap plays the
// game's moments with captions and a voice (stubbed here, so we can read what
// it says), then Full review and Done behave. Dev tooling only.
// Run from the repo root: node tools/qa-recap.js   Screenshots: /tmp/qa/recap-*.png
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
var MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'f6d5', 'g5f7', 'e8f7', 'd1f3', 'f7e6', 'b1c3', 'c6b4', 'a2a3', 'b4c2', 'e1d1', 'c2a1'];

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

async function one(browser, base, size, scheme, tag, opts) {
  opts = opts || {};
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme, reducedMotion: opts.reduced ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  // A voice that finishes at once and remembers what it said.
  await ctx.addInitScript(function (noVoice) {
    window.__said = [];
    if (noVoice) { try { delete window.speechSynthesis; } catch (e) { /* */ } window.speechSynthesis = undefined; return; }
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    Object.defineProperty(window, 'speechSynthesis', { value: { speak: function (u) { window.__said.push(u.text); setTimeout(function () { u.onend && u.onend(); }, 60); }, cancel: function () {} }, configurable: true });
  }, !!opts.noVoice);
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base);
  await page.waitForFunction(function () { return JSON.parse(localStorage.getItem('guavachess.v1') || '{}').game; });
  await page.evaluate(function (moves) {
    var s = JSON.parse(localStorage.getItem('guavachess.v1'));
    var g = s.game;
    g.player = 0; g.moves = moves.slice(); g.shortlist = ['fork']; g.met = []; g.coach = { focus: 'fork' };
    g.plies = moves.map(function (u, i) { return i % 2 ? { by: 'o', uci: u, loss: 0, best: 0 } : { by: 'p', uci: u, loss: 0, best: 30, of: 5, bestUci: u }; });
    g.over = { result: '0-1', reason: 'resign', score: 0 };
    var plies = [];
    for (var i = 0; i < moves.length; i += 2) plies.push({ i: i, loss: 120 + i * 12, best: 0, of: 20, bu: 'd2d4' });
    plies[3].opp = { concept: 'fork', found: false, gain: 300 }; plies[3].key = { concept: 'fork', kind: 'missed' };
    s.records.push({ v: 1, id: 'r1', profile: s.current, ended: Date.now(), start: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: moves.slice(), player: 0, score: 0, result: '0-1', reason: 'resign',
      shortlist: ['fork'], coach: { focus: 'fork' }, bait: [], plies: plies, slips: [] });
    localStorage.setItem('guavachess.v1', JSON.stringify(s));
  }, MOVES);
  await page.reload();
  await page.waitForFunction(function () { return document.getElementById('endCard').classList.contains('open'); }, null, { timeout: 10000 });
  if ((await page.textContent('#replayBtn')) !== 'Watch recap') errors.push('end card button: ' + await page.textContent('#replayBtn'));
  await page.click('#replayBtn');
  await page.waitForFunction(function () { return document.body.classList.contains('recapping'); }, null, { timeout: 5000 });
  var cap0 = await page.textContent('#replayMsg');
  if (!/^Guava won by resignation, in 10 moves\. Here are the \d moments that mattered\.$/.test(cap0)) errors.push('intro: ' + cap0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/recap-' + tag + '-intro.png' });
  // Wait for a moment with arrows, then the end.
  await page.waitForFunction(function () { return /^2 \//.test(document.getElementById('recapCount').textContent); }, null, { timeout: 20000 });
  await page.waitForFunction(function () { return /^Move \d+\S* (Missed|You found|Costly|Guava slipped|You punished)/.test(document.getElementById('replayMsg').textContent); }, null, { timeout: 20000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/recap-' + tag + '-moment.png' });
  var total = await page.evaluate(function () { return +document.getElementById('recapCount').textContent.split('/')[1]; });
  if (total < 5 || total > 9) errors.push('lines: ' + total + ' (intro + 3-7 moments + outro)');
  await page.waitForFunction(function () { var t = document.getElementById('recapCount').textContent.split(' / '); return t[0] === t[1] && /recap\./.test(document.getElementById('replayMsg').textContent); }, null, { timeout: opts.noVoice ? 90000 : 40000 });
  var outro = await page.textContent('#replayMsg');
  if (!/^Your focus, a fork: you found 0 of 1 this game\. That's the recap\.$/.test(outro)) errors.push('outro: ' + outro);
  await page.waitForTimeout(200);
  var said = await page.evaluate(function () { return window.__said; });
  if (!opts.noVoice) {
    if (said.length !== total) errors.push('voice lines ' + said.length + ' vs ' + total);
    said.forEach(function (x) { if (/\((green|orange|red)\)|✦/.test(x)) errors.push('voice reads marks: ' + x); });
  }
  // Pause holds; Full review leaves the recap but stays in the review.
  await page.click('#recapFull');
  if (await page.evaluate(function () { return document.body.classList.contains('recapping'); })) errors.push('Full review did not end the recap');
  if (!await page.evaluate(function () { return document.body.classList.contains('reviewing'); })) errors.push('Full review left the review');
  if (!await page.isVisible('#rNext')) errors.push('step buttons hidden after Full review');
  await page.click('#rDone');
  await page.waitForTimeout(300);
  if (!await page.isVisible('#endCard.open')) errors.push('Done did not return to the end card');
  // Again, and Done straight from the recap.
  await page.click('#replayBtn');
  await page.waitForTimeout(300);
  await page.click('#recapPause');
  var c1 = await page.textContent('#recapCount'); await page.waitForTimeout(1500);
  if (await page.textContent('#recapCount') !== c1) errors.push('Pause did not hold');
  await page.click('#recapDone');
  await page.waitForTimeout(300);
  if (!await page.isVisible('#endCard.open')) errors.push('recap Done did not return to the end card');
  var over = await page.evaluate(function () { return document.documentElement.scrollWidth - innerWidth; });
  if (over > 1) errors.push('horizontal overflow ' + over);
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
    await one(browser, base, { width: 390, height: 844 }, 'dark', 'phone-dark', { reduced: true });
    await one(browser, base, { width: 1280, height: 800 }, 'light', 'desktop-light', { noVoice: true });
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.log('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall ok');
})();
