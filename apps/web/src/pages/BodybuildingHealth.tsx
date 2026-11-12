import { useMemo } from "react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { BbExerciseHealth, computeBodybuildingHealth } from "../lib/bodybuildingHealth";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";
import { toDisplayWeight, useUserUnits } from "../lib/units";

const STATUS_LABEL: Record<BbExerciseHealth["status"], string> = {
  green: "On track",
  yellow: "Falling behind",
  red: "Struggling",
  unknown: "Not started",
};
const STATUS_COLOR: Record<BbExerciseHealth["status"], string> = {
  green: "var(--neon)",
  yellow: "#e8b339",
  red: "var(--danger)",
  unknown: "var(--color-neutral-500)",
};

// Coach-facing completion snapshot for a Bodybuilding plan, same role as
// PowerSplitHealth but against a flat template instead of %TM-periodized
// weeks: for each exercise, how many of its expected non-warmup sets (so
// far, across elapsed weeks) were actually logged. See
// lib/bodybuildingHealth.ts for the compliance math.
export default function BodybuildingHealthPage() {
  const hasFloatingBar = useActiveWorkoutBar();
  const { weightUnit } = useUserUnits();
  const { program, sessions, loading, error, forUserId, forUserName } = useBodybuildingPlan();

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const health = useMemo(() => (program ? computeBodybuildingHealth(program, sessions) : []), [program, sessions]);
  const anyStruggling = health.some((h) => h.status === "red");

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={program?.blockWeeks != null ? `/workout/bodybuilding/weeks${qs}` : `/workout/bodybuilding${qs}`} />
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Bodybuilding
          </span>
          <span className="text-xl font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
            Block Health
          </span>
        </div>
      </div>

      {forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Viewing {forUserName}'s plan — read-only
        </div>
      )}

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
      ) : health.length === 0 ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Nothing to show yet.
        </p>
      ) : (
        <>
          {anyStruggling && (
            <div className="rounded-xl px-3.5 py-2.5 text-xs font-semibold" style={{ background: "color-mix(in oklab, var(--danger) 16%, var(--color-neutral-900))", color: "var(--danger)" }}>
              One or more exercises are falling well behind their expected sets.
            </div>
          )}
          <div className="flex flex-col gap-2.5">
            {health.map((h) => (
              <ExerciseHealthCard key={h.exerciseId} health={h} weightUnit={weightUnit} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ExerciseHealthCard({ health, weightUnit }: { health: BbExerciseHealth; weightUnit: "kg" | "lbs" }) {
  const pct = health.completionRate != null ? Math.round(health.completionRate * 100) : null;
  const recentTop = [...health.weeks].reverse().find((w) => w.topWeightKg != null);

  return (
    <div className="rounded-2xl p-3.5 flex flex-col gap-2.5" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold truncate">{health.exerciseName}</span>
        <span
          className="shrink-0 text-[11px] font-semibold px-2 py-1 rounded-full"
          style={{ background: `color-mix(in oklab, ${STATUS_COLOR[health.status]} 18%, transparent)`, color: STATUS_COLOR[health.status] }}
        >
          {STATUS_LABEL[health.status]}
        </span>
      </div>

      {pct != null ? (
        <>
          <div className="flex items-center justify-between text-xs" style={{ color: "var(--color-neutral-500)" }}>
            <span>
              {health.metSets}/{health.totalSets} sets logged
            </span>
            <span>{pct}%</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-neutral-800)" }}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: STATUS_COLOR[health.status] }} />
          </div>
        </>
      ) : (
        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          Too early to tell — check back after a week or two.
        </span>
      )}

      {recentTop && (
        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          Most recent top set: week {recentTop.weekNumber} · {toDisplayWeight(recentTop.topWeightKg!, weightUnit)}
          {weightUnit}
        </span>
      )}
    </div>
  );
}
