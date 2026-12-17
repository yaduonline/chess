// QA for the admin page (admin.html, D55) in Chromium against the real
// Worker (api/worker.mjs) on a fake D1: the owner sees players, games and
// levels and can open a level graph; another account is turned away.
// Dev tooling only. Run: node tools/qa-admin.js   (screenshots in /tmp/qa)
'use strict';
var path = require('path'), fs = require('fs'), http = require('http'), url = require('url');
var chromium = require('playwright').chromium;
var fakeD1 = require('../tests/d1-fake.js');
var WEB = path.join(__dirname, '..', 'web'), failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }

(async function () {
  var W = await import(url.pathToFileURL(path.join(__dirname, '../api/worker.mjs')).href);
  var DB = fakeD1(), now = Date.now();
  var env = { DB: DB, RP_ID: 'localhost', ORIGINS: '', ADMINS: 'own' };
  function acct(id, name, elo) {
    DB.raw.prepare('INSERT INTO accounts (id, name, profile, identity, created, handle) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, name, 'p' + id, JSON.stringify({ id: 'p' + id, name: name, created: 1 }), now - 864e5 * 3, name.toLowerCase());
  }
  acct('own', 'Yadnyesh'); acct('bea', 'Bea'); acct('cy', 'Cy');
  function games(acc, count, stampLast) {
    for (var n = 0; n < count; n++) {
      var plies = []; for (var i = 0; i < 40; i += 2) plies.push({ i: i, loss: n < 15 ? 120 : 40, best: 30, of: 5 });
      var rec = { v: 1, id: acc + n, profile: 'p' + acc, ended: now - (count - n) * 36e5, plies: plies, result: '1-0', score: 1, abandoned: false };
      if (stampLast && n === count - 1) rec.elo = { value: 1180, low: 1090, high: 1270 };
      DB.raw.prepare('INSERT INTO records (account, id, ended, body) VALUES (?, ?, ?, ?)').run(acc, rec.id, rec.ended, JSON.stringify(rec));
    }
  }
  games('own', 30, true); games('cy', 12, false);   // Cy's games predate D55: no stamp
  DB.raw.prepare("INSERT INTO sessions (hash, account, created, seen) VALUES (?, 'own', 1, 1)").run(await hash('own-token-own-token-own-token'));
  DB.raw.prepare("INSERT INTO sessions (hash, account, created, seen) VALUES (?, 'bea', 1, 1)").run(await hash('bea-token-bea-token-bea-token'));
  async function hash(t) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }

  var server = http.createServer(async function (req, res) {
    if (req.url.indexOf('/api/') === 0) {
      var r = await W.handleApi(new Request('http://localhost' + req.url, { method: req.method, headers: req.headers }), env);
      res.writeHead(r.status, { 'Content-Type': 'application/json' }); res.end(await r.text()); return;
    }
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var base = 'http://localhost:' + server.address().port + '/', browser = await chromium.launch();
  function store(tok) { return JSON.stringify({ v: 1, profiles: {}, records: [], account: { token: tok } }); }
  for (var v of [{ n: 'phone-dark', w: 360, h: 780, dark: true }, { n: 'desktop-light', w: 1280, h: 860, dark: false }]) {
    var ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: v.dark ? 'dark' : 'light' });
    await ctx.addInitScript(function (x) { localStorage.setItem('guavachess.v1', x); }, store('own-token-own-token-own-token'));
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(e.message); });
    await page.goto(base + 'admin.html');
    await page.waitForSelector('#aRows tr');
    var t = await page.textContent('main');
    check(/3\s*players/.test(t), v.n + ': player count');
    await page.waitForFunction(function () { return !/…/.test(document.getElementById('aRows').textContent); });
    var cy = await page.locator('#aRows tr', { hasText: 'Cy' }).textContent();
    check(/\d+ \(\d+–\d+\)/.test(cy), v.n + ': level computed from records when none is stamped (' + cy + ')');
    check(/Yadnyesh \(you\)/.test(t) && /1180 \(1090–1270\)/.test(t), v.n + ': owner row with level');
    check(/Bea/.test(t), v.n + ': other players listed');
    await page.locator('#aRows button', { hasText: 'Graph' }).first().click();
    await page.waitForSelector('.graphrow .elo-chart');
    check(/Level after each game/.test(await page.textContent('.graphrow')), v.n + ': level graph from the records');
    await page.click('#aProdBtn');
    await page.waitForSelector('#aProd li');
    var prod = await page.textContent('#aProd');
    check(/Players who finished a game here: \d+/.test(prod) && /Finished focuses, found/.test(prod) && /Level/.test(prod), v.n + ': product numbers (' + prod.slice(0, 90) + '…)');
    check(!(await page.evaluate(function () { return document.documentElement.scrollWidth > innerWidth + 1; })) || v.w < 500, v.n + ': fits (table scrolls on a phone)');
    await page.screenshot({ path: '/tmp/qa/admin-' + v.n + '.png', fullPage: true });
    check(!errors.length, v.n + ': no page errors ' + errors.join(' | '));
    await ctx.close();
  }
  var ctx2 = await browser.newContext();
  await ctx2.addInitScript(function (x) { localStorage.setItem('guavachess.v1', x); }, store('bea-token-bea-token-bea-token'));
  var p2 = await ctx2.newPage(); await p2.goto(base + 'admin.html'); await p2.waitForTimeout(500);
  check(/only for the owner/.test(await p2.textContent('#aMsg')) && await p2.isHidden('#aBody'), 'another account is turned away');
  var ctx3 = await browser.newContext(), p3 = await ctx3.newPage(); await p3.goto(base + 'admin.html'); await p3.waitForTimeout(300);
  check(/Sign in/.test(await p3.textContent('#aMsg')), 'signed out: asked to sign in');
  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nAdmin QA passed.');
  process.exit(failures.length ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
