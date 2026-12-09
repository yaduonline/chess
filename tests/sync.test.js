// Device-side sync (web/sync.js): linking a profile to an account, what is
// sent, and folding replies, including the game in progress. Two simulated
// devices talk to the real Worker with a fake D1 in api.test.js; these are
// the pure store rules, in Node and the browser.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var R = req ? require('../web/records.js') : root.ChessRecords;
  var S = req ? require('../web/sync.js') : root.ChessSync;
  var assert = req ? require('./assert.js') : root.assert;

  function store(name) {
    var p = L.newProfile(name || 'Ann');
    var s = { v: 1, profiles: {}, order: [p.id], current: p.id, game: null, records: [] };
    s.profiles[p.id] = p;
    return s;
  }
  function game(id, moves, over) {
    return { id: id, start: 'x', moves: moves, plies: moves.map(function (m, i) { return { by: i % 2 ? 'o' : 'p', loss: 10, best: false, of: 3 }; }), player: 1, strength: 800, over: over || null };
  }
  function play(s, id, ended) {
    var g = game(id, ['e2e4', 'e7e5'], { result: '1-0', reason: 'checkmate', score: 1 });
    var rec = R.fromGame(g, s.current, { id: 'r' + id, ended: ended });
    s.records.push(rec);
    s.profiles[s.current] = R.apply(s.profiles[s.current], rec);
  }
  function account(s) { var p = s.profiles[s.current]; return { id: 'acc', name: p.name, profile: p.id, identity: R.identityOf(p) }; }

  var tests = {
    'registering keeps the profile and sends its games once': function () {
      var s = store(); play(s, 1, 10); play(s, 2, 20);
      var pid = s.current;
      S.link(s, account(s), 'tok', null);
      assert.equal(s.current, pid);
      assert.equal(s.profiles[pid].games, 2);
      var out = S.outgoing(s);
      assert.equal(out.records.length, 2);
      S.merge(s, out, { cursor: 2, records: out.records, identity: account(s).identity, game: null });
      assert.equal(S.outgoing(s).records.length, 0, 'acknowledged');
      assert.equal(s.records.length, 2, 'no duplicates from the echo');
    },

    'signing in on a second device merges its games into the account': function () {
      var a = store('Ann'); play(a, 1, 10);
      var acc = account(a);
      var b = store('You'); play(b, 2, 20); play(b, 3, 30);
      var local = b.current;
      S.link(b, acc, 'tok', local);
      assert.equal(b.current, acc.profile);
      assert.ok(!b.profiles[local], 'local profile folded in');
      assert.equal(b.order.indexOf(local), -1);
      assert.equal(b.profiles[acc.profile].games, 2, 'its own games now count for the account');
      var out = S.outgoing(b);
      assert.equal(out.records.length, 2);
      assert.ok(out.records.every(function (r) { return r.profile === acc.profile; }));
      // The account's first game arrives from device A.
      S.merge(b, out, { cursor: 3, records: a.records.concat(out.records), identity: acc.identity, game: null });
      assert.equal(b.profiles[acc.profile].games, 3);
      assert.equal(b.profiles[acc.profile].name, 'Ann');
    },

    'other profiles on the device stay local': function () {
      var s = store('Ann'); play(s, 1, 10);
      var kid = L.newProfile('Kid'); s.profiles[kid.id] = kid; s.order.push(kid.id);
      var g = game(9, ['d2d4', 'd7d5'], { result: '0-1', reason: 'resign', score: 0 });
      s.records.push(R.fromGame(g, kid.id, { id: 'k', ended: 5 }));
      S.link(s, account(s), 'tok', null);
      assert.ok(S.outgoing(s).records.every(function (r) { return r.profile !== kid.id; }));
    },

    'the game in progress moves to the newest device': function () {
      var s = store(); S.link(s, account(s), 'tok', null);
      s.game = game(5, []); s.gameAt = 100;               // fresh, untouched
      assert.ok(!S.outgoing(s).game, 'an untouched game is not pushed');
      var remote = { at: 50, body: { profile: s.current, game: game(4, ['e2e4', 'e7e5', 'g1f3']) } };
      var c = S.merge(s, { records: [] }, { cursor: 0, records: [], identity: null, game: remote });
      assert.ok(c.game, 'taken: ours had no move');
      assert.equal(s.game.id, 4);
      s.game.moves.push('b8c6'); s.game.plies.push({ by: 'o' }); s.game.moves.push('f1b5'); s.game.plies.push({ by: 'p' }); s.gameAt = 200;
      var out = S.outgoing(s);
      assert.equal(out.game.at, 200);
      assert.ok(!S.merge(s, out, { cursor: 0, records: [], game: remote }).game, 'older remote ignored');
      var over = { at: 300, body: { profile: s.current, game: game(4, ['e2e4'], { result: '1-0' }) } };
      assert.ok(!S.merge(s, {}, { cursor: 0, records: [], game: over }).game, 'finished games are not resumed');
    },

    'base64url round trip': function () {
      if (typeof btoa === 'undefined') return;
      var b = new Uint8Array([0, 250, 251, 252, 253, 254, 255, 62, 63]);
      assert.equal(Array.from(S.unb64url(S.b64url(b))).join(), Array.from(b).join());
      assert.ok(!/[+/=]/.test(S.b64url(b)));
    },

    'accounts only offered where guavachess.com passkeys work': function () {
      assert.ok(!S.available({ hostname: 'strawberryguavalabs.com' }, { credentials: {} }));
      assert.ok(!S.available({ hostname: '' }, { credentials: {} }));
    },

    'anonymous logs go to our own server only (D39)': function () {
      assert.equal(S.diagBase({ hostname: 'guavachess.com' }, false), '/api');
      assert.equal(S.diagBase({ hostname: '' }, true), 'https://guavachess.com/api');
      assert.equal(S.diagBase({ hostname: 'strawberryguavalabs.com' }, false), null);
      assert.equal(S.diagBase({ hostname: '' }, false), null);
      var a = S.newInstallId(), b = S.newInstallId();
      assert.ok(/^[A-Za-z0-9_-]{22}$/.test(a) && a !== b);
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['sync.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
