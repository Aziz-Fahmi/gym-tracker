import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, Warning } from "@phosphor-icons/react";

// A quick, self-dismissing confirmation pill — for actions whose result
// isn't otherwise visible on screen (e.g. "Added to routine" from a 3-dot
// menu action that doesn't navigate anywhere), so the user gets *some*
// feedback that the tap actually did something. `tone: "warning"` reuses
// the same rise-and-fade pill for a quick "that input looked wrong" nudge
// (e.g. a training max field rejecting an unrealistic number).
export function Toast({ message, onDone, tone = "success" }: { message: string; onDone: () => void; tone?: "success" | "warning" }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 2200);
    return () => clearTimeout(timer);
  }, [onDone]);

  return createPortal(
    <div className="fixed bottom-[96px] inset-x-4 z-50 flex justify-center pointer-events-none">
      <div
        className="flex items-center gap-2 px-4 py-2.5 rounded-full max-w-full animate-gt-rise"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <span
          className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
          style={{ background: tone === "warning" ? "#e8b84b" : "var(--neon)", color: "#0a0a0a" }}
        >
          {tone === "warning" ? <Warning size={12} weight="bold" /> : <Check size={12} weight="bold" />}
        </span>
        <span className="text-sm font-medium truncate">{message}</span>
      </div>
    </div>,
    document.body
  );
}
