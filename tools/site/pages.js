// The words on guavachess.com's plain pages (D44): one entry per page.
// tools/site/build.js turns these into web/<slug>.html, sitemap.xml and
// llms.txt. Keep every claim true of the game as it ships; when a feature
// changes, change it here and run `node tools/site/build.js`.
'use strict';

var SITE = 'https://guavachess.com';

// How many of the curriculum's skills the game can spot in play today:
// tactics with a live detector plus the principles judged on every move.
// Counted from the game's own files so the pages never overstate it.
// The optional tip link (D57): mentioned only once the owner has set it.
var TIP = require('../../web/tip.js');
var TRACKED = Object.keys(require('../../web/curriculum.js').live()).length + require('../../web/principles.js').IDS.length;

// Facts every page and llms.txt can rely on. One place, so they agree.
var FACTS = {
  name: 'Guava Chess',
  maker: 'Strawberry Guava Labs',
  makerUrl: 'https://strawberryguavalabs.com',
  oneLine: 'A free chess game whose humanlike opponent learns which patterns you miss and steers real games toward them, then shows you where each one came up. No puzzles, no subscription.',
  price: 'Free on the web, with no ads and no subscription. Your first game needs no account; after it, a free account (a username and a passkey, no email or password) keeps your games and progress on every device.',
  platforms: 'Any modern browser on a phone, tablet or computer. iPhone and iPad app coming.',
  engine: 'Opponent moves come from Maia-2 (MIT licence, CSSLab, University of Toronto), a neural network trained on millions of online games to play the move a person of a given rating would play. It runs on your device.',
  tech: 'Everything runs in your browser; there is no chess on a server. The AI is Maia-2, a neural network from University of Toronto research (MIT licence) trained on millions of human online games; it chooses the opponent\'s moves the way a person of a given rating would (for the first five moves of each side, which Maia-2 was not trained on, Guava uses its own simpler model of human choices). Guava\'s own small search engine (an alpha-beta search written for this game) scores moves: it keeps the opponent from giving pieces away for free above beginner level and rates your moves in game review, and pattern detectors name what happened (a fork, a pin, a loose piece) in plain sentences. There is no large language model and no Stockfish.',
  privacy: 'All the chess runs on your device. No ads, no tracking, no analytics. Your account stores your username, your passkey\'s public key and your games so they sync.'
};

// Who makes the game and what it is, as schema.org nodes. Every page's
// JSON-LD carries these (build.js), and so does the homepage's, so any one
// page tells a search engine or an assistant the whole story. No ratings
// or reviews: we have none to cite.
function graphBase() {
  return [
    { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE + '/', name: 'Guava Chess', inLanguage: 'en', publisher: { '@id': SITE + '/#org' } },
    { '@type': 'Organization', '@id': SITE + '/#org', name: 'Strawberry Guava Labs', url: 'https://strawberryguavalabs.com/', logo: SITE + '/icon-512.png', email: 'support@guavachess.com',
      description: 'A small studio that makes calm, ad-free games, including Guava Chess.' },
    { '@type': ['WebApplication', 'VideoGame'], '@id': SITE + '/#app', name: 'Guava Chess', url: SITE + '/',
      description: 'A free chess game whose humanlike opponent (Maia-2) learns from your games which patterns you find and miss and steers each real game toward the ones you are nearly ready to learn: it names them before the game and shows after it where each came up. No puzzles, no lessons, no subscription. Also free game review and a progress report with an estimated rating.',
      applicationCategory: 'GameApplication', applicationSubCategory: 'Chess',
      genre: ['Chess', 'Board game', 'Educational game'],
      keywords: 'chess bot that plays your weaknesses, learn chess without puzzles, chess opponent that adapts to your weak spots, AI chess coach, personal chess coach, chess coach that learns from your games, adaptive chess bot, humanlike chess bot, learn chess by playing, free chess game review, chess rating estimate, chess for beginners',
      audience: { '@type': 'Audience', audienceType: 'Chess players from complete beginner to club level (about 2000)' },
      gamePlatform: 'Web browser', operatingSystem: 'Any (web browser)', browserRequirements: 'Requires JavaScript and a modern browser',
      isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      image: SITE + '/og/home.png',
      screenshot: [SITE + '/img/play-light.jpg', SITE + '/img/review-light.jpg', SITE + '/img/progress-light.jpg'],
      softwareHelp: { '@type': 'CreativeWork', url: SITE + '/faq' },
      featureList: [
        'An opponent that steers real games toward the patterns you miss (up to three a game), named before the game',
        'After each game: where each pattern came up, whether the opponent set it up, and whether you found it',
        'No puzzles, no lessons, no subscription',
        'Tracks the patterns and principles you find and miss (' + TRACKED + ' today, from a curriculum of 74 skills)',
        'Humanlike computer opponent based on Maia-2, at your level',
        'Import your Lichess and Chess.com games so it learns from them too',
        'Free game review: every move rated from brilliant to blunder',
        'Best-move arrows, eval bar and the game\'s highlights explained in plain words',
        'What if: try your own move in any reviewed position and play the line on',
        'Your games: every past game in one list, a tap from its review',
        'Progress report with an estimated rating and a range',
        'Opening, middlegame and endgame scores',
        'Take back moves',
        'Share a game as a link and a picture',
        'Light and dark themes',
        'First game without an account; games sync across devices with a passkey account',
        'No ads, no tracking'
      ],
      author: { '@id': SITE + '/#org' }, publisher: { '@id': SITE + '/#org' }, inLanguage: 'en' }
  ];
}

var NAV = [
  ['chess-bot-that-plays-your-weaknesses', 'Your weak spots'],
  ['ai-chess-coach', 'AI coach'],
  ['humanlike-chess-bot', 'Humanlike bot'],
  ['free-chess-game-review', 'Game review'],
  ['learn-chess-by-playing', 'Learn by playing'],
  ['about', 'About']
];

