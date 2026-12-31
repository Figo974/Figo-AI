import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Router from "./Router.jsx";
import AdminPortal from "./AdminPortal.jsx";
import NewYearCelebration from "./NewYearCelebration.jsx";
import "./index.css";

const isAdminPortal = window.location.pathname.startsWith("/admin");

function FigoLaunch() {
  const [showSplash, setShowSplash] = useState(true);
  useEffect(() => {
    const timeout = window.setTimeout(() => setShowSplash(false), 2000);
    return () => window.clearTimeout(timeout);
  }, []);
  return <>
    {isAdminPortal ? <AdminPortal /> : <Router />}
    <NewYearCelebration />
    {showSplash && <div className="figo-launch-splash" role="status" aria-label="Figo AI is starting">
      <img src="/logo-mark.png" alt="Figo AI" />
      <span>Figo AI</span>
    </div>}
  </>;
}

createRoot(document.getElementById("root")).render(
  <StrictMode><FigoLaunch /></StrictMode>
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Figo PWA service worker registration failed:", error);
    });
  });
}
