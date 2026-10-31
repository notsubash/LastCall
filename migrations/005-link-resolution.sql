-- Shortener resolution (FR-C2): where a short link pointed, the hops, and when. Reused for 24 hours.
ALTER TABLE links ADD COLUMN resolved_url TEXT;
ALTER TABLE links ADD COLUMN resolved_chain TEXT; -- JSON array, the short URL first
ALTER TABLE links ADD COLUMN resolved_at TEXT;
