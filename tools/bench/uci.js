// Minimal UCI driver for the benchmark grader (Stockfish). No dependencies.
// Stockfish is used only offline, as the grader: it is never shipped in
// web/ or the apps (DECISIONS D3). Set STOCKFISH to its path if it is not
// on PATH.
'use strict';
var spawn = require('child_process').spawn;

function Engine(opts) {
  opts = opts || {};
  var bin = process.env.STOCKFISH || 'stockfish';
  this.p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  this.buf = '';
  this.waiters = [];
  var self = this;
  this.p.stdout.on('data', function (d) {
    self.buf += d;
    var lines = self.buf.split('\n');
    self.buf = lines.pop();
    lines.forEach(function (l) { if (self.onLine) self.onLine(l.trim()); });
  });
  this.send('uci');
  this.send('setoption name Threads value ' + (opts.threads || 1));
  this.send('setoption name Hash value ' + (opts.hash || 64));
  this.multipv = 0;
}
Engine.prototype.send = function (s) { this.p.stdin.write(s + '\n'); };
Engine.prototype.ready = function () {
  var self = this;
  return new Promise(function (res) {
    self.onLine = function (l) { if (l === 'readyok') { self.onLine = null; res(); } };
    self.send('isready');
  });
};
// Analyse a FEN. Returns [{ uci, cp, mate }] best first, scores from the
// side to move. `mate` is moves to mate (+ we mate, - we get mated).
Engine.prototype.analyse = async function (fen, depth, multipv) {
  multipv = multipv || 1;
  if (multipv !== this.multipv) { this.send('setoption name MultiPV value ' + multipv); this.multipv = multipv; }
  await this.ready();
  var self = this;
  return new Promise(function (res) {
    var lines = {};
    self.onLine = function (l) {
      if (l.indexOf('info ') === 0 && l.indexOf(' pv ') > 0 && l.indexOf(' score ') > 0) {
        var t = l.split(' ');
        var k = t.indexOf('multipv'), n = k >= 0 ? +t[k + 1] : 1;
        var s = t.indexOf('score'), kind = t[s + 1], v = +t[s + 2];
        if (t[s + 3] === 'lowerbound' || t[s + 3] === 'upperbound') return;
        var pv = t.indexOf('pv');
        lines[n] = { uci: t[pv + 1], cp: kind === 'cp' ? v : null, mate: kind === 'mate' ? v : null };
      } else if (l.indexOf('bestmove') === 0) {
        self.onLine = null;
        var out = [];
        for (var i = 1; i <= multipv; i++) if (lines[i]) out.push(lines[i]);
        res(out);
      }
    };
    self.send('position fen ' + fen);
    self.send('go depth ' + depth);
  });
};
Engine.prototype.quit = function () { this.send('quit'); };

// A score in centipawns, with mates mapped to large values (as Lichess does
// for its winning-chances curve, a mate is certain).
function cpOf(line) {
  if (!line) return null;
  if (line.mate != null) return line.mate > 0 ? 100000 - line.mate : -100000 - line.mate;
  return line.cp;
}

module.exports = { Engine: Engine, cpOf: cpOf };
