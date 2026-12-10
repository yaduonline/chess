// Benchmark report: turn the raw runs of games.js and puzzles.js into the
// numbers in docs/BENCHMARK.md. Prints Markdown and writes summary JSON.
//
//   node tools/bench/report.js out-dir puzzles-out.json [summary.json]
'use strict';
var fs = require('fs');
var path = require('path');
var A = require(path.join(__dirname, '../../web/analysis.js'));

var dir = process.argv[2], pfile = process.argv[3], sfile = process.argv[4];
var TIERS = ['ok', 'inaccuracy', 'mistake', 'blunder'];
var MATE = 90000, CAP = 2000;   // a mate score from either engine; cap for cp margins
function win(cp) {   // Lichess winning chances for the mover, percent
  if (cp >= MATE) return 100; if (cp <= -MATE) return 0;
  return 50 + 50 * (2 / (1 + Math.exp(-A.CFG.k * cp)) - 1);
}
function cap(cp) { return Math.max(-CAP, Math.min(CAP, cp)); }
function tierOf(drop) { return drop >= A.CFG.blunder ? 'blunder' : drop >= A.CFG.mistake ? 'mistake' : drop >= A.CFG.inaccuracy ? 'inaccuracy' : 'ok'; }
function pct(a, b) { return b ? (100 * a / b).toFixed(0) + '%' : 'n/a'; }

var games = [];
fs.readdirSync(dir).filter(function (f) { return /^games-\d+\.jsonl$/.test(f); }).forEach(function (f) {
  fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').filter(Boolean).forEach(function (l) { games.push(JSON.parse(l)); });
});

// Stockfish's eval of each position for the side to move (mate/stalemate
// positions have no lines).
function sfEval(p) {
  if (p.over === 'checkmate') return -100000;
  if (p.over) return 0;
  return p.sf.length ? p.sf[0].cp : 0;
}

var rows = [];   // one per move played
games.forEach(function (g) {
  var list = g.plies.map(function (p) { return p.ours; });
  for (var k = 0; k < g.plies.length - 1; k++) {
    var p = g.plies[k], n = g.plies[k + 1];
    if (!p.uci || p.over) continue;
    var sfBest = sfEval(p), sfPlayed = -sfEval(n);
    var sfDrop = Math.max(0, win(sfBest) - win(sfPlayed));
    var prev = k > 0 ? rows[rows.length - 1] : null;
    var handed = prev && prev.game === g.id ? prev.sfDrop : 0;
    var ourClass = A.classify(list, k);
    var o = p.ours, ourDrop = o.score == null ? 0 : Math.max(0, A.winPct(o.best) - A.winPct(o.score));
    var sfMissed = handed >= A.CFG.chance && sfDrop >= A.CFG.inaccuracy && !(sfDrop >= A.CFG.blunder && win(sfPlayed) < 50);
    var four = p.sf.length >= 4, sfChance = null, sfFound = null;
    if (p.sf.length >= 2) {
      var typ = p.sf[Math.min(3, p.sf.length - 1)];
      // A clear best move: 150 cp over a typical move (the game's own
      // margin), or a forced mate where a typical move has none.
      sfChance = cap(p.sf[0].cp) - cap(typ.cp) >= 150 || (p.sf[0].cp >= MATE && typ.cp < MATE);
      sfFound = p.uci === p.sf[0].uci || cap(sfBest) - cap(sfPlayed) < 60;
    }
    rows.push({ game: g.id, band: g.band, ply: k, sfDrop: sfDrop, sfTier: tierOf(sfDrop), ourClass: ourClass,
      ourTier: ourClass === 'missed' ? tierOf(ourDrop) : (TIERS.indexOf(ourClass) >= 0 ? ourClass : 'ok'),
      sfMissed: sfMissed, ourMissed: ourClass === 'missed',
      bestMatch: o.bu === (p.sf[0] && p.sf[0].uci), bestTop4: p.sf.some(function (l) { return l.uci === o.bu; }),
      ourCostly: o.score != null && o.best - o.score >= 150, sfCostly: cap(sfBest) - cap(sfPlayed) >= 150,
      ourOpp: o.opp || null, sfChance: sfChance, sfMate: !!(p.sf[0] && p.sf[0].cp >= MATE), sfFound: sfFound, four: four });
  }
});

