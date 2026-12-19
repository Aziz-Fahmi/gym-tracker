import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Barbell, CheckCircle, FileText, Lock } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { Nav } from "../components/Nav";
import { SessionDto } from "../api";
import { applyBodybuildingDeloadWeight, assignBodybuildingWeeks, isBodybuildingDeloadWeek, realCurrentBbWeek } from "../lib/bodybuildingWeeks";
import { startBodybuildingDayWorkout } from "../lib/bodybuildingStart";
import { formatSeconds } from "../lib/sets";
import { getActivityIcon } from "../lib/activityIcons";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";
import { toDisplayWeight, useUserUnits } from "../lib/units";

// Per-week Day view, same role as PowerSplitBlock's "Daily view" — day-tab
// row, exercise list for the selected day, and (self-service only) a
// "Start Day X workout" button. Every week of a block shows the exact same
// template (Bodybuilding has no per-week periodization), so weekNumber here
// is purely for "which week am I logging against" bookkeeping, not a
// different plan.
export default function BodybuildingWeekPage() {
  const { weekNumber: weekNumberParam } = useParams<{ weekNumber: string }>();
  const weekNumber = Number(weekNumberParam) || 1;
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { weightUnit } = useUserUnits();
  const { program, sessions, loading, error: loadError, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();
  const [activeDayIndex, setActiveDayIndex] = useState(0);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;
  const days = program?.weeks[0]?.days ?? [];
  const activeDay = days[activeDayIndex];

  const totalWeeks = program?.blockWeeks ?? null;
  const assignment = useMemo(
    () => (program ? assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id)) : []),
    [program, sessions, days]
  );
  const sessionByDay = assignment.find((w) => w.weekNumber === weekNumber)?.sessionByDay ?? new Map<string, SessionDto>();
  const doneDayIds = new Set(sessionByDay.keys());

  // Same guardrail as PowerSplitBlock's isFutureWeek, but driven by actual
  // completion (assignBodybuildingWeeks) instead of a calendar countdown —
  // a fixed-length block (blockWeeks set) can't be jumped ahead of.
  const realCurrentWeek = realCurrentBbWeek(assignment, totalWeeks);
  const isFutureWeek = totalWeeks != null && weekNumber > realCurrentWeek;
  const isDeload = isBodybuildingDeloadWeek(weekNumber, totalWeeks);

  async function handleStart() {
    if (!program || !activeDay) return;
    setStarting(true);
    setError(null);
    try {
      const session = await startBodybuildingDayWorkout(program, activeDay, isDeload);
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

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
        <button className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
          <Barbell size={14} weight="bold" />
          Daily view
        </button>
        <button
          onClick={() => navigate(`/workout/bodybuilding/week/${weekNumber}/sheet${qs}`, navState)}
          className="flex-1 h-8 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5"
          style={{ color: "var(--color-neutral-400)" }}
        >
          <FileText size={14} weight="bold" />
          Sheet view
        </button>
      </div>

      {(loadError || error) && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {loadError || error}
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
        <>
          <div className="flex justify-center gap-1.5 flex-wrap">
            {days.map((day, i) => {
              const on = i === activeDayIndex;
              const done = doneDayIds.has(day.id);
              return (
                <button
                  key={day.id}
                  onClick={() => setActiveDayIndex(i)}
                  className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold flex items-center gap-1 whitespace-nowrap"
                  style={{
                    border: `1px solid ${on ? "var(--neon)" : done ? "transparent" : "var(--color-neutral-700)"}`,
                    background: on ? "var(--neon)" : done ? "var(--color-neutral-900)" : "transparent",
                    color: on ? "#0a0a0a" : done ? "var(--color-neutral-600)" : "var(--color-text)",
                  }}
                >
                  {done ? <CheckCircle size={12} weight="fill" /> : <Barbell size={12} weight={on ? "bold" : "regular"} />}
                  {day.label || `Day ${day.dayNumber}`}
                </button>
              );
            })}
          </div>

          {activeDay && (
            <div className="flex flex-col gap-2.5">
              {(() => {
                // The template is one week of content repeated for every
                // week of the block — editing it (new weight, swapped
                // exercise) is meant to apply going forward only. A week
                // that's already been logged needs to keep showing what was
                // actually prescribed *then*, not whatever the template
                // currently says, or editing "next week"'s numbers would
                // silently rewrite how a finished week reads. Same
                // live-template-vs-snapshot preference as
                // computeBodybuildingHealth.
                const daySession = sessionByDay.get(activeDay.id);

                return (activeDay.exerciseSlots ?? []).map((slot) => {
                  const entry = daySession?.entries.find((e) => e.exerciseId === slot.exercise?.id);
                  const loggedWorking = entry ? entry.sets.filter((x) => !x.isWarmup).slice().sort((a, b) => a.setNumber - b.setNumber) : [];
                  return (
                    <div key={slot.id} className="rounded-2xl p-3.5 flex flex-col gap-2" style={{ background: "var(--color-neutral-900)" }}>
                      <div className="flex items-center gap-2.5">
                        <span className="w-9 h-9 shrink-0 rounded-full overflow-hidden">
                          <EntityImage name={slot.exercise?.name ?? "Exercise"} imageUrl={slot.exercise?.imageUrl} thumbPath={slot.exercise?.thumbPath} demoImageUrl={slot.exercise?.demoImageUrl} />
                        </span>
                        <div className="flex-1 min-w-0 text-[14px] font-semibold truncate">{slot.exercise?.name ?? "Exercise"}</div>
                      </div>
                      {slot.notes && (
                        <p className="text-xs rounded-xl px-2.5 py-2" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
                          {slot.notes}
                        </p>
                      )}
                      <div className="flex items-center gap-2 px-2.5 text-[10px] font-semibold" style={{ color: "var(--color-neutral-600)" }}>
                        <span className="w-14 shrink-0" />
                        <span className="flex-1">{slot.exercise?.isTimed ? "Time" : "Reps"}</span>
                        <span className="text-right">Weight</span>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {(() => {
                          let workingNumber = 0;
                          return slot.sets.map((set) => {
                            if (!set.isWarmup) workingNumber++;
                            const logged = !set.isWarmup ? loggedWorking[workingNumber - 1] : undefined;
                            const targetReps = logged?.plannedReps ?? set.targetReps;
                            const targetWeight = logged?.plannedWeight ?? applyBodybuildingDeloadWeight(set.fixedWeight, isDeload);
                            return (
                              <div
                                key={set.id}
                                className="flex items-center gap-2 rounded-xl px-2.5 py-2"
                                style={{ background: set.isWarmup ? "transparent" : "var(--color-surface)" }}
                              >
                                <span
                                  className="text-xs w-14 shrink-0 whitespace-nowrap"
                                  style={{ color: set.isWarmup ? "var(--color-accent)" : set.isDropset ? "var(--danger)" : "var(--color-neutral-500)" }}
                                >
                                  {set.isWarmup ? "W" : set.isDropset ? "D" : workingNumber}
                                </span>
                                <span className="flex-1 text-sm font-semibold whitespace-nowrap">
                                  {slot.exercise?.isTimed ? formatSeconds(targetReps ?? 0) : `${targetReps ?? "-"} reps`}
                                  {set.isAmrap ? " (AMRAP)" : ""}
                                </span>
                                <span className="text-xs text-right whitespace-nowrap" style={{ color: "var(--color-neutral-500)" }}>
                                  {targetWeight != null ? `${toDisplayWeight(targetWeight, weightUnit)}${weightUnit}` : "-"}
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  );
                });
              })()}
              {(activeDay.activities ?? []).map((a) => {
                const Icon = getActivityIcon(a.activity);
                return (
                  <div key={a.id} className="rounded-2xl p-3 flex items-center gap-2.5" style={{ background: "var(--color-surface)" }}>
                    <span className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}>
                      <Icon size={16} />
                    </span>
                    <span className="flex-1 text-sm font-semibold">{a.activity.name}</span>
                    {a.targetDurationSec != null && (
                      <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                        {Math.round(a.targetDurationSec / 60)} min
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!isReadOnly && activeDay && isFutureWeek && (
            <div className="w-full h-11 rounded-full flex items-center justify-center gap-2 text-sm font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-500)" }}>
              <Lock size={15} weight="bold" />
              Locked — finish Week {realCurrentWeek} first
            </div>
          )}
          {!isReadOnly && activeDay && !isFutureWeek && (
            <button onClick={handleStart} disabled={starting} className="btn-primary w-full h-11 text-sm flex items-center justify-center gap-2 disabled:opacity-40">
              <Barbell size={16} weight="bold" />
              {starting ? "Starting…" : `Start ${activeDay.label || `Day ${activeDay.dayNumber}`} Workout`}
            </button>
          )}
          {isReadOnly && activeDay && isFutureWeek && (
            <div className="w-full h-11 rounded-full flex items-center justify-center gap-2 text-sm font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-500)" }}>
              <Lock size={15} weight="bold" />
              Locked for {forUserName} — finishes Week {realCurrentWeek} first
            </div>
          )}
          {isReadOnly && activeDay && !isFutureWeek && (
            <div className="w-full h-11 rounded-full flex items-center justify-center gap-2 text-sm font-semibold" style={{ background: "color-mix(in oklab, var(--neon) 15%, transparent)", color: "var(--neon)" }}>
              <CheckCircle size={15} weight="bold" />
              Open — ready for {forUserName} to start
            </div>
          )}
        </>
      )}
    </div>
  );
}
