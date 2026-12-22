// The iOS app bridge (web/native.js, D77): passkeys made by the app reach
// the server in the shape a browser gives, and nothing changes in a browser.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var N = req ? require('../web/native.js') : root.GuavaNative;
  var S = req ? require('../web/sync.js') : root.ChessSync;
  var assert = req ? require('./assert.js') : root.assert;
  var subtle = (req ? require('crypto').webcrypto : root.crypto).subtle;
  var glob = req ? globalThis : root;

  function bytes(s) { return Array.from(s).map(function (c) { return c.charCodeAt(0); }); }
  function head(major, n) { return n < 24 ? [major << 5 | n] : n < 256 ? [major << 5 | 24, n] : [major << 5 | 25, n >> 8, n & 255]; }
  function text(s) { return head(3, s.length).concat(bytes(s)); }
  function bin(b) { return head(2, b.length).concat(Array.from(b)); }

  // What ASAuthorizationPlatformPublicKeyCredentialRegistration returns:
  // { fmt: "none", attStmt: {}, authData } with a COSE ES256 key inside.
  function attestation(credId, x, y, rpHash, extra) {
    var auth = Array.from(rpHash || new Uint8Array(32)).concat([0x5d, 0, 0, 0, 0], new Array(16).fill(0), [credId.length >> 8, credId.length & 255], credId,
      head(5, 5), [1, 2, 3, 0x26, 0x20, 1, 0x21], bin(x), [0x22], bin(y), extra || []);
    return new Uint8Array(head(5, 3).concat(text('fmt'), text('none'), text('attStmt'), head(5, 0), text('authData'), bin(auth)));
  }

  var tests = {
    'a public key taken from an attestation verifies that passkey\'s signatures': function () {
      return subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']).then(function (pair) {
        return Promise.all([subtle.exportKey('jwk', pair.publicKey), subtle.exportKey('spki', pair.publicKey)]).then(function (k) {
          var a = N.parseAttestation(attestation([1, 2, 3, 4], S.unb64url(k[0].x), S.unb64url(k[0].y)));
          assert.equal(S.b64url(a.publicKey), S.b64url(k[1]), 'same SPKI as WebCrypto');
          assert.equal(a.algorithm, -7);
          assert.equal(a.authenticatorData[32], 0x5d);
        });
      });
    },
    'broken or unknown attestations are refused': function () {
      var x = new Uint8Array(32).fill(7), good = attestation([9], x, x);
      [good.slice(0, 60), new Uint8Array([0xff]), new Uint8Array(0), attestation([9], x.slice(0, 31), x)].forEach(function (b) {
        var threw = false;
        try { N.parseAttestation(b); } catch (e) { threw = true; }
        assert.ok(threw);
      });
    },
    'in a browser there is no bridge; in the app accounts are on': function () {
      assert.ok(!N.has('passkey') && !N.has('share'));
      assert.ok(!S.available({ hostname: 'app' }, {}, false));
      assert.ok(S.available({ hostname: 'app' }, {}, true));
    },
    'a cancelled passkey sheet looks like a cancelled browser one': function () {
      if (glob.webkit) return;   // Safari has a real one
      glob.webkit = { messageHandlers: { passkey: { postMessage: function (m) { return Promise.resolve(m.op === 'get' && m.rpId === 'guavachess.com' ? { error: 'NotAllowedError' } : { ok: {} }); } } } };
      return N.credentials.get({ publicKey: { rpId: 'guavachess.com', challenge: new Uint8Array([1]) } })
        .then(function () { assert.ok(false, 'should fail'); }, function (e) { assert.equal(e.name, 'NotAllowedError'); })
        .then(function () { delete glob.webkit; }, function (e) { delete glob.webkit; throw e; });
    },
    'without consent no technical log leaves with a synced game': function () {
      var s = { current: 'p', gameAt: 5, account: { profile: 'p', sent: {}, cursor: 0 }, records: [{ id: 'a', profile: 'p', diag: { ev: [1] } }], game: { id: 1, diag: { ev: [1] }, plies: [{ by: 'p' }] } };
      var out = S.outgoing(s, true);
      assert.ok(!out.records[0].diag && !out.game.body.game.diag && out.records[0].id === 'a');
      assert.ok(s.records[0].diag && s.game.diag, 'the device keeps its own copy');
      assert.ok(S.outgoing(s).records[0].diag);
    }
  };
  tests.attestation = attestation;   // for tools and other tests
  if (req) { Object.defineProperty(tests, 'attestation', { enumerable: false }); module.exports = tests; }
  else { delete tests.attestation; (root.TESTS = root.TESTS || {})['native.test.js'] = tests; }
})(typeof window !== 'undefined' ? window : this);
