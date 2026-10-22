import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { addExtensionWeek } from "../extension";
import { kgToHalf, kgToHalfRaw, halfToKg } from "../units";
import { PlateSettings } from "../types";

const PLATES: PlateSettings = {
  unit: "kg",
  barWeightHalf: kgToHalf(20),
  smallestPlateHalf: kgToHalfRaw(1.25),
  dumbbellStepHalf: kgToHalf(2),
  cableStepHalf: kgToHalf(2.5),
};
const MAXES = { benchHalf: kgToHalf(95), squatHalf: kgToHalf(160), deadliftHalf: kgToHalf(190), ohpHalf: kgToHalf(60) };

function kg(h: number) {
  return halfToKg(h);
}
function findAcc(weeks: ReturnType<typeof generateBlock>["weeks"], wn: number, dayId: 1 | 2 | 3 | 4, name: string) {
  const week = weeks.find((w) => w.weekNumber === wn)!;
  return week.days[dayId].find((e) => e.exerciseName === name && !e.isMainLift)!;
}
function working(ex: ReturnType<typeof findAcc>) {
  return ex.groups.filter((g) => !g.isWarmup).map((g) => kg(g.weightHalf));
}

describe("accessory golden values (weeks 1-4)", () => {
  const { weeks } = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });

  it("Day 1 Cable Triceps Pushdown", () => {
    expect([1, 2, 3, 4].map((wn) => working(findAcc(weeks, wn, 1, "Cable Triceps Pushdown (V-Bar)")))).toEqual([
      [80, 80, 85],
      [82.5, 82.5, 87.5],
      [85, 85, 90],
      [87.5, 87.5, 92.5],
    ]);
  });

  it("Day 1 session order: bench, incline bench, pushdown, overhead ext, squat, leg ext, hip raise, plank, russian twist", () => {
    const week1 = weeks.find((w) => w.weekNumber === 1)!;
    const names = week1.days[1].map((e) => e.exerciseName);
    expect(names).toEqual([
      "Barbell Bench Press",
      "Barbell Incline Bench Press",
      "Cable Triceps Pushdown (V-Bar)",
      "Cable Overhead Triceps Extension (Rope Attachment)",
      "Barbell Full Squat",
      "Lever Leg Extension",
      "Hanging Leg Hip Raise",
      "Weighted Front Plank",
      "Weighted Russian Twist (Legs Up)",
    ]);
  });

  it("Day 3 session order: bench, dips, OHP, shoulder press, lateral raise, reverse fly, squat, calf raise", () => {
    const week1 = weeks.find((w) => w.weekNumber === 1)!;
    const names = week1.days[3].map((e) => e.exerciseName);
    expect(names).toEqual([
      "Barbell Bench Press",
      "Weighted Tricep Dips",
      "Barbell Standing Wide Military Press",
      "Dumbbell Seated Shoulder Press",
      "Dumbbell Lateral Raise",
      "Lever Seated Reverse Fly",
      "Barbell Full Squat",
      "Lever Seated Calf Raise",
    ]);
  });

  it("Day 4 close-grip bench carries the close-grip note, paused bench carries the pause note", () => {
    const week1 = weeks.find((w) => w.weekNumber === 1)!;
    const cgb = week1.days[4].find((e) => e.lineId === "d4_close_grip_bench")!;
    expect(cgb.exerciseName).toBe("Barbell Bench Press");
    expect(cgb.note).toBe("Close grip");
    const week2 = weeks.find((w) => w.weekNumber === 1)!;
    const pb = week2.days[2].find((e) => e.lineId === "d2_paused_bench")!;
    expect(pb.exerciseName).toBe("Barbell Bench Press");
    expect(pb.note).toMatch(/pause/i);
  });

  it("Lever Seated Calf Raise last set is AMRAP in every week including deload", () => {
    for (let wn = 1; wn <= 4; wn++) {
      const ex = findAcc(weeks, wn, 3, "Lever Seated Calf Raise");
      const g = ex.groups.filter((x) => !x.isWarmup);
      expect(g[g.length - 1].isAmrap).toBe(true);
    }
    const deload = weeks.find((w) => w.type === "deload")!;
    const deloadEx = deload.days[3].find((e) => e.exerciseName === "Lever Seated Calf Raise")!;
    expect(deloadEx.groups[deloadEx.groups.length - 1].isAmrap).toBe(true);
  });

  it("deload accessory is ~75% of week 1, rounded, RIR 3", () => {
    const deload = weeks.find((w) => w.type === "deload")!;
    const ex = deload.days[1].find((e) => e.exerciseName === "Cable Triceps Pushdown (V-Bar)")!;
    const g = ex.groups.filter((x) => !x.isWarmup);
    expect(g.map((x) => kg(x.weightHalf))).toEqual([60, 60]); // 75% of 80 = 60
    expect(g.every((x) => x.prescribedRir === 3)).toBe(true);
  });
});

describe("accessory extension-week progression", () => {
  it("steps by cable/dumbbell increment, never the barbell increment", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    const extended = addExtensionWeek(base.weeks, { plates: PLATES, maxes: MAXES });
    const week5 = extended.find((w) => w.weekNumber === 5)!;
    const ex = week5.days[1].find((e) => e.exerciseName === "Cable Triceps Pushdown (V-Bar)")!;
    const g = ex.groups.filter((x) => !x.isWarmup).map((x) => kg(x.weightHalf));
    // week 4 was [87.5, 87.5, 92.5], cable step is 2.5kg
    expect(g).toEqual([90, 90, 95]);
  });

  it("Hanging Leg Hip Raise progresses by reps until the 15-rep cap, then switches to +1kg load", () => {
    const base = generateBlock({ plates: PLATES, maxes: MAXES, overrides: [] });
    let weeks = base.weeks;
    // week 4 is already 11 reps; 4 more extension weeks reaches the 15-rep cap and then adds load.
    for (let i = 0; i < 5; i++) weeks = addExtensionWeek(weeks, { plates: PLATES, maxes: MAXES });
    const reps: number[] = [];
    const loads: number[] = [];
    for (let wn = 5; wn <= 9; wn++) {
      const week = weeks.find((w) => w.weekNumber === wn)!;
      const ex = week.days[1].find((e) => e.exerciseName === "Hanging Leg Hip Raise")!;
      const g = ex.groups.filter((x) => !x.isWarmup)[0];
      reps.push(g.reps);
      loads.push(kg(g.weightHalf));
    }
    // 11 -> 12 -> 13 -> 14 -> 15 (cap) -> still 15, load starts climbing
    expect(reps).toEqual([12, 13, 14, 15, 15]);
    expect(loads[loads.length - 1]).toBeGreaterThan(0);
  });
});
