import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { Info } from "@phosphor-icons/react";
import type { Exercise } from "@gym-tracker/shared";
import { formatKg, rirStatus } from "@gym-tracker/shared";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import { getExercises, getPowerSplitBlock, PsBlock, PsDayId, PsExerciseBlock } from "../api";

const DAY_LABELS: Record<string, string> = { "1": "Day 1 — Squat & Bench", "2": "Day 2 — Deadlift & Bench", "3": "Day 3 — Top Sets", "4": "Day 4 — Deadlift & Bench" };
const RIR_COLOR = { green: "var(--neon)", amber: "#e8b84b", red: "var(--danger)" } as const;

// Standard %1RM -> approx rep max reference, the kind printed on the back of
// a coaching binder. Not computed from this block's own data (it's a fixed,
// well known chart independent of any lifter's numbers), shown purely as a
// reading aid alongside the percentages the block actually prescribes.
const PERCENT_REP_TABLE: { pct: number; reps: string }[] = [
  { pct: 100, reps: "1" },
  { pct: 95, reps: "2" },
  { pct: 90, reps: "4" },
  { pct: 85, reps: "6" },
  { pct: 80, reps: "8" },
  { pct: 75, reps: "10" },
  { pct: 70, reps: "12" },
  { pct: 65, reps: "15" },
];

// RPE is never stored (the app only tracks RIR, which is what the block
// actually prescribes), but coaches commonly think in RPE - this is the
// fixed RPE = 10 - RIR conversion, shown as a quick lookup.
const RIR_RPE_TABLE = [0, 1, 2, 3, 4, 5].map((rir) => ({ rir, rpe: 10 - rir }));

