// Piece artwork: all twelve SVGs exist, are self-contained, and ship with
// their licence. Node only (the browser runner has no file access; the game
// page itself shows a missing piece at once).
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var tests = {};
  if (req) {
    var fs = require('fs'), path = require('path');
    var assert = require('./assert.js');
    var dir = path.join(__dirname, '..', 'web', 'pieces');
    tests['all twelve pieces exist as self-contained SVG'] = function () {
      'wb'.split('').forEach(function (c) {
        'PNBRQK'.split('').forEach(function (t) {
          var f = path.join(dir, c + t + '.svg');
          assert.ok(fs.existsSync(f), 'missing ' + c + t + '.svg');
          var s = fs.readFileSync(f, 'utf8');
          assert.ok(/^<svg[^>]*viewBox=/.test(s), c + t + ' has a viewBox');
          assert.ok(!/<script|on\w+=|href="(?!#)|url\((?!#)/i.test(s), c + t + ' loads nothing external and runs nothing');
        });
      });
    };
    tests['piece licence ships alongside the artwork'] = function () {
      var lic = fs.readFileSync(path.join(dir, 'LICENSE'), 'utf8');
      assert.ok(/MIT License/.test(lic) && /Maurizio Monge/.test(lic), 'MIT notice for the Celtic set');
    };
    tests['game draws pieces from the SVG files, not glyphs'] = function () {
      var g = fs.readFileSync(path.join(__dirname, '..', 'web', 'game.js'), 'utf8');
      assert.ok(/'pieces\/'/.test(g), 'game.js loads pieces/');
      assert.ok(!/[♔-♟]/.test(g), 'no Unicode chess glyphs left in game.js');
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['pieces.test.js'] = tests;
})(this);
