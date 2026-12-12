CREATE TABLE linkedin_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  account_id TEXT NOT NULL,
  api_version TEXT NOT NULL,
  token_cipher TEXT NOT NULL,
  cipher_context TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  synced_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE linkedin_conversions (
  key_id TEXT NOT NULL REFERENCES linkedin_keys(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  conversion_type TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
  synced_at INTEGER NOT NULL,
  PRIMARY KEY(key_id, id)
);
ALTER TABLE connections ADD COLUMN linkedin_key_id TEXT REFERENCES linkedin_keys(id);
CREATE INDEX connections_linkedin_key ON connections(linkedin_key_id);
CREATE TABLE linkedin_mappings (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  event_name TEXT NOT NULL,
  conversion_id TEXT NOT NULL,
  PRIMARY KEY(connection_id, event_name)
);
