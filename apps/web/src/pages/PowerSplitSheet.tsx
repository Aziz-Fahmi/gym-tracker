import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { Barbell, BookOpen, Calculator, CalendarBlank, CaretDown, Gauge, ListChecks, Lock, Moon, Percent, Sliders, TrendUp } from "@phosphor-icons/react";
import { formatKg, rirStatus } from "@gym-tracker/shared";
import { toDisplayWeight, useUserUnits } from "../lib/units";
import { BackButton } from "../components/BackButton";
import { ChartInfoButton } from "../components/ChartInfo";
import { Nav } from "../components/Nav";
import { getPowerSplitBlock, PsBlock, PsDayId, PsExerciseBlock, PsLineId } from "../api";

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

type SplitRole = "Main" | "Top" | "PracticeBench" | "Accessory" | "Bodybuilding";

// Every barbell line the engine actually generates (see engine.ts's
// `dayExercise` calls / the PsLineId union) mapped to its display role.
// Bench shows up 4 different ways across the week — Day 1's main work set,
// Day 1's incline bench, Day 2's paused bench, Day 3's top set, and Day 4's
// close-grip bench — so role can't be derived from (lift, day) alone the
// way squat/deadlift/OHP can; it has to come from the specific line.
// Note: Incline Bench (d1_incline_bench) is intentionally absent here —
// it's treated as an Accessory, not a line, so it falls through to the
// NAMED_ACCESSORIES check below instead of getting its own chip.
const LINE_META: Record<string, { label: string; role: SplitRole }> = {
  d1_squat_work: { label: "Squat", role: "Main" },
  d1_bench_work: { label: "Bench", role: "Main" },
  d2_deadlift_work: { label: "Deadlift", role: "Main" },
  d2_paused_bench: { label: "Paused Bench", role: "PracticeBench" },
  d3_squat_top: { label: "Squat", role: "Top" },
  d3_bench_top: { label: "Bench", role: "Top" },
  d3_ohp: { label: "OHP", role: "Main" },
  d4_deadlift_top: { label: "Deadlift", role: "Top" },
  d4_close_grip_bench: { label: "Close-Grip Bench", role: "PracticeBench" },
};
const DAY_LINE_ORDER: Record<PsDayId, PsLineId[]> = {
  1: ["d1_squat_work", "d1_bench_work"],
  2: ["d2_deadlift_work", "d2_paused_bench"],
  3: ["d3_squat_top", "d3_bench_top", "d3_ohp"],
  4: ["d4_deadlift_top", "d4_close_grip_bench"],
};

// The engine's accessory exercises all carry `liftId: null` (see
// accessories.ts) — it never records which main lift they support. These
// are the ones that clearly do, by name, confirmed against this block's
// fixed exercise list; everything else liftId-less falls to Bodybuilding.
const NAMED_ACCESSORIES = new Set([
  "Lever Leg Extension",
  "Barbell Incline Bench Press",
  "Dumbbell Bench Press",
  "Weighted Tricep Dips",
  "Lever Chest Press",
  "Dumbbell One Arm Bent-Over Row",
]);

function roleForExercise(ex: PsExerciseBlock): SplitRole {
  if (ex.lineId && LINE_META[ex.lineId]) return LINE_META[ex.lineId].role;
  if (NAMED_ACCESSORIES.has(ex.exerciseName)) return "Accessory";
  return "Bodybuilding";
}

// Reused for both the Recommended Split reference list and to tint each
// exercise row in the day tables below it by the same role, so the color
// means the same thing everywhere on the sheet.
const SPLIT_ROLE_STYLE: Record<SplitRole, { background: string; color: string }> = {
  Main: { background: "var(--neon)", color: "#0a0a0a" },
  Top: { background: "#e8b84b", color: "#0a0a0a" },
  PracticeBench: { background: "#5b9bf7", color: "#0a0a0a" },
  Accessory: { background: "var(--color-neutral-700)", color: "var(--color-text)" },
  Bodybuilding: { background: "#a78bfa", color: "#0a0a0a" },
};
const ROLE_BADGE_LABEL: Record<SplitRole, string> = {
  Main: "Main",
  Top: "Top",
  PracticeBench: "Practice",
  Accessory: "Access.",
  Bodybuilding: "BB",
};
const ROLE_LEGEND: { role: SplitRole; label: string }[] = [
  { role: "Main", label: "Main" },
  { role: "Top", label: "Top" },
  { role: "PracticeBench", label: "Practice Bench" },
  { role: "Accessory", label: "Accessory" },
  { role: "Bodybuilding", label: "Bodybuilding" },
];
const ROLE_EXPLANATIONS: { role: SplitRole; text: string }[] = [
  { role: "Main", text: "That lift's standard work for the week, at moderate weight for more reps." },
  { role: "Top", text: "A heavier top single/ramp later in the week, lower reps at a higher percentage than the main work day." },
  { role: "PracticeBench", text: "Other bench variations using the same training max without being the main or top set: Paused Bench (Day 2), Close-Grip Bench (Day 4)." },
  { role: "Accessory", text: "Tied to a lift without driving its training max: Leg Extension for squat; Incline Bench Press, DB Bench Press, Weighted Tricep Dips and Lever Chest Press for bench; DB One-Arm Row for back." },
  { role: "Bodybuilding", text: "Everything else: isolation and conditioning work not tied to any lift's training max." },
];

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

