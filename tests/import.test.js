// Importing games from other sites (D51): PGN reading, who is "you",
// filters and ids, judging into records, and how the profile learns.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var L = req ? require('../web/learner.js') : root.ChessLearner;
  var R = req ? require('../web/records.js') : root.ChessRecords;
  var I = req ? require('../web/import.js') : root.ChessImport;
  var Rep = req ? require('../web/report.js') : root.ChessReport;
  var assert = req ? require('./assert.js') : root.assert;

  // As Lichess exports it.
  var LICHESS = [
    '[Event "Rated Blitz game"]',
    '[Site "https://lichess.org/AbCdEfGh"]',
    '[Date "2024.11.03"]',
    '[White "Ana"]',
    '[Black "bob99"]',
    '[Result "1-0"]',
    '[UTCDate "2024.11.03"]',
    '[UTCTime "18:20:05"]',
    '[WhiteElo "1210"]',
    '[BlackElo "1185"]',
    '[TimeControl "300+3"]',
    '[Variant "Standard"]',
    '',
    '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6',
    '8. Be2 h6 9. Nf3 e4 10. Ne5 Bd6 11. d4 Qc7 12. Bd2 1-0',
    ''
  ].join('\n');

  // As Chess.com exports it: clocks in comments, Link not Site, 0-0.
  var CHESSCOM = [
    '[Event "Live Chess"]',
    '[Site "Chess.com"]',
    '[Date "2024.10.01"]',
    '[White "Carla"]',
    '[Black "ana"]',
    '[Result "0-1"]',
    '[TimeControl "600"]',
    '[EndDate "2024.10.01"]',
    '[EndTime "9:15:00"]',
    '[Link "https://www.chess.com/game/live/123456789"]',
    '',
    '1. d4 {[%clk 0:09:58.1]} 1... d5 {[%clk 0:09:57]} 2. c4 {[%clk 0:09:50]} 2... e6',
    '3. Nc3 Nf6 4. Bg5 Be7 5. e3 0-0 6. Nf3 Nbd7 7. Rc1 c6 8. Bd3 dxc4 9. Bxc4 Nd5',
    '10. Bxe7 Qxe7 0-1'
  ].join('\n');

  // Hand-written: variations, NAGs, a comment, over-specified SAN, no date.
  var HANDMADE = [
    '[White "ana"]',
    '[Black "Dan"]',
    '[Result "1/2-1/2"]',
    '',
    '1. e4 $1 e5 (1... c5 2. Nf3) 2. Ngf3 {knights first} Nc6 3. Bb5 a6 4. Ba4 Nf6',
    '5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 1/2-1/2'
  ].join('\n');

  var BULLET = '[Site "https://lichess.org/Zz00Zz00"]\n[White "Ana"]\n[Black "x"]\n[TimeControl "60+0"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Na5 6. Bb5+ c6 7. dxc6 bxc6 8. Be2 h6 0-1\n';
  var VARIANT = '[Variant "Chess960"]\n[White "Ana"]\n[Black "x"]\n[FEN "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"]\n[SetUp "1"]\n\n9. g3 1-0\n';

  var FAST = { nodes: 2000, depth: 2, replyNodes: 500, replyDepth: 1 };

  var tests = {
    'reads Lichess and Chess.com PGN, with comments, variations and NAGs': function () {
      var g = I.parse(LICHESS + '\n' + CHESSCOM + '\n\n' + HANDMADE);
      assert.equal(g.length, 3, 'three games');
      g.forEach(function (x) { assert.equal(x.error, null, 'no error'); });
      assert.equal(g[0].moves.length, 23);
      assert.equal(g[0].moves[0], 'e2e4');
      assert.equal(g[1].moves.length, 20);
      assert.ok(g[1].moves.indexOf('e8g8') >= 0, '0-0 read as castling');
      assert.equal(g[2].moves[2], 'g1f3', 'over-specified Ngf3 still read');
      assert.equal(g[2].moves[3], 'b8c6', 'variation skipped');
      assert.equal(g[2].moves.length, 20);
    },
    'lenient SAN: promotion without "=" and long castling': function () {
      var pos = E.fromFEN('8/4P3/8/8/8/8/k7/4K2R w K - 0 1');
      assert.equal(E.toUCI(I.sanMove(pos, 'e8Q')), 'e7e8q');
      assert.equal(E.toUCI(I.sanMove(pos, 'e8=N+')), 'e7e8n');
      var p2 = E.fromFEN('r3k3/8/8/8/8/8/8/R3K3 b q - 0 1');
      assert.equal(E.toUCI(I.sanMove(p2, '0-0-0')), 'e8c8');
      assert.equal(I.sanMove(p2, 'Nf3'), null);
    },
    'a bad move stops the game but keeps the moves before it': function () {
      var g = I.parse('[White "a"]\n\n1. e4 e5 2. Ke3 Nc6 *')[0];
      assert.equal(g.moves.length, 2);
      assert.ok(/move 2/.test(g.error), g.error);
    },
    'site, ids, date and time control from the tags': function () {
      var g = I.parse(LICHESS + '\n' + CHESSCOM);
      var a = I.info(g[0]), b = I.info(g[1]);
      assert.equal(a.site, 'lichess'); assert.equal(a.gid, 'AbCdEfGh');
      assert.equal(a.ended, Date.UTC(2024, 10, 3, 18, 20, 5));
      assert.equal(a.base, 300); assert.equal(a.inc, 3); assert.equal(a.whiteElo, 1210);
      assert.equal(b.site, 'chess.com'); assert.equal(b.gid, '123456789');
      assert.equal(b.ended, Date.UTC(2024, 9, 1, 9, 15, 0));
      assert.equal(I.idOf(g[0], a), 'xli-AbCdEfGh');
      assert.equal(I.idOf(g[1], b), 'xcc-123456789');
    },
    'the most frequent name is offered as you': function () {
      var n = I.names(I.parse(LICHESS + '\n' + CHESSCOM + '\n' + HANDMADE));
      assert.equal(n[0].name, 'Ana'); assert.equal(n[0].n, 3);
    },
    'prepare picks your side, skips bullet, variants, other people and duplicates': function () {
      var games = I.parse([LICHESS, CHESSCOM, HANDMADE, BULLET, VARIANT, LICHESS].join('\n\n'));
      var r = I.prepare(games, 'ANA', {});
      assert.equal(r.items.length, 3);
      assert.equal(r.items[0].player, E.WHITE); assert.equal(r.items[0].score, 1);
      assert.equal(r.items[1].player, E.BLACK); assert.equal(r.items[1].score, 1);
      assert.equal(r.items[2].score, 0.5);
      assert.equal(r.skipped.bullet, 1); assert.equal(r.skipped.variant, 1); assert.equal(r.skipped['already in'], 1);
      var again = I.prepare(games, 'ana', { 'xli-AbCdEfGh': 1 });
      assert.equal(again.items.length, 2, 'stored games are not imported twice');
      assert.equal(I.prepare(games, 'Carla', {}).items.length, 1);
    },
    'a pasted game without a site link gets the same id every time': function () {
      var a = I.prepare(I.parse(HANDMADE), 'ana', {}).items[0];
      var b = I.prepare(I.parse(HANDMADE.replace('{knights first}', '')), 'Ana', {}).items[0];
      assert.equal(a.id, b.id);
      assert.ok(/^xp-/.test(a.id));
    },
    'analyse makes a v1 record of your moves, marked external': function () {
      var item = I.prepare(I.parse(CHESSCOM), 'ana', {}).items[0];
      var calls = 0;
      var rec = I.analyse(item, 'pX', FAST, function () { calls++; });
      assert.equal(calls, item.moves.length);
      assert.equal(rec.v, R.V); assert.equal(rec.profile, 'pX'); assert.equal(rec.player, E.BLACK);
      assert.equal(rec.plies.length, 10, 'one entry per black move');
      rec.plies.forEach(function (x) { assert.equal(x.i % 2, 1, 'black moves only'); assert.ok(typeof x.loss === 'number' && x.bu); });
      assert.equal(rec.external.site, 'chess.com');
      assert.equal(I.opponentName(rec), 'Carla');
      assert.equal(rec.ended, Date.UTC(2024, 9, 1, 9, 15, 0));
      assert.ok(JSON.stringify(rec).length < 64 * 1024, 'fits the server record limit');
    },
    'an imported game teaches moves and patterns at half weight and leaves the flow dial alone': function () {
      var p = L.newProfile('Ana');
      p.edge = 120; p.results = [1, 0]; p.games = 2;
      var plies = [];
      for (var i = 0; i < 6; i++) plies.push({ i: i * 2, loss: 120, best: 30, of: 20, opp: i === 3 ? { concept: 'fork', difficulty: 900, found: true, gain: 300 } : undefined });
      var ext = { v: 1, id: 'xli-1', profile: p.id, ended: 1000, plies: plies, score: 0, abandoned: false, external: { site: 'lichess' }, met: [], shortlist: [] };
      var own = JSON.parse(JSON.stringify(ext)); delete own.external; own.id = 'g1';
      var a = R.apply(p, ext), b = R.apply(p, own);
      assert.equal(a.edge, 120, 'edge unchanged'); assert.equal(a.games, 2, 'games unchanged');
      assert.equal(a.results.length, 2, 'results unchanged'); assert.equal(a.imported, 1);
      assert.ok(a.strength < p.strength, 'sloppy moves lower the estimate');
      assert.ok(p.strength - a.strength < p.strength - b.strength, 'but less than the same game played here');
      // A chance alone (an only move tells the strength nothing).
      var one = [{ i: 0, loss: 0, best: 30, of: 1, opp: { concept: 'fork', difficulty: 900, found: true, gain: 300 } }];
      var e2 = { v: 1, id: 'xli-3', profile: p.id, ended: 1000, plies: one, score: 0, abandoned: false, external: { site: 'lichess' }, met: [], shortlist: [] };
      var o2 = { v: 1, id: 'g3', profile: p.id, ended: 1000, plies: one, score: 0, abandoned: false, met: [], shortlist: [] };
      var ka = R.apply(p, e2).concepts.fork.r - p.strength, kb = R.apply(p, o2).concepts.fork.r - p.strength;
      assert.ok(ka > 0 && ka < kb, 'pattern rating moves, by less: ' + ka + ' vs ' + kb);
      assert.equal(p.imported, undefined, 'input not changed');
    },
    'an imported game obeys the same per-game strength cap and chance filter as a game here': function () {
      var p = L.newProfile('Ana'), plies = [];
      for (var i = 0; i < 30; i++) plies.push({ i: i * 2, loss: 600, best: 30, of: 20 });
      // A chance in a lost position (best far below zero) does not count.
      plies.push({ i: 60, loss: 0, best: -2000, of: 20, bu: 'a2a3', opp: { concept: 'fork', difficulty: 900, found: true, gain: 300 } });
      var a = R.apply(p, { v: 1, id: 'xli-9', profile: p.id, ended: 1, plies: plies, external: { site: 'lichess' } });
      assert.ok(p.strength - a.strength <= L.DEFAULTS.gameStrengthCap, 'capped: ' + (p.strength - a.strength));
      assert.ok(!a.concepts.fork, 'a chance in a lost game is not counted');
    },
    'rebuild folds imported and own games in time order, the same in any order': function () {
      var p = L.newProfile('Ana'), recs = [];
      for (var n = 0; n < 6; n++) {
        var plies = [{ i: 0, loss: 20 * n, best: 10, of: 10 }, { i: 2, loss: 50, best: 10, of: 10 }];
        var r = { v: 1, id: 'r' + n, profile: p.id, ended: 100 + n, plies: plies, score: n % 2, abandoned: false, met: [], shortlist: [] };
        if (n % 2) r.external = { site: 'lichess' };
        recs.push(r);
      }
      var x = R.rebuild(R.identityOf(p), recs), y = R.rebuild(R.identityOf(p), recs.slice().reverse());
      assert.equal(JSON.stringify(x), JSON.stringify(y));
      assert.equal(x.imported, 3); assert.equal(x.games, 3);
    },
    'the report names the brain\'s last own game, not an imported one': function () {
      var p = L.newProfile('Ana');
      var own = { v: 1, id: 'g1', profile: p.id, ended: 100, start: E.START_FEN, moves: ['e2e4'], player: 0, plies: [], shortlist: ['fork'], why: {}, met: [], score: 1, abandoned: false };
      var ext = { v: 1, id: 'xli-2', profile: p.id, ended: 200, start: E.START_FEN, moves: ['e2e4'], player: 0, plies: [], shortlist: [], met: [], score: 0, abandoned: false, external: { site: 'lichess', white: 'Ana', black: 'Bo' } };
      var rep = Rep.build(p, [own, ext]);
      assert.equal(rep.working.length, 1);
      assert.equal(rep.evidence[0].external.site, 'lichess');
      assert.equal(rep.games, 2); assert.equal(rep.imported, 1);
    },
    'site URLs and Chess.com archives': function () {
      assert.ok(/^https:\/\/lichess\.org\/api\/games\/user\/Ana%20B\?max=30&perfType=blitz,rapid,classical,correspondence/.test(I.lichessUrl('Ana B')));
      assert.equal(I.chesscomArchivesUrl('Ana'), 'https://api.chess.com/pub/player/ana/games/archives');
      var months = I.chesscomMonths({ archives: ['a/2024/01', 'a/2024/02', 'a/2024/03'] }, 2);
      assert.equal(months.join(), 'a/2024/03,a/2024/02');
      var pg = I.chesscomPgns({ games: [{ pgn: 'A', end_time: 1, rules: 'chess' }, { pgn: 'B', end_time: 3, rules: 'chess960' }, { pgn: 'C', end_time: 2, rules: 'chess' }] });
      assert.equal(pg.join(), 'C,A');
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = tests;
  else (root.TESTS = root.TESTS || {})['import.test.js'] = tests;
})(typeof window !== 'undefined' ? window : this);
