import type { ReactNode } from "react";

// Animated expand/collapse via the CSS grid-template-rows 0fr/1fr trick —
// no JS height measurement needed (that always lags a frame behind content
// changes), and it animates smoothly even when the content's own height is
// unknown ahead of time (e.g. an async week/day picker that hasn't loaded
// yet). Shared by every "tap to reveal" section (routine cards, power split)
// so they all open/close with the same feel instead of popping in instantly.
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateRows: open ? "1fr" : "0fr",
        transition: "grid-template-rows 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
      }}
    >
      <div className="overflow-hidden min-h-0">{children}</div>
    </div>
  );
}
