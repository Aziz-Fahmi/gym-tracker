import { ProgramDetail, SessionDto } from "../api";

// Bodybuilding weeks are completion-driven, not calendar-driven: a week only
// ends once the lifter finishes every day in it, no matter how long that
// takes in real time. (Weeks used to be 7-day buckets measured from
// blockStartedAt, which silently misclassified a day logged a few hours past
// the 7-day mark into the next week even though the lifter was still
// mid-week — that's what happened to a user who logged Day 4 about 90
// minutes after the calendar cutoff and had it read as "Week 2 Day 4" with
// Week 1 stuck looking unfinished.) Every page that needs "which week is a
// given completed day in" goes through this instead of re-deriving a date
// window.
export interface BbWeekAssignment {
  weekNumber: number;
  // Completed session for each program-day id finished in this week — a day
  // repeated before the week closed keeps only its most recent completion.
  sessionByDay: Map<string, SessionDto>;
}

// Always has a trailing not-yet-full entry (fresh Week 1 if nothing's been
// logged at all) — that trailing entry's weekNumber is "the week the lifter
// is actually on right now", the same role PowerSplitBlock's realCurrent
// scan plays for Power Split.
export function assignBodybuildingWeeks(sessions: SessionDto[], programId: string, dayIds: string[]): BbWeekAssignment[] {
  const totalDays = dayIds.length;
  if (totalDays === 0) return [{ weekNumber: 1, sessionByDay: new Map() }];
  const dayIdSet = new Set(dayIds);
  const relevant = sessions
    .filter((s) => s.programId === programId && s.status === "completed" && s.programDayId && dayIdSet.has(s.programDayId))
    .slice()
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  const weeks: BbWeekAssignment[] = [{ weekNumber: 1, sessionByDay: new Map() }];
  for (const s of relevant) {
    const dayId = s.programDayId!;
    const current = weeks[weeks.length - 1];
    current.sessionByDay.set(dayId, s);
    if (current.sessionByDay.size >= totalDays) {
      weeks.push({ weekNumber: current.weekNumber + 1, sessionByDay: new Map() });
    }
  }
  return weeks;
}

// Caps at the block's fixed length, if it has one, so a lifter who somehow
// has completions past the end of the block doesn't get offered a Week N+1
// that doesn't exist in the template.
export function realCurrentBbWeek(assignment: BbWeekAssignment[], totalWeeks: number | null): number {
  const last = assignment[assignment.length - 1]?.weekNumber ?? 1;
  return totalWeeks != null ? Math.min(last, totalWeeks) : last;
}

// A Bodybuilding block has no %TM to derive a lighter week from the way
// Power Split does (its deload is auto-computed off the training max at
// ~60%) — every week repeats the exact same literal reps/weight template.
// Same idea, same ~60% figure, applied as a flat multiplier on top of
// whatever weight is prescribed instead: the *last* week of a fixed-length
// block is always a deload, auto-lightened, reps/sets unchanged.
export const BODYBUILDING_DELOAD_MULTIPLIER = 0.6;

export function isBodybuildingDeloadWeek(weekNumber: number, blockWeeks: number | null): boolean {
  return blockWeeks != null && blockWeeks > 1 && weekNumber === blockWeeks;
}

// Rounds to the nearest 0.5kg — the prescribed weight is still a literal
// number the lifter loads on a bar/machine, so it shouldn't come out as an
// awkward fraction.
export function applyBodybuildingDeloadWeight(weightKg: number | null, isDeload: boolean): number | null {
  if (weightKg == null || !isDeload) return weightKg;
  return Math.round(weightKg * BODYBUILDING_DELOAD_MULTIPLIER * 2) / 2;
}

export interface BbLastWeekSetSummary {
  targetReps: number | null;
  targetWeightKg: number | null;
  // null = this working-set position was never logged at all that week
  // (day skipped, or the set's new since) — distinct from "logged but
  // didn't hit the target", which still has a loggedReps value, just with
  // met: false.
  loggedReps: number | null;
  loggedWeightKg: number | null;
  met: boolean;
}

