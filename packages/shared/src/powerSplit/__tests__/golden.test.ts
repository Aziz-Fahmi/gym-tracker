import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { addExtensionWeek } from "../extension";
import { kgToHalf, kgToHalfRaw, halfToKg } from "../units";
import { PlateSettings } from "../types";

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

function kgOf(half: number) {
  return halfToKg(half);
}

function findEx(weeks: ReturnType<typeof generateBlock>["weeks"], weekNumber: number, dayId: 1 | 2 | 3 | 4, lineId: string) {
  const week = weeks.find((w) => w.weekNumber === weekNumber);
  if (!week) throw new Error(`week ${weekNumber} not found`);
  const ex = week.days[dayId].find((e) => e.lineId === lineId);
  if (!ex) throw new Error(`line ${lineId} not found on day ${dayId} week ${weekNumber}`);
  return ex;
}

function workingGroups(ex: ReturnType<typeof findEx>) {
  return ex.groups.filter((g) => !g.isWarmup);
}

describe("golden: wave weeks (fine plates, 1.25kg smallest plate)", () => {
  const { weeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });

  it("Day 1 squat", () => {
    const expected = [
      [117.5],
      [125],
      [130, 125],
      [135, 127.5],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 1, "d1_squat_work"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 1 bench", () => {
    const expected = [
      [70],
      [75],
      [77.5, 75],
      [80, 75],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 1, "d1_bench_work"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 1 incline bench — constant at 65kg every week", () => {
    for (let wn = 1; wn <= 4; wn++) {
      const g = workingGroups(findEx(weeks, wn, 1, "d1_incline_bench"));
      expect(kgOf(g[0].weightHalf)).toBe(65);
    }
  });

  it("Day 2 paused bench — constant at 67.5kg every week", () => {
    for (let wn = 1; wn <= 4; wn++) {
      const g = workingGroups(findEx(weeks, wn, 2, "d2_paused_bench"));
      expect(kgOf(g[0].weightHalf)).toBe(67.5);
    }
  });

  it("Day 2 deadlift", () => {
    const expected = [
      [140],
      [147.5],
      [155, 147.5],
      [162.5, 152.5],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 2, "d2_deadlift_work"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 3 squat (top, backoff)", () => {
    const expected = [
      [135, 122.5],
      [140, 127.5],
      [142.5, 130],
      [145, 132.5],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 3, "d3_squat_top"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 3 bench (top, backoff)", () => {
    const expected = [
      [80, 72.5],
      [82.5, 75],
      [85, 77.5],
      [87.5, 80],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 3, "d3_bench_top"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 3 bench week 4 top is red (92% of max)", () => {
    const g = workingGroups(findEx(weeks, 4, 3, "d3_bench_top"));
    expect(g[0].actualPercent).toBeCloseTo(92.1, 1);
  });

  it("Day 4 deadlift (top, backoff)", () => {
    const expected = [
      [162.5, 147.5],
      [165, 150],
      [170, 155],
      [172.5, 157.5],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 4, "d4_deadlift_top"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("Day 4 close-grip bench — constant (top, backoff) every week", () => {
    for (let wn = 1; wn <= 4; wn++) {
      const g = workingGroups(findEx(weeks, wn, 4, "d4_close_grip_bench"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual([72.5, 57.5]);
    }
  });

  it("Day 3 OHP (ramp1, ramp2, top)", () => {
    const expected = [
      [40, 47.5, 50],
      [42.5, 50, 55],
      [45, 52.5, 57.5],
      [47.5, 55, 60],
    ];
    expected.forEach((exp, i) => {
      const g = workingGroups(findEx(weeks, i + 1, 3, "d3_ohp"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  it("warm-ups: Day 1 squat week 1 is 52.5x6 and 82.5x6", () => {
    const ex = findEx(weeks, 1, 1, "d1_squat_work");
    const wu = ex.groups.filter((g) => g.isWarmup);
    expect(wu.map((g) => kgOf(g.weightHalf))).toEqual([52.5, 82.5]);
    expect(wu.every((g) => g.reps === 6)).toBe(true);
  });

  it("warm-ups: Day 1 bench week 1 is 32.5x6 and 50x6", () => {
    const ex = findEx(weeks, 1, 1, "d1_bench_work");
    const wu = ex.groups.filter((g) => g.isWarmup);
    expect(wu.map((g) => kgOf(g.weightHalf))).toEqual([32.5, 50]);
  });

  it("row display example: Bench Day 1 week 3 top set", () => {
    const g = workingGroups(findEx(weeks, 3, 1, "d1_bench_work"))[0];
    expect(kgOf(g.weightHalf)).toBe(77.5);
    expect(g.targetPercent).toBe(82);
    expect(g.actualPercent).toBeCloseTo(81.6, 1);
    expect(g.prescribedRir).toBe(1);
    expect(g.estimatedRir).toBeCloseTo(1.8, 1);
  });
});

describe("golden: deload", () => {
  const { weeks } = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });
  const deload = weeks.find((w) => w.type === "deload")!;

  it("matches every deload weight from the spec", () => {
    const get = (dayId: 1 | 2 | 3 | 4, lineId: string) => workingGroups(findEx(weeks, deload.weekNumber, dayId, lineId)).map((g) => kgOf(g.weightHalf));
    expect(get(1, "d1_squat_work")).toEqual([95]);
    expect(get(1, "d1_bench_work")).toEqual([57.5]);
    expect(get(1, "d1_incline_bench")).toEqual([52.5]);
    expect(get(2, "d2_deadlift_work")).toEqual([115]);
    expect(get(2, "d2_paused_bench")).toEqual([57.5]); // 60% of bench max, per paused bench's own deload rule (not separately listed in the spec's deload summary)
    expect(get(3, "d3_squat_top")).toEqual([112.5]);
    expect(get(3, "d3_bench_top")).toEqual([67.5]);
    expect(get(4, "d4_deadlift_top")).toEqual([132.5]);
    expect(get(4, "d4_close_grip_bench")).toEqual([57.5]);
    const ohp = get(3, "d3_ohp");
    expect(ohp).toEqual([30, 35, 35]);
  });
});

describe("golden: extension weeks (Add week pressed 3 times, fine plates)", () => {
  const base = generateBlock({ plates: FINE_PLATES, maxes: MAXES, overrides: [] });
  let weeks = base.weeks;
  for (let i = 0; i < 3; i++) {
    weeks = addExtensionWeek(weeks, { plates: FINE_PLATES, maxes: MAXES });
  }

  it("weeks 5, 6, 7 match the spec table", () => {
    const expected: Record<number, Record<string, [1 | 2 | 3 | 4, number[]]>> = {
      5: {
        d1_squat_work: [1, [137.5, 130]],
        d1_bench_work: [1, [82.5, 77.5]],
        d2_deadlift_work: [2, [165, 155]],
        d3_squat_top: [3, [147.5, 135]],
        d3_bench_top: [3, [90, 82.5]],
        d4_deadlift_top: [4, [175, 160]],
        d3_ohp: [3, [50, 57.5, 62.5]],
      },
      6: {
        d1_squat_work: [1, [140, 132.5]],
        d1_bench_work: [1, [85, 80]],
        d2_deadlift_work: [2, [167.5, 157.5]],
        d3_squat_top: [3, [150, 137.5]],
        d3_bench_top: [3, [92.5, 85]],
        d4_deadlift_top: [4, [177.5, 162.5]],
        d3_ohp: [3, [52.5, 60, 65]],
      },
      7: {
        d1_squat_work: [1, [142.5, 135]],
        d1_bench_work: [1, [87.5, 82.5]],
        d2_deadlift_work: [2, [170, 160]],
        d3_squat_top: [3, [152.5, 140]],
        d3_bench_top: [3, [95, 87.5]],
        d4_deadlift_top: [4, [180, 165]],
        d3_ohp: [3, [55, 62.5, 67.5]],
      },
    };
    for (const [wnStr, lines] of Object.entries(expected)) {
      const wn = Number(wnStr);
      for (const [lineId, [dayId, exp]] of Object.entries(lines)) {
        const g = workingGroups(findEx(weeks, wn, dayId, lineId));
        expect({ wn, lineId, got: g.map((x) => kgOf(x.weightHalf)) }).toEqual({ wn, lineId, got: exp });
      }
    }
  });

  it("deload is unaffected and stays last", () => {
    const deload = weeks.find((w) => w.type === "deload")!;
    expect(deload.weekNumber).toBe(8);
    const g = workingGroups(findEx(weeks, 8, 1, "d1_squat_work"));
    expect(g.map((x) => kgOf(x.weightHalf))).toEqual([95]);
  });
});
