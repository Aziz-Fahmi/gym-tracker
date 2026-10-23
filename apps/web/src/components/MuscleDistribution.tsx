import { useRef, useState } from "react";
import { CaretDown, ChartPieSlice } from "@phosphor-icons/react";
import type { SessionDto } from "../api";
import { ChartInfoButton } from "./ChartInfo";
import { useT } from "../i18n/I18nContext";

// A color ramp across the accent scale + a couple of neutrals, cycled per
// muscle group so the segmented bar reads distinctly without needing a fixed
// per-muscle color table (this app's 12-muscle taxonomy is finer-grained than
// the design handoff's 6-region body diagram, so colors are generated here
// rather than ported 1:1).
const SHADES = [
  "var(--neon)",
  "var(--color-accent-500)",
  "var(--color-accent-700)",
  "var(--color-neutral-500)",
  "var(--color-neutral-700)",
  "var(--color-accent-300)",
];

export function MuscleDistribution({ sessions }: { sessions: SessionDto[] }) {
  const { t, tRaw } = useT();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  function toggleOpen() {
    setOpen((v) => {
      const next = !v;
      if (next) setTimeout(() => containerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
      return next;
    });
  }

  // Exercises without a tagged muscle group (common for custom/imported
  // exercises) go into an explicit "Unassigned" bucket instead of being
  // silently dropped — otherwise the bar's total doesn't match your actual
  // logged sets and the distribution looks wrong/incomplete for no visible
  // reason.
  const setsByMuscle: Record<string, number> = {};
  for (const s of sessions) {
    if (s.status !== "completed") continue;
    for (const entry of s.entries) {
      const muscle = entry.exercise.muscleGroups[0] || "Unassigned";
      setsByMuscle[muscle] = (setsByMuscle[muscle] ?? 0) + entry.sets.length;
    }
  }
  const total = Object.values(setsByMuscle).reduce((a, b) => a + b, 0);
  const rows = Object.entries(setsByMuscle)
    .sort((a, b) => (a[0] === "Unassigned" ? 1 : b[0] === "Unassigned" ? -1 : b[1] - a[1]))
    .map(([name, sets], i) => ({
      name,
      sets,
      share: total > 0 ? Math.round((sets / total) * 100) : 0,
      shade: name === "Unassigned" ? "var(--color-neutral-800)" : SHADES[i % SHADES.length],
    }));

  return (
    <div className="mx-4 rounded-[20px] p-3.5 flex flex-col gap-3" style={{ background: "var(--color-surface)" }} ref={containerRef}>
      <div
        role="button"
        tabIndex={0}
        onClick={toggleOpen}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && toggleOpen()}
        className="flex items-center gap-2 text-left cursor-pointer"
      >
        <span className="flex items-center gap-1.5 flex-1">
          <ChartPieSlice size={16} weight="fill" color="var(--color-accent)" />
          <span className="text-[15px] font-semibold">{t("charts.muscleDistribution")}</span>
          <span onClick={(e) => e.stopPropagation()}>
            <ChartInfoButton
              title={t("charts.muscleDistribution")}
              description={t("charts.muscleDistributionDesc")}
            />
          </span>
        </span>
        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {total} {t("charts.sets")}
        </span>
        <CaretDown size={14} color="var(--color-neutral-500)" style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .2s" }} />
      </div>

      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("charts.noSetsLogged")}
        </p>
      ) : (
        <>
          <div className="flex h-3.5 rounded-full overflow-hidden gap-0.5">
            {rows.map((m) => (
              <div key={m.name} style={{ flex: m.sets, background: m.shade }} />
            ))}
          </div>
          {!open ? (
            <div className="grid grid-cols-2 gap-x-3.5 gap-y-1.5">
              {rows.map((m) => (
                <div key={m.name} className="flex items-center gap-1.5 text-xs">
                  <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: m.shade }} />
                  <span className="flex-1 capitalize" style={{ color: "var(--color-neutral-300)" }}>
                    {tRaw(`muscles.${m.name}`)}
                  </span>
                  <span style={{ color: "var(--color-neutral-500)" }}>{m.share}%</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {rows.map((m) => (
                <div key={m.name} className="grid items-center gap-2.5 text-[13px]" style={{ gridTemplateColumns: "78px minmax(0,1fr) auto" }}>
                  <span className="flex items-center gap-1.5 capitalize" style={{ color: "var(--color-neutral-200)" }}>
                    <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: m.shade }} />
                    {tRaw(`muscles.${m.name}`)}
                  </span>
                  <span className="h-2 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
                    <span className="block h-full rounded-full" style={{ width: `${m.share}%`, background: m.shade }} />
                  </span>
                  <span className="text-right whitespace-nowrap">
                    <b className="font-semibold">{m.sets}</b>
                    <span style={{ color: "var(--color-neutral-500)" }}> {t("charts.sets")} · {m.share}%</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