// Keyed by `${dayNumber}:${exerciseId}` — dayNumber, not the day's real id,
// because the split editor's local draft state addresses days positionally
// (CreateRoutine's DraftDay has no id at all; saving matches days back up
// by dayNumber too, see programs.ts's PUT /:id/custom), so this has to use
// the same addressing scheme to line up against it. Each entry is indexed by
// working-set position (0-based, warmups excluded).
export type BbLastWeekSetsByExercise = Map<string, BbLastWeekSetSummary[]>;

// Keyed the same way as setsByExercise — the note the client themselves left
// on that exercise entry last week (e.g. "left knee tweak, cut reps short"),
// so a coach editing next week's plan can see it instead of only the hit/miss
// coloring on the sets themselves.
export type BbLastWeekNotesByExercise = Map<string, string>;

export interface BbLastWeekSummary {
  weekNumber: number;
  setsByExercise: BbLastWeekSetsByExercise;
  notesByExercise: BbLastWeekNotesByExercise;
}

function bbSetKey(dayNumber: number, exerciseId: string): string {
  return `${dayNumber}:${exerciseId}`;
}

// For a coach editing a client's split right after a "week completed"
// notification — what actually happened last week, set by set, so each row
// in the editor can show its own target + how it went instead of a separate
// summary screen. Always the most recently *closed* week (every day done),
// never the trailing in-progress one, since that one's still being logged
// and isn't finished enough to judge.
export function summarizeLastClosedBbWeek(program: ProgramDetail, sessions: SessionDto[]): BbLastWeekSummary | null {
  const days = program.weeks[0]?.days ?? [];
  if (days.length === 0) return null;
  const assignment = assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id));
  const closed = assignment.filter((w) => w.sessionByDay.size === days.length);
  const last = closed[closed.length - 1];
  if (!last) return null;

  const setsByExercise: BbLastWeekSetsByExercise = new Map();
  const notesByExercise: BbLastWeekNotesByExercise = new Map();
  for (const day of days) {
    const session = last.sessionByDay.get(day.id);
    for (const slot of day.exerciseSlots ?? []) {
      if (!slot.exercise) continue;
      const plannedWorking = slot.sets.filter((s) => !s.isWarmup);
      const entry = session?.entries.find((e) => e.exerciseId === slot.exercise!.id);
      if (entry?.notes) notesByExercise.set(bbSetKey(day.dayNumber, slot.exercise.id), entry.notes);
      const loggedWorking = entry
        ? entry.sets
            .filter((s) => !s.isWarmup)
            .slice()
            .sort((a, b) => a.setNumber - b.setNumber)
        : [];
      // Prefer the actually-logged set count over the live template's — the
      // template may have been edited (more/fewer sets added) since this
      // week was logged, and reading an unlogged phantom set as "missed" is
      // misleading. Falls back to the template only when nothing was logged
      // for this exercise at all that week.
      const refCount = loggedWorking.length > 0 ? loggedWorking.length : plannedWorking.length;
      const sets: BbLastWeekSetSummary[] = [];
      for (let i = 0; i < refCount; i++) {
        const planned = plannedWorking[i];
        const logged = loggedWorking[i];
        const targetReps = logged?.plannedReps ?? planned?.targetReps ?? null;
        const targetWeightKg = logged?.plannedWeight ?? planned?.fixedWeight ?? null;
        // >= on purpose: exceeding the assigned reps still counts as hitting
        // the target, not just matching it exactly.
        const met = !!logged?.isDone && targetReps != null && logged.reps >= targetReps;
        sets.push({
          targetReps,
          targetWeightKg,
          loggedReps: logged?.isDone ? logged.reps : null,
          loggedWeightKg: logged?.isDone ? logged.weight : null,
          met,
        });
      }
      setsByExercise.set(bbSetKey(day.dayNumber, slot.exercise.id), sets);
    }
  }

  return { weekNumber: last.weekNumber, setsByExercise, notesByExercise };
}

export function getLastWeekSet(summary: BbLastWeekSummary | null, dayNumber: number, exerciseId: string, workingIndex: number): BbLastWeekSetSummary | null {
  return summary?.setsByExercise.get(bbSetKey(dayNumber, exerciseId))?.[workingIndex] ?? null;
}

export function getLastWeekNote(summary: BbLastWeekSummary | null, dayNumber: number, exerciseId: string): string | null {
  return summary?.notesByExercise.get(bbSetKey(dayNumber, exerciseId)) ?? null;
}
