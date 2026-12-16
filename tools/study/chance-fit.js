// Stage 1, step 2: fit the chance model (web/chance.js) on rows from
// chance-data.js. Players are split 80/20 by name hash; the held-out 20%
// report log loss against two baselines (overall rate; pattern + rating
// only) and a calibration table. Writes the model as JSON.
//
//   node tools/study/chance-fit.js rows.jsonl model.json
'use strict';
var fs = require('fs'), path = require('path');
var A = require('./analyse.js');
var rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(JSON.parse).filter(function (r) { return !r.empty; });
var names = Object.keys(rows[0].x);
function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
var train = rows.filter(function (r) { return hash(r.user) % 5 !== 0; }), test = rows.filter(function (r) { return hash(r.user) % 5 === 0; });

function fitOn(cols) {
  // Column 0 = intercept; the concept columns then carry offsets from it,
  // with "hanging" (the commonest) left out as the reference.
  var idx = {}; cols.forEach(function (c, i) { idx[c] = i + 1; });
  var X = train.map(function (r) { var v = [[0, 1]]; cols.forEach(function (c) { if (r.x[c]) v.push([idx[c], r.x[c]]); }); return v; });
  var b = A.fit(X, train.map(function (r) { return r.y; }), cols.length + 1);
  var model = { intercept: b[0], coef: {} };
  cols.forEach(function (c) { model.coef[c] = +b[idx[c]].toFixed(4); });
  model.intercept = +model.intercept.toFixed(4);
  return model;
}
function p(model, x) { var z = model.intercept; Object.keys(model.coef).forEach(function (k) { z += model.coef[k] * (x[k] || 0); }); return 1 / (1 + Math.exp(-z)); }
function logloss(f) { var s = 0; test.forEach(function (r) { var q = Math.min(1 - 1e-6, Math.max(1e-6, f(r))); s -= r.y ? Math.log(q) : Math.log(1 - q); }); return s / test.length; }

var all = names.filter(function (n) { return n !== 'c_hanging'; });
var small = all.filter(function (n) { return /^c_/.test(n) || n === 'rating'; });
var full = fitOn(all), base = fitOn(small);
var rate = train.reduce(function (s, r) { return s + r.y; }, 0) / train.length;
console.log('rows train ' + train.length + ', test ' + test.length + ', found rate ' + rate.toFixed(3));
console.log('held-out log loss: overall rate ' + logloss(function () { return rate; }).toFixed(4) +
  ', pattern+rating ' + logloss(function (r) { return p(base, r.x); }).toFixed(4) + ', full ' + logloss(function (r) { return p(full, r.x); }).toFixed(4));
// Calibration: deciles of predicted probability on held-out players.
var pr = test.map(function (r) { return [p(full, r.x), r.y]; }).sort(function (a, b) { return a[0] - b[0]; });
console.log('calibration (held-out, deciles): predicted vs found');
for (var d = 0; d < 10; d++) {
  var sl = pr.slice(Math.floor(d * pr.length / 10), Math.floor((d + 1) * pr.length / 10));
  var mp = sl.reduce(function (s, v) { return s + v[0]; }, 0) / sl.length, my = sl.reduce(function (s, v) { return s + v[1]; }, 0) / sl.length;
  console.log('  ' + (d + 1) + ': ' + mp.toFixed(3) + ' vs ' + my.toFixed(3) + ' (n ' + sl.length + ')');
}
var within = pr.filter(function (v) { return v[0] >= 0.3 && v[0] <= 0.7; }).length;
console.log('share of chances predicted 30-70%: ' + (within / pr.length).toFixed(3));
console.log('coefficients: ' + JSON.stringify(full.coef));
fs.writeFileSync(process.argv[3], JSON.stringify({ trained: new Date().toISOString().slice(0, 10), rows: train.length, intercept: full.intercept, coef: full.coef }, null, 1));
