# Claude Account Switcher

Switch between saved Claude accounts from a VS Code sidebar panel, with live usage limits per account. Built specifically to work on **macOS**, where Claude Code CLI stores its login in the system **Keychain** rather than in a plain file.

![activity bar icon](media/icon.svg)

## Why this exists

Most similar tools assume Claude Code keeps its credentials in `~/.claude/.credentials.json`. On macOS that file doesn't exist — Claude Code stores the OAuth tokens in the Keychain, under the service name `Claude Code-credentials`. This extension reads and writes that Keychain item directly (via `/usr/bin/security`, never a shell string) instead of assuming a file exists.

Everything else — saved-profile secrets, usage polling, token refresh, browser-based login — works the same way a file-based tool would, since none of that depends on where the *live* credential happens to live.

## Requirements

- macOS (the credential backend is Keychain-only for now — see [Platform support](#platform-support))
- VS Code 1.85+, or any VS Code-compatible editor (Cursor, Antigravity IDE, etc.)
- [Claude Code CLI](https://claude.com/claude-code) installed and logged in to at least one account — **or** use the built-in browser login (see below) if you don't want to install the CLI at all

## Installing

This isn't published to the VS Code Marketplace (it's a personal tool), so install it from the built `.vsix`:

```bash
git clone https://github.com/enyoghasim/claude-account-switcher.git
cd claude-account-switcher
npm install
npm run package        # builds dist/extension.js and dist/webview/*
npx vsce package --no-dependencies
```

That produces `claude-account-switcher-<version>.vsix` in the project root. Install it into whichever editor you use:

```bash
# VS Code
code --install-extension claude-account-switcher-0.1.0.vsix

# Cursor
cursor --install-extension claude-account-switcher-0.1.0.vsix

# Antigravity IDE (Google's VS Code-based IDE)
"/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide" \
  --install-extension claude-account-switcher-0.1.0.vsix
```

Any VS Code fork with a CLI shim works the same way — the `--install-extension <path>` flag is standard. If a fork doesn't expose its CLI on `PATH`, look for a `bin/<name>` script inside `<App>.app/Contents/Resources/app/bin/` and call that directly, as above.

After installing, reload the editor window once so the extension activates.

## Using it

Everything lives in the **Claude Accounts** panel — click its icon in the activity bar (the sunburst mark, left-hand sidebar).

### 1. Save your first account

1. Make sure you're logged in to Claude Code normally — run `claude` in a terminal and complete its login flow if you haven't already.
2. In the panel, click **"Save current account"**.
3. Give it a name (e.g. "Work", "Personal"). It's saved as a profile with a usage card showing session/weekly limits.

The extension never handles your password or does its own login for this path — it just reads whatever Claude Code CLI already has active in the Keychain at the moment you click Save.

### 2. Add a second (or third) account

Repeat the same pattern: log out and back in to a different Claude account via the CLI (`claude` will prompt you through it), then click **"Save current account"** again. Each save creates a new profile as long as the tokens don't match one you've already saved.

### 3. Switch accounts

Click **"Switch to this account"** on any non-active card. What happens:

- If a `claude` process looks like it's currently running in a terminal, you'll get a confirmation prompt first — switching while one is active can race it for the same single-use refresh token and sign it out unexpectedly. Close or pause that terminal session first if you can, or confirm anyway if you know it's idle.
- The extension backs up whatever's currently live (so **Undo** — the ↶ icon in the toolbar — can restore it), then writes the target profile's saved credentials into the live Keychain item.
- Open a **new** terminal afterward — an already-running `claude` session won't pick up the switch retroactively.

### 4. Live usage limits

Each account card shows donut rings for its usage windows (5-hour session, weekly, etc.), colored green/amber/red against the warning threshold (default 80%, configurable — see [Settings](#settings)). Usage refreshes automatically every few minutes, or immediately via the ⟳ icon (per-account, or "refresh all" in the toolbar).

For the **active** account, usage is read live off the Keychain item, so it's always current. For **inactive** saved accounts, the extension refreshes their access token itself when it's close to expiring — this is safe specifically because an inactive account's token isn't being used by any live `claude` process at the same time.

### 5. Logging in without the CLI

Click the login icon in the toolbar to authorize a brand-new account entirely inside VS Code, no `claude` CLI required:

1. It opens your browser to Claude's authorization page.
2. Approve access.
3. The page shows you a code — copy it.
4. Back in VS Code, paste it into the prompt that appears (it may look like `code#state` or just a plain code — paste the whole thing either way).
5. Once authorized, click **"Save current account"** to keep it as a profile.

### 6. Rename / remove / reorder

- **✎** renames a profile.
- **🗑** removes a saved profile (this only forgets it locally — it does not log the account out of Claude or revoke anything server-side).
- Drag any card by its handle (⠿) to reorder the list.

### 7. Undo a switch

The ↶ icon in the toolbar restores whatever was live in the Keychain immediately before your last switch.

### Command Palette

Everything above is also available as commands (`Cmd+Shift+P`):

| Command | What it does |
|---|---|
| `Claude: Save current account as profile` | Same as the toolbar button |
| `Claude: Switch account` | Opens a quick-pick if you don't have the panel open |
| `Claude: Refresh usage limits` | Force-refreshes usage (all accounts, or pass an id) |
| `Claude: Log in from terminal` | Opens an integrated terminal and runs `claude auth login` |
| `Claude: Authorize in browser (without CLI)` | Same as the login toolbar icon |
| `Claude: Remove account profile` | Same as 🗑 |
| `Claude: Rename account profile` | Same as ✎ |
| `Claude: Undo last switch` | Same as ↶ |
| `Claude: Open accounts panel` | Focuses the sidebar panel |

## Settings

| Setting | Default | Notes |
|---|---|---|
| `claudeSwitcher.pollIntervalSeconds` | `240` | How often usage refreshes automatically. Floored at 180s — the endpoint is heavily rate-limited. |
| `claudeSwitcher.warnThresholdPercent` | `80` | Usage % at which a ring/status bar item turns red. |
| `claudeSwitcher.claudeCommand` | `claude` | Override if `claude` isn't on your `PATH`, or you want to point at a specific binary. |
| `claudeSwitcher.credentialsPath` | *(empty)* | Windows/Linux only — overrides the credentials file path. Ignored on macOS, which always uses the Keychain. |

`claudeSwitcher.claudeCommand` and `claudeSwitcher.credentialsPath` are **machine-scoped settings** — they can only be set in your personal VS Code settings, never by a workspace's `.vscode/settings.json`. That's deliberate: those two values control what program gets run and where secrets are read from/written to, so a random repo you open shouldn't be able to quietly redirect either one.

## How it works, briefly

- **Live credential** (whatever Claude Code CLI itself is currently using): read/written via the macOS Keychain (`security` CLI, invoked with explicit argument arrays — never a shell string). This is the one piece that's platform-specific; there's also a flat-file (`~/.claude/.credentials.json`) implementation ready for Windows/Linux, though it hasn't been exercised as heavily.
- **Saved profile secrets**: stored in VS Code's `SecretStorage` API, which is itself Keychain/libsecret/DPAPI-backed depending on platform — so saved accounts are never written to disk in plain text.
- **Usage & token refresh**: plain HTTPS calls to Anthropic's (unofficial, undocumented) OAuth endpoints — the same ones the `claude` CLI itself uses.
- **UI**: a SolidJS webview, styled entirely against VS Code's theme CSS variables so it matches whatever theme you're using automatically.

## Platform support

| Platform | Status |
|---|---|
| macOS | Fully supported — this is what it was built for |
| Windows / Linux | A flat-file credential backend exists (`src/credentials/credentialsFile.ts`) and *should* work, but hasn't been tested end-to-end |

## Not implemented (on purpose, for now)

- **Say Hi / keep-alive warmup for inactive accounts** and **independent per-account editor windows** — both would need Claude Code CLI's Keychain lookup to be scoped by `CLAUDE_CONFIG_DIR`, which isn't confirmed to actually happen on macOS. Adding either without that confirmation risks accounts silently overwriting each other.
- **Marketplace publishing** — this is a personal tool; installing via `.vsix` is the intended flow.

## Credits

- Icons are from [Hugeicons](https://hugeicons.com)' free stroke-rounded set (MIT), embedded directly as SVG rather than pulled in as a dependency.
- OAuth endpoint details (token refresh, usage limits, authorization flow) are reverse-engineered facts about Claude Code CLI's own (undocumented) auth flow, not proprietary to any one project.

## License

MIT — see [LICENSE](LICENSE).
