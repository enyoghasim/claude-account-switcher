import { OAuthCreds } from "../types";

/**
 * Reads and writes the ONE "live" credential Claude Code CLI itself uses.
 * On Windows/Linux that's a flat file; on macOS it's a Keychain item. Everything
 * else in the extension (profile storage, usage polling, token refresh) only ever
 * deals with in-memory OAuthCreds objects and doesn't care which backend produced them.
 */
export interface CredentialsBackend {
  /** Returns the live claudeAiOauth object, or null if missing/unreadable. */
  readCurrent(): OAuthCreds | null;

  /** Writes creds as the live credential. Throws on failure. */
  writeCreds(creds: OAuthCreds): void;

  /**
   * Replaces the live credential only while it still contains the refresh token
   * that was just spent (compare-and-swap). Returns whether the write happened.
   */
  writeCredsIfCurrent(expected: OAuthCreds, next: OAuthCreds): boolean;

  /** Snapshots the current live credential so a switch can be undone. */
  backupCurrent(): boolean;

  hasBackup(): boolean;

  /** Restores the live credential from the last backup. */
  restoreBackup(): boolean;

  /** Human-readable description of where the live credential lives, for diagnostics/UI. */
  describeLocation(): string;
}
