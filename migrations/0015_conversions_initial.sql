PRAGMA foreign_keys = ON;

CREATE TABLE admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'viewer')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX single_owner ON admins(role) WHERE role = 'owner';
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE sources (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, website_url TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id),
  provider TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  api_version TEXT NOT NULL,
  token_cipher TEXT NOT NULL,
  test_mode INTEGER NOT NULL DEFAULT 1 CHECK(test_mode IN (0, 1)),
  test_event_code TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(source_id, provider)
);
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id),
  name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL, revoked_at INTEGER, last_used_at INTEGER
);
CREATE INDEX api_keys_source ON api_keys(source_id);
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources(id),
  connection_id TEXT NOT NULL REFERENCES connections(id),
  provider TEXT NOT NULL, dataset_id TEXT NOT NULL,
  event_name TEXT NOT NULL, event_id TEXT NOT NULL, event_time INTEGER NOT NULL,
  test_mode INTEGER NOT NULL CHECK(test_mode IN (0, 1)),
  payload_cipher TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'retry', 'delivered', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT (unixepoch()),
  lease_token TEXT, lease_until INTEGER,
  error_code TEXT, error_message TEXT, trace_id TEXT,
  match_fields TEXT NOT NULL, value REAL, currency TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), delivered_at INTEGER,
  UNIQUE(source_id, provider, dataset_id, test_mode, event_name, event_id)
);
CREATE INDEX events_due ON events(status, next_attempt_at, lease_until);
CREATE INDEX events_created ON events(created_at DESC);
CREATE INDEX events_source ON events(source_id, created_at DESC);
CREATE TABLE delivery_attempts (
  id TEXT PRIMARY KEY, event_row_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL, status TEXT NOT NULL, http_status INTEGER,
  error_code TEXT, message TEXT, trace_id TEXT, duration_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX attempts_event ON delivery_attempts(event_row_id, created_at DESC);
CREATE TABLE conversion_audit_log (
  id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX audit_created ON conversion_audit_log(created_at DESC);
