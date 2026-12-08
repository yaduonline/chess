// Runs every tests/*.test.js in Node. No framework: each test file exports
// { name: fn } pairs; a test passes if it returns without throwing.
// tests/index.html runs the same files in a browser.
'use strict';
var fs = require('fs');
var path = require('path');

var only = process.argv[2] || '';
var files = fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f); }).sort();
var passed = 0, failed = 0, t0 = Date.now();
files.forEach(function (f) {
  var suite = require(path.join(__dirname, f));
  Object.keys(suite).forEach(function (name) {
    if (only && (f + ' ' + name).indexOf(only) < 0) return;
    var start = Date.now();
    try {
      suite[name]();
      passed++;
      console.log('  ok   ' + f + ' > ' + name + ' (' + (Date.now() - start) + ' ms)');
    } catch (e) {
      failed++;
      console.log('  FAIL ' + f + ' > ' + name + '\n       ' + (e && e.stack || e));
    }
  });
});
console.log('\n' + passed + ' passed, ' + failed + ' failed in ' + (Date.now() - t0) + ' ms');
process.exit(failed ? 1 : 0);
