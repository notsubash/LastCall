-- Verdict engine v1: the Checking verdict (rule 6), conflicts, notices and the first tier-3 sighting.
-- SQLite can't alter a CHECK constraint, so the table is rebuilt with its rows.
CREATE TABLE verdicts_v1 (
  id INTEGER PRIMARY KEY,
  match_key TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('fresh', 'stale', 'cant_check', 'checking')),
  reason TEXT,
  tier_used INTEGER,
  conflicts TEXT, -- JSON array
  notice TEXT,
  needs_confirmation TEXT,
  evidence_ids TEXT, -- JSON array
  decided_at TEXT NOT NULL
);
INSERT INTO verdicts_v1 (id, match_key, verdict, reason, tier_used, evidence_ids, decided_at)
  SELECT id, match_key, verdict, reason, tier_used, evidence_ids, decided_at FROM verdicts;
DROP TABLE verdicts;
ALTER TABLE verdicts_v1 RENAME TO verdicts;
