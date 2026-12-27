import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Router from "./Router.jsx";
import AdminPortal from "./AdminPortal.jsx";
import "./index.css";

const isAdminPortal = window.location.pathname.startsWith("/admin");

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {isAdminPortal ? <AdminPortal /> : <Router />}
  </StrictMode>
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("Figo PWA service worker registration failed:", error);
    });
  });
}
