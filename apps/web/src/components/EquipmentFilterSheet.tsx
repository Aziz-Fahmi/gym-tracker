import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { EQUIPMENT_OPTIONS } from "../lib/exerciseOptions";
import { getEquipmentCoverExercise } from "../lib/muscleCover";
import { EntityImage } from "./EntityImage";
import { useT } from "../i18n/I18nContext";

// Same bottom-sheet shell/footer and tile design as MuscleGroupFilterSheet —
// a representative exercise photo per equipment type (since there's no
// dedicated equipment artwork), rendered grayscale so these read as a
// distinct "category" tile rather than a second set of full-color photos.
//
// Portaled to <body> — see MuscleGroupFilterSheet's comment: every caller
// renders this nested inside a page whose root carries an entrance-animation
// transform, which otherwise becomes the containing block for this sheet's
// `position: fixed` and can leave it positioned/sized against that ancestor
// instead of the viewport (showing only the dark backdrop, no panel).
export function EquipmentFilterSheet({
  exercises,
  selected,
  available,
  onToggle,
  onClear,
  onClose,
  resultCount,
}: {
  exercises: Exercise[];
  selected: string[];
  available: Set<string>;
  onToggle: (equipment: string) => void;
  onClear: () => void;
  onClose: () => void;
  resultCount: number;
}) {
  const { t, tRaw } = useT();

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
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center">{t("library.equipment")}</div>

        <div className="grid grid-cols-2 gap-2 overflow-y-auto">
          {EQUIPMENT_OPTIONS.map((eq) => {
            const cover = getEquipmentCoverExercise(eq, exercises);
            const isSelected = selected.includes(eq);
            const isAvailable = available.has(eq);
            return (
              <button
                key={eq}
                onClick={() => onToggle(eq)}
                disabled={!isAvailable && !isSelected}
                className="flex items-center gap-2.5 p-2 rounded-2xl text-left"
                style={{
                  background: isSelected ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  border: `1.5px solid ${isSelected ? "var(--neon)" : "transparent"}`,
                  opacity: !isAvailable && !isSelected ? 0.4 : 1,
                }}
              >
                <span className="relative w-11 h-11 rounded-full overflow-hidden shrink-0" style={{ background: "var(--color-neutral-800)", filter: "grayscale(1)" }}>
                  {cover && <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />}
                </span>
                <span className="flex-1 min-w-0 text-[14px] font-medium capitalize">{tRaw(`equipment.${eq}`)}</span>
                {isSelected && (
                  <span className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
                    <Check size={12} weight="bold" color="#0a0a0a" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex gap-2 mt-1">
          <button onClick={onClear} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
            {t("library.clearFilters")}
          </button>
          <button onClick={onClose} className="btn-primary flex-[1.4] h-11 text-sm">
            {t("library.showResults").replace("{n}", String(resultCount))}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
