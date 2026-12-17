// QA for key moments (D58) in headless Chromium: the alert, a find, a miss
// with Reveal into the review and back, at phone and desktop sizes, light
// and dark. Dev tooling only. Run from the repo root: node tools/qa-keys.js
// Screenshots go to /tmp/qa-keys/. Exits non-zero on any failure.
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var chromium = require('playwright').chromium;
var L = require('../web/learner.js');

var WEB = path.join(__dirname, '..', 'web');
var OUT = '/tmp/qa-keys';
var failures = [];

function serve() {
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  return new Promise(function (resolve) {
    var s = http.createServer(function (req, res) {
      if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[],"ok":true}'); return; }
      var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
      if (f.endsWith('/')) f += 'index.html';
      if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    }).listen(0, function () { resolve(s); });
  });
}

// Guava (Black) has just played Ra4, leaving the rook to Nxa4: a key moment
// for "a loose piece".
function store(arm) {
  var p = L.newProfile('QA'); p.id = 'pqa';
  var profiles = {}; profiles[p.id] = p;
  return JSON.stringify({ v: 1, profiles: profiles, order: [p.id], current: p.id, seenHelp: true, records: [], guestDone: true,
    account: { id: 'qa', name: 'QA', username: 'QA', profile: 'pqa', token: 'qa-token-qa-token-qa-token-qa', cursor: 0, sent: {}, at: 0, recovery: true },
    game: { id: Date.now(), start: 'r5k1/5ppp/8/8/8/2N4P/5PP1/6K1 b - - 0 1', moves: ['a8a4'],
      plies: [{ by: 'o', uci: 'a8a4', loss: 0, best: 0, key: 'hanging', arm: arm, hintMove: 'c3a4' }], player: 0, strength: 1000, playerStrength: 1000,
      shortlist: ['hanging', 'fork', 'pin'], why: null, met: [], cruising: false, frustration: 0, seed: 7, takebacks: 0, over: null } });
}

function check(ok, what) { if (!ok) { failures.push(what); console.log('  FAIL ' + what); } else console.log('  ok   ' + what); }

