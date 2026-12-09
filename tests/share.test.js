// Sharing a game as a link (D45): the code round-trips, stays short, and
// rejects anything malformed.
(function (root) {
  'use strict';
  var req = typeof require !== 'undefined';
  var E = req ? require('../web/engine.js') : root.ChessEngine;
  var S = req ? require('../web/share.js') : root.GuavaShare;
  var assert = req ? require('./assert.js') : root.assert;

  var GAME = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4 e5d4 c3d4 c5b4 c1d2 b4d2 b1d2 d7d5 e4d5 f6d5 d1b3 c6e7 e1g1 e8g8 f1e1 c7c6 d2e4 d8c7 e4c5 d5c3 b3c3 c8f5 c5e4 a8d8 c3c2 a7a6'.split(' ');

  // A game with every kind of move: castling both ways, en passant, all four promotions.
  function wildGame() {
    var pos = E.fromFEN(E.START_FEN), moves = [], seed = 7;
    function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }
    for (var i = 0; i < 300; i++) {
      var list = E.legalMoves(pos);
      if (!list.length || E.status(pos).over) break;
      var m = list[rnd(list.length)], u = E.toUCI(m);
      moves.push(u); pos = E.play(pos, u);
    }
    return moves;
  }

  var api = {
    'a game round-trips through the link code': function () {
      var g = { moves: GAME, player: E.BLACK, result: '1-0', reason: 'resign', ratings: GAME.map(function (u, k) { return k === 27 ? 'blunder' : k % 3 ? 'best' : null; }), name: 'Sam_1', at: 28 };
      var back = S.decode(S.encode(g));
      assert.equal(back.moves.join(' '), GAME.join(' '), 'moves');
      assert.equal(back.player, E.BLACK, 'player');
      assert.equal(back.result, '1-0'); assert.equal(back.reason, 'resign'); assert.equal(back.at, 28);
      assert.equal(back.name, 'Sam 1', 'underscores read as spaces');
      assert.equal(back.ratings[27], 'blunder'); assert.equal(back.ratings[1], 'best'); assert.equal(back.ratings[0], null);
    },
    'random long games round-trip, including big move indexes': function () {
      var moves = wildGame(), back = S.decode(S.encode({ moves: moves, player: E.WHITE }));
      assert.equal(back.moves.join(' '), moves.join(' '));
      assert.ok(back.result === null && back.at === null && back.name === '', 'optional fields empty');
      // Index ≥ 63 takes three characters: a position with many queens.
      var pos = E.fromFEN('Q6k/1Q6/2Q5/3Q4/4Q3/5Q2/6Q1/K7 w - - 0 1');
      var all = E.legalMoves(pos).map(E.toUCI).sort();
      assert.ok(all.length > 63, 'test position has > 63 moves');
      var fen = E.toFEN(pos), last = all[all.length - 1], code = S.encodeMoves([last], fen);
      assert.equal(code.length, 3, 'three characters for a big index');
      assert.equal(S.decodeMoves(code, fen)[0], last, 'and back');
    },
    'the link is short and the code never holds a name with odd characters': function () {
      var code = S.encode({ moves: GAME, player: E.WHITE, result: '0-1', reason: 'checkmate', name: '<b>Al"ex</b>' });
      assert.ok(code.length < GAME.length + 30, 'about one character a move (' + code.length + ')');
      assert.ok(/^[A-Za-z0-9_~.\-]+$/.test(code), 'URL-safe: ' + code);
      assert.equal(S.decode(code).name, 'bAlexb');
      assert.ok(S.url({ moves: GAME, player: E.WHITE }).indexOf('https://guavachess.com/replay#1~') === 0, 'url');
    },
    'malformed codes are refused, not half-read': function () {
      [null, '', '2~w~~~AA', '1~w~~~!!', '1~w~~~zzzz', '1~w~~~A~ssss', '1~w~~~_'].forEach(function (c) {
        assert.equal(S.decode(c), null, String(c));
      });
    },
    'headline and share text say who won in plain words': function () {
      var won = { moves: GAME.slice(0, 20), player: E.WHITE, result: '1-0', reason: 'checkmate', name: 'Sam', ratings: ['brilliant'] };
      assert.equal(S.headline(won).title, 'Sam beat Guava');
      assert.ok(/by checkmate · 10 moves · Sam played White/.test(S.headline(won).line), S.headline(won).line);
      assert.ok(/^Sam beat Guava in 10 moves with 1 brilliant move\./.test(S.shareText(won)), S.shareText(won));
      var lost = { moves: GAME, player: E.WHITE, result: '0-1', reason: 'resign' };
      assert.equal(S.headline(lost).title, 'Guava won');
      assert.ok(/by resignation/.test(S.headline(lost).line));
      assert.equal(S.headline({ moves: GAME, player: E.BLACK, result: '1/2-1/2', reason: 'repetition' }).title, 'Draw with Guava');
    },
    'only the player\'s own moves count in the summary': function () {
      var c = S.counts({ moves: GAME.slice(0, 4), player: E.BLACK, ratings: ['blunder', 'best', 'blunder', 'brilliant'] });
      assert.equal(c.best, 1); assert.equal(c.brilliant, 1); assert.equal(c.blunder, undefined);
    }
  };
  if (req) module.exports = api; else (root.TESTS = root.TESTS || {})['share.test.js'] = api;
})(typeof window !== 'undefined' ? window : this);