// Screenshots made by tools/site/images.js (light and dark).
function shot(name, alt, caption) {
  return '<figure class="shot"><picture>' +
    '<source srcset="img/' + name + '-dark.jpg" media="(prefers-color-scheme: dark)">' +
    '<img src="img/' + name + '-light.jpg" width="390" height="844" alt="' + alt + '" loading="lazy" decoding="async"></picture>' +
    (caption ? '</figure><p class="muted" style="text-align:center;margin-top:-12px">' + caption + '</p>' : '</figure>');
}
function cta(note) {
  return '<div class="cta"><a class="btn" href="./">Play a game</a>' + (note ? '<span class="muted">' + note + '</span>' : '') + '</div>';
}
function more(except) {
  var all = [
    ['ai-chess-coach', 'An AI chess coach', 'A coach you play against, that learns from your games.'],
    ['personal-chess-coach', 'A personal chess coach', 'Built around your strengths and weak spots, free.'],
    ['humanlike-chess-bot', 'A humanlike chess bot', 'An opponent that plays like a person at your level.'],
    ['free-chess-game-review', 'Free game review', 'Every move rated, with the moments that mattered explained.'],
    ['chess-bot-that-plays-your-weaknesses', 'Plays into your weak spots', 'An opponent that steers toward the patterns you miss.'],
    ['learn-chess-without-puzzles', 'Learn without puzzles', 'The practice happens in your own games.'],
    ['learn-chess-by-playing', 'Learn by playing', 'Improve from real games instead of drills.'],
    ['chess-for-beginners', 'For beginners', 'Games you can win, against a patient opponent.'],
    ['chess-rating-estimate', 'Your chess rating', 'An estimate of your level from how you play.'],
    ['faq', 'Questions and answers', 'Everything people ask about Guava Chess.'],
    ['about', 'About Guava Chess', 'What it is, how it works, who makes it.']
  ].filter(function (x) { return x[0] !== except; });
  return '<h2>More about Guava Chess</h2><div class="cards">' + all.map(function (x) {
    return '<a href="' + x[0] + '"><b>' + x[1] + '</b><span>' + x[2] + '</span></a>';
  }).join('') + '</div>';
}

