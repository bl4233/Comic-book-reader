# Doomsday Archive

A private Marvel reading-order and comic-library frontend built with React + Vite and served by a Cloudflare Worker. Comic CBZ files live in a **private Cloudflare R2 bucket**.

## Architecture

- **Cloudflare Workers Static Assets:** serves the React/Vite application.
- **Cloudflare Worker API:** authenticates the private archive and streams comic objects from R2.
- **Cloudflare R2:** stores CBZ files in a private object-storage bucket. The Worker accesses it through a native R2 binding; no S3 credentials or public bucket access are needed.
- **Reader:** loads the selected CBZ through the authenticated Worker and renders pages locally in the browser. Reading progress remains in that browser.

The browser never talks directly to R2. The bucket stays private, and all comic requests pass through the authenticated Worker.

## Create the R2 bucket

1. Open the Cloudflare Dashboard and select **Storage & databases → R2 object storage**.
2. Create a bucket named **doomsday-comics**.
3. Choose **Standard** storage.
4. Leave the bucket private. Do not enable public access or attach a public `r2.dev` domain.

The Wrangler configuration already binds this bucket to the Worker as `COMICS_BUCKET`.

## Configure the archive password

From the repository root:

```bash
npm install
npx wrangler login
```

Set these two Worker secrets. Wrangler prompts for each value; do not put them in the frontend or commit them:

```bash
npx wrangler secret put ARCHIVE_PASSWORD
npx wrangler secret put SESSION_SECRET
```

- `ARCHIVE_PASSWORD` is the password used to unlock the archive.
- `SESSION_SECRET` is a long random value used to sign seven-day session cookies. Generate a fresh random secret; do not reuse the archive password.

There are no R2 access keys, endpoints, or region variables to configure. The Worker receives the bucket binding directly from Wrangler.

For local Worker testing, copy `.dev.vars.example` to `.dev.vars` and replace both placeholders. Never commit `.dev.vars`.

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
```

The reader can open a local CBZ and upload it to the private bucket. Uploads use the native R2 multipart API in 10 MiB parts. Subsequent reads are returned through the authenticated Worker, including HTTP byte-range requests.

## Free-tier note

R2 Standard currently includes 10 GB-month of storage, 1 million Class A operations, and 10 million Class B operations per month. Internet egress from R2 is free. Usage beyond the monthly free allocation is billed at Cloudflare's published rates, so keep an eye on storage and operations in the R2 dashboard.

## Security notes

- Keep the R2 bucket private. Do not configure public bucket access.
- Never expose the Worker binding or archive secrets to React/Vite client code.
- Use a unique, long archive password and a random session-signing secret.
- This is a single-password gate, not individual user accounts.
- Sessions are stored in Secure, HttpOnly, SameSite=Strict cookies and expire after seven days.
- Object API responses are marked private and non-cacheable.
- Incomplete multipart uploads are automatically aborted by R2 after seven days.

## Run locally

```bash
npm run dev
```

The private API requires the Worker. For local end-to-end testing, configure `.dev.vars` and use:

```bash
npm run worker:dev
```

Unofficial fan-made project; not affiliated with Marvel.
