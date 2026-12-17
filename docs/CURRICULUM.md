# The curriculum (v1, settled 2026-12-08)

Everything the brain teaches, in one list. The game is still "just play":
nobody sees this list as lessons. It is what the brain watches for in the
player's moves, rates the player on, and creates chances for (DECISIONS
D26, D31, D32). The data lives in `web/curriculum.js`; this page explains
where it came from and checks it against the standard courses.

## How it was built

1. **Sources.** Three courses that coaches actually use, chosen because
   together they cover tactics, strategy and endgames from first moves to
   club level:
   - **The Steps Method** (Brunia & van Wijgerden), Steps 1–5 manual
     lessons, as listed on chess-steps.com. Players finishing Step 1–5
     play at roughly ≤800, ≤1400, ≤1600, ≤1750, ≤1900 (Noel Studer's
     estimate, lichess.org blog). This sets each entry's `step` and the
     starting `rating`.
   - **Yusupov, Build Up Your Chess 1: The Fundamentals** (24 chapters,
     table of contents from the New in Chess excerpt). Aimed at players
     under 1500; a second opinion on order and on strategy.
   - **Lichess puzzle themes** (lichess.org/training/themes). The vocabulary
     millions of players already know, and the names the game uses.
2. **Draft.** One entry per skill a coach would teach. Rules lessons
   (board, moves, notation, en passant) are not entries: the game enforces
   the rules and the How to play page explains them.
3. **Coverage review.** Every source topic below is mapped to an entry or
   excluded with a reason. Gaps found in the review were added (round 2).
4. **Settled.** v1 = 74 entries in 7 families. 18 are live (8 tactics since M2, 10 principles and defence
   since M9 part 1, D34), 35 are next (M9), 21 later. Changes after this go through a decision entry.
   D71 (2026-12-17) made 4 more live: convert (renamed "converting a winning position"), mate-kq, mate-kr, king-active: 22 live, 31 next.

## What each field means

- **detect**: how the game notices the skill in a player's own moves.
  `tactic` and `mate`: the search finds a winning or mating move and
  `concepts.js` names the idea. `defence`: the player's move let the
  opponent have a tactic. `term`: a named part of the evaluation (centre,
  development, king safety, pawn structure, activity...) gained or lost
  against the best move (M9). `ending`: an endgame recogniser. `habit`: a
  pattern over many moves or games.
- **practise**: how play creates chances. `bait`: the opponent picks, from
  human-plausible moves, one that leaves the chance (D26). `steer`: the
  opponent heads for positions where the skill matters (an endgame, an
  open file) without giving anything away. `none`: noticed and reported,
  not created.
- **rating**: the strength at which players get it right about half the
  time. Starts from the step; the player's own record moves it (learner.js).
- **status**: `live` (detected and practised now), `M9`, `later`.

## Round 2 changes from the review

- Added *winning without stalemating* (Steps 1 "Draw", Yusupov 17): the
  most common way beginners throw away won games.
- Added *blocking a line* (Steps 4 "Blocking"), *rook against a pawn*
  (Steps 5, Yusupov 16 neighbour).
- Widened *outposts* to include weak points (Yusupov 20), *calculation* to
  combinations (Yusupov 15, 18; Lichess sacrifice), *king in the centre* to
  using a lead in development (Steps 4 "Opening advantage", Steps 5
  "Material and time").
- *Fighting on in worse positions* moved from live to later: no detector
  exists yet, and a live entry must be detectable.

## The curriculum

