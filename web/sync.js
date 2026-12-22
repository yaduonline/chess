/*
 * Guava Chess — accounts and sync, the device side (DECISIONS D27-D29).
 *
 * One profile on a device can be linked to an account. Its game records
 * (records.js) go up, everyone else's come down, and the profile is
 * rebuilt from the union, so every device computes the same player. The
 * game in progress follows the player too: the newest one with a move in
 * it wins. Other profiles on the device stay on the device.
 *
 * The pure functions (link, merge, outgoing) work on the game's store
 * object and run in Node for tests. `Client` talks to /api with fetch and
 * passkeys (navigator.credentials); game.js owns the buttons. No DOM.
 */
(function (root) {
  'use strict';
  var R = typeof require !== 'undefined' ? require('./records.js') : root.ChessRecords;

  // ---------- pure: the store ----------

  function hasMoves(g) { return !!(g && g.plies && g.plies.some(function (x) { return x.by === 'p'; })); }

  // Link the store to an account after sign-in. The account's profile
  // becomes the current one. Games this device played as `fromProfile`
  // before signing in join the account (their records are re-tagged).
  function link(store, account, token, fromProfile) {
    var ident = account.identity, pid = ident.id;
    // A profile that already belonged to another account (signed out after
    // a 401, say) never moves into this one (D42).
    store.owners = store.owners || {};
    var owner = fromProfile && store.owners[fromProfile];
    if (fromProfile && fromProfile !== pid && store.profiles[fromProfile] && !isLinked(store, fromProfile) && (!owner || owner === account.id)) {
      store.records.forEach(function (r) { if (r.profile === fromProfile) r.profile = pid; });
      delete store.profiles[fromProfile];
      store.order = store.order.filter(function (id) { return id !== fromProfile; });
      if (store.current === fromProfile && store.game && !hasMoves(store.game)) store.game = null;
    }
    if (store.order.indexOf(pid) < 0) store.order.push(pid);
    store.profiles[pid] = R.rebuild(ident, store.records);
    store.current = pid;
    store.account = { id: account.id, name: account.name, username: account.username || null, profile: pid, token: token, cursor: 0, sent: {}, at: 0, recovery: !!account.recovery };
    store.owners[pid] = account.id;
    return store;
  }

  function isLinked(store, pid) { return !!(store.account && store.account.profile === pid); }

  // What to send: records of the linked profile not yet acknowledged, and
  // the game in progress if it has a move and changed since the last push.
  // `noLogs`: leave out each game's technical log (the app, until the player
  // agrees to send logs, D77).
  function outgoing(store, noLogs) {
    var a = store.account;
    // Up to 200 records and about 1.5 MB a round (the server takes 2 MB).
    var recs = [], size = 0;
    store.records.some(function (r) {
      if (r.profile !== a.profile || a.sent[r.id]) return false;
      if (noLogs) r = without(r, 'diag');
      var n = JSON.stringify(r).length;
      if (recs.length && (recs.length >= 200 || size + n > 1500000)) return true;
      recs.push(r); size += n;
      return false;
    });
    var out = { cursor: a.cursor, records: recs };
    if (store.current === a.profile && hasMoves(store.game) && (store.gameAt || 0) > (a.gameSent || 0)) {
      out.game = { at: store.gameAt, body: { profile: a.profile, game: noLogs ? without(store.game, 'diag') : store.game } };
    }
    return out;
  }
  function without(o, key) {
    var c = {};
    Object.keys(o).forEach(function (k) { if (k !== key) c[k] = o[k]; });
    return c;
  }

  // Fold a /api/sync reply into the store. Returns what changed.
  function merge(store, sent, reply) {
    var a = store.account, changed = { records: 0, game: false };
    (sent.records || []).forEach(function (r) { a.sent[r.id] = 1; });
    if (sent.game) a.gameSent = sent.game.at;
    var have = {};
    store.records.forEach(function (r) { have[r.id] = 1; });
    (reply.records || []).forEach(function (r) {
      a.sent[r.id] = 1;
      if (!have[r.id] && r.profile === a.profile) { store.records.push(r); have[r.id] = 1; changed.records++; }
    });
    a.cursor = reply.cursor;
    if (reply.identity) a.name = reply.identity.name;
    if (changed.records || reply.identity) store.profiles[a.profile] = R.rebuild(reply.identity || R.identityOf(store.profiles[a.profile]), store.records);
    // The game in progress from another device: take it if it is newer
    // than ours, or ours has no move yet, and it is not over.
    var rg = reply.game;
    if (rg && rg.body && rg.body.game && rg.body.profile === a.profile && !rg.body.game.over && store.current === a.profile) {
      var ours = store.game;
      var same = ours && ours.id === rg.body.game.id && ours.moves.length >= rg.body.game.moves.length;
      if (!same && (rg.at > (store.gameAt || 0) || !hasMoves(ours))) {
        store.game = rg.body.game; store.gameAt = rg.at; a.gameSent = rg.at; changed.game = true;
      }
    }
    a.at = Date.now();
    return changed;
  }

  function unlink(store) { delete store.account; return store; }

  // ---------- base64url ----------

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

  // ---------- client ----------

  // Accounts work where passkeys for guavachess.com work: on the site
  // itself (and localhost while developing). Copies of the game elsewhere
  // play fine without them.
  // Inside the iOS app the shell does the passkeys (native.js, D77).
  function available(loc, nav, native) {
    if (native) return true;
    var host = loc && loc.hostname || '';
    var ok = /(^|\.)guavachess\.com$/.test(host) || host === 'localhost';
    return ok && !!(nav && nav.credentials && typeof root.PublicKeyCredential !== 'undefined');
  }

  // Where anonymous diagnostics go (D39): the site's own /api, or the
  // site's address from inside the app shell. Copies elsewhere send nothing.
  function diagBase(loc, inApp) {
    var host = loc && loc.hostname || '';
    if (/(^|\.)guavachess\.com$/.test(host) || host === 'localhost') return '/api';
    if (inApp) return 'https://guavachess.com/api';
    return null;
  }
  // A random install id: 16 bytes, base64url. Not tied to anything else.
  function newInstallId() {
    var u = new Uint8Array(16);
    (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(u) : u.forEach(function (_, i) { u[i] = Math.floor(Math.random() * 256); });
    return b64url(u);
  }

  // `creds` stands in for navigator.credentials (native.js in the iOS app).
  function Client(base, fetchFn, creds) {
    this.creds = creds || (typeof navigator !== 'undefined' ? navigator.credentials : null);
    this.base = base || '/api';
    this.fetch = fetchFn || (typeof fetch !== 'undefined' ? fetch.bind(root) : null);
  }
  Client.prototype.call = function (method, path, body, token, keepalive) {
    var h = { 'content-type': 'application/json' };
    if (token) h.authorization = 'Bearer ' + token;
    return this.fetch(this.base + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, keepalive: !!keepalive })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
          return j;
        });
      });
  };
  // Send one game's technical log (D39). Fire and forget.
  Client.prototype.diag = function (payload, keepalive) {
    return this.call('POST', '/diag', payload, null, keepalive);
  };
  // Create an account with a new passkey, carrying the current profile.
  Client.prototype.register = function (name, identity) {
    var self = this;
    return self.call('POST', '/register/options', { name: name }).then(function (o) {
      var pk = o.publicKey;
      pk.challenge = unb64url(pk.challenge);
      pk.user.id = unb64url(pk.user.id);
      return self.creds.create({ publicKey: pk }).then(function (c) {
        var r = c.response;
        return self.call('POST', '/register/verify', {
          challengeId: o.challengeId, name: name, identity: identity,
          credential: {
            id: b64url(c.rawId), clientDataJSON: b64url(r.clientDataJSON),
            authenticatorData: b64url(r.getAuthenticatorData()),
            publicKey: b64url(r.getPublicKey()), publicKeyAlgorithm: r.getPublicKeyAlgorithm()
          }
        });
      });
    });
  };
  // Sign in with any passkey for this site (the browser shows a picker).
  Client.prototype.login = function () {
    var self = this;
    return self.call('POST', '/login/options', {}).then(function (o) {
      var pk = o.publicKey;
      pk.challenge = unb64url(pk.challenge);
      return self.creds.get({ publicKey: pk }).then(function (c) {
        var r = c.response;
        return self.call('POST', '/login/verify', {
          challengeId: o.challengeId,
          credential: { id: b64url(c.rawId), clientDataJSON: b64url(r.clientDataJSON), authenticatorData: b64url(r.authenticatorData), signature: b64url(r.signature) }
        });
      });
    });
  };
  // One round: push what is new, pull what others pushed, until caught up.
  Client.prototype.sync = function (store, keepalive) {
    var self = this, total = { records: 0, game: false };
    function round(n) {
      var noLogs = !!(self.noLogs && self.noLogs()), sent = outgoing(store, noLogs);
      return self.call('POST', '/sync', sent, store.account.token, keepalive).then(function (reply) {
        var c = merge(store, sent, reply);
        total.records += c.records; total.game = total.game || c.game;
        var more = reply.more || outgoing(store).records.length > 0;
        return more && n < 20 ? round(n + 1) : total;
      });
    }
    return round(0);
  };
  // Another passkey for the signed-in account, made on this device (or on
  // a phone, through the browser's QR code). Resolves to the passkey count.
  Client.prototype.addPasskey = function (store) {
    var self = this, token = store.account.token;
    return self.call('POST', '/passkey/options', {}, token).then(function (o) {
      var pk = o.publicKey;
      pk.challenge = unb64url(pk.challenge);
      pk.user.id = unb64url(pk.user.id);
      pk.excludeCredentials = (pk.excludeCredentials || []).map(function (c) { return { type: c.type, id: unb64url(c.id) }; });
      return self.creds.create({ publicKey: pk }).then(function (c) {
        var r = c.response;
        return self.call('POST', '/passkey/verify', {
          challengeId: o.challengeId,
          credential: {
            id: b64url(c.rawId), clientDataJSON: b64url(r.clientDataJSON),
            authenticatorData: b64url(r.getAuthenticatorData()),
            publicKey: b64url(r.getPublicKey()), publicKeyAlgorithm: r.getPublicKeyAlgorithm()
          }
        }, token);
      });
    }).then(function (res) { store.account.passkeys = res.passkeys; return res.passkeys; });
  };
  // Recovery codes (D35): a new one for the signed-in account, or sign in
  // with one after losing every passkey (the reply carries a fresh code).
  Client.prototype.newRecoveryCode = function (store) {
    return this.call('POST', '/recovery', {}, store.account.token).then(function (r) { store.account.recovery = true; return r.code; });
  };
  Client.prototype.recover = function (code) { return this.call('POST', '/recover', { code: code }); };
  // Change the account's name; the profile follows on every device.
  Client.prototype.rename = function (store, name, rpId) {
    return this.call('POST', '/name', { name: name }, store.account.token).then(function (res) {
      var a = store.account;
      a.name = res.account.name;
      a.username = res.account.username || a.name;
      store.profiles[a.profile] = R.rebuild(res.account.identity, store.records);
      // Let the password manager show the new name on the passkey too
      // (WebAuthn Signal API, where the browser has it).
      try {
        if (root.PublicKeyCredential && root.PublicKeyCredential.signalCurrentUserDetails) {
          root.PublicKeyCredential.signalCurrentUserDetails({ rpId: rpId, userId: a.id, name: a.name, displayName: a.name }).catch(function () {});
        }
      } catch (e) { /* not supported */ }
      return res.account;
    });
  };
  // Is this username free? { username, available, reason } (D42).
  Client.prototype.checkUsername = function (u) { return this.call('GET', '/username?u=' + encodeURIComponent(u)); };
  // Usernames: 3-20 letters, digits or _, starting with a letter (the server decides).
  function usernameShape(u) {
    if (u.length < 3) return 'At least 3 characters.';
    if (u.length > 20) return 'At most 20 characters.';
    if (!/^[A-Za-z]/.test(u)) return 'Start with a letter.';
    if (!/^[A-Za-z0-9_]+$/.test(u)) return 'Letters, digits and _ only.';
    return null;
  }
  Client.prototype.logout = function (store) { return this.call('POST', '/logout', null, store.account.token).catch(function () {}); };
  Client.prototype.remove = function (store) { return this.call('DELETE', '/account', null, store.account.token); };

  var api = { usernameShape: usernameShape, link: link, unlink: unlink, merge: merge, outgoing: outgoing, hasMoves: hasMoves, available: available, diagBase: diagBase, newInstallId: newInstallId, Client: Client, b64url: b64url, unb64url: unb64url };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessSync = api;
})(typeof self !== 'undefined' ? self : this);
