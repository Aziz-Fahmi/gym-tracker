import { createPortal } from "react-dom";
import { Flask } from "@phosphor-icons/react";

// Dev and prod share the exact same bundle — the only thing that actually
// differs at runtime is which port served it (see launcher/dev-instance.js:
// prod is 5173, dev is 5174). A permanently-visible badge here is the
// cheapest way to never mistake one for the other mid-test.
const DEV_WEB_PORT = "5174";

export function DevBadge() {
  if (typeof window === "undefined" || window.location.port !== DEV_WEB_PORT) return null;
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
