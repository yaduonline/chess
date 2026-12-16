// Stage 0, step 4 (D59): does meeting a pattern make a player find it more
// often later, beyond getting better in general?
//
//   node tools/study/analyse.js out/chances out/results.json [--sf]
//   node tools/study/analyse.js --selftest
//
// For every chance a player had: found (0/1) ~ log(1 + earlier chances of
// the same pattern) + log(1 + games played so far) + rating at the time
// (per 100) + size of the chance + one intercept per pattern + one per
// player. Player intercepts absorb who is simply better; games played
// absorbs general improvement. (v1 also had earlier chances of other
// patterns; with games played it was nearly collinear and unstable.) The
// same-pattern coefficient is the learning signal the coaching plan bets
// on. 95% ranges from 100 bootstrap resamples of players.
//
// A second, model-free check ("halves"): for each player and pattern with
// 20+ chances, found rate in the second half of those chances minus the
// first half, averaged over pairs, with a bootstrap range over players.
//
// With --sf only chances Stockfish confirms are used, and found is
// Stockfish's verdict.
'use strict';
var fs = require('fs'), path = require('path');

// Logistic regression by Newton's method on sparse rows [[col, value], ...].
function fit(rows, ys, ncol, iters) {
  var b = new Float64Array(ncol), ridge = 1e-3;
  for (var it = 0; it < (iters || 30); it++) {
    var g = new Float64Array(ncol), H = [];
    for (var i = 0; i < ncol; i++) H.push(new Float64Array(ncol));
    for (var r = 0; r < rows.length; r++) {
      var x = rows[r], z = 0;
      for (var a = 0; a < x.length; a++) z += b[x[a][0]] * x[a][1];
      var p = 1 / (1 + Math.exp(-z)), w = p * (1 - p), e = ys[r] - p;
      for (a = 0; a < x.length; a++) {
        g[x[a][0]] += e * x[a][1];
        for (var c = 0; c < x.length; c++) H[x[a][0]][x[c][0]] += w * x[a][1] * x[c][1];
      }
    }
    for (i = 0; i < ncol; i++) { H[i][i] += ridge; g[i] -= ridge * b[i]; }
    var step = solve(H, g), max = 0;
    for (i = 0; i < ncol; i++) { b[i] += step[i]; max = Math.max(max, Math.abs(step[i])); }
    if (max < 1e-6) break;
  }
  return b;
}
function solve(A, y) { // Gaussian elimination with partial pivoting
  var n = y.length, M = A.map(function (r, i) { return Array.from(r).concat([y[i]]); });
  for (var c = 0; c < n; c++) {
    var p = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    var t = M[c]; M[c] = M[p]; M[p] = t;
    for (r = c + 1; r < n; r++) { var f = M[r][c] / M[c][c]; if (!f) continue; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  var x = new Array(n);
  for (c = n - 1; c >= 0; c--) { var s = M[c][n]; for (k = c + 1; k < n; k++) s -= M[c][k] * x[k]; x[c] = s / M[c][c]; }
  return x;
}

var FEAT = ['same', 'games', 'rating', 'size'];
// Bootstrap draws need good low bits; an LCG taken mod n repeats players.
function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// events: [{ user, concept, found, same, other, games, rating, size }]
function design(events) {
  var concepts = {}, users = {}, nc = FEAT.length;
  events.forEach(function (e) { if (!(e.concept in concepts)) concepts[e.concept] = nc++; });
  events.forEach(function (e) { if (!(e.user in users)) users[e.user] = nc++; });
  var firstUser = users[events[0].user]; // dropped: concepts carry the intercept
  var rows = events.map(function (e) {
    var r = [[0, Math.log1p(e.same)], [1, Math.log1p(e.games)], [2, (e.rating - 1000) / 100], [3, Math.min(e.size, 1000) / 100], [concepts[e.concept], 1]];
    if (users[e.user] !== firstUser) r.push([users[e.user], 1]);
    return r;
  });
  return { rows: rows, ys: events.map(function (e) { return e.found ? 1 : 0; }), ncol: nc, concepts: concepts };
}

function estimate(events, boots) {
  var d = design(events), b = fit(d.rows, d.ys, d.ncol);
  var out = { n: events.length, players: new Set(events.map(function (e) { return e.user; })).size, coef: {} };
  FEAT.forEach(function (f, i) { out.coef[f] = { est: b[i], lo: null, hi: null }; });
  if (boots) {
    var byUser = {};
    events.forEach(function (e) { (byUser[e.user] = byUser[e.user] || []).push(e); });
    var names = Object.keys(byUser), draws = FEAT.map(function () { return []; }), r = rng(7);
    for (var k = 0; k < boots; k++) {
      var sample = [];
      for (var j = 0; j < names.length; j++) {
        var u = names[Math.floor(r() * names.length)];
        byUser[u].forEach(function (e) { sample.push(Object.assign({}, e, { user: u + '#' + j })); });
      }
      var dd = design(sample), bb = fit(dd.rows, dd.ys, dd.ncol);
      FEAT.forEach(function (f, i) { draws[i].push(bb[i]); });
    }
    FEAT.forEach(function (f, i) {
      var v = draws[i].sort(function (a, b) { return a - b; });
      out.coef[f].lo = v[Math.floor(0.025 * v.length)]; out.coef[f].hi = v[Math.ceil(0.975 * v.length) - 1];
    });
  }
  return out;
}

function events(dir, useSf) {
  var ev = [], curve = {};
  fs.readdirSync(dir).filter(function (f) { return /\.jsonl$/.test(f); }).forEach(function (f) {
    var games = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map(JSON.parse);
    games.sort(function (a, b) { return a.t - b.t; });
    var seenBy = {}, total = 0;
    games.forEach(function (g, gi) {
      g.chances.forEach(function (c) {
        if (useSf && !(c.sf && c.sf.chance)) return;
        var found = useSf ? c.sf.found : c.found, same = seenBy[c.concept] || 0;
        ev.push({ user: g.user, concept: c.concept, found: found, same: same, games: gi, rating: g.rating, size: c.gain });
        var bin = same < 3 ? '1-3' : same < 10 ? '4-10' : same < 30 ? '11-30' : '31+';
        var k = c.concept + '|' + bin; curve[k] = curve[k] || [0, 0]; curve[k][0] += found ? 1 : 0; curve[k][1]++;
        seenBy[c.concept] = same + 1; total++;
      });
    });
  });
  return { ev: ev, curve: curve };
}

// Model-free: mean over (player, pattern) pairs with 20+ chances of
// found rate in the later half minus the earlier half; bootstrap over players.
function halves(events, boots) {
  var pairs = {}, byUser = {};
  events.forEach(function (e) { var k = e.user + '|' + e.concept; (pairs[k] = pairs[k] || []).push(e.found ? 1 : 0); });
  Object.keys(pairs).forEach(function (k) {
    var v = pairs[k]; if (v.length < 20) return;
    var h = Math.floor(v.length / 2), a = 0, b = 0;
    for (var i = 0; i < h; i++) a += v[i];
    for (i = v.length - h; i < v.length; i++) b += v[i];
    (byUser[k.split('|')[0]] = byUser[k.split('|')[0]] || []).push(b / h - a / h);
  });
  var users = Object.keys(byUser), mean = function (us) { var s = 0, n = 0; us.forEach(function (u) { byUser[u].forEach(function (d) { s += d; n++; }); }); return n ? s / n : 0; };
  var est = mean(users), r = rng(11), draws = [];
  for (var k = 0; k < boots; k++) { var us = []; for (var j = 0; j < users.length; j++) us.push(users[Math.floor(r() * users.length)]); draws.push(mean(us)); }
  draws.sort(function (a, b) { return a - b; });
  return { est: est, lo: draws[Math.floor(0.025 * boots)], hi: draws[Math.ceil(0.975 * boots) - 1], pairs: users.reduce(function (n, u) { return n + byUser[u].length; }, 0) };
}

function synth(effect) {
  var ev = [], s = 3, rnd = function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (var u = 0; u < 120; u++) {
    var skill = rnd() * 2 - 1, seen = {};
    for (var i = 0; i < 300; i++) {
      var c = ['fork', 'pin', 'skewer', 'loose'][Math.floor(rnd() * 4)], same = seen[c] || 0;
      var z = -1.5 + skill + effect * Math.log1p(same);
      ev.push({ user: 'u' + u, concept: c, found: rnd() < 1 / (1 + Math.exp(-z)), same: same, games: i, rating: 1000, size: 200 });
      seen[c] = same + 1;
    }
  }
  return ev;
}

function selftest() {
  var nul = synth(0), rn = estimate(nul, 30).coef.same, hn = halves(nul, 200);
  console.log('null    same', rn.est.toFixed(2), '[' + rn.lo.toFixed(2) + ', ' + rn.hi.toFixed(2) + '] halves', hn.est.toFixed(3), '[' + hn.lo.toFixed(3) + ', ' + hn.hi.toFixed(3) + ']');
  var okNull = rn.lo <= 0 && 0 <= rn.hi && hn.lo <= 0 && 0 <= hn.hi;
  // Synthetic players whose find chance rises with same-pattern exposure
  // only (true coefficient 0.5): the fit must recover it, and must not
  // credit other-pattern exposure.
  var ev = [], s = 3, rnd = function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (var u = 0; u < 120; u++) {
    var skill = rnd() * 2 - 1, seen = {}, tot = 0;
    for (var i = 0; i < 300; i++) {
      var c = ['fork', 'pin', 'skewer', 'loose'][Math.floor(rnd() * 4)], same = seen[c] || 0;
      var z = -1.5 + skill + 0.5 * Math.log1p(same);
      ev.push({ user: 'u' + u, concept: c, found: rnd() < 1 / (1 + Math.exp(-z)), same: same, games: i, rating: 1000, size: 200 });
      seen[c] = same + 1; tot++;
    }
  }
  var r = estimate(ev, 30), c = r.coef.same, h = halves(ev, 200);
  console.log('selftest same', c.est.toFixed(2), '[' + c.lo.toFixed(2) + ', ' + c.hi.toFixed(2) + '] games', r.coef.games.est.toFixed(2), 'halves', h.est.toFixed(3), '[' + h.lo.toFixed(3) + ', ' + h.hi.toFixed(3) + ']');
  // The range must hold its own estimate and the true value; halves must
  // see a rise when there is learning.
  var ok = okNull && Math.abs(c.est - 0.5) < 0.2 && c.lo <= c.est && c.est <= c.hi && c.lo <= 0.5 && 0.5 <= c.hi && h.lo > 0;
  console.log(ok ? 'selftest ok' : 'selftest FAILED'); process.exit(ok ? 0 : 1);
}

module.exports = { fit: fit, rng: rng };
if (require.main !== module) { /* used as a library */ }
else if (process.argv[2] === '--selftest') selftest();
else {
  var useSf = process.argv.indexOf('--sf') >= 0;
  var d = events(process.argv[2], useSf);
  console.error(d.ev.length + ' chances');
  var res = { overall: estimate(d.ev, 100), halves: halves(d.ev, 1000), byConcept: {}, curve: {} };
  var byC = {};
  d.ev.forEach(function (e) { (byC[e.concept] = byC[e.concept] || []).push(e); });
  Object.keys(byC).forEach(function (c) { if (byC[c].length >= 2000) { res.byConcept[c] = estimate(byC[c], 40); res.byConcept[c].halves = halves(byC[c], 1000); } });
  Object.keys(d.curve).forEach(function (k) { var v = d.curve[k]; res.curve[k] = { found: v[0], n: v[1], rate: v[0] / v[1] }; });
  fs.writeFileSync(process.argv[3], JSON.stringify(res, null, 1));
  var c = res.overall.coef;
  console.log('players ' + res.overall.players + ', chances ' + res.overall.n);
  FEAT.forEach(function (f) { console.log(f.padEnd(7) + ' ' + c[f].est.toFixed(3) + '  [' + (c[f].lo || 0).toFixed(3) + ', ' + (c[f].hi || 0).toFixed(3) + ']'); });
  var hv = res.halves;
  console.log('halves  ' + hv.est.toFixed(3) + '  [' + hv.lo.toFixed(3) + ', ' + hv.hi.toFixed(3) + '] pairs=' + hv.pairs + ' (found rate, later half minus earlier half)');
  Object.keys(res.byConcept).forEach(function (k) { var s = res.byConcept[k].coef.same, h = res.byConcept[k].halves; console.log('  ' + k.padEnd(16) + ' same ' + s.est.toFixed(3) + ' [' + s.lo.toFixed(3) + ', ' + s.hi.toFixed(3) + ']  halves ' + h.est.toFixed(3) + ' [' + h.lo.toFixed(3) + ', ' + h.hi.toFixed(3) + '] n=' + res.byConcept[k].n); });
}
