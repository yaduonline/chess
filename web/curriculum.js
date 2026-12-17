/*
 * Guava Chess — the curriculum: everything the brain teaches (D32).
 *
 * One entry per skill a coach would teach, in the order coaches teach
 * them. Built from three standard courses and checked against them for
 * coverage (docs/CURRICULUM.md has the mapping and the review):
 *   - the Steps Method (Brunia & van Wijgerden), Steps 1-5 lesson lists
 *     (chess-steps.com; ratings per step after Studer: ≤800, ≤1400,
 *     ≤1600, ≤1750, ≤1900 over the board);
 *   - Yusupov, Build Up Your Chess 1 (24 chapters);
 *   - Lichess puzzle themes (lichess.org/training/themes).
 *
 * Fields
 *   id       stable key (concepts.js uses the same ids for detectors)
 *   name     what a player sees ("a fork")
 *   family   tactic | mate | defence | opening | strategy | endgame | skill
 *   phase    opening | middlegame | endgame | all
 *   step     Steps Method step where it is first taught (1-5)
 *   rating   start difficulty: the strength at which players find or follow
 *            it about half the time (Elo-like, our scale). From the step
 *            unless a live detector already had a tuned value. Guess.
 *   detect   how the game notices it in a player's moves:
 *              tactic  - concepts.js names the idea behind a winning move
 *              mate    - the search finds a forced mate, pattern named
 *              defence - the player's move allowed the opponent a tactic
 *              term    - an evaluation term (centre, structure, ...) lost
 *                        or gained against the best move (M9)
 *              ending  - an endgame recogniser grades the player's moves
 *              habit   - a pattern over many moves (time, resignations)
 *   practise how play gives chances: bait (opponent leaves a chance among
 *            human moves) | steer (opponent heads for positions where it
 *            matters) | none
 *   status   live (detected today) | M9 (next) | later
 *   covers   the broader entry this one is credited through until it
 *            gets its own detector (fork-knight counts as fork today)
 *
 * No DOM.
 */
