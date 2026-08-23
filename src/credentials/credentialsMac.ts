import { spawnSync } from "child_process";
import * as os from "os";
import * as vscode from "vscode";
import { OAuthCreds } from "../types";
import { hasAccessToken, hasUsableOAuthCreds, sameNonEmptyToken } from "./credentialValidation";
import { CredentialsBackend } from "./credentialsBackend";

const SECURITY_BIN = "/usr/bin/security";
const LIVE_SERVICE = "Claude Code-credentials";
const BACKUP_SERVICE = "Claude Code-credentials-switcher-backup";
const KNOWN_ACCOUNT_KEY = "claudeSwitcher.mac.knownAccount";

/**
 * macOS implementation: Claude Code CLI keeps its live credential in the Keychain,
 * not in a file (there is no ~/.claude/.credentials.json on macOS). We shell out to
 * /usr/bin/security via execFile-style spawnSync (array args, no shell) to read/write
 * the "Claude Code-credentials" generic-password item.
 *
 * The item's exact `account` attribute isn't documented, so instead of hardcoding a
 * guess, we discover it from the live item the first time we see it and remember it
 * (in extension globalState) for later writes/backups, falling back to the current
 * OS username only if no live item has ever been observed.
 */
export class MacKeychainCredentialsBackend implements CredentialsBackend {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private knownAccount(): string {
    return (
      this.context.globalState.get<string>(KNOWN_ACCOUNT_KEY) ?? os.userInfo().username
    );
  }

  private rememberAccount(account: string): void {
    if (account && account !== this.knownAccount()) {
      void this.context.globalState.update(KNOWN_ACCOUNT_KEY, account);
    }
  }

  /** Reads both the account attribute and the raw password data for a service, if present. */
  private queryItem(service: string): { account: string | null; data: string | null } {
    const attrs = spawnSync(SECURITY_BIN, ["find-generic-password", "-s", service, "-g"], {
      encoding: "utf8",
    });
    const combined = `${attrs.stdout ?? ""}\n${attrs.stderr ?? ""}`;
    const acctMatch = combined.match(/"acct"<blob>="([^"]*)"/);
    const account = acctMatch ? acctMatch[1] : null;

    const pw = spawnSync(SECURITY_BIN, ["find-generic-password", "-s", service, "-w"], {
      encoding: "utf8",
    });
    const data = pw.status === 0 ? pw.stdout.replace(/\n$/, "") : null;

    if (account) {
      this.rememberAccount(account);
    }
    return { account, data };
  }

  private parseCreds(data: string | null): OAuthCreds | null {
    if (!data) {
      return null;
    }
    try {
      const parsed = JSON.parse(data) as { claudeAiOauth?: OAuthCreds } & Partial<OAuthCreds>;
      const candidate = parsed.claudeAiOauth ?? (parsed as OAuthCreds);
      return hasAccessToken(candidate) ? candidate : null;
    } catch {
      return null;
    }
  }

  readCurrent(): OAuthCreds | null {
    return this.parseCreds(this.queryItem(LIVE_SERVICE).data);
  }

  private setItem(service: string, account: string, data: string): void {
    const result = spawnSync(
      SECURITY_BIN,
      ["add-generic-password", "-U", "-s", service, "-a", account, "-w", data],
      { encoding: "utf8" }
    );
    if (result.status !== 0) {
      throw new Error(
        `Failed to write Keychain item "${service}": ${(result.stderr || result.stdout || "unknown error").trim()}`
      );
    }
  }

  writeCreds(creds: OAuthCreds): void {
    if (!hasUsableOAuthCreds(creds)) {
      throw new Error("Refusing to write incomplete Claude OAuth credentials.");
    }
    const account = this.queryItem(LIVE_SERVICE).account ?? this.knownAccount();
    this.setItem(LIVE_SERVICE, account, JSON.stringify({ claudeAiOauth: creds }));
  }

  writeCredsIfCurrent(expected: OAuthCreds, next: OAuthCreds): boolean {
    const current = this.readCurrent();
    if (!current || !sameNonEmptyToken(current.refreshToken, expected.refreshToken)) {
      return false;
    }
    this.writeCreds(next);
    return true;
  }

  backupCurrent(): boolean {
    const live = this.queryItem(LIVE_SERVICE);
    if (!live.data) {
      return false;
    }
    try {
      this.setItem(BACKUP_SERVICE, live.account ?? this.knownAccount(), live.data);
      return true;
    } catch {
      return false;
    }
  }

  hasBackup(): boolean {
    return this.queryItem(BACKUP_SERVICE).data !== null;
  }

  restoreBackup(): boolean {
    const backup = this.queryItem(BACKUP_SERVICE);
    if (!backup.data) {
      return false;
    }
    try {
      const account = this.queryItem(LIVE_SERVICE).account ?? backup.account ?? this.knownAccount();
      this.setItem(LIVE_SERVICE, account, backup.data);
      return true;
    } catch {
      return false;
    }
  }

  describeLocation(): string {
    return `macOS Keychain item "${LIVE_SERVICE}"`;
  }
}
