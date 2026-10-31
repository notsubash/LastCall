-- The email outbox (W3.6): the post an email is about, what it needs to render, and failed send attempts.
ALTER TABLE notifications ADD COLUMN post_id TEXT;
ALTER TABLE notifications ADD COLUMN refs TEXT; -- JSON
ALTER TABLE notifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
-- Rows queued before emails existed (phase 1-2 heads-ups) describe old changes: never send them.
UPDATE notifications SET sent_at = created_at WHERE sent_at IS NULL;
