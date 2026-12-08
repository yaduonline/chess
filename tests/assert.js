// Tiny assertions shared by the test files, in Node and the browser.
(function (root) {
  'use strict';
  function fail(msg) { throw new Error(msg); }
  var assert = {
    ok: function (v, msg) { if (!v) fail(msg || 'expected truthy, got ' + v); },
    equal: function (a, b, msg) { if (a !== b) fail((msg ? msg + ': ' : '') + 'expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); },
    throws: function (fn, msg) { try { fn(); } catch (e) { return; } fail(msg || 'expected an error'); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = assert;
  else root.assert = assert;
})(typeof window !== 'undefined' ? window : this);
