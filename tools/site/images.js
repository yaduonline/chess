// Makes the pictures for guavachess.com's pages (D44), in headless Chromium
// (pre-installed Playwright; dev tooling, not part of the game):
//   web/favicon.svg, favicon-48.png, apple-touch-icon.png, icon-192.png,
//   icon-512.png               the knight on the accent colour
//   web/og/<page>.png          1200x630 link-preview cards, one per page
//   web/img/<shot>-<theme>.jpg real screenshots of the game on a phone
// Run: node tools/site/images.js   (then look at the files)
//      node tools/site/images.js --cards=faq,about   only those link cards
'use strict';
var path = require('path'), fs = require('fs'), http = require('http');
var chromium = require('playwright').chromium;
var E = require('../../web/engine.js'), L = require('../../web/learner.js'), R = require('../../web/records.js');
var C = require('./pages.js');
var WEB = path.join(__dirname, '..', '..', 'web');

var ACCENT = '#3f5b56', PAGE = '#f4f5f7', INK = '#1f242b', MUTED = '#5d6670', LIGHT = '#ece6d8', DARK = '#9fb3a5';

function pieceSVG(code) { return fs.readFileSync(path.join(WEB, 'pieces', code + '.svg'), 'utf8'); }
function favicon() {
  var inner = pieceSVG('wN').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="' + ACCENT + '"/>' +
    '<svg x="5" y="4" width="54" height="54" viewBox="0 0 933 933">' + inner + '</svg></svg>\n';
}

// A board as HTML for the cards: pieces from web/pieces, one arrow.
function boardHTML(fen, arrow, size) {
  var pos = E.fromFEN(fen), sq = size / 8, out = '';
  for (var r = 7; r >= 0; r--) for (var f = 0; f < 8; f++) {
    var s = r * 16 + f, p = pos.board[s], light = (r + f) % 2 === 1;
    out += '<div style="background:' + (light ? LIGHT : DARK) + ';display:flex;align-items:center;justify-content:center">' +
      (p ? '<img src="pieces/' + (p & 8 ? 'b' : 'w') + 'PNBRQK'.charAt((p & 7) - 1) + '.svg" style="width:90%;height:90%;filter:drop-shadow(0 2px 2px rgba(20,24,28,.38))">' : '') + '</div>';
  }
  var svg = '';
  if (arrow) {
    var a = arrow.map(function (n) { return [(n.charCodeAt(0) - 97 + 0.5) * sq, (8 - (+n[1]) + 0.5) * sq]; });
    var dx = a[1][0] - a[0][0], dy = a[1][1] - a[0][1], len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, hl = sq * 0.42, hw = sq * 0.3;
    var ex = a[1][0] - ux * hl, ey = a[1][1] - uy * hl;
    svg = '<svg width="' + size + '" height="' + size + '" style="position:absolute;inset:0"><line x1="' + a[0][0] + '" y1="' + a[0][1] + '" x2="' + ex + '" y2="' + ey + '" stroke="rgba(46,140,87,.85)" stroke-width="' + sq * 0.2 + '" stroke-linecap="round"/>' +
      '<polygon fill="rgba(46,140,87,.85)" points="' + a[1][0] + ',' + a[1][1] + ' ' + (ex - uy * hw) + ',' + (ey + ux * hw) + ' ' + (ex + uy * hw) + ',' + (ey - ux * hw) + '"/></svg>';
  }
  return '<div style="position:relative;width:' + size + 'px;height:' + size + 'px;display:grid;grid-template-columns:repeat(8,1fr);grid-template-rows:repeat(8,1fr);border-radius:10px;overflow:hidden;box-shadow:0 2px 0 #d8dce2,0 18px 50px rgba(0,0,0,.18)">' + out + svg + '</div>';
}

