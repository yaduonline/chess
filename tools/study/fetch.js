// Stage 0, step 2 (D49): download each candidate's rated rapid games from
// the Lichess API, oldest first, starting at the seed month. Keeps players
// with at least --min games since then (default 200) and stops at --players
// (default 300). One request at a time; waits a minute on HTTP 429, as the
// Lichess API asks. Resumable: finished players are skipped.
//
//   node tools/study/fetch.js candidates.txt out/users --since=2025-06-01
'use strict';
var fs = require('fs'), path = require('path');
var args = process.argv.slice(2);
var opt = function (k, d) { var a = args.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0]; return a ? a.split('=')[1] : d; };
var list = args[0], dir = args[1];
var since = Date.parse(opt('since', '2025-06-01')), MIN = +opt('min', 200), MAX = +opt('max', 400), WANT = +opt('players', 300);
var HDR = { 'User-Agent': 'chess-learning-study/0.1' };
if (process.env.LICHESS_TOKEN) HDR.Authorization = 'Bearer ' + process.env.LICHESS_TOKEN;
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

async function get(url, init) {
  for (var tries = 0; tries < 6; tries++) {
    var r = await fetch(url, Object.assign({ headers: HDR }, init || {}));
    if (r.status === 429) { console.error('429, waiting 61 s'); await sleep(61000); continue; }
    if (r.status >= 500) { await sleep(5000 * (tries + 1)); continue; }
    return r;
  }
  throw new Error('gave up on ' + url);
}

// Deterministic shuffle so reruns pick the same players.
function shuffle(a) { var s = 12345; for (var i = a.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) % 2147483648; var j = s % (i + 1); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

(async function () {
  fs.mkdirSync(dir, { recursive: true });
  var users = shuffle(fs.readFileSync(list, 'utf8').split('\n').filter(Boolean));
  var have = fs.readdirSync(dir).filter(function (f) { return /\.ndjson$/.test(f); }).length;
  var skip = path.join(dir, '_skipped.txt'), skipped = {};
  if (fs.existsSync(skip)) fs.readFileSync(skip, 'utf8').split('\n').forEach(function (u) { skipped[u] = 1; });
  for (var b = 0; b < users.length && have < WANT; b += 100) {
    var batch = users.slice(b, b + 100).filter(function (u) { return !skipped[u] && !fs.existsSync(path.join(dir, u + '.ndjson')); });
    if (!batch.length) continue;
    // Cheap filter first: total rapid games and account status, 100 per request.
    var r = await get('https://lichess.org/api/users', { method: 'POST', body: batch.join(','), headers: Object.assign({ 'Content-Type': 'text/plain' }, HDR) });
    var info = await r.json();
    for (var i = 0; i < info.length && have < WANT; i++) {
      var u = info[i], rapid = (u.perfs && u.perfs.rapid) || {};
      if (u.disabled || u.tosViolation || (rapid.games || 0) < MIN) { fs.appendFileSync(skip, u.username + '\n'); continue; }
      var url = 'https://lichess.org/api/games/user/' + encodeURIComponent(u.username) +
        '?perfType=rapid&rated=true&since=' + since + '&max=' + MAX + '&sort=dateAsc&moves=true&tags=false&clocks=false&evals=false&opening=false';
      var g = await get(url, { headers: Object.assign({ Accept: 'application/x-ndjson' }, HDR) });
      var text = await g.text(), lines = text.split('\n').filter(Boolean);
      if (lines.length < MIN) { fs.appendFileSync(skip, u.username + '\n'); continue; }
      fs.writeFileSync(path.join(dir, u.username + '.ndjson'), text);
      have++;
      console.error(have + '/' + WANT + ' ' + u.username + ' ' + lines.length + ' games');
    }
  }
  console.error('done: ' + have + ' players');
})();
