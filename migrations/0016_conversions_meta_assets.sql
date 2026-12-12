-- Preserve the original authenticated-encryption context while importing saved tokens.
CREATE TABLE meta_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_cipher TEXT NOT NULL,
  cipher_context TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE meta_pixels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT INTO meta_keys (id, name, token_cipher, cipher_context, created_at, updated_at)
SELECT c.id, s.name || ' Meta anahtarı', c.token_cipher, 'connection:' || c.id, c.created_at, c.updated_at
FROM connections c JOIN sources s ON s.id = c.source_id WHERE c.provider = 'meta';
INSERT INTO meta_pixels (id, name)
SELECT c.dataset_id, min(s.name) || ' Pixel' FROM connections c
JOIN sources s ON s.id = c.source_id WHERE c.provider = 'meta' GROUP BY c.dataset_id;
ALTER TABLE connections ADD COLUMN meta_key_id TEXT REFERENCES meta_keys(id);
UPDATE connections SET meta_key_id = id WHERE provider = 'meta';
CREATE INDEX connections_meta_key ON connections(meta_key_id);
