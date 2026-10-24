import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "@phosphor-icons/react";

// A small "i" button next to a chart's title — tap it for a short plain-
// English explanation of what the chart is actually plotting. Shared by
// every chart in the app (WeightChart, WorkoutFrequencyChart, MuscleRecovery,
// ExerciseDetail's 1RM trend) so the tap target and popup styling stay
// identical everywhere instead of each chart rolling its own.
export function ChartInfoButton({
  title,
  description,
  extra,
}: {
  title: string;
  description: string;
  // Rendered below the description — a per-chart setting (e.g. WeightChart's
  // weekly-average toggle) that belongs next to the explanation of what it
  // does, rather than as its own separate button cluttering the chart itself.
  extra?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  // Locks the page behind the popup from scrolling while it's open — same
  // pattern as the app's other full-screen overlays (NumberWheelPicker,
  // WeightPicker, ...). Without it, a popup taller than the viewport (e.g.
  // Top Movers' worked example) let the background page scroll instead of
  // the popup just fitting on screen.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={`About ${title}`}
        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0"
        style={{ color: "var(--color-neutral-500)" }}
      >
        <Info size={15} weight="bold" />
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-6 animate-gt-fade"
            style={{ background: "rgba(0,0,0,.6)" }}
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-2xl p-4 flex flex-col gap-2 animate-gt-modal"
              style={{ background: "var(--color-surface)", border: "1px solid var(--color-neutral-800)" }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{title}</span>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                  style={{ color: "var(--color-neutral-400)" }}
                >
                  <X size={14} weight="bold" />
                </button>
              </div>
              <p className="text-[13px] leading-snug" style={{ color: "var(--color-neutral-300)" }}>
                {description}
              </p>
              {extra}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
