import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

interface ConfirmState {
  message: string;
  confirmLabel: string;
  resolve: (value: boolean) => void;
}

export function useConfirm() {
  const [state, setState] = useState<ConfirmState | null>(null);

  const confirm = useCallback((message: string, confirmLabel = "Delete") => {
    return new Promise<boolean>((resolve) => {
      setState({ message, confirmLabel, resolve });
    });
  }, []);

  function respond(result: boolean) {
    state?.resolve(result);
    setState(null);
  }

  // Portaled to <body> — callers render `dialog` from deep inside rows/cards
  // that use `active:scale-*` tap animations, and a `transform` on any
  // ancestor (even a transient `:active` one) turns it into the containing
  // block for `position: fixed` descendants, which would otherwise squeeze
  // this dialog into that small ancestor's box instead of the viewport.
  const dialog = state
    ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center p-5 animate-gt-fade"
          style={{ background: "rgba(0,0,0,.6)" }}
          onClick={() => respond(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-[24px] p-5 flex flex-col gap-[18px] animate-gt-modal"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
          >
            <p className="text-[15px] leading-relaxed text-balance m-0">{state.message}</p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => respond(false)}
                className="h-11 px-5 rounded-full text-sm"
                style={{ border: "1px solid var(--color-divider)", color: "var(--color-text)" }}
              >
                Cancel
              </button>
              <button
                onClick={() => respond(true)}
                className="h-11 px-5 rounded-full text-sm font-semibold"
                style={{
                  background: state.confirmLabel === "Delete" ? "var(--danger)" : "var(--color-accent)",
                  color: state.confirmLabel === "Delete" ? "#f4f4f0" : "#0a0a0a",
                }}
              >
                {state.confirmLabel}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return { confirm, dialog };
}
