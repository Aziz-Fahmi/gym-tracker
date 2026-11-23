import { SessionDto } from "../api";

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
