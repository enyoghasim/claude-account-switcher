import { spawnSync } from "child_process";
import * as path from "path";
import { getConfiguredClaudeCommand } from "./cli";

/**
 * Best-effort check for whether a `claude` CLI process is currently running in a
 * terminal. Switching accounts while one is live risks a race: the live process may
 * refresh and rewrite the credential we just switched away from (or into), spending
 * a single-use rotating refresh token out from under us. Used only to warn before a
 * switch, not to block it — the user may know better (e.g. a stalled/hung session).
 */
export function isClaudeRunning(): boolean {
  try {
    const name = path.basename(getConfiguredClaudeCommand()).replace(/\.(exe|cmd|bat)$/i, "");
    const cmd = process.platform === "win32" ? "tasklist" : "pgrep";
    const args = process.platform === "win32" ? ["/FI", `IMAGENAME eq ${name}.exe`] : ["-x", name];
    const result = spawnSync(cmd, args, { encoding: "utf8" });
    if (process.platform === "win32") {
      return result.stdout.toLowerCase().includes(`${name}.exe`.toLowerCase());
    }
    return result.status === 0 && result.stdout.trim().length > 0;
  } catch {
    return false;
  }
}
