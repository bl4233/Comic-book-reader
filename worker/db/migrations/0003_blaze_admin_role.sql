-- Grant administrator role to Blaze; Rayan remains a standard family profile.
ALTER TABLE family_profiles
  ADD COLUMN role TEXT NOT NULL DEFAULT 'member'
  CHECK (role IN ('admin', 'member'));

UPDATE family_profiles
SET role = 'admin',
    is_active = 0,
    pin_configured = 0,
    updated_at = unixepoch()
WHERE id = 'profile_blaze';

UPDATE family_profiles
SET role = 'member',
    is_active = 0,
    pin_configured = 0,
    updated_at = unixepoch()
WHERE id = 'profile_rayan';

INSERT OR IGNORE INTO profile_audit_events (
  id, actor_type, actor_id, event_type, target_type, target_id,
  result, safe_metadata_json, created_at
) VALUES (
  'grant_admin_blaze_v1', 'system', NULL, 'profile.role_assigned',
  'profile', 'profile_blaze', 'success',
  '{"role":"admin","pin_configured":false,"is_active":false}',
  unixepoch()
);
