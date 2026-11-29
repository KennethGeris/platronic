export type AuthFormError =
  | "invalidCredentials"
  | "emailTaken"
  | "genericError"
  | "invalidInvite"
  | "inviteEmailMismatch"
  | "rateLimited";

/**
 * Supabase marks a user as signed out with a small set of deterministic client
 * errors. Everything else — including 5xx responses, rate limits, and network
 * failures — is operational and must not be reported as "not logged in".
 */
const SIGNED_OUT_STATUSES = new Set([400, 401, 403, 404]);

export function isSignedOutAuthError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const candidate = error as {
    __isAuthError?: unknown;
    name?: unknown;
    status?: unknown;
  };
  const isAuthError = candidate.__isAuthError === true;
  if (!isAuthError) {
    return false;
  }
  if (candidate.name === "AuthSessionMissingError") {
    return true;
  }
  return (
    typeof candidate.status === "number" &&
    SIGNED_OUT_STATUSES.has(candidate.status)
  );
}

/** Maps Supabase Auth failures to the neutral keys rendered by auth forms. */
export function mapAuthError(message: string): AuthFormError {
  const normalized = message.toLowerCase();

  if (
    normalized.includes("rate limit") ||
    normalized.includes("too many requests")
  ) {
    return "rateLimited";
  }
  if (
    normalized.includes("already") ||
    normalized.includes("registered") ||
    normalized.includes("exists")
  ) {
    return "emailTaken";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("credentials") ||
    normalized.includes("password")
  ) {
    return "invalidCredentials";
  }
  return "genericError";
}
