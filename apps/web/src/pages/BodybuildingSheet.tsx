import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Barbell, FileText } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { ProgramDetail, SessionDto } from "../api";
import { applyBodybuildingDeloadWeight, assignBodybuildingWeeks, isBodybuildingDeloadWeek } from "../lib/bodybuildingWeeks";
import { formatSeconds } from "../lib/sets";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";
import { toDisplayWeight, useUserUnits } from "../lib/units";

type DaySlots = ProgramDetail["weeks"][number]["days"][number]["exerciseSlots"];

// Read-only spreadsheet rendering of the same per-week template the Day view
// shows — same role as PowerSplitSheet, just without %TM/RPE columns since
// Bodybuilding sets are literal reps/weight, not resolved against a training
// max. One table per day, every exercise's sets listed in order.
export default function BodybuildingSheetPage() {
  const { weekNumber: weekNumberParam } = useParams<{ weekNumber: string }>();
  const weekNumber = Number(weekNumberParam) || 1;
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { weightUnit } = useUserUnits();
  const { program, sessions, loading, error, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;
  const days = program?.weeks[0]?.days ?? [];

  const assignment = useMemo(
    () => (program ? assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id)) : []),
    [program, sessions, days]
  );
  const sessionByDay = assignment.find((w) => w.weekNumber === weekNumber)?.sessionByDay ?? new Map<string, SessionDto>();
  const isDeload = isBodybuildingDeloadWeek(weekNumber, program?.blockWeeks ?? null);

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={`/workout/bodybuilding/week/${weekNumber}${qs}`} />
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Bodybuilding
          </span>
          <span className="text-xl font-semibold truncate flex items-center gap-2" style={{ fontFamily: "var(--font-display)" }}>
            {program?.blockWeeks != null ? `Week ${weekNumber}` : program?.name ?? "Plan"}
            {isDeload && (
              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full" style={{ background: "color-mix(in oklab, var(--color-accent) 20%, transparent)", color: "var(--color-accent)" }}>
                Deload
              </span>
            )}
          </span>
        </div>
      </div>

      {isReadOnly && forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Viewing {forUserName}'s plan — read-only
        </div>
      )}

      <div className="flex items-center gap-1 p-1 rounded-full" style={{ background: "var(--color-neutral-900)" }}>
        <button
          onClick={() => navigate(`/workout/bodybuilding/week/${weekNumber}${qs}`, navState)}
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <Barbell size={14} weight="bold" />
          Daily view
        </button>
        <button className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
          <FileText size={14} weight="bold" />
          Sheet view
        </button>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : !program ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          No plan assigned.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {days.map((day) => {
            const daySession = sessionByDay.get(day.id);
            return (
              <DayTable key={day.id} label={day.label || `Day ${day.dayNumber}`} slots={day.exerciseSlots ?? []} weightUnit={weightUnit} daySession={daySession} isDeload={isDeload} />
            );
          })}
        </div>
      )}
    </div>
  );
}

function DayTable({
  label,
  slots,
  weightUnit,
  daySession,
  isDeload,
}: {
  label: string;
  slots: DaySlots;
  weightUnit: "kg" | "lbs";
  // Same live-template-vs-snapshot preference as BodybuildingWeek's Daily
  // view and computeBodybuildingHealth — once a week is logged, this sheet
  // should keep showing what was actually prescribed then, not whatever the
  // template says now.
  daySession?: SessionDto;
  isDeload: boolean;
}) {
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)" }}>
      <div className="px-3.5 py-2.5 text-sm font-semibold" style={{ background: "var(--color-neutral-900)" }}>
        {label}
      </div>
      <table className="w-full text-xs" style={{ tableLayout: "fixed" }}>
        <colgroup>
          <col style={{ width: "40%" }} />
          <col style={{ width: "18%" }} />
          <col style={{ width: "22%" }} />
          <col style={{ width: "20%" }} />
        </colgroup>
        <thead>
          <tr style={{ color: "var(--color-neutral-500)" }}>
            <th className="text-left font-medium px-2.5 py-2">Exercise</th>
            <th className="text-center font-medium px-1 py-2">Set</th>
            <th className="text-center font-medium px-1 py-2">Reps</th>
            <th className="text-center font-medium px-1 py-2">Weight</th>
          </tr>
        </thead>
        <tbody>
          {(slots ?? []).map((slot) => {
            let workingNumber = 0;
            const entry = daySession?.entries.find((e) => e.exerciseId === slot.exercise?.id);
            const loggedWorking = entry ? entry.sets.filter((x) => !x.isWarmup).slice().sort((a, b) => a.setNumber - b.setNumber) : [];
            return slot.sets.map((set, i) => {
              if (!set.isWarmup) workingNumber++;
              const logged = !set.isWarmup ? loggedWorking[workingNumber - 1] : undefined;
              const targetReps = logged?.plannedReps ?? set.targetReps;
              const targetWeight = logged?.plannedWeight ?? applyBodybuildingDeloadWeight(set.fixedWeight, isDeload);
              return (
                <tr key={set.id} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                  {i === 0 ? (
                    <td className="px-2.5 py-2 font-medium leading-tight" style={{ wordBreak: "break-word" }} rowSpan={slot.sets.length}>
                      {slot.exercise?.name ?? "Exercise"}
                    </td>
                  ) : null}
                  <td className="text-center px-1 py-2" style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-neutral-400)" }}>
                    {set.isWarmup ? "W" : set.isDropset ? "D" : workingNumber}
                  </td>
                  <td className="text-center px-1 py-2">
                    {slot.exercise?.isTimed ? formatSeconds(targetReps ?? 0) : (targetReps ?? "-")}
                    {set.isAmrap ? " (AMRAP)" : ""}
                  </td>
                  <td className="text-center px-1 py-2">{targetWeight != null ? `${toDisplayWeight(targetWeight, weightUnit)}${weightUnit}` : "-"}</td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
    </div>
  );
}