var PAGES = [
  {
    slug: 'ai-chess-coach',
    title: 'AI chess coach that learns from your games · Guava Chess',
    h1: 'An AI chess coach that learns from your games',
    description: 'Guava Chess is a free AI chess coach you play against. It learns from every game you play, spots what you miss, and steers the next game so you practise it.',
    image: 'og/ai-chess-coach.png',
    imageAlt: 'A chess board with the words: an AI chess coach that learns from your games.',
    body: [
      '<p class="lead">Guava Chess is a chess coach you play, not one that lectures. Every game you play teaches it how you play: what you find, what you miss and how strong you are. It uses that to shape your next game, then shows you what happened and why. Free, no ads, and all of it runs on your device.</p>',
      cta('Your first game needs no account.'),
      '<h2>What a chess coach does, and how Guava does it</h2>',
      '<p>A good coach does five things. Guava does each of them from your own games:</p>',
      '<table><thead><tr><th>A coach…</th><th>Guava Chess…</th></tr></thead><tbody>',
      '<tr><td>knows your level</td><td>estimates your rating, with a range, from the quality of every move you play, and sets the opponent\'s strength to match.</td></tr>',
      '<tr><td>spots your weak points</td><td>keeps a separate rating for each skill it tracks (forks, pins, loose pieces, back-rank mates, developing and castling, spotting threats and more: ' + TRACKED + ' today, from a curriculum of 74) and notices which ones you find and which you miss.</td></tr>',
      '<tr><td>chooses what to work on</td><td>keeps a short list of the skills you are nearly ready for, and tells you why it picked each one.</td></tr>',
      '<tr><td>gives you practice at the right level</td><td>plays like a person at your level (Maia-2) and, up to three times a game, when a natural move allows it, prefers one that leaves one of those chances on the board for you to find.</td></tr>',
      '<tr><td>goes over your games</td><td>rates every move from brilliant to blunder, draws the better move as an arrow, and explains the highlights in plain words.</td></tr>',
      '</tbody></table>',
      shot('progress', 'Your progress on Guava Chess: an estimated rating, phase scores, and what the game is working on with you'),
      '<h2>What it learns from your games</h2>',
      '<ul>',
      '<li><b>Your level:</b> an estimate on a Lichess-like scale, worked out from how much each move gave away, after Regan and Haworth\'s intrinsic ratings. <a href="chess-rating-estimate">More</a></li>',
      '<li><b>Your phases:</b> scores out of 10 for the opening, middlegame and endgame.</li>',
      '<li><b>Your patterns:</b> for each skill, how often it came up, how often you found it, and whether you are learning it, ready for it next, or strong at it.</li>',
      '<li><b>Its plan for you,</b> in words. For example: "Forks: you had found 2 of 7 chances, and we expected you to find about 45% at your level, so it is worth practising. Last game it came up on move 14; you found 1."</li>',
      '</ul>',
      '<h2>How it coaches while you play</h2>',
      '<p>There are no lessons between games and no hints about which move to play. One line under the board names the patterns this game steers toward, and when one is on the board it says the next move matters, without saying where. After that move it tells you whether you found it, and if not, offers to reveal it. The coaching is in the positions. The opponent\'s moves come from <a href="https://github.com/CSSLab/maia2">Maia-2</a>, a model trained on millions of online games to play the move a person of a given rating would play. Among the moves a person might play, Guava leans toward ones that leave a chance from your short list on the board. The chance is real: above the beginner level it never gives a piece away for free, so you have to see it. <a href="learn-chess-by-playing">More on learning by playing</a></p>',
      '<h2>After each game</h2>',
      '<p>You get one moment worth a second look, shown on the board in a few seconds. If you want more, the full review rates every move and explains the turning points, and Your progress shows what changed. <a href="free-chess-game-review">More on the review</a></p>',
      shot('review', 'Game review on Guava Chess: a move rated as a blunder, with an arrow for the better move and an explanation'),
      '<h2>What the AI is</h2>',
      '<p>The AI is the opponent: <a href="https://github.com/CSSLab/maia2">Maia-2</a>, a neural network from University of Toronto research, trained on millions of human games to play the move a person of a given rating would play. Around it, Guava\'s own code does the coaching: a small search engine written for this game checks every move, pattern detectors spot forks, pins and loose pieces, and a learner model keeps your ratings and picks what to practise. All of it runs in your browser. There is no large language model and no Stockfish.</p>',
      '<h2>What it is not</h2>',
      '<ul>',
      '<li>Not a chatbot. You can\'t ask it questions in words; it explains through the review and your progress.</li>',
      '<li>Not a course. There are no videos, lessons or puzzle sets.</li>',
      '<li>Not a replacement for a strong human coach if you are preparing for tournaments. It is built for beginners and improving players up to club level (about 2000).</li>',
      '<li>It can learn from games you import from Lichess or Chess.com, but it can only steer the games you play against it.</li>',
      '</ul>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['What is an AI chess coach?', 'A program that does what a chess coach does: works out your level and your weak spots from your games, chooses what you should practise, gives you practice at the right difficulty, and explains your mistakes. Guava Chess does this by playing against you, so the practice happens in real games.'],
      ['Is there a free AI chess coach?', 'Yes. Guava Chess is free on the web, with no ads and no subscription. Your first game needs no account; after that a free account keeps your games and progress.'],
      ['Does the AI chess coach learn from my games?', 'Yes, that is the point of it. Every move you play updates your rating estimate and your record on each skill, and the next game is shaped around the skills you are nearly ready for.'],
      ['Can it analyse my Chess.com or Lichess games?', 'Yes. Under Import your games, give your Lichess or Chess.com username or paste a PGN. Each move is checked on your device and counts toward your progress, at half the weight of a game here because clocked games are rushed. The steering toward your weak spots only happens in games against Guava.'],
      ['Is Guava Chess a chatbot like ChatGPT?', 'No. It does not use a large language model, and you do not chat with it. The AI in Guava Chess is Maia-2, a neural network trained on human games, which chooses the opponent\'s moves. The explanations in game review come from Guava\'s own move-checking program and pattern detectors, turned into plain sentences.'],
      ['What makes it AI?', 'The opponent. Its moves come from Maia-2, a neural network published by University of Toronto researchers (MIT licence) and trained on millions of human games to play like people at each rating. Around it, Guava\'s own code checks moves with a small search engine, keeps track of what you find and miss, and chooses what to practise. It is not Stockfish and not a chatbot.'],
      ['Where does the AI run?', 'On your device. The humanlike opponent (Maia-2, about 20 MB, downloaded once) and Guava\'s own move-checking program run in your browser, so your games are not analysed on a server.']
    ]
  },
  {
    slug: 'personal-chess-coach',
    title: 'Free personal chess coach that adapts to you · Guava Chess',
    h1: 'A personal chess coach that adapts to you, game by game',
    description: 'A free personal chess coach built from your own games: Guava Chess tracks your strengths and weak spots and steers each game toward what you are ready to learn.',
    image: 'og/personal-chess-coach.png',
    imageAlt: 'A chess board with the words: a personal chess coach, built from your own games.',
    body: [
      '<p class="lead">A personal coach watches you play, knows what you keep missing, and gives you the next thing to practise. Guava Chess does that inside the game itself: your opponent adapts to you, and each game is steered toward something you are nearly ready to learn.</p>',
      cta('Free, no ads. Play any time.'),
      '<h2>What makes it personal</h2>',
      '<ul>',
      '<li><b>Your own skill map.</b> Guava keeps a rating for you on each skill it tracks, from loose pieces and forks to castling and spotting threats (' + TRACKED + ' today, from a curriculum of 74), built only from the moves you play.</li>',
      '<li><b>Your own short list.</b> It picks the few skills you are on the edge of seeing, and says why it picked them.</li>',
      '<li><b>Your own opponent.</b> The opponent\'s strength follows the quality of your moves, aiming for close games you win a little more than half the time. <a href="humanlike-chess-bot">More</a></li>',
      '<li><b>Your own games, reviewed.</b> Every game you play is kept, rated move by move and explained. <a href="free-chess-game-review">More</a></li>',
      '<li><b>On all your devices.</b> Your account carries your games, your progress and the opponent that has learned how you play.</li>',
      '</ul>',
      '<h2>Guava Chess, a human coach, or puzzles?</h2>',
      '<p>Each way of improving is good at different things. A fair comparison:</p>',
      '<div class="wide"><table><thead><tr><th></th><th>Guava Chess</th><th>Human coach</th><th>Puzzles and lessons</th></tr></thead><tbody>',
      '<tr><th>Price</th><td>Free on the web</td><td>Paid by the lesson</td><td>Often free or a subscription</td></tr>',
      '<tr><th>When</th><td>Any time</td><td>At lesson times</td><td>Any time</td></tr>',
      '<tr><th>Practice in real games</th><td>Yes: every game, at your level</td><td>Between lessons, on your own</td><td>No: the position tells you a tactic is there</td></tr>',
      '<tr><th>Built around your games</th><td>Yes, every move you play</td><td>Yes</td><td>Sometimes</td></tr>',
      '<tr><th>Explains your mistakes</th><td>Yes, move by move, in plain words</td><td>Yes, in conversation</td><td>For the puzzle</td></tr>',
      '<tr><th>Talks it through with you</th><td>No</td><td>Yes</td><td>No</td></tr>',
      '<tr><th>Tournament preparation</th><td>No</td><td>Yes</td><td>Some</td></tr>',
      '</tbody></table></div>',
      '<p>If you want someone to talk to about your chess, or you are preparing for tournaments, a human coach is worth it. If you want to get better by playing, any time, for free, Guava was made for that, and it works well alongside a coach or puzzles.</p>',
      shot('play', 'A game in progress on Guava Chess on a phone'),
      '<h2>How it knows your weak spots</h2>',
      '<p>On your device, every move you play is checked by Guava\'s own small search engine and by detectors for each pattern and principle. When a fork was there and you played something else, that counts as a fork missed; when you found it, a fork found. Each skill\'s rating moves a little with each chance, more when you find a hard one or miss an easy one, so one lucky game does not fool it. Your progress shows the result, and the reasons for what it is working on with you.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Can an app replace a human chess coach?', 'Not completely. Guava Chess does the parts a coach does with your games: finds your level and weak spots, picks what to practise, gives you practice games at the right level and explains your mistakes. It can\'t talk things through with you or prepare you for a tournament the way a person can.'],
      ['How does a personal chess coach app know my weaknesses?', 'Guava checks every move you play for each skill it tracks (' + TRACKED + ' today, from a curriculum of 74), counts the chances you found and missed, and keeps a rating for each, adjusted for how hard each chance was.'],
      ['How much does Guava Chess cost?', 'It is free on the web, with no ads and no subscription. Your first game needs no account; after that the account is free too.'],
      ['Who is it for?', 'Anyone who knows how the pieces move, from complete beginners to club players up to about 2000, who would rather improve by playing than by studying.'],
      ['Does it remember me on my phone and my computer?', 'Yes. Your account keeps your games and progress in sync on every device you sign in on.']
    ]
  },
  {
    slug: 'humanlike-chess-bot',
    title: 'Play chess against a humanlike bot that adapts to you · Guava Chess',
    h1: 'Play chess against a humanlike bot that adapts to you',
    description: 'A free chess bot that plays like a real person at your level, using the Maia-2 model of human play. It adapts game by game so games stay close. No ads.',
    image: 'og/humanlike-chess-bot.png',
    imageAlt: 'A chess board with the words: a chess bot that plays like a person.',
    body: [
      '<p class="lead">Most chess bots play like computers turned down: perfect moves, then a random blunder to even things out. Guava plays like a person at your level. It makes the moves people make, misses what people miss, and gets stronger as you do.</p>',
      cta('Free, no ads, in your browser.'),
      shot('play', 'A game in progress on Guava Chess on a phone'),
      '<h2>How it plays like a person</h2>',
      '<p>Guava\'s moves come from <a href="https://github.com/CSSLab/maia2">Maia-2</a>, a neural network from the University of Toronto\'s Computational Social Science Lab, trained on millions of online games to predict the move a player of a given rating would actually play. It is not a strong engine pretending to be weak: it was built to match human choices, mistakes included.</p>',
      '<ul><li>It plays openings the way people do, natural developing moves and recaptures, not engine novelties.</li><li>Its mistakes are human mistakes: a missed fork, a loose piece, a slow plan. Not a queen dropped for no reason.</li><li>Above the beginner level it never hangs a piece for free. When it eases off, it does so by choosing messier, fightable positions.</li></ul>',
      '<h2>How it adapts to you</h2>',
      '<p>Guava sets its strength from how well you play, not just from wins and losses. It checks the quality of every move you make, estimates your level, and aims for games you win a little more than half the time. After a rough patch it plays a little more openly; when you are cruising it pushes harder.</p>',
      '<p>It also notices which patterns you find and which you miss, and steers toward positions with something you are nearly ready to see. That is how you improve without lessons: the chances keep showing up in your own games.</p>',
      '<h2>Honest by design</h2>',
      '<p>The opponent never breaks the rules and never sees anything you can\'t. The game\'s How to play page says plainly that it adapts. Everything runs on your device: the Maia-2 model downloads once (about 20 MB) and then runs on your device.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Is Guava Chess a real person?', 'No. It is a computer opponent, but its moves come from Maia-2, a model trained to play like people at a given rating, so it feels like playing a person near your level.'],
      ['How strong is the bot?', 'As strong as you need. It starts near a beginner level and follows your play, from complete beginner up to around club level (Maia-2\'s range tops out near 2000 on a Lichess-like scale).'],
      ['Does it cost anything?', 'Playing on the web is free with no ads. Your first game needs no account; then you make a free account with a username and a passkey so your games follow you between devices.'],
      ['Is this the Maia bot from Lichess?', 'No. The Maia bots on Lichess are run by the researchers who made Maia. Guava Chess runs Maia-2 on your own device and adds an opponent that adapts to you, game review and a progress report.']
    ]
  },
  {
    slug: 'free-chess-game-review',
    title: 'Free chess game review with explanations · Guava Chess',
    h1: 'Free chess game review, with every move explained',
    description: 'Review every chess game you play for free: each move rated from brilliant to blunder, an eval bar, arrows for the better move, and highlights in plain words.',
    image: 'og/free-chess-game-review.png',
    imageAlt: 'A chess board with move ratings and arrows: free game review with explanations.',
    body: [
      '<p class="lead">After every game on Guava Chess you can step through it move by move. Each move gets a rating, the board shows the better move when there was one, and the moments that decided the game are explained in plain words. Free, unlimited, and computed on your device.</p>',
      cta('Review every game you play, free.'),
      shot('review', 'Game review on Guava Chess: a move rated, an arrow showing the better move, and an explanation'),
      '<h2>What the review shows</h2>',
      '<ul>',
      '<li><b>Every move rated:</b> brilliant, excellent, best, good, inaccuracy, mistake, missed chance or blunder, measured as how much each move changed your winning chances (the method Lichess uses).</li>',
      '<li><b>The better move</b> drawn as an arrow whenever yours gave something away.</li>',
      '<li><b>An eval bar</b> showing who is better at every point of the game.</li>',
      '<li><b>Highlights:</b> the few moves that turned the game, with a sentence on what happened, saying which pattern was there, what it would have won, and the move that did it.</li>',
      '<li><b>A summary</b> of your moves by rating, so you can see at a glance how the game went.</li>',
      '<li><b>What if:</b> move any piece to try a different move and play the line on, for both sides. The other side\'s best reply is drawn as an arrow, never played for you, and the eval bar follows. Back to game returns.</li>',
      '</ul>',
      '<h2>Explanations, not just numbers</h2>',
      '<p>An engine score tells you that something went wrong. Guava tells you what: a piece left loose, a pin you walked into, a back rank with no escape square, a fork you missed. It names the pattern and the material at stake, in chess terms (a knight is 3 points, a rook 5), so you know what to look for next time.</p>',
      '<h2>Past games too</h2>',
      '<p>Every game is kept in your account. Your games, in the menu, lists them all, newest first, with the result and how many chances you found; tap one to review it again, on any of your devices.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Is the game review really free?', 'Yes. Every game you play on Guava Chess can be reviewed as often as you like, with no limit and no ads.'],
      ['Which engine rates the moves?', 'Guava Chess\'s own small search engine, an alpha-beta search written for this game, running on your device. It judges positions with a small neural network we trained on positions from Lichess\'s free, public database of evaluations. Pattern detectors then name what happened, such as a fork or a loose piece. It is not Stockfish and not a large language model.'],
      ['Can I review a game I played somewhere else?', 'Yes. Import it from Lichess or Chess.com by username, or paste a PGN. It is checked on your device, gets the same review, and counts toward your progress. Only games against Guava also show which patterns the opponent steered toward.'],
      ['How are brilliant moves chosen?', 'A brilliant move is a sound sacrifice: you give up material, you were not already winning easily, and your position is still fine after it.']
    ]
  },
  {
    slug: 'learn-chess-by-playing',
    title: 'Learn chess by playing, not by drills · Guava Chess',
    h1: 'Learn chess by playing real games, not by drilling puzzles',
    description: 'Get better at chess just by playing. Guava Chess adapts each game to you and keeps bringing up the patterns you are nearly ready for. No lessons, no drills.',
    image: 'og/learn-chess-by-playing.png',
    imageAlt: 'A chess board with the words: learn chess by playing.',
    body: [
      '<p class="lead">Puzzles and lessons work, but they are not why most of us play chess. Guava Chess is built on a simple idea: if the right chances keep turning up in your own games, against an opponent at your level, you learn them by playing.</p>',
      cta('No lessons. Just play.'),
      '<h2>How it works</h2>',
      '<ol>',
      '<li><b>It watches how you play.</b> Every move you make is checked on your device. Guava keeps a rating for you and for each pattern and principle: forks, pins, loose pieces, back-rank mates, developing your pieces, castling, dealing with threats, and more.</li>',
      '<li><b>It picks what you are nearly ready for.</b> From a curriculum of 74 skills drawn from standard chess courses, it keeps a short list of the ones you are on the edge of seeing, and says why it chose them. More of the 74 come live as the game learns to spot them in play.</li>',
      '<li><b>It shapes the game, honestly.</b> Among the human moves it might play, the opponent prefers ones that leave one of those chances on the board for you, up to three times a game when a natural move allows it. Before the game a line under the board names them. It never gives away a piece for free above the beginner level; the chance is real and you have to see it.</li>',
      '<li><b>You see how it went.</b> At the end: where each of those patterns came up and whether you found it, plus one moment worth a second look, then Play again. If you want more, the full review and your progress are there.</li>',
      '</ol>',
      shot('progress', 'Your progress on Guava Chess: an estimated rating, phase scores and patterns'),
      '<p>In other words, Guava is <a href="ai-chess-coach">a chess coach you play against</a>: it learns from your games and builds the next one around what you need.</p>',
      '<h2>Why games, not drills</h2>',
      '<p>A puzzle tells you there is a tactic. A game does not, and that is the skill you need. Research on difficulty that adapts to the player suggests games stay engaging when they are close and winnable, which is why Guava aims for you to win a little more than half your games. Close games are the ones you learn from.</p>',
      '<h2>See your progress</h2>',
      '<p>Your progress shows an estimate of your rating with a range, scores for the opening, middlegame and endgame, the patterns you find and the ones you miss, and what the game is working on with you and why. All of it is recomputed from your games, so it is the same on every device.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Can you really learn chess just by playing?', 'Most strong players learned largely by playing, with feedback. Guava adds the feedback and makes sure the patterns you need keep appearing in your games, so each game teaches something.'],
      ['Are there any lessons or puzzles?', 'No. There are no lessons, puzzle sets or streaks. You play, and after each game you can look at one moment or review the whole game.'],
      ['What does it teach?', 'Tactics (forks, pins, skewers, discovered attacks, back-rank mates, loose pieces), opening principles (centre, development, castling, not bringing the queen out early), defence (spotting threats), and more as the game learns to spot them. The full curriculum has 74 skills.'],
      ['Who is it for?', 'Anyone from complete beginner to club player who would rather play than study.']
    ]
  },
  {
    slug: 'chess-for-beginners',
    title: 'Chess for beginners: a patient bot at your level · Guava Chess',
    h1: 'Chess for beginners: an opponent at your level',
    description: 'New to chess? Play a free, patient bot that starts at beginner level, adapts to you, lets you take moves back and shows what you missed after each game.',
    image: 'og/chess-for-beginners.png',
    imageAlt: 'A chess board with the words: chess for beginners.',
    body: [
      '<p class="lead">If you know how the pieces move, you are ready. Guava starts at a beginner level, plays like a person rather than a machine, and adjusts so your games stay close. You will win some and lose some, and every game shows you something.</p>',
      cta('Free, no ads, in your browser.'),
      '<h2>Made for your first hundred games</h2>',
      '<ul>',
      '<li><b>An opponent that is actually your level.</b> Most bots set to "easy" play perfectly and then drop pieces at random. Guava makes beginner mistakes because it learned from beginners\' games.</li>',
      '<li><b>Take back a move</b> when you slip.</li>',
      '<li><b>Legal moves shown</b> when you pick up a piece, and the game handles castling, en passant, promotion and every draw rule for you.</li>',
      '<li><b>One thing to look at after each game:</b> the moment that turned it, shown on the board in a few seconds.</li>',
      '<li><b>No timer, no pressure.</b> Take as long as you like over a move. Your game is saved after every move.</li>',
      '</ul>',
      '<h2>What you will start to see</h2>',
      '<p>The first patterns most players learn are loose pieces, forks, simple checkmates and getting their pieces out in the opening. Guava keeps track of which ones you find and gently steers toward positions where you can practise the next one.</p>',
      '<h2>How to move the pieces</h2>',
      '<p>Tap a piece and then a square, or drag it. On a computer you can also play with the keyboard: arrow keys move, Enter picks up and drops, U takes back.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Is Guava Chess good for complete beginners?', 'Yes. It starts at beginner level, shows legal moves, lets you take moves back and explains what happened after each game. You need to know how the pieces move.'],
      ['Will the bot just let me win?', 'No. It adapts so you win a little more than half your games, but at beginner level it plays beginner moves, and above that it never gives pieces away for free.'],
      ['Is there a time limit?', 'No. There is no clock. Your game is saved after every move, so you can leave and come back.'],
      ['Do I need to download anything?', 'No. It plays in your browser on a phone, tablet or computer.']
    ]
  },
  {
    slug: 'chess-rating-estimate',
    title: 'What is my chess rating? Find out by playing · Guava Chess',
    h1: 'What is my chess rating? Find out by playing',
    description: 'Estimate your chess rating from how you actually play. Guava Chess rates every move and gives your level with a range, plus scores for each phase.',
    image: 'og/chess-rating-estimate.png',
    imageAlt: 'A chess progress report with an estimated rating.',
    body: [
      '<p class="lead">Play a few games against Guava and Your progress gives an estimate of your rating with a likely range, worked out from the quality of your moves rather than from who you happened to play.</p>',
      cta('Free. A few games give a first estimate.'),
      shot('progress', 'Your progress on Guava Chess, with an estimated rating and a range'),
      '<h2>How the estimate works</h2>',
      '<p>Every move you play is checked by the game\'s own small search engine on your device, which measures how much the move gave away compared with the best one. Players at each level give away a typical amount per move, so your average says a lot about your level. This is the idea behind Regan and Haworth\'s "intrinsic ratings" (2011), which rate play from the moves themselves.</p>',
      '<p>Results alone can\'t do this here, because the opponent adapts to you: a win against an opponent that adapts says little on its own. Moves do.</p>',
      '<h2>What you get</h2>',
      '<ul><li>An estimate on a Lichess-like scale, with the range it is likely in, and how many moves and games it is based on.</li><li>Scores out of 10 for the opening, middlegame and endgame.</li><li>The patterns and principles you find and miss, each with its own rating.</li></ul>',
      '<p class="muted">It is an estimate, not an official rating. Different sites\' ratings differ by a few hundred points, and the range narrows as you play more games.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['How many games until I get a rating?', 'A first estimate appears after a few games and gets tighter with every move you play. The range shows how sure it is.'],
      ['Is it the same as my Chess.com or Lichess rating?', 'No. It is an estimate on a Lichess-like scale. Ratings on different sites differ by a few hundred points, so treat it as a guide.'],
      ['Does losing to the bot lower my rating?', 'Not directly. The estimate comes from how well you played each move, not from results.']
    ]
  },
  {
    slug: 'chess-bot-that-plays-your-weaknesses',
    title: 'A chess bot that plays into your weak spots · Guava Chess',
    h1: 'A chess bot that plays into your weak spots',
    description: 'Most chess bots only change their strength. Guava Chess learns which patterns you miss and steers real games toward them, then shows where each came up. Free.',
    image: 'og/chess-bot-that-plays-your-weaknesses.png',
    imageAlt: 'A chess board with the words: a chess bot that plays into your weak spots.',
    body: [
      '<p class="lead">Most chess bots let you pick how strong they are, then play their own game. Guava Chess also learns which patterns you tend to miss, like forks, pins or a loose piece, and steers your games toward positions where they come up. Then it shows you where they did.</p>',
      cta('Free, no ads, no subscription.'),
      '<h2>What it does differently</h2>',
      '<table><thead><tr><th></th><th>Most bots and coach apps</th><th>Guava Chess</th></tr></thead><tbody>',
      '<tr><th>The opponent</th><td>Plays at the level or in the style you pick</td><td>Plays like a person at your level, and leans toward moves that let your weak patterns appear</td></tr>',
      '<tr><th>Your weak spots</th><td>Turned into puzzles or drills, away from your games</td><td>Come up in your own games, where you have to spot them yourself</td></tr>',
      '<tr><th>What you are told</th><td>A report after the fact</td><td>The patterns are named before the game, and the end of the game shows where each came up and whether you found it</td></tr>',
      '<tr><th>Price</th><td>Often a monthly subscription</td><td>Free on the web, no subscription</td></tr>',
      '</tbody></table>',
      '<h2>How the steering works</h2>',
      '<ol>',
      '<li><b>It learns your patterns.</b> Every move you play is checked on your device. Guava keeps a rating for each pattern and principle it can spot (' + TRACKED + ' today, from a curriculum of 74 skills) and notices which you find and which you miss.</li>',
      '<li><b>It picks up to three for this game:</b> the ones you are nearly ready for, not the ones you already have or are far from. A line under the board names them: "This game, Guava steers toward a fork, a pin or a skewer. Watch for them."</li>',
      '<li><b>It leans, it doesn\'t gift.</b> The opponent\'s moves come from <a href="https://github.com/CSSLab/maia2">Maia-2</a>, a model of how people at each rating play. Among the moves a person might play, Guava prefers ones that leave one of your patterns on the board. Above the beginner level it never gives a piece away for free, so the chance is real and you have to see it.</li>',
      '<li><b>It tells you how it went.</b> When the game ends you see each pattern: whether it came up, on which move, whether Guava set it up, and whether you found it. Tap one to see it on the board.</li>',
      '</ol>',
      shot('play', 'A game on Guava Chess, with a line under the board naming the patterns this game steers toward'),
      '<h2>Does the steering make a difference?</h2>',
      '<p>We tested it in simulation before saying so. Simulated players, each with their own weak patterns, played 30 games against Guava with the steering on and the same opponent with it off. With it on, their three weakest patterns came up <b>about 1.6 to 2 times as often</b> (at ratings around 800, 1200 and 1600), and every one of the 12 players got more practice on them. Games stayed just as close. In plain numbers that is about one chance on your weakest patterns every two games, instead of one every four or five. These are simulated players, not people; the method and every number are <a href="https://github.com/yaduonline/chess/blob/main/docs/SIMULATIONS.md">published with the code</a>.</p>',
      '<h2>Honest limits</h2>',
      '<ul>',
      '<li>It can\'t force a pattern into every game. Some games it doesn\'t come up, and the end of the game says so.</li>',
      '<li>Knowing what to look for makes it easier to find. That is how a coach works too ("today we work on forks"); you still have to see it in a real position. At such a moment the game says the move matters, never which move or which pattern; if you miss it you can tap to see it, and your own move is judged on its merits.</li>',
      '<li>It steers toward the ' + TRACKED + ' skills it can spot today. More of the 74 come as the game learns to see them.</li>',
      '</ul>',
      '<p>More on the idea: <a href="learn-chess-without-puzzles">learning without puzzles</a> and <a href="ai-chess-coach">a chess coach you play against</a>.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Is there a chess bot that targets my weaknesses?', 'Yes. Guava Chess keeps a rating for each pattern you find or miss, picks up to three you are nearly ready for, and its opponent prefers moves that let those patterns come up in your game. It is free on the web.'],
      ['Does it make the game easier?', 'No. It plays like a person near your level and keeps games close. It does not give away pieces above the beginner level; it chooses, among natural moves, ones that leave a chance on the board for you to find.'],
      ['Does steering toward my weak spots actually help?', 'In simulation, yes: players with steering on met their three weakest patterns about 1.6 to 2 times as often as against the same bot without it, with games just as close. We have not yet measured learning in real players; the simulation and its numbers are published with the code.'],
      ['Does it tell me what it is trying?', 'Yes. Before the game, a line under the board names the patterns it steers toward. After the game, you see where each came up and whether you found it.'],
      ['How is this different from a puzzle trainer?', 'A puzzle tells you a tactic is there. In a game nobody tells you, and that is the skill you need. Guava gives you the pattern in a real game against a humanlike opponent, then shows you afterwards whether you saw it.']
    ]
  },
  {
    slug: 'learn-chess-without-puzzles',
    title: 'Learn chess without puzzles: get better by playing · Guava Chess',
    h1: 'Learn chess without puzzles',
    description: 'Tired of puzzle streaks? Guava Chess puts the practice in real games: a humanlike opponent at your level steers toward the patterns you miss. Free.',
    image: 'og/learn-chess-without-puzzles.png',
    imageAlt: 'A chess board with the words: learn chess without puzzles.',
    body: [
      '<p class="lead">Almost every chess improvement app turns your mistakes into puzzles. Guava Chess doesn\'t. It puts the practice in the place you actually play: real games, against an opponent at your level that keeps steering toward the patterns you miss.</p>',
      cta('No puzzles, no lessons, no streaks. Just play.'),
      '<h2>Why some players give up on puzzles</h2>',
      '<ul>',
      '<li><b>A puzzle tells you there is something to find.</b> A game never does, and noticing it on your own is the hard part.</li>',
      '<li><b>Puzzles are not why most of us play.</b> Streaks and daily sets feel like homework, so many people stop.</li>',
      '<li><b>Your own games are the best material,</b> but most apps take them apart and send you elsewhere to practise.</li>',
      '</ul>',
      '<h2>What you do instead</h2>',
      '<ol>',
      '<li><b>Play.</b> Guava plays like a person near your level (it uses <a href="https://github.com/CSSLab/maia2">Maia-2</a>, a model of human play) and adapts so games stay close.</li>',
      '<li><b>Watch for this game\'s patterns.</b> A line under the board names up to three that you are nearly ready for, and the opponent leans toward moves that let them come up.</li>',
      '<li><b>See how it went.</b> At the end you see where each came up and whether you found it, plus one moment worth a second look. The full review is there if you want it.</li>',
      '</ol>',
      '<h2>What you give up</h2>',
      '<p>Speed. A puzzle trainer shows you dozens of tactics an hour; a game shows you a few. If you want lots of repetitions, puzzles still work, and Guava sits well alongside them. If you would rather just play, this is the way to keep improving while you do.</p>',
      '<p>See also: <a href="chess-bot-that-plays-your-weaknesses">how the steering works</a>, and <a href="learn-chess-by-playing">learning chess by playing</a>.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Can I get better at chess without doing puzzles?', 'Yes, if you play opponents near your level and look at what you missed. Guava Chess does both: its opponent steers toward the patterns you are missing, and after each game it shows where they came up and whether you found them.'],
      ['Does Guava Chess have puzzles?', 'No. There are no puzzles, lessons or streaks. Everything happens in games you play.'],
      ['Is it free?', 'Yes. It is free on the web, with no ads and no subscription. Your first game needs no account.']
    ]
  },
  {
    slug: 'about',
    title: 'About Guava Chess: how it works, privacy and facts',
    h1: 'About Guava Chess',
    description: 'Guava Chess is a free chess game by Strawberry Guava Labs with a humanlike opponent (Maia-2) that adapts to you, free game review and progress reports.',
    image: 'og/about.png',
    imageAlt: 'Guava Chess: chess against an opponent that adapts to you.',
    body: [
      '<p class="lead">Guava Chess is a chess game where the opponent adapts to you, so you get better just by playing. It is made by Strawberry Guava Labs.</p>',
      cta(),
      '<h2>At a glance</h2>',
      '<dl class="facts">',
      '<dt>What</dt><dd>Chess against a humanlike computer opponent that adapts to your level, with free game review and a progress report.</dd>',
      '<dt>Price</dt><dd>Free on the web. No ads, no subscription.' + (TIP.shown() ? ' If you enjoy it, you can <a href="' + TIP.URL + '">buy us a coffee</a>; it is optional and changes nothing in the game.' : '') + '</dd>',
      '<dt>Account</dt><dd>Your first game needs none. After that, a free account with a unique username and a passkey. No email or password needed.</dd>',
      '<dt>Plays on</dt><dd>Any modern browser on a phone, tablet or computer. iPhone and iPad app coming.</dd>',
      '<dt>Opponent</dt><dd>Maia-2, a neural network trained on human games (MIT licence, University of Toronto), for humanlike moves, and for its first few moves an opening book of how often people at each rating play each move, counted from millions of public Lichess games, plus Guava\'s own small search engine with a small evaluation network we trained on Lichess\'s public position evaluations, which checks moves and rates them in review. Both run on your device. No Stockfish, no large language model.</dd>',
      '<dt>Levels</dt><dd>Beginner to around 2000, chosen automatically from how you play.</dd>',
      '<dt>Privacy</dt><dd>No ads, no tracking, no analytics. All chess runs on your device.</dd>',
      '<dt>Maker</dt><dd><a href="https://strawberryguavalabs.com/games">Strawberry Guava Labs</a></dd>',
      '<dt>Contact</dt><dd><a href="mailto:support@guavachess.com">support@guavachess.com</a></dd>',
      '</dl>',
      '<h2>What it does</h2>',
      '<ul>',
      '<li><b>A chess coach you play against:</b> it learns from your games what you find and miss, picks what to work on and says why, and shapes each game around it. <a href="ai-chess-coach">More</a></li>',
      '<li><b>An opponent that plays like a person</b> at your level, from Maia-2, a model trained on millions of online games. <a href="humanlike-chess-bot">More</a></li>',
      '<li><b>Difficulty that adapts</b> to the quality of your moves, aiming for close games you win a little more than half the time.</li>',
      '<li><b>Learning by playing:</b> it is built on a curriculum of 74 skills (tactics, opening principles, defence, endings, strategy) and steers toward positions with the ones you are nearly ready for. <a href="learn-chess-by-playing">More</a></li>',
      '<li><b>Free game review</b> with every move rated, an eval bar, best-move arrows and the highlights in plain words. <a href="free-chess-game-review">More</a></li>',
      '<li><b>Your progress:</b> an estimated rating with a range, opening, middlegame and endgame scores, and the patterns you find and miss. <a href="chess-rating-estimate">More</a></li>',
      '<li><b>Sync:</b> your games and progress follow your account to every device.</li>',
      '<li>Take back moves, light and dark themes, keyboard play, works on a 360-pixel-wide phone.</li>',
      '</ul>',
      '<h2>What it doesn\'t do</h2>',
      '<ul><li>No online play against other people (yet), no timed games, no puzzles or lessons.</li><li>The opponent never breaks the rules, never sees anything you can\'t, and above beginner level never gives away a piece for free.</li></ul>',
      '<h2>What it keeps</h2>',
      '<p>' + FACTS.privacy + ' Each game also keeps a short technical log (how long the opponent took, errors, device and browser type) with a random install number, not your name or moves, so problems can be fixed; it is deleted after 30 days and you can turn it off under How to play. You can delete your account and everything in it at any time.</p>',
      '<h2>Credits</h2>',
      '<p>Humanlike moves: <a href="https://github.com/CSSLab/maia2">Maia-2</a> by Zhenwei Tang, Difan Jiao, Reid McIlroy-Young, Jon Kleinberg, Siddhartha Sen and Ashton Anderson (MIT licence). Pieces: the Celtic set by Maurizio Monge (MIT licence). Move ratings follow the winning-chances method Lichess publishes.</p>',
      '<h2>Questions</h2>'
    ],
    faq: [
      ['Who makes Guava Chess?', 'Strawberry Guava Labs, a small studio that makes calm, ad-free games.'],
      ['Is Guava Chess free?', 'Yes. Playing on the web is free, with no ads and no subscription.'],
      ['Why do I need an account?', 'Your first game needs no account. After that an account keeps your games, your progress and the game you are playing on every device, because the opponent has been learning how you play. It takes a username and a passkey; no email or password.'],
      ['Does it use Stockfish?', 'No. Guava uses Maia-2, a neural network, for humanlike moves and its own small search engine for checking moves and game review. It does not use a large language model either.'],
      ['Can I play offline?', 'All the chess runs on your device, so once the page and the opponent model (about 20 MB, downloaded once) have loaded, games do not need the network. Syncing your games does.'],
      ['How do I contact you?', 'Email support@guavachess.com with questions, problems or ideas. A person reads every message.']
    ]
  }
];

