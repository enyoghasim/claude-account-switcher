import * as vscode from "vscode";

/** Command used to invoke the Claude Code CLI. Machine-scoped (see package.json) so a
 * workspace's settings.json can never redirect what actually gets executed. */
export function getConfiguredClaudeCommand(): string {
  return vscode.workspace.getConfiguration("claudeSwitcher").get<string>("claudeCommand", "claude").trim() || "claude";
}

export function quoteForTerminal(command: string): string {
  if (process.platform === "win32") {
    return command.includes(" ") ? `"${command.replace(/"/g, '\\"')}"` : command;
  }
  return command.includes(" ") ? `'${command.replace(/'/g, "'\\''")}'` : command;
}
