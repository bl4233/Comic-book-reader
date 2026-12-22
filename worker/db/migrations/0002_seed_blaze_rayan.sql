-- Seed the first two requested family profile names and their initial roles.
-- These are initial database values, not name-based authorization rules. Runtime checks read family_profiles.role.
-- They remain disabled and cannot authenticate until an administrator sets a PIN.
ALTER TABLE family_profiles
  ADD COLUMN pin_configured INTEGER NOT NULL DEFAULT 0
  CHECK (pin_configured IN (0, 1));

INSERT OR IGNORE INTO family_profiles (
  id, display_name, avatar_key, role, pin_salt, pin_hash, pin_kdf, pin_iterations,
  is_active, auth_version, sort_order, created_at, updated_at, pin_configured
) VALUES
  (
    'profile_blaze', 'Blaze', 'blaze', 'admin',
    lower(hex(randomblob(16))), lower(hex(randomblob(32))),
    'PBKDF2-SHA-256', 310000,
    0, 1, 10, unixepoch(), unixepoch(), 0
  ),
  (
    'profile_rayan', 'Rayan', 'rayan', 'member',
    lower(hex(randomblob(16))), lower(hex(randomblob(32))),
    'PBKDF2-SHA-256', 310000,
    0, 1, 20, unixepoch(), unixepoch(), 0
  );

INSERT OR IGNORE INTO profile_audit_events (
  id, actor_type, actor_id, event_type, target_type, target_id,
  result, safe_metadata_json, created_at
) VALUES
  (
    'seed_profile_blaze_v1', 'system', NULL, 'profile.seeded',
    'profile', 'profile_blaze', 'success',
    '{"is_active":false,"pin_configured":false,"role":"admin","source":"initial_named_profile_seed"}',
    unixepoch()
  ),
  (
    'seed_profile_rayan_v1', 'system', NULL, 'profile.seeded',
    'profile', 'profile_rayan', 'success',
    '{"is_active":false,"pin_configured":false,"source":"initial_named_profile_seed"}',
    unixepoch()
  );
