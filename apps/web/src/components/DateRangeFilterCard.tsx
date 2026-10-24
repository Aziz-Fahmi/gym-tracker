import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarBlank, CaretDown, X } from "@phosphor-icons/react";
import { dayKey, formatRangeLabel, RangeCalendar } from "./RangeCalendar";
import { useT } from "../i18n/I18nContext";

// Shared "Date range" filter control — a real card (icon + sublabel +
// current value + chevron) rather than a thin bordered pill, with a
// same-size icon Clear button next to it and the drill-down calendar
// (RangeCalendar) underneath when expanded. Originally built for the
// Progress page, then applied everywhere else a date-range filter shows up
// (Home, Profile, Gallery) so every date filter in the app looks and behaves
// the same way.
export function DateRangeFilterCard({
  workoutDates,
  start,
  end,
  expanded,
  onToggleExpanded,
  onChange,
  placeholder,
  presets,
}: {
  workoutDates: Set<number>;
  start: number | null;
  end: number | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onChange: (start: number | null, end: number | null) => void;
  // Shown when no range is picked — e.g. "Any date" or "Last 90 days".
  placeholder: string;
  // Optional one-tap shortcuts (e.g. "This month", "3 months") rendered as a
  // pill row under the main button — opt-in per page, since not every date
  // filter on the app needs them cluttering the control.
  presets?: { label: string; start: number; end: number }[];
}) {
  const { t, tRaw } = useT();
  const monthShort = (m: number) => tRaw(`calendar.monthsShort_${m + 1}`);
  const hasRange = start != null;

  // The calendar used to call `onChange` (and so re-filter the whole page)
  // on every single tap — picking a range meant watching results flicker
  // through a narrow "just the start day" filter before the end date landed.
  // Taps now only update this local draft; the committed `start`/`end` props
  // only change when Apply is pressed. Reset whenever the card opens so a
  // stale draft from the last time it was expanded doesn't linger.
  const [draftStart, setDraftStart] = useState(start);
  const [draftEnd, setDraftEnd] = useState(end);
  useEffect(() => {
    if (expanded) {
      setDraftStart(start);
      setDraftEnd(end);
    }
  }, [expanded, start, end]);
  const draftChanged = draftStart !== start || draftEnd !== end;

  // Scrolls this card to the middle of the screen once it expands, same as
  // every other expandable section in the app — self-contained here (rather
  // than each of the three pages that render this card wiring it up
  // separately) since expand/collapse already fully round-trips through the
  // `expanded` prop.
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const id = setTimeout(() => containerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    return () => clearTimeout(id);
  }, [expanded]);

  return (
    <div className="flex flex-col gap-2" ref={containerRef}>
      <div className="flex items-center gap-2">
        <div
          className="flex-1 rounded-2xl overflow-hidden flex flex-col"
          style={{
            border: `1.5px solid ${hasRange ? "var(--color-accent)" : "var(--color-neutral-800)"}`,
            background: hasRange ? "color-mix(in oklab, var(--color-accent) 10%, var(--color-surface))" : "var(--color-surface)",
          }}
        >
          <button onClick={onToggleExpanded} className="h-14 px-4 text-left flex items-center gap-3">
            <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" }}>
              <CalendarBlank size={17} weight="bold" color="var(--color-accent)" />
            </span>
            <span className="flex-1 min-w-0 flex flex-col">
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                {t("common.dateRange")}
              </span>
              <span className="text-[15px] font-semibold truncate" style={{ color: hasRange ? "var(--color-accent)" : "var(--color-text)" }}>
                {hasRange ? formatRangeLabel(start, end, monthShort) : placeholder}
              </span>
            </span>
            <CaretDown size={14} weight="bold" style={{ transform: expanded ? "rotate(180deg)" : undefined, transition: "transform .2s" }} />
          </button>
          {/* Preset pills live inside the same bordered card as the main
              button, shown only once it's open (next to the calendar drill-
              down they're a shortcut for), not while collapsed. */}
          {expanded && presets && presets.length > 0 && (
            <div className="flex items-center justify-center gap-1.5 px-3 pb-3 pt-2.5 mt-1" style={{ borderTop: "1px solid color-mix(in oklab, currentColor 12%, transparent)" }}>
              {presets.map((p) => {
                const active = start === p.start && end === p.end;
                return (
                  <button
                    key={p.label}
                    onClick={() => {
                      onChange(p.start, p.end);
                      onToggleExpanded();
                    }}
                    className="h-8 px-3 rounded-full text-xs font-semibold"
                    style={{
                      background: active ? "var(--neon)" : "var(--color-neutral-900)",
                      color: active ? "#0a0a0a" : "var(--color-neutral-300)",
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {hasRange && (
          <button
            onClick={() => onChange(null, null)}
            aria-label={t("home.clear")}
            className="h-14 w-14 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: "var(--color-surface)", border: "1.5px solid var(--color-neutral-800)", color: "var(--danger)" }}
          >
            <X size={20} weight="bold" />
          </button>
        )}
      </div>
      {expanded && (
        <div className="flex flex-col gap-2">
          <RangeCalendar workoutDates={workoutDates} start={draftStart} end={draftEnd} onChange={(s, e) => { setDraftStart(s); setDraftEnd(e); }} />
        </div>
      )}
      {expanded &&
        draftChanged &&
        createPortal(
          <div className="fixed bottom-[86px] inset-x-3 z-[25] max-w-lg mx-auto animate-gt-rise">
            <button
              onClick={() => {
                onChange(draftStart, draftEnd);
                onToggleExpanded();
              }}
              className="w-full h-11 rounded-2xl text-sm font-semibold"
              style={{ background: "var(--neon)", color: "#0a0a0a", boxShadow: "var(--shadow-md)" }}
            >
              {t("common.apply")}
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}

export { dayKey };