function prf(sel, truth) {   // precision, recall over rows
  var tp = 0, fp = 0, fn = 0;
  rows.forEach(function (r) { var a = sel(r), b = truth(r); if (a && b) tp++; else if (a) fp++; else if (b) fn++; });
  return { tp: tp, fp: fp, fn: fn, precision: tp / (tp + fp) || 0, recall: tp / (tp + fn) || 0, flagged: tp + fp, actual: tp + fn };
}
function line(name, r) { return '| ' + name + ' | ' + r.actual + ' | ' + r.flagged + ' | ' + pct(r.tp, r.flagged) + ' | ' + pct(r.tp, r.actual) + ' |'; }

var S = { games: games.length, moves: rows.length };
var md = [];
md.push('## Benchmark 1: move ratings against Stockfish');
md.push('');
md.push(games.length + ' games, ' + rows.length + ' moves.');
md.push('');
md.push('| Class | Stockfish says | Guava says | Precision | Recall |');
md.push('|---|---|---|---|---|');
S.classes = {};
['inaccuracy', 'mistake', 'blunder'].forEach(function (t) {
  var r = prf(function (x) { return x.ourTier === t; }, function (x) { return x.sfTier === t; });
  S.classes[t] = r; md.push(line(t, r));
});
var anyErr = prf(function (x) { return x.ourTier !== 'ok'; }, function (x) { return x.sfTier !== 'ok'; });
var bigErr = prf(function (x) { return x.ourTier === 'mistake' || x.ourTier === 'blunder'; }, function (x) { return x.sfTier === 'mistake' || x.sfTier === 'blunder'; });
var missed = prf(function (x) { return x.ourMissed; }, function (x) { return x.sfMissed; });
var costly = prf(function (x) { return x.ourCostly; }, function (x) { return x.sfCostly; });
S.anyError = anyErr; S.mistakeOrBlunder = bigErr; S.missed = missed; S.costly = costly;
md.push(line('any error (inaccuracy or worse)', anyErr));
md.push(line('mistake or blunder', bigErr));
md.push(line('missed chance', missed));
md.push(line('costly move, 150 cp (review moments)', costly));
md.push('');
// Blunders that Stockfish calls at least a mistake: "lenient precision".
var bl = rows.filter(function (x) { return x.ourTier === 'blunder'; });
S.blunderLenient = bl.filter(function (x) { return x.sfTier === 'blunder' || x.sfTier === 'mistake'; }).length / bl.length;
S.blunderFalseAlarm = bl.filter(function (x) { return x.sfTier === 'ok'; }).length / bl.length;
md.push('Of the moves Guava calls blunders, Stockfish calls ' + pct(S.blunderLenient * bl.length, bl.length) + ' a mistake or blunder and ' + pct(S.blunderFalseAlarm * bl.length, bl.length) + ' fine.');
md.push('');
md.push('Confusion (rows Stockfish, columns Guava):');
md.push('');
md.push('| | ' + TIERS.join(' | ') + ' |');
md.push('|---' + TIERS.map(function () { return '|---'; }).join('') + '|');
S.confusion = {};
TIERS.forEach(function (a) {
  S.confusion[a] = {};
  md.push('| ' + a + ' | ' + TIERS.map(function (b) { var n = rows.filter(function (x) { return x.sfTier === a && x.ourTier === b; }).length; S.confusion[a][b] = n; return n; }).join(' | ') + ' |');
});
md.push('');
S.bestMatch = rows.filter(function (x) { return x.bestMatch; }).length / rows.length;
S.bestTop4 = rows.filter(function (x) { return x.bestTop4; }).length / rows.length;
md.push('Guava\'s best move is Stockfish\'s best in ' + pct(S.bestMatch * rows.length, rows.length) + ' of positions and in Stockfish\'s top four in ' + pct(S.bestTop4 * rows.length, rows.length) + '.');
md.push('');
md.push('By rating band (average of both players):');
md.push('');
md.push('| Band | Moves | Error precision | Error recall | Mistake+ precision | Mistake+ recall | Blunder precision | Blunder recall |');
md.push('|---|---|---|---|---|---|---|---|');
S.bands = {};
['<1200', '1200-1599', '1600-1999', '2000+'].forEach(function (b) {
  var keep = rows; rows = keep.filter(function (x) { return x.band === b; });
  var e = prf(function (x) { return x.ourTier !== 'ok'; }, function (x) { return x.sfTier !== 'ok'; });
  var m = prf(function (x) { return x.ourTier === 'mistake' || x.ourTier === 'blunder'; }, function (x) { return x.sfTier === 'mistake' || x.sfTier === 'blunder'; });
  var bb = prf(function (x) { return x.ourTier === 'blunder'; }, function (x) { return x.sfTier === 'blunder'; });
  S.bands[b] = { moves: rows.length, error: e, mistakePlus: m, blunder: bb };
  md.push('| ' + b + ' | ' + rows.length + ' | ' + pct(e.tp, e.flagged) + ' | ' + pct(e.tp, e.actual) + ' | ' + pct(m.tp, m.flagged) + ' | ' + pct(m.tp, m.actual) + ' | ' + pct(bb.tp, bb.flagged) + ' | ' + pct(bb.tp, bb.actual) + ' |');
  rows = keep;
});
md.push('');
// "A chance was there" moments (turn.js opportunity), the ones the game
// names after a game and the learner counts.
var oppRows = rows.filter(function (x) { return x.sfChance !== null; });
var keep2 = rows; rows = oppRows;
var chance = prf(function (x) { return !!x.ourOpp; }, function (x) { return x.sfChance; });
var withOpp = oppRows.filter(function (x) { return x.ourOpp; });
var foundAgree = withOpp.filter(function (x) { return x.ourOpp.found === x.sfFound; }).length;
var saidFound = withOpp.filter(function (x) { return x.ourOpp.found; }), saidMissed = withOpp.filter(function (x) { return !x.ourOpp.found; });
rows = keep2;
S.chances = { flagged: chance, foundAgree: foundAgree / withOpp.length,
  missedTrue: saidMissed.filter(function (x) { return !x.sfFound; }).length / saidMissed.length,
  foundTrue: saidFound.filter(function (x) { return x.sfFound; }).length / saidFound.length, n: withOpp.length };