// What the App Store and players need in plain words (D77). Keep both true
// to api/worker.mjs and the app's PrivacyInfo.xcprivacy.
PAGES.push({
  slug: 'privacy',
  title: 'Guava Chess privacy policy: what is kept and why',
  h1: 'Privacy policy',
  description: 'What Guava Chess keeps on the website and in the iPhone and iPad app, why, for how long, and how to delete it. No ads, no tracking, no selling of data.',
  image: 'og/about.png',
  imageAlt: 'Guava Chess: chess against an opponent that adapts to you.',
  body: [
    '<p class="lead">This covers guavachess.com and the Guava Chess app for iPhone and iPad, both made by Strawberry Guava Labs LLC. In short: the chess runs on your device, there are no ads and no tracking, and we never sell your data.</p>',
    '<p class="muted">Last updated 22 December 2026.</p>',
    '<h2>On your device</h2>',
    '<p>Your games, your progress and your settings are stored on your device. If you play without an account, your games stay there. Deleting the app, or clearing the site\'s data in your browser, deletes them.</p>',
    '<h2>If you create an account</h2>',
    '<p>We store your username, your passkey\'s public key (never your face, fingerprint or PIN, which stay on your device), a scrambled form of your recovery code, your finished games including any you import, the game you are playing, the kind of device each was played on, and when you last used your account. We use this only to sign you in, to bring your games and progress to your other devices, and to see whether the game is helping players improve. We do not ask for your real name or email address.</p>',
    '<h2>Technical logs</h2>',
    '<p>Each game keeps a short technical log: how long the opponent took to move, errors, and the kind of device and browser. It helps us find and fix problems. Logs we receive carry a random number made on your device, not your name or your moves, and are deleted after 30 days. If you have an account, a copy is also kept with your games until you delete the account.</p>',
    '<ul><li><b>In the iPhone and iPad app</b>, no log is sent unless you agree. You can change your mind at any time under How to play.</li><li><b>On the website</b>, logs are sent unless you turn them off under How to play.</li></ul>',
    '<h2>Who else is involved</h2>',
    '<ul>',
    '<li><b>Cloudflare</b> hosts the website, the accounts and the logs for us. Like any host, it handles your IP address to deliver pages; we do not store it.</li>',
    '<li><b>Lichess and Chess.com</b>: if you choose to import games, your device asks them directly for the public games of the username you type.</li>',
    '<li><b>Stripe</b>: the website has an optional tip link to a Stripe page. Stripe handles the payment under its own policy; we never see your card details. The app has no such link.</li>',
    '</ul>',
    '<p>We share data with no one else, and we use no advertising or analytics services.</p>',
    '<h2>Deleting your data</h2>',
    '<p>Open the menu, then Your account, then Delete account. That deletes your account, your games and everything stored with them from our database straight away. To take back your agreement to technical logs, open How to play and choose Stop sending logs. If you can\'t get into your account, or have any question about your data, write to <a href="mailto:support@guavachess.com">support@guavachess.com</a>.</p>',
    '<h2>Children</h2>',
    '<p>Guava Chess suits all ages. It has no chat and no contact between players, and asks for no personal details; please don\'t use your real name as a username.</p>',
    '<h2>Changes</h2>',
    '<p>If this policy changes, the new version appears on this page with a new date.</p>'
  ],
  faq: []
});
PAGES.push({
  slug: 'support',
  title: 'Guava Chess support: get help or report a problem',
  h1: 'Support',
  description: 'Get help with Guava Chess on the web, iPhone or iPad: how to contact us, get back into your account, move your games to a new device or delete your data.',
  image: 'og/faq.png',
  imageAlt: 'Guava Chess: questions and answers.',
  body: [
    '<p class="lead">Write to <a href="mailto:support@guavachess.com">support@guavachess.com</a> with a question, a problem or an idea. A person reads every message.</p>',
    '<p>If something went wrong in a game, open How to play, choose <b>Copy diagnostics</b> and paste the result into your message. It tells us what the game was doing.</p>',
    '<h2>Common questions</h2>'
  ],
  faq: [
    ['How do I get my games on another device?', 'Create an account under Your account in the menu, then sign in with the same passkey on the other device. Passkeys sync between Apple devices through iCloud Keychain.'],
    ['I lost my passkey. How do I get back in?', 'On the sign-in page choose Use a recovery code and enter the code you saved when you made your account. You then get a new code and can add a new passkey.'],
    ['How do I delete my account?', 'Open the menu, choose Your account, then Delete account. Your account and all its games are deleted straight away.']
  ]
});

