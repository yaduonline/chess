-- Guava Chess accounts and sync (DECISIONS D27-D29). D1 (SQLite).
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,            -- random, also the WebAuthn user handle
  name TEXT NOT NULL,             -- display name, the player's profile name
  profile TEXT NOT NULL,          -- profile id the records belong to
  identity TEXT NOT NULL,         -- records.identityOf(profile) JSON
  game TEXT,                      -- game in progress JSON, last writer wins
  game_at INTEGER,
  created INTEGER NOT NULL,
  recovery TEXT,                  -- sha256 hex of the recovery code (D35)
  handle TEXT                     -- lower-case username, unique (D42); name keeps its case
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_handle ON accounts(handle);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_recovery ON accounts(recovery);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,            -- credential id, base64url
  account TEXT NOT NULL,
  spki TEXT NOT NULL,             -- public key, SubjectPublicKeyInfo, base64url
  alg INTEGER NOT NULL,           -- COSE: -7 ES256, -257 RS256
  sign_count INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passkeys_account ON passkeys(account);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  kind TEXT NOT NULL,             -- 'register' | 'login'
  account TEXT,                   -- for register: the new account id
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY,          -- sha256 of the bearer token
  account TEXT NOT NULL,
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  account TEXT NOT NULL,
  id TEXT NOT NULL,               -- record id from the device
  ended INTEGER NOT NULL,
  body TEXT NOT NULL,             -- record JSON (web/records.js)
  UNIQUE (account, id)
);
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
