// Merge sharded puzzles.js outputs into one file for report.js.
//   node tools/bench/merge-puzzles.js out.json shard0.json shard1.json ...
'use strict';
var fs = require('fs');
var files = process.argv.slice(3), all = null;
files.forEach(function (f) {
  var d = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!all) all = { map: d.map, budget: d.budget, puzzles: [] };
  all.puzzles = all.puzzles.concat(d.puzzles);
});
fs.writeFileSync(process.argv[2], JSON.stringify(all));
console.log('merged', all.puzzles.length);
