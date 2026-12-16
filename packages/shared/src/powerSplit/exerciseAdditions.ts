import { DayId, ExerciseAddition, ExerciseRemoval, Week } from "./types";

const DAY_IDS: DayId[] = [1, 2, 3, 4];

// Applied before applyWeekOverrides (see lib/powerSplit.ts's materializeWeeks)
// so a week's own single-week snapshot still has the final say for that one
// week, while every other week >= fromWeek that has no such snapshot picks
// up the addition.
export function applyExerciseAdditions(weeks: Week[], additions: ExerciseAddition[]): Week[] {
  if (additions.length === 0) return weeks;
  return weeks.map((week) => {
    const forThisWeek = additions.filter((a) => week.weekNumber >= a.fromWeek);
    if (forThisWeek.length === 0) return week;
    let changed = false;
    const days = { ...week.days };
    for (const dayId of DAY_IDS) {
      const forThisDay = forThisWeek.filter((a) => a.dayId === dayId);
      if (forThisDay.length === 0) continue;
      let dayExercises = days[dayId];
      for (const addition of forThisDay) {
        if (dayExercises.some((ex) => ex.exerciseName === addition.exercise.exerciseName)) continue;
        const copy = { ...addition.exercise, groups: addition.exercise.groups.map((g) => ({ ...g })) };
        const anchorIndex = addition.insertAfter ? dayExercises.findIndex((ex) => ex.exerciseName === addition.insertAfter) : -1;
        if (anchorIndex === -1) {
          dayExercises = [...dayExercises, copy];
        } else {
          dayExercises = [...dayExercises.slice(0, anchorIndex + 1), copy, ...dayExercises.slice(anchorIndex + 1)];
        }
        changed = true;
      }
      days[dayId] = dayExercises;
    }
    return changed ? { ...week, days } : week;
  });
}

export function applyExerciseRemovals(weeks: Week[], removals: ExerciseRemoval[]): Week[] {
  if (removals.length === 0) return weeks;
  return weeks.map((week) => {
    const forThisWeek = removals.filter((r) => week.weekNumber >= r.fromWeek);
    if (forThisWeek.length === 0) return week;
    let changed = false;
    const days = { ...week.days };
    for (const dayId of DAY_IDS) {
      const names = new Set(forThisWeek.filter((r) => r.dayId === dayId).map((r) => r.exerciseName));
      if (names.size === 0) continue;
      const filtered = days[dayId].filter((ex) => !names.has(ex.exerciseName));
      if (filtered.length !== days[dayId].length) {
        days[dayId] = filtered;
        changed = true;
      }
    }
    return changed ? { ...week, days } : week;
  });
}
