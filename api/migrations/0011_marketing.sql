-- Marketing status snapshots (the Marketing page in the admin area). Safe to run more than once (IF NOT EXISTS).
-- Run ONCE on the live database after pulling (or from Actions: migrate).
CREATE TABLE IF NOT EXISTS marketing_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taken_at TEXT NOT NULL,
  body TEXT NOT NULL                     -- the cleaned snapshot as JSON (see api/src/lib/marketing.mjs)
);
CREATE INDEX IF NOT EXISTS marketing_snapshots_taken ON marketing_snapshots (taken_at);
