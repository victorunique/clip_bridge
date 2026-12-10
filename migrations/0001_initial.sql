-- ClipBridge initial D1 SQLite schema (TDD v2.0 section 4.1 & 4.2)

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  auth_epoch INTEGER NOT NULL DEFAULT 1 CHECK (auth_epoch >= 1),
  schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version >= 1)
);

INSERT OR IGNORE INTO settings (id, auth_epoch, schema_version)
VALUES (1, 1, 1);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  verifier_version TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL,
  remember INTEGER NOT NULL DEFAULT 0 CHECK (remember IN (0, 1)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_windows (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_windows_expires_at ON auth_windows (expires_at);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'file')),
  state TEXT NOT NULL CHECK (state IN ('uploading', 'ready', 'deleting')),
  name TEXT,
  mime TEXT,
  text_body TEXT,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  accounting_bucket TEXT NOT NULL CHECK (accounting_bucket IN ('reserved', 'used', 'text')),
  object_key TEXT UNIQUE,
  code TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  ready_at INTEGER,
  expires_at INTEGER,
  ttl_seconds INTEGER NOT NULL CHECK (ttl_seconds IN (3600, 86400, 604800)),
  request_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_items_state_created
  ON items (state, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_items_state_expires
  ON items (state, expires_at);

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL UNIQUE REFERENCES items (id) ON DELETE CASCADE,
  r2_upload_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('single', 'multipart')),
  state TEXT NOT NULL CHECK (state IN ('initializing', 'open', 'completing', 'aborting')),
  deadline_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  part_size INTEGER NOT NULL CHECK (part_size > 0),
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_uploads_state_deadline
  ON uploads (state, deadline_at);

CREATE TABLE IF NOT EXISTS upload_parts (
  upload_id TEXT NOT NULL REFERENCES uploads (id) ON DELETE CASCADE,
  part_no INTEGER NOT NULL CHECK (part_no >= 1),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  etag TEXT,
  state TEXT NOT NULL CHECK (state IN ('writing', 'done')),
  lease_token TEXT,
  lease_until INTEGER,
  PRIMARY KEY (upload_id, part_no)
);

CREATE TABLE IF NOT EXISTS quota (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  file_used INTEGER NOT NULL DEFAULT 0 CHECK (file_used >= 0),
  file_reserved INTEGER NOT NULL DEFAULT 0 CHECK (file_reserved >= 0),
  text_used INTEGER NOT NULL DEFAULT 0 CHECK (text_used >= 0),
  cap_bytes INTEGER NOT NULL DEFAULT 5000000000 CHECK (cap_bytes >= 0),
  text_cap_bytes INTEGER NOT NULL DEFAULT 104857600 CHECK (text_cap_bytes >= 0),
  CHECK (file_used + file_reserved <= cap_bytes),
  CHECK (text_used <= text_cap_bytes)
);

INSERT OR IGNORE INTO quota (id, file_used, file_reserved, text_used, cap_bytes, text_cap_bytes)
VALUES (1, 0, 0, 0, 5000000000, 104857600);

CREATE TABLE IF NOT EXISTS operation_budget (
  month_utc TEXT NOT NULL,
  class TEXT NOT NULL CHECK (class IN ('A', 'B')),
  attempted INTEGER NOT NULL DEFAULT 0 CHECK (attempted >= 0),
  limit_count INTEGER NOT NULL CHECK (limit_count >= 0),
  PRIMARY KEY (month_utc, class)
);

CREATE TABLE IF NOT EXISTS request_tombstones (
  request_key TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  result_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_tombstones_expires_at
  ON request_tombstones (expires_at);

-- Atomic quota maintenance triggers (TDD v2.0 section 4.2)

CREATE TRIGGER IF NOT EXISTS trg_items_insert_quota
AFTER INSERT ON items
BEGIN
  UPDATE quota
  SET
    file_reserved = file_reserved + CASE WHEN NEW.accounting_bucket = 'reserved' THEN NEW.size_bytes ELSE 0 END,
    file_used = file_used + CASE WHEN NEW.accounting_bucket = 'used' THEN NEW.size_bytes ELSE 0 END,
    text_used = text_used + CASE WHEN NEW.accounting_bucket = 'text' THEN NEW.size_bytes ELSE 0 END
  WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_items_transition_reserved_to_used
AFTER UPDATE OF accounting_bucket ON items
WHEN OLD.accounting_bucket = 'reserved' AND NEW.accounting_bucket = 'used'
BEGIN
  UPDATE quota
  SET
    file_reserved = file_reserved - OLD.size_bytes,
    file_used = file_used + NEW.size_bytes
  WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS trg_items_delete_quota
AFTER DELETE ON items
BEGIN
  UPDATE quota
  SET
    file_reserved = file_reserved - CASE WHEN OLD.accounting_bucket = 'reserved' THEN OLD.size_bytes ELSE 0 END,
    file_used = file_used - CASE WHEN OLD.accounting_bucket = 'used' THEN OLD.size_bytes ELSE 0 END,
    text_used = text_used - CASE WHEN OLD.accounting_bucket = 'text' THEN OLD.size_bytes ELSE 0 END
  WHERE id = 1;
END;
