// Accounts and sync Worker (api/worker.mjs), in Node with a fake D1 and a
// simulated passkey (WebCrypto ES256). Node only: tests/index.html skips it.
(function () {
  'use strict';
  if (typeof require === 'undefined') return;
  var assert = require('./assert.js');
  var fakeD1 = require('./d1-fake.js');
  var path = require('path');
  var url = require('url');
  var subtle = globalThis.crypto.subtle;

  var ENV = { RP_ID: 'guavachess.com', ORIGINS: 'https://guavachess.com,https://www.guavachess.com', APP_ORIGINS: 'guava://app' };
  var ORIGIN = 'https://guavachess.com';
  var W = null;
  async function worker() { return W || (W = await import(url.pathToFileURL(path.join(__dirname, '../api/worker.mjs')).href)); }
  function env() { return Object.assign({ DB: fakeD1() }, ENV); }

  async function call(e, method, p, data, token, origin) {
    var mod = await worker();
    var headers = { 'Content-Type': 'application/json', Origin: origin || ORIGIN };
    if (token) headers.Authorization = 'Bearer ' + token;
    var res = await mod.handleApi(new Request('https://guavachess.com' + p, { method: method, headers: headers, body: data ? JSON.stringify(data) : undefined }), e);
    return { status: res.status, body: await res.json(), headers: res.headers };
  }

  async function sha(b) { return new Uint8Array(await subtle.digest('SHA-256', b)); }
  function cat() { var n = 0, i; for (i = 0; i < arguments.length; i++) n += arguments[i].length; var o = new Uint8Array(n), k = 0; for (i = 0; i < arguments.length; i++) { o.set(arguments[i], k); k += arguments[i].length; } return o; }
  function rawToDer(raw) {
    function int(b) { var i = 0; while (i < b.length - 1 && b[i] === 0) i++; b = b.subarray(i); if (b[0] & 0x80) b = cat(new Uint8Array([0]), b); return cat(new Uint8Array([2, b.length]), b); }
    var r = int(raw.subarray(0, 32)), s = int(raw.subarray(32));
    return cat(new Uint8Array([0x30, r.length + s.length]), r, s);
  }

  // A passkey on a simulated device.
  async function device(mod, rpId, origin) {
    var keys = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    var spki = new Uint8Array(await subtle.exportKey('spki', keys.publicKey));
    var id = mod.b64url(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    var count = 0;
    async function authData(flags) { var c = new Uint8Array(4); new DataView(c.buffer).setUint32(0, count); return cat(await sha(new TextEncoder().encode(rpId)), new Uint8Array([flags]), c); }
    function clientData(type, challenge) { return new TextEncoder().encode(JSON.stringify({ type: type, challenge: challenge, origin: origin || ORIGIN })); }
    return {
      id: id,
      bump: function () { count++; },
      create: async function (opts) {
        return { id: id, clientDataJSON: mod.b64url(clientData('webauthn.create', opts.publicKey.challenge)), authenticatorData: mod.b64url(await authData(0x45)), publicKey: mod.b64url(spki), publicKeyAlgorithm: -7 };
      },
      get: async function (opts, tamper) {
        var cd = clientData('webauthn.get', opts.publicKey.challenge), ad = await authData(0x05);
        var sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, cat(ad, await sha(cd))));
        if (tamper) sig[5] ^= 1;
        return { id: id, clientDataJSON: mod.b64url(cd), authenticatorData: mod.b64url(ad), signature: mod.b64url(rawToDer(sig)) };
      }
    };
  }

  function rec(id, ended, profile) { return { v: 1, id: id, profile: profile || 'pA', ended: ended, moves: ['e2e4'], plies: [], bait: [], score: 1 }; }

  var signUps = 0;
  async function signUp(e, mod, name) {
    name = name || (signUps++ ? 'Ana' + signUps : 'Ana');
    var dev = await device(mod, 'guavachess.com');
    var o = await call(e, 'POST', '/api/register/options', { name: name });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    var r = await call(e, 'POST', '/api/register/verify', { challengeId: o.body.challengeId, name: name, credential: await dev.create(o.body), identity: { id: 'pA', name: name, created: 1 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(/^[A-Z2-9-]{23}$/.test(r.body.code), 'registration returns a recovery code');
    return { dev: dev, token: r.body.token, account: r.body.account, code: r.body.code };
  }

  module.exports = {
    'api: register with a passkey, then sign in on another device': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod, 'Ana');
      assert.equal(s.account.profile, 'pA');
      var me = await call(e, 'GET', '/api/me', null, s.token);
      assert.equal(me.body.account.name, 'Ana');
      assert.equal(me.body.account.username, 'Ana');
      var o = await call(e, 'POST', '/api/login/options', {});
      var l = await call(e, 'POST', '/api/login/verify', { challengeId: o.body.challengeId, credential: await s.dev.get(o.body) });
      assert.equal(l.status, 200, JSON.stringify(l.body));
      assert.equal(l.body.account.id, s.account.id);
      // A challenge works once.
      var again = await call(e, 'POST', '/api/login/verify', { challengeId: o.body.challengeId, credential: await s.dev.get(o.body) });
      assert.equal(again.status, 400);
    },

    'api: renaming an account changes its name and its profile identity': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var r = await call(e, 'POST', '/api/name', { name: '  Yad  ' }, s.token);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.account.name, 'Yad');
      assert.equal(r.body.account.identity.name, 'Yad');
      var sy = await call(e, 'POST', '/api/sync', { cursor: 0, records: [] }, s.token);
      assert.equal(sy.body.identity.name, 'Yad');
      assert.equal((await call(e, 'POST', '/api/name', { name: ' ' }, s.token)).status, 400);
      assert.equal((await call(e, 'POST', '/api/name', { name: 'yad' }, s.token)).status, 200, 'own name in another case is fine');
      assert.equal((await call(e, 'POST', '/api/name', { name: 'X' })).status, 401);
    },

    'api: a second passkey (another device) signs in to the same account': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var pc = await device(mod, 'guavachess.com');
      var o = await call(e, 'POST', '/api/passkey/options', {}, s.token);
      assert.equal(o.status, 200);
      assert.equal(o.body.publicKey.user.id, s.account.id);
      assert.equal(o.body.publicKey.excludeCredentials[0].id, s.dev.id, 'the existing passkey is excluded');
      var v = await call(e, 'POST', '/api/passkey/verify', { challengeId: o.body.challengeId, credential: await pc.create(o.body) }, s.token);
      assert.equal(v.status, 200, JSON.stringify(v.body));
      assert.equal(v.body.passkeys, 2);
      var lo = await call(e, 'POST', '/api/login/options', {});
      var l = await call(e, 'POST', '/api/login/verify', { challengeId: lo.body.challengeId, credential: await pc.get(lo.body) });
      assert.equal(l.body.account.id, s.account.id);
      assert.equal((await call(e, 'GET', '/api/me', null, l.body.token)).body.passkeys, 2);
      // Adding needs a session, and a challenge from that same account.
      assert.equal((await call(e, 'POST', '/api/passkey/options', {})).status, 401);
      var other = await signUp(e, mod);
      var o2 = await call(e, 'POST', '/api/passkey/options', {}, other.token);
      var x = await device(mod, 'guavachess.com');
      assert.equal((await call(e, 'POST', '/api/passkey/verify', { challengeId: o2.body.challengeId, credential: await x.create(o2.body) }, s.token)).status, 400);
    },

    'api: a recovery code signs in once, then is replaced': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var code = (await call(e, 'POST', '/api/register/verify', {}, null)).status; // no challenge: refused
      assert.equal(code, 400);
      var me = await call(e, 'GET', '/api/me', null, s.token);
      assert.equal(me.body.account.recovery, true, 'registration made a code');
      var c1 = (await call(e, 'POST', '/api/recovery', {}, s.token)).body.code;
      assert.ok(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(c1), c1);
      var r = await call(e, 'POST', '/api/recover', { code: ' ' + c1.toLowerCase().replace(/-/g, ' ') + ' ' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.account.id, s.account.id);
      assert.ok(r.body.code && r.body.code !== c1, 'a new code replaces the used one');
      assert.equal((await call(e, 'POST', '/api/recover', { code: c1 })).status, 401, 'used code is dead');
      assert.equal((await call(e, 'POST', '/api/recover', { code: 'AAAAA' })).status, 400);
      assert.equal((await call(e, 'POST', '/api/recover', { code: r.body.code })).status, 200);
    },

    'api: rejects a bad signature, a wrong origin and a wrong relying party': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var o = await call(e, 'POST', '/api/login/options', {});
      assert.equal((await call(e, 'POST', '/api/login/verify', { challengeId: o.body.challengeId, credential: await s.dev.get(o.body, true) })).status, 401);
      var evil = await device(mod, 'guavachess.com', 'https://evil.example');
      var o2 = await call(e, 'POST', '/api/register/options', { name: 'Xavier' });
      var r2 = await call(e, 'POST', '/api/register/verify', { challengeId: o2.body.challengeId, credential: await evil.create(o2.body), identity: { id: 'pX', name: 'Xavier' }, name: 'Xavier' });
      assert.equal(r2.status, 400); assert.equal(r2.body.error, 'wrong origin');
      var other = await device(mod, 'evil.example');
      var o3 = await call(e, 'POST', '/api/register/options', { name: 'Yolanda' });
      var r3 = await call(e, 'POST', '/api/register/verify', { challengeId: o3.body.challengeId, credential: await other.create(o3.body), identity: { id: 'pY', name: 'Yolanda' }, name: 'Yolanda' });
      assert.equal(r3.body.error, 'wrong rp');
      assert.equal((await call(e, 'POST', '/api/sync', { cursor: 0 }, 'not-a-real-token-at-all-xx')).status, 401);
    },

    'api: a counter that goes backwards is refused (cloned key)': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      s.dev.bump(); s.dev.bump();
      var o = await call(e, 'POST', '/api/login/options', {});
      assert.equal((await call(e, 'POST', '/api/login/verify', { challengeId: o.body.challengeId, credential: await s.dev.get(o.body) })).status, 200);
      var o2 = await call(e, 'POST', '/api/login/options', {});
      assert.equal((await call(e, 'POST', '/api/login/verify', { challengeId: o2.body.challengeId, credential: await s.dev.get(o2.body) })).status, 401);
    },

    'api: sync unions records from two devices and pages by cursor': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var a = await call(e, 'POST', '/api/sync', { cursor: 0, records: [rec('g1', 10), rec('g2', 20), rec('bad', 5, 'someoneElse')] }, s.token);
      assert.equal(a.body.records.length, 2, 'other profiles are ignored');
      var b = await call(e, 'POST', '/api/sync', { cursor: 0, records: [rec('g2', 20), rec('g3', 30)] }, s.token);
      assert.equal(b.body.records.map(function (r) { return r.id; }).join(','), 'g1,g2,g3');
      var c = await call(e, 'POST', '/api/sync', { cursor: a.body.cursor, records: [] }, s.token);
      assert.equal(c.body.records.map(function (r) { return r.id; }).join(','), 'g3', 'only what device A lacks');
      assert.equal(c.body.identity.id, 'pA');
    },

    'api: the newest game in progress wins': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      await call(e, 'POST', '/api/sync', { cursor: 0, game: { at: 100, body: { moves: ['e2e4'] } } }, s.token);
      var old = await call(e, 'POST', '/api/sync', { cursor: 0, game: { at: 50, body: { moves: ['d2d4'] } } }, s.token);
      assert.equal(old.body.game.body.moves[0], 'e2e4');
      var cleared = await call(e, 'POST', '/api/sync', { cursor: 0, game: { at: 200, body: null } }, s.token);
      assert.equal(cleared.body.game.body, null);
    },

    'api: CORS only for our origins and the app; delete removes everything': async function () {
      var e = env(), mod = await worker();
      var s = await signUp(e, mod);
      var app = await call(e, 'GET', '/api/me', null, s.token, 'guava://app');
      assert.equal(app.headers.get('Access-Control-Allow-Origin'), 'guava://app');
      var evil = await call(e, 'GET', '/api/me', null, s.token, 'https://evil.example');
      assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
      await call(e, 'POST', '/api/sync', { cursor: 0, records: [rec('g1', 1)] }, s.token);
      assert.equal((await call(e, 'DELETE', '/api/account', null, s.token)).status, 200);
      assert.equal((await call(e, 'GET', '/api/me', null, s.token)).status, 401);
      assert.equal(e.DB.raw.prepare('SELECT COUNT(*) AS n FROM records').get().n, 0);
      assert.equal(e.DB.raw.prepare('SELECT COUNT(*) AS n FROM passkeys').get().n, 0);
    },

    'api: anonymous diagnostics are stored per install and game, without an account': async function () {
      var e = env();
      var d = { v: 1, ua: 'iOS18 Safari18', ev: [{ t: 0.1, k: 'turn', ms: 40 }, { t: 9, k: 'restart', why: 'stall' }], flags: ['restart', 'BAD flag!'] };
      var a = await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: Date.now() - 60000, diag: d, n: 12 });
      assert.equal(a.status, 200);
      d.ev.push({ t: 12, k: 'err', m: 'x' });
      var game = Date.now() - 1000;   // a second game, a minute later
      await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: d, n: 14, over: 'checkmate' });
      await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: d, n: 15, over: 'checkmate' });
      var rows = e.DB.raw.prepare('SELECT * FROM diag ORDER BY game').all();
      assert.equal(rows.length, 2, 'one row per game, replaced');
      assert.equal(rows[0].flags, 'restart', 'only clean flag names');
      assert.equal(JSON.parse(rows[1].body).n, 15);
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'short', game: game, diag: d })).status, 400);
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: 5, diag: d })).status, 400);
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: { ev: 3 } })).status, 400);
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: d }, null, 'https://evil.example')).status, 403);
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: d }, null, 'guava://app')).status, 200);
      var big = { v: 1, ua: 'x', ev: [] }; for (var i = 0; i < 160; i++) big.ev.push({ t: i, k: 'err', m: new Array(200).join('x') });
      assert.equal((await call(e, 'POST', '/api/diag', { install: 'abcdefghijklmnop', game: game, diag: big })).status, 413);
    },

    'api: usernames are unique whatever the case, and checked before a passkey is made (D42)': async function () {
      var e = env(), mod = await worker();
      var a = await signUp(e, mod, 'Magnus');
      var chk = await call(e, 'GET', '/api/username?u=magnus');
      assert.equal(chk.body.available, false);
      assert.equal((await call(e, 'GET', '/api/username?u=Hikaru')).body.available, true);
      assert.equal((await call(e, 'GET', '/api/username?u=ab')).body.reason, 'too short');
      assert.equal((await call(e, 'GET', '/api/username?u=9lives')).body.available, false);
      assert.equal((await call(e, 'GET', '/api/username?u=Admin')).body.available, false, 'reserved');
      assert.equal((await call(e, 'POST', '/api/register/options', { name: 'MAGNUS' })).status, 409);
      assert.equal((await call(e, 'POST', '/api/register/options', { name: 'a b' })).status, 400);
      var b = await signUp(e, mod, 'Hikaru');
      assert.equal((await call(e, 'POST', '/api/name', { name: 'magnus' }, b.token)).status, 409, 'cannot take another player\'s name');
      // Two sign-ups racing for one name: the second verify is refused.
      var d1 = await device(mod, 'guavachess.com'), d2 = await device(mod, 'guavachess.com');
      var o1 = await call(e, 'POST', '/api/register/options', { name: 'Judit' }), o2 = await call(e, 'POST', '/api/register/options', { name: 'judit' });
      assert.equal((await call(e, 'POST', '/api/register/verify', { challengeId: o1.body.challengeId, name: 'Judit', credential: await d1.create(o1.body), identity: { id: 'pJ', name: 'Judit' } })).status, 200);
      assert.equal((await call(e, 'POST', '/api/register/verify', { challengeId: o2.body.challengeId, name: 'judit', credential: await d2.create(o2.body), identity: { id: 'pK', name: 'judit' } })).status, 409);
      // Accounts from before D42 have no username until they pick one.
      e.DB.raw.prepare('UPDATE accounts SET handle = NULL WHERE id = ?').run(a.account.id);
      assert.equal((await call(e, 'GET', '/api/me', null, a.token)).body.account.username, null);
      assert.equal((await call(e, 'POST', '/api/name', { name: 'Magnus' }, a.token)).body.account.username, 'Magnus');
    },
    'api: admin is for the ADMINS account only, with games and the latest stamped level (D55)': async function () {
      var e = env(), mod = await worker();
      var owner = await signUp(e, mod, 'Owner'), other = await signUp(e, mod, 'Bea');
      e.ADMINS = owner.account.id;
      var now = Date.now();
      function rec(id, extra) { return Object.assign({ v: 1, id: id, profile: 'pA', ended: now - 1000 + id.length, plies: [] }, extra || {}); }
      var r = await call(e, 'POST', '/api/sync', { cursor: 0, records: [rec('g0', { elo: { value: 850, low: 700, high: 1000 } }), rec('g11', { elo: { value: 900, low: 800, high: 1000 } }), rec('g22', { abandoned: true }), rec('g333', { external: { site: 'lichess' } })] }, other.token);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal((await call(e, 'GET', '/api/admin', null, other.token)).status, 403);
      assert.equal((await call(e, 'GET', '/api/admin')).status, 401);
      var a = await call(e, 'GET', '/api/admin', null, owner.token);
      assert.equal(a.status, 200, JSON.stringify(a.body));
      assert.equal(a.body.totals.players, 2);
      var bea = a.body.players.filter(function (p) { return p.username === 'Bea'; })[0];
      assert.equal(bea.played, 2); assert.equal(bea.imported, 1); assert.equal(bea.abandoned, 1);
      assert.equal(JSON.stringify(bea.elo), JSON.stringify({ value: 900, low: 800, high: 1000 }), 'the latest stamped level');
      assert.ok(a.body.players.some(function (p) { return p.you && p.username === 'Owner'; }));
      var pl = await call(e, 'GET', '/api/admin/player?u=bea', null, owner.token);
      assert.equal(pl.status, 200); assert.equal(pl.body.records.length, 4); assert.equal(pl.body.identity.id, 'pA');
      assert.equal((await call(e, 'GET', '/api/admin/player?u=bea', null, other.token)).status, 403);
      assert.equal((await call(e, 'GET', '/api/admin/player?u=nobody', null, owner.token)).status, 404);
      // No ADMINS set: nobody is admin.
      delete e.ADMINS;
      assert.equal((await call(e, 'GET', '/api/admin', null, owner.token)).status, 403);
    }
  };
})();