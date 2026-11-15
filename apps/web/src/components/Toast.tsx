import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, Warning } from "@phosphor-icons/react";

// A quick, self-dismissing confirmation pill — for actions whose result
// isn't otherwise visible on screen (e.g. "Added to routine" from a 3-dot
// menu action that doesn't navigate anywhere), so the user gets *some*
// feedback that the tap actually did something. `tone: "warning"` reuses
// the same rise-and-fade pill for a quick "that input looked wrong" nudge
// (e.g. a training max field rejecting an unrealistic number).
export function Toast({
  message,
  onDone,
  tone = "success",
  action,
}: {
  message: string;
  onDone: () => void;
  tone?: "success" | "warning";
  // An admin-undo affordance (delete/deactivate/grant-change) needs more
  // than the default 2.2s to actually read the pill and tap it — bumped to
  // 4.5s only when an action is present, every other call site is unchanged.
  action?: { label: string; onClick: () => void };
}) {
  useEffect(() => {
    const timer = setTimeout(onDone, action ? 4500 : 2200);
    return () => clearTimeout(timer);
  }, [onDone, action]);

  return createPortal(
    <div className="fixed bottom-[96px] inset-x-4 z-50 flex justify-center pointer-events-none">
      <div
        className="flex items-center gap-2 px-4 py-2.5 rounded-full max-w-full animate-gt-rise pointer-events-auto"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <span
          className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
          style={{ background: tone === "warning" ? "#e8b84b" : "var(--neon)", color: "#0a0a0a" }}
        >
          {tone === "warning" ? <Warning size={12} weight="bold" /> : <Check size={12} weight="bold" />}
        </span>
        <span className="text-sm font-medium truncate">{message}</span>
        {action && (
          <button
            onClick={() => {
              action.onClick();
              onDone();
            }}
            className="shrink-0 text-sm font-bold underline underline-offset-2"
            style={{ color: "var(--neon)" }}
          >
            {action.label}
          </button>
        )}
      </div>
    </div>,
    document.body
  );
}

// A small warning pill meant to sit anchored (via a `relative` wrapper)
// right above the specific field it's complaining about — e.g. a distance
// input rejecting a letter, or a notes box that just hit its character cap —
// instead of Toast's own fixed-to-viewport-bottom placement, which reads as
// disconnected from whichever field actually caused it.
//
// Self-dismisses off an internal timer that only ever runs once per mount,
// not off `onDone`'s identity — a field that keeps re-rendering while the
// warning is showing (e.g. from its own live validation state) would
// otherwise keep resetting a dismiss timer that depended on `onDone`,
// as `Toast` used to, and the warning would never actually go away.
export function InlineFieldWarning({ message, onDone }: { message: string; onDone: () => void }) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    const timer = setTimeout(() => onDoneRef.current(), 1800);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      className="absolute -top-9 right-0 z-10 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap animate-gt-rise"
      style={{ background: "#e8b84b", color: "#0a0a0a" }}
    >
      {message}
    </div>
  );
}
