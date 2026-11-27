/**
 * Resolves an auth callback `next` value to a same-origin path. Concatenating a
 * raw query value onto an origin allows redirects like `@evil.example/` to
 * become absolute URLs.
 */
export function safeNextPath(value: string | null, origin: string): string {
  const fallback = "/dashboard";
  if (!value) {
    return fallback;
  }

  try {
    const target = new URL(value, origin);
    if (target.origin !== origin) {
      return fallback;
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
}
