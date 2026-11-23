-- Whether people use Lastcall, without cookies or trackers: when a signed-in user last opened it (to the hour), and a
-- count of views per public page per day, with no address, browser or person attached.
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
CREATE TABLE page_views (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, page)
);