// What each card says. The board shows a real position: a knight fork
// (white Nc7+ hits king and rook) with the arrow for the move.
var FORK = 'r1b1k2r/ppp2ppp/2n5/3Nq3/8/8/PPPBBPPP/R2QK2R w KQkq - 0 10';
var CARDS = {
  home: ['A chess opponent that<br>plays your weak spots', 'It names them before the game. Free, no puzzles.'],
  'chess-bot-that-plays-your-weaknesses': ['A chess bot that<br>plays your weak spots', 'It steers real games toward what you miss.'],
  'learn-chess-without-puzzles': ['Learn chess<br>without puzzles', 'The practice happens in your own games.'],
  'humanlike-chess-bot': ['A chess bot that<br>plays like a person', 'Humanlike moves from Maia-2, at your level.'],
  'free-chess-game-review': ['Free chess game review,<br>every move explained', 'Ratings, arrows and the moments that mattered.'],
  'learn-chess-by-playing': ['Learn chess by playing,<br>not by drills', 'The patterns you need turn up in your own games.'],
  'chess-for-beginners': ['Chess for beginners,<br>at your level', 'A patient opponent that adapts as you learn.'],
  'chess-rating-estimate': ['What is my<br>chess rating?', 'An estimate from how you play, with a range.'],
  about: ['Guava Chess', 'Chess against an opponent that adapts to you.'],
  'ai-chess-coach': ['An AI chess coach that<br>learns from your games', 'A coach you play against. Free, no ads.'],
  'personal-chess-coach': ['A personal chess coach,<br>built from your games', 'Your weak spots, your level, your next step.'],
  faq: ['Guava Chess:<br>questions and answers', 'How the chess coach you play against works.']
};
function cardHTML(k) {
  var c = CARDS[k];
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><base href="http://x/"><style>body{margin:0;width:1200px;height:630px;background:' + PAGE + ';font-family:ui-rounded,system-ui,"Segoe UI",Roboto,sans-serif;color:' + INK + ';display:flex;align-items:center;gap:56px;padding:0 64px;box-sizing:border-box}' +
    '.t{flex:1}.b{font-weight:700;font-size:30px;display:flex;align-items:center;gap:12px;margin-bottom:34px}.b span{color:' + ACCENT + ';font-size:40px}h1{font-size:58px;line-height:1.08;letter-spacing:-.02em;margin:0 0 22px}p{font-size:28px;color:' + MUTED + ';margin:0 0 38px;line-height:1.3}.u{display:inline-block;background:' + ACCENT + ';color:' + PAGE + ';font-weight:700;font-size:26px;padding:12px 24px;border-radius:14px}</style></head><body>' +
    '<div class="t"><div class="b"><span>♞</span>Guava Chess</div><h1>' + c[0] + '</h1><p>' + c[1] + '</p><div class="u">guavachess.com</div></div>' +
    boardHTML(FORK, ['d5', 'c7'], 480) + '</body></html>';
}

