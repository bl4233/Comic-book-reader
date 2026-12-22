# Doomsday Archive

## Current product plan

Repository-aware family-library and roadmap documentation:

- [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Data model and API contract](docs/DATA_MODEL_AND_API.md)

The active library is currently limited to **Doctor Doom: The Book of Doom Omnibus**. Its 1,296 EPUB spine pages are stored in Backblaze B2 as 33 checked CBZ page segments (Parts 01–33). These are technical page segments, not verified issue/story boundaries. Secret Wars objects are retained in the private bucket but hidden from the active Worker library; no B2 objects or original source archives have been deleted.

A private Marvel reading-order and comic-library frontend built with React + Vite and served by a Cloudflare Worker. Comic CBZ files live in a **private Backblaze B2 bucket**.

## Initial family profile names

The first two family profiles are **Blaze (administrator)** and **Rayan (member)**. Their roles are stored in the `family_profiles.role` column and seeded by `worker/db/migrations/0002_seed_blaze_rayan.sql`. Authorization must read this database field; no application logic may grant privileges by matching a profile name. The initial migration assigns Blaze the admin role as seed data, and future role changes belong in admin profile management. Both remain inactive with `pin_configured = 0`; Blaze's administrator privileges cannot be used until a unique admin PIN is configured and profile authentication is deployed. No default/shared PIN is created. The migrations are prepared in GitHub but have not been applied because no D1 database is bound to the Worker yet.

## Architecture

- **Cloudflare Workers Static Assets:** serves the React/Vite application.
- **Cloudflare Worker API:** authenticates the private archive, signs S3-compatible requests with AWS Signature Version 4, and streams comic objects.
- **Backblaze B2:** stores CBZ files in a private bucket. The Worker accesses it through B2's S3-Compatible API.
- **Reader:** loads the selected CBZ through the authenticated Worker and renders pages locally in the browser. Reading progress remains in that browser.

The browser never receives B2 credentials. The bucket must remain private; all comic requests pass through the authenticated Worker.

## Create the Backblaze B2 bucket

1. Sign in to the Backblaze web console and enable **B2 Cloud Storage**.
2. Create a private bucket named **doomsday-comics**. Keep its bucket type private.
3. Open the bucket details and copy its S3 endpoint. It has the form `https://s3.us-east-005.backblazeb2.com`. Record the exact region code shown for your account (your bucket's region is `us-east-005`). B2 accounts are tied to a single region.
4. Open **Application Keys** and create a new standard application key.
5. Restrict the key to the **doomsday-comics** bucket and the `comics/` file-name prefix. Choose **Read and Write** access. Do not use the master application key.
6. Copy both the generated **keyID** and **applicationKey** immediately. Backblaze only displays the applicationKey once.

The app needs the `listFiles`, `readFiles` and `writeFiles` capabilities. The bucket and `comics/` prefix restrictions keep the key scoped to this archive; no account-wide bucket listing or master-key access is required.

## Configure the Cloudflare Worker

From the repository root:

```bash
npm install
npx wrangler login
```

The non-secret B2 settings are defined in `wrangler.jsonc` as the deployment source of truth. `keep_vars: true` also preserves any additional dashboard-managed variables. Set only the four secrets below in the Worker (**Cloudflare Dashboard → Workers & Pages → doomsday-archive → Settings → Variables and Secrets**, or via `wrangler secret put`).

| Name | Type | Value |
| --- | --- | --- |
| `B2_ENDPOINT` | Variable | The bucket's S3 endpoint, e.g. `https://s3.us-east-005.backblazeb2.com` |
| `B2_REGION` | Variable | The exact region code shown in the B2 bucket details |
| `B2_BUCKET` | Variable | `doomsday-comics` |
| `B2_KEY_ID` | Secret | The generated application key ID |
| `B2_APPLICATION_KEY` | Secret | The generated application key |
| `ARCHIVE_PASSWORD` | Secret | Password used to unlock the archive |
| `SESSION_SECRET` | Secret | Random secret used to sign seven-day session cookies |

Alternatively, add each value through Wrangler's secret prompt:

```bash
npx wrangler secret put B2_KEY_ID
npx wrangler secret put B2_APPLICATION_KEY
npx wrangler secret put ARCHIVE_PASSWORD
npx wrangler secret put SESSION_SECRET
```

Set `B2_ENDPOINT`, `B2_REGION`, and `B2_BUCKET` as Worker variables in the dashboard. There are no B2 credentials in the React/Vite frontend.

For local Worker testing, copy `.dev.vars.example` to `.dev.vars` and replace every placeholder. Never commit `.dev.vars`.

## Stage the Doom omnibus

The verified local staging script reads the extracted EPUB in spine order and creates 40-page CBZ segments with page ranges in their filenames. It verifies the original EPUB hash, every source image reference, each ZIP archive, and a SHA-256 hash per part. It refuses to overwrite an existing output folder.

```powershell
python scripts/stage_epub_cbz_segments.py --pages-per-part 40
```

Output is written outside the repository to `D:\Downloads\Marvel_comics_organised\Doom_Book_of_Doom_Reader_Parts`. Comic archives and page images must never be committed to Git.

## Deploy

```bash
npm install
npm run deploy
```

The Wrangler configuration builds the SPA assets into `dist`, runs the Worker first for `/api/*`, and serves the React single-page application for other paths.

## Object layout

CBZ objects use this deterministic layout:

```
comics/{series-slug}/{year}/{issue-number}.cbz
```

Example:

```
comics/secret-wars/2015/01.cbz
comics/secret-wars/2015/02.cbz
comics/doctor-doom-the-book-of-doom-omnibus/2022/part-01-pages-0001-0040.cbz
```

Collected-edition segments use a distinct page-range key. They must not be interpreted as issue numbers.

The reader can open a local CBZ and upload it to the private bucket. Uploads use B2's S3-compatible multipart API in 10 MiB parts. Subsequent reads are streamed through the authenticated Worker, including HTTP byte-range requests.

## Pricing and versioning notes

Backblaze currently includes the first 10 GB of stored data free. Standard B2 egress is free up to three times the account's average monthly stored data; additional egress is currently listed at $0.01/GB. Class A, B and C API calls are free for pay-as-you-go customers; Class D has a daily free allowance and is billed beyond it. Check the live pricing page before relying on a particular free allowance.

B2 keeps file versions. Uploading a new comic under an existing object key creates a newer version; older versions can remain stored until lifecycle rules or explicit version deletion remove them. Avoid repeated re-uploads unless you intend to replace the stored issue.

## Security notes

- Keep the B2 bucket private. Do not enable public access.
- Use a standard, bucket-restricted application key with only the access needed for the archive. Never use the master application key.
- Never put B2 credentials in React/Vite environment variables or client-side code.
- Use a unique, long archive password and a random session-signing secret.
- This is a single-password gate, not individual user accounts.
- Sessions are stored in Secure, HttpOnly, SameSite=Strict cookies and expire after seven days.
- Object API responses are marked private and non-cacheable.

## Run locally

```bash
npm run dev
```

The private API requires the Worker. For local end-to-end testing, configure `.dev.vars` and use:

```bash
npm run worker:dev
```

Unofficial fan-made project; not affiliated with Marvel.