const AUTH_FALLBACK_PATH = "/dashboard";
// A neutral origin is enough to validate relative paths without trusting the
// request's Host header. Absolute URLs are rejected by the origin comparison.
const AUTH_REDIRECT_ORIGIN = "https://platoric.invalid";
const AUTH_LOOP_PATHS = new Set(["/login", "/signup", "/auth/callback"]);
const INVITE_PATH_PATTERN = /^\/invite\/([a-f0-9]{48})(?:[/?#]|$)/;

/**
 * Resolves an auth callback `next` value to a same-origin path. Concatenating a
 * raw query value onto an origin allows redirects like `@evil.example/` to
 * become absolute URLs.
 */
export function safeNextPath(value: string | null, origin: string): string {
  if (!value) {
    return AUTH_FALLBACK_PATH;
  }

  try {
    const target = new URL(value, origin);
    if (target.origin !== origin) {
      return AUTH_FALLBACK_PATH;
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return AUTH_FALLBACK_PATH;
  }
}

/** Sanitizes the `next` value carried by sign-in and sign-up forms. */
export function safeAuthRedirectPath(
  value: string | string[] | null | undefined,
): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const path = safeNextPath(raw ?? null, AUTH_REDIRECT_ORIGIN);

  try {
    const pathname = new URL(path, AUTH_REDIRECT_ORIGIN).pathname;
    if (AUTH_LOOP_PATHS.has(pathname)) {
      return AUTH_FALLBACK_PATH;
    }
  } catch {
    return AUTH_FALLBACK_PATH;
  }

  return path;
}

/** Extracts a well-formed invite token from an internal return path. */
export function inviteTokenFromPath(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }
  return INVITE_PATH_PATTERN.exec(value)?.[1] ?? null;
}