// Stores for the screenshots, in the shape game.js keeps (guavachess.v1).
var RUY = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3 c6a5 b3c2 c7c5 d2d4 d8c7 b1d2 c5d4 c3d4 a5c6 d2b3 a6a5 c1e3 a5a4 b3d2 c8d7 a1c1 c7b7 d2f1 f8c8 f1g3 c6b4 c2b1 a8a5'.split(' ');
function baseStore(name) {
  var p = L.newProfile(name);
  // Signed in (a stand-in account; the local server answers /api with nothing).
  var s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
  s.account = { id: 'shot', name: name, username: name, profile: p.id, token: 'shot-token-shot-token-shot-token', cursor: 0, sent: {}, at: 0, recovery: true };
  return { p: p, s: s };
}
// Several past games for Your progress (made-up move scores, real UI).
function progressStore() {
  var b = baseStore('Sam'), p = b.p, s = b.s;
  for (var n = 0; n < 12; n++) {
    var plies = [];
    for (var i = 0; i < RUY.length; i += 2) {
      var x = { by: 'p', uci: RUY[i], loss: i < 20 ? 12 + n : 60 + 3 * (n % 5), best: 30, of: 5 };
      if (i === 24) x.opp = { concept: n % 3 ? 'fork' : 'pin', difficulty: 1000, found: n % 2 === 0, gain: 300, label: 'a fork' };
      if (i === 4 && n % 2) x.prin = [{ concept: 'develop', difficulty: 750, found: n > 6, detail: '3 pieces were still at home' }];
      if (i === 30) x.prin = [{ concept: 'threats', difficulty: 1100, found: n > 3, detail: n > 3 ? 'dealt with a threat of a fork' : 'missed a threat of a fork' }];
      plies.push(x, { by: 'o', uci: RUY[i + 1], loss: 0 });
    }
    var g = { id: n, start: E.START_FEN, moves: RUY.slice(), plies: plies, player: E.WHITE, strength: 1100, playerStrength: 1100,
      shortlist: ['fork', 'pin', 'skewer'], why: R.whyAll(p, ['fork', 'pin', 'skewer'], { fork: { rating: 900 }, pin: { rating: 1100 }, skewer: { rating: 1200 } }),
      met: ['fork'], over: { result: n % 3 ? '1-0' : '0-1', reason: 'resign', score: n % 3 ? 1 : 0 } };
    var rec = R.fromGame(g, p.id, { id: 'g' + n, ended: Date.now() - (12 - n) * 3600e3, device: n % 2 ? 'iPhone' : 'Mac' });
    s.records.push(rec); p = R.apply(p, rec);
  }
  s.profiles[p.id] = p;
  return s;
}
// One finished game for the review, made with tools/site's search: an
// Italian game where the player (Black) puts a knight on c3, where the
// queen simply takes it. Every other move is the engine's own choice.
var LEGAL = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4 c3d4 c5b4 c1d2 b4d2 b1d2 d7d5 e4d5 f6d5 d1b3 c6e7 e1g1 e8g8 f1e1 c7c6 d2e4 d8c7 e4c5 d5c3 b3c3 c8f5 c5e4 a8d8 c3c2 a7a6'.split(' ');
function reviewStore() {
  var b = baseStore('Sam'), p = b.p, s = b.s, mv = LEGAL;
  var g = { id: 1, start: E.START_FEN, moves: mv, plies: mv.map(function (u, i) { return i % 2 ? { by: 'p', uci: u, loss: 0, best: 0, of: 1 } : { by: 'o', uci: u, loss: 0 }; }),
    player: E.BLACK, strength: 1100, playerStrength: 1100, shortlist: ['fork'], why: {}, met: [], over: { result: '1-0', reason: 'resign', score: 0 } };
  var rec = R.fromGame(g, p.id, { id: 'g1', ended: Date.now() - 3600e3, device: 'iPhone' });
  s.records.push(rec); s.profiles[p.id] = R.apply(p, rec);
  return s;
}
// A game in progress, White to move.
function playStore() {
  var b = baseStore('Sam'), s = b.s, mv = RUY.slice(0, 16);
  s.profiles[b.p.id] = b.p;
  s.game = { id: 1, start: E.START_FEN, moves: mv, plies: mv.map(function (u, i) { return { by: i % 2 ? 'o' : 'p', uci: u, loss: 0 }; }),
    player: E.WHITE, strength: 1100, playerStrength: 1100, shortlist: ['fork'], why: {}, met: [], cruising: false, frustration: 0, seed: 1, takebacks: 0, over: null };
  return s;
}

