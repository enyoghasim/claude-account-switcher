export interface ViewAccount {
  id: string;
  label: string;
  subscriptionType?: string;
  isActive: boolean;
  windows: { kind: string; label: string; percent: number; severity: string; resetsAt: string | null }[];
  error?: string;
  fetchedAt?: number;
  needsReauthorization: boolean;
}

export type OutMessage =
  | { type: "ready" }
  | { type: "switch"; id: string }
  | { type: "refresh"; id?: string }
  | { type: "add" }
  | { type: "login" }
  | { type: "remove"; id: string }
  | { type: "rename"; id: string }
  | { type: "undo" }
  | { type: "reorder"; ids: string[] };

export interface InState {
  type: "state";
  accounts: ViewAccount[];
  warnThreshold: number;
}

interface VsCodeApi {
  postMessage(message: OutMessage): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const api = acquireVsCodeApi();

export function post(message: OutMessage): void {
  api.postMessage(message);
}
