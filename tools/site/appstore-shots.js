// App Store screenshots (D77): the real app page at each size Apple asks
// for, under one line of text. Dev tooling only.
// Run: node tools/site/appstore-shots.js <output folder>
'use strict';
var path = require('path'), fs = require('fs');
var chromium = require('playwright').chromium;
var I = require('./images.js');
var OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/site/appstore-shots.js <output folder>'); process.exit(1); }

// CSS size and scale; the product is Apple's pixel size.
var SIZES = { 'iphone-large': [440, 956, 3], 'iphone-medium': [402, 874, 3], 'ipad-13': [1032, 1376, 2] };
var SHOTS = [
  ['1-play', 'Chess that adapts to you', I.playStore],
  ['2-review', 'See why a move went wrong', I.reviewStore],
  ['3-coach', 'A coach built on your games', I.progressStore],
  ['4-progress', 'Know your level', I.progressStore]
];

async function open(page, name) {
  await page.waitForTimeout(400);
  if (name === '1-play') {
    await page.evaluate(function () { document.querySelectorAll('.card.open').forEach(function (c) { c.classList.remove('open'); }); });
    await page.click('#board [aria-label="f3 white knight"]');
    return;
  }
  await page.evaluate(function () { document.querySelectorAll('.card.open').forEach(function (c) { c.classList.remove('open'); }); });
  if (name === '3-coach') { await page.click('#menuBtn'); await page.click('#mCoach'); await page.waitForSelector('#coachCard.open'); }
  else { await page.click('#menuBtn'); await page.click('#mProgress'); await page.waitForSelector('#progressCard.open'); }
  if (name === '2-review') {
    await page.locator('#progBody li button', { hasText: 'Review' }).last().click();
    await page.click('#tabAll');
    await page.waitForFunction(function () { var n = document.querySelectorAll('#rStrip button').length; return n > 0 && document.querySelectorAll('#rStrip .cls').length === n; }, null, { timeout: 60000 });
    var n = await page.locator('#rStrip button').count();
    for (var j = 1; j <= n; j++) {
      await page.click('#rStrip button[data-k="' + j + '"]');
      if (/You played Nc3/.test(await page.textContent('#replayMsg'))) break;
    }
    await page.waitForFunction(function () { return !/Working out why/.test(document.getElementById('replayMsg').textContent); }, null, { timeout: 60000 });
  }
  await page.waitForTimeout(400);
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  var server = await I.serve(), base = 'http://localhost:' + server.address().port + '/';
  var browser = await chromium.launch();
  await Promise.all(Object.keys(SIZES).map(async function (size) {
    var w = SIZES[size][0], h = SIZES[size][1], pad = size === 'ipad-13', head = pad ? 130 : 120, inner = pad ? 0.86 : 0.84;
    for (var s of SHOTS) {
      var ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SIZES[size][2], colorScheme: 'light' });
      await ctx.addInitScript(function (x) { localStorage.setItem('guavachess.v1', x); }, JSON.stringify(s[2]()));
      var page = await ctx.newPage();
      await page.goto(base + 'index.html?app=ios');
      await open(page, s[0]);
      var shot = (await page.screenshot()).toString('base64');
      await ctx.close();
      ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SIZES[size][2] });
      page = await ctx.newPage();
      await page.setContent('<body style="margin:0;height:100vh;overflow:hidden;background:#3f5b56;font-family:system-ui,Inter,sans-serif;text-align:center">' +
        '<div style="height:' + head + 'px;display:flex;align-items:center;justify-content:center;color:#f4f5f7;font-weight:700;letter-spacing:-.02em;font-size:' + (pad ? 52 : 28) + 'px">' + s[1] + '</div>' +
        '<img style="width:' + inner * 100 + '%;border-radius:' + (pad ? 24 : 32) + 'px;box-shadow:0 12px 40px rgba(0,0,0,.35)" src="data:image/png;base64,' + shot + '"></body>');
      await page.waitForFunction(function () { return document.images[0].naturalWidth > 0; });
      await page.screenshot({ path: path.join(OUT, size + '-' + s[0] + '.jpg'), type: 'jpeg', quality: 92 });
      await ctx.close();
      console.log(size + ' ' + s[0]);
    }
  }));
  await browser.close(); server.close();
})().catch(function (e) { console.error(e); process.exit(1); });
