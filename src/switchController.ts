import * as vscode from "vscode";
import { CredentialsBackend } from "./credentials/credentialsBackend";
import { hasUsableOAuthCreds } from "./credentials/credentialValidation";
import { isClaudeRunning } from "./runningClaudeCheck";
import { ProfileStore } from "./profileStore";

export interface ActionResult {
  ok: boolean;
  message: string;
}

/** Orchestrates capturing the current account, switching, and undoing a switch. */
export class SwitchController {
  constructor(
    private readonly store: ProfileStore,
    private readonly credentials: CredentialsBackend
  ) {}

  /** Saves the currently logged-in account as a new profile (or refreshes a matching one). */
  async captureCurrent(): Promise<ActionResult> {
    const creds = this.credentials.readCurrent();
    if (!creds) {
      return {
        ok: false,
        message: `No logged-in account found (${this.credentials.describeLocation()}). Log in to Claude Code and try again.`,
      };
    }
    if (!hasUsableOAuthCreds(creds)) {
      return { ok: false, message: "Current Claude credentials are incomplete." };
    }

    const existingId = await this.store.findByTokens(creds);
    if (existingId) {
      const existing = this.store.get(existingId);
      await this.store.setActiveId(existingId);
      await this.store.updateCreds(existingId, creds);
      return { ok: true, message: `Updated saved profile "${existing?.label ?? existingId}".` };
    }

    const suggested = creds.subscriptionType ? `${creds.subscriptionType} account` : "New account";
    const label = await vscode.window.showInputBox({
      title: "Save current Claude account",
      prompt: "Profile name (e.g. Work, Personal)",
      value: suggested,
      validateInput: (v) => (v.trim().length === 0 ? "Enter a name" : undefined),
    });
    if (label === undefined) {
      return { ok: false, message: "Cancelled." };
    }

    const profile = await this.store.addFromCreds(label.trim(), creds);
    return { ok: true, message: `Saved profile "${profile.label}".` };
  }

  /** Switches to the given profile. Returns before writing if the user cancels the running-process warning. */
  async switchTo(id: string): Promise<ActionResult> {
    const profile = this.store.get(id);
    if (!profile) {
      return { ok: false, message: "Profile not found." };
    }
    if (this.store.getActiveId() === id) {
      return { ok: false, message: `"${profile.label}" is already active.` };
    }
    const creds = await this.store.getCreds(id);
    if (!creds || !hasUsableOAuthCreds(creds)) {
      return { ok: false, message: `"${profile.label}" needs reauthorization — its stored credentials are incomplete.` };
    }

    if (isClaudeRunning()) {
      const choice = await vscode.window.showWarningMessage(
        `A "claude" process is currently running in a terminal. Switching now can race it for the same ` +
          `single-use refresh token, which could sign it out unexpectedly. Switch anyway?`,
        { modal: true },
        "Switch anyway"
      );
      if (choice !== "Switch anyway") {
        return { ok: false, message: "Switch cancelled." };
      }
    }

    this.credentials.backupCurrent();
    try {
      this.credentials.writeCreds(creds);
    } catch (e) {
      return { ok: false, message: "Failed to write credentials: " + (e as Error).message };
    }
    await this.store.setActiveId(id);
    return { ok: true, message: `Switched to "${profile.label}".` };
  }

  async undoSwitch(): Promise<ActionResult> {
    if (!this.credentials.hasBackup()) {
      return { ok: false, message: "No backup to restore." };
    }
    if (!this.credentials.restoreBackup()) {
      return { ok: false, message: "Failed to restore the backup." };
    }
    const restored = this.credentials.readCurrent();
    const matched = restored ? await this.store.findByTokens(restored) : undefined;
    await this.store.setActiveId(matched);
    return { ok: true, message: "Restored the previous account." };
  }
}