function serve() {
  var server = http.createServer(function (req, res) {
    if (req.url.indexOf('/api/') === 0) { req.resume(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"cursor":0,"records":[]}'); return; }
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(function (r) { server.listen(0, function () { r(server); }); });
}

// --cards=a,b: make only those link-preview cards (no icons, no screenshots).
var ONLY = (process.argv.filter(function (a) { return a.indexOf('--cards=') === 0; })[0] || '').slice(8).split(',').filter(Boolean);

module.exports = { playStore: playStore, reviewStore: reviewStore, progressStore: progressStore, serve: serve };
if (require.main === module) (async function () {
  fs.mkdirSync(path.join(WEB, 'og'), { recursive: true });
  fs.mkdirSync(path.join(WEB, 'img'), { recursive: true });
  var server = await serve(), base = 'http://localhost:' + server.address().port + '/';
  var browser = await chromium.launch();

  // Icons.
  if (!ONLY.length) fs.writeFileSync(path.join(WEB, 'favicon.svg'), favicon());
  var ctx = await browser.newContext({ deviceScaleFactor: 1 }), page = await ctx.newPage();
  for (var sz of ONLY.length ? [] : [[48, 'favicon-48.png'], [180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']]) {
    await page.setViewportSize({ width: sz[0], height: sz[0] });
    // The touch icon fills its square: iOS rounds the corners itself.
    var svg = favicon(); if (sz[0] >= 180) svg = svg.replace('rx="14"', 'rx="0"');
    await page.setContent('<html><body style="margin:0"><img style="display:block;width:' + sz[0] + 'px;height:' + sz[0] + 'px" src="data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') + '"></body></html>');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(WEB, sz[1]), omitBackground: sz[0] < 180 });
  }

  // Link-preview cards.
  await page.setViewportSize({ width: 1200, height: 630 });
  for (var k of ONLY.length ? ONLY : Object.keys(CARDS)) {
    if (!CARDS[k]) throw new Error('no card ' + k);
    await page.goto(base + 'site.css');   // same origin, so the piece files load
    await page.setContent(cardHTML(k).replace('<base href="http://x/">', '<base href="' + base + '">'));
    await page.waitForFunction(function () { return Array.prototype.every.call(document.images, function (i) { return i.complete && i.naturalWidth; }); });
    await page.screenshot({ path: path.join(WEB, 'og', k + '.png') });
  }
  await ctx.close();

  // Screenshots of the game on a phone.
  for (var theme of ONLY.length ? [] : ['light', 'dark']) {
    for (var shot of ['play', 'review', 'progress']) {
      var store = shot === 'play' ? playStore() : shot === 'review' ? reviewStore() : progressStore();
      ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: theme });
      await ctx.addInitScript(function (x) { localStorage.setItem('guavachess.v1', x); }, JSON.stringify(store));
      page = await ctx.newPage();
      await page.goto(base);
      await page.waitForTimeout(400);
      if (shot === 'play') {
        await page.click('#board [aria-label="f3 white knight"]');
      } else if (shot === 'progress') {
        await page.click('#progressBtn'); await page.waitForSelector('#progressCard.open'); await page.waitForTimeout(300);
      } else {
        await page.click('#progressBtn'); await page.waitForSelector('#progressCard.open');
        await page.locator('#progBody li button', { hasText: 'Review' }).last().click();
        await page.click('#tabAll');
        await page.waitForFunction(function () { var n = document.querySelectorAll('#rStrip button').length; return n > 0 && document.querySelectorAll('#rStrip .cls').length === n; }, null, { timeout: 120000 });
        // The first move of yours that gave something away, with the arrow
        // for the better one: real ratings from the game's own engine.
        var n = await page.locator('#rStrip button').count(), found = false;
        for (var j = 1; j <= n && !found; j++) {
          await page.click('#rStrip button[data-k="' + j + '"]');
          var msg = await page.textContent('#replayMsg');
          if (/You played Nc3/.test(msg) && /was best/.test(msg) && /Blunder/.test(msg)) found = true;
        }
        if (!found) throw new Error('review: no mistake of yours to show');
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: path.join(WEB, 'img', shot + '-' + theme + '.jpg'), type: 'jpeg', quality: 72 });
      await ctx.close();
      console.log('shot ' + shot + ' ' + theme);
    }
  }
  await browser.close(); server.close();
})().catch(function (e) { console.error(e); process.exit(1); });
