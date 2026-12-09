import { DayId, Maxes, PlateSettings, SetGroup, Week, WarmupPref } from "./types";
import { warmupGroups, recomputeDerived } from "./engine";
import { formatKg } from "./units";

// A lifter's own fixed warm-up weight (accessories only — see WarmupPref) —
// `count` literal copies of the first working set at that one weight,
// instead of scaled percentages. Same per-field shape the engine's own
// single-default accessory warm-up uses (sets/reps/weightHalf overridden,
// no %/RIR since a warm-up never carries those).
function fixedWeightWarmups(working: SetGroup, weightHalf: number, count: number): SetGroup[] {
  return Array.from({ length: count }, () => ({
    ...working,
    sets: 1,
    weightHalf,
    targetPercent: null,
    actualPercent: null,
    prescribedRir: null,
    estimatedRir: null,
    isWarmup: true,
    calcChain: `Fixed warm-up weight → ${formatKg(weightHalf)} kg`,
  }));
}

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
        // fixedWeightHalf is only ever honored for an accessory (!isMainLift)
        // — a main lift ramps off its training-max-driven working weight, so
        // a frozen literal weight there would silently go stale the moment
        // the max changes.
        const warmups =
          !ex.isMainLift && pref.fixedWeightHalf != null
            ? fixedWeightWarmups(working[0], pref.fixedWeightHalf, pref.sets)
            : recomputeDerived(warmupGroups(working[0].weightHalf, plates, pref.sets), maxHalfForLift(ex.liftId, maxes));
        return { ...ex, groups: [...warmups, ...working] };
      });
    });
    return { ...week, days };
  });
}
