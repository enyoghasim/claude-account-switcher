import * as crypto from "crypto";
import { CLAUDE_AI_AUTHORIZE_URL, CLAUDE_CODE_SCOPES, OAUTH_CLIENT_ID, OAUTH_TOKEN_URL } from "./oauthRefresh";
import { ClaudeAuthIdentity, OAuthCreds } from "./types";

/**
 * Claude Code's OAuth client only accepts a single, fixed, pre-registered redirect_uri —
 * a page Anthropic hosts that displays the authorization code for the user to copy back,
 * rather than redirecting to a local server. (A dynamic loopback redirect_uri, which is
 * what a typical "installed app" OAuth flow would use, is rejected with
 * `invalid_grant: Invalid 'redirect_uri' in request.`)
 */
const MANUAL_REDIRECT_URI = "https://console.anthropic.com/oauth/code/callback";

interface TokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  refresh_token_expires_in?: unknown;
  scope?: unknown;
  account?: { email_address?: unknown };
  organization?: { uuid?: unknown; name?: unknown };
}

export interface BrowserAuthorizationResult {
  ok: boolean;
  creds?: OAuthCreds;
  identity?: ClaudeAuthIdentity;
  error?: string;
}

/** Self-contained OAuth login (PKCE, manual code paste), so a new account can be
 * added without requiring the `claude` CLI to be installed. */
export class BrowserOAuthLogin {
  async authorize(
    openBrowser: (url: string) => Thenable<boolean>,
    promptForPastedCode: () => Thenable<string | undefined>
  ): Promise<BrowserAuthorizationResult> {
    try {
      const verifier = createCodeVerifier();
      const state = randomUrlSafe(32);
      const url = buildAuthorizationUrl(state, verifier.challenge);
      const opened = await openBrowser(url);
      if (!opened) {
        return { ok: false, error: "Could not open the browser for Claude authorization." };
      }

      const pasted = await promptForPastedCode();
      if (!pasted) {
        return { ok: false, error: "Cancelled." };
      }
      const { code, state: returnedState } = parsePastedCode(pasted);
      if (!code) {
        return { ok: false, error: "That doesn't look like a valid authorization code." };
      }
      if (returnedState && returnedState !== state) {
        return {
          ok: false,
          error: "The pasted code's state did not match this login attempt. Try authorizing again.",
        };
      }

      const tokenResponse = await exchangeAuthorizationCode(code, state, verifier.value);
      const parsed = parseTokenResponse(tokenResponse);
      if (!parsed.creds) {
        return { ok: false, error: "Authorization succeeded but no OAuth tokens were returned." };
      }
      return { ok: true, creds: parsed.creds, identity: parsed.identity };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
}

function buildAuthorizationUrl(state: string, codeChallenge: string): string {
  const url = new URL(CLAUDE_AI_AUTHORIZE_URL);
  url.searchParams.set("code", "true");
  url.searchParams.set("client_id", OAUTH_CLIENT_ID);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", MANUAL_REDIRECT_URI);
  url.searchParams.set("scope", CLAUDE_CODE_SCOPES.join(" "));
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  return url.toString();
}

/** The page shows a string like "CODE#STATE" (or sometimes just "CODE") to copy back. */
function parsePastedCode(pasted: string): { code: string; state?: string } {
  const trimmed = pasted.trim();
  const hashIndex = trimmed.indexOf("#");
  if (hashIndex === -1) {
    return { code: trimmed };
  }
  return { code: trimmed.slice(0, hashIndex), state: trimmed.slice(hashIndex + 1) };
}

function parseTokenResponse(data: TokenResponse): { creds?: OAuthCreds; identity?: ClaudeAuthIdentity } {
  if (!nonEmpty(data.access_token) || !nonEmpty(data.refresh_token)) {
    return {};
  }
  const now = Date.now();
  const creds: OAuthCreds = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: numberOr(data.expires_in) ? now + numberOr(data.expires_in)! * 1000 : now,
    refreshTokenExpiresAt: numberOr(data.refresh_token_expires_in)
      ? now + numberOr(data.refresh_token_expires_in)! * 1000
      : undefined,
    scopes: nonEmpty(data.scope) ? data.scope.split(/\s+/).filter(Boolean) : [...CLAUDE_CODE_SCOPES],
    clientId: OAUTH_CLIENT_ID,
  };
  const identity: ClaudeAuthIdentity = {
    email: stringOr(data.account?.email_address),
    orgId: stringOr(data.organization?.uuid),
    orgName: stringOr(data.organization?.name),
  };
  return { creds, identity: identity.email || identity.orgId ? identity : undefined };
}

async function exchangeAuthorizationCode(code: string, state: string, codeVerifier: string): Promise<TokenResponse> {
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "anthropic-beta": "oauth-2025-04-20",
      "User-Agent": "claude-account-switcher",
    },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      redirect_uri: MANUAL_REDIRECT_URI,
      client_id: OAUTH_CLIENT_ID,
      code_verifier: codeVerifier,
      state,
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Token exchange failed (HTTP ${response.status}): ${body.slice(0, 200)}`);
  }
  return (await response.json()) as TokenResponse;
}

function createCodeVerifier(): { value: string; challenge: string } {
  const value = randomUrlSafe(64);
  const challenge = crypto.createHash("sha256").update(value).digest("base64url");
  return { value, challenge };
}

function randomUrlSafe(bytes: number): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function stringOr(value: unknown): string | undefined {
  return nonEmpty(value) ? value : undefined;
}

function numberOr(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
