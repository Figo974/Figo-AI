import { useCallback, useEffect, useState } from "react";

let deferredInstallEvent = null;
let appInstalled = false;
const installStateListeners = new Set();
const INSTALL_MARKER_KEY = "figoai_pwa_installed";

export function isIosDevice() {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
}

function isAppInstalled() {
  const runningInstalled = Boolean(
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
  if (runningInstalled) return true;
  try {
    return window.localStorage.getItem(INSTALL_MARKER_KEY) === "yes";
  } catch {
    return false;
  }
}

function markInstalled() {
  appInstalled = true;
  try {
    window.localStorage.setItem(INSTALL_MARKER_KEY, "yes");
  } catch {
    // The in-memory state still hides the button in the current page.
  }
}

function getInstallState() {
  if (isAppInstalled()) appInstalled = true;
  return { deferredInstallEvent, isInstalled: appInstalled };
}

function publishInstallState() {
  const state = getInstallState();
  installStateListeners.forEach((listener) => listener(state));
}

// Capture the install event during application startup. Authentication can
// delay mounting a dashboard long enough for a component-only listener to miss it.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    // If the browser offers a new install prompt, a previously installed copy
    // was likely removed from this browser profile.
    appInstalled = false;
    try { window.localStorage.removeItem(INSTALL_MARKER_KEY); } catch {}
    deferredInstallEvent = event;
    publishInstallState();
  });
  window.addEventListener("appinstalled", () => {
    markInstalled();
    deferredInstallEvent = null;
    publishInstallState();
  });
  window.addEventListener("pageshow", publishInstallState);
  window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", publishInstallState);
}

export function usePwaInstall() {
  const [installState, setInstallState] = useState(getInstallState);

  useEffect(() => {
    installStateListeners.add(setInstallState);
    setInstallState(getInstallState());
    return () => installStateListeners.delete(setInstallState);
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredInstallEvent) return "unavailable";

    const installEvent = deferredInstallEvent;
    deferredInstallEvent = null;
    publishInstallState();
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice?.outcome === "accepted") markInstalled();
      publishInstallState();
      return choice?.outcome || "unknown";
    } catch {
      publishInstallState();
      return "error";
    }
  }, []);

  return {
    isInstalled: installState.isInstalled,
    canPromptInstall: Boolean(installState.deferredInstallEvent),
    isIos: isIosDevice(),
    promptInstall,
  };
}
