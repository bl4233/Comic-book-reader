import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import AuthGate from "./AuthGate.jsx";
import "./styles.css";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Doomsday offline shell could not be registered:", error);
    });
  });
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AuthGate>
      {(profile, onSwitchProfile) => (
        <App profile={profile} onSwitchProfile={onSwitchProfile} />
      )}
    </AuthGate>
  </React.StrictMode>
);
