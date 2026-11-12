-- Settings → Preferences: the zone the app shows times in (Activity, evidence, sync times). NULL means the zone of
-- the user's first channel in Buffer, or UTC without one.
ALTER TABLE users ADD COLUMN time_zone TEXT;
