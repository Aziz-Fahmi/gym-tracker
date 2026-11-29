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

// The `#` is optional so this still matches sessions created before the
// generators dropped it from the name (see PowerSplitBlock/Weeks/Sheet and
// powerSplitStart.ts) — old stored names keep their "Block #N", new ones are
// "Block N", both parse the same way.
const DAY_BLOCK_WEEK_RE = /^Day (\d+) — Block #?(\d+), Week (\d+)$/;

// Power Split sessions get an auto-generated "Day X — Block Y, Week Z" name
// that reads as one run-on string and wraps awkwardly mid-phrase in a narrow
// card. Splitting it back into its three parts is purely a display concern,
// not worth a schema change, so this just re-parses the stored name. Returns
// null for anything that doesn't match (custom routine names, freeform
// workouts) so callers fall back to plain text.
export function parseDayBlockWeek(name: string): [string, string, string] | null {
  const m = name.match(DAY_BLOCK_WEEK_RE);
  if (!m) return null;
  return [`Day ${m[1]}`, `Block ${m[2]}`, `Week ${m[3]}`];
}

// A custom-routine session with no user-set name falls back to the server's
// "ProgramName - DayLabel" string (see sessions.ts's attachProgramDayLabels),
// which already carries the routine's own name — split it back into
// [splitName, dayName] for the same stacked hierarchy display Power Split
// sessions get. Only applies when the name truly is that generated fallback
// (session.name is null); splitting on " - " in an arbitrary user-typed name
// would misfire on text that just happens to contain it.
export function parseSplitAndDay(session: Pick<SessionDto, "name" | "programDayLabel">): [string, string] | null {
  if (session.name != null || !session.programDayLabel) return null;
  const idx = session.programDayLabel.indexOf(" - ");
  if (idx === -1) return null;
  return [session.programDayLabel.slice(0, idx), session.programDayLabel.slice(idx + 3)];
}

