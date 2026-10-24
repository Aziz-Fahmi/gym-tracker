import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { CaretDown, Lock, Moon, TrendUp } from "@phosphor-icons/react";
import { formatKg, rirStatus } from "@gym-tracker/shared";
import { toDisplayWeight, useUserUnits } from "../lib/units";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Nav } from "../components/Nav";
import { getPowerSplitBlock, PsBlock, PsDayId, PsExerciseBlock, PsLiftId } from "../api";

const DAY_LABELS: Record<string, string> = { "1": "Day 1", "2": "Day 2", "3": "Day 3", "4": "Day 4" };
const RIR_COLOR = { green: "var(--neon)", amber: "#e8b84b", red: "var(--danger)" } as const;

// Standard %1RM -> approx rep max reference, the kind printed on the back of
// a coaching binder. Not computed from this block's own data (it's a fixed,
// well known chart independent of any lifter's numbers).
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

// Standard RPE scale, every half-point 6-10 with its plain-English
// definition — RPE is never stored (the app only tracks RIR, which is what
// the block actually prescribes), but coaches commonly think in RPE, so
// this is the reading aid for translating one into the other.
const RPE_TABLE: { rpe: number; def: string }[] = [
  { rpe: 10, def: "Maximum effort, could not have done another rep" },
  { rpe: 9.5, def: "Could maybe have done 1 more rep" },
  { rpe: 9, def: "Definitely had 1 more rep left in the tank" },
  { rpe: 8.5, def: "Could maybe have done 2 more reps" },
  { rpe: 8, def: "Definitely had 2 more reps left in the tank" },
  { rpe: 7.5, def: "Could maybe have done 3 more reps" },
  { rpe: 7, def: "Definitely had 3 more reps left in the tank" },
  { rpe: 6.5, def: "Could maybe have done 4 more reps" },
  { rpe: 6, def: "Definitely had 4 more reps left in the tank" },
];

type SplitRole = "Main" | "Top" | "Accessory";

// The program's day/lift structure is fixed by the engine (see PowerSplitBlock.tsx's
// own LIFTS const + the PsLineId union) - not derived per block, since every
// block follows the same split. "Main" = that lift's heaviest work sets for
// the week, "Top" = a top single/ramp later in the week, "Accessory" = a
// variation exercise tied to that lift but not driving its own e1RM.
const SPLIT_GRID: Record<PsLiftId, Partial<Record<PsDayId, SplitRole>>> = {
  squat: { 1: "Main", 3: "Top" },
  bench: { 1: "Main", 2: "Accessory", 3: "Top", 4: "Accessory" },
  deadlift: { 2: "Main", 4: "Top" },
  ohp: { 3: "Main" },
};
const SPLIT_LIFT_LABELS: { key: PsLiftId; label: string }[] = [
  { key: "squat", label: "Squat" },
  { key: "bench", label: "Bench" },
  { key: "deadlift", label: "Deadlift" },
  { key: "ohp", label: "OHP" },
];
// Reused for both the Recommended Split reference grid and to highlight
// each exercise row in the day tables below it by the same role, so the
// color means the same thing everywhere on the sheet.
const SPLIT_ROLE_STYLE: Record<SplitRole, { background: string; color: string }> = {
  Main: { background: "var(--neon)", color: "#0a0a0a" },
  Top: { background: "#e8b84b", color: "#0a0a0a" },
  Accessory: { background: "var(--color-neutral-700)", color: "var(--color-text)" },
};

// Equipment words that eat the most horizontal space in a narrow name
// column, swapped for the shorthand any lifter already reads on a gym
// whiteboard — whole-word only, so "Barbell" shortens but "Barbellish"
// (hypothetically) wouldn't.
const NAME_ABBREVIATIONS: [RegExp, string][] = [
  [/\bBarbell\b/gi, "BB"],
  [/\bDumbbells?\b/gi, "DB"],
  [/\bBodyweight\b/gi, "BW"],
  [/\bKettlebell\b/gi, "KB"],
  [/\bMachine\b/gi, "Mach"],
  [/\bSmith Mach\b/gi, "Smith"],
  [/\bCable\b/gi, "Cbl"],
];
function abbreviateExerciseName(name: string): string {
  return NAME_ABBREVIATIONS.reduce((acc, [pattern, short]) => acc.replace(pattern, short), name);
}

