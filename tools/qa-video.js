// QA for saving the recap as a video (D73): the recap bar's Save video
// records the recap on a canvas with MediaRecorder and offers the file.
// Timings are sped up through ChessCoach.CFG. Dev tooling only.
// Run from the repo root: node tools/qa-video.js   Frames: /tmp/qa/video-*.png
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

async function one(browser, base, size, scheme, tag) {
  var ctx = await browser.newContext({ viewport: size, colorScheme: scheme, acceptDownloads: true });
  await ctx.addInitScript(function (x) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', x); }, SIGNED_IN);
  await ctx.addInitScript(function () { window.__video = null; window.speechSynthesis = undefined; });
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
  await page.evaluate(function () { var C = window.ChessCoach.CFG; C.videoStepMs = 60; C.videoHoldMs = 300; C.videoPerChar = 2; C.videoHoldMax = 600; });
  await page.click('#replayBtn');
  await page.waitForFunction(function () { return document.body.classList.contains('recapping'); }, null, { timeout: 5000 });
  if (!await page.isVisible('#recapVideo')) errors.push('no Save video button');
  var bar = await page.evaluate(function () { var b = document.getElementById('recapCtl'); return b.scrollWidth - b.clientWidth; });
  if (bar > 1) errors.push('recap bar overflows ' + bar + 'px');
  await page.screenshot({ path: OUT + '/video-' + tag + '-bar.png' });
  await page.click('#recapVideo');
  await page.waitForFunction(function () { return document.getElementById('videoCard').classList.contains('open'); });
  if (await page.textContent('#recapPause') !== 'Play') errors.push('recap not paused while recording');
  await page.waitForTimeout(1200);
  var frame = await page.evaluate(function () { return window.__videoCanvas ? window.__videoCanvas.toDataURL('image/png') : null; });
  if (!frame) errors.push('no canvas');
  else fs.writeFileSync(OUT + '/video-' + tag + '-frame.png', Buffer.from(frame.split(',')[1], 'base64'));
  await page.screenshot({ path: OUT + '/video-' + tag + '-making.png' });
  await page.waitForFunction(function () { return !document.getElementById('vidSave').hidden; }, null, { timeout: 60000 });
  var v = await page.evaluate(function () { return window.__video; });
  if (!v || v.size < 20000 || !/^video\//.test(v.type)) errors.push('video: ' + JSON.stringify(v));
  if (!/Your video is ready/.test(await page.textContent('#vidTitle'))) errors.push('title: ' + await page.textContent('#vidTitle'));
  await page.screenshot({ path: OUT + '/video-' + tag + '-ready.png' });
  var dl = page.waitForEvent('download', { timeout: 5000 }).catch(function () { return null; });
  await page.click('#vidSave');
  var d = await dl;
  if (!d || !/^guava-chess-recap\.(webm|mp4)$/.test(d.suggestedFilename())) errors.push('download: ' + (d && d.suggestedFilename()));
  await page.click('#vidCancel');
  if (await page.isVisible('#videoCard.open')) errors.push('Close left the card open');
  await ctx.close();
  if (errors.length) failures.push(tag + ': ' + errors.join('; '));
  console.log((errors.length ? 'FAIL ' : 'ok   ') + tag + (errors.length ? ' ' + errors.join('; ') : '') + (v ? ' (' + v.type + ', ' + Math.round(v.size / 1024) + ' KB)' : ''));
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