### Tactics

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| hanging | a loose piece | 1 | 500 | tactic | bait | live |
| trade | a winning trade | 1 | 800 | tactic | bait | live |
| counting | more attackers than defenders | 1 | 850 | tactic | bait | M9 |
| fork | a fork | 1 | 900 | tactic | bait | live |
| fork-queen | a queen double attack (counts as fork until split) | 2 | 950 | tactic | bait | M9 |
| fork-knight | a knight fork (counts as fork until split) | 2 | 950 | tactic | bait | M9 |
| fork-pawn | a pawn fork (counts as fork until split) | 2 | 850 | tactic | bait | M9 |
| pin | a pin | 2 | 1100 | tactic | bait | live |
| discovered | a discovered attack | 2 | 1300 | tactic | bait | live |
| remove-defender | removing the defender | 2 | 1200 | tactic | bait | M9 |
| skewer | a skewer | 3 | 1200 | tactic | bait | live |
| attack-pinned | attacking a pinned piece (counts as pin until split) | 3 | 1250 | tactic | bait | M9 |
| double-check | a discovered or double check (counts as discovered until split) | 3 | 1350 | tactic | bait | M9 |
| xray | an x-ray | 3 | 1500 | tactic | bait | M9 |
| intermezzo | an in-between move | 3 | 1450 | tactic | bait | M9 |
| blocking | blocking a line | 4 | 1600 | tactic | bait | later |
| promotion | a promotion trick | 3 | 1200 | tactic | bait | M9 |
| trapped | a trapped piece | 4 | 1350 | tactic | bait | M9 |
| deflection | a deflection | 4 | 1550 | tactic | bait | M9 |
| attraction | luring a piece | 4 | 1550 | tactic | bait | M9 |
| interference | an interference | 4 | 1650 | tactic | bait | later |
| clearance | a clearance | 4 | 1650 | tactic | bait | later |
| overload | an overloaded defender | 4 | 1550 | tactic | bait | M9 |
| breakthrough | a pawn breakthrough | 5 | 1700 | tactic | steer | later |
| quiet-move | a quiet winning move | 5 | 1800 | tactic | bait | later |

### Mates and attack

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| mate | checkmate | 1 | 700 | mate | bait | live |
| mate-1 | mate in one (counts as mate until split) | 1 | 600 | mate | bait | M9 |
| backrank | a back-rank mate | 1 | 1000 | mate | bait | live |
| mate-2 | mate in two (counts as mate until split) | 2 | 1150 | mate | bait | M9 |
| mate-patterns | a classic mating pattern (counts as mate until split) | 2 | 1250 | mate | bait | M9 |
| smothered | a smothered mate (counts as mate until split) | 3 | 1350 | mate | bait | M9 |
| mate-access | opening a line to mate (counts as mate until split) | 3 | 1450 | mate | bait | M9 |
| f7-attack | attacking f7 (f2) | 3 | 800 | tactic | steer | M9 |
| king-attack | attacking the castled king | 4 | 1500 | term | steer | later |
| king-centre | using a lead in development against an uncastled king | 5 | 1500 | term | steer | later |

### Defence and awareness

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| blunder-check | not walking into tactics | 1 | 700 | defence | steer | live |
| defend-mate | defending against mate | 1 | 800 | defence | steer | live |
| threats | seeing your opponent's threat | 3 | 1100 | defence | steer | live |
| defend-double | defending against a double attack | 3 | 1150 | defence | steer | live |
| defend-pin | defending against a pin | 3 | 1200 | defence | steer | live |
| avoid-stalemate | winning without stalemating | 1 | 750 | ending | steer | M9 |
| draw-save | saving a lost game: stalemate, perpetual check | 2 | 1200 | tactic | none | later |

### Opening principles

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| centre | fighting for the centre | 2 | 700 | term | steer | live |
| develop | developing knights and bishops | 2 | 750 | term | steer | live |
| castle | castling early | 1 | 700 | term | steer | live |
| early-queen | not bringing the queen out early | 2 | 800 | term | steer | live |
| tempo | not moving a piece twice in the opening | 3 | 1000 | term | steer | live |
| gambit | material against development (gambits) | 5 | 1400 | term | steer | later |

### Middlegame strategy

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| activity | active pieces | 2 | 1000 | term | steer | M9 |
| centralise | centralising pieces (counts as activity until split) | 2 | 1000 | term | steer | M9 |
| king-safety | keeping your king's shelter | 3 | 1100 | term | steer | M9 |
| convert | converting a winning position | 4 | 1200 | term | steer | live |
| pawn-weakness | avoiding doubled, isolated and backward pawns | 4 | 1300 | term | steer | M9 |
| passed-pawn | making and pushing a passed pawn | 1 | 1000 | term | steer | M9 |
| open-file | rooks on open files | 5 | 1300 | term | steer | M9 |
| seventh | a rook on the seventh rank | 4 | 1400 | term | steer | M9 |
| outpost | strong squares, outposts and weak points | 5 | 1500 | term | steer | M9 |
| mini-plan | improving your worst piece | 3 | 1400 | term | none | later |
| bishops | good and bad bishops, the bishop pair | 5 | 1600 | term | steer | later |
| space | gaining space | 5 | 1700 | term | steer | later |