async function run(browser, base, label, ctxOpts, scheme) {
  var ctx = await browser.newContext(Object.assign({ colorScheme: scheme }, ctxOpts));
  await ctx.addInitScript(function () { window.__chimes = []; });
  await ctx.addInitScript(function (x) { if (!sessionStorage.getItem('qa')) { sessionStorage.setItem('qa', '1'); localStorage.setItem('guavachess.v1', x); } }, store());
  var page = await ctx.newPage(), errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  page.on('console', function (m) { if (m.type() === 'error' && !/favicon|404|maia/i.test(m.text())) errors.push(m.text()); });
  async function tap(sq) { await page.click('#board [aria-label^="' + sq + '"]'); }
  async function line() { return page.evaluate(function () { var e = document.getElementById('planLine'); return { cls: e.className, text: e.textContent }; }); }
  async function boardBox() { return page.evaluate(function () { var r = document.getElementById('board').getBoundingClientRect(); return Math.round(r.width); }); }

  // 1. The alert, naming nothing.
  await page.goto(base + '/');
  await page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); });
  var a = await line(), w0 = await boardBox();
  check(/alert/.test(a.cls) && /Key moment/.test(a.text) && !/loose|hanging|rook|a4/i.test(a.text), label + ': alert shown, names nothing (' + a.text + ')');
  var vis = await page.evaluate(function () {
    var e = document.getElementById('planLine'), cs = getComputedStyle(e);
    return { ring: document.getElementById('board').classList.contains('keyed'), status: document.getElementById('status').textContent,
      bg: cs.backgroundColor, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() };
  });
  check(vis.ring && /key moment/.test(vis.status), label + ': board ring and status say key moment (' + vis.status + ')');
  check(vis.bg !== 'rgba(0, 0, 0, 0)', label + ': alert is a filled banner (' + vis.bg + ')');
  await page.screenshot({ path: OUT + '/' + label + '-1-alert.png' });

  // 2. Found: Nxa4.
  await tap('c3'); await tap('a4');
  await page.waitForFunction(function () { return /found/.test(document.getElementById('planLine').className); }, null, { timeout: 20000 });
  var f = await line();
  check(/You found it: a loose piece/.test(f.text), label + ': found (' + f.text + ')');
  check((await page.evaluate(function () { return window.__chimes.join(','); })) === 'found', label + ': found chime played');
  check(!(await page.evaluate(function () { return document.getElementById('board').classList.contains('keyed'); })), label + ': ring gone after the move');
  await page.waitForFunction(function () { return /Your move|Check/.test(document.getElementById('status').textContent); }, null, { timeout: 20000 });
  check(/found/.test((await line()).cls), label + ': the congratulation stays after Guava replies');
  check(Math.abs((await boardBox()) - w0) <= 1, label + ': board did not change size');
  await page.screenshot({ path: OUT + '/' + label + '-2-found.png' });

  // 3. Take back, play something else: a retry, so no "You found it" — use
  // a fresh copy of the position instead for the miss.
  await page.evaluate(function (x) { localStorage.setItem('guavachess.v1', x); }, store());
  await page.reload();
  await page.waitForFunction(function () { return /alert/.test(document.getElementById('planLine').className); });
  // The hint ladder (D70): first the piece, nothing more.
  await page.click('#planLine .hint');
  check(!!(await page.$('#board .hintfrom[aria-label^="c3"]')) && !(await page.$('#board .hintto')), label + ': Hint marks the piece only');
  check(/Look at your knight on c3/.test((await line()).text), label + ': hint text names the piece');
  await tap('g1'); await tap('h2');
  await page.waitForFunction(function () { return /missed|better|fine/.test(document.getElementById('planLine').className); }, null, { timeout: 20000 });
  var m = await line();
  check(/missed/.test(m.cls) && /stronger idea/.test(m.text) && /Reveal/.test(m.text) && !/loose/.test(m.text), label + ': missed, honest, Reveal offered (' + m.text + ')');
  await page.waitForFunction(function () { var b = document.querySelector('#planLine button'); return b && !b.disabled; }, null, { timeout: 20000 });
  await page.screenshot({ path: OUT + '/' + label + '-3-missed.png' });
  await page.click('#planLine button');
  await page.waitForFunction(function () { return document.body.classList.contains('reviewing'); });
  var msg = await page.textContent('#replayMsg');
  check(/loose piece/i.test(msg) && /Nxa4/.test(msg), label + ': reveal opens the review at the idea (' + msg + ')');
  var arrows = await page.evaluate(function () { return document.querySelectorAll('#board .arrows .arrow').length; });
  check(arrows >= 1, label + ': reveal draws the idea on the board');
  await page.screenshot({ path: OUT + '/' + label + '-4-reveal.png' });
  // No what-if lines on a game still being played (D64).
  await page.evaluate(function () { var sqs = document.querySelectorAll('#board .sq'); for (var i = 0; i < sqs.length; i++) if (/ (white|black) /.test(sqs[i].getAttribute('aria-label') || '')) { sqs[i].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); } });
  check(!(await page.evaluate(function () { return document.body.classList.contains('whatif') || !!document.querySelector('#board .sq.sel') || !document.getElementById('rHint').hidden; })), label + ': the reveal review takes no moves');
  await page.click('#rDone');
  await page.waitForFunction(function () { return !document.body.classList.contains('reviewing'); });
  var back = await line();
  check(/See it again/.test(back.text), label + ': back in the game, the line offers it again (' + back.text + ')');
  var saved = await page.evaluate(function () { var g = JSON.parse(localStorage.getItem('guavachess.v1')).game; return g.plies[1].key; });
  check(saved && saved.revealed === true && saved.kind === 'missed', label + ': the reveal is logged on the move');
  // Sound off in the menu: no chime; On plays a preview.
  await page.click('#menuBtn'); await page.click('#sndOff');
  check(await page.evaluate(function () { return localStorage.getItem('guavachess.sound') === 'off'; }), label + ': sound off is kept');
  await page.evaluate(function () { window.__chimes = []; });
  await page.click('#sndOn');
  check((await page.evaluate(function () { return window.__chimes.join(','); })) === 'key', label + ': sound on plays a preview chime');
  await page.click('#closeMenu');

  // 5. The feedback test (D69), Try again arm: a miss offers Try again,
  // which takes the move back with the chance still there; a find on the
  // second go is "That's the idea".
  await page.evaluate(function (x) { localStorage.setItem('guavachess.v1', x); }, store('retry'));
  await page.reload();
  await page.waitForFunction(function () { return /alert/.test(document.getElementById('planLine').className); });
  // The hint ladder (D70): first the piece, nothing more.
  await page.click('#planLine .hint');
  check(!!(await page.$('#board .hintfrom[aria-label^="c3"]')) && !(await page.$('#board .hintto')), label + ': Hint marks the piece only');
  check(/Look at your knight on c3/.test((await line()).text), label + ': hint text names the piece');
  await tap('g1'); await tap('h2');
  await page.waitForFunction(function () { var b = document.querySelector('#planLine button'); return b && !b.disabled && /Try again/.test(b.textContent); }, null, { timeout: 20000 });
  check(true, label + ': retry arm offers Try again');
  await page.screenshot({ path: OUT + '/' + label + '-5-retry.png' });
  await page.click('#planLine button');
  await page.waitForFunction(function () { return /alert/.test(document.getElementById('planLine').className); }, null, { timeout: 5000 });
  check(true, label + ': Try again brings the key moment back');
  await tap('c3'); await tap('a4');
  await page.waitForFunction(function () { return /found/.test(document.getElementById('planLine').className); }, null, { timeout: 20000 });
  check(/That's the idea/.test((await line()).text), label + ': second go found (' + (await line()).text + ')');
  var rk = await page.evaluate(function () { var g = JSON.parse(localStorage.getItem('guavachess.v1')).game; return g.plies[1].key; });
  check(rk && rk.retry && rk.arm === 'retry', label + ': retry logged with its arm ' + JSON.stringify(rk));

  // 6. Silent arm: no alert, no ring, no word after the move.
  await page.evaluate(function (x) { localStorage.setItem('guavachess.v1', x); }, store('silent'));
  await page.reload();
  await page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); });
  var sl = await line();
  check(!/alert/.test(sl.cls) && !/Key moment/.test(sl.text) && !(await page.evaluate(function () { return document.getElementById('board').classList.contains('keyed'); })), label + ': silent arm shows no alert (' + sl.text + ')');
  await tap('g1'); await tap('h2');
  await page.waitForFunction(function () { return /Your move|Check/.test(document.getElementById('status').textContent) && JSON.parse(localStorage.getItem('guavachess.v1')).game.plies.length >= 3; }, null, { timeout: 20000 });
  var sl2 = await line();
  check(!/key/.test(sl2.cls) && !/stronger|Reveal/.test(sl2.text), label + ': silent arm says nothing after the move (' + sl2.text + ')');
  var sk = await page.evaluate(function () { var g = JSON.parse(localStorage.getItem('guavachess.v1')).game; return g.plies[1].key; });
  check(sk && sk.arm === 'silent' && sk.kind === 'missed', label + ': silent miss still logged ' + JSON.stringify(sk));
  check(!errors.length, label + ': no page errors ' + JSON.stringify(errors));
  await ctx.close();
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve(), base = 'http://localhost:' + server.address().port;
  var browser = await chromium.launch();
  try {
    await run(browser, base, 'phone-light', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, hasTouch: true }, 'light');
    await run(browser, base, 'desktop-dark', { viewport: { width: 1280, height: 860 } }, 'dark');
  } catch (e) { failures.push(String(e && e.stack || e)); console.log(e); }
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' failed' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})();
