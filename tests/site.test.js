// The plain pages, sitemap, robots.txt and llms.txt (D44). Node only (reads
// files), like api.test.js; not listed in tests/index.html.
'use strict';
var fs = require('fs'), path = require('path');
var assert = require('./assert.js');
var B = require('../tools/site/build.js'), C = require('../tools/site/pages.js');
var WEB = B.WEB;

function read(f) { return fs.readFileSync(path.join(WEB, f), 'utf8'); }
function exists(f) { return fs.existsSync(path.join(WEB, f)); }
function meta(html, attr, name) {
  var m = html.match(new RegExp('<meta ' + attr + '="' + name + '" content="([^"]*)"'));
  return m ? m[1] : null;
}
function jsonld(html) {
  var out = [], re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, m;
  while ((m = re.exec(html))) out.push(JSON.parse(m[1]));
  return out;
}
// A site URL or relative link → the file that serves it.
function fileFor(href) {
  var u = href.replace(/^https:\/\/guavachess\.com\//, '').replace(/^\.?\//, '').split('#')[0].split('?')[0];
  if (u === '' || u === '.') return 'index.html';
  return /\.[a-z0-9]+$/.test(u) ? u : u + '.html';
}

module.exports = {
  'generated pages are up to date (run node tools/site/build.js)': function () {
    var files = B.build();
    Object.keys(files).forEach(function (f) {
      assert.ok(exists(f), f + ' missing');
      assert.ok(read(f) === files[f], f + ' is out of date');
    });
  },

  'every page has a title, description, canonical, card and structured data': function () {
    ['index.html'].concat(C.PAGES.map(function (p) { return p.slug + '.html'; })).forEach(function (f) {
      var h = read(f), t = (h.match(/<title>([^<]*)<\/title>/) || [])[1];
      assert.ok(t && t.length >= 20 && t.length <= 70, f + ': title length ' + (t && t.length));
      var d = meta(h, 'name', 'description');
      assert.ok(d && d.length >= 70 && d.length <= 160, f + ': description length ' + (d && d.length));
      assert.ok(/<link rel="canonical" href="https:\/\/guavachess\.com\/[a-z-]*">/.test(h), f + ': canonical');
      var img = meta(h, 'property', 'og:image');
      assert.ok(img && exists(fileFor(img)), f + ': og:image file ' + img);
      assert.ok(meta(h, 'name', 'twitter:card') === 'summary_large_image', f + ': twitter card');
      var ld = jsonld(h);
      assert.ok(ld.length === 1 && ld[0]['@graph'].length >= 2, f + ': JSON-LD graph');
      assert.ok((h.match(/<h1[ >]/g) || []).length === 1, f + ': one h1');
      assert.ok(/<html lang="en">/.test(h), f + ': lang');
    });
  },

  'the homepage says what the game is in structured data': function () {
    var g = jsonld(read('index.html'))[0]['@graph'];
    var app = g.filter(function (x) { return [].concat(x['@type']).indexOf('WebApplication') >= 0; })[0];
    assert.ok(app && app.offers.price === '0' && app.applicationCategory === 'GameApplication', 'WebApplication with a free offer');
    assert.ok(!app.aggregateRating, 'no made-up ratings');
    app.screenshot.forEach(function (s) { assert.ok(exists(fileFor(s)), 'screenshot ' + s); });
  },

  'links on the plain pages lead somewhere': function () {
    C.PAGES.map(function (p) { return p.slug + '.html'; }).concat(['index.html', '404.html']).forEach(function (f) {
      var h = read(f), re = /(?:href|src|srcset)="([^"]+)"/g, m;
      while ((m = re.exec(h))) {
        var u = m[1];
        if (/^https?:/.test(u) && !/^https:\/\/guavachess\.com\//.test(u)) continue;
        if (/^mailto:/.test(u)) { assert.ok(u === 'mailto:support@guavachess.com', f + ': unexpected email ' + u); continue; }
        assert.ok(exists(fileFor(u)), f + ': broken link ' + u);
      }
    });
  },

  'sitemap lists the homepage and every page, robots points at it': function () {
    var sm = read('sitemap.xml');
    assert.ok(sm.indexOf('<loc>https://guavachess.com/</loc>') > 0, 'homepage in sitemap');
    C.PAGES.forEach(function (p) { assert.ok(sm.indexOf('<loc>https://guavachess.com/' + p.slug + '</loc>') > 0, p.slug + ' in sitemap'); });
    var rb = read('robots.txt');
    assert.ok(/^Sitemap: https:\/\/guavachess\.com\/sitemap\.xml$/m.test(rb), 'robots Sitemap line');
    assert.ok(/^Allow: \/$/m.test(rb) && !/^Disallow: \/$/m.test(rb), 'robots allows the site');
  },

  'llms.txt follows llmstxt.org: H1, summary, link sections': function () {
    var t = read('llms.txt').split('\n');
    assert.ok(t[0] === '# Guava Chess', 'H1 first');
    assert.ok(/^> /.test(t[2]), 'blockquote summary');
    var links = read('llms.txt').match(/\]\((https:\/\/guavachess\.com\/[^)]*)\)/g) || [];
    assert.ok(links.length >= C.PAGES.length + 1, 'links to every page');
    links.forEach(function (l) { var u = l.slice(2, -1); assert.ok(exists(fileFor(u)), 'llms.txt link ' + u); });
    var full = read('llms-full.txt');
    C.PAGES.forEach(function (p) { p.faq.forEach(function (q) { assert.ok(full.indexOf(q[1]) >= 0, 'llms-full has answer: ' + q[0]); }); });
    assert.ok(full.indexOf('<') < 0, 'llms-full is plain text');
  },

  'every page names the game and its maker in structured data, the same as the homepage': function () {
    var want = JSON.stringify(C.graphBase());
    ['index.html'].concat(C.PAGES.map(function (p) { return p.slug + '.html'; })).forEach(function (f) {
      var g = jsonld(read(f))[0]['@graph'];
      assert.ok(JSON.stringify(g.slice(0, 3)) === want, f + ': WebSite, Organization and app nodes');
    });
    var app = C.graphBase()[2];
    assert.ok(app.softwareHelp.url === 'https://guavachess.com/faq' && exists('faq.html'), 'help page exists');
  },

  'the coach pages exist, are linked from the homepage, and claim no more than the game does': function () {
    ['ai-chess-coach', 'personal-chess-coach', 'faq'].forEach(function (s) {
      assert.ok(C.PAGES.some(function (p) { return p.slug === s; }), s + ' page');
      assert.ok(read('sitemap.xml').indexOf('/' + s + '</loc>') > 0, s + ' in sitemap');
    });
    assert.ok(read('index.html').indexOf('href="ai-chess-coach"') > 0, 'homepage links the coach page');
    // Only some of the 74 curriculum skills are spotted in play; say so.
    var live = Object.keys(require('../web/curriculum.js').live()).length + require('../web/principles.js').IDS.length;
    assert.ok(C.TRACKED === live && live < 74, 'tracked count');
    C.PAGES.forEach(function (p) {
      var all = p.body.join(' ') + JSON.stringify(p.faq);
      assert.ok(!/(each|every) of (the )?74/.test(all) && !/for 74 skills/.test(all), p.slug + ': does not claim all 74 skills are tracked');
    });
  },
  'pages stay true to what ships (D50, D51, D53)': function () {
    C.PAGES.forEach(function (p) {
      var all = p.body.join(' ') + JSON.stringify(p.faq);
      // D50 measured about one shortlist chance a game: never promise more.
      assert.ok(!/two or three times a game/.test(all), p.slug + ': no promise of 2-3 chances a game');
      // Import exists (D51).
      assert.ok(!/import games from other sites yet|Not yet\. Guava coaches the games you play/.test(all), p.slug + ': import is not "not yet"');
    });
    assert.ok(read('index.html').indexOf('href="chess-bot-that-plays-your-weaknesses"') > 0, 'homepage links the steering page');
    assert.ok(/weak spots/.test((read('index.html').match(/<title>([^<]*)<\/title>/) || [])[1]), 'homepage title leads with the steering');
  },

  'every answer has its own anchor, and the questions page answers every question in place': function () {
    var h = read('faq.html');
    C.PAGES.forEach(function (p) {
      var own = read(p.slug + '.html'), ids = (own.match(/ id="[^"]+"/g) || []);
      assert.ok(ids.length === new Set(ids).size, p.slug + ': ids are unique');
      p.faq.forEach(function (q) {
        assert.ok(own.indexOf('<details id="' + B.qid(q[0]) + '">') >= 0, p.slug + ': anchor for ' + q[0]);
        if (p.slug === 'faq') return;
        var id = p.slug + '-' + B.qid(q[0]), at = h.indexOf('<details id="' + id + '">');
        assert.ok(at > 0, 'faq has ' + q[0]);
        var tail = h.slice(at, h.indexOf('</details>', at));
        assert.ok(tail.indexOf(q[1].replace(/&/g, '&amp;').replace(/'/g, "'").replace(/"/g, '&quot;')) > 0, 'faq answers ' + q[0] + ' in place');
      });
    });
    var ids = (h.match(/ id="[^"]+"/g) || []);
    assert.ok(ids.length === new Set(ids).size, 'faq ids are unique');
  },


  'the IndexNow key file is served and matches the ping script': function () {
    var key = (fs.readFileSync(path.join(__dirname, '..', 'tools', 'site', 'indexnow.js'), 'utf8').match(/var KEY = '([0-9a-f]{32})'/) || [])[1];
    assert.ok(key && exists(key + '.txt') && read(key + '.txt') === key, 'web/<key>.txt holds the key');
  },

  'the pages say what the AI is, and claim no strength for our own engine': function () {
    var t = read('llms.txt'), full = read('llms-full.txt');
    assert.ok(/The AI is Maia-2, a neural network/.test(t) && /no large language model and no Stockfish/.test(t), 'llms.txt says what the AI is');
    assert.ok(full.indexOf('What makes it AI?') >= 0, 'llms-full answers what makes it AI');
    C.PAGES.forEach(function (p) {
      var all = p.body.join(' ') + JSON.stringify(p.faq);
      assert.ok(!/master level|own chess engine and pattern/.test(all), p.slug + ': no strength claim for our engine');
    });
  },

  'the plain pages need no script but the theme, and are not hidden from crawlers': function () {
    C.PAGES.forEach(function (p) {
      var h = read(p.slug + '.html');
      var scripts = h.match(/<script[^>]*>/g) || [];
      assert.ok(scripts.every(function (s) { return /src="theme\.js"|application\/ld\+json/.test(s); }), p.slug + ': only theme.js');
      assert.ok(!/noindex/.test(h), p.slug + ': indexable');
    });
  }
};
