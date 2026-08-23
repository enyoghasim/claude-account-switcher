import { Component, For, Show } from "solid-js";
import { ViewAccount } from "./vscodeApi";
import { UsageRing } from "./UsageRing";
import { DragHandleIcon, EditIcon, RefreshIcon, SwitchIcon, TrashIcon } from "./Icons";

export const AccountCard: Component<{
  account: ViewAccount;
  warnThreshold: number;
  onSwitch: () => void;
  onRefresh: () => void;
  onRemove: () => void;
  onRename: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}> = (props) => {
  return (
    <div
      class="card"
      classList={{ active: props.account.isActive }}
      draggable
      onDragStart={props.onDragStart}
      onDragOver={props.onDragOver}
      onDrop={props.onDrop}
    >
      <div class="card-head">
        <span class="drag-handle" title="Drag to reorder">
          <DragHandleIcon size={18} />
        </span>
        <span class="card-title">{props.account.label}</span>
        <Show when={props.account.isActive}>
          <span class="badge badge-active">active</span>
        </Show>
        <Show when={props.account.subscriptionType}>
          <span class="badge">{props.account.subscriptionType}</span>
        </Show>
        <div class="spacer" />
        <button class="icon-btn" title="Refresh usage" onClick={props.onRefresh}>
          <RefreshIcon size={20} />
        </button>
        <button class="icon-btn" title="Rename" onClick={props.onRename}>
          <EditIcon size={20} />
        </button>
        <button class="icon-btn danger" title="Remove profile" onClick={props.onRemove}>
          <TrashIcon size={20} />
        </button>
      </div>

      <Show
        when={props.account.windows.length > 0}
        fallback={<div class="empty-usage">No usage data yet — click the refresh icon above</div>}
      >
        <div class="rings">
          <For each={props.account.windows}>
            {(w) => <UsageRing percent={w.percent} label={w.label} warnThreshold={props.warnThreshold} />}
          </For>
        </div>
      </Show>

      <Show when={props.account.error}>
        <div class="error-banner" classList={{ auth: props.account.needsReauthorization }}>
          {props.account.needsReauthorization
            ? "Needs reauthorization — log in to this account again, then Save current account."
            : props.account.error}
        </div>
      </Show>

      <div class="card-actions">
        <Show
          when={!props.account.isActive}
          fallback={<span class="active-note">Currently active in Claude Code</span>}
        >
          <button class="primary big-action" onClick={props.onSwitch}>
            <SwitchIcon size={18} />
            Switch to this account
          </button>
        </Show>
      </div>
    </div>
  );
};
