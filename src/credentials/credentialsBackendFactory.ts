import * as vscode from "vscode";
import { CredentialsBackend } from "./credentialsBackend";
import { FileCredentialsBackend } from "./credentialsFile";
import { MacKeychainCredentialsBackend } from "./credentialsMac";

export function createCredentialsBackend(context: vscode.ExtensionContext): CredentialsBackend {
  return process.platform === "darwin"
    ? new MacKeychainCredentialsBackend(context)
    : new FileCredentialsBackend();
}
