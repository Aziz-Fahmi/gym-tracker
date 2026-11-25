import { createPortal } from "react-dom";
import { Flask } from "@phosphor-icons/react";
import { isDevInstance } from "../lib/devInstance";

// A permanently-visible badge is the cheapest way to never mistake the dev
// instance for prod mid-test.
export function DevBadge() {
  if (!isDevInstance()) return null;
  return createPortal(
    <div
      className="fixed top-0 right-0 z-40 flex justify-end pointer-events-none"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 8px)", paddingRight: 8 }}
    >
      <div
        className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide"
        style={{ background: "#e8b84b", color: "#1a1200" }}
      >
        <Flask size={12} weight="fill" />
        DEV
      </div>
    </div>,
    document.body
  );
}
