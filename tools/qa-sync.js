// QA for accounts and sync (M7) in real Chromium with virtual passkeys.
// Serves web/ and the real api/worker.mjs (fake D1 over node:sqlite) on
// localhost, then: device A plays a move, creates an account; device B
// (same passkey, as iCloud Keychain would sync it) signs in and must see
// A's games and A's game in progress; B moves, A picks it up; A deletes
// the account. Dev tooling only. Run: node tools/qa-sync.js
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var url = require('url');
var chromium = require('playwright').chromium;
var fakeD1 = require('../tests/d1-fake.js');
var R = require('../web/records.js');
var L = require('../web/learner.js');

var WEB = path.join(__dirname, '..', 'web');
var failures = [];
function check(ok, msg) { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) failures.push(msg); }

async function main() {
  var W = await import(url.pathToFileURL(path.join(__dirname, '../api/worker.mjs')).href);
  var env = { DB: fakeD1(), RP_ID: 'localhost' };
  var types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  var server = http.createServer(async function (req, res) {
    if (req.url.startsWith('/api/')) {
      var chunks = []; for await (var c of req) chunks.push(c);
      var body = Buffer.concat(chunks);
      var r = await W.handleApi(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers, body: body.length ? body : undefined }), env);
      var h = {}; r.headers.forEach(function (v, k) { h[k] = v; });
      res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); return;
    }
    var f = path.join(WEB, decodeURIComponent(req.url.split('?')[0]));
    if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(function (r) { server.listen(0, r); });
  var port = server.address().port, base = 'http://localhost:' + port + '/';
  env.ORIGINS = 'http://localhost:' + port;

  var browser = await chromium.launch();
  async function device(name, seed) {
    var ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    var page = await ctx.newPage(), errors = [];
    page.on('pageerror', function (e) { errors.push(name + ': ' + e.stack); });
    var cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    var auth = (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId;
    if (seed) await ctx.addInitScript(function (s) { if (!localStorage.getItem('guavachess.v1')) localStorage.setItem('guavachess.v1', s); }, JSON.stringify(seed));
    await page.goto(base);
    return { name: name, ctx: ctx, page: page, cdp: cdp, auth: auth, errors: errors };
  }
  function store(d) { return d.page.evaluate(function () { return JSON.parse(localStorage.getItem('guavachess.v1')); }); }
  async function openAccount(d) { await d.page.click('#profileBtn'); await d.page.waitForSelector('#acctBtns button'); }
  async function tapMove(d, from, to) {
    // White at the bottom: visual index = (7 - rank) * 8 + file.
    function idx(sq) { var f = sq.charCodeAt(0) - 97, r = +sq[1] - 1; return (7 - r) * 8 + f; }
    await d.page.click('#board .sq:nth-child(' + (idx(from) + 1) + ')');
    await d.page.click('#board .sq:nth-child(' + (idx(to) + 1) + ')');
  }

  // Device A: a player with two finished games, playing White.
  var p = L.newProfile('Ann'), seed = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, seenHelp: true, records: [] };
  seed.profiles[p.id] = p;
  [1, 2].forEach(function (i) {
    var rec = R.fromGame({ id: i, start: 'x', moves: ['e2e4'], plies: [{ by: 'p', loss: 20, best: false, of: 3 }], player: 1, strength: 800, over: { result: '1-0', reason: 'resign', score: 1 } }, p.id, { id: 'seed' + i, ended: i });
    seed.records.push(rec); seed.profiles[p.id] = R.apply(seed.profiles[p.id], rec);
  });
  var a = await device('A', seed);
  async function welcome(d) { await d.page.waitForSelector('#welcomeCard.open', { timeout: 10000 }); }
  async function hint(d, re) { await d.page.waitForFunction(function (src) { return new RegExp(src).test(document.getElementById('userHint').textContent); }, re.source, { timeout: 10000 }).catch(function () {}); return d.page.textContent('#userHint'); }
  function wel(d, text) { return d.page.locator('#welBody button', { hasText: text }); }
  async function closeAll(d) { await d.page.evaluate(function () { document.querySelectorAll('.card.open').forEach(function (c) { if (c.id !== 'welcomeCard') c.classList.remove('open'); }); }); }

  // D42: no playing without an account. A has 2 games from before accounts.
  await welcome(a);
  check(await a.page.isVisible('#welcomeCard.open'), 'A first sees Create your account, not the board');
  check(/2 games already played on this device come with you/.test(await a.page.textContent('#welBody')), 'A is told the local games move into the account');
  await a.page.fill('#userName', 'ab');
  check(/At least 3/.test(await hint(a, /At least/)), 'too-short usernames are refused as you type');
  check(await wel(a, 'Create account').isDisabled(), 'Create account waits for a good username');
  await a.page.fill('#userName', 'Ann_B');
  check(/is free/.test(await hint(a, /free/)), 'a free username is confirmed');
  await wel(a, 'Create account').click();
  await a.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.account && s.account.cursor > 0; }, null, { timeout: 15000 });
  await a.page.waitForSelector('#codeCard.open', { timeout: 5000 }).catch(function () {});
  var code = (await a.page.textContent('#codeText')) || '';
  check(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code), 'a recovery code is shown once after sign-up (' + code + ')');
  await a.page.screenshot({ path: '/tmp/qa/sync-code.png' });
  await a.page.click('#codeDone');
  check(!(await a.page.isVisible('#welcomeCard.open')), 'after sign-up the board is there');
  var sa = await store(a);
  check(!!sa.account && sa.account.profile === p.id && sa.account.username === 'Ann_B', 'A created the account Ann_B, keeping its profile');
  var rows = await env.DB.prepare('SELECT COUNT(*) n FROM records').first();
  check(rows.n === 2, 'A\'s 2 local games are in the account (' + rows.n + ')');
  check(!(await a.page.$('#addProfile')) && !(await a.page.$('#profileList')), 'no local players list any more');
  await a.page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); }, null, { timeout: 20000 });
  sa = await store(a);
  check(sa.game && sa.game.player === 0, 'A plays White');
  await tapMove(a, 'e2', 'e4');
  await a.page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); }, null, { timeout: 30000 });

  // D39: the game's log reaches the server with only the install id.
  await a.page.evaluate(function () { window.dispatchEvent(new Event('pagehide')); });
  await a.page.waitForTimeout(800);
  var inst = await a.page.evaluate(function () { return localStorage.getItem('guavachess.install'); });
  var dg = (await env.DB.prepare('SELECT * FROM diag').all()).results;
  check(dg.length >= 1 && dg[0].install === inst && JSON.parse(dg[0].body).ev.some(function (e) { return e.k === 'turn'; }), 'the game log is sent with only a random install id (' + dg.length + ' row)');
  var body0 = dg[0].body;
  check(!/Ann/.test(body0) && !/e2e4/.test(body0), 'the log carries no name and no moves');
  await a.page.evaluate(function () { document.getElementById('diagToggle').click(); });
  check(/Start sending/.test(await a.page.textContent('#diagToggle')), 'How to play can stop sending logs');
  await a.page.evaluate(function () { document.dispatchEvent(new Event('visibilitychange')); });
  await a.page.evaluate(function () { window.dispatchEvent(new Event('pagehide')); });
  await a.page.waitForTimeout(800);
  var dg2 = (await env.DB.prepare('SELECT body FROM diag').all()).results;
  check(dg2.length === dg.length && dg2[0].body === body0, 'once stopped, nothing more is sent');
  await a.page.evaluate(function () { document.getElementById('diagToggle').click(); });
  // Push the game in progress (A's tab goes to the background).
  await a.page.evaluate(function () { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await a.page.waitForTimeout(800);
  var acc = await env.DB.prepare('SELECT game_at FROM accounts').first();
  check(acc && acc.game_at > 0, 'A\'s game in progress is stored');

  // Device B: the same passkey (synced). Usernames are unique, any case.
  var creds = (await a.cdp.send('WebAuthn.getCredentials', { authenticatorId: a.auth })).credentials;
  var b = await device('B', null);
  for (var c of creds) await b.cdp.send('WebAuthn.addCredential', { authenticatorId: b.auth, credential: c });
  await b.page.waitForTimeout(500); await closeAll(b);
  await b.page.click('#profileBtn');
  await b.page.locator('#acctBtns button', { hasText: 'Create account or sign in' }).click();
  await welcome(b);
  check(await b.page.inputValue('#userName') === '', 'a fresh device starts with an empty username');
  await b.page.fill('#userName', 'ann_b');
  check(/taken/.test(await hint(b, /taken/)), 'someone else\'s username (any case) shows as taken');
  await wel(b, 'Sign in with your passkey').click();
  await b.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.account && s.account.cursor > 0; }, null, { timeout: 15000 });
  await b.page.waitForTimeout(500);
  var sb = await store(b);
  check(sb.current === p.id && sb.profiles[p.id].games === 2, 'B signed in and has A\'s 2 games');
  check(sb.game && sb.game.moves[0] === 'e2e4' && sb.game.moves.length === 2, 'B resumed A\'s game in progress (' + (sb.game && sb.game.moves.join(' ')) + ')');
  await closeAll(b);
  await b.page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); }, null, { timeout: 30000 });
  await tapMove(b, 'd2', 'd4');
  await b.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.game.moves.length >= 4; }, null, { timeout: 30000 });
  await b.page.evaluate(function () { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await b.page.waitForTimeout(800);
  await a.page.evaluate(function () { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await a.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.game.moves.length >= 4; }, null, { timeout: 10000 }).catch(function () {});
  sa = await store(a);
  check(sa.game.moves[2] === 'd2d4', 'A continued from B\'s move (' + sa.game.moves.join(' ') + ')');

  // B adds its own passkey (a second virtual authenticator on B).
  await b.cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: b.auth });
  b.auth = (await b.cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId;
  await openAccount(b);
  await b.page.locator('#acctBtns button', { hasText: 'Add a passkey' }).click();
  await b.page.waitForFunction(function () { return /Passkey added/.test(document.getElementById('acctText').textContent); }, null, { timeout: 10000 }).catch(function () {});
  check(/now has 2 passkeys/.test(await b.page.textContent('#acctText')), 'B added a second passkey to the account');
  await b.page.click('#closeProfiles');

  // A changes its username; B picks it up on its next sync.
  await openAccount(a);
  await a.page.screenshot({ path: '/tmp/qa/sync-account.png' });
  await a.page.locator('#acctBtns button', { hasText: 'Change username' }).click();
  await a.page.fill('#userName', 'Yad');
  await hint(a, /free/);
  await a.page.locator('#acctBtns button', { hasText: 'Save' }).click();
  await a.page.waitForFunction(function () { return /Signed in as Yad/.test(document.getElementById('acctText').textContent); }, null, { timeout: 10000 }).catch(function () {});
  check(/Signed in as Yad/.test(await a.page.textContent('#acctText')), 'A changed its username to Yad');
  await b.page.evaluate(function () { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await b.page.waitForTimeout(800);
  sb = await store(b);
  check(sb.account.name === 'Yad' && sb.profiles[p.id].name === 'Yad', 'B shows the new name after syncing');
  await a.page.click('#closeProfiles');

  // Device C: no passkey at all, signs in with the recovery code.
  var c3 = await device('C', null);
  await c3.page.waitForTimeout(500); await closeAll(c3);
  await c3.page.click('#profileBtn');
  await c3.page.locator('#acctBtns button', { hasText: 'Create account or sign in' }).click();
  await welcome(c3);
  await wel(c3, 'Use a recovery code').click();
  await c3.page.fill('#recoveryInput', code.toLowerCase());
  await wel(c3, /^Sign in$/).click();
  await c3.page.waitForSelector('#codeCard.open', { timeout: 10000 }).catch(function () {});
  var code2 = (await c3.page.textContent('#codeText')) || '';
  var sc = await store(c3);
  check(sc.account && sc.account.name === 'Yad' && code2 && code2 !== code, 'C signed in with the recovery code and got a new one');
  await c3.page.waitForTimeout(800);
  sc = await store(c3);
  check(sc.profiles[p.id] && sc.profiles[p.id].games === 2, 'C has the account\'s games');
  // An account from before usernames is asked to pick one, prefilled.
  await env.DB.prepare('UPDATE accounts SET handle = NULL').run();
  await c3.page.evaluate(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); s.account.username = null; localStorage.setItem('guavachess.v1', JSON.stringify(s)); });
  await c3.page.reload();
  await welcome(c3);
  check(/Pick your username/.test(await c3.page.textContent('#welBody')) && await c3.page.inputValue('#userName') === 'Yad', 'an older account is asked for a username, prefilled');
  await hint(c3, /your name now/);
  await wel(c3, 'Save username').click();
  await c3.page.waitForFunction(function () { return !document.getElementById('welcomeCard').classList.contains('open'); }, null, { timeout: 10000 }).catch(function () {});
  var h = await env.DB.prepare('SELECT handle FROM accounts').first();
  check(h.handle === 'yad' && !(await c3.page.isVisible('#welcomeCard.open')), 'the older account now has the username Yad');
  check(!c3.errors.length, 'C: no page errors ' + c3.errors.join(' | '));

  // A brand-new player gets one game without an account, then signs up.
  var d4 = await device('D', null);
  await d4.page.waitForTimeout(800);
  check(!(await d4.page.isVisible('#welcomeCard.open')), 'a new player can start the first game without an account');
  await closeAll(d4);
  await d4.page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); }, null, { timeout: 20000 });
  await tapMove(d4, 'e2', 'e4');
  await d4.page.waitForFunction(function () { return /Your move/.test(document.getElementById('status').textContent); }, null, { timeout: 30000 });
  await d4.page.click('#resignBtn'); await d4.page.waitForTimeout(300);
  if (!(await d4.page.isVisible('#endCard.open'))) await d4.page.click('#resignBtn').catch(function () {});
  await d4.page.waitForSelector('#endCard.open', { timeout: 5000 });
  check(!(await d4.page.isVisible('#welcomeCard.open')), 'the finished free game shows its result first');
  await d4.page.click('#againBtn');
  await welcome(d4);
  check(/keep playing/.test(await d4.page.textContent('#welBody')) && /1 game already played/.test(await d4.page.textContent('#welBody')), 'the next game asks for an account, bringing the free game along');
  await d4.page.fill('#userName', 'Newbie');
  await hint(d4, /free/);
  await wel(d4, 'Create account').click();
  await d4.page.waitForFunction(function () { var s = JSON.parse(localStorage.getItem('guavachess.v1')); return s.account && s.account.cursor > 0; }, null, { timeout: 15000 });
  var nr = await env.DB.prepare("SELECT COUNT(*) n FROM records r JOIN accounts a ON a.id = r.account WHERE a.handle = 'newbie'").first();
  check(nr.n === 1, 'the free game is in the new account (' + nr.n + ')');
  check(!d4.errors.length, 'D: no page errors ' + d4.errors.join(' | '));

  // Delete the account from A: the device forgets it and asks again.
  await closeAll(a);
  await openAccount(a);
  var del = a.page.locator('#acctBtns button', { hasText: 'Delete account' });
  await del.click(); await a.page.locator('#acctBtns button', { hasText: 'Sure?' }).click();
  await a.page.waitForFunction(function () { return !JSON.parse(localStorage.getItem('guavachess.v1')).account; }, null, { timeout: 10000 });
  rows = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM records) r, (SELECT COUNT(*) FROM accounts) a, (SELECT COUNT(*) FROM passkeys) k').first();
  check(rows.r === 1 && rows.a === 1 && rows.k === 1, 'deleting the account removes everything of it on the server (only D\'s account is left)');
  sa = await store(a);
  check(!sa.records.length && await a.page.isVisible('#welcomeCard.open') && /deleted/.test(await a.page.textContent('#welBody')), 'after deleting, the device is clear and back at Create your account');
  await a.page.screenshot({ path: '/tmp/qa/sync-welcome.png' });
  check(!a.errors.length && !b.errors.length, 'no page errors ' + a.errors.concat(b.errors).join(' | '));

  await browser.close(); server.close();
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nSync QA passed.');
  process.exit(failures.length ? 1 : 0);
}
main().catch(function (e) { console.error(e); process.exit(1); });
