# Doomsday Archive — implementation roadmap

**Status date:** 22 December 2026  
**Repository:** `bl4233/Comic-book-reader`  
**Current deploy:** Cloudflare Worker static assets + Worker API  
**Current comic storage:** private Backblaze B2 bucket `doomsday-comics`, region `us-east-005`

This is the repository-aware plan for turning the current private reader into the family comic library. It separates features already present from planned work. No D1 database, family account, migration, new cloud resource, paid service, or additional comic upload is created by this document.

---

## 1. Current environment and verified baseline

### Project layout

The active package is:

```text
.doomsday-archive-deploy/
├── public/                 # PWA manifest, app icon, service worker
├── src/
│   ├── App.jsx             # Library inventory and navigation
│   ├── AuthGate.jsx        # Current single-password gate
│   ├── BulkUploader.jsx    # CBZ multipart upload UI
│   ├── ComicReader.jsx     # CBZ reader and local reading state
│   ├── ReadingJourney.jsx  # Source-aware Doom → Secret Wars roadmap
│   ├── data/catalogue.json # Legacy audit catalogue; not bundled by Library UI
│   └── styles.css
├── worker/
│   └── index.js            # Auth, B2 listing, private GET/HEAD, multipart API
├── docs/
├── index.html
├── package.json
└── wrangler.jsonc
```

Dependencies currently include React 18, Vite 6, lucide-react, JSZip and aws4fetch. The frontend is built into `dist/` and deployed as Worker static assets. The Worker handles `/api/*` before static-asset fallback. The current setup is not Cloudflare Pages plus a separate Worker; it is one Worker with static assets.

### Verified infrastructure

- Cloudflare Worker `doomsday-archive` is already deployed.
- The B2 bucket is private. The Worker signs S3-compatible calls; browser code never receives B2 credentials.
- The current B2 application key is scoped to the archive bucket and `comics/` prefix.
- The Worker can list comic objects, stream authenticated GET/HEAD responses, forward byte-range requests, and perform multipart CBZ uploads.
- Current authentication is one shared archive password and one seven-day HMAC-signed cookie. It is not six family profiles.
- Current reading position and explicit completion state are local browser storage only. They do not synchronize between devices.
- The current asset index is the B2 listing. Library cards are derived from stored object keys, not from a catalogue of unavailable titles.
- A PWA shell has been added locally: manifest, icon, service worker registration. The service worker only caches the app shell and static files; it deliberately does not cache private API responses or comic pages yet.

### Verified source locations

These paths were tested on Battledroid and were accessible at the time of inspection:

- Original archives: `D:\\Downloads\\Marvel comics`
- Organized extracted sources: `D:\\Downloads\\Marvel_comics_organised`
- Final roadmap/audit package: `D:\\Downloads\\Marvel_comics_organised_DOOM_TO_SECRET_WARS\\FINAL_DOOM_TO_SECRET_WARS`

Original archives and extracted audit files are source material. Import tooling must read them without moving, renaming, modifying or deleting them. Do not commit comic archives or page images to Git.

### Existing storage contents

Backblaze B2 currently contains the nine verified Secret Wars (2015) CBZs #01–#09: approximately **381.66 MiB** total. The CBZ sizes were matched to the local verified sources. A byte-range read of #01 was previously verified as HTTP 206 and returned a valid ZIP signature.

The 33 Doom omnibus CBZ page segments (1,296 EPUB spine pages) are uploaded to private B2 and each object passed an authenticated HEAD check with the exact expected byte size. The active Worker is being narrowed to expose only these Doom segments. The nine Secret Wars (2015) CBZs #01–#09 are retained in the private bucket but hidden from the active library; no source objects are deleted.

---

## 2. Architecture recommendation

Keep the deployed system as a single origin:

