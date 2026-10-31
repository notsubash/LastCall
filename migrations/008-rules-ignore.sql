-- Auto-hold rules per reason (FR-F5), all Notify by default: no row means Notify. scope_host '' = every host;
-- SHOP_HOST for the sample-post rule (D3, phase 4).
CREATE TABLE rules (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  scope_host TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('notify', 'hold')),
  PRIMARY KEY (user_id, reason, scope_host)
);
-- "Ignore this link" (FR-F4): the link stays listed but no longer counts toward the post verdict.
ALTER TABLE post_links ADD COLUMN ignored INTEGER NOT NULL DEFAULT 0;
