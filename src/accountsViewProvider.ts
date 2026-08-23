import * as vscode from "vscode";
import { ProfileStore } from "./profileStore";
import { requiresProfileReauthorization } from "./oauthRefresh";
import { hasUsableOAuthCreds } from "./credentials/credentialValidation";
import { ViewAccount } from "./types";

type WebviewMessage =
  | { type: "ready" }
  | { type: "switch"; id: string }
  | { type: "refresh"; id?: string }
  | { type: "add" }
  | { type: "login" }
  | { type: "remove"; id: string }
  | { type: "rename"; id: string }
  | { type: "undo" }
  | { type: "reorder"; ids: string[] };

export interface AccountsViewCallbacks {
  onSwitch: (id: string) => void;
  onRefresh: (id?: string) => void;
  onAdd: () => void;
  onLogin: () => void;
  onRemove: (id: string) => void;
  onRename: (id: string) => void;
  onUndo: () => void;
  onReorder: (ids: string[]) => void;
}

/** Activity-bar panel: SolidJS webview showing accounts, usage, and actions. */
export class AccountsViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "claudeSwitcher.accountsView";
  private view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly store: ProfileStore,
    private readonly callbacks: AccountsViewCallbacks
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist", "webview")],
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage((msg: WebviewMessage) => {
      switch (msg.type) {
        case "ready":
          this.refresh();
          break;
        case "switch":
          this.callbacks.onSwitch(msg.id);
          break;
        case "refresh":
          this.callbacks.onRefresh(msg.id);
          break;
        case "add":
          this.callbacks.onAdd();
          break;
        case "login":
          this.callbacks.onLogin();
          break;
        case "remove":
          this.callbacks.onRemove(msg.id);
          break;
        case "rename":
          this.callbacks.onRename(msg.id);
          break;
        case "undo":
          this.callbacks.onUndo();
          break;
        case "reorder":
          this.callbacks.onReorder(msg.ids);
          break;
      }
    });

    this.refresh();
  }

  refresh(): void {
    if (!this.view) {
      return;
    }
    const activeId = this.store.getActiveId();
    const warnThreshold = vscode.workspace
      .getConfiguration("claudeSwitcher")
      .get<number>("warnThresholdPercent", 80);

    void Promise.all(
      this.store.list().map(async (p): Promise<ViewAccount> => {
        const creds = await this.store.getCreds(p.id);
        const error = p.lastUsage?.error;
        const needsReauthorization = !hasUsableOAuthCreds(creds) || requiresProfileReauthorization(error);
        return {
          id: p.id,
          label: p.label,
          subscriptionType: p.subscriptionType,
          isActive: p.id === activeId,
          windows: p.lastUsage?.windows ?? [],
          error: needsReauthorization ? "Needs reauthorization." : error,
          fetchedAt: p.lastUsage?.fetchedAt,
          needsReauthorization,
        };
      })
    ).then((accounts) => {
      void this.view?.webview.postMessage({ type: "state", accounts, warnThreshold });
    });
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = getNonce();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", "webview", "panel.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", "webview", "panel.css"));
    const csp = [
      "default-src 'none'",
      `style-src 'unsafe-inline' ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      `font-src ${webview.cspSource}`,
    ].join("; ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>Claude Accounts</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce(): string {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
