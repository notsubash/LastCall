ALTER TABLE grants ADD COLUMN lease_owner TEXT;
ALTER TABLE grants ADD COLUMN lease_until TEXT;
ALTER TABLE buffer_requests ADD COLUMN grant_id INTEGER;
ALTER TABLE users ADD COLUMN last_sync_at TEXT;
ALTER TABLE users ADD COLUMN orgs_synced_at TEXT;

-- Per-user tables keyed by Buffer IDs: user_id leads the primary key.

CREATE TABLE organizations (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE channels (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  service TEXT NOT NULL,
  timezone TEXT,
  is_disconnected INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE posts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'draft')),
  due_at TEXT,
  share_mode TEXT,
  text_excerpt TEXT NOT NULL CHECK (length(text_excerpt) <= 80),
  text_hash TEXT NOT NULL,
  tag_ids TEXT, -- JSON array
  updated_at TEXT NOT NULL,
  last_seen_sync TEXT,
  left_queue_at TEXT,
  PRIMARY KEY (user_id, id)
);

CREATE TABLE post_links (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  match_key TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('text', 'metadata')),
  PRIMARY KEY (user_id, post_id, match_key)
);

CREATE TABLE held_tags (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (user_id, org_id, name)
);

CREATE TABLE sample_posts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);

-- Shared tables: no user_id.

CREATE TABLE links (
  match_key TEXT PRIMARY KEY,
  display_url TEXT NOT NULL,
  checker_id TEXT NOT NULL,
  next_check_at TEXT NOT NULL
);

CREATE TABLE evidence (
  id INTEGER PRIMARY KEY,
  match_key TEXT NOT NULL,
  tier INTEGER NOT NULL,
  source TEXT NOT NULL,
  says TEXT,
  reason TEXT,
  detail TEXT,
  raw_excerpt TEXT,
  fetched_at TEXT NOT NULL
);

CREATE TABLE verdicts (
  id INTEGER PRIMARY KEY,
  match_key TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('fresh', 'stale', 'cant_check')),
  reason TEXT,
  tier_used INTEGER,
  evidence_ids TEXT, -- JSON array
  decided_at TEXT NOT NULL
);

CREATE TABLE demo_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_stock', 'sold_out')),
  updated_at TEXT NOT NULL
);

INSERT INTO demo_items (id, kind, state, updated_at)
VALUES ('lastcall-tee', 'product', 'in_stock', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Surrogate-ID tables: every row carries user_id, and the index leads with it.

CREATE TABLE holds (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  org_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  original_due_at TEXT,
  original_share_mode TEXT,
  tag_ids_before TEXT, -- JSON array
  reason TEXT NOT NULL,
  causing_tier INTEGER,
  evidence_id INTEGER,
  tagless INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('holding', 'held', 'failed', 'restoring', 'restored', 'released')),
  last_error TEXT,
  held_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX holds_user_post ON holds (user_id, post_id);

CREATE TABLE buffer_writes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  hold_id INTEGER,
  kind TEXT NOT NULL CHECK (kind IN ('hold', 'restore')),
  request_body TEXT NOT NULL,
  sent_at TEXT,
  result TEXT,
  reconciled_at TEXT
);
CREATE INDEX buffer_writes_user_post ON buffer_writes (user_id, post_id);

CREATE TABLE activity_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  refs TEXT -- JSON
);
CREATE INDEX activity_log_user_at ON activity_log (user_id, at);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX notifications_user_created ON notifications (user_id, created_at);
