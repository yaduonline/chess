/*
 * Guava Chess — worker. Runs the search and the opponent off the main
 * thread, with the same files the tests use. game.js falls back to running
 * these on the main thread when workers are unavailable (file://), and then
 * the opponent plays without Maia-2.
 *
 * Maia-2 (~20 MiB) loads in the background when the worker starts. Until it
 * is ready, or if it can't load (offline on a first visit, old browser, out
 * of memory), the opponent uses its built-in human prior. Nothing waits.
 */
importScripts('engine.js', 'nnue-weights.js', 'nnue.js', 'search.js', 'learner.js', 'mentor.js', 'concepts.js', 'chance.js', 'curriculum.js', 'principles.js', 'analysis.js', 'why.js', 'maia.js', 'book-data.js', 'book.js', 'turn.js');

var MAIA_URL = 'maia/maia2-rapid.q8.bin';
var maia = null;

try {
  fetch(MAIA_URL).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.arrayBuffer();
  }).then(function (buf) {
    maia = self.ChessMaia.load(buf);
    self.postMessage({ maia: 'ready' });
  }).catch(function (e) {
    self.postMessage({ maia: 'unavailable', why: String(e && e.message || e) });
  });
} catch (e) { self.postMessage({ maia: 'unavailable', why: String(e && e.message || e) }); }

self.onmessage = function (e) {
  var r = self.GuavaTurn.handle(e.data, maia);
  self.postMessage({ id: e.data.id, result: r });
};
