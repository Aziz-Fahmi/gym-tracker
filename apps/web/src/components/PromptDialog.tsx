import { useCallback, useState } from "react";

interface PromptState {
  message: string;
  defaultValue: string;
  resolve: (value: string | null) => void;
}

export function usePrompt() {
  const [state, setState] = useState<PromptState | null>(null);
  const [value, setValue] = useState("");

  const prompt = useCallback((message: string, defaultValue = "") => {
    return new Promise<string | null>((resolve) => {
      setValue(defaultValue);
      setState({ message, defaultValue, resolve });
    });
  }, []);

  function respond(result: string | null) {
    state?.resolve(result);
    setState(null);
  }

  const dialog = state ? (
    <div className="fixed inset-0 z-50 flex items-center p-5 animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={() => respond(null)}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded-[24px] p-5 flex flex-col gap-[18px] animate-gt-modal"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <p className="text-[15px] leading-relaxed text-balance m-0">{state.message}</p>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") respond(value.trim() || null);
            if (e.key === "Escape") respond(null);
          }}
          className="w-full h-12 px-4 rounded-2xl text-sm outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        <div className="flex gap-2 justify-end">
          <button
            onClick={() => respond(null)}
            className="h-11 px-5 rounded-full text-sm"
            style={{ border: "1px solid var(--color-divider)", color: "var(--color-text)" }}
          >
            Cancel
          </button>
          <button onClick={() => respond(value.trim() || null)} className="btn-primary h-11 px-5 text-sm">
            Save
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { prompt, dialog };
}
