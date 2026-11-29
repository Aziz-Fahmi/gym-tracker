import { DayId, Maxes, PlateSettings, Week, WarmupPref } from "./types";
import { warmupGroups, recomputeDerived } from "./engine";

function maxHalfForLift(liftId: string | null, maxes: Maxes): number | null {
  if (liftId === "squat") return maxes.squatHalf;
  if (liftId === "bench") return maxes.benchHalf;
  if (liftId === "deadlift") return maxes.deadliftHalf;
  if (liftId === "ohp") return maxes.ohpHalf;
  return null;
}

// Rebuilds an exercise's warm-up groups to match the lifter's own saved
// habit — e.g. always doing 4 warm-ups instead of the default 2 — applied
// as a post-pass over already-generated/overridden weeks, exactly like
// applyOverrides (engineering principle 1: never thread this through the
// ~12 warmupGroups call sites in engine.ts/extension.ts). Locked weeks are
// skipped (principle 5); so is any week before the pref's `fromWeek`, which
// is how a mid-block change never rewrites a week that's already in
// progress or done. Applies to any exercise matched by name — main lift or
// accessory — since both can have a savable warm-up habit; an accessory's
// warm-up ramps off its own working weight the same way a main lift's does.
export function applyWarmupPrefs(weeks: Week[], prefs: WarmupPref[], plates: PlateSettings, maxes: Maxes): Week[] {
  if (prefs.length === 0) return weeks;
  return weeks.map((week) => {
    if (week.locked) return week;
    const days = {} as Week["days"];
    (Object.keys(week.days) as unknown as DayId[]).forEach((dayId) => {
      days[dayId] = week.days[dayId].map((ex) => {
        const applicable = prefs.filter((p) => p.exerciseName === ex.exerciseName && week.weekNumber >= p.fromWeek);
        if (applicable.length === 0) return ex;
        // Most recent applicable change wins, so an older fromWeek doesn't
        // override a newer one that also applies to this week.
        const pref = applicable.reduce((a, b) => (b.fromWeek > a.fromWeek ? b : a));
        const working = ex.groups.filter((g) => !g.isWarmup);
        if (working.length === 0) return ex;
        const maxHalf = maxHalfForLift(ex.liftId, maxes);
        const warmups = recomputeDerived(warmupGroups(working[0].weightHalf, plates, pref.sets), maxHalf);
        return { ...ex, groups: [...warmups, ...working] };
      });
    });
    return { ...week, days };
  });
}
