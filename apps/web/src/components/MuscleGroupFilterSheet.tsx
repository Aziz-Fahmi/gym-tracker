import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { MUSCLE_GROUPS } from "../lib/exerciseOptions";
import { getMuscleCoverExercise } from "../lib/muscleCover";
import { EntityImage } from "./EntityImage";
import { useT } from "../i18n/I18nContext";

// "Stretches" is a library/filter grouping only — deliberately NOT part of
// the shared MUSCLE_GROUPS export, since that list also drives muscle
// recovery tracking and program generation, where treating stretches as a
// trainable muscle would be wrong. Appended here, after everything else, so
// it reads as its own section rather than alphabetically mixed in.
const FILTER_MUSCLE_GROUPS = [...MUSCLE_GROUPS, "stretches"];

// Bottom-sheet muscle-group filter — a 2-column grid of tiles, each showing
// a representative exercise's photo (same picks as the library's own muscle
// overview) instead of a plain text chip, mirroring a reference design the
// user provided. Selection is live (toggling updates `exercises`' caller-side
// filtered count immediately), "Show N results" just closes the sheet.
//
// Portaled to <body> — every caller renders this nested somewhere inside a
// page whose root carries an entrance animation (`animate-gt-page`/
// `animate-gt-rise`, etc., e.g. Home/ExerciseLibraryPage/WorkoutBuilderPage).
// A CSS `transform` from that animation makes the animating ancestor the
// containing block for any `position: fixed` descendant for as long as it's
// running, and in some layouts stays the effective containing block after —
// which left this sheet positioned/sized against that ancestor's box instead
// of the viewport, rendering as just the dark backdrop with no visible panel.
// Same fix as every other full-screen overlay in this app (Nav, WeightPicker,
// MediaViewer, RestDurationPicker, ...).
export function MuscleGroupFilterSheet({
  exercises,
  selected,
  onToggle,
  onClear,
  onClose,
  resultCount,
}: {
  exercises: Exercise[];
  selected: string[];
  onToggle: (muscle: string) => void;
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
        <div className="text-base font-semibold text-center">{t("library.muscleGroup")}</div>

        <div className="grid grid-cols-2 gap-2 overflow-y-auto">
          {FILTER_MUSCLE_GROUPS.map((muscle) => {
            const cover = getMuscleCoverExercise(muscle, exercises);
            const isSelected = selected.includes(muscle);
            return (
              <button
                key={muscle}
                onClick={() => onToggle(muscle)}
                className="flex items-center gap-2.5 p-2 rounded-2xl text-left"
                style={{
                  background: isSelected ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  border: `1.5px solid ${isSelected ? "var(--neon)" : "transparent"}`,
                }}
              >
                <span className="relative w-11 h-11 rounded-full overflow-hidden shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                  {cover && <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />}
                </span>
                <span className="flex-1 min-w-0 text-[14px] font-medium capitalize">{tRaw(`muscles.${muscle}`)}</span>
                {isSelected && (
                  <span className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
                    <Check size={12} weight="bold" color="#0a0a0a" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2.5 mt-1">
          <button onClick={onClose} className="btn-primary w-full h-12 text-sm">
            {t("library.showResults").replace("{n}", String(resultCount))}
          </button>
          <button onClick={onClear} className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
            {t("library.clearFilters")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
