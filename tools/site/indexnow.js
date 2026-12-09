// Tells Bing, Yandex, Seznam, Naver and others (IndexNow, indexnow.org)
// that guavachess.com's pages changed, so they recrawl in hours rather than
// weeks. Bing's index also feeds ChatGPT search and Copilot. Google does not
// use IndexNow; it reads sitemap.xml (resubmit in Search Console).
// The key is public by design: web/2033becacf651a1dbf260feab08b6ec1.txt proves we own the site.
// Run after a deploy that changes the pages: node tools/site/indexnow.js
'use strict';
var https = require('https'), fs = require('fs'), path = require('path');
var KEY = '2033becacf651a1dbf260feab08b6ec1';
var sm = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'sitemap.xml'), 'utf8');
var urls = (sm.match(/<loc>[^<]+<\/loc>/g) || []).map(function (l) { return l.slice(5, -6); });
var body = JSON.stringify({ host: 'guavachess.com', key: KEY, keyLocation: 'https://guavachess.com/' + KEY + '.txt', urlList: urls });
var req = https.request({ host: 'api.indexnow.org', path: '/indexnow', method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) } }, function (res) {
  var out = ''; res.on('data', function (d) { out += d; });
  res.on('end', function () { console.log('IndexNow ' + res.statusCode + ' for ' + urls.length + ' URLs ' + out); process.exit(res.statusCode < 300 ? 0 : 1); });
});
req.on('error', function (e) { console.error(e.message); process.exit(1); });
req.end(body);