md.push('Chances the game names ("a fork was waiting"): Guava flagged ' + chance.flagged + '; Stockfish agrees a clear best move existed in ' + pct(chance.tp, chance.flagged) +
  '. Stockfish found ' + chance.actual + ' such positions; Guava flagged ' + pct(chance.tp, chance.actual) + ' of them (it only names ones its detectors can explain).');
md.push('When Guava says "you missed it", Stockfish agrees ' + pct(S.chances.missedTrue * saidMissed.length, saidMissed.length) + ' of the time; when it says "you found it", ' + pct(S.chances.foundTrue * saidFound.length, saidFound.length) + '.');
var byConcept = {};
withOpp.forEach(function (x) { var c = x.ourOpp.concept; byConcept[c] = byConcept[c] || { n: 0, real: 0, mate: 0 }; byConcept[c].n++; if (x.sfChance) byConcept[c].real++; if (x.sfMate) byConcept[c].mate++; });
S.chances.byConcept = byConcept;
md.push('');
md.push('| Named chance | Times | Stockfish confirms a clear best move | Stockfish sees a forced mate |');
md.push('|---|---|---|---|');
Object.keys(byConcept).sort(function (a, b) { return byConcept[b].n - byConcept[a].n; }).forEach(function (c) { md.push('| ' + c + ' | ' + byConcept[c].n + ' | ' + pct(byConcept[c].real, byConcept[c].n) + ' | ' + pct(byConcept[c].mate, byConcept[c].n) + ' |'); });
md.push('');

