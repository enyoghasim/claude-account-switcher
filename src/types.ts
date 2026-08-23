/** Shape Claude Code itself stores: { "claudeAiOauth": { ... } } on file, or as the
 * raw JSON payload of the "Claude Code-credentials" Keychain item on macOS. */
export interface OAuthCreds {
  accessToken: string;
  refreshToken: string;
  /** epoch ms when accessToken expires */
  expiresAt: number;
  /** epoch ms when refreshToken expires */
  refreshTokenExpiresAt?: number;
  scopes: string[];
  clientId?: string;
  subscriptionType?: string;
  rateLimitTier?: string;
}

export interface CredentialsFile {
  claudeAiOauth: OAuthCreds;
  [key: string]: unknown;
}

export interface ClaudeAuthIdentity {
  email?: string;
  orgId?: string;
  orgName?: string;
}

/** A single usage window (5h / weekly / opus, etc.), normalized for the UI. */
export interface UsageWindow {
  kind: string;
  label: string;
  /** 0-100 */
  percent: number;
  severity: string;
  resetsAt: string | null;
}

export interface UsageSnapshot {
  fetchedAt: number;
  windows: UsageWindow[];
  sessionPercent: number | null;
  weeklyPercent: number | null;
  error?: string;
  /** earliest time a retry is allowed (epoch ms) — backoff on 429 */
  retryAfter?: number;
}

/** Profile metadata (no secrets) — kept in globalState. */
export interface AccountProfile {
  id: string;
  label: string;
  subscriptionType?: string;
  authEmail?: string;
  authOrgId?: string;
  authOrgName?: string;
  addedAt: number;
  order: number;
  lastUsage?: UsageSnapshot;
}

/** What the webview receives to render one account card. */
export interface ViewAccount {
  id: string;
  label: string;
  subscriptionType?: string;
  isActive: boolean;
  windows: UsageWindow[];
  error?: string;
  fetchedAt?: number;
  needsReauthorization: boolean;
}
