import { describe, expect, it } from "vitest";
import { generateBlock } from "../engine";
import { addExtensionWeek } from "../extension";
import { kgToHalf, kgToHalfRaw, halfToKg } from "../units";
import { PlateSettings, isCoarsePlates } from "../types";

const COARSE_PLATES: PlateSettings = {
  unit: "kg",
  barWeightHalf: kgToHalf(20),
  smallestPlateHalf: kgToHalfRaw(2.5), // -> 5kg increment
  dumbbellStepHalf: kgToHalf(2),
  cableStepHalf: kgToHalf(2.5),
};

const MAXES = { benchHalf: kgToHalf(95), squatHalf: kgToHalf(160), deadliftHalf: kgToHalf(190), ohpHalf: kgToHalf(60) };

function kgOf(half: number) {
  return halfToKg(half);
}
function findEx(weeks: ReturnType<typeof generateBlock>["weeks"], wn: number, dayId: 1 | 2 | 3 | 4, lineId: string) {
  const week = weeks.find((w) => w.weekNumber === wn)!;
  return week.days[dayId].find((e) => e.lineId === lineId)!;
}
function working(ex: ReturnType<typeof findEx>) {
  return ex.groups.filter((g) => !g.isWarmup);
}

describe("coarse plates (5kg increment)", () => {
  it("activates the coarse plan (increment above 2.5kg)", () => {
    expect(isCoarsePlates(COARSE_PLATES)).toBe(true);
  });

  const { weeks } = generateBlock({ plates: COARSE_PLATES, maxes: MAXES, overrides: [] });

  it("Bench Day 1 wave weeks with flat-week compensation", () => {
    const expected = [[70], [75], [80, 75], [80, 75]];
    expected.forEach((exp, i) => {
      const g = working(findEx(weeks, i + 1, 1, "d1_bench_work"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
    // week 4 repeats week 3 exactly -> both lines get the flat-week note
    const wk4 = working(findEx(weeks, 4, 1, "d1_bench_work"));
    expect(wk4.every((g) => g.flatNote)).toBe(true);
  });

  it("Bench Day 3 tops/backoffs with flat-week compensation", () => {
    const tops = [1, 2, 3, 4].map((wn) => working(findEx(weeks, wn, 3, "d3_bench_top"))[0].weightHalf).map(kgOf);
    const backs = [1, 2, 3, 4].map((wn) => working(findEx(weeks, wn, 3, "d3_bench_top"))[1].weightHalf).map(kgOf);
    expect(tops).toEqual([80, 85, 85, 85]);
    expect(backs).toEqual([75, 75, 75, 80]);
  });

  it("Squat Day 1 wave weeks (no compensation needed)", () => {
    const expected = [[120], [125], [130, 125], [135, 130]];
    expected.forEach((exp, i) => {
      const g = working(findEx(weeks, i + 1, 1, "d1_squat_work"));
      expect(g.map((x) => kgOf(x.weightHalf))).toEqual(exp);
    });
  });

  describe("extension weeks: staggered upper-body stepping", () => {
    let extWeeks = weeks;
    for (let i = 0; i < 3; i++) extWeeks = addExtensionWeek(extWeeks, { plates: COARSE_PLATES, maxes: MAXES });

    it("Bench Day 1 staggers top/backoff across weeks 5-7", () => {
      const w5 = working(findEx(extWeeks, 5, 1, "d1_bench_work")).map((g) => kgOf(g.weightHalf));
      const w6 = working(findEx(extWeeks, 6, 1, "d1_bench_work")).map((g) => kgOf(g.weightHalf));
      const w7 = working(findEx(extWeeks, 7, 1, "d1_bench_work")).map((g) => kgOf(g.weightHalf));
      expect(w5).toEqual([85, 75]);
      expect(w6).toEqual([85, 80]);
      expect(w7).toEqual([90, 80]);
    });

    it("Squat Day 1 takes a full 5kg step on every line every week", () => {
      const w5 = working(findEx(extWeeks, 5, 1, "d1_squat_work")).map((g) => kgOf(g.weightHalf));
      const w6 = working(findEx(extWeeks, 6, 1, "d1_squat_work")).map((g) => kgOf(g.weightHalf));
      const w7 = working(findEx(extWeeks, 7, 1, "d1_squat_work")).map((g) => kgOf(g.weightHalf));
      expect(w5).toEqual([140, 135]);
      expect(w6).toEqual([145, 140]);
      expect(w7).toEqual([150, 145]);
    });
  });
});
