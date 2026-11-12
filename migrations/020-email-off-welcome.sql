-- Email off: 1 when the user gets their alerts and digest only in Discord or Slack. Honoured only while a team
-- webhook is connected; the sign-in-again (reconnect) and welcome emails always go out.
ALTER TABLE users ADD COLUMN email_off INTEGER NOT NULL DEFAULT 0;
-- The welcome email is a notifications row keyed welcome:<user id>, sent once. Everyone already signed in counts as
-- welcomed, so nobody gets one mid-judging.
INSERT OR IGNORE INTO notifications (user_id, event, dedupe_key, created_at, sent_at)
SELECT id, 'welcome', 'welcome:' || id, created_at, created_at FROM users;
