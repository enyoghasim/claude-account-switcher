import { createSignal, For, onMount, Show } from "solid-js";
import { render } from "solid-js/web";
import { InState, ViewAccount, post } from "./vscodeApi";
import { AccountCard } from "./AccountCard";
import { ClaudeMark, LoginIcon, PlusIcon, RefreshIcon, UndoIcon } from "./Icons";
import "./theme.css";

function App() {
  const [accounts, setAccounts] = createSignal<ViewAccount[]>([]);
  const [warnThreshold, setWarnThreshold] = createSignal(80);
  let dragId: string | null = null;

  onMount(() => {
    window.addEventListener("message", (event: MessageEvent<InState>) => {
      if (event.data?.type === "state") {
        setAccounts(event.data.accounts);
        setWarnThreshold(event.data.warnThreshold);
      }
    });
    post({ type: "ready" });
  });

  function handleDrop(targetId: string) {
    if (!dragId || dragId === targetId) {
      return;
    }
    const current = accounts();
    const fromIndex = current.findIndex((a) => a.id === dragId);
    const toIndex = current.findIndex((a) => a.id === targetId);
    if (fromIndex === -1 || toIndex === -1) {
      return;
    }
    const next = [...current];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setAccounts(next);
    post({ type: "reorder", ids: next.map((a) => a.id) });
    dragId = null;
  }

  return (
    <div class="panel">
      <div class="header">
        <ClaudeMark size={32} />
        <span class="header-title">Claude Accounts</span>
      </div>

      <div class="toolbar">
        <button class="primary big-action" onClick={() => post({ type: "add" })}>
          <PlusIcon size={18} />
          Save current account
        </button>
        <button class="icon-btn toolbar-icon" onClick={() => post({ type: "login" })} title="Authorize a new account in your browser">
          <LoginIcon size={20} />
        </button>
        <button class="icon-btn toolbar-icon" onClick={() => post({ type: "refresh" })} title="Refresh usage for all accounts">
          <RefreshIcon size={20} />
        </button>
        <button class="icon-btn toolbar-icon" onClick={() => post({ type: "undo" })} title="Undo last switch">
          <UndoIcon size={20} />
        </button>
      </div>

      <Show
        when={accounts().length > 0}
        fallback={
          <div class="empty-state">
            <p>No saved accounts yet.</p>
            <p>
              Log in to Claude Code, then click <b>Save current account</b> above.
            </p>
          </div>
        }
      >
        <div class="list">
          <For each={accounts()}>
            {(account) => (
              <AccountCard
                account={account}
                warnThreshold={warnThreshold()}
                onSwitch={() => post({ type: "switch", id: account.id })}
                onRefresh={() => post({ type: "refresh", id: account.id })}
                onRemove={() => post({ type: "remove", id: account.id })}
                onRename={() => post({ type: "rename", id: account.id })}
                onDragStart={(e) => {
                  dragId = account.id;
                  e.dataTransfer?.setData("text/plain", account.id);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDrop(account.id);
                }}
              />
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

const root = document.getElementById("root");
if (root) {
  render(() => <App />, root);
}
