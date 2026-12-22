# Doomsday Archive — data model and API contract

This is the contract for the family-library backend. The initial D1 schema migration is at `worker/db/migrations/0001_family_profiles.sql`; it defines `family_profiles.role` (`admin` or `member`) and a unique administrator-role index. Migration `0002_seed_blaze_rayan.sql` seeds Blaze as `admin` and Rayan as `member`. This is role data, not hard-coded authorization: runtime checks must use the authenticated profile's stored role, never its display name. Future role changes must update the database through an admin-only operation. Both are intentionally inactive and PIN-unconfigured until their distinct PINs are set. Neither migration has been applied: no production D1 database is bound yet. The live Worker still uses the shared archive password.

## API conventions

- All protected endpoints are same-origin HTTPS and require a valid server-side session.
- JSON responses use `Cache-Control: no-store` for profile, permission, progress and roadmap data.
- Comic assets are streamed through the Worker after authorization. Never return a public B2 URL.
- Use opaque resource IDs. Validate all IDs, page indices, enum values, file keys and request sizes at the Worker.
- For state-changing requests, validate the same-origin header and use CSRF protection.
- Admin endpoints additionally require an administrator session.
- Use consistent errors: `400` invalid input, `401` no/expired session, `403` denied, `404` unavailable resource, `409` state conflict, `413` upload too large, `429` throttled, `500/502` service/storage issue.
- Do not reveal whether a non-visible issue exists when a profile lacks access; prefer a consistent not-found/forbidden policy.

---

## 1. Authentication and sessions

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/admin/login` | Public + throttle | Administrator PIN login. |
| POST | `/api/auth/profile/login` | Public + throttle | Family profile ID + PIN login. |
| GET | `/api/auth/session` | Session | Current subject, display profile, role, expiry. |
| POST | `/api/auth/logout` | Session | Revoke current session and clear cookie. |
| GET | `/api/auth/sessions` | Admin | List active sessions by profile/device and last seen. |
| DELETE | `/api/auth/sessions/:sessionId` | Admin | Revoke one session. |
| POST | `/api/auth/sessions/revoke-profile` | Admin | Revoke all sessions for a profile. |

Login returns only the new session status and safe profile metadata. It never returns the PIN hash, salt or bearer token. The session cookie is HttpOnly; session tokens are hashed in D1.

## 2. Profiles and PIN administration

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/admin/profiles` | Admin | List the six family profiles and active state. |
| POST | `/api/admin/profiles` | Admin | Create a profile during initial setup or approved replacement. |
| PATCH | `/api/admin/profiles/:profileId` | Admin | Update display name, avatar or active state. |
| POST | `/api/admin/profiles/:profileId/reset-pin` | Admin | Set a new PIN; increment auth version and revoke sessions. |
| POST | `/api/admin/admin-pin/reset` | Admin + step-up | Rotate the separate admin PIN. |
| GET | `/api/profiles/me` | Profile session | Current profile identity and preferences. |
| PATCH | `/api/profiles/me` | Profile session | Only self-service display preferences; no role/PIN changes. |

PIN reset payloads must never be echoed or logged. Initial six profiles are created by a deliberate setup operation, not by a public signup endpoint.

## 3. Library and catalogue

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/library` | Session | Accessible collections with accessible series/issue counts. |
| GET | `/api/collections` | Session | Collections visible to this profile. |
| GET | `/api/collections/:id` | Session + ACL | Collection details and accessible children. |
| GET | `/api/series` | Session + ACL | Visible series list/search. |
| GET | `/api/series/:id` | Session + ACL | Series metadata and visible issue/edition list. |
| GET | `/api/issues/:id` | Session + ACL | Issue/collected-edition metadata and asset readiness. |
| GET | `/api/search?q=...` | Session + ACL | Search only resources the current profile can see. |

Catalogue metadata keeps an audit status: `Verified`, `Probable` or `Unresolved`. Completeness must be a separate field; a Verified source hash does not mean issue boundaries are Verified.

## 4. Comic assets and upload/import

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/issues/:id/assets` | Session + issue ACL | List logical reader assets/segments. |
| GET | `/api/assets/:assetId` | Session + asset ACL | Stream asset; supports Range, If-Range and HEAD. |
| POST | `/api/admin/imports` | Admin | Create an incremental import job/manifest. |
| GET | `/api/admin/imports/:id` | Admin | Review validation, upload and verification status. |
| POST | `/api/admin/imports/:id/validate` | Admin | Recheck hashes, metadata and duplicate status. |
| POST | `/api/admin/imports/:id/commit` | Admin | Register verified uploaded assets in D1. |
| POST | `/api/admin/assets/:id/replace` | Admin + confirmation | Intentional asset replacement with old version record. |
| DELETE | `/api/admin/assets/:id` | Admin + confirmation | Retire an asset; does not delete original local source. |

