import React, { useState } from "react";
import { ArrowRight, BookOpen } from "lucide-react";

const PROFILES = [
  { id: "blaze", name: "Blaze" },
  { id: "rayan", name: "Rayan" },
  { id: "thor", name: "Thor" },
  { id: "trigun", name: "Trigun" },
  { id: "kiriyama", name: "Kiriyama" },
];
const PROFILE_NAMES = PROFILES.map(({ name }) => name).join(", ");
const PROFILE_LABELS = PROFILES.map(({ name }) => name).join(" · ");

function readActiveProfile() {
  try {
    const id = sessionStorage.getItem("dda-active-profile");
    return PROFILES.find((profile) => profile.id === id) || null;
  } catch {
    return null;
  }
}

export default function AuthGate({ children }) {
  const [profile, setProfile] = useState(readActiveProfile);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");

  function enterProfile(event) {
    event.preventDefault();
    const normalized = username.trim().toLocaleLowerCase("en-US");
    const selected = PROFILES.find((item) => item.name.toLocaleLowerCase("en-US") === normalized);

    if (!selected) {
      setError("Profile not found. Enter " + PROFILE_NAMES + ".");
      return;
    }

    try { sessionStorage.setItem("dda-active-profile", selected.id); } catch {}
    setError("");
    setProfile(selected);
  }

  function switchProfile() {
    try { sessionStorage.removeItem("dda-active-profile"); } catch {}
    setUsername("");
    setError("");
    setProfile(null);
  }

  if (profile) {
    return typeof children === "function" ? children(profile, switchProfile) : children;
  }

  return (
    <main className="auth-screen profile-screen">
      <form className="auth-panel profile-panel" onSubmit={enterProfile}>
        <span className="auth-mark"><BookOpen size={25}/></span>
        <div className="auth-kicker">DOOMSDAY ARCHIVE / FAMILY LIBRARY</div>
        <h1>WHO'S<br/><em>READING?</em></h1>
        <p className="auth-copy">Enter your username to open your personal reading profile.</p>
        <label className="auth-label" htmlFor="profile-username">USERNAME</label>
        <input
          id="profile-username"
          name="username"
          type="text"
          value={username}
          onChange={(event) => { setUsername(event.target.value); setError(""); }}
          placeholder="Enter username"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          required
        />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-submit" type="submit">
          OPEN PROFILE <ArrowRight size={15}/>
        </button>
        <small>Profiles: {PROFILE_LABELS}</small>
      </form>
    </main>
  );
}
