-- D42: every player has a username, unique across all players, any case.
ALTER TABLE accounts ADD COLUMN handle TEXT;   -- lower-case username; NULL for accounts made before D42 until they pick one
CREATE UNIQUE INDEX IF NOT EXISTS accounts_handle ON accounts(handle);
