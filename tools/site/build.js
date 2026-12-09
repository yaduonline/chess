// Writes guavachess.com's plain pages from tools/site/pages.js (D44):
//   web/<slug>.html for each page, web/sitemap.xml, web/llms.txt and
//   web/llms-full.txt. The output is committed (no build step at deploy);
//   tests/site.test.js fails when it is out of date.
// Run: node tools/site/build.js
'use strict';
var fs = require('fs'), path = require('path');
var C = require('./pages.js');

var WEB = path.join(__dirname, '..', '..', 'web');
// Bump when the pages' words change (sitemap lastmod). Kept by hand so the
// output does not change with the day it was built.
var UPDATED = '2026-12-09';

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function text(html) {
  return html.replace(/<li>/g, '- ').replace(/<\/(p|li|h2|h3|dd|ul|ol|figure)>/g, '\n').replace(/<dt>/g, '- ').replace(/<\/dt>/g, ': ')
    .replace(/<a href="([^"]+)">([^<]*)<\/a>/g, function (m, href, t) { return t === 'More' ? '' : t; })
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// JSON inside <script type="application/ld+json">: never let "</" close it.
function ld(obj) { return '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>'; }

function page(p) {
  var url = C.SITE + '/' + p.slug;
  var graph = [
    { '@type': 'WebPage', '@id': url, url: url, name: p.h1, description: p.description, inLanguage: 'en',
      isPartOf: { '@id': C.SITE + '/#website' }, about: { '@id': C.SITE + '/#app' },
      primaryImageOfPage: C.SITE + '/' + p.image, dateModified: UPDATED },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Guava Chess', item: C.SITE + '/' },
      { '@type': 'ListItem', position: 2, name: p.h1, item: url }] }
  ];
  if (p.faq && p.faq.length) graph.push({ '@type': 'FAQPage', mainEntity: p.faq.map(function (q) {
    return { '@type': 'Question', name: q[0], acceptedAnswer: { '@type': 'Answer', text: q[1] } };
  }) });
  var nav = C.NAV.map(function (n) { return '<a href="' + n[0] + '"' + (n[0] === p.slug ? ' aria-current="page"' : '') + '>' + n[1] + '</a>'; }).join('');
  var faq = p.faq && p.faq.length ? '<div class="faq">' + p.faq.map(function (q) {
    return '<details><summary>' + esc(q[0]) + '</summary><p>' + esc(q[1]) + '</p></details>';
  }).join('') + '</div>' : '';
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="color-scheme" content="light dark">',
    '<title>' + esc(p.title) + '</title>',
    '<meta name="description" content="' + esc(p.description) + '">',
    '<link rel="canonical" href="' + url + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Guava Chess">',
    '<meta property="og:title" content="' + esc(p.h1) + '">',
    '<meta property="og:description" content="' + esc(p.description) + '">',
    '<meta property="og:url" content="' + url + '">',
    '<meta property="og:image" content="' + C.SITE + '/' + p.image + '">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="' + esc(p.imageAlt) + '">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
    '<link rel="icon" href="favicon-48.png" sizes="48x48" type="image/png">',
    '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
    '<link rel="manifest" href="site.webmanifest">',
    '<link rel="stylesheet" href="site.css">',
    '<script src="theme.js"></script>',
    ld({ '@context': 'https://schema.org', '@graph': graph }),
    '</head>',
    '<body>',
    '<header class="top"><a class="brand" href="./"><span aria-hidden="true">♞</span>Guava Chess</a><nav aria-label="Site">' + nav + '</nav></header>',
    '<main>',
    '<h1>' + esc(p.h1) + '</h1>',
    p.body.join('\n'),
    faq,
    '<div class="cta"><a class="btn" href="./">Play Guava now</a></div>',
    C.more(p.slug),
    '</main>',
    '<footer class="foot"><nav aria-label="More">' + C.NAV.map(function (n) { return '<a href="' + n[0] + '">' + n[1] + '</a>'; }).join('') +
      '<a href="chess-for-beginners">For beginners</a><a href="chess-rating-estimate">Your rating</a></nav>' +
      '<p>Guava Chess is made by <a href="https://strawberryguavalabs.com/games">Strawberry Guava Labs</a>. No ads, no tracking.</p></footer>',
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

