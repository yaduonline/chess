// QA for the iOS app's side of the page (D77) without a Mac: Chromium with
// stand-ins for the app's message handlers (a software passkey, clipboard
// and share sheet) and the real api/worker.mjs behind https://guavachess.com/api.
// Checks: no tip link, no web-only words, the account offer can be skipped,
// logs leave only after a yes, sign-up, sign-in on a second device, sync and
// account deletion. Dev tooling only. Run: node tools/qa-app.js [shots folder]
'use strict';
var path = require('path'), fs = require('fs'), http = require('http'), url = require('url'), crypto = require('crypto');
var chromium = require('playwright').chromium;
var fakeD1 = require('../tests/d1-fake.js');
var attestation = require('../tests/native.test.js').attestation;
var L = require('../web/learner.js'), R = require('../web/records.js');
var WEB = path.join(__dirname, '..', 'web'), SHOTS = process.argv[2];
var failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }
function b64(b) { return Buffer.from(b).toString('base64url'); }

// A passkey as iCloud Keychain would hold it, shared by both devices.
var keychain = [];
function passkey(m) {
  var data = Buffer.from(JSON.stringify({ type: m.op === 'create' ? 'webauthn.create' : 'webauthn.get', challenge: m.challenge, origin: 'https://' + m.rpId }));
  var rp = crypto.createHash('sha256').update(m.rpId).digest();
  if (m.op === 'create') {
    var k = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = k.publicKey.export({ format: 'jwk' }), id = crypto.randomBytes(20);
    keychain.push({ id: b64(id), key: k.privateKey });
    return { ok: { id: b64(id), clientDataJSON: b64(data), attestationObject: b64(attestation(Array.from(id), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url'), rp)) } };
  }
  if (!keychain.length) return { error: 'NotAllowedError' };
  var c = keychain[keychain.length - 1], auth = Buffer.concat([rp, Buffer.from([0x1d, 0, 0, 0, 0])]);
  var sig = crypto.sign('sha256', Buffer.concat([auth, crypto.createHash('sha256').update(data).digest()]), c.key);
  return { ok: { id: c.id, clientDataJSON: b64(data), authenticatorData: b64(auth), signature: b64(sig) } };
}

async function main() {
  var W = await import(url.pathToFileURL(path.join(__dirname, '../api/worker.mjs')).href);
  var env = { DB: fakeD1(), RP_ID: 'guavachess.com', ORIGINS: 'https://guavachess.com', APP_ORIGINS: '' }, calls = [];
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  var server = http.createServer(function (req, res) {
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var base = 'http://localhost:' + server.address().port;
  env.APP_ORIGINS = base;
  var browser = await chromium.launch();

  async function device(name, games) {
    var ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), page = await ctx.newPage(); page.setDefaultTimeout(8000);
    var d = { page: page, copied: [], shared: [] };
    page.on('pageerror', function (e) { check(false, name + ': page error ' + e.message); });
    await ctx.route('https://guavachess.com/api/**', async function (route) {
      var q = route.request();
      calls.push({ path: new URL(q.url()).pathname, body: q.postData() || '' });
      var r = await W.handleApi(new Request(q.url(), { method: q.method(), headers: Object.assign(await q.allHeaders(), { origin: base }), body: q.postData() || undefined }), env);
      var h = {}; r.headers.forEach(function (v, k) { h[k] = v; });
      await route.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) });
    });
    await ctx.exposeFunction('__native', function (kind, body) {
      if (kind === 'passkey') return passkey(body);
      if (kind === 'copy') { d.copied.push(body); return { ok: true }; }
      if (kind === 'share') { d.shared.push(body); return { ok: true }; }
    });
    var p = L.newProfile('You'), s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
    s.profiles[p.id] = p;
    for (var i = 1; i <= games; i++) {
      var rec = R.fromGame({ id: i, start: 'x', moves: ['e2e4'], plies: [{ by: 'p', loss: 20, best: false, of: 3 }], player: 1, strength: 800, diag: { ev: [{ t: 1 }] }, over: { result: '1-0', reason: 'resign', score: 1 } }, p.id, { id: name + i, ended: i });
      s.records.push(rec); s.profiles[p.id] = R.apply(s.profiles[p.id], rec);
    }
    await ctx.addInitScript(function (seed) {
      if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', seed);
      function h(kind) { return { postMessage: function (b) { return window.__native(kind, b); } }; }
      window.webkit = { messageHandlers: { haptic: { postMessage: function () {} }, passkey: h('passkey'), copy: h('copy'), share: h('share') } };
    }, JSON.stringify(s));
    await page.goto(base + '/index.html?app=ios');
    return d;
  }
  function store(d) { return d.page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')); }); }
  function open(d, id) { return d.page.locator('#' + id).evaluate(function (e) { return e.classList.contains('open'); }); }
  async function shot(d, name) { if (SHOTS) await d.page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
  function sent(p) { return calls.filter(function (c) { return c.path === p; }); }

  var a = await device('A', 1);
  await a.page.waitForSelector('#welcomeCard.open');
  check(true, 'the account is offered after the first game');
  check(!/Google|Windows|Android/.test(await a.page.innerText('body')), 'no other platforms named on the account page');
  await shot(a, 'app-account');
  await a.page.click('text=Not now');
  check(!(await open(a, 'welcomeCard')), 'and can be skipped');
  await a.page.click('#newBtn'); 
  await a.page.waitForSelector('#logsCard.open');
  check(!sent('/api/diag').length, 'no log sent before the player answers');
  await shot(a, 'app-logs');
  await a.page.click('#logsNo');
  await a.page.click('#newBtn'); await a.page.waitForTimeout(300);
  check(!(await open(a, 'logsCard')) && !(await open(a, 'welcomeCard')), 'neither question comes back');
  await a.page.click('#menuBtn');
  check(!(await a.page.isVisible('#mTip')), 'no tip link in the menu');
  await a.page.click('#mHelp');
  var help = await a.page.innerText('#helpCard');
  check(/Privacy policy/.test(help) && /optional here/.test(help) && !/downloads once/.test(help) && !/coffee/i.test(help), 'How to play has the app\'s words and the privacy link');
  check((await a.page.innerText('#diagToggle')) === 'Send logs', 'logs are off');
  await a.page.click('#copyDiag'); await a.page.waitForTimeout(100);
  check(a.copied.length === 1, 'copy uses the app');
  await a.page.click('#closeHelp');

  await a.page.click('#profileBtn'); await a.page.click('text=Create account or sign in');
  await a.page.fill('#userName', 'AppAnn'); await a.page.click('text=AppAnn is free.'); 
  await a.page.click('#welBody button.primary');
  await a.page.waitForSelector('#codeCard.open');
  check((await store(a)).account.username === 'AppAnn', 'account made with the app\'s passkey');
  await a.page.click('#codeDone');
  await a.page.waitForFunction(function () { return Object.keys(JSON.parse(localStorage.getItem('guavachess.v1')).account.sent).length > 0; });
  check(sent('/api/sync').some(function (c) { return /"A1"/.test(c.body); }) && !sent('/api/sync').some(function (c) { return /"diag":/.test(c.body); }), 'games sync without their logs');

  var b = await device('B', 0);
  await b.page.click('#profileBtn'); await b.page.click('text=Create account or sign in');
  await b.page.click('text=Sign in with your passkey');
  await b.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.account && s.records.some(function (r) { return r.id === 'A1'; }); });
  check(true, 'a second device signs in and gets the games');
  await b.page.evaluate(function () { return document.querySelectorAll('.card.open').forEach(function (c) { c.classList.remove('open'); }); });
  await b.page.click('#profileBtn'); await b.page.waitForSelector('#acctBtns button');
  check(!/Google|Windows/.test(await b.page.innerText('#profileCard')), 'no other platforms named under Your account');
  await shot(b, 'app-your-account');
  await b.page.click('text=Delete account'); await b.page.click('text=Sure?');
  await b.page.waitForFunction(function () { return !JSON.parse(localStorage.getItem('guavachess.v1')).account; });
  check(env.DB.prepare && (await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').bind().first()).n === 0, 'the account is deleted from the app');

  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nall good');
  process.exit(failures.length ? 1 : 0);
}
main().catch(function (e) { console.error(e); process.exit(1); });
