-- FR-C4: each post's image and video URLs, and what the latest reachability check found. Notify-only.
CREATE TABLE post_assets (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  url TEXT NOT NULL,
  problem TEXT, -- NULL when the last check found nothing wrong
  checked_at TEXT,
  PRIMARY KEY (user_id, post_id, url)
);
