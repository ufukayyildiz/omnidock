ALTER TABLE events ADD COLUMN page_domain TEXT;
ALTER TABLE events ADD COLUMN visit_page_id TEXT;
-- URLs retained by Dockzon already have their query and fragment removed.
UPDATE events SET page_domain = lower(substr(
  substr(event_source_url, instr(event_source_url, '://') + 3), 1,
  instr(substr(event_source_url, instr(event_source_url, '://') + 3) || '/', '/') - 1
)) WHERE event_source_url IS NOT NULL;
CREATE INDEX events_domain_created ON events(page_domain, created_at DESC);
CREATE INDEX events_visit_page ON events(source_id, visit_page_id);
CREATE TABLE visit_pages (
  source_id TEXT NOT NULL REFERENCES sources(id),
  page_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  page_url TEXT NOT NULL,
  country TEXT,
  page_depth INTEGER NOT NULL,
  referrer TEXT NOT NULL,
  is_returning INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(source_id, page_id)
);
CREATE INDEX visit_pages_created ON visit_pages(created_at);
CREATE TABLE admin_preferences (
  admin_id TEXT PRIMARY KEY REFERENCES admins(id) ON DELETE CASCADE,
  event_columns TEXT NOT NULL
);
