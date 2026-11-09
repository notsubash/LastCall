-- ADR-0012, amended: Discord and Slack at once. One sealed webhook per user and service, with when it was connected
-- (only changes after that are posted to it), and per message and service whether it was posted and how many tries
-- failed. A webhook saved under 018 (users.webhook_sealed) is moved here at startup, where it can be decrypted to
-- tell which service it is (adoptLegacyWebhooks); the per-notification columns 018 added give way to deliveries.
CREATE TABLE team_webhooks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discord', 'slack')),
  sealed TEXT NOT NULL,
  connected_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
);
CREATE TABLE alert_deliveries (
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discord', 'slack')),
  posted_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (notification_id, kind)
);
ALTER TABLE notifications DROP COLUMN posted_at;
ALTER TABLE notifications DROP COLUMN post_attempts;
