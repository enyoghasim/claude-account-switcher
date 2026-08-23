import * as vscode from "vscode";
import { getConfiguredClaudeCommand, quoteForTerminal } from "./cli";
import { createCredentialsBackend } from "./credentials/credentialsBackendFactory";
import { ProfileStore } from "./profileStore";
import { SwitchController } from "./switchController";
import { TokenRefresher } from "./oauthRefresh";
import { UsagePoller } from "./usagePoller";
import { BrowserOAuthLogin } from "./browserAuth";
import { AccountsViewProvider } from "./accountsViewProvider";
import { AccountProfile } from "./types";

export function activate(context: vscode.ExtensionContext): void {
  const credentials = createCredentialsBackend(context);
  const store = new ProfileStore(context);
  const switchController = new SwitchController(store, credentials);
  const refresher = new TokenRefresher();
  const browserAuth = new BrowserOAuthLogin();

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = "claudeSwitcher.switchAccount";
  statusBar.show();

  const getInterval = () =>
    vscode.workspace.getConfiguration("claudeSwitcher").get<number>("pollIntervalSeconds", 240);

  const poller = new UsagePoller(store, refresher, getInterval, () => refreshUI(), () =>
    credentials.readCurrent()
  );

  const viewProvider = new AccountsViewProvider(context.extensionUri, store, {
    onSwitch: (id) => void runSwitch(id),
    onRefresh: (id) => void (id ? poller.pollOne(id, true).then(refreshUI) : poller.pollAll(true)),
    onAdd: () => void runCapture(),
    onLogin: () => void runBrowserLogin(),
    onRemove: (id) => void runRemove(id),
    onRename: (id) => void runRename(id),
    onUndo: () => void runUndo(),
    onReorder: (ids) => void store.reorder(ids).then(refreshUI),
  });

  function refreshUI(): void {
    const activeId = store.getActiveId();
    const active = activeId ? store.get(activeId) : undefined;
    updateStatusBar(statusBar, active);
    viewProvider.refresh();
  }

  async function runSwitch(id: string): Promise<void> {
    const res = await switchController.switchTo(id);
    vscode.window[res.ok ? "showInformationMessage" : "showWarningMessage"](res.message);
    if (res.ok) {
      await poller.pollOne(id, true);
    }
    refreshUI();
  }

  async function runCapture(): Promise<void> {
    const res = await switchController.captureCurrent();
    vscode.window[res.ok ? "showInformationMessage" : "showWarningMessage"](res.message);
    if (res.ok) {
      const activeId = store.getActiveId();
      if (activeId) {
        await poller.pollOne(activeId, true);
      }
    }
    refreshUI();
  }

  async function runBrowserLogin(): Promise<void> {
    const result = await browserAuth.authorize(
      (url) => vscode.env.openExternal(vscode.Uri.parse(url)),
      () =>
        vscode.window.showInputBox({
          title: "Paste the Claude authorization code",
          prompt: "After authorizing in the browser, paste the code shown on the page here.",
          ignoreFocusOut: true,
          placeHolder: "code#state or just the code",
        })
    );
    if (result.ok && result.creds) {
      try {
        credentials.writeCreds(result.creds);
        vscode.window.showInformationMessage(
          'Claude authorization completed. Click "Save current account" to keep it.'
        );
      } catch (e) {
        vscode.window.showWarningMessage("Authorized, but failed to activate the account: " + (e as Error).message);
      }
    } else {
      vscode.window.showWarningMessage(`Browser authorization failed: ${result.error ?? "unknown error"}`);
    }
    refreshUI();
  }

  async function runRemove(id: string): Promise<void> {
    const profile = store.get(id);
    const confirm = await vscode.window.showWarningMessage(
      `Remove the profile "${profile?.label ?? id}"? (does not log the account out of Claude)`,
      { modal: true },
      "Remove"
    );
    if (confirm === "Remove") {
      await store.remove(id);
      refreshUI();
    }
  }

  async function runRename(id: string): Promise<void> {
    const profile = store.get(id);
    const label = await vscode.window.showInputBox({
      title: "New profile name",
      value: profile?.label,
      validateInput: (v) => (v.trim().length === 0 ? "Enter a name" : undefined),
    });
    if (label) {
      await store.rename(id, label.trim());
      refreshUI();
    }
  }

  async function runUndo(): Promise<void> {
    const res = await switchController.undoSwitch();
    vscode.window[res.ok ? "showInformationMessage" : "showWarningMessage"](res.message);
    refreshUI();
  }

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(AccountsViewProvider.viewType, viewProvider),
    statusBar,
    { dispose: () => poller.stop() },
    vscode.commands.registerCommand("claudeSwitcher.addCurrentAccount", runCapture),
    vscode.commands.registerCommand("claudeSwitcher.switchAccount", async (id?: string) => {
      const targetId = id ?? (await pickAccount(store));
      if (targetId) {
        await runSwitch(targetId);
      }
    }),
    vscode.commands.registerCommand("claudeSwitcher.refreshUsage", async (id?: string) => {
      if (id) {
        await poller.pollOne(id, true);
      } else {
        await poller.pollAll(true);
      }
      refreshUI();
    }),
    vscode.commands.registerCommand("claudeSwitcher.login", () => {
      const command = getConfiguredClaudeCommand();
      const terminal = vscode.window.createTerminal({ name: "Claude Login" });
      terminal.show();
      terminal.sendText(`${quoteForTerminal(command)} auth login`);
    }),
    vscode.commands.registerCommand("claudeSwitcher.browserLogin", runBrowserLogin),
    vscode.commands.registerCommand("claudeSwitcher.removeAccount", async (id?: string) => {
      const targetId = id ?? (await pickAccount(store));
      if (targetId) {
        await runRemove(targetId);
      }
    }),
    vscode.commands.registerCommand("claudeSwitcher.renameAccount", async (id?: string) => {
      const targetId = id ?? (await pickAccount(store));
      if (targetId) {
        await runRename(targetId);
      }
    }),
    vscode.commands.registerCommand("claudeSwitcher.undoSwitch", runUndo),
    vscode.commands.registerCommand("claudeSwitcher.openPanel", () => {
      void vscode.commands.executeCommand("claudeSwitcher.accountsView.focus");
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("claudeSwitcher.pollIntervalSeconds")) {
        poller.restart();
      }
      if (e.affectsConfiguration("claudeSwitcher.warnThresholdPercent")) {
        refreshUI();
      }
    })
  );

  refreshUI();
  poller.start();
}