// Builds a routine day from a session's exercises, using each exercise's
// logged sets — in the session's own order, warmups included — as the
// target sets, each keeping its own reps/weight/isWarmup rather than
// collapsing to one shared value. This is also what makes applying session
// changes to a day carry forward a reordered exercise list and a changed
// warmup count, not just working-set weights/reps. Also carries over any
// activities (e.g. a cycling log) logged in the session as planned
// activities for the day, so those aren't dropped on the floor.
// `keepPlannedActivities` carries forward planned activities the user never
// started this time (so they have no activityLogs entry) but also never
// explicitly discarded — without it, applying session changes to a routine
// day would silently drop any activity the user simply hadn't gotten to yet.
export function buildDayFromSession(
  session: SessionDto,
  label: string,
  keepPlannedActivities: { activityId: string; targetDurationSec: number | null }[] = []
): CustomRoutineDay {
  const loggedActivityIds = new Set(session.activityLogs.map((log) => log.activityId));
  return {
    label,
    exercises: session.entries.map((entry) => {
      const sets =
        entry.sets.length > 0
          ? entry.sets.map((s) => ({ targetReps: s.reps, fixedWeight: s.weight, isWarmup: s.isWarmup }))
          : [{ targetReps: 8, fixedWeight: null }];
      return { exerciseId: entry.exerciseId, sets };
    }),
    activities: [
      ...session.activityLogs.map((log) => ({ activityId: log.activityId, targetDurationSec: log.durationSec ?? log.targetDurationSec ?? null })),
      ...keepPlannedActivities.filter((a) => !loggedActivityIds.has(a.activityId)),
    ],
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
export async function applySessionChangesToDay(session: SessionDto, dayId: string, label: string, day: ResolvedDay, removedActivityIds: string[] = []) {
  const keepPlannedActivities = day.activities
    .filter((a) => !removedActivityIds.includes(a.activity.id))
    .map((a) => ({ activityId: a.activity.id, targetDurationSec: a.targetDurationSec }));
  return applyProgramDayChanges(dayId, buildDayFromSession(session, label, keepPlannedActivities));
}

export interface DayChangeSetDiff {
  setNumber: number;
  before: { weight: number; reps: number };
  after: { weight: number; reps: number };
}

export interface DayChangeExerciseDiff {
  exerciseId: string;
  name: string;
  kind: "added" | "removed" | "changed";
  sets: DayChangeSetDiff[]; // populated only for "changed" — the sets that actually differ
  // Carried along so the review screen can show the exercise's own picture
  // next to the diff instead of just a name — same fields EntityImage uses.
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
}

export interface DayChangeActivityDiff {
  activityId: string;
  name: string;
  icon: string | null; // getActivityIcon's lookup key
  kind: "added" | "removed";
}

export interface DayChangeWarmupDiff {
  exerciseId: string;
  name: string;
  plannedCount: number;
  loggedCount: number;
  imageUrl: string | null;
  thumbPath: string | null;
  demoImageUrl: string | null;
}

// One diff for the whole day, not per exercise — "reorder" is a single
// change to the list, same as Power Split's equivalent.
export interface DayChangeOrderDiff {
  fromOrder: string[]; // exercise names, in the day's planned order
  toOrder: string[]; // exercise names, in the session's logged order
}

export interface DayChanges {
  exercises: DayChangeExerciseDiff[];
  activities: DayChangeActivityDiff[];
  warmups: DayChangeWarmupDiff[];
  order: DayChangeOrderDiff | null;
}

// Structured diff between the session's current state and the routine day
// it was started from — same comparison `applySessionChangesToDay` would
// act on, just broken out per exercise/set so the "Keep today's changes?"
// review can actually show what changed (before -> after) instead of a
// blind yes/no, and so an unexpected "changed" can be seen and diagnosed
// instead of just trusted.
export function getDayChanges(
  session: SessionDto,
  day: ResolvedDay,
  removedActivityIds: string[] = [],
  pendingActivities: { activityId: string; name: string; icon: string | null }[] = []
): DayChanges {
  const entryByExerciseId = new Map(session.entries.map((e) => [e.exerciseId, e]));
  const originalByExerciseId = new Map(day.slots.map((s) => [s.exercise.id, s]));
  const exercises: DayChangeExerciseDiff[] = [];
  const warmups: DayChangeWarmupDiff[] = [];

  for (const entry of session.entries) {
    if (!originalByExerciseId.has(entry.exerciseId)) {
      exercises.push({
        exerciseId: entry.exerciseId,
        name: entry.exercise.name,
        kind: "added",
        sets: [],
        imageUrl: entry.exercise.imageUrl,
        thumbPath: entry.exercise.thumbPath,
        demoImageUrl: entry.exercise.demoImageUrl,
      });
    }
  }

  for (const slot of day.slots) {
    const entry = entryByExerciseId.get(slot.exercise.id);
    if (!entry) {
      exercises.push({
        exerciseId: slot.exercise.id,
        name: slot.exercise.name,
        kind: "removed",
        sets: [],
        imageUrl: slot.exercise.imageUrl,
        thumbPath: slot.exercise.thumbPath,
        demoImageUrl: slot.exercise.demoImageUrl,
      });
      continue;
    }
    const workingSets = entry.sets.filter((s) => !s.isWarmup);
    const sourceSets = workingSets.length > 0 ? workingSets : entry.sets;
    const originalSets = slot.sets.filter((s) => !s.isWarmup);
    const setDiffs: DayChangeSetDiff[] = [];
    const len = Math.max(sourceSets.length, originalSets.length);
    for (let i = 0; i < len; i++) {
      const after = sourceSets[i] ? { weight: sourceSets[i].weight, reps: sourceSets[i].reps } : { weight: 0, reps: 0 };
      // Matches buildDefaultSetPayloads' own `?? 0` fallback exactly — that's
      // what the entry's sets were actually seeded with at session start (an
      // AMRAP set's null targetReps, or a slot with no resolved weight, both
      // became a real 0 then, not null), so comparing against the raw
      // possibly-null target would flag every untouched AMRAP/no-weight set.
      const before = { weight: originalSets[i]?.resolvedWeight ?? 0, reps: originalSets[i]?.targetReps ?? 0 };
      if (after.reps !== before.reps || Math.abs(after.weight - before.weight) > 0.01) {
        setDiffs.push({ setNumber: i + 1, before, after });
      }
    }
    if (setDiffs.length > 0) {
      exercises.push({
        exerciseId: slot.exercise.id,
        name: slot.exercise.name,
        kind: "changed",
        sets: setDiffs,
        imageUrl: slot.exercise.imageUrl,
        thumbPath: slot.exercise.thumbPath,
        demoImageUrl: slot.exercise.demoImageUrl,
      });
    }

    // A warmup added/removed this session — counted by a plain tally, not
    // positionally like the working-set diff above, so it's unaffected by
    // the lifter having reordered sets within the exercise.
    const plannedWarmupCount = slot.sets.filter((s) => s.isWarmup).length;
    const loggedWarmupCount = entry.sets.filter((s) => s.isWarmup).length;
    if (plannedWarmupCount !== loggedWarmupCount) {
      warmups.push({
        exerciseId: slot.exercise.id,
        name: slot.exercise.name,
        plannedCount: plannedWarmupCount,
        loggedCount: loggedWarmupCount,
        imageUrl: slot.exercise.imageUrl,
        thumbPath: slot.exercise.thumbPath,
        demoImageUrl: slot.exercise.demoImageUrl,
      });
    }
  }

  // The day's exercises reordered this session, e.g. moving one exercise
  // after another. Exercises the lifter skipped this session, or added/
  // removed (already flagged above), are left out of the comparison so
  // they're never mistaken for a reorder.
  const plannedIds = new Set(day.slots.map((s) => s.exercise.id));
  const loggedIdsInOrder = session.entries.filter((e) => plannedIds.has(e.exerciseId)).map((e) => e.exerciseId);
  const loggedIdSet = new Set(loggedIdsInOrder);
  const plannedIdsFiltered = day.slots.map((s) => s.exercise.id).filter((eid) => loggedIdSet.has(eid));
  const idToName = new Map(day.slots.map((s) => [s.exercise.id, s.exercise.name]));
  for (const e of session.entries) if (!idToName.has(e.exerciseId)) idToName.set(e.exerciseId, e.exercise.name);
  let order: DayChangeOrderDiff | null = null;
  if (plannedIdsFiltered.length >= 2 && plannedIdsFiltered.some((eid, i) => eid !== loggedIdsInOrder[i])) {
    order = {
      fromOrder: plannedIdsFiltered.map((eid) => idToName.get(eid)!),
      toOrder: loggedIdsInOrder.map((eid) => idToName.get(eid)!),
    };
  }

  const originalActivityIds = new Set(day.activities.map((a) => a.activity.id));
  // A freeform activity counts as "added" as soon as it's picked, not only
  // once its duration is filled in and it's actually logged — it's already
  // sitting in the workout as a pending card by then, so the finish-review
  // diff should say so instead of waiting for a startActivityLog call that
  // may not happen until right before Finish is tapped.
  const loggedAdded: DayChangeActivityDiff[] = session.activityLogs
    .filter((l) => !originalActivityIds.has(l.activityId))
    .map((l) => ({ activityId: l.activityId, name: l.activity.name, icon: l.activity.icon, kind: "added" }));
  const loggedAddedIds = new Set(loggedAdded.map((a) => a.activityId));
  const pendingAdded: DayChangeActivityDiff[] = pendingActivities
    .filter((p) => !originalActivityIds.has(p.activityId) && !loggedAddedIds.has(p.activityId))
    .map((p) => ({ activityId: p.activityId, name: p.name, icon: p.icon, kind: "added" }));
  // A planned activity only counts as "removed" once the user explicitly
  // discarded it (removedActivityIds) — not simply because it hasn't been
  // started/logged yet. Most activities in a fresh/in-progress session have
  // no activityLogs entry at all until the user taps "Start", so comparing
  // against session.activityLogs flagged every untouched planned activity
  // as "removed" even though it's still sitting there waiting to be done.
  const removed: DayChangeActivityDiff[] = day.activities
    .filter((a) => removedActivityIds.includes(a.activity.id))
    .map((a) => ({ activityId: a.activity.id, name: a.activity.name, icon: a.activity.icon, kind: "removed" }));

  return { exercises, activities: [...loggedAdded, ...pendingAdded, ...removed], warmups, order };
}

export function dayHasAnyChanges(changes: DayChanges): boolean {
  return changes.exercises.length > 0 || changes.activities.length > 0 || changes.warmups.length > 0 || changes.order != null;
}

// Two-line "split on top, workout underneath" breakdown for any workout
// title surface — the live-workout header pill, the rename popup, the
// finish-summary card, and the Home feed card all show this instead of a
// flat (sometimes run-on, em-dash-joined) string. Block+Week collapse onto
// one top line here (there's no room for three stacked lines in a
// single-line header), Day goes on the line below with the connector arrow;
// custom routines get [splitName, dayName] straight from parseSplitAndDay.
// Returns null for anything unparseable (freeform workouts, a user-typed
// custom name) so callers fall back to the plain flat name.
export function workoutHierarchyLines(session: Pick<SessionDto, "name" | "programDayLabel">): [string, string] | null {
  const name = getWorkoutName(session);
  const dayBlockWeek = parseDayBlockWeek(name);
  if (dayBlockWeek) {
    const [dayLabel, blockLabel, weekLabel] = dayBlockWeek;
    return [`${blockLabel} · ${weekLabel}`, dayLabel];
  }
  return parseSplitAndDay(session);
}

// A Power Split session's name is tied to its generated block/week/day
// structure (which day of which week of which block), so a session either
// matches that structure exactly or it isn't one — custom-routine and
// freeform sessions have no such constraint.
export function isPowerSplitBlockWorkout(session: Pick<SessionDto, "name" | "programDayLabel">): boolean {
  return parseDayBlockWeek(getWorkoutName(session)) != null;
}

const POWER_SPLIT_NAME_RE = /^Day (\d+) — Block #?(\d+), Week (\d+)$/;

// Numeric counterpart of `parseDayBlockWeek` — that one returns display
// strings ("Day 2", "Block 3"), this one returns the actual ids needed to
// go fetch the PowerSplitBlock this session belongs to (there's no FK from
// WorkoutSession back to it — the name is the only link).
export function parsePowerSplitSessionName(
  session: Pick<SessionDto, "name" | "programDayLabel">
): { dayId: number; blockNumber: number; weekNumber: number } | null {
  const match = POWER_SPLIT_NAME_RE.exec(getWorkoutName(session));
  if (!match) return null;
  return { dayId: Number(match[1]), blockNumber: Number(match[2]), weekNumber: Number(match[3]) };
}
