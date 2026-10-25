import { addDayToProgram, applyProgramDayChanges, createCustomProgram, CustomRoutineDay, ResolvedDay, SessionDto } from "../api";

// A user-set name always wins; otherwise fall back to the program day's label,
// then to a generic name for freeform sessions.
export function getWorkoutName(session: Pick<SessionDto, "name" | "programDayLabel">): string {
  return session.name ?? session.programDayLabel ?? "Freeform Workout";
}

// Same override convention as workout sessions: a user-set name always wins,
// otherwise fall back to the logged activity's library name (e.g. "Running").
export function getActivityName(log: { name: string | null; activity: { name: string } }): string {
  return log.name ?? log.activity.name;
}

// Builds a routine day from a session's exercises, using each exercise's
// working sets (excluding warmups) as the target sets — each set keeps its
// own logged reps/weight rather than collapsing to one shared value. Also
// carries over any activities (e.g. a cycling log) logged in the session as
// planned activities for the day, so those aren't dropped on the floor.
export function buildDayFromSession(session: SessionDto, label: string): CustomRoutineDay {
  return {
    label,
    exercises: session.entries.map((entry) => {
      const workingSets = entry.sets.filter((s) => !s.isWarmup);
      const sourceSets = workingSets.length > 0 ? workingSets : entry.sets;
      const sets =
        sourceSets.length > 0
          ? sourceSets.map((s) => ({ targetReps: s.reps, fixedWeight: s.weight }))
          : [{ targetReps: 8, fixedWeight: null }];
      return { exerciseId: entry.exerciseId, sets };
    }),
    activities: session.activityLogs.map((log) => ({ activityId: log.activityId, targetDurationSec: log.durationSec ?? log.targetDurationSec ?? null })),
  };
}

// Builds a brand-new single-day custom routine from a session.
export async function saveSessionAsRoutine(session: SessionDto, name: string, dayLabel = "Day 1") {
  return createCustomProgram({ name, days: [buildDayFromSession(session, dayLabel)] });
}

// Appends a session as a new day onto one or more existing custom routines.
export async function addSessionAsDayToRoutines(session: SessionDto, programIds: string[], label: string) {
  const day = buildDayFromSession(session, label);
  for (const programId of programIds) {
    await addDayToProgram(programId, day);
  }
}

// Overwrites the routine day this session was started from with the
// session's final exercises/sets/activities — any weight/rep/set changed,
// exercise added or removed, or activity logged during the workout becomes
// the new plan for that day, so starting it again shows those numbers.
// Only succeeds server-side if the owning program is a custom routine.
export async function applySessionChangesToDay(session: SessionDto, dayId: string, label: string) {
  return applyProgramDayChanges(dayId, buildDayFromSession(session, label));
}

// True if applying `applySessionChangesToDay` right now would actually
// write something different than what the day already has — gates whether
// "Keep today's changes?" is worth showing at all, instead of appearing
// after every single routine workout even when nothing was touched.
export function dayHasChangedFromSession(session: SessionDto, day: ResolvedDay): boolean {
  const currentIds = new Set(session.entries.map((e) => e.exerciseId));
  const originalIds = new Set(day.slots.map((s) => s.exercise.id));
  if (currentIds.size !== originalIds.size) return true;
  for (const exId of currentIds) if (!originalIds.has(exId)) return true;

  for (const slot of day.slots) {
    const entry = session.entries.find((e) => e.exerciseId === slot.exercise.id);
    if (!entry) return true;
    const workingSets = entry.sets.filter((s) => !s.isWarmup);
    const sourceSets = workingSets.length > 0 ? workingSets : entry.sets;
    const originalSets = slot.sets.filter((s) => !s.isWarmup);
    if (sourceSets.length !== originalSets.length) return true;
    for (let i = 0; i < sourceSets.length; i++) {
      // Matches buildDefaultSetPayloads' own `?? 0` fallback exactly — that's
      // what the entry's sets were actually seeded with at session start
      // (an AMRAP set's null targetReps, or a slot with no resolved weight,
      // both became a real 0 then, not null), so comparing against the raw
      // possibly-null target here would flag every untouched AMRAP/no-weight
      // set as "changed."
      if (sourceSets[i].reps !== (originalSets[i].targetReps ?? 0)) return true;
      if (Math.abs(sourceSets[i].weight - (originalSets[i].resolvedWeight ?? 0)) > 0.01) return true;
    }
  }

  const currentActivityIds = session.activityLogs.map((l) => l.activityId).sort();
  const originalActivityIds = day.activities.map((a) => a.activity.id).sort();
  if (currentActivityIds.length !== originalActivityIds.length) return true;
  for (let i = 0; i < currentActivityIds.length; i++) {
    if (currentActivityIds[i] !== originalActivityIds[i]) return true;
  }

  return false;
}
