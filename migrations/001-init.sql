CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  buffer_account_id TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  session_epoch INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE grants (
  id INTEGER PRIMARY KEY,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE, -- NULL until the account read
  access_enc TEXT NOT NULL,
  refresh_enc TEXT NOT NULL,
  version INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'uncertain', 'needs_reconnect')),
  created_at TEXT NOT NULL
);

CREATE TABLE buffer_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  purpose TEXT NOT NULL,
  status INTEGER, -- HTTP status; NULL while in flight
  ratelimit TEXT,
  ratelimit_policy TEXT,
  at TEXT NOT NULL
);
