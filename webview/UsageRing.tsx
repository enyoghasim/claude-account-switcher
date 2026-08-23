import { Component } from "solid-js";

/** Small CSS-only donut progress ring, colored green/amber/red against the warn threshold. */
export const UsageRing: Component<{ percent: number; label: string; warnThreshold: number }> = (props) => {
  const color = () => {
    if (props.percent >= props.warnThreshold) return "var(--ring-danger)";
    if (props.percent >= props.warnThreshold * 0.7) return "var(--ring-warn)";
    return "var(--ring-ok)";
  };

  return (
    <div class="usage-ring-wrap">
      <div
        class="usage-ring"
        style={{
          "--pct": `${Math.max(0, Math.min(100, props.percent))}`,
          "--ring-color": color(),
        }}
      >
        <span class="usage-ring-value">{Math.round(props.percent)}%</span>
      </div>
      <span class="usage-ring-label">{props.label}</span>
    </div>
  );
};
