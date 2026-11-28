/**
 * Trust boundaries for the anonymous QR and booking surfaces. These helpers
 * operate on plain header objects so they can be tested without a running
 * Next.js server.
 */

/**
 * Proxy IP/protocol headers are only trustworthy when the deployment is known
 * to overwrite them. Development trusts them by default; production opts in
 * explicitly with `TRUST_PROXY_HEADERS=1` and fails closed otherwise.
 */
export function trustProxyHeaders(): boolean {
  const value = process.env.TRUST_PROXY_HEADERS?.trim().toLowerCase();
  if (value === "1" || value === "true" || value === "yes") {
    return true;
  }
  if (value === "0" || value === "false" || value === "no") {
    return false;
  }
  return process.env.NODE_ENV !== "production";
}

/**
 * Prefer the proxy-written real-IP header. If only X-Forwarded-For is present,
 * use its right-most hop: the hop added by the nearest trusted proxy is harder
 * for a caller to forge than the client-supplied left-most value.
 */
export function requestIpFromHeaders(
  headers: Headers,
  trustProxy = trustProxyHeaders(),
): string {
  if (!trustProxy) {
    return "unknown";
  }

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

/** Next URL protocol is the fallback when no trusted proxy supplies one. */
function normalizeProtocol(protocol: string): "http" | "https" {
  const value = protocol.replace(/:$/, "").trim().toLowerCase();
  return value === "https" ? "https" : "http";
}

type ProtocolRequest = {
  headers: Headers;
  nextUrl: { protocol: string };
};

/** The scheme an Origin header is expected to use for this request. */
export function requestProtocol(
  request: ProtocolRequest,
  trustProxy = trustProxyHeaders(),
): "http" | "https" {
  const forwarded = trustProxy
    ? request.headers
        .get("x-forwarded-proto")
        ?.split(",")[0]
        ?.trim()
        .toLowerCase()
    : undefined;
  if (forwarded === "http" || forwarded === "https") {
    return forwarded;
  }
  return normalizeProtocol(request.nextUrl.protocol);
}

/**
 * True only when an Origin header is present and names the same host, and
 * optionally the same scheme. Reads may omit the scheme check; writes must not.
 */
export function isSameOrigin(
  originHeader: string | null,
  host: string,
  protocol?: string,
): boolean {
  if (!originHeader) {
    return false;
  }
  try {
    const origin = new URL(originHeader);
    if (origin.host.toLowerCase() !== host.toLowerCase()) {
      return false;
    }
    if (
      protocol &&
      origin.protocol !== `${normalizeProtocol(protocol)}:`
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Optional deployment allowlist for Host-header confusion. Unset preserves
 * local and single-domain deployments; production should set a comma-separated
 * list of public hostnames.
 */
export function isTrustedHost(
  host: string,
  configuredHosts = process.env.TRUSTED_HOSTS,
): boolean {
  if (!configuredHosts?.trim()) {
    return true;
  }
  const allowed = configuredHosts
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(host.toLowerCase());
}
