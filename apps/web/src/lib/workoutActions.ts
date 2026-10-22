import {
  addDayToProgram,
  addEntry,
  addSet,
  createCustomProgram,
  createSession,
  CustomRoutineDay,
  SessionDto,
} from "../api";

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

// Recreates a finished session as a new in-progress one, copying every
// exercise entry and set (weight/reps/warmup/amrap) so the user can repeat
// the workout and tweak it before finishing again.
export async function duplicateSession(session: SessionDto): Promise<SessionDto> {
  const newSession = await createSession({
    programId: session.programId ?? undefined,
    programDayId: session.programDayId ?? undefined,
  });
  for (const entry of session.entries) {
    const newEntry = await addEntry(newSession.id, { exerciseId: entry.exerciseId });
    for (const s of entry.sets) {
      await addSet(newEntry.id, { weight: s.weight, reps: s.reps, isWarmup: s.isWarmup, isAmrap: s.isAmrap });
    }
  }
  return newSession;
}

// Builds a routine day from a session's exercises, using each exercise's
// working sets (excluding warmups) as the target sets — each set keeps its
// own logged reps/weight rather than collapsing to one shared value.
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
  };
}

// Builds a brand-new single-day custom routine from a session.
export async function saveSessionAsRoutine(session: SessionDto, name: string) {
  return createCustomProgram({ name, days: [buildDayFromSession(session, "Day 1")] });
}

// Appends a session as a new day onto one or more existing custom routines.
export async function addSessionAsDayToRoutines(session: SessionDto, programIds: string[], label: string) {
  const day = buildDayFromSession(session, label);
  for (const programId of programIds) {
    await addDayToProgram(programId, day);
  }
}
