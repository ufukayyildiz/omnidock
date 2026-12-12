-- Historical delivered payloads have already been erased. Unknown pages stay NULL.
ALTER TABLE events ADD COLUMN event_source_url TEXT;
