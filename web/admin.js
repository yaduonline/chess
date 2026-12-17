/*
 * Guava Chess — the owner's admin page (admin.html, D55).
 *
 * Players, games per player and each player's level, from GET /api/admin,
 * and whether key moments help (D58), from each player's records.
 * Uses the session of the account signed in on this browser (the game's
 * localStorage); the Worker answers only for the owner's account (env
 * ADMINS). The second page besides game.js and viewer.js that touches the
 * DOM, and only its own.
 */
(function () {
  'use strict';
  var Rep = window.ChessReport, KY = window.ChessKeys, Co = window.ChessCoach;
  var $ = function (id) { return document.getElementById(id); };
  var token = null;
  try { var s = JSON.parse(localStorage.getItem('guavachess.v1')); token = s && s.account && s.account.token; } catch (e) { /* none */ }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function day(ms) { return ms ? new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '–'; }
  function ago(ms) {
    if (!ms) return '–';
    var m = (Date.now() - ms) / 60000;
    return m < 60 ? Math.max(1, Math.round(m)) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : day(ms);
  }
  function get(path) {
    return fetch('/api' + path, { headers: { authorization: 'Bearer ' + token } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || r.status); e.status = r.status; throw e; } return j; });
    });
  }

  if (!token) { $('aMsg').textContent = 'Sign in to your account on this browser first (on the game page), then come back.'; return; }

  get('/admin').then(function (d) {
    $('aMsg').textContent = 'As of ' + new Date().toLocaleString() + '.';
    $('aBody').hidden = false;
    [[d.totals.players, 'players'], [d.totals.played, 'games played here'], [d.totals.imported, 'games imported'],
     [d.week.installs, 'installs that played this week'], [d.week.games, 'games on any install this week']].forEach(function (x) {
      var c = el('div'); c.appendChild(el('b', null, String(x[0]))); c.appendChild(el('span', null, x[1])); $('aStats').appendChild(c);
    });
    // Key moments (D58): one line over every player's records, on demand
    // (one request a player).
    $('aKeysBtn').onclick = function () {
      var b = $('aKeysBtn'), who = d.players.filter(function (p) { return p.username && p.played > 0; }), tot = KY.stats([]), i = 0;
      b.disabled = true;
      (function next() {
        if (i >= who.length) { $('aKeys').textContent = 'All players (' + who.length + '): ' + KY.line(tot); return; }
        b.textContent = 'Counting ' + (i + 1) + ' of ' + who.length + '…';
        records(who[i++]).then(function (r) { KY.add(tot, KY.stats(r.records)); next(); }, next);
      })();
    };
    // Product numbers (D75): the coach's numbers over every player's records,
    // plus how levels moved for players with 15+ games here.
    $('aProdBtn').onclick = function () {
      var b = $('aProdBtn'), who = d.players.filter(function (p) { return p.username && p.played > 0; }), got = [], i = 0;
      b.disabled = true;
      (function next() {
        if (i < who.length) {
          b.textContent = 'Counting ' + (i + 1) + ' of ' + who.length + '…';
          records(who[i++]).then(function (r) { got.push(r); next(); }, next);
          return;
        }
        var box = $('aProd'); box.innerHTML = '';
        var ul = el('ul');
        Co.productLines(Co.product(got)).forEach(function (t) { ul.appendChild(el('li', null, t)); });
        var gains = [];
        got.forEach(function (r) {
          var h = Rep.history(r.identity, r.records.filter(function (x) { return !x.external; }));
          if (h.length >= 15) gains.push(h[h.length - 1].value - h[4].value);
        });
        gains.sort(function (a, b) { return a - b; });
        ul.appendChild(el('li', null, gains.length ? 'Level from game 5 to now, players with 15+ games (' + gains.length + '): median ' + (gains[Math.floor(gains.length / 2)] >= 0 ? '+' : '') + gains[Math.floor(gains.length / 2)] + '.' : 'Level change: no player has 15 games here yet.'));
        box.appendChild(ul);
      })();
    };
    d.players.forEach(function (p) {
      var tr = el('tr');
      tr.appendChild(el('td', null, (p.username || p.name) + (p.you ? ' (you)' : '')));
      tr.appendChild(el('td', null, day(p.created)));
      tr.appendChild(el('td', 'n', String(p.played)));
      tr.appendChild(el('td', 'n', String(p.imported)));
      tr.appendChild(el('td', 'n', String(p.abandoned)));
      tr.appendChild(el('td', null, ago(p.lastGame)));
      var td = el('td', 'n', level(p.elo));
      if (p.eloAt) td.title = 'After the game of ' + day(p.eloAt);
      tr.appendChild(td);
      // Games from before D55 carry no level: work it out from the records.
      if (!p.elo && p.username && p.played + p.imported > 0) {
        td.textContent = '…';
        records(p).then(function (d) { var h = Rep.history(d.identity, d.records); td.textContent = level(h[h.length - 1]); td.title = 'Worked out from the records'; },
          function () { td.textContent = '?'; });
      }
      var gt = el('td');
      if (p.username && p.played + p.imported > 0) {
        var b = el('button', null, 'Graph'); b.type = 'button';
        b.onclick = function () { graph(p, tr, b); };
        gt.appendChild(b);
      }
      tr.appendChild(gt);
      $('aRows').appendChild(tr);
    });
  }, function (e) {
    $('aMsg').textContent = e.status === 403 ? 'This page is only for the owner\'s account.' :
      e.status === 401 ? 'Your sign-in has expired. Open the game, sign in again, then come back.' : 'Could not load (' + e.message + '). Try again.';
  });

  function level(e) { return e && e.value != null ? e.value + ' (' + e.low + '–' + e.high + ')' : '–'; }
  var cache = {};
  function records(p) { return cache[p.username] || (cache[p.username] = get('/admin/player?u=' + encodeURIComponent(p.username))); }

  function graph(p, tr, b) {
    var next = tr.nextSibling;
    if (next && next.className === 'graphrow') { next.remove(); b.textContent = 'Graph'; return; }
    b.textContent = 'Loading…';
    records(p).then(function (d) {
      b.textContent = 'Hide';
      var pts = Rep.history(d.identity, d.records);
      var row = el('tr', 'graphrow'), td = el('td', 'graph');
      td.colSpan = 8;
      var svg = Rep.chart(pts);
      if (svg) {
        td.innerHTML = svg;
        var a = pts[0], z = pts[pts.length - 1];
        td.appendChild(el('p', 'elo-read', 'Level after each game: about ' + a.value + ' after game ' + a.n + ', about ' + z.value + ' after game ' + z.n + ' (' + d.records.length + ' records).'));
      } else td.appendChild(el('p', 'muted', 'Not enough games for a level yet (' + pts.length + ' estimate' + (pts.length === 1 ? '' : 's') + ').'));
      td.appendChild(el('p', 'muted', 'Key moments: ' + KY.line(KY.stats(d.records))));
      row.appendChild(td);
      tr.parentNode.insertBefore(row, tr.nextSibling);
    }, function (e) { b.textContent = 'Graph'; $('aMsg').textContent = 'Could not load that player (' + e.message + ').'; });
  }
})();