// The questions page: its own general questions (marked up as FAQPage),
// then every other page's questions with their answers, open in place, so
// one page answers the lot. Only its own questions are marked up, so no
// FAQ is marked up twice.
PAGES.push({
  slug: 'faq',
  title: 'Guava Chess FAQ: the chess coach you play against',
  h1: 'Guava Chess: questions and answers',
  description: 'Answers about Guava Chess, the free chess game whose humanlike opponent coaches you by adapting to your games: how it works, what it costs, privacy and more.',
  image: 'og/faq.png',
  imageAlt: 'Guava Chess: questions and answers.',
  body: [
    '<p class="lead">Short answers to what people ask about Guava Chess. Each topic below has its own page with more detail.</p>',
    cta('Your first game needs no account.'),
    '<h2>The basics</h2>'
  ],
  faq: [
    ['What is Guava Chess?', 'A free chess game at guavachess.com where you play a humanlike computer opponent that adapts to you. It learns from your games which patterns you find and miss, steers each game toward what you are nearly ready to learn, and reviews every game with each move rated and explained. Made by Strawberry Guava Labs.'],
    ['Is Guava Chess an AI chess coach?', 'Yes, one you play against rather than one you chat with. It estimates your level, tracks your weak spots, chooses what to practise, gives you games at the right level and explains your mistakes, all from the games you play.'],
    ['How can I get better at chess without puzzles or lessons?', 'Play many games against an opponent near your level and look at your mistakes after each one. Guava Chess is built for exactly that: the opponent adapts so games stay close, the patterns you need keep appearing in your games, and the review shows what you missed.'],
    ['Does Guava Chess adapt to my level?', 'Yes. It estimates your level from the quality of every move and aims for games you win a little more than half the time, from complete beginner up to about 2000.'],
    ['Can I play against other people?', 'Not yet. Guava Chess is you against an adaptive computer opponent. There are no timed games either.'],
    ['Is there an app?', 'It plays in any modern browser on a phone, tablet or computer. An iPhone and iPad app is coming.'],
    ['Does it sell my data or show ads?', 'No. There are no ads, no tracking and no analytics, and all the chess runs on your device. Your account stores your username, your passkey\'s public key and your games so they sync.']
  ]
});
// build.js adds every other page's questions, with their answers, below.
PAGES[PAGES.length - 1].allQuestions = true;

module.exports = { SITE: SITE, FACTS: FACTS, NAV: NAV, PAGES: PAGES, more: more, graphBase: graphBase, TRACKED: TRACKED };
