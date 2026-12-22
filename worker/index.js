import { AwsClient } from "aws4fetch";

const SESSION_COOKIE = "dda_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const encoder = new TextEncoder();

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

function getCookie(request, name) {
  const cookie = request.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return "";
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function sessionKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function createSession(secret) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = "v1." + expires;
  const key = await sessionKey(secret);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return payload + "." + base64Url(signature);
}

async function hasValidSession(request, env) {
  if (!env.SESSION_SECRET) return false;
  const token = getCookie(request, SESSION_COOKIE);
  const [version, expiryText, signatureText] = token.split(".");
  if (version !== "v1" || !expiryText || !signatureText) return false;
  const expires = Number(expiryText);
  if (!Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return false;
  try {
    const key = await sessionKey(env.SESSION_SECRET);
    return crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(signatureText),
      encoder.encode(version + "." + expiryText),
    );
  } catch {
    return false;
  }
}

async function constantTimePasswordMatch(candidate, expected) {
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(candidate)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

function requireStorage(env) {
  const required = ["B2_ENDPOINT", "B2_REGION", "B2_BUCKET", "B2_KEY_ID", "B2_APPLICATION_KEY"];
  const missing = required.filter((name) => !env[name]);
  if (missing.length) throw new Error("Backblaze B2 storage is not configured. Missing: " + missing.join(", "));

  const endpoint = new URL(env.B2_ENDPOINT);
  if (endpoint.protocol !== "https:" || endpoint.pathname !== "/" || endpoint.search || endpoint.hash) {
    throw new Error("B2_ENDPOINT must be the HTTPS S3 endpoint for your B2 account, without a bucket or object path.");
  }
  if (!/\.backblazeb2\.com$/i.test(endpoint.hostname)) {
    throw new Error("B2_ENDPOINT must use the Backblaze B2 S3-compatible endpoint.");
  }
  return endpoint;
}

function createS3Client(env) {
  requireStorage(env);
  return new AwsClient({
    accessKeyId: env.B2_KEY_ID,
    secretAccessKey: env.B2_APPLICATION_KEY,
    region: env.B2_REGION,
    service: "s3",
  });
}

function encodeKeyPath(key) {
  return key.split("/").map(encodeURIComponent).join("/");
}

function objectUrl(env, key, query = "") {
  const endpoint = requireStorage(env);
  const bucket = encodeURIComponent(env.B2_BUCKET);
  const objectPath = key ? "/" + encodeKeyPath(key) : "";
  const url = new URL(endpoint.origin + "/" + bucket + objectPath);
  if (query) url.search = query;
  return url;
}

async function s3Request(env, key, init = {}, query = "") {
  const client = createS3Client(env);
  return client.fetch(objectUrl(env, key, query), init);
}

function validComicKey(key) {
  return typeof key === "string"
    && key.length <= 220
    && /^comics\/[a-z0-9][a-z0-9-]{0,79}\/\d{4}\/[a-z0-9][a-z0-9._-]{0,119}\.cbz$/i.test(key)
    && !key.includes("..");
}

// Current family-library scope: expose only the 33 verified Doom omnibus segments.
// Other private B2 objects are retained but are not available through this Worker.
function isDoomLibraryKey(key) {
  return typeof key === "string"
    && /^comics\/doctor-doom-the-book-of-doom-omnibus\/2022\/part-(?:0[1-9]|[12][0-9]|3[0-3])-pages-\d{4}-\d{4}\.cbz$/i.test(key);
}

function decodeXml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function quotedEtag(value) {
  const etag = String(value || "").trim();
  return etag.startsWith('"') && etag.endsWith('"') ? etag : '"' + etag.replace(/^"+|"+$/g, "") + '"';
}

async function listComics(env) {
  const all = [];
  let continuationToken = "";

  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({ "list-type": "2", prefix: "comics/", "max-keys": "1000" });
    if (continuationToken) query.set("continuation-token", continuationToken);

    const response = await s3Request(env, "", { method: "GET" }, query.toString());
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error("Backblaze B2 list request failed (" + response.status + "): " + detail);
    }

    const xml = await response.text();
    for (const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = match[1];
      const key = block.match(/<Key>([\s\S]*?)<\/Key>/)?.[1];
      const size = block.match(/<Size>(\d+)<\/Size>/)?.[1];
      const modified = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/)?.[1];
      const etag = block.match(/<ETag>([\s\S]*?)<\/ETag>/)?.[1];
      if (key) {
        const decodedKey = decodeXml(key);
        if (!validComicKey(decodedKey) || !isDoomLibraryKey(decodedKey)) continue;
        all.push({
          key: decodedKey,
          size: Number(size || 0),
          lastModified: modified ? decodeXml(modified) : null,
          etag: etag ? decodeXml(etag) : null,
        });
      }
    }

    const truncated = /<IsTruncated>true<\/IsTruncated>/i.test(xml);
    continuationToken = decodeXml(xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1] || "");
    if (!truncated || !continuationToken) break;
  }

  return all;
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === "OPTIONS") return new Response(null, { status: 204 });

  if (path === "/api/session" && request.method === "GET") {
    return json({ authenticated: await hasValidSession(request, env) });
  }

  if (path === "/api/login" && request.method === "POST") {
    if (!env.ARCHIVE_PASSWORD || !env.SESSION_SECRET) {
      return json({ error: "Archive authentication is not configured yet." }, 503);
    }
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return json({ error: "Request origin rejected." }, 403);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid login request." }, 400); }
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || password.length > 1024 || !(await constantTimePasswordMatch(password, env.ARCHIVE_PASSWORD))) {
      return json({ error: "Incorrect password." }, 401);
    }
    const token = await createSession(env.SESSION_SECRET);
    return json({ authenticated: true }, 200, {
      "set-cookie": SESSION_COOKIE + "=" + token + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=" + SESSION_TTL_SECONDS,
    });
  }

  if (path === "/api/logout" && request.method === "POST") {
    return json({ authenticated: false }, 200, {
      "set-cookie": SESSION_COOKIE + "=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0",
    });
  }

  // Comic reading is profile-based on the client, not authenticated. Keep write APIs locked.
  if (path.startsWith("/api/uploads/") && !(await hasValidSession(request, env))) {
    return json({ error: "Upload authorization required." }, 401);
  }

  try {
    if (path === "/api/comics" && request.method === "GET") {
      return json({ objects: await listComics(env) });
    }

    if (path.startsWith("/api/comics/") && ["GET", "HEAD"].includes(request.method)) {
      let key;
      try { key = decodeURIComponent(path.slice("/api/comics/".length)); }
      catch { return json({ error: "Invalid object key." }, 400); }
      if (!validComicKey(key)) return json({ error: "Invalid object key." }, 400);
      if (!isDoomLibraryKey(key)) return json({ error: "This archive currently exposes only the Doctor Doom omnibus." }, 404);

      const headers = new Headers();
      const range = request.headers.get("range");
      if (range) headers.set("range", range);
      const upstream = await s3Request(env, key, { method: request.method, headers });
      const responseHeaders = new Headers({ "cache-control": "private, no-store" });
      for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      if (!upstream.ok && upstream.status !== 206) {
        const detail = upstream.status === 404
          ? "This issue has not been uploaded to Backblaze B2 yet."
          : "Backblaze B2 could not return this file.";
        return json({ error: detail }, upstream.status);
      }
      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    if (path === "/api/uploads/initiate" && request.method === "POST") {
      const body = await request.json();
      if (!body || !validComicKey(body.key)) return json({ error: "Invalid comic object key." }, 400);
      if (!isDoomLibraryKey(body.key)) return json({ error: "Only Doctor Doom omnibus segments are enabled." }, 403);
      const response = await s3Request(env, body.key, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
      }, "uploads=");
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 500);
        return json({ error: "Could not start the Backblaze B2 multipart upload: " + detail }, 502);
      }
      const xml = await response.text();
      const uploadId = decodeXml(xml.match(/<UploadId>([\s\S]*?)<\/UploadId>/)?.[1] || "");
      if (!uploadId) return json({ error: "Backblaze B2 did not return an upload ID." }, 502);
      return json({ uploadId });
    }

    if (path === "/api/uploads/part" && request.method === "PUT") {
      const key = url.searchParams.get("key") || "";
      const uploadId = url.searchParams.get("uploadId") || "";
      const partNumber = Number(url.searchParams.get("partNumber"));
      if (!validComicKey(key) || !isDoomLibraryKey(key) || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
        return json({ error: "Invalid multipart upload parameters." }, 400);
      }
      const body = await request.arrayBuffer();
      if (body.byteLength < 1 || body.byteLength > 16 * 1024 * 1024) {
        return json({ error: "Upload parts must be between 1 byte and 16 MiB." }, 413);
      }
      const response = await s3Request(env, key, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body,
      }, new URLSearchParams({ partNumber: String(partNumber), uploadId }).toString());
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 500);
        return json({ error: "Backblaze B2 rejected part " + partNumber + ": " + detail }, 502);
      }
      return json({ partNumber, etag: response.headers.get("etag") || "" });
    }

    if (path === "/api/uploads/complete" && request.method === "POST") {
      const body = await request.json();
      const { key, uploadId, parts } = body || {};
      if (!validComicKey(key) || !isDoomLibraryKey(key) || typeof uploadId !== "string" || !uploadId || !Array.isArray(parts) || parts.length < 1 || parts.length > 10000) {
        return json({ error: "Invalid multipart completion request." }, 400);
      }
      const ordered = [...parts].sort((a, b) => Number(a.partNumber) - Number(b.partNumber));
      if (ordered.some((part, index) =>
        Number(part.partNumber) !== index + 1 || typeof part.etag !== "string" || !part.etag || part.etag.length > 256
      )) {
        return json({ error: "Upload part list is incomplete or invalid." }, 400);
      }
      const bodyXml = "<CompleteMultipartUpload>"
        + ordered.map((part) =>
          "<Part><PartNumber>" + Number(part.partNumber) + "</PartNumber><ETag>"
          + xmlEscape(quotedEtag(part.etag)) + "</ETag></Part>"
        ).join("")
        + "</CompleteMultipartUpload>";
      const response = await s3Request(env, key, {
        method: "POST",
        headers: { "content-type": "application/xml" },
        body: bodyXml,
      }, new URLSearchParams({ uploadId }).toString());
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 500);
        return json({ error: "Backblaze B2 could not complete the upload: " + detail }, 502);
      }
      return json({ uploaded: true, key });
    }

    if (path === "/api/uploads/abort" && request.method === "POST") {
      const body = await request.json();
      if (!body || !validComicKey(body.key) || !isDoomLibraryKey(body.key) || typeof body.uploadId !== "string" || !body.uploadId) {
        return json({ error: "Invalid abort request." }, 400);
      }
      const response = await s3Request(env, body.key, {
        method: "DELETE",
      }, new URLSearchParams({ uploadId: body.uploadId }).toString());
      return json({ aborted: response.ok }, response.ok ? 200 : 502);
    }

    return json({ error: "API route not found." }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected storage error.";
    return json({ error: message }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env);

    const assetResponse = await env.ASSETS.fetch(request);
    if (["/", "/index.html", "/manifest.webmanifest", "/sw.js", "/icon.svg"].includes(url.pathname)) {
      const headers = new Headers(assetResponse.headers);
      headers.set("cache-control", "no-store, no-cache, must-revalidate");
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }
    return assetResponse;
  },
};