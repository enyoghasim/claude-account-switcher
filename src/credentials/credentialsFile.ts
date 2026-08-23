import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { CredentialsFile, OAuthCreds } from "../types";
import { hasAccessToken, hasUsableOAuthCreds, sameNonEmptyToken } from "./credentialValidation";
import { CredentialsBackend } from "./credentialsBackend";

/**
 * Windows/Linux implementation: Claude Code CLI keeps its live credential in
 * ~/.claude/.credentials.json. Switching accounts = swapping the contents of that file.
 */
export class FileCredentialsBackend implements CredentialsBackend {
  private getPath(): string {
    const override = vscode.workspace
      .getConfiguration("claudeSwitcher")
      .get<string>("credentialsPath", "")
      .trim();
    if (override) {
      return override;
    }
    return path.join(os.homedir(), ".claude", ".credentials.json");
  }

  private backupPath(): string {
    return this.getPath() + ".bak";
  }

  private readRawFile(): CredentialsFile | null {
    try {
      const raw = fs.readFileSync(this.getPath(), "utf8");
      return JSON.parse(raw) as CredentialsFile;
    } catch {
      return null;
    }
  }

  readCurrent(): OAuthCreds | null {
    const parsed = this.readRawFile();
    const oauth = parsed?.claudeAiOauth;
    return hasAccessToken(oauth) ? (oauth as OAuthCreds) : null;
  }

  writeCreds(creds: OAuthCreds): void {
    if (!hasUsableOAuthCreds(creds)) {
      throw new Error("Refusing to write incomplete Claude OAuth credentials.");
    }
    const p = this.getPath();
    const dir = path.dirname(p);
    fs.mkdirSync(dir, { recursive: true });

    const existing = this.readRawFile() ?? ({} as CredentialsFile);
    const next: CredentialsFile = { ...existing, claudeAiOauth: creds };
    const json = JSON.stringify(next, null, 2);

    const tmp = p + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, json, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, p);
    try {
      fs.chmodSync(p, 0o600);
    } catch {
      /* best-effort on Windows */
    }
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
    const p = this.getPath();
    try {
      if (fs.existsSync(p)) {
        fs.copyFileSync(p, this.backupPath());
        return true;
      }
    } catch {
      /* ignore */
    }
    return false;
  }

  hasBackup(): boolean {
    try {
      return fs.existsSync(this.backupPath());
    } catch {
      return false;
    }
  }

  restoreBackup(): boolean {
    const bak = this.backupPath();
    const p = this.getPath();
    try {
      if (fs.existsSync(bak)) {
        fs.copyFileSync(bak, p);
        return true;
      }
    } catch {
      /* ignore */
    }
    return false;
  }

  describeLocation(): string {
    return this.getPath();
  }
}
