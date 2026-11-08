-- ADR-0012: chat alerts. The user's Discord or Slack incoming webhook, sealed (it is a secret: anyone holding it can
-- post to that channel), and per notification when it was posted there and how many tries failed.
ALTER TABLE users ADD COLUMN webhook_sealed TEXT;
ALTER TABLE notifications ADD COLUMN posted_at TEXT;
ALTER TABLE notifications ADD COLUMN post_attempts INTEGER NOT NULL DEFAULT 0;
