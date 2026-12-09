/*
 * Guava Chess — the shared-game page (replay.html, D45). Reads the game
 * from the link (share.js) and steps through it. This page's only UI file;
 * the game's own UI stays in game.js.
 */
(function () {
  'use strict';
  var E = window.ChessEngine, A = window.ChessAnalysis, S = window.GuavaShare;
  var LETTER = { 1: 'P', 2: 'N', 3: 'B', 4: 'R', 5: 'Q', 6: 'K' };
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var g = null, P = [], sans = [], i = 0, flip = false, cells = [];

  function load() {
    g = S.decode(location.hash.slice(1));
    $('viewer').hidden = !g; $('vNone').hidden = !!g;
    if (!g) return;
    P = [E.fromFEN(E.START_FEN)];
    sans = g.moves.map(function (u) { var p = P[P.length - 1], m = E.fromUCI(p, u); P.push(E.play(p, u)); return E.toSAN(p, m); });
    flip = g.player === E.BLACK;
    var h = S.headline(g);
    $('vTitle').textContent = h.title;
    $('vLine').textContent = h.line + '.';
    document.title = h.title + ' · Guava Chess';
    buildBoard(); buildMoves();
    go(g.at != null ? g.at : P.length - 1);
  }

  function buildBoard() {
    var b = $('vBoard'); b.innerHTML = ''; cells = [];
    for (var r = 0; r < 8; r++) for (var f = 0; f < 8; f++) {
      var rank = flip ? r : 7 - r, file = flip ? 7 - f : f, c = el('div', 'sq ' + ((rank + file) % 2 ? 'l' : 'd'));
      c.dataset.sq = rank * 16 + file; b.appendChild(c); cells.push(c);
    }
  }

  function buildMoves() {
    var box = $('vMoves'); box.innerHTML = '';
    sans.forEach(function (san, k) {
      var p = P[k], b = el('button');
      if (p.turn === E.WHITE || k === 0) b.appendChild(el('span', 'no', p.fullmove + (p.turn === E.WHITE ? '.' : '…')));
      b.appendChild(document.createTextNode(san));
      var c = g.ratings[k];
      if (c) { var s = el('span', 'cls c-' + c, A.CLASSES[c].sym); s.title = A.CLASSES[c].name; b.appendChild(s); }
      b.onclick = function () { go(k + 1); };
      box.appendChild(b);
    });
  }

  function go(k) {
    i = Math.max(0, Math.min(P.length - 1, k));
    var pos = P[i], prev = i > 0 ? P[i - 1] : null, m = prev ? E.fromUCI(prev, g.moves[i - 1]) : null, c = i > 0 ? g.ratings[i - 1] : null;
    cells.forEach(function (cell) {
      var sq = +cell.dataset.sq, p = pos.board[sq];
      cell.classList.toggle('last', !!m && (sq === m.from || sq === m.to));
      cell.innerHTML = '';
      if (p) { var im = el('img'); im.src = 'pieces/' + (p & 8 ? 'b' : 'w') + LETTER[p & 7] + '.svg'; im.alt = ''; cell.appendChild(im); }
      if (c && m && sq === m.to) cell.appendChild(el('span', 'badge c-' + c, A.CLASSES[c].sym));
    });
    var who = !prev ? '' : prev.turn === g.player ? (g.name || 'They') : 'Guava';
    $('vMsg').textContent = !prev ? 'The start. ' + sans.length + ' moves to step through.' :
      'Move ' + prev.fullmove + (prev.turn === E.WHITE ? '. ' : '… ') + who + ' played ' + sans[i - 1] + '.' + (c ? ' ' + A.CLASSES[c].name + '.' : '') +
      (i === P.length - 1 && g.result ? ' ' + S.headline(g).title + '.' : '');
    Array.prototype.forEach.call($('vMoves').children, function (b, j) {
      var on = j === i - 1; b.setAttribute('aria-current', on ? 'true' : 'false');
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    $('vBoard').setAttribute('aria-label', 'Chess board, position after ' + (prev ? sans[i - 1] : 'no moves'));
    $('vPrev').disabled = $('vStart').disabled = i === 0;
    $('vNext').disabled = $('vEnd').disabled = i === P.length - 1;
  }

  $('vStart').onclick = function () { go(0); };
  $('vPrev').onclick = function () { go(i - 1); };
  $('vNext').onclick = function () { go(i + 1); };
  $('vEnd').onclick = function () { go(P.length - 1); };
  document.addEventListener('keydown', function (e) {
    if (!g) return;
    if (e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'ArrowRight') go(i + 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(P.length - 1);
  });
  window.addEventListener('hashchange', load);
  load();
})();