### Upload protocol

The current multipart endpoints can be retained behind the admin import workflow:

1. `POST /api/uploads/initiate`
2. `PUT /api/uploads/part?key=...&uploadId=...&partNumber=...`
3. `POST /api/uploads/complete`
4. `POST /api/uploads/abort`

The future form should take an `importId` and server-generated object key, not trust an arbitrary client key. Validate the asset format and maximum size. Verify object size/metadata after completion before making it visible. Never overwrite an existing issue silently.

## 5. Permissions

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/admin/profiles/:profileId/permissions` | Admin | View grants and denies. |
| PUT | `/api/admin/profiles/:profileId/permissions` | Admin | Replace a profile's permission set transactionally. |
| POST | `/api/admin/profiles/:profileId/permissions` | Admin | Add a grant/deny for a collection, series or issue. |
| DELETE | `/api/admin/profiles/:profileId/permissions/:grantId` | Admin | Remove a grant. |

Every read, list, search, asset and download endpoint calls the same authorization service. Client-side filtering is cosmetic and not a security boundary.

## 6. Reading progress and explicit completion

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/profiles/me/progress` | Profile session | Get current profile's latest positions and completion states. |
| GET | `/api/issues/:id/progress` | Profile session + ACL | Get profile's progress for one issue. |
| PUT | `/api/issues/:id/progress` | Profile session + ACL | Upsert page index, page count and timestamp. |
| POST | `/api/issues/:id/complete` | Profile session + ACL | Explicitly mark issue complete. |
| DELETE | `/api/issues/:id/complete` | Profile session + ACL | Undo completion as an explicit action. |

Progress payload:

```json
{
  "pageIndex": 41,
  "pageCount": 176,
  "readerMode": "paged",
  "updatedAt": "server-generated"
}
```

The server should use its own timestamp. Debounce writes on the client (e.g. every few page turns or 10 seconds) and always flush on reader exit/page hide when possible. A completion row is independent; loading or reaching the final page must not create it.

Conflict policy: latest server timestamp wins for a progress position. A completion is an explicit durable event; a later page position cannot silently erase it. Admin correction is audited.

## 7. Roadmaps and group unlock

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/roadmaps` | Profile session | List active roadmaps for this profile. |
| GET | `/api/roadmaps/:id` | Participant | Roadmap, checkpoint state, participant avatars and dates. |
| GET | `/api/roadmaps/:id/progress` | Participant | Group completion status. |
| POST | `/api/admin/roadmaps` | Admin | Create a roadmap. |
| PATCH | `/api/admin/roadmaps/:id` | Admin | Edit/activate/archive roadmap. |
| POST | `/api/admin/roadmaps/:id/participants` | Admin | Add a family participant. |
| DELETE | `/api/admin/roadmaps/:id/participants/:profileId` | Admin | Remove/deactivate participant. |
| POST | `/api/admin/roadmaps/:id/checkpoints` | Admin | Create a checkpoint with sort order. |
| PATCH | `/api/admin/checkpoints/:id` | Admin | Edit checkpoint title/description/order. |
| PUT | `/api/admin/checkpoints/:id/items` | Admin | Assign issues/collected editions to the checkpoint. |
| POST | `/api/admin/checkpoints/:id/override` | Admin | Override lock with mandatory reason. |
| POST | `/api/roadmaps/:roadmapId/checkpoints/:checkpointId/complete` | Participant + assigned issue completion | Explicit participant checkpoint completion if every assigned item is complete. |

Unlock is computed server-side in a D1 transaction. The server obtains the active participant set and counts completion rows for the current checkpoint. If every active participant has completed it (or an audited override exists), the next checkpoint becomes available. Do not trust a client-supplied “everyone completed” boolean.

## 8. Administration and audit

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET | `/api/admin/dashboard` | Admin | Profile, storage, import and roadmap summary. |
| GET | `/api/admin/audit-events` | Admin | Filtered security/admin activity log. |
| GET | `/api/admin/storage` | Admin | Provider, bytes, object versions and free-tier headroom. |
| GET | `/api/admin/health` | Admin | D1/storage configuration and safe service status. |

Audit events should include actor type/ID, action, resource type/ID, server timestamp, result, request correlation ID and safe metadata. Avoid storing IPs in raw form; if rate limiting needs a stable bucket, use a keyed hash and short retention.

---

## 9. Initial D1 table outline

The SQL migration should be split into additive, reversible migrations. This outline is the logical contract, not executable production SQL.

```text
family_profiles
  id PK
  display_name
  avatar_key
  role ('admin'|'member')
  pin_hash
  pin_salt
  pin_configured (0 until an administrator sets a PIN)
  is_active
  auth_version
  created_at
  updated_at

