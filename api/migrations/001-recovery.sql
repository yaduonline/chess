-- D35: recovery codes. Applied to production D1 on 2026-12-08.
ALTER TABLE accounts ADD COLUMN recovery TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_recovery ON accounts(recovery);
