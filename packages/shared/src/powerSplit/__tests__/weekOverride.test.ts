import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { applyWeekOverrides, WeekOverrideMap } from "../weekOverride";
import { kgToHalf, kgToHalfRaw } from "../units";
import { ExerciseBlock, PlateSettings } from "../types";

const FINE_PLATES: PlateSettings = {
  unit: "kg",
  barWeightHalf: kgToHalf(20),
  smallestPlateHalf: kgToHalfRaw(1.25),
  dumbbellStepHalf: kgToHalf(2),
  cableStepHalf: kgToHalf(2.5),
};

const MAXES = {
  benchHalf: kgToHalf(95),
  squatHalf: kgToHalf(160),
  deadliftHalf: kgToHalf(190),
  ohpHalf: kgToHalf(60),
};

describe("applyWeekOverrides", () => {
  const { weeks: baseWeeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });

  it("is a no-op with no overrides", () => {
    expect(applyWeekOverrides(baseWeeks, {}, MAXES)).toBe(baseWeeks);
  });

  it("replaces exactly the overridden (week, day) and recomputes %TM, leaving every other day/week byte-identical", () => {
    const week3Day1Original = baseWeeks.find((w) => w.weekNumber === 3)!.days[1];
    const handEdited: ExerciseBlock[] = [
      {
        exerciseName: "Barbell Full Squat",
        dayId: 1,
        lineId: "d1_squat_work",
        isMainLift: true,
        liftId: "squat",
        groups: [
          {
            key: "work",
            sets: 5,
            reps: 3,
            weightHalf: kgToHalf(140),
            targetPercent: 87,
            actualPercent: null,
            prescribedRir: 2,
            estimatedRir: null,
            calcChain: "hand-edited",
          },
        ],
      },
    ];
    const weekOverrides: WeekOverrideMap = { "3-1": handEdited };
    const weeks = applyWeekOverrides(baseWeeks, weekOverrides, MAXES);

    const week3 = weeks.find((w) => w.weekNumber === 3)!;
    expect(week3.days[1]).toHaveLength(1);
    expect(week3.days[1][0].groups[0].weightHalf).toBe(kgToHalf(140));
    // actualPercent recomputed against the squat max, not left null.
    expect(week3.days[1][0].groups[0].actualPercent).not.toBeNull();
    expect(week3.days[1][0].groups[0].actualPercent).toBeCloseTo((kgToHalf(140) / MAXES.squatHalf) * 100, 0);

    // Every other day of week 3 is untouched.
    expect(week3.days[2]).toBe(baseWeeks.find((w) => w.weekNumber === 3)!.days[2]);
    expect(week3.days[3]).toBe(baseWeeks.find((w) => w.weekNumber === 3)!.days[3]);
    expect(week3.days[4]).toBe(baseWeeks.find((w) => w.weekNumber === 3)!.days[4]);

    // No other week is affected at all — the edit never propagates.
    for (const wn of [1, 2, 4, 5]) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      const original = baseWeeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[1]).toBe(original.days[1]);
    }

    // The original base array (and its week 3 day 1) is never mutated.
    expect(baseWeeks.find((w) => w.weekNumber === 3)!.days[1]).toBe(week3Day1Original);
  });
});
