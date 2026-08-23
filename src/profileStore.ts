import * as crypto from "crypto";
import * as vscode from "vscode";
import { sameNonEmptyToken } from "./credentials/credentialValidation";
import { AccountProfile, ClaudeAuthIdentity, OAuthCreds, UsageSnapshot } from "./types";

const PROFILES_KEY = "claudeSwitcher.profiles";
const ACTIVE_KEY = "claudeSwitcher.activeId";
const SECRET_PREFIX = "claudeSwitcher.account.";

/**
 * Profile metadata (list, order, cached usage) lives in globalState. Secrets (OAuth
 * tokens) live in VS Code's SecretStorage, which is OS-keychain-backed on every
 * platform already — this part needs no macOS-specific handling.
 */
export class ProfileStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private get profiles(): AccountProfile[] {
    return this.context.globalState.get<AccountProfile[]>(PROFILES_KEY, []);
  }

  private async saveProfiles(profiles: AccountProfile[]): Promise<void> {
    await this.context.globalState.update(PROFILES_KEY, profiles);
  }

  list(): AccountProfile[] {
    return [...this.profiles].sort((a, b) => a.order - b.order);
  }

  get(id: string): AccountProfile | undefined {
    return this.profiles.find((p) => p.id === id);
  }

  getActiveId(): string | undefined {
    return this.context.globalState.get<string>(ACTIVE_KEY);
  }

  async setActiveId(id: string | undefined): Promise<void> {
    await this.context.globalState.update(ACTIVE_KEY, id);
  }

  private secretKey(id: string): string {
    return SECRET_PREFIX + id;
  }

  async getCreds(id: string): Promise<OAuthCreds | null> {
    const raw = await this.context.secrets.get(this.secretKey(id));
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as OAuthCreds;
    } catch {
      return null;
    }
  }

  private async setCreds(id: string, creds: OAuthCreds): Promise<void> {
    await this.context.secrets.store(this.secretKey(id), JSON.stringify(creds));
  }

  async addFromCreds(label: string, creds: OAuthCreds): Promise<AccountProfile> {
    const profiles = this.profiles;
    const maxOrder = profiles.reduce((m, p) => Math.max(m, p.order), -1);
    const profile: AccountProfile = {
      id: crypto.randomUUID(),
      label,
      subscriptionType: creds.subscriptionType,
      addedAt: Date.now(),
      order: maxOrder + 1,
    };
    profiles.push(profile);
    await this.saveProfiles(profiles);
    await this.setCreds(profile.id, creds);
    await this.setActiveId(profile.id);
    return profile;
  }

  async remove(id: string): Promise<void> {
    const profiles = this.profiles.filter((p) => p.id !== id);
    await this.saveProfiles(profiles);
    await this.context.secrets.delete(this.secretKey(id));
    if (this.getActiveId() === id) {
      await this.setActiveId(undefined);
    }
  }

  async rename(id: string, label: string): Promise<void> {
    const profiles = this.profiles;
    const p = profiles.find((x) => x.id === id);
    if (p) {
      p.label = label;
      await this.saveProfiles(profiles);
    }
  }

  /** Persists a new relative order for the given profile ids (drag-to-reorder). */
  async reorder(orderedIds: string[]): Promise<void> {
    const profiles = this.profiles;
    orderedIds.forEach((id, index) => {
      const p = profiles.find((x) => x.id === id);
      if (p) {
        p.order = index;
      }
    });
    await this.saveProfiles(profiles);
  }

  async updateUsage(id: string, usage: UsageSnapshot): Promise<void> {
    const profiles = this.profiles;
    const p = profiles.find((x) => x.id === id);
    if (p) {
      p.lastUsage = usage;
      await this.saveProfiles(profiles);
    }
  }

  async updateIdentity(id: string, identity: ClaudeAuthIdentity): Promise<void> {
    const profiles = this.profiles;
    const p = profiles.find((x) => x.id === id);
    if (p) {
      p.authEmail = identity.email;
      p.authOrgId = identity.orgId;
      p.authOrgName = identity.orgName;
      await this.saveProfiles(profiles);
    }
  }

  /** Overwrites a profile's tokens (e.g. after a refresh). */
  async updateCreds(id: string, creds: OAuthCreds): Promise<void> {
    await this.setCreds(id, creds);
    const profiles = this.profiles;
    const p = profiles.find((x) => x.id === id);
    if (p && creds.subscriptionType && p.subscriptionType !== creds.subscriptionType) {
      p.subscriptionType = creds.subscriptionType;
      await this.saveProfiles(profiles);
    }
  }

  /** Finds a profile whose stored tokens match the given creds. */
  async findByTokens(creds: OAuthCreds): Promise<string | undefined> {
    for (const p of this.profiles) {
      const stored = await this.getCreds(p.id);
      if (
        stored &&
        (sameNonEmptyToken(stored.accessToken, creds.accessToken) ||
          sameNonEmptyToken(stored.refreshToken, creds.refreshToken))
      ) {
        return p.id;
      }
    }
    return undefined;
  }
}
