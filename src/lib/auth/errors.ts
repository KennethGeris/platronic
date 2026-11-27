export type AuthFormError =
  | "invalidCredentials"
  | "emailTaken"
  | "genericError"
  | "invalidInvite"
  | "inviteEmailMismatch"
  | "rateLimited";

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
