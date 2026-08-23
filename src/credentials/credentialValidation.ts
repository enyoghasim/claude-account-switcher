import { OAuthCreds } from "../types";

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function hasAccessToken(creds: Partial<OAuthCreds> | null | undefined): boolean {
  return isNonEmptyString(creds?.accessToken);
}

export function hasUsableOAuthCreds(creds: Partial<OAuthCreds> | null | undefined): boolean {
  return isNonEmptyString(creds?.accessToken) && isNonEmptyString(creds?.refreshToken);
}

export function sameNonEmptyToken(a: unknown, b: unknown): boolean {
  return isNonEmptyString(a) && a === b;
}

/**
 * Decides whether a credential replica is a newer generation than the stored one.
 * Access-token expiry is compared first: refresh-token expiry is often an unchanged
 * absolute date and must not hide a later access-token rotation.
 */
export function shouldPreferCredentialCandidate(
  candidate: OAuthCreds,
  stored: OAuthCreds
): boolean {
  if (!hasUsableOAuthCreds(candidate)) {
    return false;
  }
  if (!hasUsableOAuthCreds(stored)) {
    return true;
  }
  if (
    sameNonEmptyToken(candidate.accessToken, stored.accessToken) &&
    sameNonEmptyToken(candidate.refreshToken, stored.refreshToken)
  ) {
    return true;
  }
  const candidateExpiry = timestamp(candidate.expiresAt);
  const storedExpiry = timestamp(stored.expiresAt);
  if (candidateExpiry !== storedExpiry) {
    return candidateExpiry > storedExpiry;
  }
  return timestamp(candidate.refreshTokenExpiresAt) > timestamp(stored.refreshTokenExpiresAt);
}

function timestamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