// Full-page, read-only "program sheet" for one Power Split block - reference
// tables (training maxes, the e1RM formula, RIR<->RPE, %1RM->rep-max) up
// top, then every day's full prescription for one week below, all in one
// scrollable document rather than split across day tabs. Reached from the
// Block page's header button; the day cards there stay the primary
// log/edit workflow, this is purely "read the whole program at a glance."
export default function PowerSplitSheet() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const requestedWeek = (location.state as { weekNumber?: number } | null)?.weekNumber ?? null;

  const [block, setBlock] = useState<PsBlock | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openCalcKey, setOpenCalcKey] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then(setBlock)
      .catch((e) => setError((e as Error).message));
    getExercises().then(setExercises).catch(() => {});
  }, [id]);

  const week = useMemo(() => {
    if (!block) return null;
    return block.weeks.find((w) => w.weekNumber === requestedWeek) ?? block.weeks.find((w) => !w.locked) ?? block.weeks[0];
  }, [block, requestedWeek]);

  if (error) {
    return (
      <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <div className="flex items-center gap-3 pt-3">
          <BackButton variant="plain" />
        </div>
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      </div>
    );
  }
  if (!block || !week) return null;

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 flex flex-col">
          <span className="text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Program Sheet
          </span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            Block #{block.blockNumber} · {week.type === "deload" ? "Deload week" : `Week ${week.weekNumber}`}
          </span>
        </div>
      </div>

      {/* Reference section — training maxes, the formula, RIR<->RPE, and the
          standard %1RM rep-max chart, all in one place so the percentages
          and RIR numbers on every exercise below actually mean something
          instead of being bare numbers. */}
      <div className="rounded-2xl p-3.5 flex flex-col gap-3.5" style={{ background: "var(--color-neutral-900)" }}>
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
          Reference
        </span>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            Training maxes
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: "Bench", half: block.maxes.benchHalf },
              { label: "Squat", half: block.maxes.squatHalf },
              { label: "Deadlift", half: block.maxes.deadliftHalf },
              { label: "OHP", half: block.maxes.ohpHalf },
            ].map((lift) => (
              <div key={lift.label} className="rounded-xl p-2 flex flex-col items-center gap-0.5" style={{ background: "var(--color-surface)" }}>
                <span className="text-[9px] uppercase tracking-wide" style={{ color: "var(--color-neutral-500)" }}>
                  {lift.label}
                </span>
                <span className="text-[13px] font-semibold tabular-nums">{formatKg(lift.half)}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] leading-snug" style={{ color: "var(--color-neutral-500)" }}>
            Every percentage below is a share of these numbers, not of a true 1 rep max.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            Estimated 1RM formula
          </span>
          <span className="self-start text-[12px] font-semibold px-2.5 py-1 rounded-full tabular-nums" style={{ background: "var(--color-surface)", color: "var(--color-text)" }}>
            e1RM = weight × (1 + reps ÷ 30)
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            RIR ↔ RPE
          </span>
          <div className="flex gap-1">
            {RIR_RPE_TABLE.map((r) => (
              <div key={r.rir} className="flex-1 rounded-lg p-1.5 flex flex-col items-center" style={{ background: "var(--color-surface)" }}>
                <span className="text-[13px] font-semibold tabular-nums">{r.rir}</span>
                <span className="text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                  RPE {r.rpe}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            %1RM → approx rep max
          </span>
          <div className="grid grid-cols-4 gap-1">
            {PERCENT_REP_TABLE.map((r) => (
              <div key={r.pct} className="rounded-lg p-1.5 flex flex-col items-center" style={{ background: "var(--color-surface)" }}>
                <span className="text-[12px] font-semibold tabular-nums">{r.pct}%</span>
                <span className="text-[9px]" style={{ color: "var(--color-neutral-500)" }}>
                  ~{r.reps}RM
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Full week, every day at once. */}
      {([1, 2, 3, 4] as PsDayId[]).map((dayId) => (
        <div key={dayId} className="flex flex-col gap-2.5">
          <span className="text-sm font-semibold px-0.5" style={{ color: "var(--color-accent)" }}>
            {DAY_LABELS[String(dayId)]}
          </span>
          {week.days[dayId].map((ex, i) => (
            <SheetExerciseCard
              key={`${ex.exerciseName}-${ex.lineId}-${i}`}
              ex={ex}
              image={exercises.find((e) => e.name === ex.exerciseName)}
              openCalcKey={openCalcKey}
              setOpenCalcKey={setOpenCalcKey}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function SheetExerciseCard({
  ex,
  image,
  openCalcKey,
  setOpenCalcKey,
}: {
  ex: PsExerciseBlock;
  image?: Exercise;
  openCalcKey: string | null;
  setOpenCalcKey: (key: string | null) => void;
}) {
  return (
    <div className="rounded-2xl p-3.5 flex flex-col gap-2" style={{ background: "var(--color-neutral-900)" }}>
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
          <EntityImage name={ex.exerciseName} imageUrl={image?.imageUrl} thumbPath={image?.thumbPath} demoImageUrl={image?.demoImageUrl} />
        </span>
        <div className="text-[14px] font-semibold">
          {ex.exerciseName}
          {ex.note && (
            <span className="ml-1.5 text-xs font-normal" style={{ color: "var(--color-neutral-500)" }}>
              ({ex.note})
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {ex.groups.map((g) => {
          const status = g.estimatedRir != null ? rirStatus(g.estimatedRir) : null;
          const repsLabel = `${g.sets}x${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`;
          const calcKey = `${ex.exerciseName}-${ex.lineId}-${g.key}`;
          return (
            <div key={g.key} className="flex flex-col gap-0.5">
              <div className="flex flex-col gap-0.5 rounded-xl px-2.5 py-2" style={{ background: g.isWarmup ? "transparent" : "var(--color-surface)" }}>
                <div className="flex items-center gap-2">
                  <span className="text-xs w-14 shrink-0 whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                    {repsLabel}
                  </span>
                  <span className="flex-1 text-sm font-semibold whitespace-nowrap">{formatKg(g.weightHalf)} kg</span>
                  <button
                    onClick={() => setOpenCalcKey(openCalcKey === calcKey ? null : calcKey)}
                    aria-label="Show calculation"
                    className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                    style={{ color: "var(--color-neutral-600)" }}
                  >
                    <Info size={13} />
                  </button>
                </div>
                {(g.targetPercent != null || (g.prescribedRir != null && status)) && (
                  <div className="flex items-center gap-2 pl-[60px]">
                    {g.targetPercent != null && (
                      <span className="text-xs whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                        {g.targetPercent}% / {g.actualPercent}%
                      </span>
                    )}
                    {g.prescribedRir != null && status && (
                      <span className="text-xs font-semibold whitespace-nowrap" style={{ color: RIR_COLOR[status] }}>
                        RIR {g.prescribedRir}
                        {g.estimatedRir != null ? ` (est ${g.estimatedRir})` : ""}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {openCalcKey === calcKey && (
                <div className="px-2.5 text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  {g.calcChain}
                  {g.flatNote && ` · ${g.flatNote}`}
                  {g.staggeredNote && ` · ${g.staggeredNote}`}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
