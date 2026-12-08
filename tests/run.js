// Runs every tests/*.test.js in Node. No framework: each test file exports
// { name: fn } pairs; a test passes if it returns (or its promise resolves)
// without throwing. tests/index.html runs the same files in a browser
// (except api.test.js, which tests the Cloudflare Worker and needs Node).
'use strict';
var fs = require('fs');
var path = require('path');

var only = process.argv[2] || '';
var files = fs.readdirSync(__dirname).filter(function (f) { return /\.test\.js$/.test(f); }).sort();
var passed = 0, failed = 0, t0 = Date.now();

(async function () {
  for (var fi = 0; fi < files.length; fi++) {
    var f = files[fi];
    var suite = require(path.join(__dirname, f));
    var names = Object.keys(suite);
    for (var ni = 0; ni < names.length; ni++) {
      var name = names[ni];
      if (only && (f + ' ' + name).indexOf(only) < 0) continue;
      var start = Date.now();
      try {
        await suite[name]();
        passed++;
        console.log('  ok   ' + f + ' > ' + name + ' (' + (Date.now() - start) + ' ms)');
      } catch (e) {
        failed++;
        console.log('  FAIL ' + f + ' > ' + name + '\n       ' + (e && e.stack || e));
      }
    }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed in ' + (Date.now() - t0) + ' ms');
  process.exit(failed ? 1 : 0);
})();
