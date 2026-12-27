import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Router from "./Router.jsx";
<<<<<<< HEAD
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
=======
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Router />
  </StrictMode>
);
>>>>>>> aa28bb9ef263ce199fec0f3e53dfac5e51b50502
