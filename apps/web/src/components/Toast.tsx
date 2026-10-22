import { useEffect } from "react";
import { Check } from "@phosphor-icons/react";

// A quick, self-dismissing confirmation pill — for actions whose result
// isn't otherwise visible on screen (e.g. "Added to routine" from a 3-dot
// menu action that doesn't navigate anywhere), so the user gets *some*
// feedback that the tap actually did something.
export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 2200);
    return () => clearTimeout(timer);
  }, [onDone]);

  return (
    <div className="fixed bottom-[96px] inset-x-4 z-50 flex justify-center pointer-events-none">
      <div
        className="flex items-center gap-2 px-4 py-2.5 rounded-full max-w-full animate-gt-rise"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
          <Check size={12} weight="bold" />
        </span>
        <span className="text-sm font-medium truncate">{message}</span>
      </div>
    </div>
  );
}
