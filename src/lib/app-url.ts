import "server-only";

import { headers } from "next/headers";
import { normalizeHostname } from "@/lib/portal";

type AppOriginInput = {
  configured?: string | null;
  requestOrigin?: string | null;
  host?: string | null;
  proto?: string | null;
  /** In production, token-bearing URLs must use NEXT_PUBLIC_APP_URL. */
  requireConfigured?: boolean;
};

function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value?.trim()) {
    return null;
  }
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolve the canonical app origin without trusting arbitrary Host headers in
 * production. The configured URL is authoritative there; local development
 * prefers the current request so a stale localhost port cannot leak into QR
 * and invite links.
 */
export function resolveAppOrigin(input: AppOriginInput): string | null {
  const configured = normalizeOrigin(input.configured);
  if (input.requireConfigured) {
    // Production must never derive token-bearing URLs from caller-controlled
    // headers; the canonical configured origin is the only safe source.
    return configured;
  }

  // In development the request is authoritative so a configured localhost
  // origin cannot pin QR and invite links to the wrong port.
  const requestOrigin = normalizeOrigin(input.requestOrigin);
  if (requestOrigin) {
    return requestOrigin;
  }

  const host = input.host?.trim();
  if (!host || /[,\s/]/.test(host)) {
    return configured;
  }
  const proto =
    input.proto?.trim().toLowerCase() === "https"
      ? "https"
      : input.proto?.trim().toLowerCase() === "http"
        ? "http"
        : host.startsWith("localhost") || host.startsWith("127.0.0.1")
          ? "http"
          : "https";
  return `${proto}://${host}`;
}

function configuredPortalUrl(): string | null {
  const url =
    process.env.NEXT_PUBLIC_PORTAL_URL?.trim() ??
    process.env.PORTAL_URL?.trim();
  if (url) {
    return url;
  }

  const host = normalizeHostname(
    process.env.NEXT_PUBLIC_PORTAL_HOST ?? process.env.PORTAL_HOST,
  );
  if (!host) {
    return null;
  }
  return `${process.env.NODE_ENV === "production" ? "https" : "http"}://${host}`;
}

/** Server-only wrapper for Server Actions and Server Components. */
export async function getAppOriginFromHeaders(): Promise<string> {
  const requestHeaders = await headers();
  const origin = resolveAppOrigin({
    configured: process.env.NEXT_PUBLIC_APP_URL,
    requestOrigin: requestHeaders.get("origin"),
    host:
      requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
    proto: requestHeaders.get("x-forwarded-proto"),
    requireConfigured: process.env.NODE_ENV === "production",
  });
  if (!origin) {
    throw new Error(
      "Set NEXT_PUBLIC_APP_URL in production before generating invite or QR URLs.",
    );
  }
  return origin;
}

/**
 * Origin for staff-facing URLs: signup confirmation, invitations, and auth
 * callback redirects. Falls back to the public app URL on single-domain setups.
 */
export async function getPortalOriginFromHeaders(): Promise<string> {
  const requestHeaders = await headers();
  const origin = resolveAppOrigin({
    configured: configuredPortalUrl() ?? process.env.NEXT_PUBLIC_APP_URL,
    requestOrigin: requestHeaders.get("origin"),
    host:
      requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
    proto: requestHeaders.get("x-forwarded-proto"),
    requireConfigured: process.env.NODE_ENV === "production",
  });
  if (!origin) {
    throw new Error(
      "Set NEXT_PUBLIC_PORTAL_URL (or NEXT_PUBLIC_APP_URL) in production before generating staff URLs.",
    );
  }
  return origin;
}
