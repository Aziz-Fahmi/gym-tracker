import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";

export type SetType = "normal" | "warmup" | "dropset" | "amrap";

const OPTIONS: { type: SetType; label: string; badge: string; color: string }[] = [
  { type: "warmup", label: "Warm Up Set", badge: "W", color: "var(--color-accent)" },
  { type: "normal", label: "Normal Set", badge: "1", color: "var(--color-text)" },
  { type: "dropset", label: "Drop Set", badge: "D", color: "var(--danger)" },
  { type: "amrap", label: "AMRAP Set", badge: "A", color: "var(--color-accent)" },
];

// Bottom-sheet set-type picker — tapping a set's number badge opens this
// instead of silently cycling through types on repeated taps, so the full
// list of options (plus Remove Set) is visible at a glance. Same portal/
// backdrop/rounded-top-sheet convention as every other bottom sheet in the
// app (MuscleGroupFilterSheet, EquipmentFilterSheet, ...).
export function SetTypeSheet({
  onSelect,
  onRemove,
  onClose,
}: {
  onSelect: (type: SetType) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-1 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto mt-3 mb-1" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center px-4 pb-2">Select Set Type</div>
        <div className="flex flex-col px-2">
          {OPTIONS.map((opt) => (
            <button
              key={opt.type}
              onClick={() => onSelect(opt.type)}
              className="flex items-center gap-3.5 px-3 h-14 rounded-2xl text-left"
            >
              <span className="w-6 text-center text-[17px] font-bold" style={{ color: opt.color }}>
                {opt.badge}
              </span>
              <span className="flex-1 text-[15px] font-medium">{opt.label}</span>
            </button>
          ))}
          <button onClick={onRemove} className="flex items-center gap-3.5 px-3 h-14 rounded-2xl text-left" style={{ color: "var(--danger)" }}>
            <span className="w-6 flex items-center justify-center">
              <X size={16} weight="bold" />
            </span>
            <span className="flex-1 text-[15px] font-medium">Remove Set</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
