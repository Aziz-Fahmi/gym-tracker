import { Barbell, BookOpen, CaretDown, Calculator, Gauge, ListChecks, Percent } from "@phosphor-icons/react";
import { formatKg } from "@gym-tracker/shared";
import { toDisplayWeight, WeightUnit } from "../lib/units";
import {
  DAY_LINE_ORDER,
  LINE_META,
  RIR_COLOR,
  roleForExercise,
  ROLE_LEGEND,
  SPLIT_ROLE_STYLE,
  SplitRole,
} from "../lib/powerSplitDisplay";
import { ChartInfoButton } from "./ChartInfo";
import { PsDayId, PsExerciseBlock, PsMaxes } from "../api";

// Shared by PowerSplitSheet (full-week view) and PowerSplitBlock (one-day
// view) — same collapsible "Reference" card in both, so a lifter sees the
// identical training-max/RPE/%1RM/role legend no matter which view they're
// reading the program from. Collapse state is the caller's own
// usePersistedToggle (each view remembers its own open/closed independently)
// — this component is purely presentational.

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

const ROLE_EXPLANATIONS: { role: SplitRole; text: string }[] = [
  { role: "Main", text: "That lift's standard work for the week, at moderate weight for more reps." },
  { role: "Top", text: "A heavier top single/ramp later in the week, lower reps at a higher percentage than the main work day." },
  { role: "PracticeBench", text: "Other bench variations using the same training max without being the main or top set, such as Paused Bench and Close-Grip Bench." },
  { role: "Accessory", text: "Tied to a lift without driving its training max: Leg Extension for squat; Incline Bench Press, DB Bench Press, Weighted Tricep Dips and Lever Chest Press for bench; DB One-Arm Row for back." },
  { role: "Bodybuilding", text: "Everything else: isolation and conditioning work not tied to any lift's training max." },
];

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

export function PowerSplitReference({
  maxes,
  weightUnit,
  days,
  collapsed,
  onToggleCollapsed,
  skipEntrance = false,
}: {
  maxes: PsMaxes;
  weightUnit: WeightUnit;
  // Whole week's days, not just the one currently open — the "Current
  // split" section below shows all 4 days' line-up regardless of which one
  // the caller is otherwise displaying.
  days: Record<PsDayId, PsExerciseBlock[]>;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  skipEntrance?: boolean;
}) {
  const unitLabel = weightUnit === "lbs" ? "LB" : "KG";
  // OHP isn't a tracked main lift anymore (see powerSplitDisplay.ts's
  // NAMED_ACCESSORIES) — its training max still exists (kept for the
  // strength-rank stat and the OHP exercise's starting weight) but no
  // percentage prescribed anywhere in this sheet works off it, so it
  // doesn't belong in this table alongside the three that do.
  const TRAINING_MAX_ROWS = [
    { label: "Bench", half: maxes.benchHalf, color: "#5b9bf7" },
    { label: "Squat", half: maxes.squatHalf, color: "var(--neon)" },
    { label: "Deadlift", half: maxes.deadliftHalf, color: "#e8b84b" },
  ];
  const trueMaxDisplay = (half: number) => toDisplayWeight(Number(formatKg(half)) / 0.9, weightUnit);

  // Accessory/Bodybuilding exercises don't get their own named chip in the
  // split overview below (there can be several per day and they'd crowd it
  // out) — a count bubble per day is how they stay visible there.
  const dayCounts: Record<PsDayId, { accessory: number; bodybuilding: number }> = {
    1: { accessory: 0, bodybuilding: 0 },
    2: { accessory: 0, bodybuilding: 0 },
    3: { accessory: 0, bodybuilding: 0 },
    4: { accessory: 0, bodybuilding: 0 },
  };
  ([1, 2, 3, 4] as PsDayId[]).forEach((d) => {
    for (const ex of days[d] ?? []) {
      const role = roleForExercise(ex);
      if (role === "Accessory") dayCounts[d].accessory += 1;
      else if (role === "Bodybuilding") dayCounts[d].bodybuilding += 1;
    }
  });

  return (
    <div className={`rounded-2xl p-3.5 flex flex-col${skipEntrance ? "" : " animate-gt-rise"}`} style={{ background: "var(--color-neutral-900)", gap: collapsed ? 0 : "1rem" }}>
      <button onClick={onToggleCollapsed} className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "var(--color-accent)" }}>
          <BookOpen size={14} weight="bold" />
          Reference
        </span>
        <CaretDown
          size={14}
          weight="bold"
          color="var(--color-neutral-500)"
          style={{ transform: collapsed ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.25s ease" }}
        />
      </button>

      <div
        style={{
          display: "grid",
          gridTemplateRows: collapsed ? "0fr" : "1fr",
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
                description="Set below your true 1-rep max so there's always room to add weight over the block. Every percentage prescribed anywhere in this sheet works off these three numbers."
                extra={
                  <div className="flex flex-col gap-1.5 mt-1">
                    {TRAINING_MAX_ROWS.map((r) => (
                      <div key={r.label} className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: r.color }} />
                        <span className="text-[12px]" style={{ color: "var(--color-neutral-300)" }}>
                          {r.label}:{" "}
                          <span className="font-semibold" style={{ color: "var(--color-text)" }}>
                            {toDisplayWeight(Number(formatKg(r.half)), weightUnit)}
                            {unitLabel}
                          </span>{" "}
                          training max, about {trueMaxDisplay(r.half)}
                          {unitLabel} true 1RM.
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
                      Example:{" "}
                      <span className="font-semibold" style={{ color: "var(--color-accent)" }}>
                        70kg × 5 reps ≈ 82kg e1RM
                      </span>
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
                description="RPE (Rate of Perceived Exertion) is how hard a set felt, 6 to 10. Shown directly, converted from the RIR (Reps In Reserve) each set is actually prescribed at."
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
                description="What each colored role means. The day tables are tinted with these same five colors."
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
  );
}
