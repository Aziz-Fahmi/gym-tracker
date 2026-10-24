import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { Info, Lock, Moon, TrendUp } from "@phosphor-icons/react";
import { formatKg, rirStatus } from "@gym-tracker/shared";
import { kgToLbs } from "../lib/units";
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

// The program's day/lift structure is fixed by the engine (see PowerSplitBlock.tsx's
// own LIFTS const + the PsLineId union) - not derived per block, since every
// block follows the same split. "Main" = that lift's heaviest work sets for
// the week, "Top" = a top single/ramp later in the week, "Accessory" = a
// variation exercise tied to that lift but not driving its own e1RM.
const SPLIT_GRID: Record<PsLiftId, Partial<Record<PsDayId, "Main" | "Top" | "Accessory">>> = {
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
const SPLIT_ROLE_STYLE: Record<"Main" | "Top" | "Accessory", { background: string; color: string }> = {
  Main: { background: "var(--neon)", color: "#0a0a0a" },
  Top: { background: "#e8b84b", color: "#0a0a0a" },
  Accessory: { background: "var(--color-neutral-700)", color: "var(--color-text)" },
};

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

  const [block, setBlock] = useState<PsBlock | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weekNumber, setWeekNumber] = useState<number | null>(requestedWeek);
  const [openRowKey, setOpenRowKey] = useState<string | null>(null);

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

      {/* ---- Reference ---- */}
      <div className="rounded-2xl p-3.5 flex flex-col gap-4" style={{ background: "var(--color-neutral-900)" }}>
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
          Reference
        </span>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            Training maxes
          </span>
          <table className="text-[12px]" style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr style={{ color: "var(--color-neutral-500)" }}>
                <th className="text-left font-semibold pb-1" />
                <th className="text-right font-semibold pb-1">LB</th>
                <th className="text-right font-semibold pb-1">KG</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Bench", half: block.maxes.benchHalf },
                { label: "Squat", half: block.maxes.squatHalf },
                { label: "Deadlift", half: block.maxes.deadliftHalf },
                { label: "OHP", half: block.maxes.ohpHalf },
              ].map((lift) => {
                const kg = Number(formatKg(lift.half));
                return (
                  <tr key={lift.label} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                    <td className="py-1 font-medium">{lift.label}</td>
                    <td className="py-1 text-right tabular-nums">{Math.round(kgToLbs(kg))}</td>
                    <td className="py-1 text-right tabular-nums">{formatKg(lift.half)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
            RPE Rating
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

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold" style={{ color: "var(--color-neutral-400)" }}>
            Recommended split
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

      {/* ---- Week switcher ---- */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
        {nonDeloadWeeks.map((w) => (
          <WeekChip key={w.weekNumber} label={`W${w.weekNumber}`} locked={w.locked} active={w.weekNumber === weekNumber} onClick={() => setWeekNumber(w.weekNumber)} />
        ))}
        <WeekChip label="Deload" deload locked={deloadWeek.locked} active={deloadWeek.weekNumber === weekNumber} onClick={() => setWeekNumber(deloadWeek.weekNumber)} />
      </div>

      {/* ---- Per-day spreadsheet tables for the selected week ---- */}
      {([1, 2, 3, 4] as PsDayId[]).map((dayId) => (
        <DayTable key={dayId} dayId={dayId} exercises={week.days[dayId]} openRowKey={openRowKey} setOpenRowKey={setOpenRowKey} />
      ))}
    </div>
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

interface SheetRow {
  key: string;
  exerciseName: string;
  note?: string;
  sets: number;
  reps: string;
  weightKg: string;
  rir: { prescribed: number; estimated: number | null } | null;
  volumeKg: number;
  calc: string;
}

function buildRows(exercises: PsExerciseBlock[]): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const ex of exercises) {
    for (const g of ex.groups) {
      const kg = Number(formatKg(g.weightHalf));
      rows.push({
        key: `${ex.exerciseName}-${ex.lineId}-${g.key}`,
        exerciseName: ex.exerciseName,
        note: ex.note,
        sets: g.sets,
        reps: `${g.reps}${g.repRangeMax ? `-${g.repRangeMax}` : ""}${g.isAmrap ? "+" : ""}`,
        weightKg: formatKg(g.weightHalf),
        rir: g.prescribedRir != null ? { prescribed: g.prescribedRir, estimated: g.estimatedRir } : null,
        volumeKg: Math.round(kg * g.sets * g.reps),
        calc: [g.calcChain, g.flatNote, g.staggeredNote].filter(Boolean).join(" · "),
      });
    }
  }
  return rows;
}

function DayTable({
  dayId,
  exercises,
  openRowKey,
  setOpenRowKey,
}: {
  dayId: PsDayId;
  exercises: PsExerciseBlock[];
  openRowKey: string | null;
  setOpenRowKey: (key: string | null) => void;
}) {
  const rows = useMemo(() => buildRows(exercises), [exercises]);
  if (rows.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-0.5">
        <span className="text-sm font-semibold" style={{ color: "var(--color-accent)" }}>
          {DAY_LABELS[String(dayId)]}
        </span>
        <ChartInfoButton
          title="Table columns"
          description="Sets x Reps is how many times to repeat that weight. Weight is in kg. RIR is Reps In Reserve the set is programmed for ('est' is a rough estimate from how far today's weight is below your max). Volume is weight x reps x sets, a rough measure of total work done on that line. Tap the (i) on a row for exactly how its weight was calculated."
        />
      </div>
      <div className="overflow-x-auto rounded-2xl" style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}>
        <table className="text-[11px]" style={{ borderCollapse: "collapse", minWidth: 480 }}>
          <thead>
            <tr style={{ background: "var(--color-neutral-800)" }}>
              <th className="sticky left-0 text-left font-semibold px-2.5 py-1.5" style={{ background: "var(--color-neutral-800)", minWidth: 150 }}>
                Exercise
              </th>
              <th className="text-center font-semibold px-1.5 py-1.5">Sets</th>
              <th className="text-center font-semibold px-1.5 py-1.5">Reps</th>
              <th className="text-center font-semibold px-1.5 py-1.5">Weight (kg)</th>
              <th className="text-center font-semibold px-1.5 py-1.5">RIR</th>
              <th className="text-center font-semibold px-1.5 py-1.5">Volume</th>
              <th className="text-center font-semibold px-1.5 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const status = row.rir?.estimated != null ? rirStatus(row.rir.estimated) : null;
              const open = openRowKey === row.key;
              return (
                <Fragment key={row.key}>
                  <tr style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                    <td className="sticky left-0 px-2.5 py-1.5 font-medium" style={{ background: "var(--color-neutral-900)" }}>
                      {row.exerciseName}
                      {row.note && (
                        <span className="ml-1 font-normal" style={{ color: "var(--color-neutral-500)" }}>
                          ({row.note})
                        </span>
                      )}
                    </td>
                    <td className="text-center px-1.5 py-1.5 tabular-nums">{row.sets}</td>
                    <td className="text-center px-1.5 py-1.5 tabular-nums">{row.reps}</td>
                    <td className="text-center px-1.5 py-1.5 tabular-nums font-semibold">{row.weightKg}</td>
                    <td className="text-center px-1.5 py-1.5 tabular-nums font-semibold" style={{ color: status ? RIR_COLOR[status] : "var(--color-neutral-500)" }}>
                      {row.rir ? `${row.rir.prescribed}${row.rir.estimated != null ? ` (${row.rir.estimated})` : ""}` : "—"}
                    </td>
                    <td className="text-center px-1.5 py-1.5 tabular-nums">{row.volumeKg || "—"}</td>
                    <td className="text-center px-1.5 py-1.5">
                      <button
                        onClick={() => setOpenRowKey(open ? null : row.key)}
                        aria-label="Show calculation"
                        className="w-5 h-5 rounded-full flex items-center justify-center"
                        style={{ color: "var(--color-neutral-600)" }}
                      >
                        <Info size={12} />
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr style={{ borderTop: "1px dashed var(--color-neutral-800)" }}>
                      <td colSpan={7} className="px-2.5 py-1.5" style={{ color: "var(--color-neutral-500)" }}>
                        {row.calc}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
