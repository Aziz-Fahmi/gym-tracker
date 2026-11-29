import { DayId, ExerciseOrderPref, Week } from "./types";

// Reorders a day's exercise list to match the lifter's own saved habit —
// e.g. they moved Deadlift after Dumbbell Bench Press mid-workout — applied
// as a post-pass over already-generated/overridden weeks, exactly like
// applyOverrides/applyWarmupPrefs (engineering principle 1). Locked weeks
// are skipped (principle 5); so is any week before the pref's `fromWeek`.
// Only reorders what's already in the day — an exercise not named in
// `order` (newly added, or simply never reordered) keeps its position
// relative to other unlisted exercises and sorts after every listed one.
export function applyExerciseOrderPrefs(weeks: Week[], prefs: ExerciseOrderPref[]): Week[] {
  if (prefs.length === 0) return weeks;
  return weeks.map((week) => {
    if (week.locked) return week;
    const days = {} as Week["days"];
    (Object.keys(week.days) as unknown as DayId[]).forEach((dayId) => {
      const applicable = prefs.filter((p) => p.dayId === dayId && week.weekNumber >= p.fromWeek);
      if (applicable.length === 0) {
        days[dayId] = week.days[dayId];
        return;
      }
      // Most recent applicable change wins, same convention as WarmupPref.
      const pref = applicable.reduce((a, b) => (b.fromWeek > a.fromWeek ? b : a));
      const indexOf = new Map(pref.order.map((name, i) => [name, i]));
      days[dayId] = week.days[dayId]
        .map((ex, i) => ({ ex, key: indexOf.get(ex.exerciseName) ?? Number.MAX_SAFE_INTEGER, i }))
        .sort((a, b) => a.key - b.key || a.i - b.i)
        .map((e) => e.ex);
    });
    return { ...week, days };
  });
}
