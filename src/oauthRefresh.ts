import { OAuthCreds } from "./types";
import { isNonEmptyString } from "./credentials/credentialValidation";

/**
 * Refreshes the Claude Code access token using the refresh token. The endpoint and
 * client_id are well-known values of the Claude Code client (this OAuth flow isn't
 * officially documented and may change). The refresh token is single-use — rotates
 * on every call — so the caller MUST persist the returned new refresh token.
 */
export const OAUTH_TOKEN_URL = "https://platform.claude.com/v1/oauth/token";
export const OAUTH_CLIENT_ID = "9d1c250a-e61b-44d9-88ed-5944d1962f5e";
export const CLAUDE_AI_AUTHORIZE_URL = "https://claude.com/cai/oauth/authorize";
const OAUTH_BETA = "oauth-2025-04-20";
export const CLAUDE_CODE_SCOPES = [
  "org:create_api_key",
  "user:profile",
  "user:inference",
  "user:sessions:claude_code",
  "user:mcp_servers",
  "user:file_upload",
];
const DEFAULT_REFRESH_SCOPES = CLAUDE_CODE_SCOPES.filter((s) => s !== "org:create_api_key");

export interface RefreshResult {
  ok: boolean;
  creds?: OAuthCreds;
  error?: string;
  status?: number;
  requiresReauthorization?: boolean;
}

export class TokenRefresher {
  async refresh(creds: OAuthCreds): Promise<RefreshResult> {
    try {
      if (!isNonEmptyString(creds.refreshToken)) {
        return {
          ok: false,
          requiresReauthorization: true,
          error: "Stored profile has no refresh token. Reauthorize this account profile.",
        };
      }

      const payload = {
        grant_type: "refresh_token",
        refresh_token: creds.refreshToken,
        client_id: creds.clientId ?? OAUTH_CLIENT_ID,
        scope: normalizeScopes(creds.scopes).join(" "),
      };

      const res = await fetch(OAUTH_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "anthropic-beta": OAUTH_BETA,
          "User-Agent": "claude-account-switcher",
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        if (res.status === 400 && body.toLowerCase().includes("invalid_grant")) {
          return {
            ok: false,
            status: res.status,
            requiresReauthorization: true,
            error: "Refresh token is invalid or expired. Reauthorize this account profile.",
          };
        }
        return {
          ok: false,
          status: res.status,
          error: `HTTP ${res.status} from token endpoint: ${body.slice(0, 200)}`,
        };
      }

      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        refresh_token_expires_in?: number;
        expires_in?: number;
        scope?: string;
      };
      if (!data.access_token) {
        return { ok: false, error: "No access_token in response." };
      }

      const next: OAuthCreds = {
        ...creds,
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? creds.refreshToken,
        refreshTokenExpiresAt: data.refresh_token_expires_in
          ? Date.now() + data.refresh_token_expires_in * 1000
          : creds.refreshTokenExpiresAt,
        expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : creds.expiresAt,
        scopes: data.scope ? data.scope.split(/\s+/).filter(Boolean) : creds.scopes,
      };
      return { ok: true, creds: next };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  static isExpired(creds: OAuthCreds): boolean {
    return typeof creds.expiresAt === "number" && creds.expiresAt - 60_000 < Date.now();
  }
}

export function requiresProfileReauthorization(error: string | undefined): boolean {
  const text = error?.toLowerCase() ?? "";
  return (
    text.includes("invalid_grant") ||
    text.includes("reauthorize this account profile") ||
    text.includes("http 401") ||
    text.includes("http 403")
  );
}

function normalizeScopes(scopes: unknown): string[] {
  if (!Array.isArray(scopes)) {
    return DEFAULT_REFRESH_SCOPES;
  }
  const normalized = scopes.filter(isNonEmptyString);
  return normalized.length > 0 ? normalized : DEFAULT_REFRESH_SCOPES;
}
