# Doomsday Archive

A private Marvel reading-order and comic-library frontend built with React + Vite, served by a Cloudflare Worker. Comic CBZ files live in a **private Oracle Cloud Infrastructure (OCI) Object Storage bucket**.

## Architecture

- **Cloudflare Workers Static Assets:** serves the React/Vite application.
- **Cloudflare Worker API:** authenticates the private archive, signs S3-compatible requests, and streams comic objects.
- **Oracle Object Storage:** stores CBZ files in a private bucket. No Oracle VM or compute instance is used.
- **Reader:** loads the selected CBZ through the Worker and renders pages locally in the browser. Reading progress remains in that browser.

The browser never receives Oracle access keys. The bucket must remain private.

## Oracle Object Storage setup

1. In the OCI Console, create a **private** Object Storage bucket in the tenancy's home region. Do not enable public access.
2. Open your OCI user profile and go to **Customer secret keys**. Generate a key and securely copy both its Access Key and Secret Key. OCI does not show the secret again after you close the dialog.
3. Ensure the OCI user that owns the Customer Secret Key has permission to read and write objects in that bucket. Use an appropriately scoped IAM policy for the bucket's compartment.
4. Record the Object Storage S3-compatible endpoint, region identifier, and bucket name. The endpoint uses the namespace and region, for example:
   `https://NAMESPACE.compat.objectstorage.REGION.oci.customer-oci.com`

Create an endpoint matching your own namespace and region; do not copy the example literally. OCI's S3-compatible API uses AWS Signature Version 4 and Customer Secret Keys.

## Configure Cloudflare

From the repository root:

```bash
npm install
npx wrangler login
```

Set these as Worker variables/secrets in the Cloudflare dashboard or with Wrangler:

| Name | Type | Purpose |
| --- | --- | --- |
| `OCI_ENDPOINT` | Variable | Full HTTPS S3-compatible endpoint |
| `OCI_REGION` | Variable | OCI region identifier |
| `OCI_BUCKET` | Variable | Private bucket name |
| `OCI_ACCESS_KEY_ID` | Secret | Customer Secret Key access ID |
| `OCI_SECRET_ACCESS_KEY` | Secret | Customer Secret Key secret |
| `ARCHIVE_PASSWORD` | Secret | Password used to unlock the archive |
| `SESSION_SECRET` | Secret | Random secret used to sign seven-day session cookies |

Add the three non-secret OCI values as Worker variables. Add the four credentials/password values as Worker secrets:

```bash
npx wrangler secret put OCI_ACCESS_KEY_ID
npx wrangler secret put OCI_SECRET_ACCESS_KEY
npx wrangler secret put ARCHIVE_PASSWORD
npx wrangler secret put SESSION_SECRET
```

For local Worker testing, copy `.dev.vars.example` to `.dev.vars` and replace every placeholder. Never commit `.dev.vars`.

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

The reader can open a local CBZ and upload it to the private bucket. Uploads use multipart transfer in 10 MiB chunks. Subsequent reads are returned through the authenticated Worker.

## Security notes

- Keep the OCI bucket private.
- Never put OCI credentials in React/Vite environment variables or client-side code.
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
