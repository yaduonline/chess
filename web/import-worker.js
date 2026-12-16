/*
 * Guava Chess — import worker (D51). Judges imported games one at a time
 * off the main thread, with the same files as play and the tests, so the
 * board stays free while a batch of games is read. No Maia-2 here: judging
 * needs only the search, the detectors and the principles.
 *
 * in:  { id, item, profile }        out: { id, ply, of } while it works,
 *                                        then { id, record } or { id, error }
 */
importScripts('engine.js', 'nnue-weights.js', 'nnue.js', 'search.js', 'learner.js', 'mentor.js', 'concepts.js', 'chance.js', 'curriculum.js', 'principles.js', 'analysis.js', 'turn.js', 'import.js');

self.onmessage = function (e) {
  var q = e.data, last = 0;
  try {
    var rec = self.ChessImport.analyse(q.item, q.profile, null, function (ply, of) {
      var now = Date.now();
      if (now - last > 250 || ply === of) { last = now; self.postMessage({ id: q.id, ply: ply, of: of }); }
    });
    self.postMessage({ id: q.id, record: rec });
  } catch (err) {
    self.postMessage({ id: q.id, error: String(err && err.message || err) });
  }
};
