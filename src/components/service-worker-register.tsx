"use client";

import { useEffect } from "react";

/**
 * Registers the hand-written service worker in production builds.
 * Dev mode is intentionally skipped: Next.js dev assets change constantly and
 * a service worker cache makes debugging confusing. Use `next build && next start`
 * to verify offline behavior.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      return;
    }

    if (!("serviceWorker" in navigator)) {
      return;
    }

    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Registration is best-effort; the app still works online.
      });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);

  return null;
}
