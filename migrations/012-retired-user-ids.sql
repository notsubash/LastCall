-- User IDs freed by "delete my data" are never given out again: a session cookie is the signed user ID and epoch,
-- so a reused ID would let an old cookie open the next new account (FR-A5, L20). Only the number is kept.
CREATE TABLE retired_user_ids (id INTEGER PRIMARY KEY);
