-- D39: anonymous diagnostic logs from every install, signed in or not.
CREATE TABLE IF NOT EXISTS diag (
  install TEXT NOT NULL,          -- random id made on the device, nothing else
  game INTEGER NOT NULL,          -- the game's id (its start time, ms)
  at INTEGER NOT NULL,            -- last upload, ms
  flags TEXT NOT NULL,            -- comma list of problem kinds, '' if none
  body TEXT NOT NULL,             -- the game's diag JSON plus a few counts
  PRIMARY KEY (install, game)
);
CREATE INDEX IF NOT EXISTS diag_at ON diag(at);