// RIR (and so the converted RPE) can carry more than one decimal place for
// an estimate — round for display, never for the color status, which still
// reads the raw RIR.
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

// The one visual treatment for an actual math formula on the sheet (dark
// pill, light tabular-nums text) — used for every formula shown anywhere,
// in and out of popups, so a formula always reads the same way.
function FormulaPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="self-start text-[12px] font-semibold px-2.5 py-1 rounded-full tabular-nums" style={{ background: "var(--color-surface)", color: "var(--color-text)" }}>
      {children}
    </span>
  );
}

const REFERENCE_COLLAPSED_KEY = "gym-tracker-power-split-sheet-reference-collapsed";

// Every display toggle on this page (Reference collapse + the five hide
// toggles) persists per-device, so the sheet always opens the way the user
// last left it rather than resetting to "show everything" every visit.
function usePersistedToggle(key: string, defaultValue: boolean): [boolean, (value: boolean | ((prev: boolean) => boolean)) => void] {
  const [value, setValue] = useState(() => {
    const stored = localStorage.getItem(key);
    return stored != null ? stored === "1" : defaultValue;
  });
  useEffect(() => {
    localStorage.setItem(key, value ? "1" : "0");
  }, [key, value]);
  return [value, setValue];
}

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
  const [referenceCollapsed, setReferenceCollapsed] = usePersistedToggle(REFERENCE_COLLAPSED_KEY, false);
  const [hideWarmups, setHideWarmups] = usePersistedToggle("gym-tracker-power-split-sheet-hide-warmups", false);
  const [hideAccessories, setHideAccessories] = usePersistedToggle("gym-tracker-power-split-sheet-hide-accessories", false);
  const [hideBodybuilding, setHideBodybuilding] = usePersistedToggle("gym-tracker-power-split-sheet-hide-bodybuilding", false);
  const [hideTM, setHideTM] = usePersistedToggle("gym-tracker-power-split-sheet-hide-tm", false);
  const [hideRPE, setHideRPE] = usePersistedToggle("gym-tracker-power-split-sheet-hide-rpe", false);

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

  const TRAINING_MAX_ROWS = [
    { label: "Bench", half: block.maxes.benchHalf, color: "#5b9bf7" },
    { label: "Squat", half: block.maxes.squatHalf, color: "var(--neon)" },
    { label: "Deadlift", half: block.maxes.deadliftHalf, color: "#e8b84b" },
    { label: "OHP", half: block.maxes.ohpHalf, color: "#a78bfa" },
  ];
  const trueMaxDisplay = (half: number) => toDisplayWeight(Number(formatKg(half)) / 0.9, weightUnit);

  // Accessory/Bodybuilding exercises don't get their own named chip in the
  // split overview below (there can be several per day and they'd crowd
  // it out) — a count bubble per day is how they stay visible there.
  const dayCounts: Record<PsDayId, { accessory: number; bodybuilding: number }> = { 1: { accessory: 0, bodybuilding: 0 }, 2: { accessory: 0, bodybuilding: 0 }, 3: { accessory: 0, bodybuilding: 0 }, 4: { accessory: 0, bodybuilding: 0 } };
  ([1, 2, 3, 4] as PsDayId[]).forEach((d) => {
    for (const ex of week.days[d]) {
      const role = roleForExercise(ex);
      if (role === "Accessory") dayCounts[d].accessory += 1;
      else if (role === "Bodybuilding") dayCounts[d].bodybuilding += 1;
    }
  });

  return (
    <div className="min-h-screen px-4 pb-28 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 flex flex-col">
          <span className="text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Program Sheet
          </span>
          <span
            className="self-start text-[13px] font-bold px-2 py-0.5 rounded-full mt-1"
            style={{ background: "var(--color-surface)", color: "var(--color-accent)" }}
          >
            Block #{block.blockNumber}
          </span>
        </div>
      </div>

      {/* ---- Reference ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col gap-4 animate-gt-rise" style={{ background: "var(--color-neutral-900)" }}>
        <button onClick={() => setReferenceCollapsed((c) => !c)} className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
            <BookOpen size={14} weight="bold" />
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
              <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
                <Barbell size={13} weight="bold" color="var(--color-accent)" />
                Training maxes
                <ChartInfoButton
                  title="Training maxes"
                  description="Set below your true 1-rep max so there's always room to add weight over the block. Every percentage prescribed anywhere in this sheet works off these four numbers."
                  extra={
                    <div className="flex flex-col gap-1.5 mt-1">
                      {TRAINING_MAX_ROWS.map((r) => (
                        <div key={r.label} className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: r.color }} />
                          <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                            {r.label}: <span className="font-semibold" style={{ color: "var(--color-text)" }}>{toDisplayWeight(Number(formatKg(r.half)), weightUnit)}{unitLabel}</span> training max, about {trueMaxDisplay(r.half)}{unitLabel} true 1RM.
                          </span>
                        </div>
                      ))}
                    </div>
                  }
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
                  {TRAINING_MAX_ROWS.map((lift) => (
                    <tr key={lift.label} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                      <td className="py-1 font-medium">
                        <span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5" style={{ background: lift.color }} />
                        {lift.label}
                      </td>
                      <td className="py-1 text-right tabular-nums">{toDisplayWeight(Number(formatKg(lift.half)), weightUnit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
                <Calculator size={13} weight="bold" color="var(--color-accent)" />
                Estimated 1RM formula
                <ChartInfoButton
                  title="Estimated 1RM"
                  description="A true 1-rep max is rarely tested every week, so any set gets converted to one comparable number via the Epley formula."
                  extra={
                    <div className="flex flex-col gap-2 mt-1">
                      <FormulaPill>e1RM = weight × (1 + reps ÷ 30)</FormulaPill>
                      <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                        Example: <span className="font-semibold" style={{ color: "var(--color-accent)" }}>70kg × 5 reps ≈ 82kg e1RM</span>
                      </span>
                    </div>
                  }
                />
              </span>
              <FormulaPill>e1RM = weight × (1 + reps ÷ 30)</FormulaPill>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
                <Gauge size={13} weight="bold" color="var(--color-accent)" />
                RPE Rating
                <ChartInfoButton
                  title="RPE Rating"
                  description="RPE (Rate of Perceived Exertion) is how hard a set felt, 6 to 10. The sheet now shows RPE directly, converted from the RIR (Reps In Reserve) each set is actually prescribed at."
                  extra={
                    <div className="flex flex-col gap-2 mt-1">
                      <FormulaPill>RPE = 10 − RIR</FormulaPill>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: RIR_COLOR.green }} />
                        <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                          2 reps left (RIR 2) is RPE <span className="font-semibold">8</span>, still comfortable.
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: RIR_COLOR.red }} />
                        <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                          Nothing left (RIR 0) is RPE <span className="font-semibold">10</span>, an all-out set.
                        </span>
                      </div>
                    </div>
                  }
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
              <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
                <Percent size={13} weight="bold" color="var(--color-accent)" />
                %1RM → approx rep max
                <ChartInfoButton
                  title="%1RM → rep max"
                  description="A standard strength-training reference: roughly how many reps most lifters can get at a given percentage of their true 1-rep max. A general guide, not a guarantee, since it varies by lift and by lifter."
                  extra={
                    <div className="flex flex-col gap-1.5 mt-1">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: RIR_COLOR.red }} />
                        <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                          90%+ is near-max work, only a rep or two.
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: RIR_COLOR.green }} />
                        <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                          65 to 75% is lighter volume work, more reps per set.
                        </span>
                      </div>
                    </div>
                  }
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
              <span className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: "var(--color-neutral-400)" }}>
                <ListChecks size={13} weight="bold" color="var(--color-accent)" />
                Current split
                <ChartInfoButton
                  title="Current split"
                  description="What each colored role means. The day tables below are tinted with these same five colors."
                  extra={
                    <div className="flex flex-col gap-2 mt-1">
                      {ROLE_EXPLANATIONS.map((r) => {
                        const style = SPLIT_ROLE_STYLE[r.role];
                        return (
                          <div key={r.role} className="flex items-start gap-2">
                            <span
                              className="shrink-0 text-[10px] font-semibold px-2 py-1 rounded-full text-center"
                              style={{ background: style.background, color: style.color, minWidth: 92 }}
                            >
                              {ROLE_LEGEND.find((l) => l.role === r.role)?.label}
                            </span>
                            <span className="text-[12px] leading-snug" style={{ color: "var(--color-neutral-300)" }}>
                              {r.text}
                            </span>
                          </div>
                        );
                      })}
                      <span className="text-[11px] leading-snug mt-0.5" style={{ color: "var(--color-neutral-500)" }}>
                        Main and Top lines almost always continue into backoff sets afterward, at a lighter weight for extra volume once the heavy work is done.
                      </span>
                    </div>
                  }
                />
              </span>
              <div className="flex flex-col gap-2">
                {([1, 2, 3, 4] as PsDayId[]).map((d) => (
                  <div key={d} className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-semibold shrink-0" style={{ color: "var(--color-neutral-500)", width: 34 }}>
                      D{d}
                    </span>
                    {DAY_LINE_ORDER[d].map((lineId) => {
                      const meta = LINE_META[lineId];
                      const style = SPLIT_ROLE_STYLE[meta.role];
                      return (
                        <span key={lineId} className="text-[9px] font-semibold px-2 py-1 rounded-full" style={{ background: style.background, color: style.color }}>
                          {meta.label}
                        </span>
                      );
                    })}
                    {dayCounts[d].accessory > 0 && <CountBubble role="Accessory" count={dayCounts[d].accessory} />}
                    {dayCounts[d].bodybuilding > 0 && <CountBubble role="Bodybuilding" count={dayCounts[d].bodybuilding} />}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2.5 flex-wrap mt-1">
                {ROLE_LEGEND.map((r) => (
                  <span key={r.role} className="flex items-center gap-1 text-[9px]" style={{ color: "var(--color-neutral-400)" }}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: SPLIT_ROLE_STYLE[r.role].background }} />
                    {r.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ---- View controls ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col gap-2 animate-gt-rise" style={{ background: "var(--color-neutral-900)", animationDelay: "0.04s" }}>
        <span className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
          <Sliders size={14} weight="bold" />
          Display options
        </span>
        <div className="flex flex-col -mx-3.5">
          <ControlToggle label="Hide warmup sets" on={hideWarmups} onClick={() => setHideWarmups((v) => !v)} />
          <ControlToggle label="Hide accessory exercises" on={hideAccessories} onClick={() => setHideAccessories((v) => !v)} />
          <ControlToggle label="Hide bodybuilding exercises" on={hideBodybuilding} onClick={() => setHideBodybuilding((v) => !v)} />
          <ControlToggle label="Hide %TM column" on={hideTM} onClick={() => setHideTM((v) => !v)} />
          <ControlToggle label="Hide RPE column" on={hideRPE} onClick={() => setHideRPE((v) => !v)} last />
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
            hideBodybuilding={hideBodybuilding}
            hideTM={hideTM}
            hideRPE={hideRPE}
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

function CountBubble({ role, count }: { role: SplitRole; count: number }) {
  const style = SPLIT_ROLE_STYLE[role];
  return (
    <span
      className="text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center shrink-0"
      style={{ background: style.background, color: style.color }}
      title={`${count} ${ROLE_LEGEND.find((r) => r.role === role)?.label}`}
    >
      {count}
    </span>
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
  role: SplitRole;
  rows: SheetSubRow[];
}

function buildGroups(exercises: PsExerciseBlock[], unit: "kg" | "lbs"): SheetExerciseGroup[] {
  return exercises.map((ex, i) => ({
    key: `${ex.exerciseName}-${ex.lineId}-${i}`,
    exerciseName: abbreviateExerciseName(ex.exerciseName),
    note: ex.note,
    role: roleForExercise(ex),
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
  hideBodybuilding,
  hideTM,
  hideRPE,
}: {
  dayId: PsDayId;
  exercises: PsExerciseBlock[];
  unit: "kg" | "lbs";
  hideWarmups: boolean;
  hideAccessories: boolean;
  hideBodybuilding: boolean;
  hideTM: boolean;
  hideRPE: boolean;
}) {
  const groups = useMemo(() => {
    const all = buildGroups(exercises, unit);
    return all
      .filter((g) => !(hideAccessories && g.role === "Accessory"))
      .filter((g) => !(hideBodybuilding && g.role === "Bodybuilding"))
      .map((g) => ({ ...g, rows: hideWarmups ? g.rows.filter((r) => !r.isWarmup) : g.rows }))
      .filter((g) => g.rows.length > 0);
  }, [exercises, unit, hideWarmups, hideAccessories, hideBodybuilding]);
  if (groups.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5">
        <CalendarBlank size={14} weight="bold" color="var(--color-accent)" />
        <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
          {DAY_LABELS[String(dayId)]}
        </span>
        <ChartInfoButton
          title="Table columns"
          description={`What Sets, Reps, Wt, %TM and RPE mean for each row, in ${unit}.`}
          extra={
            <div className="flex flex-col gap-2 mt-1">
              <FormulaPill>%TM = weight ÷ max × 100</FormulaPill>
              <FormulaPill>RPE = 10 − RIR</FormulaPill>
              <span className="text-[12px] leading-snug" style={{ color: "var(--color-neutral-300)" }}>
                %TM has no training max to measure against for accessory/bodybuilding work, shown as a dash. The number in parentheses after RPE is an{" "}
                <span className="font-semibold" style={{ color: "var(--color-accent)" }}>estimated</span> RPE, recalculated from how far the actual, plate-rounded weight sits from your max.
              </span>
              <div className="flex items-center gap-2.5 flex-wrap">
                {ROLE_LEGEND.map((r) => (
                  <span key={r.role} className="flex items-center gap-1 text-[9px]" style={{ color: "var(--color-neutral-400)" }}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: SPLIT_ROLE_STYLE[r.role].background }} />
                    {r.label}
                  </span>
                ))}
              </div>
            </div>
          }
        />
      </div>
      <div className="overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
        {/* Keyed on the filters: rowSpan'd exercise cells span a variable
            number of rows depending on which are hidden, and patching that
            in place (rather than a clean remount) leaves stale rowSpan
            geometry behind in the browser's table layout, producing
            overlapping/ghosted rows. */}
        <table key={`${hideWarmups}-${hideAccessories}-${hideBodybuilding}-${hideTM}-${hideRPE}`} className="text-[11px]" style={{ borderCollapse: "collapse", minWidth: 400 }}>
          <thead>
            <tr style={{ background: "var(--color-neutral-800)" }}>
              <th className="sticky left-0 text-left font-semibold px-1.5 py-1.5" style={{ background: "var(--color-neutral-800)", minWidth: 64, maxWidth: 64 }}>
                Exercise
              </th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Sets</th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Reps</th>
              <th className="text-center font-semibold px-1 py-1.5 text-[12px]">Wt ({unit})</th>
              {!hideTM && <th className="text-center font-semibold px-1 py-1.5 text-[12px]">%TM</th>}
              {!hideRPE && <th className="text-center font-semibold px-1 py-1.5 text-[12px]">RPE</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((group, groupIndex) => {
              const style = SPLIT_ROLE_STYLE[group.role];
              const nameBg = `color-mix(in oklab, ${style.background} 20%, var(--color-neutral-900))`;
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
                            style={{ background: nameBg, borderLeft: `3px solid ${style.background}`, width: 64, maxWidth: 64 }}
                          >
                            <span className="text-[10px] font-medium leading-[1.2] block break-words">{group.exerciseName}</span>
                            {group.note && (
                              <span className="text-[8.5px] block leading-tight" style={{ color: "var(--color-neutral-500)" }}>
                                ({group.note})
                              </span>
                            )}
                            <span className="text-[8px] font-semibold uppercase tracking-wide block mt-0.5" style={{ color: style.background }}>
                              {ROLE_BADGE_LABEL[group.role]}
                            </span>
                          </td>
                        )}
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums">{row.sets}</td>
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums">{row.reps}</td>
                        <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums">{row.weightDisplay}</td>
                        {!hideTM && (
                          <td className="text-center px-1 py-1.5 text-[13px] font-semibold tabular-nums" style={{ color: "var(--color-neutral-400)" }}>
                            {row.pct != null ? `${Math.round(row.pct)}%` : "—"}
                          </td>
                        )}
                        {!hideRPE && (
                          <td className="text-center px-1 py-1.5 text-[14px] font-bold tabular-nums" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                            {row.rir
                              ? `${round1(10 - row.rir.prescribed)}${row.rir.estimated != null ? ` (${round1(10 - row.rir.estimated)})` : ""}`
                              : "—"}
                          </td>
                        )}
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