export function deactivate(): void {
  /* resources are released via context.subscriptions */
}

function updateStatusBar(item: vscode.StatusBarItem, active: AccountProfile | undefined): void {
  if (!active) {
    item.text = "$(account) Claude: no account";
    item.tooltip = "Click to add/switch a Claude account";
    item.backgroundColor = undefined;
    return;
  }
  const session = active.lastUsage?.sessionPercent;
  const pctText = typeof session === "number" ? ` · ${session}%` : "";
  item.text = `$(account) ${active.label}${pctText}`;

  const lines = [`Active Claude account: ${active.label}`];
  for (const w of active.lastUsage?.windows ?? []) {
    lines.push(`  ${w.label}: ${w.percent}%`);
  }
  lines.push("Click to switch account.");
  item.tooltip = lines.join("\n");

  const warn = vscode.workspace.getConfiguration("claudeSwitcher").get<number>("warnThresholdPercent", 80);
  item.backgroundColor =
    typeof session === "number" && session >= warn
      ? new vscode.ThemeColor("statusBarItem.warningBackground")
      : undefined;
}

async function pickAccount(store: ProfileStore): Promise<string | undefined> {
  const activeId = store.getActiveId();
  const accounts = store.list();
  if (accounts.length === 0) {
    vscode.window.showInformationMessage('No saved accounts. Use "Save current account as profile" first.');
    return undefined;
  }
  const items = accounts.map((p) => {
    const u = p.lastUsage;
    const parts: string[] = [];
    if (typeof u?.sessionPercent === "number") parts.push(`5h: ${u.sessionPercent}%`);
    if (typeof u?.weeklyPercent === "number") parts.push(`weekly: ${u.weeklyPercent}%`);
    return {
      label: (p.id === activeId ? "$(check) " : "$(account) ") + p.label,
      description: [p.subscriptionType, parts.join("  ")].filter(Boolean).join("  ·  "),
      id: p.id,
    };
  });
  const picked = await vscode.window.showQuickPick(items, {
    title: "Select an account",
    matchOnDescription: true,
  });
  return picked?.id;
}
