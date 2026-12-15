import { DayId, ExerciseBlock, Maxes, Week } from "./types";
import { recomputeDerived } from "./engine";

function maxHalfForLift(liftId: string | null, maxes: Maxes): number | null {
  if (liftId === "squat") return maxes.squatHalf;
  if (liftId === "bench") return maxes.benchHalf;
  if (liftId === "deadlift") return maxes.deadliftHalf;
  if (liftId === "ohp") return maxes.ohpHalf;
  return null;
}

// Keyed by `${weekNumber}-${dayId}` — a lifter's own hand-authored exercise
// list for that one day, fully replacing whatever the engine/overrides/
// warmup-prefs/exercise-order passes produced for it. Applied LAST (after
// every other pass in materializeWeeks) and only for days present in the
// map, which is why an edit never propagates to any other week or day —
// there's simply no entry for them to match.
export type WeekOverrideMap = Record<string, ExerciseBlock[]>;

// Locked weeks are NOT specially excluded here (unlike applyOverrides/
// applyWarmupPrefs) — the only way into this map is the week-override route,
// which already refuses to write an entry for a locked week, so by the time
// this pass runs there is nothing on a locked week left to guard against.
export function applyWeekOverrides(weeks: Week[], weekOverrides: WeekOverrideMap, maxes: Maxes): Week[] {
  if (Object.keys(weekOverrides).length === 0) return weeks;
  return weeks.map((week) => {
    const days = {} as Week["days"];
    (Object.keys(week.days) as unknown as DayId[]).forEach((dayId) => {
      const override = weekOverrides[`${week.weekNumber}-${dayId}`];
      days[dayId] = override ? override.map((ex) => ({ ...ex, groups: recomputeDerived(ex.groups, maxHalfForLift(ex.liftId, maxes)) })) : week.days[dayId];
    });
    return { ...week, days };
  });
}