(function (root) {
  'use strict';

  var C = [
    // ---------- tactics: winning material ----------
    { id: 'hanging', name: 'a loose piece', family: 'tactic', phase: 'all', step: 1, rating: 500, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'trade', name: 'a winning trade', family: 'tactic', phase: 'all', step: 1, rating: 800, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'counting', name: 'more attackers than defenders', family: 'tactic', phase: 'all', step: 1, rating: 850, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'fork', name: 'a fork', family: 'tactic', phase: 'middlegame', step: 1, rating: 900, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'fork-queen', name: 'a queen double attack', family: 'tactic', phase: 'middlegame', step: 2, rating: 950, detect: 'tactic', practise: 'bait', status: 'M9', covers: 'fork' },
    { id: 'fork-knight', name: 'a knight fork', family: 'tactic', phase: 'middlegame', step: 2, rating: 950, detect: 'tactic', practise: 'bait', status: 'M9', covers: 'fork' },
    { id: 'fork-pawn', name: 'a pawn fork', family: 'tactic', phase: 'opening', step: 2, rating: 850, detect: 'tactic', practise: 'bait', status: 'M9', covers: 'fork' },
    { id: 'pin', name: 'a pin', family: 'tactic', phase: 'middlegame', step: 2, rating: 1100, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'discovered', name: 'a discovered attack', family: 'tactic', phase: 'middlegame', step: 2, rating: 1300, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'remove-defender', name: 'removing the defender', family: 'tactic', phase: 'middlegame', step: 2, rating: 1200, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'skewer', name: 'a skewer', family: 'tactic', phase: 'middlegame', step: 3, rating: 1200, detect: 'tactic', practise: 'bait', status: 'live' },
    { id: 'attack-pinned', name: 'attacking a pinned piece', family: 'tactic', phase: 'middlegame', step: 3, rating: 1250, detect: 'tactic', practise: 'bait', status: 'M9', covers: 'pin' },
    { id: 'double-check', name: 'a discovered or double check', family: 'tactic', phase: 'middlegame', step: 3, rating: 1350, detect: 'tactic', practise: 'bait', status: 'M9', covers: 'discovered' },
    { id: 'xray', name: 'an x-ray', family: 'tactic', phase: 'middlegame', step: 3, rating: 1500, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'intermezzo', name: 'an in-between move', family: 'tactic', phase: 'middlegame', step: 3, rating: 1450, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'blocking', name: 'blocking a line', family: 'tactic', phase: 'middlegame', step: 4, rating: 1600, detect: 'tactic', practise: 'bait', status: 'later' },
    { id: 'promotion', name: 'a promotion trick', family: 'tactic', phase: 'endgame', step: 3, rating: 1200, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'trapped', name: 'a trapped piece', family: 'tactic', phase: 'middlegame', step: 4, rating: 1350, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'deflection', name: 'a deflection', family: 'tactic', phase: 'middlegame', step: 4, rating: 1550, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'attraction', name: 'luring a piece', family: 'tactic', phase: 'middlegame', step: 4, rating: 1550, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'interference', name: 'an interference', family: 'tactic', phase: 'middlegame', step: 4, rating: 1650, detect: 'tactic', practise: 'bait', status: 'later' },
    { id: 'clearance', name: 'a clearance', family: 'tactic', phase: 'middlegame', step: 4, rating: 1650, detect: 'tactic', practise: 'bait', status: 'later' },
    { id: 'overload', name: 'an overloaded defender', family: 'tactic', phase: 'middlegame', step: 4, rating: 1550, detect: 'tactic', practise: 'bait', status: 'M9' },
    { id: 'breakthrough', name: 'a pawn breakthrough', family: 'tactic', phase: 'endgame', step: 5, rating: 1700, detect: 'tactic', practise: 'steer', status: 'later' },
    { id: 'quiet-move', name: 'a quiet winning move', family: 'tactic', phase: 'middlegame', step: 5, rating: 1800, detect: 'tactic', practise: 'bait', status: 'later' },

    // ---------- mates ----------
    { id: 'mate', name: 'checkmate', family: 'mate', phase: 'all', step: 1, rating: 700, detect: 'mate', practise: 'bait', status: 'live' },
    { id: 'mate-1', name: 'mate in one', family: 'mate', phase: 'all', step: 1, rating: 600, detect: 'mate', practise: 'bait', status: 'M9', covers: 'mate' },
    { id: 'backrank', name: 'a back-rank mate', family: 'mate', phase: 'middlegame', step: 1, rating: 1000, detect: 'mate', practise: 'bait', status: 'live' },
    { id: 'mate-2', name: 'mate in two', family: 'mate', phase: 'middlegame', step: 2, rating: 1150, detect: 'mate', practise: 'bait', status: 'M9', covers: 'mate' },
    { id: 'mate-patterns', name: 'a classic mating pattern', family: 'mate', phase: 'middlegame', step: 2, rating: 1250, detect: 'mate', practise: 'bait', status: 'M9', covers: 'mate' },
    { id: 'smothered', name: 'a smothered mate', family: 'mate', phase: 'middlegame', step: 3, rating: 1350, detect: 'mate', practise: 'bait', status: 'M9', covers: 'mate' },
    { id: 'mate-access', name: 'opening a line to mate', family: 'mate', phase: 'middlegame', step: 3, rating: 1450, detect: 'mate', practise: 'bait', status: 'M9', covers: 'mate' },
    { id: 'f7-attack', name: 'attacking f7 (f2)', family: 'mate', phase: 'opening', step: 3, rating: 800, detect: 'tactic', practise: 'steer', status: 'M9' },
    { id: 'king-attack', name: 'attacking the castled king', family: 'mate', phase: 'middlegame', step: 4, rating: 1500, detect: 'term', practise: 'steer', status: 'later' },
    { id: 'king-centre', name: 'using a lead in development against an uncastled king', family: 'mate', phase: 'opening', step: 5, rating: 1500, detect: 'term', practise: 'steer', status: 'later' },

    // ---------- defence and awareness ----------
    { id: 'blunder-check', name: 'not walking into tactics', family: 'defence', phase: 'all', step: 1, rating: 700, detect: 'defence', practise: 'steer', status: 'live' },
    { id: 'defend-mate', name: 'defending against mate', family: 'defence', phase: 'all', step: 1, rating: 800, detect: 'defence', practise: 'steer', status: 'live' },
    { id: 'threats', name: "seeing your opponent's threat", family: 'defence', phase: 'all', step: 3, rating: 1100, detect: 'defence', practise: 'steer', status: 'live' },
    { id: 'defend-double', name: 'defending against a double attack', family: 'defence', phase: 'middlegame', step: 3, rating: 1150, detect: 'defence', practise: 'steer', status: 'live' },
    { id: 'defend-pin', name: 'defending against a pin', family: 'defence', phase: 'middlegame', step: 3, rating: 1200, detect: 'defence', practise: 'steer', status: 'live' },
    { id: 'avoid-stalemate', name: 'winning without stalemating', family: 'defence', phase: 'endgame', step: 1, rating: 750, detect: 'ending', practise: 'steer', status: 'M9' },
    { id: 'draw-save', name: 'saving a lost game: stalemate, perpetual check', family: 'defence', phase: 'endgame', step: 2, rating: 1200, detect: 'tactic', practise: 'none', status: 'later' },

    // ---------- opening principles ----------
    { id: 'centre', name: 'fighting for the centre', family: 'opening', phase: 'opening', step: 2, rating: 700, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'develop', name: 'developing knights and bishops', family: 'opening', phase: 'opening', step: 2, rating: 750, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'castle', name: 'castling early', family: 'opening', phase: 'opening', step: 1, rating: 700, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'early-queen', name: 'not bringing the queen out early', family: 'opening', phase: 'opening', step: 2, rating: 800, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'tempo', name: 'not moving a piece twice in the opening', family: 'opening', phase: 'opening', step: 3, rating: 1000, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'gambit', name: 'material against development (gambits)', family: 'opening', phase: 'opening', step: 5, rating: 1400, detect: 'term', practise: 'steer', status: 'later' },

    // ---------- middlegame strategy ----------
    { id: 'activity', name: 'active pieces', family: 'strategy', phase: 'middlegame', step: 2, rating: 1000, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'centralise', name: 'centralising pieces', family: 'strategy', phase: 'middlegame', step: 2, rating: 1000, detect: 'term', practise: 'steer', status: 'M9', covers: 'activity' },
    { id: 'king-safety', name: "keeping your king's shelter", family: 'strategy', phase: 'middlegame', step: 3, rating: 1100, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'convert', name: 'converting a winning position', family: 'strategy', phase: 'all', step: 4, rating: 1200, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'pawn-weakness', name: 'avoiding doubled, isolated and backward pawns', family: 'strategy', phase: 'middlegame', step: 4, rating: 1300, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'passed-pawn', name: 'making and pushing a passed pawn', family: 'strategy', phase: 'endgame', step: 1, rating: 1000, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'open-file', name: 'rooks on open files', family: 'strategy', phase: 'middlegame', step: 5, rating: 1300, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'seventh', name: 'a rook on the seventh rank', family: 'strategy', phase: 'middlegame', step: 4, rating: 1400, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'outpost', name: 'strong squares, outposts and weak points', family: 'strategy', phase: 'middlegame', step: 5, rating: 1500, detect: 'term', practise: 'steer', status: 'M9' },
    { id: 'mini-plan', name: 'improving your worst piece', family: 'strategy', phase: 'middlegame', step: 3, rating: 1400, detect: 'term', practise: 'none', status: 'later' },
    { id: 'bishops', name: 'good and bad bishops, the bishop pair', family: 'strategy', phase: 'middlegame', step: 5, rating: 1600, detect: 'term', practise: 'steer', status: 'later' },
    { id: 'space', name: 'gaining space', family: 'strategy', phase: 'middlegame', step: 5, rating: 1700, detect: 'term', practise: 'steer', status: 'later' },

    // ---------- endgames ----------
    { id: 'mate-kq', name: 'mating with king and queen', family: 'endgame', phase: 'endgame', step: 1, rating: 700, detect: 'ending', practise: 'steer', status: 'live' },
    { id: 'mate-kr', name: 'mating with king and rook', family: 'endgame', phase: 'endgame', step: 2, rating: 950, detect: 'ending', practise: 'steer', status: 'live' },
    { id: 'king-active', name: 'an active king in the endgame', family: 'endgame', phase: 'endgame', step: 2, rating: 1000, detect: 'term', practise: 'steer', status: 'live' },
    { id: 'square', name: 'the square of the pawn', family: 'endgame', phase: 'endgame', step: 3, rating: 1100, detect: 'ending', practise: 'steer', status: 'M9' },
    { id: 'pawn-race', name: 'pawn races', family: 'endgame', phase: 'endgame', step: 5, rating: 1300, detect: 'ending', practise: 'steer', status: 'later' },
    { id: 'opposition', name: 'the opposition and key squares', family: 'endgame', phase: 'endgame', step: 3, rating: 1300, detect: 'ending', practise: 'steer', status: 'M9' },
    { id: 'rook-pawn', name: 'rook-pawn and wrong-bishop draws', family: 'endgame', phase: 'endgame', step: 3, rating: 1500, detect: 'ending', practise: 'steer', status: 'later' },
    { id: 'queen-pawn', name: 'queen against a pawn', family: 'endgame', phase: 'endgame', step: 4, rating: 1500, detect: 'ending', practise: 'steer', status: 'later' },
    { id: 'rook-pawn-ending', name: 'rook against a pawn', family: 'endgame', phase: 'endgame', step: 5, rating: 1600, detect: 'ending', practise: 'steer', status: 'later' },
    { id: 'rook-endings', name: 'basic rook endings (rook behind the passed pawn)', family: 'endgame', phase: 'endgame', step: 5, rating: 1600, detect: 'ending', practise: 'steer', status: 'later' },
    { id: 'zugzwang', name: 'zugzwang', family: 'endgame', phase: 'endgame', step: 5, rating: 1700, detect: 'ending', practise: 'steer', status: 'later' },

    // ---------- skills over many moves ----------
    { id: 'calculation', name: 'calculating forcing lines and combinations', family: 'skill', phase: 'middlegame', step: 4, rating: 1400, detect: 'tactic', practise: 'bait', status: 'later' },
    { id: 'resilience', name: 'fighting on in worse positions', family: 'skill', phase: 'all', step: 1, rating: 800, detect: 'habit', practise: 'steer', status: 'later' },
    { id: 'time', name: 'using your time', family: 'skill', phase: 'all', step: 3, rating: 1000, detect: 'habit', practise: 'none', status: 'later' }
  ];

  var byId = {};
  C.forEach(function (c) { byId[c.id] = c; });

  // The catalogue the shortlist draws from: live entries the opponent can
  // create chances for (practise 'bait'), as { id: { rating, label } } like
  // concepts.js CONCEPTS. Live entries it can only watch (principles,
  // defence; D34) are rated and reported but not shortlisted yet.
  function live(detectors) {
    var out = {};
    C.forEach(function (c) {
      if (c.status === 'live' && c.practise === 'bait' && (!detectors || detectors[c.id])) out[c.id] = { rating: c.rating, label: c.name };
    });
    return out;
  }
  // Every entry the game rates today.
  function tracked() { return C.filter(function (c) { return c.status === 'live'; }); }

  var api = { ITEMS: C, byId: byId, live: live, tracked: tracked, FAMILIES: ['tactic', 'mate', 'defence', 'opening', 'strategy', 'endgame', 'skill'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessCurriculum = api;
})(typeof self !== 'undefined' ? self : this);
