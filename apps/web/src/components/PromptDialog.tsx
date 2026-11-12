import { useCallback, useEffect, useState } from "react";
import type { Icon } from "@phosphor-icons/react";
import { isAtCharLimit, NAME_MAX_LENGTH } from "../lib/inputLimits";
import { InlineFieldWarning } from "./Toast";

interface PromptState {
  message: string;
  defaultValue: string;
  resolve: (value: string | null) => void;
}

export function usePrompt() {
  const [state, setState] = useState<PromptState | null>(null);
  const [value, setValue] = useState("");
  const [warning, setWarning] = useState(false);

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

  // Keep the page behind this modal from scrolling while it's open — same
  // treatment as every other full-screen overlay in the app.
  useEffect(() => {
    if (!state) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [state]);

  const dialog = state ? (
    <div className="fixed inset-0 z-50 flex items-center p-5 animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={() => respond(null)}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded-[24px] p-5 flex flex-col gap-[18px] animate-gt-modal"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <p className="text-[15px] leading-relaxed text-balance m-0">{state.message}</p>
        <div className="relative">
          <input
            autoFocus
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") respond(value.trim() || null);
              if (e.key === "Escape") respond(null);
              if (isAtCharLimit(value.length, NAME_MAX_LENGTH, e)) setWarning(true);
            }}
            maxLength={NAME_MAX_LENGTH}
            className="w-full h-12 px-4 rounded-2xl text-sm"
            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)", outline: "none" }}
          />
          {warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={() => setWarning(false)} />}
        </div>
        <div className="flex flex-col items-center gap-2 pt-1">
          <button onClick={() => respond(value.trim() || null)} className="btn-primary h-11 w-full max-w-[220px] text-sm">
            Save
          </button>
          <button onClick={() => respond(null)} className="h-10 px-5 text-sm" style={{ color: "var(--color-neutral-400)" }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { prompt, dialog };
}

interface PromptPairField {
  label: string;
  icon: Icon;
  defaultValue: string;
}

interface PromptPairState {
  title: string;
  fields: [PromptPairField, PromptPairField];
  resolve: (value: [string, string] | null) => void;
}

// Two-field variant of usePrompt, for the "name the split AND name the
// workout" flows — each field gets its own icon (per the app's
// icon-first design direction) instead of a plain stacked pair of
// identical-looking text inputs.
export function usePromptPair() {
  const [state, setState] = useState<PromptPairState | null>(null);
  const [values, setValues] = useState<[string, string]>(["", ""]);
  const [warningField, setWarningField] = useState<0 | 1 | null>(null);

  const promptPair = useCallback((title: string, fields: [PromptPairField, PromptPairField]) => {
    return new Promise<[string, string] | null>((resolve) => {
      setValues([fields[0].defaultValue, fields[1].defaultValue]);
      setState({ title, fields, resolve });
    });
  }, []);

  function respond(result: [string, string] | null) {
    state?.resolve(result);
    setState(null);
  }

  // Keep the page behind this modal from scrolling while it's open — same
  // treatment as every other full-screen overlay in the app.
  useEffect(() => {
    if (!state) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [state]);

  const dialog = state ? (
    <div className="fixed inset-0 z-50 flex items-center p-5 animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={() => respond(null)}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full rounded-[24px] p-5 flex flex-col gap-3 animate-gt-modal"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <p className="text-[15px] font-semibold text-balance m-0">{state.title}</p>
        {state.fields.map((f, i) => {
          const FieldIcon = f.icon;
          return (
            <div key={i} className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide px-1" style={{ color: "var(--color-neutral-500)" }}>
                {f.label}
              </span>
              <div
                className="relative flex items-center gap-2.5 h-12 px-4 rounded-full"
                style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}
              >
                <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}>
                  <FieldIcon size={15} weight="bold" color="var(--color-accent)" />
                </span>
                <input
                  autoFocus={i === 0}
                  autoComplete="off"
                  value={values[i]}
                  onChange={(e) => setValues((v) => (i === 0 ? [e.target.value, v[1]] : [v[0], e.target.value]))}
                  placeholder={f.label}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") respond([values[0].trim(), values[1].trim()]);
                    if (e.key === "Escape") respond(null);
                    if (isAtCharLimit(values[i].length, NAME_MAX_LENGTH, e)) setWarningField(i === 0 ? 0 : 1);
                  }}
                  maxLength={NAME_MAX_LENGTH}
                  className="flex-1 h-full bg-transparent text-sm"
                  style={{ color: "var(--color-text)", outline: "none" }}
                />
                {warningField === i && (
                  <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={() => setWarningField(null)} />
                )}
              </div>
            </div>
          );
        })}
        <div className="flex flex-col items-center gap-2 pt-1">
          <button onClick={() => respond([values[0].trim(), values[1].trim()])} className="btn-primary h-11 w-full max-w-[220px] text-sm">
            Save
          </button>
          <button onClick={() => respond(null)} className="h-10 px-5 text-sm" style={{ color: "var(--color-neutral-400)" }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { promptPair, dialog };
}