```text
Browser / installed PWA
        │ same-origin HTTPS
        ▼
Cloudflare Worker
  ├── Auth/session middleware
  ├── Profile and permission services
  ├── Library/catalogue APIs
  ├── Roadmap/progress APIs
  ├── Storage-provider interface
  └── Static asset binding (React/Vite)
        │                         │
        ▼                         ▼
Cloudflare D1               Private Backblaze B2
profiles, permissions,     CBZ/EPUB/reader assets
catalogue, progress,
roadmaps, audit events
```

### Technology choices

| Area | Recommendation | Reason |
|---|---|---|
| Frontend | Keep React + Vite | Already implemented and deployed; no reason to rewrite. |
| Hosting | Keep Worker static assets for now | One origin avoids CORS complexity and keeps the current deployment inexpensive. Pages can be reconsidered only if it brings a measurable benefit. |
| API | Keep Cloudflare Workers | Existing authenticated proxy and upload endpoints already work. |
| Metadata | Cloudflare D1 | SQLite-compatible relational model for profiles, grants, roadmaps and progress. No D1 database is currently bound or provisioned. |
| Comic files | Keep private Backblaze B2 behind an interface | Current private bucket and signed Worker proxy are working. |
| Local development | File-backed local fixtures and Wrangler local bindings | Do not require cloud provisioning for routine development. |
| PWA | Native manifest + service worker + IndexedDB | Avoid unnecessary paid dependencies. |
| Tests | Vitest for pure functions; Worker API tests; browser/device acceptance tests | Test authorization and reader behavior independently. |

### Storage-provider interface

Do not let route handlers call S3 directly. Add a provider interface with operations equivalent to:

- `list(prefix, cursor)`
- `head(key)`
- `get(key, range, ifRange)`
- `createMultipartUpload(key, metadata)`
- `uploadPart(key, uploadId, partNumber, body)`
- `completeMultipartUpload(key, uploadId, parts)`
- `abortMultipartUpload(key, uploadId)`
- `delete(key, version?)`

Implement `B2StorageProvider` first using the existing aws4fetch code. Add a local filesystem provider for tests. Keep provider selection on the Worker; never expose provider credentials or raw public object URLs to the browser.

Oracle Object Storage was an earlier proposal, not a validated integration. Do not provision it or switch to it without a separate free-tier and private-delivery test. The existing B2 implementation is the working baseline.

---

## 3. Proposed folder structure

The current structure can evolve incrementally; do not reorganize working files all at once.

```text
src/
  app/
    App.jsx
    routes/
      LibraryPage.jsx
      ReadingJourneyPage.jsx
      ReaderPage.jsx
      AdminPage.jsx
      ProfilePickerPage.jsx
  components/
    library/
    reader/
    journey/
    admin/
    shared/
  features/
    auth/
    profiles/
    permissions/
    catalogue/
    reading-progress/
    roadmaps/
    offline/
  services/
    api-client.js
    local-progress.js
    offline-store.js
  data/
    catalogue.json              # Audit data/fixtures only; not the live inventory
worker/
  index.js
  middleware/
    require-session.js
    require-admin.js
    require-issue-access.js
  routes/
    auth.js
    profiles.js
    permissions.js
    catalogue.js
    assets.js
    reading-progress.js
    roadmaps.js
    admin.js
  storage/
    provider.js
    b2-provider.js
    local-provider.js
  services/
    pin-service.js
    session-service.js
    roadmap-service.js
    import-service.js
  db/
    migrations/
    repositories/
scripts/
  audit-source-inventory.*
  stage-reader-copy.*
  verify-reader-copy.*
docs/
  IMPLEMENTATION_ROADMAP.md
  DATA_MODEL_AND_API.md
```

The paths above are a target layout, not a command to move every existing file now. Preserve current deployment entry points until each feature is migrated and tested.

---

## 4. Database schema and relationships

D1 should contain metadata and user state, not comic page binaries. All primary keys should be opaque IDs (UUID/ULID strings). Use foreign keys and indexes for profile, issue and roadmap lookups.

### Core tables

