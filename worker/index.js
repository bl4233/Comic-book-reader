const SESSION_COOKIE = "dda_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const encoder = new TextEncoder();

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders },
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
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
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
    return crypto.subtle.verify("HMAC", key, fromBase64Url(signatureText), encoder.encode(version + "." + expiryText));
  } catch { return false; }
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
  if (!env.COMICS_BUCKET || typeof env.COMICS_BUCKET.get !== "function") {
    throw new Error("Cloud storage is not configured. Bind the doomsday-comics R2 bucket as COMICS_BUCKET.");
  }
  return env.COMICS_BUCKET;
}
function validComicKey(key) {
  return typeof key === "string" && key.length <= 220
    && /^comics\/[a-z0-9][a-z0-9-]{0,79}\/\d{4}\/[a-z0-9][a-z0-9._-]{0,119}\.cbz$/i.test(key)
    && !key.includes("..");
}
async function listComics(env) {
  const bucket = requireStorage(env);
  const all = [];
  let cursor;
  for (let page = 0; page < 100; page += 1) {
    const options = { prefix: "comics/", limit: 1000 };
    if (cursor) options.cursor = cursor;
    const result = await bucket.list(options);
    for (const object of result.objects) {
      if (!validComicKey(object.key)) continue;
      all.push({
        key: object.key,
        size: object.size,
        lastModified: object.uploaded ? object.uploaded.toISOString() : null,
        etag: object.httpEtag || object.etag || null,
      });
    }
    if (!result.truncated || !result.cursor) break;
    cursor = result.cursor;
  }
  return all;
}
function parseSingleByteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec((value || "").trim());
  if (!match || (!match[1] && !match[2])) return null;
  let offset;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    offset = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    offset = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(end)) return null;
  if (offset >= size || end < offset) return { unsatisfiable: true };
  end = Math.min(end, size - 1);
  return { offset, length: end - offset + 1 };
}
async function readComic(request, env, key) {
  const bucket = requireStorage(env);
  if (request.method === "HEAD") {
    const object = await bucket.head(key);
    if (!object) return json({ error: "This issue has not been uploaded to cloud storage yet." }, 404);
    const headers = new Headers({ "cache-control": "private, no-store", "accept-ranges": "bytes" });
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("content-length", String(object.size));
    if (object.uploaded) headers.set("last-modified", object.uploaded.toUTCString());
    return new Response(null, { status: 200, headers });
  }
  let range = null;
  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const metadata = await bucket.head(key);
    if (!metadata) return json({ error: "This issue has not been uploaded to cloud storage yet." }, 404);
    range = parseSingleByteRange(rangeHeader, metadata.size);
    if (range && range.unsatisfiable) {
      return new Response(null, {
        status: 416,
        headers: { "cache-control": "private, no-store", "content-range": "bytes */" + metadata.size, "accept-ranges": "bytes" },
      });
    }
  }
  const object = await bucket.get(key, range ? { range: { offset: range.offset, length: range.length } } : undefined);
  if (!object || !object.body) return json({ error: "This issue has not been uploaded to cloud storage yet." }, 404);
  const headers = new Headers({ "cache-control": "private, no-store", "accept-ranges": "bytes" });
  object.writeHttpMetadata(headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/vnd.comicbook+zip");
  headers.set("etag", object.httpEtag);
  headers.set("content-length", String(range ? range.length : object.size));
  if (object.uploaded) headers.set("last-modified", object.uploaded.toUTCString());
  if (range) headers.set("content-range", "bytes " + range.offset + "-" + (range.offset + range.length - 1) + "/" + object.size);
  return new Response(object.body, { status: range ? 206 : 200, headers });
}
async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/api/session" && request.method === "GET") return json({ authenticated: await hasValidSession(request, env) });
  if (path === "/api/login" && request.method === "POST") {
    if (!env.ARCHIVE_PASSWORD || !env.SESSION_SECRET) return json({ error: "Archive authentication is not configured yet." }, 503);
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
  if (!(await hasValidSession(request, env))) return json({ error: "Authentication required." }, 401);
  try {
    if (path === "/api/comics" && request.method === "GET") return json({ objects: await listComics(env) });
    if (path.startsWith("/api/comics/") && ["GET", "HEAD"].includes(request.method)) {
      let key;
      try { key = decodeURIComponent(path.slice("/api/comics/".length)); }
      catch { return json({ error: "Invalid object key." }, 400); }
      if (!validComicKey(key)) return json({ error: "Invalid object key." }, 400);
      return await readComic(request, env, key);
    }
    if (path === "/api/uploads/initiate" && request.method === "POST") {
      const body = await request.json();
      if (!body || !validComicKey(body.key)) return json({ error: "Invalid comic object key." }, 400);
      const upload = await requireStorage(env).createMultipartUpload(body.key, {
        httpMetadata: { contentType: "application/vnd.comicbook+zip", cacheControl: "private, no-store" },
      });
      return json({ uploadId: upload.uploadId, key: upload.key });
    }
    if (path === "/api/uploads/part" && request.method === "PUT") {
      const key = url.searchParams.get("key") || "";
      const uploadId = url.searchParams.get("uploadId") || "";
      const partNumber = Number(url.searchParams.get("partNumber"));
      const declaredLength = Number(request.headers.get("content-length") || 0);
      if (!validComicKey(key) || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
        return json({ error: "Invalid multipart upload parameters." }, 400);
      }
      if (declaredLength > 16 * 1024 * 1024) return json({ error: "Upload parts must be 16 MiB or smaller." }, 413);
      const body = await request.arrayBuffer();
      if (body.byteLength < 1 || body.byteLength > 16 * 1024 * 1024) return json({ error: "Upload parts must be between 1 byte and 16 MiB." }, 413);
      const upload = requireStorage(env).resumeMultipartUpload(key, uploadId);
      const part = await upload.uploadPart(partNumber, body);
      return json({ partNumber: part.partNumber, etag: part.etag });
    }
    if (path === "/api/uploads/complete" && request.method === "POST") {
      const body = await request.json();
      const key = body && body.key;
      const uploadId = body && body.uploadId;
      const parts = body && body.parts;
      if (!validComicKey(key) || typeof uploadId !== "string" || !uploadId || !Array.isArray(parts) || parts.length < 1 || parts.length > 10000) {
        return json({ error: "Invalid multipart completion request." }, 400);
      }
      const ordered = [...parts].sort((a, b) => Number(a.partNumber) - Number(b.partNumber));
      if (ordered.some((part, index) => Number(part.partNumber) !== index + 1 || typeof part.etag !== "string" || !part.etag)) {
        return json({ error: "Upload part list is incomplete or invalid." }, 400);
      }
      const upload = requireStorage(env).resumeMultipartUpload(key, uploadId);
      const object = await upload.complete(ordered.map((part) => ({ partNumber: Number(part.partNumber), etag: part.etag })));
      return json({ uploaded: true, key, size: object.size, etag: object.httpEtag });
    }
    if (path === "/api/uploads/abort" && request.method === "POST") {
      const body = await request.json();
      if (!body || !validComicKey(body.key) || typeof body.uploadId !== "string" || !body.uploadId) {
        return json({ error: "Invalid abort request." }, 400);
      }
      const upload = requireStorage(env).resumeMultipartUpload(body.key, body.uploadId);
      await upload.abort();
      return json({ aborted: true });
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
    return env.ASSETS.fetch(request);
  },
};