const REFERENCE_COLLAPSED_KEY = "gym-tracker-power-split-sheet-reference-collapsed";

// Full-page, read-only "program sheet" for one Power Split block - laid out
// like a real coaching spreadsheet (training maxes, RPE/formula/%1RM
// reference, a split overview grid, then a per-week table of every set)
// instead of the Block page's stacked cards. Reached from the Block page's
// header button; that page's day-tab + card workflow is unchanged and stays
// the primary log/edit view - this is purely "read the whole program at a
// glance."
export default function PowerSplitSheet() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const requestedWeek = (location.state as { weekNumber?: number } | null)?.weekNumber ?? null;
  const { weightUnit } = useUserUnits();

  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weekNumber, setWeekNumber] = useState<number | null>(requestedWeek);
  const [referenceCollapsed, setReferenceCollapsed] = useState(() => localStorage.getItem(REFERENCE_COLLAPSED_KEY) === "1");
  const [hideWarmups, setHideWarmups] = useState(false);
  const [hideAccessories, setHideAccessories] = useState(false);

  useEffect(() => {
    localStorage.setItem(REFERENCE_COLLAPSED_KEY, referenceCollapsed ? "1" : "0");
  }, [referenceCollapsed]);

  useEffect(() => {
    if (!id) return;
    getPowerSplitBlock(id)
      .then((b) => {
        setBlock(b);
        if (weekNumber == null) {
          const firstUnlocked = b.weeks.find((w) => !w.locked);
          setWeekNumber((firstUnlocked ?? b.weeks[b.weeks.length - 1]).weekNumber);
        }
      })
      .catch((e) => setError((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const week = useMemo(() => block?.weeks.find((w) => w.weekNumber === weekNumber) ?? null, [block, weekNumber]);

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

  const deloadWeek = block.weeks[block.weeks.length - 1];
  const nonDeloadWeeks = block.weeks.slice(0, -1);
  const unitLabel = weightUnit === "lbs" ? "LB" : "KG";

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
            Block #{block.blockNumber}
          </span>
        </div>
      </div>

      {/* ---- View controls ---- */}
      <div className="rounded-2xl flex flex-col animate-gt-rise" style={{ background: "var(--color-neutral-900)" }}>
        <ControlToggle label="Hide warmup sets" on={hideWarmups} onClick={() => setHideWarmups((v) => !v)} />
        <ControlToggle label="Hide accessory exercises" on={hideAccessories} onClick={() => setHideAccessories((v) => !v)} last />
      </div>

      {/* ---- Reference ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col gap-4 animate-gt-rise" style={{ background: "var(--color-neutral-900)", animationDelay: "0.04s" }}>
        <button onClick={() => setReferenceCollapsed((c) => !c)} className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Reference
          </span>
          <CaretDown
            size={14}
            weight="bold"
            color="var(--color-neutral-500)"
            style={{ transform: referenceCollapsed ? "rotate(-90deg)" : "rotate(0deg)", transition: "transform 0.25s ease" }}
          />
        </button>

        <div
          style={{
            display: "grid",
            gridTemplateRows: referenceCollapsed ? "0fr" : "1fr",
            transition: "grid-template-rows 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
            overflow: "hidden",
          }}
        >
          <div className="flex flex-col gap-4" style={{ minHeight: 0 }}>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
                Training maxes
                <ChartInfoButton
                  title="Training maxes"
                  description="Your training max, not your true 1-rep max — typically ~90% of a true 1RM. Every percentage prescribed anywhere in this sheet works off these four numbers."
                />
              </span>
              <table className="text-[12px]" style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr style={{ color: "var(--color-neutral-500)" }}>
                    <th className="text-left font-semibold pb-1" />
                    <th className="text-right font-semibold pb-1">{unitLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { label: "Bench", half: block.maxes.benchHalf },
                    { label: "Squat", half: block.maxes.squatHalf },
                    { label: "Deadlift", half: block.maxes.deadliftHalf },
                    { label: "OHP", half: block.maxes.ohpHalf },
                  ].map((lift) => (
                    <tr key={lift.label} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                      <td className="py-1 font-medium">{lift.label}</td>
                      <td className="py-1 text-right tabular-nums">{toDisplayWeight(Number(formatKg(lift.half)), weightUnit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
                Estimated 1RM formula
                <ChartInfoButton
                  title="Estimated 1RM"
                  description="A true 1-rep max is rarely tested every week, so any set gets converted to one comparable number via the Epley formula: weight x (1 + reps / 30)."
                />
              </span>
              <span className="self-start text-[12px] font-semibold px-2.5 py-1 rounded-full tabular-nums" style={{ background: "var(--color-surface)", color: "var(--color-text)" }}>
                e1RM = weight × (1 + reps ÷ 30)
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
                RPE Rating
                <ChartInfoButton
                  title="RPE Rating"
                  description="RPE (Rate of Perceived Exertion) is how hard a set felt, 6-10. This sheet prescribes RIR (Reps In Reserve) instead, which is just RPE flipped: RIR = 10 - RPE. Use this table to translate between the two."
                />
              </span>
              <table className="text-[11px]" style={{ borderCollapse: "collapse", width: "100%" }}>
                <tbody>
                  {RPE_TABLE.map((r) => (
                    <tr key={r.rpe} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                      <td className="py-1 pr-2 font-semibold tabular-nums align-top" style={{ width: 28, color: "var(--color-accent)" }}>
                        {r.rpe}
                      </td>
                      <td className="py-1 leading-snug" style={{ color: "var(--color-neutral-300)" }}>
                        {r.def}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
                %1RM → approx rep max
                <ChartInfoButton
                  title="%1RM → rep max"
                  description="A standard strength-training reference: roughly how many reps most lifters can get at a given percentage of their true 1-rep max. A general guide, not a guarantee — it varies by lift and by lifter."
                />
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

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1" style={{ color: "var(--color-neutral-400)" }}>
                Recommended split
                <ChartInfoButton
                  title="Recommended split"
                  description="Which day trains each lift, and how: Main is that lift's heaviest work for the week, Top is a lighter top single/ramp later in the week, Accessory is a variation tied to that lift but not driving its own training max. The exercise rows below are tinted with these same colors."
                />
              </span>
              <table className="text-[11px]" style={{ borderCollapse: "collapse", width: "100%" }}>
                <thead>
                  <tr>
                    <th className="text-left font-semibold pb-1" style={{ color: "var(--color-neutral-500)" }} />
                    {([1, 2, 3, 4] as PsDayId[]).map((d) => (
                      <th key={d} className="text-center font-semibold pb-1" style={{ color: "var(--color-neutral-500)" }}>
                        D{d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {SPLIT_LIFT_LABELS.map((lift) => (
                    <tr key={lift.key} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                      <td className="py-1 pr-2 font-medium whitespace-nowrap">{lift.label}</td>
                      {([1, 2, 3, 4] as PsDayId[]).map((d) => {
                        const role = SPLIT_GRID[lift.key][d];
                        return (
                          <td key={d} className="py-1 px-0.5">
                            {role ? (
                              <span
                                className="block text-center rounded-md py-1 text-[9px] font-semibold"
                                style={{ background: SPLIT_ROLE_STYLE[role].background, color: SPLIT_ROLE_STYLE[role].color }}
                              >
                                {role}
                              </span>
                            ) : (
                              <span className="block text-center rounded-md py-1" style={{ background: "var(--color-surface)" }} />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* ---- Week switcher ---- */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 animate-gt-rise" style={{ scrollbarWidth: "none", animationDelay: "0.08s" }}>
        {nonDeloadWeeks.map((w) => (
          <WeekChip key={w.weekNumber} label={`W${w.weekNumber}`} locked={w.locked} active={w.weekNumber === weekNumber} onClick={() => setWeekNumber(w.weekNumber)} />
        ))}
        <WeekChip label="Deload" deload locked={deloadWeek.locked} active={deloadWeek.weekNumber === weekNumber} onClick={() => setWeekNumber(deloadWeek.weekNumber)} />
      </div>

      {/* ---- Per-day spreadsheet tables for the selected week ---- */}
      <div key={weekNumber} className="flex flex-col gap-5 animate-gt-rise" style={{ animationDelay: "0.13s" }}>
        {([1, 2, 3, 4] as PsDayId[]).map((dayId) => (
          <DayTable
            key={dayId}
            dayId={dayId}
            exercises={week.days[dayId]}
            unit={weightUnit}
            hideWarmups={hideWarmups}
            hideAccessories={hideAccessories}
          />
        ))}
      </div>
    </div>
  );
}

function ControlToggle({ label, on, onClick, last }: { label: string; on: boolean; onClick: () => void; last?: boolean }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center justify-between px-3.5 py-2.5 text-left"
      style={{ borderBottom: last ? undefined : "1px solid var(--color-neutral-800)" }}
    >
      <span className="text-[13px] font-medium">{label}</span>
      <ToggleSwitch on={on} />
    </button>
  );
}

function ToggleSwitch({ on }: { on: boolean }) {
  return (
    <span className="shrink-0 w-10 h-6 rounded-full relative transition-colors" style={{ background: on ? "var(--neon)" : "var(--color-neutral-700)" }}>
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: on ? "translateX(18px)" : "translateX(2px)" }} />
    </span>
  );
}

function WeekChip({ label, deload, locked, active, onClick }: { label: string; deload?: boolean; locked: boolean; active: boolean; onClick: () => void }) {
  const iconColor = active ? "#0a0a0a" : "var(--color-neutral-400)";
  return (
    <button
      onClick={onClick}
      className="shrink-0 h-8 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
      style={{
        border: `1px solid ${active ? "var(--neon)" : "var(--color-neutral-700)"}`,
        background: active ? "var(--neon)" : "transparent",
        color: active ? "#0a0a0a" : "var(--color-text)",
      }}
    >
      {deload ? <Moon size={11} weight="fill" color={iconColor} /> : <TrendUp size={11} weight="bold" color={iconColor} />}
      {locked && <Lock size={10} weight="bold" />}
      {label}
    </button>
  );
}

interface SheetSubRow {
  key: string;
  sets: number;
  reps: string;
  weightDisplay: number;
  pct: number | null;
  rir: { prescribed: number; estimated: number | null } | null;
  isWarmup: boolean;
}
interface SheetExerciseGroup {
  key: string;
  exerciseName: string;
  note?: string;
  role: SplitRole | null;
  rows: SheetSubRow[];
}

function buildGroups(exercises: PsExerciseBlock[], dayId: PsDayId, unit: "kg" | "lbs"): SheetExerciseGroup[] {
  return exercises.map((ex, i) => ({
    key: `${ex.exerciseName}-${ex.lineId}-${i}`,
    exerciseName: abbreviateExerciseName(ex.exerciseName),
    note: ex.note,
    role: ex.liftId ? SPLIT_GRID[ex.liftId][dayId] ?? null : null,
    rows: ex.groups.map((g) => ({
      key: `${ex.exerciseName}-${ex.lineId}-${g.key}`,
      sets: g.sets,
      reps: `${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`,
      weightDisplay: toDisplayWeight(Number(formatKg(g.weightHalf)), unit),
      pct: g.actualPercent ?? g.targetPercent,
      rir: g.prescribedRir != null ? { prescribed: g.prescribedRir, estimated: g.estimatedRir } : null,
      isWarmup: !!g.isWarmup,
    })),
  }));
}

function DayTable({
  dayId,
  exercises,
  unit,
  hideWarmups,
  hideAccessories,
}: {
  dayId: PsDayId;
  exercises: PsExerciseBlock[];
  unit: "kg" | "lbs";
  hideWarmups: boolean;
  hideAccessories: boolean;
}) {
  const groups = useMemo(() => {
    const all = buildGroups(exercises, dayId, unit);
    return all
      .filter((g) => !(hideAccessories && g.role === "Accessory"))
      .map((g) => ({ ...g, rows: hideWarmups ? g.rows.filter((r) => !r.isWarmup) : g.rows }))
      .filter((g) => g.rows.length > 0);
  }, [exercises, dayId, unit, hideWarmups, hideAccessories]);
  if (groups.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5">
        <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
          {DAY_LABELS[String(dayId)]}
        </span>
        <ChartInfoButton
          title="Table columns"
          description={`Sets x Reps is how many times to repeat that weight, in ${unit}. % is how much of your training max that weight is (blank for accessories, which have no training max). RIR is Reps In Reserve the set is programmed for; the number in parentheses is an estimated RIR recalculated from how far the actual, plate-rounded weight sits from your max, which can read slightly different from the plain prescribed number before it.`}
        />
      </div>
      <div className="overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
        {/* Keyed on the filters: rowSpan'd exercise cells span a variable
            number of rows depending on which are hidden, and patching that
            in place (rather than a clean remount) leaves stale rowSpan
            geometry behind in the browser's table layout, producing
            overlapping/ghosted rows. */}
        <table key={`${hideWarmups}-${hideAccessories}`} className="text-[11px]" style={{ borderCollapse: "collapse", minWidth: 400 }}>
          <thead>
            <tr style={{ background: "var(--color-neutral-800)" }}>
              <th className="sticky left-0 text-left font-semibold px-1.5 py-1.5" style={{ background: "var(--color-neutral-800)", minWidth: 64, maxWidth: 64 }}>
                Exercise
              </th>
              <th className="text-center font-semibold px-1.5 py-1.5 text-[12px]">Sets</th>
              <th className="text-center font-semibold px-1.5 py-1.5 text-[12px]">Reps</th>
              <th className="text-center font-semibold px-1.5 py-1.5 text-[12px]">Wt ({unit})</th>
              <th className="text-center font-semibold px-1.5 py-1.5 text-[12px]">%</th>
              <th className="text-center font-semibold px-1.5 py-1.5 text-[12px]">RIR</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group, groupIndex) => {
              const style = group.role ? SPLIT_ROLE_STYLE[group.role] : null;
              const nameBg = style ? `color-mix(in oklab, ${style.background} 20%, var(--color-neutral-900))` : "var(--color-neutral-900)";
              return (
                <Fragment key={group.key}>
                  {group.rows.map((row, rowIndex) => {
                    const status = row.rir?.estimated != null ? rirStatus(row.rir.estimated) : null;
                    // A visibly thicker line only between two different
                    // exercises, not between one exercise's own set-group
                    // rows, so the table reads as grouped blocks instead of
                    // one undifferentiated stream of rows.
                    const borderTop = rowIndex === 0 ? (groupIndex === 0 ? "none" : "2px solid var(--color-neutral-700)") : "1px dashed var(--color-neutral-800)";
                    return (
                      <tr key={row.key} style={{ borderTop }}>
                        {rowIndex === 0 && (
                          <td
                            rowSpan={group.rows.length}
                            className="sticky left-0 px-1.5 py-1.5 align-top"
                            style={{ background: nameBg, borderLeft: style ? `3px solid ${style.background}` : undefined, width: 64, maxWidth: 64 }}
                          >
                            <span className="text-[10px] font-medium leading-[1.2] block break-words">{group.exerciseName}</span>
                            {group.note && (
                              <span className="text-[8.5px] block leading-tight" style={{ color: "var(--color-neutral-500)" }}>
                                ({group.note})
                              </span>
                            )}
                            {group.role && (
                              <span className="text-[8px] font-semibold uppercase tracking-wide block mt-0.5" style={{ color: style!.background }}>
                                {group.role}
                              </span>
                            )}
                          </td>
                        )}
                        <td className="text-center px-1.5 py-1.5 text-[14px] font-bold tabular-nums">{row.sets}</td>
                        <td className="text-center px-1.5 py-1.5 text-[14px] font-bold tabular-nums">{row.reps}</td>
                        <td className="text-center px-1.5 py-1.5 text-[14px] font-bold tabular-nums">{row.weightDisplay}</td>
                        <td className="text-center px-1.5 py-1.5 text-[13px] font-semibold tabular-nums" style={{ color: "var(--color-neutral-400)" }}>
                          {row.pct != null ? `${Math.round(row.pct)}%` : "—"}
                        </td>
                        <td className="text-center px-1.5 py-1.5 text-[14px] font-bold tabular-nums" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                          {row.rir ? `${row.rir.prescribed}${row.rir.estimated != null ? ` (${row.rir.estimated})` : ""}` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
