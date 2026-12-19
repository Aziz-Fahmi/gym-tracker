import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Flame } from "@phosphor-icons/react";
import { LevelLadderRung, RankXpBreakdown } from "../api";
import { BadgeCrest } from "./BadgeCrest";

// Same bottom-sheet shell as EquipmentFilterSheet. Two
// sections: how the user's current XP total was earned (the "why am I
// here"), then the climb ahead — one row per TIER (not per level, which
// used to repeat the same badge name 3x in a row with no new information).
export function LevelLadderSheet({
  currentLevel,
  currentXp,
  ladder,
  breakdown,
  weekStreak,
  xpMultiplier,
  onClose,
}: {
  currentLevel: number;
  currentXp: number;
  ladder: LevelLadderRung[];
  breakdown: RankXpBreakdown;
  // Optional — only the self (editable) card has the full streak snapshot
  // to pass down; a public viewer's card never opens this sheet with these set.
  weekStreak?: number;
  xpMultiplier?: number;
  onClose: () => void;
}) {
  const peak = ladder.length;

  // Lock background scroll while the sheet is open — otherwise the page
  // behind it can still be scrolled through the dimmed overlay, which feels
  // broken on a full-screen bottom sheet like this one.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const workoutsXp = breakdown.finishedWorkouts * breakdown.perFinishedWorkout;
  const activitiesXp = breakdown.finishedActivities * breakdown.perFinishedActivity;
  const prXp = breakdown.prBadgeCount * breakdown.perPrBadge;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end animate-gt-fade" style={{ background: "rgba(0,0,0,.6)" }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg mx-auto flex flex-col gap-3 p-4 pb-4 animate-gt-sheet max-h-[85vh]"
        style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
      >
        <div className="w-9 h-1 rounded-full mx-auto shrink-0" style={{ background: "var(--color-neutral-700)" }} />
        <div className="text-base font-semibold text-center shrink-0">The climb</div>

        {!!xpMultiplier && xpMultiplier > 1 && (
          <span
            className="flex items-center gap-1.5 self-center text-[12px] font-semibold px-3 py-1.5 rounded-full shrink-0"
            style={{ background: "color-mix(in oklab, #fb923c 16%, transparent)", color: "#fb923c" }}
          >
            <Flame size={13} weight="fill" />
            {weekStreak}-week streak · {xpMultiplier}x XP right now
          </span>
        )}

        <div className="flex flex-col overflow-y-auto gap-4">
          <div className="flex flex-col gap-1.5 shrink-0">
            <span className="text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--color-neutral-500)" }}>
              How level {currentLevel} was earned
            </span>
            <div className="flex flex-col gap-1 rounded-xl p-3" style={{ background: "var(--color-neutral-900)", border: "1px solid var(--color-neutral-800)" }}>
              <BreakdownLine label={`${breakdown.finishedWorkouts} workouts finished`} math={`× ${breakdown.perFinishedWorkout} XP`} total={workoutsXp} />
              <BreakdownLine label={`${breakdown.finishedActivities} activities finished`} math={`× ${breakdown.perFinishedActivity} XP`} total={activitiesXp} />
              <BreakdownLine label={`${breakdown.prBadgeCount} PR badges earned`} math={`× ${breakdown.perPrBadge} XP`} total={prXp} />
              <div className="flex items-center justify-between pt-1.5 mt-1" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                <span className="text-xs font-semibold">Total XP</span>
                <span className="text-xs font-semibold" style={{ color: "var(--neon)" }}>
                  {currentXp}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-[0.08em] shrink-0" style={{ color: "var(--color-neutral-500)" }}>
              Ranks ahead
            </span>
            <div className="flex flex-col gap-1.5">
              {[...ladder].reverse().map((rung, idx) => {
                const isCurrent = currentLevel >= rung.minLevel && currentLevel <= rung.maxLevel;
                // Narrower row higher up the stack, so the whole list reads
                // as a mountain profile rather than a flat table.
                const widthPct = 100 - Math.round((idx / Math.max(1, peak - 1)) * 28);
                return (
                  <div
                    key={rung.badge.name}
                    className="flex items-center gap-2.5 shrink-0"
                    style={{ marginLeft: "auto", marginRight: "auto", width: `${widthPct}%` }}
                  >
                    <BadgeCrest gradientFrom={rung.badge.gradientFrom} gradientTo={rung.badge.gradientTo} icon={rung.badge.icon} />
                    <div
                      className="flex-1 flex items-center justify-between gap-2 px-3 py-2 rounded-xl"
                      style={{
                        background: isCurrent ? "var(--color-accent-900)" : "var(--color-neutral-900)",
                        border: `1px solid ${isCurrent ? rung.badge.gradientTo : "var(--color-neutral-800)"}`,
                        boxShadow: isCurrent ? `0 0 10px ${rung.badge.gradientTo}55` : undefined,
                      }}
                    >
                      <div className="flex flex-col">
                        <span className="text-[13px] font-semibold" style={{ color: rung.badge.color }}>
                          {rung.badge.name}
                        </span>
                        <span className="text-[10px]" style={{ color: "var(--color-neutral-500)" }}>
                          Lv {rung.minLevel}–{rung.maxLevel}
                        </span>
                      </div>
                      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                        {rung.xpRequired} XP
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <button onClick={onClose} className="btn-primary h-14 text-base font-semibold mt-1 shrink-0">
          Got it
        </button>
      </div>
    </div>,
    document.body
  );
}

function BreakdownLine({ label, math, total }: { label: string; math: string; total: number }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span style={{ color: "var(--color-neutral-400)" }}>
        {label} <span style={{ color: "var(--color-neutral-600)" }}>{math}</span>
      </span>
      <span style={{ color: "var(--color-neutral-300)" }}>{total} XP</span>
    </div>
  );
}
