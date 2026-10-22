import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { GRANULAR, MuscleTag as Tag, Soreness } from "../lib/useMuscleRecovery";
import { getMuscleCoverExercise } from "../lib/muscleCover";
import { EntityImage } from "./EntityImage";
import { useT } from "../i18n/I18nContext";

// Same bottom-sheet shell as EquipmentFilterSheet/MuscleGroupFilterSheet —
// this used to be an inline panel that expanded in place under the
// Recovery card's header, which was the one filter surface in the app still
// not using the shared portaled-sheet convention (see those components'
// comments for why that matters: an entrance-animation transform on an
// ancestor becomes the containing block for an un-portaled `position:
// fixed` panel and can leave it rendering as nothing but a dark backdrop).
export function MuscleRecoveryFilterSheet({
  soreFilter,
  onSetSoreFilter,
  muscleFilter,
  onToggleMuscle,
  onClear,
  onClose,
  labelFor,
  resultCount,
  totalCount,
  exercises,
}: {
  soreFilter: Soreness;
  onSetSoreFilter: (s: Soreness) => void;
  muscleFilter: Tag[];
  onToggleMuscle: (tag: Tag) => void;
  onClear: () => void;
  onClose: () => void;
  labelFor: (tag: Tag) => string;
  resultCount: number;
  totalCount: number;
  exercises: Exercise[];
}) {
  const { t, tRaw } = useT();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const SORENESS_OPTIONS: Array<[Soreness, string]> = [
    ["all", "recovery.all"],
    ["sore", "recovery.sore"],
    ["heal", "recovery.under24h"],
    ["ready", "recovery.ready"],
  ];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto" style={{ background: "var(--color-neutral-700)" }} />
        <div className="flex items-center justify-between">
          <span className="text-base font-semibold">{t("recovery.filters")}</span>
          <button onClick={onClear} className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
            {t("recovery.reset")}
          </button>
        </div>

        <div className="overflow-y-auto flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
              {t("recovery.soreness")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SORENESS_OPTIONS.map(([id, labelKey]) => {
                const on = soreFilter === id;
                return (
                  <button
                    key={id}
                    onClick={() => onSetSoreFilter(id)}
                    className="h-9 px-3.5 rounded-full text-[13px] flex items-center gap-1.5"
                    style={{
                      background: on ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                      border: `1.5px solid ${on ? "var(--neon)" : "transparent"}`,
                      color: on ? "var(--color-accent)" : "var(--color-neutral-300)",
                    }}
                  >
                    {on && <Check size={12} weight="bold" color="var(--neon)" />}
                    {tRaw(labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
              {t("recovery.muscles")}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {GRANULAR.map((tag) => {
                const cover = getMuscleCoverExercise(tag, exercises);
                const on = muscleFilter.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => onToggleMuscle(tag)}
                    className="flex items-center gap-2.5 p-2 rounded-2xl text-left"
                    style={{
                      background: on ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                      border: `1.5px solid ${on ? "var(--neon)" : "transparent"}`,
                    }}
                  >
                    <span className="relative w-11 h-11 rounded-full overflow-hidden shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                      {cover && <EntityImage name={cover.name} imageUrl={cover.imageUrl} thumbPath={cover.thumbPath} demoImageUrl={cover.demoImageUrl} />}
                    </span>
                    <span className="flex-1 min-w-0 text-[14px] font-medium capitalize">{labelFor(tag)}</span>
                    {on && (
                      <span className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
                        <Check size={12} weight="bold" color="#0a0a0a" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex gap-2 mt-1">
          <button onClick={onClear} className="flex-1 h-11 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
            {t("library.clearFilters")}
          </button>
          <button onClick={onClose} className="btn-primary flex-[1.4] h-11 text-sm">
            {t("recovery.showing")} {resultCount}/{totalCount}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
