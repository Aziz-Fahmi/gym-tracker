import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowCounterClockwise, X } from "@phosphor-icons/react";

// Bottom sheet opened from a roulette's top-right edit button — lets the
// user set how far that roulette scrolls (its max), saved per-device so it
// doesn't need re-adjusting every time. Shared across NumberWheelPicker,
// RestDurationPicker and ActivityDurationPicker rather than each hand-rolling
// its own, since the UI/behavior is identical for all three.
export function RouletteThresholdSheet({
  title,
  unitLabel,
  currentMax,
  defaultMax,
  floor,
  onSave,
  onClose,
}: {
  title: string;
  unitLabel?: string;
  currentMax: number;
  defaultMax: number;
  // The new max must be strictly greater than this (usually the picker's min).
  floor: number;
  onSave: (value: number) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(String(currentMax));
  const numeric = Number(value);
  const valid = value.trim() !== "" && Number.isFinite(numeric) && numeric > floor;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto rounded-t-[28px] p-5 flex flex-col gap-3.5 animate-gt-modal"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)" }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-lg font-semibold">Edit max — {title}</span>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}
          >
            <X size={16} weight="bold" />
          </button>
        </div>
        <p className="text-sm leading-snug" style={{ color: "var(--color-neutral-400)" }}>
          Set how far this roulette scrolls. Saved on this device for next time.
        </p>
        <div className="flex items-center gap-2.5">
          {/* `type="text"` + `inputMode`/`pattern` (not `type="number"`) —
              the native number spinner Chrome/WebView render for
              type="number" sits partly outside the input's own box model,
              which was pushing past the sheet's right edge on narrow
              screens. This keeps the numeric keyboard without that. */}
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9]/g, ""))}
            className="flex-1 min-w-0 h-14 px-4 rounded-2xl text-center text-2xl font-semibold outline-none"
            style={{ background: "var(--color-neutral-900)", border: `1.5px solid ${valid ? "var(--color-accent)" : "var(--color-neutral-800)"}`, color: "var(--color-text)" }}
          />
          {unitLabel && (
            <span className="text-sm font-semibold shrink-0" style={{ color: "var(--color-neutral-400)" }}>
              {unitLabel}
            </span>
          )}
        </div>
        {!valid && (
          <span className="text-xs -mt-1.5" style={{ color: "var(--danger)" }}>
            Enter a number greater than {floor}.
          </span>
        )}
        <button
          onClick={() => setValue(String(defaultMax))}
          className="self-start inline-flex items-center gap-1.5 text-xs font-semibold"
          style={{ color: "var(--color-accent)" }}
        >
          <ArrowCounterClockwise size={13} weight="bold" />
          Reset to default ({defaultMax}
          {unitLabel})
        </button>
        <button
          disabled={!valid}
          onClick={() => valid && onSave(numeric)}
          className="btn-primary h-12 text-sm disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </div>,
    document.body
  );
}
