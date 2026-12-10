// Write web/nnue-weights.js from a trained net (train.py's .bin and .json).
//
//   node tools/nnue/to-js.js /tmp/nnue/net128 web/nnue-weights.js
'use strict';
var fs = require('fs');
var base = process.argv[2], out = process.argv[3];
var meta = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
var b64 = fs.readFileSync(base + '.bin').toString('base64');
var lines = [];
for (var i = 0; i < b64.length; i += 120) lines.push("    '" + b64.slice(i, i + 120) + "'");
var src = [
  '/*',
  ' * Guava Chess — weights of the trained evaluation (nnue.js, DECISIONS D49).',
  ' * Made by tools/nnue/ from positions in the Lichess evaluation database',
  ' * (CC0). Hidden size ' + meta.H + ', first layer int16 at scale ' + meta.QA + ', ' + meta.bytes + ' bytes.',
  ' * Generated file: do not edit; rebuild with tools/nnue/to-js.js.',
  ' */',
  '(function (root) {',
  '  var W = { H: ' + meta.H + ', QA: ' + meta.QA + ', data:',
  lines.join(' +\n') + ' };',
  "  if (typeof module !== 'undefined' && module.exports) module.exports = W;",
  '  else root.GuavaNNUEWeights = W;',
  "})(typeof self !== 'undefined' ? self : this);",
  ''
].join('\n');
fs.writeFileSync(out, src);
console.log('wrote', out, src.length, 'bytes');
