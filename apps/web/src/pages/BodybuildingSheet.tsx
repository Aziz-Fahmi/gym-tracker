import { useNavigate, useParams } from "react-router-dom";
import { Barbell, FileText } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { ProgramDetail } from "../api";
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
  const { program, loading, error, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;
  const days = program?.weeks[0]?.days ?? [];

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={`/workout/bodybuilding/week/${weekNumber}${qs}`} />
        <div className="flex-1 flex items-center gap-1.5 text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {program?.blockWeeks != null ? `Week ${weekNumber}` : program?.name ?? "Plan"}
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
          {days.map((day) => (
            <DayTable key={day.id} label={day.label || `Day ${day.dayNumber}`} slots={day.exerciseSlots ?? []} weightUnit={weightUnit} />
          ))}
        </div>
      )}
    </div>
  );
}

function DayTable({
  label,
  slots,
  weightUnit,
}: {
  label: string;
  slots: DaySlots;
  weightUnit: "kg" | "lbs";
}) {
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)" }}>
      <div className="px-3.5 py-2.5 text-sm font-semibold" style={{ background: "var(--color-neutral-900)" }}>
        {label}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr style={{ color: "var(--color-neutral-500)" }}>
            <th className="text-left font-medium px-3.5 py-2">Exercise</th>
            <th className="text-center font-medium px-2 py-2">Set</th>
            <th className="text-center font-medium px-2 py-2">Reps</th>
            <th className="text-center font-medium px-2 py-2">Weight</th>
          </tr>
        </thead>
        <tbody>
          {(slots ?? []).map((slot) => {
            let workingNumber = 0;
            return slot.sets.map((set, i) => {
              if (!set.isWarmup) workingNumber++;
              return (
                <tr key={set.id} style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                  {i === 0 ? (
                    <td className="px-3.5 py-2 font-medium truncate max-w-[120px]" rowSpan={slot.sets.length}>
                      {slot.exercise?.name ?? "Exercise"}
                    </td>
                  ) : null}
                  <td className="text-center px-2 py-2" style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-neutral-400)" }}>
                    {set.isWarmup ? "W" : set.isDropset ? "D" : workingNumber}
                  </td>
                  <td className="text-center px-2 py-2">
                    {set.targetReps ?? "-"}
                    {set.isAmrap ? " (AMRAP)" : ""}
                  </td>
                  <td className="text-center px-2 py-2">{set.fixedWeight != null ? `${toDisplayWeight(set.fixedWeight, weightUnit)}${weightUnit}` : "-"}</td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
    </div>
  );
}