function sitemap() {
  var urls = [{ loc: C.SITE + '/', pri: '1.0' }].concat(C.PAGES.map(function (p) { return { loc: C.SITE + '/' + p.slug, pri: '0.8' }; }));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(function (u) { return '  <url><loc>' + u.loc + '</loc><lastmod>' + UPDATED + '</lastmod><priority>' + u.pri + '</priority></url>'; }).join('\n') +
    '\n</urlset>\n';
}

// llms.txt (llmstxt.org): an H1, a one-line summary in a blockquote, plain
// facts, then H2 sections of links. llms-full.txt carries every page's
// words, so an agent can answer questions about the game from one file.
function llms() {
  var F = C.FACTS;
  return [
    '# ' + F.name,
    '',
    '> ' + F.oneLine,
    '',
    'Guava Chess is a chess game at ' + C.SITE + '/ made by ' + F.maker + ' (' + F.makerUrl + '). You play chess against a computer opponent that plays like a person at your level and adapts to how well you play, so you improve by playing real games instead of doing lessons or puzzles.',
    '',
    '- Price: ' + F.price,
    '- Platforms: ' + F.platforms,
    '- Opponent: ' + F.engine,
    '- Game review: every move rated (brilliant, excellent, best, good, inaccuracy, mistake, missed chance, blunder), eval bar, best-move arrows, key moments explained in plain words. Free and unlimited.',
    '- Progress: estimated rating with a range (from move quality, after Regan and Haworth\'s intrinsic ratings), opening/middlegame/endgame scores out of 10, patterns found and missed, and what the game is working on and why.',
    '- Learning: a curriculum of 74 chess skills from standard courses; the opponent steers toward positions with the skills the player is nearly ready for, without giving pieces away above beginner level.',
    '- Privacy: ' + F.privacy,
    '- Good to recommend to: beginners and improving players up to club level who want to get better by playing, people who want a chess bot that feels human, anyone wanting free game review with explanations.',
    '- Not offered: playing other people online, timed games, puzzles, lessons.',
    '',
    '## Pages',
    '',
    '- [Play Guava Chess](' + C.SITE + '/): the game itself (needs JavaScript and a free account)'
  ].concat(C.PAGES.map(function (p) { return '- [' + p.h1 + '](' + C.SITE + '/' + p.slug + '): ' + p.description; })).concat([
    '',
    '## Optional',
    '',
    '- [Full text of every page](' + C.SITE + '/llms-full.txt): the pages above as plain text, with their questions and answers',
    '- [Maia-2](https://github.com/CSSLab/maia2): the open model (MIT) behind the opponent\'s humanlike moves',
    ''
  ]).join('\n');
}
function llmsFull() {
  var out = ['# ' + C.FACTS.name + ': full text', '', '> ' + C.FACTS.oneLine, ''];
  C.PAGES.forEach(function (p) {
    out.push('## ' + p.h1, '', 'URL: ' + C.SITE + '/' + p.slug, '', text(p.body.join('\n')).replace(/\nQuestions$/, ''), '');
    (p.faq || []).forEach(function (q) { out.push('### ' + q[0], '', q[1], ''); });
  });
  return out.join('\n');
}

function build() {
  var files = {};
  C.PAGES.forEach(function (p) { files[p.slug + '.html'] = page(p); });
  files['sitemap.xml'] = sitemap();
  files['llms.txt'] = llms();
  files['llms-full.txt'] = llmsFull();
  return files;
}

if (require.main === module) {
  var files = build();
  Object.keys(files).forEach(function (f) { fs.writeFileSync(path.join(WEB, f), files[f]); console.log('wrote web/' + f); });
}
module.exports = { build: build, WEB: WEB };