// ---------------- puzzles ----------------
if (pfile && fs.existsSync(pfile)) {
  var P = JSON.parse(fs.readFileSync(pfile, 'utf8')), pz = P.puzzles, MAP = P.map;
  md.push('## Benchmark 2: pattern names against Lichess puzzle themes');
  md.push('');
  md.push(pz.length + ' puzzles. Guava\'s search budget: ' + P.budget.nodes + ' nodes, depth ' + P.budget.depth + '.');
  md.push('');
  var RB = [[0, 1200, '<1200'], [1200, 1600, '1200-1599'], [1600, 2000, '1600-1999'], [2000, 2400, '2000-2399'], [2400, 9999, '2400+']];
  md.push('Puzzle first move found by Guava\'s search (the game\'s budget):');
  md.push('');
  md.push('| Puzzle rating | Puzzles | Solved |'); md.push('|---|---|---|');
  S.solve = {};
  RB.forEach(function (b) {
    var s = pz.filter(function (p) { return p.rating >= b[0] && p.rating < b[1]; });
    var k = s.filter(function (p) { return p.solved; }).length; S.solve[b[2]] = { n: s.length, solved: k };
    md.push('| ' + b[2] + ' | ' + s.length + ' | ' + pct(k, s.length) + ' |');
  });
  var all = pz.filter(function (p) { return p.solved; }).length;
  S.solve.all = { n: pz.length, solved: all };
  md.push('| all | ' + pz.length + ' | ' + pct(all, pz.length) + ' |');
  md.push('');
  md.push('Pattern names. "First move" is the name Guava gives the puzzle\'s first move; "anywhere in line" counts a name given to any of the solver\'s moves; "game names it" is the game\'s own rule for naming a chance.');
  md.push('');
  md.push('| Guava pattern | Lichess theme | Puzzles with theme | Recall, first move | Recall, anywhere in line | Game names it | Precision, first move |');
  md.push('|---|---|---|---|---|---|---|');
  S.themes = {};
  Object.keys(MAP).forEach(function (c) {
    var has = function (p) { return MAP[c].some(function (t) { return p.themes.indexOf(t) >= 0; }); };
    var withT = pz.filter(has), labelled = pz.filter(function (p) { return p.first === c; });
    var r1 = withT.filter(function (p) { return p.first === c; }).length, rl = withT.filter(function (p) { return p.line.indexOf(c) >= 0; }).length;
    var fl = withT.filter(function (p) { return p.flagged === c; }).length, pr = labelled.filter(has).length;
    // what Guava calls puzzles with this theme instead
    var instead = {}; withT.forEach(function (p) { if (p.first !== c) instead[p.first || 'nothing'] = (instead[p.first || 'nothing'] || 0) + 1; });
    S.themes[c] = { theme: MAP[c].join('/'), n: withT.length, recallFirst: r1 / withT.length, recallLine: rl / withT.length, gameNames: fl / withT.length, labelled: labelled.length, precision: pr / labelled.length, instead: instead };
    md.push('| ' + c + ' | ' + MAP[c].join(', ') + ' | ' + withT.length + ' | ' + pct(r1, withT.length) + ' | ' + pct(rl, withT.length) + ' | ' + pct(fl, withT.length) + ' | ' + pct(pr, labelled.length) + ' (' + labelled.length + ') |');
  });
  md.push('');
  md.push('What Guava calls each theme\'s puzzles when it gets the name wrong (first move, top 3):');
  md.push('');
  Object.keys(S.themes).forEach(function (c) {
    var ins = S.themes[c].instead, ks = Object.keys(ins).sort(function (a, b) { return ins[b] - ins[a]; }).slice(0, 3);
    md.push('- ' + c + ': ' + ks.map(function (k) { return k + ' ' + ins[k]; }).join(', '));
  });
  var none = pz.filter(function (p) { return !p.first; }).length, trade = pz.filter(function (p) { return p.first === 'trade'; }).length;
  S.unnamed = none / pz.length;
  md.push('');
  md.push('Guava gives no name to ' + pct(none, pz.length) + ' of puzzle first moves, and calls ' + pct(trade, pz.length) + ' "a winning trade" (no Lichess theme matches that).');
}
console.log(md.join('\n'));
if (sfile) fs.writeFileSync(sfile, JSON.stringify(S, null, 1));
