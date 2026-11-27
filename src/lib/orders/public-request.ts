/**
 * Trust boundaries for the anonymous QR surface. These helpers operate on
 * plain header objects so they can be tested without a running Next.js server.
 */

/**
 * Prefer the proxy-written real-IP header. If only X-Forwarded-For is present,
 * use its right-most hop: the hop added by the nearest trusted proxy is harder
 * for a caller to forge than the client-supplied left-most value. Deployments
 * must ensure their edge overwrites these headers rather than appending to
 * client-supplied values.
 */
export function requestIpFromHeaders(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwarded = headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const nearestHop = forwarded?.at(-1);
  return nearestHop ?? "unknown";
}

/** True only when an Origin header is present and names the same host. */
export function isSameOrigin(
  originHeader: string | null,
  host: string,
): boolean {
  if (!originHeader) {
    return false;
  }
  try {
    return new URL(originHeader).host === host;
  } catch {
    return false;
  }
}
