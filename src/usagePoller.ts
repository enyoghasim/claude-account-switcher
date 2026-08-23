import { ProfileStore } from "./profileStore";
import { TokenRefresher, requiresProfileReauthorization } from "./oauthRefresh";
import { OAuthCreds, UsageSnapshot, UsageWindow } from "./types";

const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const USER_AGENT = "claude-code/2.0.14";
const BACKOFF_429_MS = 300_000; // 5 min after hitting the request rate limit
const POLL_FLOOR_SECONDS = 180;

interface RawWindow {
  utilization?: number;
  resets_at?: string | null;
}
interface RawLimit {
  kind?: string;
  group?: string;
  percent?: number;
  severity?: string;
  resets_at?: string | null;
}
interface RawUsage {
  five_hour?: RawWindow | null;
  seven_day?: RawWindow | null;
  limits?: RawLimit[];
}

function labelFor(kind: string, group: string): string {
  switch (kind) {
    case "session":
      return "Session (5h)";
    case "weekly_all":
      return "Weekly (all)";
    case "weekly_opus":
      return "Weekly (Opus)";
    case "weekly_sonnet":
      return "Weekly (Sonnet)";
    default:
      if (group === "session") return "Session (5h)";
      if (group === "weekly") return "Weekly";
      return kind || group || "Limit";
  }
}

export function parseUsage(raw: RawUsage): UsageSnapshot {
  const windows: UsageWindow[] = [];

  if (Array.isArray(raw.limits) && raw.limits.length > 0) {
    for (const l of raw.limits) {
      const percent = typeof l.percent === "number" ? l.percent : 0;
      windows.push({
        kind: l.kind ?? l.group ?? "limit",
        label: labelFor(l.kind ?? "", l.group ?? ""),
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        severity: l.severity ?? "normal",
        resetsAt: l.resets_at ?? null,
      });
    }
  } else {
    if (raw.five_hour) {
      windows.push({
        kind: "session",
        label: "Session (5h)",
        percent: Math.round(raw.five_hour.utilization ?? 0),
        severity: "normal",
        resetsAt: raw.five_hour.resets_at ?? null,
      });
    }
    if (raw.seven_day) {
      windows.push({
        kind: "weekly_all",
        label: "Weekly (all)",
        percent: Math.round(raw.seven_day.utilization ?? 0),
        severity: "normal",
        resetsAt: raw.seven_day.resets_at ?? null,
      });
    }
  }

  const session = windows.find((w) => w.kind === "session");
  const weekly = windows.find((w) => w.kind === "weekly_all" || w.kind.startsWith("weekly"));
  return {
    fetchedAt: Date.now(),
    windows,
    sessionPercent: session ? session.percent : null,
    weeklyPercent: weekly ? weekly.percent : null,
  };
}

interface FetchResult {
  snapshot?: UsageSnapshot;
  status: number;
  retryAfter?: number;
  error?: string;
}

async function fetchUsage(creds: OAuthCreds): Promise<FetchResult> {
  try {
    const res = await fetch(USAGE_URL, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + creds.accessToken,
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": USER_AGENT,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    });
    if (res.status === 429) {
      return { status: 429, retryAfter: Date.now() + BACKOFF_429_MS, error: "Rate limit (429)" };
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { status: res.status, error: `HTTP ${res.status}: ${body.slice(0, 160)}` };
    }
    const data = (await res.json()) as RawUsage;
    return { status: 200, snapshot: parseUsage(data) };
  } catch (e) {
    return { status: 0, error: (e as Error).message };
  }
}

/**
 * Periodically polls usage limits for every saved account. For the currently
 * active profile it just re-reads the live credential (kept fresh by Claude Code
 * CLI itself). For inactive profiles, it refreshes an expiring access token itself
 * before fetching — this is safe because an inactive profile's token is never being
 * spent by a live `claude` process at the same time.
 */
export class UsagePoller {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly store: ProfileStore,
    private readonly refresher: TokenRefresher,
    private readonly getIntervalSeconds: () => number,
    private readonly onUpdate: () => void,
    private readonly getActiveLiveCreds: () => OAuthCreds | null
  ) {}

  start(): void {
    this.stop();
    const intervalMs = Math.max(POLL_FLOOR_SECONDS, this.getIntervalSeconds()) * 1000;
    this.timer = setInterval(() => void this.pollAll(false), intervalMs);
    void this.pollAll(false);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  restart(): void {
    this.start();
  }

  async pollAll(force: boolean): Promise<void> {
    for (const profile of this.store.list()) {
      await this.pollOne(profile.id, force);
    }
    this.onUpdate();
  }

  async pollOne(id: string, force: boolean): Promise<void> {
    const profile = this.store.get(id);
    if (!profile) {
      return;
    }
    if (!force && profile.lastUsage?.retryAfter && profile.lastUsage.retryAfter > Date.now()) {
      return;
    }
    if (requiresProfileReauthorization(profile.lastUsage?.error) && !force) {
      return;
    }

    const isActive = this.store.getActiveId() === id;
    let creds = isActive ? this.getActiveLiveCreds() : await this.store.getCreds(id);
    if (!creds) {
      return;
    }

    if (!isActive && TokenRefresher.isExpired(creds)) {
      const refreshed = await this.refresher.refresh(creds);
      if (!refreshed.ok || !refreshed.creds) {
        await this.store.updateUsage(id, {
          fetchedAt: Date.now(),
          windows: profile.lastUsage?.windows ?? [],
          sessionPercent: profile.lastUsage?.sessionPercent ?? null,
          weeklyPercent: profile.lastUsage?.weeklyPercent ?? null,
          error: refreshed.error ?? "Failed to refresh token.",
        });
        return;
      }
      creds = refreshed.creds;
      await this.store.updateCreds(id, creds);
    }

    const result = await fetchUsage(creds);
    if (result.snapshot) {
      await this.store.updateUsage(id, result.snapshot);
    } else {
      await this.store.updateUsage(id, {
        fetchedAt: Date.now(),
        windows: profile.lastUsage?.windows ?? [],
        sessionPercent: profile.lastUsage?.sessionPercent ?? null,
        weeklyPercent: profile.lastUsage?.weeklyPercent ?? null,
        error: result.error ?? "Failed to fetch usage.",
        retryAfter: result.retryAfter,
      });
    }
  }
}
