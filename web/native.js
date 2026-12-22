/*
 * Guava Chess — the bridge to the iPhone and iPad app (DECISIONS D77).
 *
 * Inside the app the page is served from guava://app, where a web view has
 * no passkeys, clipboard or share sheet. The app offers those as message
 * handlers that answer with a promise (apps/ios/GuavaChess/Bridge.swift);
 * this file turns them back into what the browser would have given, so
 * sync.js and game.js work the same in both. In a browser every `has()` is
 * false and nothing here is used. No DOM.
 */
(function (root) {
  'use strict';

  function handlers() { return root.webkit && root.webkit.messageHandlers || {}; }
  function has(name) { return !!handlers()[name]; }
  function named(name, message) { var e = new Error(message || name); e.name = name; return e; }
  // Every handler replies { ok: ... } or { error: name, message }.
  function call(name, body) {
    if (!has(name)) return Promise.reject(named('NotSupportedError'));
    return Promise.resolve(handlers()[name].postMessage(body)).then(function (r) {
      if (!r || r.error) throw named(r && r.error || 'UnknownError', r && r.message);
      return r.ok;
    });
  }

  // ---------- bytes ----------

  function b64url(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64url(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // The part of CBOR (RFC 8949) a passkey uses: integers, byte and text
  // strings, arrays and maps of definite length. → { value, end }
  function cbor(b, at) {
    if (at >= b.length) throw new Error('cbor: short');
    var major = b[at] >> 5, n = b[at] & 31, i = at + 1, k, r, out;
    if (n >= 24) {
      var bytes = n === 24 ? 1 : n === 25 ? 2 : n === 26 ? 4 : 0;
      if (!bytes || i + bytes > b.length) throw new Error('cbor: length');
      for (n = 0, k = 0; k < bytes; k++) n = n * 256 + b[i + k];
      i += bytes;
    }
    if (major === 0) return { value: n, end: i };
    if (major === 1) return { value: -1 - n, end: i };
    if (major === 2 || major === 3) {
      if (i + n > b.length) throw new Error('cbor: short');
      out = b.slice(i, i + n);
      return { value: major === 2 ? out : String.fromCharCode.apply(null, out), end: i + n };
    }
    if (major === 4) {
      for (out = [], k = 0; k < n; k++) { r = cbor(b, i); out.push(r.value); i = r.end; }
      return { value: out, end: i };
    }
    if (major === 5) {
      for (out = {}, k = 0; k < n; k++) { r = cbor(b, i); var v = cbor(b, r.end); out[r.value] = v.value; i = v.end; }
      return { value: out, end: i };
    }
    throw new Error('cbor: type ' + major);
  }

  // SubjectPublicKeyInfo header for an uncompressed P-256 point (RFC 5480).
  var P256 = [0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04];

  // Browsers hand over the authenticator data and the public key ready to
  // use; iOS gives only the attestation object they sit in. Apple's
  // passkeys are always ES256 on P-256.
  function parseAttestation(buf) {
    var auth = cbor(new Uint8Array(buf), 0).value.authData;
    if (!auth || auth.length < 55 || !(auth[32] & 0x40)) throw new Error('no credential in attestation');
    // rpIdHash 32 | flags 1 | count 4 | aaguid 16 | id length 2 | id | COSE key
    var key = cbor(auth, 55 + auth[53] * 256 + auth[54]).value;
    if (key[1] !== 2 || key[3] !== -7 || key[-1] !== 1 || !key[-2] || !key[-3] || key[-2].length !== 32 || key[-3].length !== 32) throw new Error('unsupported passkey type');
    var spki = new Uint8Array(P256.length + 64);
    spki.set(P256, 0); spki.set(key[-2], P256.length); spki.set(key[-3], P256.length + 32);
    return { authenticatorData: auth, publicKey: spki, algorithm: -7 };
  }

  // ---------- passkeys: the shape of navigator.credentials ----------

  var credentials = {
    create: function (o) {
      var pk = o.publicKey;
      return call('passkey', {
        op: 'create', rpId: pk.rp.id, challenge: b64url(pk.challenge), name: pk.user.name, userId: b64url(pk.user.id),
        exclude: (pk.excludeCredentials || []).map(function (c) { return b64url(c.id); })
      }).then(function (r) {
        var a = parseAttestation(unb64url(r.attestationObject));
        return { rawId: unb64url(r.id), response: {
          clientDataJSON: unb64url(r.clientDataJSON),
          getAuthenticatorData: function () { return a.authenticatorData; },
          getPublicKey: function () { return a.publicKey; },
          getPublicKeyAlgorithm: function () { return a.algorithm; }
        } };
      });
    },
    get: function (o) {
      var pk = o.publicKey;
      return call('passkey', { op: 'get', rpId: pk.rpId, challenge: b64url(pk.challenge) }).then(function (r) {
        return { rawId: unb64url(r.id), response: { clientDataJSON: unb64url(r.clientDataJSON), authenticatorData: unb64url(r.authenticatorData), signature: unb64url(r.signature) } };
      });
    }
  };

  // ---------- clipboard and share sheet ----------

  function copy(text) {
    if (has('copy')) return call('copy', String(text));
    try { return root.navigator.clipboard.writeText(text); } catch (e) { return Promise.reject(e); }
  }
  // o: { text, url, files: [File] }
  function share(o) {
    return Promise.all((o.files || []).map(function (f) {
      return new Promise(function (ok, no) {
        var r = new root.FileReader();
        r.onload = function () { ok({ name: f.name, data: String(r.result).replace(/^[^,]*,/, '') }); };
        r.onerror = function () { no(r.error); };
        r.readAsDataURL(f);
      });
    })).then(function (files) { return call('share', { text: o.text || '', url: o.url || '', files: files }); });
  }

  var api = { has: has, credentials: credentials, copy: copy, share: share, parseAttestation: parseAttestation, cbor: cbor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuavaNative = api;
})(typeof self !== 'undefined' ? self : globalThis);
