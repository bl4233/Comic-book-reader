import React, { useEffect, useState } from "react";
import { LockKeyhole, LogOut, ShieldCheck } from "lucide-react";

export default function AuthGate({ children }) {
  const [status, setStatus] = useState("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function checkSession() {
    setStatus("checking");
    try {
      const response = await fetch("/api/session", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      setStatus(data.authenticated ? "authenticated" : "locked");
    } catch {
      setStatus("offline");
    }
  }

  useEffect(() => { checkSession(); }, []);

  async function signIn(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const submittedPassword = String(formData.get("password") || "");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(submittedPassword));
    const fingerprint = Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: submittedPassword }),
      });
      const data = await response.json();
      if (!response.ok) {
        const detail = data.providedLength === undefined ? "" : ` (browser sent ${data.providedLength} characters; fingerprint ${fingerprint})`;
        throw new Error((data.error || "Could not sign in.") + detail);
      }
      setStatus("authenticated");
    } catch (cause) {
      setError(cause.message || "Could not reach the archive.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try { await fetch("/api/logout", { method: "POST", credentials: "same-origin" }); }
    finally { setStatus("locked"); }
  }

  if (status === "checking") {
    return <main className="auth-screen"><div className="auth-panel"><span className="auth-mark">D</span><p>CHECKING PRIVATE ARCHIVE</p></div></main>;
  }

  if (status === "offline") {
    return <main className="auth-screen"><div className="auth-panel"><span className="auth-mark">D</span><p>ARCHIVE API UNAVAILABLE</p><h1>Connect the Worker.</h1><p className="auth-copy">The private archive needs the Cloudflare Worker API. Open the deployed Worker URL or run the app through Wrangler with its local environment configured.</p><button className="auth-submit" onClick={checkSession}>Retry connection</button></div></main>;
  }

  if (status !== "authenticated") {
    return (
      <main className="auth-screen">
        <form className="auth-panel" onSubmit={signIn}>
          <span className="auth-mark">D</span>
          <div className="auth-kicker"><LockKeyhole size={14}/> PRIVATE READING ROOM</div>
          <h1>DOOMSDAY<br/><em>ARCHIVE.</em></h1>
          <p className="auth-copy">A private Marvel reading archive. Sign in to access your library and stored issues.</p>
          <label className="auth-label" htmlFor="archive-password">ARCHIVE PASSWORD</label>
          <input id="archive-password" name="password" type="password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? "UNLOCKING…" : "UNLOCK ARCHIVE"}</button>
          <small><ShieldCheck size={13}/> Files remain in a private Backblaze B2 bucket.</small>
        </form>
      </main>
    );
  }

  return <><div className="auth-session-bar"><span><ShieldCheck size={13}/> PRIVATE SESSION</span><button onClick={signOut}><LogOut size={13}/> Lock archive</button></div>{children}</>;
}
