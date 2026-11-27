/**
 * Host and path rules for separating the public promotion site from the staff
 * portal. These helpers are intentionally dependency-free so they can run in
 * Proxy (Node.js runtime) and in unit tests.
 */

const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/offline",
  "/icon.svg",
  "/manifest.webmanifest",
  "/robots.txt",
  "/sw.js",
]);

export function normalizeHostname(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const candidate = trimmed.includes("://") ? trimmed : `http://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
    return hostname || null;
  } catch {
    return null;
  }
}

/** `PORTAL_URL` wins; `PORTAL_HOST` is a hostname-only fallback. */
export function getPortalHost(input: {
  url?: string | null;
  host?: string | null;
}): string | null {
  return normalizeHostname(input.url) ?? normalizeHostname(input.host);
}

/**
 * With no configured portal host, every host is treated as the portal so local
 * development and single-domain deployments keep working.
 */
export function isPortalHost(input: {
  hostname: string | null | undefined;
  portalHost: string | null | undefined;
}): boolean {
  if (!input.portalHost) {
    return true;
  }
  return normalizeHostname(input.hostname) === input.portalHost;
}

/** Routes that must stay reachable from the public promotion domain. */
export function isPublicPortalPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return (
    pathname.startsWith("/r/") ||
    pathname.startsWith("/api/public/") ||
    pathname.startsWith("/icons/")
  );
}
