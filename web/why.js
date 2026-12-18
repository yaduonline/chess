/*
 * Guava Chess — why a move gained or lost points (D76). No DOM.
 *
 * Game review said "cost 2 points" or "Nf3 was better" with no reason
 * (2026-12-18). This says why, the way a coach would, in three parts:
 *
 *   reason  a general principle when one applies: a fork it allowed, a
 *           piece it left loose, a mate it walked into, a tactic it missed,
 *           castling given up, pieces left at home, a pawn weakness, cramped
 *           pieces. When nothing names it, it says so honestly.
 *   line    what happens next: the move played and the engine's best play
 *           for both sides until the material settles (a few moves), with
 *           what changed hands. The better move gets its own line.
 *   others  the other side's best few replies, when more than one punishes
 *           the move (so it isn't just one line), and the good moves the
 *           mover had instead (so other moves are ruled in or out).
 *
 *   compute(pos, uci, opts) → raw engine view (opts.entry: the review's
 *       rating of the move; opts.bu: the better move the screen names) { uci, bu, best, score, top,
 *       replies, line, bestLine }   (runs searches: the worker calls it)
 *   explain(pos, w, names)  → { kind, reason, line, lineSan, bestLine,
 *       bestSan, others, alts, loss }   words for the review, from compute()
 *
 * names: { mover: 'you' | 'Guava' | …, other: …, player: bool } — the mover
 * is the side that played the move.
 */
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('./engine.js') : root.ChessEngine;
  var S = req ? require('./search.js') : root.ChessSearch;
  var C = req ? require('./concepts.js') : root.ChessConcepts;
  var M = req ? require('./mentor.js') : root.ChessMentor;

  var CFG = M.DEFAULTS.why;
  var VAL = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0 };
  var NAME = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen', 6: 'king' };
  var MATE_BOUND = S.MATE - 1000;

  function isMate(s) { return s != null && Math.abs(s) > MATE_BOUND; }
  function san(pos, uci) { var m = uci && E.fromUCI(pos, uci); return m ? E.toSAN(pos, m) : uci; }
  function budget(b) { return { nodes: b.nodes, depth: b.depth, timeMs: b.timeMs || 0 }; }

  // Has the material settled? Nobody in check, and the side to move has no
  // capture that wins material by static exchange.
  function settled(pos) {
    if (E.inCheck(pos)) return false;
    var ms = E.legalMoves(pos);
    for (var i = 0; i < ms.length; i++) if ((ms[i].captured || ms[i].promo) && S.see(pos, ms[i]) > 0) return false;
    return true;
  }

  // The engine's best play from pos after `first`, until it settles.
  function continuation(pos, first, b) {
    var line = [first], p;
    try { p = E.play(pos, first); } catch (e) { return line; }
    while (line.length < CFG.maxPlies) {
      if (E.status(p).over) break;
      if (line.length >= CFG.minPlies && settled(p)) break;
      var r = S.bestMove(p, budget(b));
      if (!r) break;
      line.push(r.uci);
      p = E.play(p, r.uci);
    }
    return line;
  }

  // opts.entry: the review's analysis.ply() for this position, when it has
  // one, so the words agree with the rating shown.
  function compute(pos, uci, opts) {
    opts = opts || {};
    var e = opts.entry, top;
    if (e && e.top && e.top.length && e.score != null) top = e.top;
    else {
      var sc = S.scoreMoves(pos, { nodes: CFG.rootNodes, depth: CFG.depth, timeMs: CFG.rootMs, multiPV: CFG.alts + 1, exact: [uci] });
      top = sc.slice(0, CFG.alts + 1).map(function (x) { return { uci: x.uci, score: x.score }; });
      var hit = sc.filter(function (x) { return x.uci === uci; })[0];
      e = { bu: sc[0].uci, best: sc[0].score, score: hit ? hit.score : null };
    }
    // The better move the screen names (a highlight keeps the one found in
    // play), so the line shown is the move the text talks about.
    var bu = opts.bu && E.fromUCI(pos, opts.bu) ? opts.bu : e.bu, best = e.best;
    if (bu !== e.bu) { var t = top.filter(function (x) { return x.uci === bu; })[0]; if (t) best = t.score; }
    var after = E.play(pos, uci), out = { uci: uci, bu: bu, best: best, score: e.score, top: top, replies: [], line: [uci], bestLine: [] };
    if (!E.status(after).over) {
      var rs = S.scoreMoves(after, { nodes: CFG.replyNodes, depth: CFG.depth, timeMs: CFG.replyMs, multiPV: CFG.replies });
      // Scores from the mover's side, like everything else here.
      out.replies = rs.slice(0, CFG.replies).map(function (x) { return { uci: x.uci, score: -x.score }; });
      if (rs.length) {
        var rest = continuation(after, rs[0].uci, CFG.line);
        out.line = [uci].concat(rest);
      }
    }
    if (bu && bu !== uci) out.bestLine = continuation(pos, bu, CFG.line);
    return out;
  }

  // ---------- words ----------

  function count(pos) {
    var n = {}; n[E.WHITE] = [0, 0, 0, 0, 0, 0, 0]; n[E.BLACK] = [0, 0, 0, 0, 0, 0, 0];
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = pos.board[sq];
      if (p) n[p & 8][p & 7]++;
    }
    return n;
  }
  function points(n) { return n + (n === 1 ? ' point' : ' points'); }
  function pieces(list) {
    // ['knight', 'pawn', 'pawn'] → 'a knight and two pawns'
    var by = {}, order = [];
    list.forEach(function (t) { if (!by[t]) { by[t] = 0; order.push(t); } by[t]++; });
    order.sort(function (a, b) { return VAL[b] - VAL[a]; });
    var words = order.map(function (t) {
      var k = by[t];
      return k === 1 ? (t === 1 ? 'a pawn' : 'a ' + NAME[t]) : (['', '', 'two', 'three', 'four'][k] || k) + ' ' + NAME[t] + 's';
    });
    return words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1] : words[0] || '';
  }
  // What changed hands over a line, from the mover's side.
  function swing(pos, line) {
    var p = pos, us = pos.turn;
    for (var i = 0; i < line.length; i++) { try { p = E.play(p, line[i]); } catch (e) { break; } }
    var a = count(pos), b = count(p), lost = [], won = [];
    for (var t = 1; t <= 5; t++) {
      for (var k = 0; k < a[us][t] - b[us][t]; k++) lost.push(t);
      for (var j = 0; j < a[us ^ 8][t] - b[us ^ 8][t]; j++) won.push(t);
    }
    // A promotion: our pawn "lost", a queen gained. Count the gain as won.
    var promo = 0;
    for (var q = 2; q <= 5; q++) promo += Math.max(0, b[us][q] - a[us][q]) * (VAL[q] - 1);
    var net = won.reduce(function (s, x) { return s + VAL[x]; }, 0) - lost.reduce(function (s, x) { return s + VAL[x]; }, 0) + promo;
    return { lost: lost, won: won, net: net, end: p, promo: promo > 0 };
  }

  function sanLine(pos, line) {
    var p = pos, out = [];
    for (var i = 0; i < line.length; i++) {
      var m = E.fromUCI(p, line[i]);
      if (!m) break;
      var num = p.turn === E.WHITE ? p.fullmove + '.' : (i === 0 ? p.fullmove + '…' : '');
      out.push((num ? num + ' ' : '') + E.toSAN(p, m));
      p = E.play(p, line[i]);
    }
    return out.join(' ');
  }

  // "you lose a knight", "Guava wins a rook for a knight", "nothing changes hands"
  function swingWords(s, nm) {
    var you = nm.mover, your = nm.moverPoss;
    if (!s.lost.length && !s.won.length) return s.promo ? capital(you) + ' ' + verb(nm, 'promote') + ' a pawn' : 'no material changes hands';
    if (s.lost.length && !s.won.length) return capital(you) + ' ' + verb(nm, 'lose') + ' ' + pieces(s.lost);
    if (!s.lost.length) return capital(you) + ' ' + verb(nm, 'win') + ' ' + pieces(s.won);
    if (s.net === 0) return 'the trades come out even (' + pieces(s.lost) + ' for ' + pieces(s.won) + ')';
    return s.net < 0 ? capital(you) + ' ' + verb(nm, 'give') + ' ' + pieces(s.lost) + ' for ' + pieces(s.won) + ', ' + points(-s.net) + ' down'
      : capital(you) + ' ' + verb(nm, 'win') + ' ' + pieces(s.won) + ' for ' + pieces(s.lost) + ', ' + points(s.net) + ' up';
  }
  function capital(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function verb(nm, v) { return nm.player ? v : v + 's'; }
  function pawns(cp) { return (Math.round(Math.abs(cp) / 10) / 10).toFixed(1); }

  // The pieces of `side` that are attacked and not defended enough.
  function doubledIsolated(pos, side) {
    var files = [0, 0, 0, 0, 0, 0, 0, 0], d = 0, iso = 0;
    for (var sq = 0; sq < 128; sq++) { if (sq & 0x88) { sq += 7; continue; } if (pos.board[sq] === (E.PAWN | side)) files[sq & 7]++; }
    for (var f = 0; f < 8; f++) {
      if (files[f] > 1) d += files[f] - 1;
      if (files[f] && !(f > 0 && files[f - 1]) && !(f < 7 && files[f + 1])) iso += files[f];
    }
    return { doubled: d, isolated: iso };
  }
  function mobility(pos, side) {
    var p = E.clone(pos);
    if (p.turn !== side) { p.turn = side; p.ep = -1; }
    try { return E.legalMoves(p).length; } catch (e) { return 0; }
  }
  var HOME = {};
  HOME[E.WHITE] = { 1: 2, 6: 2, 2: 3, 5: 3 };
  HOME[E.BLACK] = { 113: 2, 118: 2, 114: 3, 117: 3 };
  function atHome(pos, side) {
    var n = 0, h = HOME[side];
    Object.keys(h).forEach(function (sq) { if (pos.board[+sq] === (h[sq] | side)) n++; });
    return n;
  }
  function castles(m) { return m && (m.piece & 7) === E.KING && Math.abs(m.to - m.from) === 2; }

  // A tactic the reply plays, in the mover's terms.
  function replyTactic(after, r, nm) {
    var m = E.fromUCI(after, r.uci);
    if (!m) return null;
    var x = C.explain(after, m, -r.score);
    var s = san(after, r.uci), who = capital(nm.other), your = nm.moverPoss;
    if (!x) {
      // A capture the static exchange says wins material.
      if (m.captured && S.see(after, m) > 50) return { kind: 'loose', text: 'It leaves ' + your + ' ' + NAME[m.captured & 7] + ' on ' + E.squareName(m.to) + ' short of defenders: ' + nm.other + ' can take it with ' + s + '.' };
      return null;
    }
    switch (x.concept) {
      case 'mate': case 'backrank':
        return { kind: 'mate', text: 'It walks into ' + (x.concept === 'backrank' ? 'a back-rank mate' : x.detail) + ': ' + s + (x.concept === 'backrank' ? ', and the king is boxed in by its own pawns.' : '.') };
      case 'fork':
        return { kind: 'fork', text: 'It lets ' + nm.other + ' fork ' + your + ' ' + x.targets.join(' and ') + ' with ' + s + '. One of them falls.' };
      case 'pin':
        return { kind: 'pin', text: 'It lets ' + nm.other + ' pin ' + your + ' ' + x.detail.replace(' pinned to the ', ' to the ') + ' with ' + s + '.' };
      case 'skewer':
        return { kind: 'skewer', text: 'It lets ' + nm.other + ' skewer ' + your + ' ' + x.detail.replace(' skewered, the ', ': ' + s + ' hits it, and the ').replace(' falls', ' behind it falls') + '.' };
      case 'discovered':
        return { kind: 'discovered', text: 'It allows a discovered attack: ' + s + ' moves one piece and uncovers another ' + 'onto ' + your + ' ' + NAME[after.board[x.line.to] & 7] + '.' };
      case 'hanging': {
        var moved = E.fromUCI(after, r.uci).to === nm.to;
        return { kind: 'hanging', text: moved
          ? 'It puts ' + your + ' ' + NAME[m.captured & 7] + ' on ' + E.squareName(m.to) + ' where nothing protects it, and ' + nm.other + ' takes it with ' + s + '.'
          : 'It leaves ' + your + ' ' + NAME[m.captured & 7] + ' on ' + E.squareName(m.to) + ' unprotected, and ' + nm.other + ' takes it with ' + s + '.' };
      }
      case 'trade':
        return { kind: 'trade', text: who + ' wins material with ' + s + ': a ' + NAME[m.piece & 7] + ' for ' + your + ' ' + NAME[m.captured & 7] + '.' };
    }
    return null;
  }

  // What made the better move better, when a pattern names it.
  function bestTactic(pos, w, nm) {
    var m = E.fromUCI(pos, w.bu);
    if (!m) return null;
    var x = C.explain(pos, m, w.best), s = san(pos, w.bu);
    if (!x) return null;
    switch (x.concept) {
      case 'mate': return { kind: 'mate', text: s + ' started ' + x.detail + '.' };
      case 'backrank': return { kind: 'mate', text: s + ' was a back-rank mate: the king was boxed in by its own pawns.' };
      case 'fork': return { kind: 'fork', text: s + ' was a fork, hitting the ' + x.targets.join(' and ') + ' at once.' };
      case 'pin': return { kind: 'pin', text: s + ' pinned the ' + x.detail.replace(' pinned to the ', ' to the ') + '.' };
      case 'skewer': return { kind: 'skewer', text: s + ' was a skewer: the ' + x.detail.replace(' skewered, the ', ' had to move and the ').replace(' falls', ' fell') + '.' };
      case 'discovered': return { kind: 'discovered', text: s + ' was a discovered attack: ' + x.detail + '.' };
      case 'hanging': return { kind: 'hanging', text: s + ' won a free piece: ' + x.detail + '.' };
      case 'trade': return { kind: 'trade', text: s + ' won material: ' + (nm.player ? x.detail : 'a ' + NAME[m.piece & 7] + ' for a ' + NAME[m.captured & 7]) + '.' };
    }
    return null;
  }

  // A principle the move broke, from the positions the two lines reach.
  function positional(pos, w, nm, sw, bw) {
    var us = pos.turn, m = E.fromUCI(pos, w.uci), bm = w.bu && E.fromUCI(pos, w.bu), your = nm.moverPoss;
    var early = pos.fullmove <= CFG.openingMoves;
    // King safety: the king walks while it could still castle.
    var rights = us === E.WHITE ? pos.castling & 3 : pos.castling & 12;
    if (m && (m.piece & 7) === E.KING && !castles(m) && rights && pos.fullmove <= CFG.kingMoves)
      return { kind: 'king', text: 'Moving the king gives up castling, and the king stays in the middle where lines open against it.' };
    if (bm && castles(bm) && !castles(m)) return { kind: 'king', text: 'Castling first was safer: it tucks the king away and brings a rook toward the middle.' };
    // Development: pieces still at home in the opening.
    var home = atHome(pos, us);
    if (early && home >= 2 && bm && HOME[us][bm.from] && !HOME[us][m.from] && !castles(m))
      return { kind: 'develop', text: capital(your) + ' ' + (home === 1 ? 'knight or bishop is' : 'knights and bishops are') + ' still at home. ' + san(pos, w.bu) + ' brings one out; ' + san(pos, w.uci) + ' does not.' };
    if (early && m && (m.piece & 7) !== E.PAWN && (m.piece & 7) !== E.KING && !HOME[us][m.from] && home >= 2 && !m.captured)
      return { kind: 'develop', text: 'It moves the same piece again while ' + home + ' others are still at home.' };
    // Pawn weaknesses the move leaves.
    var a = doubledIsolated(sw.end, us), b = doubledIsolated(bw.end, us);
    if (a.doubled > b.doubled && m && (m.piece & 7) === E.PAWN) return { kind: 'pawns', text: 'It leaves ' + nm.mover + ' with doubled pawns, which are hard to defend and slow to advance.' };
    if (a.isolated > b.isolated && m && (m.piece & 7) === E.PAWN) return { kind: 'pawns', text: 'It leaves an isolated pawn, one no other pawn can protect.' };
    // Room to move: the mover's pieces at the end of each line.
    var ma = mobility(sw.end, us), mb = mobility(bw.end, us);
    if (mb - ma >= CFG.cramped) return { kind: 'space', text: capital(your) + ' pieces end up with less room: about ' + ma + ' moves to choose from against ' + mb + ' after ' + san(pos, w.bu) + '.' };
    var oa = mobility(sw.end, us ^ 8), ob = mobility(bw.end, us ^ 8);
    if (oa - ob >= CFG.cramped) return { kind: 'space', text: 'It frees ' + nm.other + '\'s pieces: about ' + oa + ' moves to choose from against ' + ob + ' after ' + san(pos, w.bu) + '.' };
    return null;
  }

  function explain(pos, w, nm) {
    nm = nm || { mover: 'you', other: 'Guava', player: true };
    nm.moverPoss = nm.player ? 'your' : nm.mover + '\'s';
    var m = E.fromUCI(pos, w.uci);
    if (!m) return null;
    nm.to = m.to;
    var after = E.play(pos, w.uci);
    var clamp = function (x) { return Math.max(-CFG.cap, Math.min(CFG.cap, x)); };
    var loss = w.best != null && w.score != null ? Math.max(0, clamp(w.best) - clamp(w.score)) : 0;
    var out = { kind: null, reason: '', line: w.line, lineSan: sanLine(pos, w.line), bestLine: w.bestLine || [], bestSan: '', others: '', alts: '', loss: loss };
    var sw = swing(pos, w.line), bw = w.bestLine && w.bestLine.length ? swing(pos, w.bestLine) : { lost: [], won: [], net: 0, end: after };
    out.lineWords = swingWords(sw, nm);
    out.bestSan = out.bestLine.length ? sanLine(pos, out.bestLine) : '';
    out.bestWords = out.bestLine.length ? swingWords(bw, nm) : '';

    var r = w.replies && w.replies[0], found = null, also = null;
    // 1. A mate the better move had comes first: nothing else matters more.
    if (w.bu && w.bu !== w.uci && isMate(w.best) && w.best > 0 && !(isMate(w.score) && w.score > 0))
      found = { kind: 'mate', text: san(pos, w.bu) + ' was ' + (S.mateIn(w.best) > 1 ? 'the start of a forced mate in ' + S.mateIn(w.best) : 'checkmate') + '.' };
    // 2. A mate the move walks into, or a tactic the reply has.
    if (!found && r && isMate(r.score) && r.score < 0) {
      var n = Math.abs(S.mateIn(-r.score));
      found = { kind: 'mate', text: 'It lets ' + nm.other + ' force mate' + (n > 1 ? ' in ' + n : '') + ', starting with ' + san(after, r.uci) + '.' };
    }
    if (!found && r && loss >= CFG.tactic) found = replyTactic(after, r, nm);
    // 3. The better move had a pattern in it: the reason, or a second one.
    if (w.bu && w.bu !== w.uci && loss >= CFG.tactic && (!found || found.kind !== 'mate')) {
      var bt = bestTactic(pos, w, nm);
      if (!found) found = bt; else if (bt) also = { kind: bt.kind, text: 'And ' + bt.text.charAt(0).toLowerCase() + bt.text.slice(1) };
    }
    // 4. Material the lines trade differently.
    if (!found && bw.net - sw.net >= 1) {
      found = { kind: 'material', text: sw.net < 0
        ? 'It loses material: after the best replies, ' + swingWords(sw, nm).replace(/^./, function (c) { return c.toLowerCase(); }) + '.'
        : san(pos, w.bu) + ' wins more material: ' + swingWords(bw, nm).replace(/^./, function (c) { return c.toLowerCase(); }) + '.' };
    }
    // 5. A principle: the reason, or the idea behind a concrete one.
    var pr = nm.prin ? { kind: 'principle', text: capital(nm.prin) + '.' } : positional(pos, w, nm, sw, bw);
    if (!found) found = pr; else if (!also && pr && found.kind === 'material') also = pr;
    // 6. Nothing names it: say so, with the size.
    if (!found) found = { kind: 'quiet', text: 'No material changes hands in the next few moves, and no single idea explains it. The engine rates the position after ' + (w.bu ? san(pos, w.bu) : 'the best move') + ' about ' + pawns(loss) + ' points better: compare the two lines.' };
    out.kind = found.kind; out.reason = found.text + (also ? ' ' + also.text : '');

    // Other replies that hurt too (so it is not one line), and the good
    // moves the mover had instead.
    var hurt = r ? (w.replies || []).slice(1).filter(function (x) { return clamp(w.best) - clamp(x.score) >= CFG.alsoHurts && clamp(x.score) - clamp(r.score) <= CFG.alsoHurts; }) : [];
    if (r && hurt.length) out.others = 'Not just one reply: ' + hurt.map(function (x) { return san(after, x.uci); }).join(' and ') + ' also ' + (hurt.length > 1 ? 'punish' : 'punishes') + ' it.';
    var good = (w.top || []).filter(function (x) { return x.uci !== w.uci && clamp(w.best) - clamp(x.score) <= CFG.close; }).slice(0, CFG.alts);
    var rest = good.filter(function (x) { return x.uci !== w.bu; });
    if (rest.length) out.alts = 'Also good here: ' + rest.map(function (x) { return san(pos, x.uci); }).join(', ') + '.';
    else if (good.length && w.bu !== w.uci) out.alts = 'Only ' + san(pos, w.bu) + ' kept it: no other move came close.';
    out.good = good.map(function (x) { return x.uci; });
    return out;
  }

  var api = { compute: compute, explain: explain, continuation: continuation, swing: swing, sanLine: sanLine, settled: settled, CFG: CFG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessWhy = api;
})(typeof self !== 'undefined' ? self : this);
