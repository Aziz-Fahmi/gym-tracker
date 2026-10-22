import { DayId, Override, Week } from "./types";
import { formatKg } from "./units";
import { recomputeDerived } from "./engine";

function overrideApplies(o: Override, weekNumber: number, weekType: Week["type"]): boolean {
  if (weekType === "deload" && !o.includeDeload) return false;
  if (o.scope === "week") return weekNumber === o.fromWeek;
  if (o.scope === "week-and-following") return weekNumber >= o.fromWeek;
  // "whole-block" — every unlocked week regardless of fromWeek.
  return true;
}

// Applies every override as `base(rule, week) + sum(applicable deltas)`, in
// integer half-kg units, to a set of already-generated (base) weeks. Locked
// weeks are passed through byte-identical — overrides never touch them
// (engineering principle 5).
export function applyOverrides(weeks: Week[], overrides: Override[], maxHalfForLift: (liftId: string | null) => number | null): Week[] {
  return weeks.map((week) => {
    if (week.locked) return week;
    const days = {} as Week["days"];
    (Object.keys(week.days) as unknown as DayId[]).forEach((dayId) => {
      days[dayId] = week.days[dayId].map((ex) => {
        const applicable = overrides.filter(
          (o) => o.exerciseName === ex.exerciseName && (o.lineId === ex.lineId || o.lineId === null) && overrideApplies(o, week.weekNumber, week.type)
        );
        if (applicable.length === 0) return ex;
        const groups = ex.groups.map((g) => {
          const deltas = applicable.filter((o) => o.setGroup === "all groups" || o.setGroup === g.key);
          if (deltas.length === 0) return g;
          const totalDelta = deltas.reduce((sum, o) => sum + o.deltaHalf, 0);
          const newWeight = g.weightHalf + totalDelta;
          return {
            ...g,
            weightHalf: newWeight,
            overrideApplied: true,
            calcChain: `${g.calcChain.split(" (edited")[0]} (edited: base ${formatKg(g.weightHalf)} ${totalDelta >= 0 ? "+" : "-"} ${formatKg(Math.abs(totalDelta))} = ${formatKg(newWeight)} kg)`,
          };
        });
        const maxHalf = maxHalfForLift(ex.liftId);
        return { ...ex, groups: recomputeDerived(groups, maxHalf) };
      });
    });
    return { ...week, days };
  });
}

export function computeOverrideDelta(editedWeightHalf: number, currentFinalWeightHalf: number): number {
  return editedWeightHalf - currentFinalWeightHalf;
}
