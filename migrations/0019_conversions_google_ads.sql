CREATE TABLE google_keys (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, account_id TEXT NOT NULL,
  login_account_id TEXT, conversion_customer_id TEXT NOT NULL,
  api_version TEXT NOT NULL, token_cipher TEXT NOT NULL, cipher_context TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  customer_data_terms INTEGER NOT NULL DEFAULT 0,
  enhanced_leads_enabled INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER, created_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE google_conversions (
  key_id TEXT NOT NULL REFERENCES google_keys(id), id TEXT NOT NULL, resource_name TEXT NOT NULL,
  name TEXT NOT NULL, conversion_type TEXT NOT NULL, category TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0, 1)),
  synced_at INTEGER NOT NULL, PRIMARY KEY(key_id, id)
);
ALTER TABLE connections ADD COLUMN google_key_id TEXT REFERENCES google_keys(id);
CREATE INDEX connections_google_key ON connections(google_key_id);
CREATE TABLE google_mappings (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  event_name TEXT NOT NULL, conversion_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('leads', 'enhancement')),
  PRIMARY KEY(connection_id, event_name)
);
ALTER TABLE events ADD COLUMN delivery_mode TEXT;
ALTER TABLE events ADD COLUMN google_request_id TEXT;
ALTER TABLE events ADD COLUMN google_submitted_at INTEGER;
ALTER TABLE events ADD COLUMN google_customer_id TEXT;
ALTER TABLE events ADD COLUMN google_transaction_id TEXT;
CREATE UNIQUE INDEX google_transaction_dedup ON events(google_customer_id, dataset_id, test_mode, delivery_mode, google_transaction_id) WHERE provider = 'google';
