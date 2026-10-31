-- Every Buffer write goes in the WAL (non-negotiable 5): tags, test posts and their deletion too, which have no hold
-- and no single post. SQLite can't alter a CHECK constraint, so the table is rebuilt with its rows.
CREATE TABLE buffer_writes_v1 (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT,
  hold_id INTEGER,
  kind TEXT NOT NULL CHECK (kind IN ('hold', 'restore', 'createTag', 'createPost', 'deletePost')),
  request_body TEXT NOT NULL,
  sent_at TEXT,
  result TEXT,
  reconciled_at TEXT
);
INSERT INTO buffer_writes_v1 (id, user_id, post_id, hold_id, kind, request_body, sent_at, result, reconciled_at)
  SELECT id, user_id, post_id, hold_id, kind, request_body, sent_at, result, reconciled_at FROM buffer_writes;
DROP TABLE buffer_writes;
ALTER TABLE buffer_writes_v1 RENAME TO buffer_writes;
CREATE INDEX buffer_writes_user_post ON buffer_writes (user_id, post_id);