### Endgames

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| mate-kq | mating with king and queen | 1 | 700 | ending | steer | live |
| mate-kr | mating with king and rook | 2 | 950 | ending | steer | live |
| king-active | an active king in the endgame | 2 | 1000 | term | steer | live |
| square | the square of the pawn | 3 | 1100 | ending | steer | M9 |
| pawn-race | pawn races | 5 | 1300 | ending | steer | later |
| opposition | the opposition and key squares | 3 | 1300 | ending | steer | M9 |
| rook-pawn | rook-pawn and wrong-bishop draws | 3 | 1500 | ending | steer | later |
| queen-pawn | queen against a pawn | 4 | 1500 | ending | steer | later |
| rook-pawn-ending | rook against a pawn | 5 | 1600 | ending | steer | later |
| rook-endings | basic rook endings (rook behind the passed pawn) | 5 | 1600 | ending | steer | later |
| zugzwang | zugzwang | 5 | 1700 | ending | steer | later |

### Skills over many moves

| id | what the player sees | step | start rating | detected by | practised by | status |
|---|---|---|---|---|---|---|
| calculation | calculating forcing lines and combinations | 4 | 1400 | tactic | bait | later |
| resilience | fighting on in worse positions | 1 | 800 | habit | steer | later |
| time | using your time | 3 | 1000 | habit | none | later |

## Coverage review

### Steps Method

| Step | Lesson | Entry |
|---|---|---|
| 1 | Board and pieces; Moves of the pieces; The pawn; Taking en passant; The notation | rules: the game enforces them (excluded) |
| 1 | Attack and capture | hanging |
| 1 | Defending | blunder-check |
| 1 | Check and getting out of check | rules + defend-mate |
| 1 | Mate (1), Mate (2) | mate-1, mate |
| 1 | Castling | castle |
| 1 | Profitable exchange | trade |
| 1 | Twofold attack | fork |
| 1 | Draw | avoid-stalemate, draw-save |
| 1 | Mating with the queen | mate-kq |
| 2 | Activity of pieces | activity |
| 2 | Double attack: queen (1), (2) | fork-queen |
| 2 | The pin | pin |
| 2 | Eliminating the defence | remove-defender |
| 2 | The 3 golden rules | centre, develop, castle |
| 2 | Mate in two | mate-2 |
| 2 | Double attack: knight | fork-knight |
| 2 | Mating with the rook | mate-kr |
| 2 | Double attack: RBQK | fork, fork-pawn |
| 2 | Discovered attack | discovered |
| 2 | Defending against mate | defend-mate |
| 2 | Short notation | excluded (notation) |
| 3 | Completing the opening; The opening | develop, castle, tempo, early-queen |
| 3 | Discovered and double check | double-check |
| 3 | Attack on a pinned piece; Pinned pieces | attack-pinned |
| 3 | Mate through access | mate-access |
| 3 | The square of the pawn | square |
| 3 | Eliminating the defence | remove-defender |
| 3 | Defending against a double attack | defend-double |
| 3 | Mini plan | mini-plan |
| 3 | Draw | draw-save |
| 3 | X-ray | xray |
| 3 | Defending against a pin | defend-pin |
| 3 | Mobility | activity, trapped |
| 3 | Key squares (1), (2) | opposition |
| 3 | Threats | threats |
| 4 | Opening advantage | king-centre |
| 4 | Interfering | interference |
| 4 | Luring; The pin: luring; The magnet | attraction, king-attack |
| 4 | Blocking | blocking |
| 4 | Thinking ahead | calculation, threats |
| 4 | The passed pawn | passed-pawn |
| 4 | Eliminating the defence | remove-defender, overload |
| 4 | Weak pawns | pawn-weakness |
| 4 | Material advantage | convert |
| 4 | Chasing and targeting | trapped |
| 4 | Attack on the king | king-attack |
| 4 | Seventh rank | seventh |
| 4 | Endgame strategy | king-active, passed-pawn |
| 4 | Clearing | clearance |
| 4 | Queen against pawn | queen-pawn |
| 5 | Material and time | gambit, king-centre |
| 5 | Mate | mate-patterns, smothered |
| 5 | Breakthrough | breakthrough |
| 5 | Using pawns | space, pawn-weakness |
| 5 | Pawn race | pawn-race |
| 5 | Seventh rank | seventh |
| 5 | Discovered attack; Pin | discovered, pin, deflection |
| 5 | The opening | centre, develop, gambit |
| 5 | Rook against pawn | rook-pawn-ending |
| 5 | Strong square | outpost |
| 5 | Defending | threats, defend-double, defend-pin |
| 5 | Rook endings | rook-endings |
| 5 | Attack on the king | king-attack |
| 5 | Open file | open-file |
| 5 | Draw | draw-save, rook-pawn |

