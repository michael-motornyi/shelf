export function isAuthEnabled() {
  return process.env.AUTH_ENABLED !== "false";
}

export function isAllowedEmail(
  email: unknown,
  allowlist = process.env.AUTH_ALLOWED_EMAILS,
) {
  if (typeof email !== "string" || !email.trim()) return false;
  const allowed = (allowlist ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

export function isAllowedGoogleProfile(
  profile:
    | {
        email?: unknown;
        email_verified?: unknown;
      }
    | undefined,
) {
  return profile?.email_verified === true && isAllowedEmail(profile.email);
}

export function isAuthConfigured() {
  return Boolean(
    process.env.AUTH_SECRET &&
      process.env.AUTH_GOOGLE_ID &&
      process.env.AUTH_GOOGLE_SECRET &&
      process.env.AUTH_ALLOWED_EMAILS?.trim(),
  );
}