admin_credentials
  id PK (singleton)
  pin_hash
  pin_salt
  auth_version
  updated_at

sessions
  id PK
  subject_type ('admin'|'profile')
  profile_id FK nullable
  token_hash UNIQUE
  created_at / last_seen_at / expires_at / revoked_at
  device_label

login_attempts
  bucket_key PK
  window_started_at
  failed_count
  locked_until

collections
  id PK
  title / description / sort_order / is_visible

series
  id PK
  title / publisher / year_start
  verification_status
  source_ref

issues
  id PK
  series_id FK
  issue_number / publication_year / display_title
  completeness
  verification_status
  source_ref

collection_items
  collection_id FK
  resource_type ('series'|'issue')
  resource_id
  sort_order

asset_objects
  id PK
  provider
  object_key
  format
  size_bytes
  sha256
  asset_status
  created_at

issue_assets
  issue_id FK
  asset_id FK
  page_start nullable
  page_end nullable

profile_permissions
  id PK
  profile_id FK
  resource_type
  resource_id
  effect ('allow'|'deny')
  created_by
  created_at

reading_progress
  profile_id FK
  issue_id FK
  page_index
  page_count
  updated_at
  device_session_id
  UNIQUE(profile_id, issue_id)

issue_completions
  profile_id FK
  issue_id FK
  completed_at
  completed_by_session
  UNIQUE(profile_id, issue_id)

roadmaps
  id PK
  title / description / is_active / created_by

roadmap_participants
  roadmap_id FK
  profile_id FK
  is_active
  joined_at
  UNIQUE(roadmap_id, profile_id)

roadmap_checkpoints
  id PK
  roadmap_id FK
  sort_order
  title / description
  unlock_policy

checkpoint_items
  checkpoint_id FK
  issue_id FK
  sort_order

checkpoint_completions
  checkpoint_id FK
  profile_id FK
  completed_at
  completion_source
  UNIQUE(checkpoint_id, profile_id)

checkpoint_overrides
  id PK
  checkpoint_id FK
  admin_session_id FK
  reason
  created_at

audit_events
  id PK
  actor_type / actor_id
  event_type
  resource_type / resource_id
  result / request_id
  safe_metadata_json
  created_at
```

### Required indexes

- `sessions(token_hash)`, `sessions(profile_id, revoked_at, expires_at)`
- `login_attempts(locked_until)`
- `issues(series_id, publication_year, issue_number)`
- `asset_objects(provider, object_key)` unique
- `issue_assets(issue_id)`, `issue_assets(asset_id)`
- `profile_permissions(profile_id, resource_type, resource_id)`
- `reading_progress(profile_id, updated_at)`
- `issue_completions(profile_id, completed_at)`
- `roadmap_participants(roadmap_id, is_active)`
- `roadmap_checkpoints(roadmap_id, sort_order)`
- `checkpoint_completions(checkpoint_id, profile_id)`
- `audit_events(created_at, actor_id, event_type)`

### Data integrity

- Add foreign keys with explicit delete behavior; don't cascade-delete audit logs.
- Add CHECK constraints for status/effect/role enumerations and non-negative page counts.
- Wrap profile permission replacement, checkpoint completion/unlock and import commit in transactions.
- Keep the master catalogue/audit files as source evidence. D1 is the live app index; do not rewrite audit records to make imports appear more complete.