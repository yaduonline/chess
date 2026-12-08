/*
 * Guava Chess — worker. Runs the search and the opponent off the main
 * thread, with the same files the tests use. game.js falls back to running
 * these on the main thread when workers are unavailable (file://).
 */
importScripts('engine.js', 'search.js', 'learner.js', 'mentor.js', 'concepts.js', 'turn.js');
self.onmessage = function (e) {
  var r = self.GuavaTurn.handle(e.data);
  self.postMessage({ id: e.data.id, result: r });
};