### Yusupov, Build Up Your Chess 1

| Ch. | Title | Entry |
|---|---|---|
| 1, 2 | Mating motifs | mate-patterns, backrank |
| 3 | Basic opening principles | centre, develop, castle, early-queen, tempo |
| 4 | Simple pawn endings | square, opposition, king-active |
| 5 | Double check | double-check |
| 6 | The value of the pieces | trade, counting |
| 7 | The discovered attack | discovered |
| 8 | Centralizing the pieces | centralise |
| 9 | Mate in two moves | mate-2 |
| 10 | The opposition | opposition |
| 11 | The pin | pin, attack-pinned |
| 12 | The double attack | fork and its splits |
| 13 | Realizing a material advantage | convert |
| 14 | Open files and outposts | open-file, outpost |
| 15 | Combinations | calculation, deflection, attraction |
| 16 | Queen against pawn | queen-pawn |
| 17 | Stalemate motifs | avoid-stalemate, draw-save |
| 18 | Forced variations | calculation |
| 19 | Combinations involving promotion | promotion |
| 20 | Weak points | outpost, f7-attack |
| 21 | Pawn combinations | breakthrough |
| 22 | The wrong bishop | rook-pawn |
| 23 | Smothered mate | smothered |
| 24 | Gambits | gambit |

### Lichess puzzle themes

| Theme | Entry |
|---|---|
| hangingPiece, capturingDefender | hanging, remove-defender |
| fork, pin, skewer, discoveredAttack, doubleCheck, xRayAttack | same names |
| attraction, deflection, interference, clearance, intermezzo, quietMove, trappedPiece | same names |
| sacrifice, long, veryLong | calculation |
| mate, mateIn1, mateIn2, mateIn3+ | mate, mate-1, mate-2, calculation |
| backRankMate, smotheredMate, anastasia, arabian, boden, doubleBishop, dovetail, hook mates | backrank, smothered, mate-patterns |
| attackingF2F7 | f7-attack |
| kingsideAttack, queensideAttack, exposedKing | king-attack, king-centre |
| defensiveMove | threats, defend-mate |
| advancedPawn, promotion, underPromotion | passed-pawn, promotion |
| zugzwang | zugzwang |
| pawn/rook/queen/knight/bishop endgames | endgame family (knight and bishop endings beyond basics excluded at this level) |
| opening, middlegame, endgame; advantage, crushing, equality; short, oneMove; master, superGM | labels, not skills (excluded) |
| castling, enPassant | castle; rules |

## Deliberately left out of v1

- **Opening theory** (named lines, repertoires). The game teaches
  principles, not memorised moves; a repertoire is a drill, which the game
  avoids. Revisit if players above ~1600 ask for it.
- **Complex endgames** (bishop vs knight, R+B vs R, Lucena and Philidor in
  full). Beyond Step 5; Lucena/Philidor basics sit inside *rook endings*.
- **Advanced strategy** from Steps 6 and Yusupov's later books (prophylaxis,
  minority attack, piece exchanges as strategy). Revisit when real players
  pass ~1800.

## How this becomes personal

Every entry gets its own rating per player (learner.js, D31). Each game's
shortlist is drawn from the entries that are live, weighted toward the ones
the player is nearly ready for, and the record says why each was chosen.
As M9 brings detectors for the `term`, `defence` and `ending` entries, they
join the shortlist pool through `ChessCurriculum.live()` with no other change.
