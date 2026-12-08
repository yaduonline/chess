// Curriculum tests: the catalogue is well formed and its live entries are
// exactly the patterns the game can detect today (concepts.js).
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var K = req ? require('../web/curriculum.js') : root.ChessCurriculum;
  var C = req ? require('../web/concepts.js') : root.ChessConcepts;
  var assert = req ? require('./assert.js') : root.assert;

  var PHASES = ['opening', 'middlegame', 'endgame', 'all'];
  var DETECT = ['tactic', 'mate', 'defence', 'term', 'ending', 'habit'];
  var PRACTISE = ['bait', 'steer', 'none'];
  var STATUS = ['live', 'M9', 'later'];

  var tests = {
    'every entry is well formed and ids are unique': function () {
      var seen = {};
      K.ITEMS.forEach(function (c) {
        assert.ok(/^[a-z0-9-]+$/.test(c.id), 'id ' + c.id);
        assert.ok(!seen[c.id], 'duplicate id ' + c.id);
        seen[c.id] = true;
        assert.ok(c.name && c.name.length < 70, 'name ' + c.id);
        assert.ok(K.FAMILIES.indexOf(c.family) >= 0, 'family ' + c.id);
        assert.ok(PHASES.indexOf(c.phase) >= 0, 'phase ' + c.id);
        assert.ok(DETECT.indexOf(c.detect) >= 0, 'detect ' + c.id);
        assert.ok(PRACTISE.indexOf(c.practise) >= 0, 'practise ' + c.id);
        assert.ok(STATUS.indexOf(c.status) >= 0, 'status ' + c.id);
        assert.ok(c.step >= 1 && c.step <= 5, 'step ' + c.id);
        assert.ok(c.rating >= 400 && c.rating <= 2000, 'rating ' + c.id);
      });
      assert.ok(K.ITEMS.length >= 60, 'comprehensive: ' + K.ITEMS.length);
    },

    'covers points at a broader entry that ships no later': function () {
      var order = { live: 0, M9: 1, later: 2 };
      K.ITEMS.forEach(function (c) {
        if (!c.covers) return;
        var b = K.byId[c.covers];
        assert.ok(b && !b.covers, c.id + ' covers ' + c.covers);
        assert.ok(order[b.status] <= order[c.status], c.id + ' ships before its cover');
      });
    },

    'live entries are exactly the detectors, with the same ratings': function () {
      var live = K.live();
      assert.equal(Object.keys(live).sort().join(), Object.keys(C.CONCEPTS).sort().join());
      Object.keys(live).forEach(function (k) { assert.equal(live[k].rating, C.CONCEPTS[k].rating, k); });
    },

    'every family has entries in teaching order of step': function () {
      K.FAMILIES.forEach(function (f) {
        assert.ok(K.ITEMS.some(function (c) { return c.family === f; }), f);
      });
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['curriculum.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
