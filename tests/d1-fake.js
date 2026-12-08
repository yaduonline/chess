// A stand-in for Cloudflare D1 over Node's built-in SQLite, for api.test.js.
// Implements the parts the Worker uses: prepare().bind().run/first/all, batch.
'use strict';
var DatabaseSync = require('node:sqlite').DatabaseSync;
var fs = require('fs');
var path = require('path');

function fakeD1() {
  var db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(path.join(__dirname, '../api/schema.sql'), 'utf8'));
  function stmt(sql, args) {
    return {
      bind: function () { return stmt(sql, Array.prototype.slice.call(arguments)); },
      run: async function () { db.prepare(sql).run.apply(db.prepare(sql), args || []); return { success: true }; },
      first: async function () { var s = db.prepare(sql); var r = s.get.apply(s, args || []); return r ? Object.assign({}, r) : null; },
      all: async function () { var s = db.prepare(sql); return { results: s.all.apply(s, args || []).map(function (r) { return Object.assign({}, r); }) }; },
      _exec: function () { var s = db.prepare(sql); s.run.apply(s, args || []); }
    };
  }
  return {
    prepare: function (sql) { return stmt(sql, []); },
    batch: async function (list) {
      db.exec('BEGIN');
      try { list.forEach(function (s) { s._exec(); }); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      return list.map(function () { return { success: true }; });
    },
    raw: db
  };
}
module.exports = fakeD1;
