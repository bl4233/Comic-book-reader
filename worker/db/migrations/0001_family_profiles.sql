PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS family_profiles (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 48),
  avatar_key TEXT NOT NULL DEFAULT 'doom',
  -- Authorization is role-based data. Application code must never infer roles from display names.
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_kdf TEXT NOT NULL DEFAULT 'PBKDF2-SHA-256',
  pin_iterations INTEGER NOT NULL CHECK (pin_iterations >= 100000),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  auth_version INTEGER NOT NULL DEFAULT 1 CHECK (auth_version >= 1),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_family_profiles_active_order
  ON family_profiles(is_active, sort_order);

-- A single family profile may hold the administrator role.
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_profiles_single_admin
  ON family_profiles(role) WHERE role = 'admin';

CREATE TABLE IF NOT EXISTS profile_sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES family_profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  auth_version INTEGER NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Unknown device',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_profile_sessions_profile
  ON profile_sessions(profile_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS profile_login_attempts (
  bucket_hash TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  locked_until INTEGER
);

CREATE INDEX IF NOT EXISTS idx_profile_login_attempts_locked
  ON profile_login_attempts(locked_until);

CREATE TABLE IF NOT EXISTS reading_progress (
  profile_id TEXT NOT NULL REFERENCES family_profiles(id) ON DELETE CASCADE,
  asset_key TEXT NOT NULL,
  page_index INTEGER NOT NULL CHECK (page_index >= 0),
  page_count INTEGER NOT NULL CHECK (page_count > 0),
  reader_mode TEXT NOT NULL DEFAULT 'paged'
    CHECK (reader_mode IN ('paged', 'double', 'vertical')),
  updated_at INTEGER NOT NULL,
  device_session_id TEXT REFERENCES profile_sessions(id) ON DELETE SET NULL,
  PRIMARY KEY (profile_id, asset_key),
  CHECK (page_index < page_count)
);

CREATE INDEX IF NOT EXISTS idx_reading_progress_profile_updated
  ON reading_progress(profile_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS issue_completions (
  profile_id TEXT NOT NULL REFERENCES family_profiles(id) ON DELETE CASCADE,
  asset_key TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  completed_by_session TEXT REFERENCES profile_sessions(id) ON DELETE SET NULL,
  PRIMARY KEY (profile_id, asset_key)
);

CREATE TABLE IF NOT EXISTS profile_audit_events (
  id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('admin', 'profile', 'system')),
  actor_id TEXT,
  event_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  result TEXT NOT NULL DEFAULT 'success'
    CHECK (result IN ('success', 'denied', 'failure')),
  safe_metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_audit_events_created
  ON profile_audit_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profile_audit_events_actor
  ON profile_audit_events(actor_type, actor_id, created_at DESC);
