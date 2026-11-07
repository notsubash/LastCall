-- FR-G3: a daily digest instead of per-change emails. NULL means per-change; a zone means one digest at 08:00 there.
ALTER TABLE users ADD COLUMN digest_timezone TEXT;
ALTER TABLE users ADD COLUMN digest_sent_day TEXT; -- the local day of the last digest