| Table | Purpose | Important fields / constraints |
|---|---|---|
| `family_profiles` | Six family members | `id`, `display_name`, `avatar_key`, `pin_hash`, `pin_salt`, `is_active`, `created_at`, `updated_at`, `auth_version`. |
| `admin_credentials` | Separate administrator credential | Singleton row, `pin_hash`, `pin_salt`, `updated_at`, `auth_version`. |
| `sessions` | Multiple devices per profile | `id`, `subject_type`, `profile_id`, `token_hash`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`, `device_label`. Store only a hash of opaque session tokens. |
| `login_attempts` | Rate limiting and lockout | Hashed subject/IP bucket, attempt window, failure count, `locked_until`. Never store raw PINs. |
| `collections` | Curated library groupings | `id`, `title`, `description`, `sort_order`, `is_visible`. |
| `series` | Series metadata | `id`, `title`, `publisher`, `year_start`, audit status, source notes. |
| `issues` | Issue or collected-edition record | `id`, `series_id`, `issue_number`, `publication_year`, `display_title`, `completeness`, `verification_status`, `source_ref`. |
| `collection_items` | Collection-to-series/issue links | `collection_id`, `series_id` or `issue_id`, sort order. |
| `asset_objects` | Stored file registry | `id`, `provider`, `object_key`, `format`, `size_bytes`, `sha256`, `asset_status`, `created_at`. Unique provider/key. |
| `issue_assets` | Link logical catalogue entry to one or more file assets | `issue_id`, `asset_id`, page start/end only when evidence supports it. |
| `profile_permissions` | Profile grants and denials | `profile_id`, `resource_type`, `resource_id`, `effect`, `created_by`, `created_at`. |
| `reading_progress` | Latest position per profile and issue | `profile_id`, `issue_id`, `page_index`, `page_count`, `updated_at`, `device_session_id`. Unique profile/issue. |
| `issue_completions` | Explicit completion | `profile_id`, `issue_id`, `completed_at`, `completed_by_session`. Unique profile/issue; separate from last-page position. |
| `roadmaps` | Shared journeys, independent of catalogue | `id`, `title`, `description`, `created_by`, `is_active`. |
| `roadmap_participants` | Active family members in a journey | `roadmap_id`, `profile_id`, `is_active`, `joined_at`. |
| `roadmap_checkpoints` | Ordered visual nodes | `id`, `roadmap_id`, `sort_order`, `title`, `description`, `unlock_policy`. |
| `checkpoint_items` | Assign issue/edition entries to a checkpoint | `checkpoint_id`, `issue_id`, `sort_order`, optional page segment reference. |
| `checkpoint_completions` | Who finished a checkpoint and when | `checkpoint_id`, `profile_id`, `completed_at`, `completion_source`. |
| `checkpoint_overrides` | Admin lock override audit | `checkpoint_id`, `admin_session_id`, `reason`, `created_at`. |
| `audit_events` | Security/admin event log | Actor, event type, target, timestamp, safe metadata; never store secrets or PINs. |

### Relationships

- A profile can own many sessions, reading-progress rows and issue completions.
- An issue belongs to a series and may be linked to more than one collection.
- An issue can have multiple assets (for example, explicitly labelled page segments); an asset can be linked only to its intended logical entry.
- Permission grants are evaluated at collection, series and issue level. A deny must override a broader allow.
- A roadmap has ordered checkpoints and a set of active participants. Checkpoints reference issue/edition IDs but remain separate from the catalogue tables.
- A checkpoint completion is per profile, not per device. One profile reading on two devices still counts as one participant.

A draft SQL schema and migration files should be added only when the D1 binding and local D1 test database are deliberately set up. Do not execute a production migration as part of frontend work.

---

## 5. Authentication and sessions

### Current gap

The deployed gate is a shared archive password. It has no profile identity, family PINs, admin role, rate limiting or per-device session registry. It must not be mistaken for the requested family authentication system.

### Recommended flow

1. Initial setup creates the administrator credential and exactly six family profiles.
2. The administrator uses a separate PIN entry path and receives an administrator session.
3. Family members choose their profile and enter their own four-digit PIN.
4. The Worker verifies the PIN and creates a new opaque session token.
5. The browser receives a Secure, HttpOnly, SameSite=Strict cookie. D1 stores only a token hash and session metadata.
6. Every API request resolves the session server-side, then checks active profile state, resource permission and role.
7. Administrator can revoke one device session or all sessions for a profile; PIN reset increments `auth_version` and revokes prior sessions.
8. Inactive profiles cannot authenticate. Profile creation, deactivation and PIN reset are admin-only operations.

### PIN security

A four-digit PIN has only 10,000 possibilities. A fast unsalted hash is not acceptable. Use a unique random salt and a deliberately slow, vetted password KDF; validate its runtime against the Workers Free CPU limit before choosing parameters. Always combine it with server-enforced throttling:

- Per-profile and per-installation/IP-bucket failure counters.
- Increasing delays and short lockout after repeated failures.
- A global ceiling to stop distributed guessing.
- Generic login errors that do not reveal whether a profile exists.
- PINs never returned to the client after setup/reset and never written to logs.
- Administrator PIN reset requires an authenticated admin session and creates an audit event.

For stronger practical security, provide an optional longer recovery password or passkey flow for the administrator while retaining the requested four-digit PIN UX.

### Session details

- Opaque random token (at least 256 bits), stored hashed in D1.
- Cookie: Secure, HttpOnly, SameSite=Strict, Path=/, finite expiry.
- Rotate token after login and sensitive privilege changes.
- Keep one row per device session; provide last-seen and revoke controls.
- Check session status, profile active state and `auth_version` on every protected request.
- Validate same-origin requests and add CSRF protection for state-changing endpoints.
- Never store session bearer tokens in localStorage.

---

## 6. Backend permissions

Authorization must happen in the Worker, not only in React.

Permission evaluation order:

1. Resolve authenticated session.
2. Confirm profile is active.
3. Confirm requested issue/series/collection exists and is published to the library.
4. Check explicit issue deny/allow.
5. Check series deny/allow.
6. Check collection deny/allow.
7. Default deny if there is no effective grant.

An issue-level deny overrides a series or collection allow. Admin operations require an administrator session and must be audited.

Every asset route must resolve the logical issue/asset relationship and run the same permission check before touching B2. Do not give the client a raw B2 URL or long-lived object token. Keep private B2 delivery proxied through the Worker, including byte-range requests.

---

## 7. Comic asset storage and delivery

### Current design

The bucket is private and the Worker signs B2 S3-compatible requests. The current object layout is:

```text
comics/{series-slug}/{year}/{issue-number}.cbz
```

The Worker currently validates this CBZ key shape and lists only the `comics/` prefix. This works for the nine Secret Wars files.

### Required evolution

- Move key creation into a tested storage service; do not duplicate slug/path logic in multiple components.
- Use an opaque `asset_objects` ID in D1 and keep the provider object key server-side.
- Support a collected edition as a first-class asset. Do not force an omnibus to masquerade as an individual issue.
- Add EPUB or page-segment asset formats only after a reader path is tested on the actual iPhone.
- Use authenticated GET/HEAD with Range and If-Range; preserve 206/Content-Range/ETag.
- Stream large assets; never buffer a multi-gigabyte object inside the Worker.
- Use multipart uploads, checksum verification and an explicit replacement policy.
- Record sha256 and source provenance before marking an asset verified.
- Do not create public buckets or public object links.

### Asset size / ₹0 constraint

The current original source archives together were measured at approximately **11.37 GiB**. The extracted image assets across the organized collections total about **11.63 GiB**. Backblaze's free starting allowance is 10 GB, so uploading everything would exceed the free storage allowance before accounting for version history and the already stored Secret Wars files. Existing B2 contents are about 381.66 MiB.

Therefore, the free-tier plan must be selective: import only the audited reader copies required for the reading order, avoid duplicate originals/extractions, avoid storing both an EPUB and all its extracted pages unless necessary, and monitor bucket size plus old object versions. Do not upload the complete extracted library in one batch.

Backblaze currently documents 10 GB free starting storage and free egress up to 3× average stored data; egress beyond that is billed. Verify live billing before any bulk import. See the [B2 pricing page](https://www.backblaze.com/cloud-storage/pricing) and [free account documentation](https://www.backblaze.com/docs/cloud-storage-create-and-manage-groups).

---

## 8. Incremental comic import workflow

An import is not a full site rebuild. It is a controlled pipeline:

1. Read source inventory in place; never edit the original archive.
2. Register source file path, original size, sha256, format, and collection.
3. Read audit status and completeness from the existing audit package.
4. Identify the exact reader-copy boundary. Only verified complete issues can be labelled as individual issues.
5. For an omnibus without verified issue boundaries, import as a collected edition. If technical size requires page segments, label them explicitly as page segments (for example, “Part 01 — source pages 1–40”), not issue numbers.
6. Stage copies outside the source folder. Keep a manifest with original hash, staged hash, page order, and audit confidence.
7. Check for duplicate hashes before upload.
8. Upload to B2 with multipart API; verify object size and hash where practical.
9. Insert/update D1 asset/catalogue metadata only after successful storage verification.
10. Refresh the API-backed library. No Vite rebuild should be needed for catalogue additions.
11. Record the import result and any unresolved boundary question. Do not alter the master audit reports automatically.

### Doom first import

The final `Reading_Order.csv` starts with **Doctor Doom: The Book of Doom Omnibus**. Its original EPUB is present and has 1,296 extracted JPEG pages. Its EPUB NCX has generic “Page 1…Page 1296” navigation; it does not provide a story-level table of contents. The audit explicitly says issue/story boundaries remain Probable or Unresolved. Do not invent issue splits.

The first import is complete: all 1,296 EPUB spine pages were mapped to exactly one existing JPEG with zero missing or ambiguous references, staged in 33 CBZ segments under `D:\Downloads\Marvel_comics_organised\Doom_Book_of_Doom_Reader_Parts`, and uploaded to private B2. Each filename includes its source-page range (for example, `Part 01 (Pages 0001-0040)`), and the manifest explicitly sets `is_issue_boundary: false`. All 33 local ZIP integrity checks, expected page counts, SHA-256 values and object-key mappings passed. All 33 cloud objects were then confirmed through authenticated HEAD requests with exact expected byte sizes. The original EPUB and extracted source remain unchanged.

---

## 9. Reading roadmap and group-unlock logic

The roadmap is separate from catalogue entities. It has its own roadmap, participant, checkpoint and completion records.

For a checkpoint with active participants \(P\), completion requires:

`complete(checkpoint) = every active profile in P has one checkpoint_completions row`

- The next checkpoint becomes available only when all active participants complete the current checkpoint.
- A profile removed from the roadmap is no longer in the active-participant denominator; preserve its historical completion rows.
- Admin override creates an immutable override record with administrator, timestamp and reason.
- The UI derives states: Not Started, Currently Reading, Completed, Locked.
- Completed nodes retain completion date and avatars.
- An animation plays only on the transition from locked to unlocked; it must not replay on every page load.
- Completing the final page does not complete an issue. The reader exposes an explicit “Mark issue complete” action.
- Checkpoint completion can be explicit after assigned issues are marked complete; do not infer a group checkpoint is complete from a page position.

Progress synchronization is profile-wide, not device-wide. The most recent server timestamp wins for page position; completion is a separate durable event.

---

## 10. Offline support

The local PWA shell foundation is present, but offline comic reading is not finished.

### Planned behavior

- Cache the static app shell and hashed JS/CSS assets in the service worker.
- Store recently opened page images in IndexedDB, keyed by profile, issue/asset and page index.
- Prefetch a small bounded window (for example, the next two pages), not entire issues by default.
- Provide a user-controlled full-issue download action with a visible storage estimate.
- Track local storage usage, handle quota failures, and allow per-issue cache deletion.
- Queue progress updates in IndexedDB while offline; sync them when the authenticated session is online.
- Never cache or serve one profile's private content to another profile on the same device.
- On logout/profile switch, clear in-memory reader state; provide an explicit option to clear that profile's offline cache.
- Avoid claiming device-local browser storage is encrypted. Users must control device passcodes and local access.

The current service worker intentionally bypasses `/api/*`; keep it that way until an explicit, profile-aware offline storage design is tested. Do not cache authenticated B2 responses in the generic runtime cache.

---

## 11. UI hierarchy and reusable components

1. **Profile entry:** profile picker; family PIN; separate admin PIN entry.
2. **Library:** collections, series, collected editions, issues; only accessible items shown.
3. **Reading journey:** a visual checkpoint timeline with participant avatars, status and lock state.
4. **Reader:** page, spread and continuous-scroll modes; pinch/pan; fit/height/original zoom; fullscreen; thumbnails; explicit completion.
5. **Admin:** profiles/PIN resets; collection and issue permissions; catalogue/import status; roadmaps/checkpoints; audit log; active sessions; storage budget.
6. **Shared components:** status pills, cover/card, empty/error/loading states, permission-aware actions, progress badges, confirmation dialogs.

Use charcoal/black surfaces, restrained warm gold accents, and artwork-first layouts. Keep family discussions outside the product; do not add chat, comments, messaging or feeds.

---

## 12. Administration

Administrator operations should include:

- Create/deactivate six initial member profiles and edit display name/avatar.
- Reset a family PIN and revoke that profile's sessions.
- Review/revoke individual active sessions.
- Create/rename/archive collections and series; import issues/collected editions.
- Grant/revoke access at collection, series and issue level.
- Create roadmaps, checkpoints, checkpoint-item assignments and participants.
- Override checkpoint locks with mandatory reason.
- Review auth failures, permission denials, imports, completions and admin actions.
- Monitor B2 bytes, object versions, recent uploads and free-tier headroom.

Never log PIN values, raw session tokens, B2 credentials, or full comic content.

---

## 13. Free-tier limits and failure points

Free-tier numbers below were checked against official pages on 22 December 2026; they can change.

| Service | Current free allowance / behavior | Main risk |
|---|---|---|
| Cloudflare Workers Free | 100,000 requests/day; 10 ms CPU per request; 128 MB memory | D1 writes/crypto work must stay within CPU and request limits. |
| Cloudflare D1 Free | 5 million rows read/day; 100,000 rows written/day; 5 GB total storage | Excess usage can stop queries or force a paid plan. |
| Backblaze B2 | 10 GB free starting storage; free egress up to 3× average stored data | The full source collection is larger than 10 GB; selective imports are mandatory. |
| Browser storage | Device/browser quota varies | Offline caches can be evicted or fail due to quota. |

Progress should be debounced and written only on meaningful page changes / periodic checkpoints, rather than generating a database write for every animation frame. Use D1 indexes for access checks and page-progress lookups. Add a hard storage warning before imports.

Do not assume Cloudflare paid features, R2, Oracle or other providers are free. No upgrade or paid resource is approved by this plan.

Official references:
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [B2 pricing](https://www.backblaze.com/cloud-storage/pricing)

---

## 14. Testing and acceptance criteria

### Authentication / permissions
- Each of six family profiles logs in with its own PIN.
- Administrator login is separate.
- PINs and sessions are never stored in plaintext.
- Throttling blocks brute-force attempts.
- A reset invalidates old sessions.
- A second device can use the same profile without overwriting the first device's session.
- An unauthorized profile cannot list, fetch, upload, or infer restricted asset keys.
- Explicit issue deny overrides series/collection allow.

### Library / import
- B2 object is not shown until storage verification succeeds.
- Missing objects never appear as available.
- Duplicate source hash is detected.
- Verified/Probable/Unresolved confidence is preserved.
- No individual issue is created from a Probable page range.
- Incremental import does not require a frontend rebuild.
- Original source archives and audit files remain unchanged.

### Reader
- Single-page, double-page and continuous-scroll modes work.
- Cover and final page spread behavior is correct for odd/even page counts.
- Pointer swipe, tap zones, pinch zoom, panning, double-tap reset and keyboard controls work on physical iPhone and desktop.
- Fit mode respects both viewport width and height.
- Fullscreen API is used when available; iPhone uses installed standalone PWA for browser-chrome-free app presentation.
- Progress survives reload and syncs across devices after D1 implementation.
- Last page does not automatically complete an issue.
- Explicit completion is durable and reversible only through a deliberate action.

### Roadmap
- Checkpoints are visibly ordered and independent from catalogue schema.
- Current reader position appears beside the correct family avatar.
- Group checkpoint unlock occurs only after all active participants complete.
- Admin override is audited and the next checkpoint remains visible as overridden.
- Completed checkpoints retain their dates and avatars.

### Offline / admin
- App shell opens without network after installation.
- Recently viewed pages and manual issue downloads behave according to quota limits.
- Offline progress syncs after reconnection without overwriting a newer server position.
- Admin session, profile, permission, import, storage and activity screens work.
- Logout and profile switch do not leak cached content between profiles.

---

## 15. Development milestones and dependencies

| Milestone | Scope | Dependency / exit checkpoint |
|---|---|---|
| 0 — Reader stabilization | Fix fullscreen fallback, pinch/pan, spread navigation, explicit completion; real-device acceptance | Current frontend build passes and iPhone checks pass. |
| 1 — Start Doom | Read the stored 33 page segments; validate mobile memory, fullscreen and pinch gestures; preserve unresolved story boundaries | 33 parts are stored in B2 and each object passed size verification; physical iPhone acceptance remains pending. |
| 2 — D1 foundation | Create local D1 schema/migrations, repositories, seed/test fixtures; do not create production DB until reviewed | Schema tested locally; no secret/plain PIN. |
| 3 — Family authentication | Admin and six profiles, PIN KDF, throttling, sessions, device/session admin | M2 complete; all auth API tests pass. |
| 4 — Catalogue and permissions | Import metadata, asset registry, provider adapter, backend ACL middleware, incremental import UI | M2 and M3 complete; access-denial tests pass. |
| 5 — Shared roadmap | Participants, checkpoints, issue assignments, explicit completion, group-unlock and admin override | Profiles, permissions and progress tables stable. |
| 6 — Cross-device progress | D1 reading position, completion records, device conflict handling | Reader and D1 API integrated. |
| 7 — Offline | IndexedDB, page prefetch, manual full downloads, offline queue and profile cache isolation | Auth/session and asset authorization stable. |
| 8 — Admin and operational hardening | Logs, session manager, storage dashboard, quotas/alerts, backup/export procedures | All core features complete; security review. |
| 9 — Family rollout | Six profiles, real devices, training, restore/recovery drill, acceptance sign-off | No known blocker; ₹0 cost confirmed under actual usage. |

### Immediate next work

1. Keep the active library limited to the 33 Doom omnibus page segments; retain Secret Wars objects privately but do not expose them.
2. Add the D1 binding and apply migrations 0001 and 0002 after the Worker device reconnects.
3. Finish the admin PIN setup flow for Blaze (the seeded administrator), then assign a separate member PIN to Rayan before activating either profile.
4. Implement profile-specific reading progress and session revocation; add further profiles only when requested.
5. Verify profile isolation on desktop and iPhone before enabling family use.

The repository now contains the initial family-profile schema migration, but no production D1 database or binding has been created yet. The current deployed authentication is still the shared archive password until profile authentication is completed.