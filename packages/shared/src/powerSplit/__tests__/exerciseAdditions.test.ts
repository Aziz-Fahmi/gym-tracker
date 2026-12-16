import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { applyExerciseAdditions, applyExerciseRemovals } from "../exerciseAdditions";
import { kgToHalf, kgToHalfRaw } from "../units";
import { ExerciseAddition, ExerciseBlock, ExerciseRemoval, PlateSettings } from "../types";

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

const NEW_EXERCISE: ExerciseBlock = {
  exerciseName: "Leg Press",
  dayId: 1,
  lineId: null,
  isMainLift: false,
  liftId: null,
  displayRole: "Bodybuilding",
  groups: [{ key: "single", sets: 3, reps: 10, weightHalf: kgToHalf(80), targetPercent: null, actualPercent: null, prescribedRir: null, estimatedRir: null, calcChain: "hand-added" }],
};

describe("applyExerciseAdditions", () => {
  const { weeks: baseWeeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });

  it("is a no-op with no additions", () => {
    expect(applyExerciseAdditions(baseWeeks, [])).toBe(baseWeeks);
  });

  it("adds the exercise to every week >= fromWeek, leaves earlier weeks and other days untouched", () => {
    const additions: ExerciseAddition[] = [{ id: "a1", dayId: 1, exercise: NEW_EXERCISE, fromWeek: 3, createdAt: new Date().toISOString() }];
    const weeks = applyExerciseAdditions(baseWeeks, additions);

    for (const wn of [1, 2]) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      const original = baseWeeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[1]).toBe(original.days[1]);
    }
    for (const wn of [3, 4, 5]) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[1].some((ex) => ex.exerciseName === "Leg Press")).toBe(true);
      // Day 2 (and others) of the same week are untouched.
      const original = baseWeeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[2]).toBe(original.days[2]);
    }
  });

  it("inserts after the anchor exercise instead of always appending", () => {
    const anchorName = baseWeeks.find((w) => w.weekNumber === 4)!.days[1][1].exerciseName;
    const additions: ExerciseAddition[] = [
      { id: "a1", dayId: 1, exercise: NEW_EXERCISE, fromWeek: 4, createdAt: new Date().toISOString(), insertAfter: anchorName },
    ];
    const weeks = applyExerciseAdditions(baseWeeks, additions);
    const week4Day1 = weeks.find((w) => w.weekNumber === 4)!.days[1];
    const anchorIndex = week4Day1.findIndex((ex) => ex.exerciseName === anchorName);
    expect(week4Day1[anchorIndex + 1].exerciseName).toBe("Leg Press");
  });

  it("falls back to appending if the anchor exercise isn't present on that week/day", () => {
    const additions: ExerciseAddition[] = [
      { id: "a1", dayId: 1, exercise: NEW_EXERCISE, fromWeek: 1, createdAt: new Date().toISOString(), insertAfter: "Nonexistent Exercise" },
    ];
    const weeks = applyExerciseAdditions(baseWeeks, additions);
    const week1Day1 = weeks.find((w) => w.weekNumber === 1)!.days[1];
    expect(week1Day1[week1Day1.length - 1].exerciseName).toBe("Leg Press");
  });

  it("doesn't duplicate an exercise that's already present on that day/week", () => {
    const existingName = baseWeeks.find((w) => w.weekNumber === 3)!.days[1][0].exerciseName;
    const additions: ExerciseAddition[] = [
      { id: "a1", dayId: 1, exercise: { ...NEW_EXERCISE, exerciseName: existingName }, fromWeek: 1, createdAt: new Date().toISOString() },
    ];
    const weeks = applyExerciseAdditions(baseWeeks, additions);
    const week3Day1 = weeks.find((w) => w.weekNumber === 3)!.days[1];
    expect(week3Day1.filter((ex) => ex.exerciseName === existingName)).toHaveLength(1);
  });
});

describe("applyExerciseRemovals", () => {
  const { weeks: baseWeeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });

  it("is a no-op with no removals", () => {
    expect(applyExerciseRemovals(baseWeeks, [])).toBe(baseWeeks);
  });

  it("removes the named exercise from every week >= fromWeek, leaves earlier weeks untouched", () => {
    const targetName = baseWeeks.find((w) => w.weekNumber === 1)!.days[1][0].exerciseName;
    const removals: ExerciseRemoval[] = [{ id: "r1", dayId: 1, exerciseName: targetName, fromWeek: 3, createdAt: new Date().toISOString() }];
    const weeks = applyExerciseRemovals(baseWeeks, removals);

    for (const wn of [1, 2]) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      const original = baseWeeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[1]).toBe(original.days[1]);
      expect(week.days[1].some((ex) => ex.exerciseName === targetName)).toBe(true);
    }
    for (const wn of [3, 4, 5]) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      expect(week.days[1].some((ex) => ex.exerciseName === targetName)).toBe(false);
    }
  });
});
