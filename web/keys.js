/*
 * Guava Chess — key moments (D58). No DOM.
 *
 * When the opponent's move leaves the player a chance on this game's
 * shortlist (turn.js opp.key), the game says the next move matters, without
 * naming the pattern. After the player moves it either congratulates them
 * or, if the chance went by, says honestly how good their own move was and
 * offers to reveal the idea. A missed chance is not a bad move: a player can
 * miss the pattern and still play a good move, and the words say so.
 *
 *   alert()                        → { title, text } before the move
 *   outcome(opp, quality, opts)    → { kind, grade, text, reveal } after it
 *       opp: turn.js opportunity for the player's move (deep check), or null
 *       quality: learner moveQuality { loss, best } (cp, player's view)
 *       opts.retry: the move was played again after a take-back
 *   grade(quality)                 → 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'
 *   stats(records)                 → did a revealed pattern get found next time?
 *
 * The measure (D58): the Lichess study (stage 0, D49 doc) found that meeting
 * a pattern without feedback barely teaches. Key moments are the feedback
 * under test. stats() compares, for each pattern, the next chance after one
 * that was found, missed and revealed, or missed and left alone.
 */
(function (root) {
  'use strict';

  var CFG = {
    // The mover's winning chances, Lichess's curve; the same k and drops as
    // analysis.js CFG (tests check they stay equal), so "good move" here
    // means what the review calls good.
    k: 0.00368208, best: 1.5, inaccuracy: 5, mistake: 10, blunder: 15,
    // At most this many alerts a game, so a game where the deep check keeps
    // disagreeing with the quick one doesn't become a string of alarms.
    // Guess: the shortlist aims at 2-3 chances a game (D31).
    maxAlerts: 4
  };

  function winPct(cp) {
    if (cp == null) return 50;
    if (cp > 99000) return 100;
    if (cp < -99000) return 0;
    return 50 + 50 * (2 / (1 + Math.exp(-CFG.k * cp)) - 1);
  }

  function grade(q) {
    if (!q || typeof q.loss !== 'number') return null;
    var drop = winPct(q.best) - winPct(q.best - q.loss);
    if (drop <= CFG.best) return 'best';
    if (drop < CFG.inaccuracy) return 'good';
    if (drop < CFG.mistake) return 'inaccuracy';
    if (drop < CFG.blunder) return 'mistake';
    return 'blunder';
  }

  // Before the move. No pattern, no square: the player still has to see it.
  function alert() {
    return { title: 'Key moment', text: 'Your next move matters for your progress. Take your time.' };
  }

  function outcome(opp, quality, opts) {
    opts = opts || {};
    var g = grade(quality);
    if (opp && opp.found) {
      return { kind: 'found', grade: g, reveal: false,
        // Why it works, in one clause from the detector (D67): "knight fork
        // on f7 hitting queen and rook".
        text: (opts.retry ? 'That\'s the idea: ' + opp.label : 'You found it: ' + opp.label) + (opp.detail ? ', ' + opp.detail : '') + (opts.retry ? '.' : '. Well spotted!') };
    }
    if (opp) {
      var t = g === 'best' || g === 'good' ? 'Good move. There was an even stronger idea here, though.'
        : g === 'inaccuracy' ? 'A playable move, though there was a stronger idea here.'
        : 'There was a stronger idea here.';
      return { kind: 'missed', grade: g, reveal: true, text: t };
    }
    // The deeper check after the move found no pattern to win with (the
    // quick check before it can be wrong). Say how the move was, honestly.
    if (g === 'best' || g === 'good' || g == null) return { kind: 'fine', grade: g, reveal: false, text: g === 'best' ? 'Strong move. Well played.' : 'Good move.' };
    return { kind: 'better', grade: g, reveal: true, text: 'There was a better move here.' };
  }

  // Over a player's records in time order: for each pattern chance after a
  // key moment, what happened at the next chance of that pattern (alerted or
  // not). Buckets by what happened at the key moment.
  //   { alerts, found, missed, revealed,
  //     next: { found: {n, found}, revealed: {n, found}, missed: {n, found} } }
  function stats(records) {
    var out = { alerts: 0, found: 0, missed: 0, revealed: 0,
      next: { found: { n: 0, found: 0 }, revealed: { n: 0, found: 0 }, missed: { n: 0, found: 0 } } };
    var waiting = {};   // concept → bucket name, until its next chance
    (records || []).slice().sort(function (a, b) { return (a.ended || 0) - (b.ended || 0); }).forEach(function (rec) {
      (rec.plies || []).forEach(function (x) {
        if (!x.opp) return;
        var c = x.opp.concept;
        if (waiting[c]) {
          var b = out.next[waiting[c]];
          b.n++; if (x.opp.found) b.found++;
          delete waiting[c];
        }
        if (!x.key || x.key.retry) return;
        out.alerts++;
        if (x.opp.found) { out.found++; waiting[c] = 'found'; }
        else {
          out.missed++;
          if (x.key.revealed) { out.revealed++; waiting[c] = 'revealed'; } else waiting[c] = 'missed';
        }
      });
    });
    return out;
  }

  // Add one player's stats() to a running total (the admin page's all
  // players line).
  function add(a, b) {
    ['alerts', 'found', 'missed', 'revealed'].forEach(function (k) { a[k] += b[k]; });
    ['found', 'revealed', 'missed'].forEach(function (k) { a.next[k].n += b.next[k].n; a.next[k].found += b.next[k].found; });
    return a;
  }

  // One line for the admin page.
  function line(s) {
    function pct(b) { return b.n ? b.found + '/' + b.n : '–'; }
    if (!s.alerts) return 'No key moments yet.';
    return s.alerts + ' key moments: found ' + s.found + ', missed ' + s.missed + ' (' + s.revealed + ' revealed). ' +
      'Next chance of the same pattern found: after a find ' + pct(s.next.found) + ', after a reveal ' + pct(s.next.revealed) +
      ', after a miss left alone ' + pct(s.next.missed) + '.';
  }

  var api = { CFG: CFG, alert: alert, outcome: outcome, grade: grade, stats: stats, add: add, line: line, winPct: winPct };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessKeys = api;
})(typeof self !== 'undefined' ? self : this);
